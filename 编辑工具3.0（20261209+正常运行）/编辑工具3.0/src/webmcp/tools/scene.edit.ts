import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import type { SceneObjectInstance, Vec3 } from '@/types'
import { fail, currentNodes, ok, pathText, readVec3, requireSingleNode } from './shared'
import { getSceneManager } from '@/three/sceneManagerRef'

const vecSchema = {
  type: 'array',
  items: { type: 'number' },
  minItems: 3,
  maxItems: 3,
  description: '[x, y, z]'
}

function objectInfo(node: SceneObjectInstance) {
  return {
    id: node.id,
    name: node.name,
    position: node.position,
    rotation: node.rotation,
    scale: node.scale,
    visible: node.visible !== false,
    locked: Boolean(node.locked),
    labelText: node.labelText || ''
  }
}

function allNodes(): SceneObjectInstance[] {
  const editor = useEditorStore()
  const out: SceneObjectInstance[] = []
  const walk = (nodes: SceneObjectInstance[]) =>
    nodes.forEach((n) => {
      out.push(n)
      if (n.children?.length) walk(n.children)
    })
  walk(editor.instances)
  return out
}

export function createEditTools(): WebMCP.ModelContextTool[] {
  return [
    {
      name: 'object.set_transform',
      title: '精确设置对象变换',
      description: '精确设置单个对象的位置、旋转、缩放。位置单位米，旋转单位度。只修改一个对象，可撤销。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '对象 id，优先使用' },
          name: { type: 'string', description: '对象精确名称' },
          position: vecSchema,
          rotation: {
            type: 'array',
            items: { anyOf: [{ type: 'number' }, { type: 'string' }] },
            minItems: 3,
            maxItems: 4,
            description: '[rx, ry, rz] 或 [rx, ry, rz, 顺序]，角度制'
          },
          scale: vecSchema
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({ id: String(input.id || ''), name: String(input.name || '') })
        if (!target.item) return target.error!
        const node = target.item.node
        const position = input.position ? readVec3(input.position, 'position') : null
        if (input.position && !position) return fail('INVALID_INPUT', 'position 必须是有限的 [x, y, z]')
        const scale = input.scale ? readVec3(input.scale, 'scale') : null
        if (input.scale && !scale) return fail('INVALID_INPUT', 'scale 必须是有限的 [x, y, z]')
        if (scale && scale.some((v) => Math.abs(v) < 1e-6)) {
          return fail('INVALID_INPUT', 'scale 不能为 0')
        }
        let rotation: [number, number, number, string] | null = null
        if (input.rotation) {
          const raw = Array.isArray(input.rotation) ? input.rotation : []
          if (raw.length < 3) return fail('INVALID_INPUT', 'rotation 至少需要 [rx, ry, rz]')
          const nums = raw.slice(0, 3).map(Number)
          if (nums.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6)) {
            return fail('INVALID_INPUT', 'rotation 必须是有限角度值')
          }
          const order = raw[3] ? String(raw[3]) : node.rotation[3] || 'XYZ'
          rotation = [nums[0], nums[1], nums[2], order]
        }
        if (!position && !rotation && !scale) {
          return fail('INVALID_INPUT', '至少提供 position / rotation / scale 之一')
        }
        const before = objectInfo(node)
        editor.syncTransformFromViewport(
          node.id,
          position || node.position,
          rotation || node.rotation,
          scale || node.scale
        )
        editor.commitTransform(node.id)
        return ok({ id: node.id, path: pathText(target.item), before, after: objectInfo(node) })
      }
    },
    {
      name: 'object.rename',
      title: '重命名对象',
      description: '修改单个对象名称；会检测同级重名并给出警告。可撤销。',
      inputSchema: {
        type: 'object',
        required: ['name'],
        properties: {
          id: { type: 'string', description: '对象 id，优先使用' },
          currentName: { type: 'string', description: '原名称，id 未提供时使用' },
          name: { type: 'string', minLength: 1, maxLength: 80, description: '新名称' }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({
          id: String(input.id || ''),
          name: String(input.currentName || '')
        })
        if (!target.item) return target.error!
        const name = String(input.name || '').trim()
        if (!name) return fail('INVALID_INPUT', '名称不能为空')
        if (name.length > 80) return fail('LIMIT_EXCEEDED', '名称最多 80 个字符')
        const node = target.item.node
        const oldName = node.name
        const parentId = target.item.parentId
        const siblings = currentNodes().filter((x) => x.parentId === parentId && x.node.id !== node.id)
        const duplicate = siblings.some((x) => x.node.name === name)
        editor.updateInstance(node.id, { name })
        return ok(
          { id: node.id, oldName, newName: name, path: pathText(target.item) },
          duplicate ? ['同级已存在同名对象，建议改用更明确的名称'] : undefined
        )
      }
    },
    {
      name: 'object.set_label',
      title: '设置文字标签',
      description: '设置或清除对象在三维视口上方的文字标签，最多 200 字。可撤销。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          text: { type: 'string', maxLength: 200, description: '标签文字；留空表示清除' }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: true },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({ id: String(input.id || ''), name: String(input.name || '') })
        if (!target.item) return target.error!
        const text = String(input.text || '').slice(0, 200)
        editor.updateInstance(target.item.node.id, { labelText: text })
        const manager = getSceneManager()
        manager?.applyInstanceState(target.item.node)
        return ok({ id: target.item.node.id, path: pathText(target.item), labelText: text })
      }
    },
    {
      name: 'object.set_visible',
      title: '显示 / 隐藏对象',
      description: '切换对象可见性。隐藏对象仍保留在场景数据内，不删除。可撤销。',
      inputSchema: {
        type: 'object',
        required: ['visible'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          visible: { type: 'boolean' }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({ id: String(input.id || ''), name: String(input.name || '') })
        if (!target.item) return target.error!
        editor.setVisible(target.item.node.id, Boolean(input.visible))
        return ok({
          id: target.item.node.id,
          path: pathText(target.item),
          visible: Boolean(input.visible)
        })
      }
    },
    {
      name: 'object.set_locked',
      title: '锁定 / 解锁对象',
      description: '锁定对象后无法在视口里选中和拖动，但数据保留。可撤销。',
      inputSchema: {
        type: 'object',
        required: ['locked'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          locked: { type: 'boolean' }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({ id: String(input.id || ''), name: String(input.name || '') })
        if (!target.item) return target.error!
        editor.setLocked(target.item.node.id, Boolean(input.locked))
        return ok({
          id: target.item.node.id,
          path: pathText(target.item),
          locked: Boolean(input.locked)
        })
      }
    },
    {
      name: 'object.set_state',
      title: '设置对象状态',
      description: '按模型状态维度设置实例状态，例如灯色、开关、门方向。需要先知道模型支持哪些状态。',
      inputSchema: {
        type: 'object',
        required: ['aspectName', 'stateValue'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          aspectName: { type: 'string', description: '状态维度名称，如 灯色 / 开关' },
          stateValue: { type: 'string', description: '状态值名称' }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const target = requireSingleNode({ id: String(input.id || ''), name: String(input.name || '') })
        if (!target.item) return target.error!
        const node = target.item.node
        const model = useModelStore().getModel(node.modelId)
        if (!model) return fail('MODEL_NOT_FOUND', `模型不存在：${node.modelId}`)
        const aspect = model.stateAspects.find((a) => a.aspectName === String(input.aspectName))
        if (!aspect) {
          return fail('STATE_ASPECT_NOT_FOUND', `模型「${model.name}」没有状态维度「${input.aspectName}」`, undefined, {
            availableAspects: model.stateAspects.map((a) => a.aspectName)
          })
        }
        const value = aspect.stateValues.find((v) => v.name === String(input.stateValue))
        if (!value) {
          return fail('STATE_VALUE_NOT_FOUND', `状态维度「${aspect.aspectName}」没有值「${input.stateValue}」`, undefined, {
            availableValues: aspect.stateValues.map((v) => v.name)
          })
        }
        editor.setInstanceState(node.id, aspect.aspectName, value.name)
        return ok({
          id: node.id,
          model: model.name,
          aspectName: aspect.aspectName,
          stateValue: value.name,
          stateSettings: node.defaultStateSettings
        })
      }
    },
    {
      name: 'history.undo',
      title: '撤销',
      description: '撤销上一步场景编辑操作，返回当前是否还能继续撤销。',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async () => {
        const editor = useEditorStore()
        if (!editor.canUndo) return fail('HISTORY_EMPTY', '没有可撤销的操作')
        editor.undo()
        return ok({ undone: true, canUndo: editor.canUndo, canRedo: editor.canRedo })
      }
    },
    {
      name: 'history.redo',
      title: '重做',
      description: '重做上一步被撤销的操作。',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async () => {
        const editor = useEditorStore()
        if (!editor.canRedo) return fail('HISTORY_EMPTY', '没有可重做的操作')
        editor.redo()
        return ok({ redone: true, canUndo: editor.canUndo, canRedo: editor.canRedo })
      }
    }
  ]
}
