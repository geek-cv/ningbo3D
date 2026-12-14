import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { useEditorStore } from '@/stores/editorStore'
import type { CameraPoint, Vec3 } from '@/types'
import { fail, ok, pathText, readVec3, requireSingleNode } from './shared'
import { getSceneManager } from '@/three/sceneManagerRef'

const vecSchema = {
  type: 'array',
  items: { type: 'number' },
  minItems: 3,
  maxItems: 3,
  description: '[x, y, z]'
}

function cameraPointOf(storeCamera: CameraPoint) {
  return { id: storeCamera.id, name: storeCamera.name, position: storeCamera.position, target: storeCamera.target }
}

export function createViewTools(): WebMCP.ModelContextTool[] {
  return [
    {
      name: 'view.focus_object',
      title: '聚焦对象',
      description: '把相机飞到指定对象并自动选中它。适合“带我看车站主体 / 聚焦某个机柜”。只改变视图与选中状态，不修改场景数据。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '对象 id，优先使用' },
          name: { type: 'string', description: '对象精确名称；同名多个时需改用 id' },
          select: { type: 'boolean', description: '是否同时选中，默认 true' }
        }
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({ id: String(input.id || ''), name: String(input.name || '') })
        if (!target.item) return target.error!
        if (input.select !== false) editor.setSelection([target.item.node.id])
        const manager = getSceneManager()
        if (!manager) return fail('VIEWPORT_NOT_READY', '三维视口尚未初始化')
        await manager.awaitReady()
        manager.focusInstance(target.item.node.id)
        return ok({
          id: target.item.node.id,
          name: target.item.node.name,
          path: pathText(target.item),
          selected: input.select !== false
        })
      }
    },
    {
      name: 'view.frame_all',
      title: '适配全场景',
      description: '把相机调整到能看见整个场景的位置。大场景会自动识别条状场景并聚焦主体。只改变相机。',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async () => {
        const manager = getSceneManager()
        if (!manager) return fail('VIEWPORT_NOT_READY', '三维视口尚未初始化')
        await manager.awaitReady()
        manager.frameAll()
        return ok({ framed: true })
      }
    },
    {
      name: 'view.apply_camera_preset',
      title: '应用相机点位',
      description: '跳转到场景里已保存的相机点位。可按 id 或精确名称指定。只改变相机。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '相机点位 id' },
          name: { type: 'string', description: '相机点位名称' }
        }
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        if (!editor.cameras.length) {
          return fail('CAMERA_PRESET_EMPTY', '当前场景还没有保存相机点位', [
            '可先在右侧相机点位面板保存一个视角'
          ])
        }
        const id = String(input.id || '')
        const name = String(input.name || '')
        const matches = editor.cameras.filter((c) => (id ? c.id === id : c.name === name))
        if (!matches.length) {
          return fail('CAMERA_PRESET_NOT_FOUND', `未找到相机点位：${id || name}`)
        }
        if (matches.length > 1) {
          return fail('AMBIGUOUS_NAME', `相机点位名称「${name}」不唯一，请改用 id`, undefined, {
            candidates: matches.map(cameraPointOf)
          })
        }
        const manager = getSceneManager()
        if (!manager) return fail('VIEWPORT_NOT_READY', '三维视口尚未初始化')
        manager.jumpToCameraPoint(matches[0])
        return ok({ camera: cameraPointOf(matches[0]) })
      }
    },
    {
      name: 'selection.set',
      title: '设置选中对象',
      description: '替换或追加当前选中对象集合，不修改场景数据。适合“选中所有底座”“再加选这两台机柜”。',
      inputSchema: {
        type: 'object',
        required: ['ids'],
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 500,
            description: '对象 id 列表'
          },
          mode: {
            type: 'string',
            enum: ['replace', 'add'],
            description: 'replace 替换选中；add 追加。默认 replace'
          }
        }
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const ids = Array.isArray(input.ids) ? input.ids.map(String) : []
        if (!ids.length && input.mode !== 'add') {
          editor.setSelection([])
          return ok({ selectedIds: [], count: 0 })
        }
        const all = new Set<string>()
        const walk = (nodes: typeof editor.instances) =>
          nodes.forEach((n) => {
            all.add(n.id)
            if (n.children?.length) walk(n.children)
          })
        walk(editor.instances)
        const valid = ids.filter((id) => all.has(id))
        const next = input.mode === 'add' ? [...editor.selectedIds, ...valid] : valid
        editor.setSelection(next)
        return ok({
          selectedIds: editor.selectedIds,
          count: editor.selectedIds.length,
          missingIds: ids.filter((id) => !all.has(id)).slice(0, 20)
        })
      }
    },
    {
      name: 'selection.transform',
      title: '批量变换选中对象',
      description:
        '对选中对象或指定对象做相对平移 / 旋转 / 缩放，可撤销。平移单位米，旋转单位度，缩放为倍率。单次最多 200 个对象。',
      inputSchema: {
        type: 'object',
        required: ['mode', 'delta'],
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 200,
            description: '对象 id 列表；省略则使用当前选中对象'
          },
          mode: { type: 'string', enum: ['translate', 'rotate', 'scale'] },
          delta: vecSchema
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const ids = Array.isArray(input.ids) && input.ids.length ? input.ids.map(String) : editor.selectedIds
        if (!ids.length) return fail('SELECTION_EMPTY', '没有选中对象，请先传 ids 或先选中对象')
        if (ids.length > 200) return fail('LIMIT_EXCEEDED', '单次最多变换 200 个对象')
        const mode = String(input.mode)
        if (!['translate', 'rotate', 'scale'].includes(mode)) {
          return fail('INVALID_INPUT', 'mode 必须是 translate / rotate / scale')
        }
        const delta = readVec3(input.delta, 'delta', 1e4)
        if (!delta) return fail('INVALID_INPUT', 'delta 必须是有限的 [x, y, z]')

        const missing: string[] = []
        let updated = 0
        const nodes: typeof editor.instances = []
        const collect = (list: typeof editor.instances) =>
          list.forEach((n) => {
            nodes.push(n)
            if (n.children?.length) collect(n.children)
          })
        collect(editor.instances)
        const byId = new Map(nodes.map((n) => [n.id, n]))

        ids.forEach((id) => {
          const node = byId.get(id)
          if (!node) {
            missing.push(id)
            return
          }
          const pos: Vec3 = [...node.position] as Vec3
          const rot: [number, number, number, string] = [...node.rotation] as [number, number, number, string]
          const scale: Vec3 = [...node.scale] as Vec3
          if (mode === 'translate') {
            pos[0] += delta[0]
            pos[1] += delta[1]
            pos[2] += delta[2]
          } else if (mode === 'rotate') {
            rot[0] += delta[0]
            rot[1] += delta[1]
            rot[2] += delta[2]
          } else {
            scale[0] *= delta[0] || 1
            scale[1] *= delta[1] || 1
            scale[2] *= delta[2] || 1
          }
          editor.syncTransformFromViewport(id, pos, rot, scale)
          updated += 1
        })
        ids.forEach((id) => {
          if (byId.has(id)) editor.commitTransform(id)
        })
        return ok(
          { updated, ids: ids.filter((id) => byId.has(id)), missingIds: missing.slice(0, 20) },
          missing.length ? [`有 ${missing.length} 个 id 不存在，已跳过`] : undefined
        )
      },
    }
  ]
}
