import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import type { ModelItem, StateSelection, Vec3 } from '@/types'
import { fail, ok, readVec3 } from './shared'
import { getSceneManager } from '@/three/sceneManagerRef'

function modelCard(model: ModelItem) {
  return {
    id: model.id,
    name: model.name,
    categories: model.categories,
    cover: model.cover || model.coverPath || '',
    hasAnimation: Boolean(model.hasAnimation),
    hasTexture: Boolean(model.hasTexture),
    uploaded: Boolean(model.uploaded),
    missing: Boolean(model.missing),
    size: model.size || 0,
    stateAspects: model.stateAspects.map((a) => a.aspectName)
  }
}

function findModel(ref: { modelId?: string; modelName?: string }): ModelItem | null {
  const store = useModelStore()
  if (ref.modelId) {
    const byId = store.getModel(ref.modelId)
    if (byId) return byId
  }
  if (ref.modelName) {
    return store.models.find((m) => m.name === ref.modelName) || null
  }
  return null
}

export function createModelTools(): WebMCP.ModelContextTool[] {
  return [
    {
      name: 'model.search',
      title: '搜索模型库',
      description:
        '按名称、分类、动画、贴图、上传状态检索模型库，返回模型 id、分类、缩略图和可用状态维度。最多返回 50 条。',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', maxLength: 80, description: '名称或分类关键词，留空表示全部' },
          categoryName: { type: 'string', maxLength: 40, description: '分类名，如 机柜类型' },
          categoryValue: { type: 'string', maxLength: 40, description: '分类值' },
          hasAnimation: { type: 'boolean' },
          hasTexture: { type: 'boolean' },
          uploaded: { type: 'boolean' },
          missing: { type: 'boolean' },
          maxResults: { type: 'integer', minimum: 1, maximum: 50, description: '默认 20' }
        }
      },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const store = useModelStore()
        const query = String(input.query || '').trim().toLowerCase()
        const max = Math.min(50, Math.max(1, Number(input.maxResults) || 20))
        const all = store.models
        const filtered = all.filter((m) => {
          if (query) {
            const haystack = [m.name, ...Object.keys(m.categories || {}), ...Object.values(m.categories || {})]
              .join(' ')
              .toLowerCase()
            if (!haystack.includes(query)) return false
          }
          if (input.categoryName) {
            const key = String(input.categoryName)
            if (input.categoryValue) {
              if (String(m.categories?.[key] || '') !== String(input.categoryValue)) return false
            } else if (!m.categories?.[key]) return false
          }
          if (typeof input.hasAnimation === 'boolean' && Boolean(m.hasAnimation) !== input.hasAnimation) return false
          if (typeof input.hasTexture === 'boolean' && Boolean(m.hasTexture) !== input.hasTexture) return false
          if (typeof input.uploaded === 'boolean' && Boolean(m.uploaded) !== input.uploaded) return false
          if (typeof input.missing === 'boolean' && Boolean(m.missing) !== input.missing) return false
          return true
        })
        return ok(
          {
            total: all.length,
            matched: filtered.length,
            returned: Math.min(max, filtered.length),
            items: filtered.slice(0, max).map(modelCard),
            truncated: filtered.length > max
          },
          filtered.length > max ? [`共匹配 ${filtered.length} 个，只返回前 ${max} 个，可收窄关键词`] : undefined
        )
      }
    },
    {
      name: 'model.get_states',
      title: '查询模型状态维度',
      description: '查询一个模型支持的状态维度和可选值，例如灯色、开关、门方向。用于布设前确认能设置哪些状态。',
      inputSchema: {
        type: 'object',
        properties: {
          modelId: { type: 'string' },
          modelName: { type: 'string', description: '模型精确名称' }
        }
      },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const model = findModel({ modelId: String(input.modelId || ''), modelName: String(input.modelName || '') })
        if (!model) return fail('MODEL_NOT_FOUND', `未找到模型：${input.modelId || input.modelName}`)
        return ok({
          ...modelCard(model),
          aspects: model.stateAspects.slice(0, 20).map((aspect) => ({
            aspectName: aspect.aspectName,
            defaultText: aspect.textStateSetting?.defaultContent || '',
            values: aspect.stateValues.slice(0, 50).map((v) => ({ name: v.name, text: v.text || '' }))
          }))
        })
      }
    },
    {
      name: 'model.add_to_scene',
      title: '把模型加入场景',
      description:
        '把模型库中的模型加入当前场景，可指定位置、旋转、缩放、父节点、名称和初始状态。会自动选中新对象并进入历史栈。',
      inputSchema: {
        type: 'object',
        properties: {
          modelId: { type: 'string' },
          modelName: { type: 'string', description: '模型精确名称' },
          position: {
            type: 'array',
            items: { type: 'number' },
            minItems: 3,
            maxItems: 3,
            description: '[x, y, z]，默认原点'
          },
          rotation: {
            type: 'array',
            items: { type: 'number' },
            minItems: 3,
            maxItems: 3,
            description: '[rx, ry, rz]，角度制'
          },
          scale: {
            type: 'array',
            items: { type: 'number' },
            minItems: 3,
            maxItems: 3
          },
          parentId: { type: 'string', description: '父节点 id；不存在时加入根节点并给出警告' },
          name: { type: 'string', maxLength: 80 },
          state: {
            type: 'object',
            description: '状态维度到状态值的映射，如 {"灯色":"红色"}',
            additionalProperties: { type: 'string' }
          }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const model = findModel({ modelId: String(input.modelId || ''), modelName: String(input.modelName || '') })
        if (!model) return fail('MODEL_NOT_FOUND', `未找到模型：${input.modelId || input.modelName}`)
        if (model.missing) {
          return fail('MODEL_FILE_MISSING', `模型「${model.name}」的 GLB 文件缺失，请先在模型库重新关联文件`)
        }
        const position = input.position ? readVec3(input.position, 'position') : ([0, 0, 0] as Vec3)
        if (!position) return fail('INVALID_INPUT', 'position 必须是有限的 [x, y, z]')
        let scale: Vec3 | undefined
        if (input.scale) {
          scale = readVec3(input.scale, 'scale') || undefined
          if (!scale || scale.some((v) => Math.abs(v) < 1e-6)) return fail('INVALID_INPUT', 'scale 必须是有限且非 0 的 [x, y, z]')
        }
        let rotation: [number, number, number, string] | undefined
        if (input.rotation) {
          const raw = Array.isArray(input.rotation) ? input.rotation.slice(0, 3).map(Number) : []
          if (raw.length < 3 || raw.some((n) => !Number.isFinite(n) || Math.abs(n) > 1e6)) {
            return fail('INVALID_INPUT', 'rotation 必须是有限的 [rx, ry, rz]')
          }
          rotation = [raw[0], raw[1], raw[2], 'XYZ']
        }

        const warnings: string[] = []
        const parentId = String(input.parentId || '')
        if (parentId) {
          const allNodes: string[] = []
          const walk = (nodes: typeof editor.instances) =>
            nodes.forEach((n) => {
              allNodes.push(n.id)
              if (n.children?.length) walk(n.children)
            })
          walk(editor.instances)
          if (!allNodes.includes(parentId)) warnings.push(`父节点 ${parentId} 不存在，已加入根节点`)
        }

        const stateSettings: StateSelection[] = []
        if (input.state && typeof input.state === 'object') {
          for (const [aspectName, stateValue] of Object.entries(input.state as Record<string, unknown>)) {
            const aspect = model.stateAspects.find((a) => a.aspectName === aspectName)
            if (!aspect) {
              warnings.push(`模型没有状态维度「${aspectName}」，已忽略`)
              continue
            }
            if (!aspect.stateValues.some((v) => v.name === String(stateValue))) {
              warnings.push(`状态维度「${aspectName}」没有值「${stateValue}」，已忽略`)
              continue
            }
            stateSettings.push({ aspectName, stateValue: String(stateValue) })
          }
        }

        const [created] = editor.addInstances([
          {
            modelId: model.id,
            position,
            rotation,
            scale,
            name: String(input.name || model.name).slice(0, 80),
            stateSettings: stateSettings.length ? stateSettings : undefined,
            parentId: parentId && !warnings.some((w) => w.includes('父节点')) ? parentId : undefined
          }
        ])
        if (!created) return fail('ADD_FAILED', '模型加入场景失败')
        editor.setSelection([created.id])
        const manager = getSceneManager()
        await manager?.awaitReady()
        manager?.focusInstance(created.id)
        return ok(
          {
            id: created.id,
            name: created.name,
            model: model.name,
            position: created.position,
            rotation: created.rotation,
            scale: created.scale,
            stateSettings: created.defaultStateSettings,
            parentId: parentId && !warnings.some((w) => w.includes('父节点')) ? parentId : null
          },
          warnings.length ? warnings : undefined
        )
      }
    }
  ]
}
