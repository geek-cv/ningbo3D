import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import type { SceneObjectInstance } from '@/types'
import { currentNodes, fail, ok, pathText, round3 } from './shared'
import { getSceneManager } from '@/three/sceneManagerRef'

interface ValidateIssue {
  severity: 'error' | 'warning' | 'info'
  code: string
  message: string
  objectId?: string
  path?: string
  modelId?: string
}

function isValidNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

export function createWorkspaceTools(): WebMCP.ModelContextTool[] {
  return [
    {
      name: 'scene.validate',
      title: '校验当前场景',
      description:
        '只读诊断：检查缺失模型、重复 id、空名称、非法坐标、零缩放、未保存改动和目录连接状态。返回问题清单与严重级别。',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: async () => {
        const editor = useEditorStore()
        const ms = useModelStore()
        const ws = useWorkspaceStore()
        const issues: ValidateIssue[] = []
        const seenIds = new Map<string, number>()
        const nodes = currentNodes()
        const siblingNames = new Map<string, Map<string, number>>()

        const add = (issue: ValidateIssue) => {
          if (issues.length < 100) issues.push(issue)
        }

        nodes.forEach((item) => {
          const node: SceneObjectInstance = item.node
          seenIds.set(node.id, (seenIds.get(node.id) || 0) + 1)
          if (!node.name || !node.name.trim()) {
            add({
              severity: 'warning',
              code: 'EMPTY_NAME',
              message: '对象名称为空，不利于查找和引用',
              objectId: node.id,
              path: pathText(item)
            })
          }
          const model = ms.getModel(node.modelId)
          if (!model) {
            add({
              severity: 'error',
              code: 'MODEL_NOT_FOUND',
              message: `模型 ${node.modelId} 不在模型库中，实例无法渲染`,
              objectId: node.id,
              path: pathText(item),
              modelId: node.modelId
            })
          } else if (model.missing) {
            add({
              severity: 'error',
              code: 'MODEL_FILE_MISSING',
              message: `模型「${model.name}」的 GLB 文件缺失，请重新关联文件`,
              objectId: node.id,
              path: pathText(item),
              modelId: node.modelId
            })
          }
          if (!isValidNumber(node.position?.[0]) || !isValidNumber(node.position?.[1]) || !isValidNumber(node.position?.[2])) {
            add({
              severity: 'error',
              code: 'INVALID_POSITION',
              message: '位置包含非有限数值',
              objectId: node.id,
              path: pathText(item)
            })
          } else if (Math.abs(node.position[0]) > 1e6 || Math.abs(node.position[1]) > 1e6 || Math.abs(node.position[2]) > 1e6) {
            add({
              severity: 'warning',
              code: 'POSITION_OUT_OF_RANGE',
              message: `坐标超出常规范围：${node.position.map((n) => round3(n)).join(', ')}`,
              objectId: node.id,
              path: pathText(item)
            })
          }
          if (!isValidNumber(node.rotation?.[0]) || !isValidNumber(node.rotation?.[1]) || !isValidNumber(node.rotation?.[2])) {
            add({
              severity: 'error',
              code: 'INVALID_ROTATION',
              message: '旋转包含非有限数值',
              objectId: node.id,
              path: pathText(item)
            })
          }
          if (!node.scale || node.scale.some((n) => !isValidNumber(n) || Math.abs(n) < 1e-9)) {
            add({
              severity: 'error',
              code: 'INVALID_SCALE',
              message: '缩放包含 0 或非有限数值，对象将不可见',
              objectId: node.id,
              path: pathText(item)
            })
          }
          const parentKey = item.parentId || '__root__'
          if (!siblingNames.has(parentKey)) siblingNames.set(parentKey, new Map())
          const names = siblingNames.get(parentKey)!
          names.set(node.name, (names.get(node.name) || 0) + 1)
        })

        seenIds.forEach((count, id) => {
          if (count > 1) {
            add({ severity: 'error', code: 'DUPLICATE_ID', message: `对象 id 重复 ${count} 次`, objectId: id })
          }
        })
        siblingNames.forEach((names) => {
          names.forEach((count, name) => {
            if (count > 1 && name) {
              add({
                severity: 'warning',
                code: 'DUPLICATE_SIBLING_NAME',
                message: `同级存在 ${count} 个同名对象「${name}」，按名称引用会产生歧义`
              })
            }
          })
        })

        if (!nodes.length) {
          add({ severity: 'info', code: 'SCENE_EMPTY', message: '当前场景没有任何对象' })
        }
        if (editor.dirty) {
          add({ severity: 'warning', code: 'UNSAVED_CHANGES', message: '当前场景有未保存改动' })
        }
        if (!ws.connected) {
          add({ severity: 'warning', code: 'WORKSPACE_NOT_CONNECTED', message: '数据目录未连接，无法保存或读取备份' })
        }

        const counts = {
          errors: issues.filter((i) => i.severity === 'error').length,
          warnings: issues.filter((i) => i.severity === 'warning').length,
          info: issues.filter((i) => i.severity === 'info').length
        }
        return ok({
          sceneId: editor.currentSceneId,
          sceneName: editor.currentSceneName,
          nodeCount: nodes.length,
          modelCount: ms.models.length,
          counts,
          issues,
          truncated: issues.length >= 100,
          workspaceConnected: ws.connected
        })
      }
    },
    {
      name: 'scene.get_camera_state',
      title: '读取当前相机',
      description: '读取当前相机位置与观察目标，可用于记录视角或判断是否已对准场景。只读。',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: async () => {
        const manager = getSceneManager()
        if (!manager) return fail('VIEWPORT_NOT_READY', '三维视口尚未初始化')
        return ok(manager.getCameraState())
      }
    },
    {
      name: 'scene.list_backups',
      title: '列出版本备份',
      description: '列出当前场景在数据目录中的 .bak 历史快照，包含名称、大小和修改时间。只读。',
      inputSchema: {
        type: 'object',
        properties: {
          sceneId: { type: 'string', description: '场景 id；省略则使用当前场景' }
        }
      },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const scene = useSceneStore()
        const id = String(input.sceneId || editor.currentSceneId || '')
        if (!id) return fail('SCENE_NOT_OPENED', '当前没有打开的场景，也没有传 sceneId')
        if (!/^[a-zA-Z0-9_-]+$/.test(id)) return fail('INVALID_INPUT', 'sceneId 只能包含字母、数字、下划线和连字符')
        const backups = await scene.listBackups(id)
        return ok({
          sceneId: id,
          count: backups.length,
          backups: backups.map((b) => ({
            name: b.name,
            size: b.size,
            lastModified: b.lastModified,
            lastModifiedText: new Date(b.lastModified).toLocaleString('zh-CN')
          }))
        })
      }
    },
    {
      name: 'scene.save',
      title: '保存当前场景',
      description:
        '把当前场景保存为数据目录中的 JSON 文件。会先弹确认。沿用磁盘 mtime 冲突检测；发现其他标签页修改时返回 SCENE_CONFLICT，不会自动强制覆盖。',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: 80, description: '场景名称；省略沿用当前名称' },
          folder: { type: 'string', maxLength: 120, description: '场景库文件夹，默认沿用或根目录' },
          tags: { type: 'array', items: { type: 'string' }, maxItems: 10 },
          description: { type: 'string', maxLength: 500 },
          mode: {
            type: 'string',
            enum: ['update', 'new'],
            description: 'update 覆盖当前场景；new 另存为新场景。默认 update（未打开场景时自动按 new）'
          }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const scene = useSceneStore()
        const ws = useWorkspaceStore()
        if (!ws.connected) {
          return fail('WORKSPACE_NOT_CONNECTED', '未连接数据目录，请先在项目管理页连接目录后再保存')
        }
        const id = editor.currentSceneId
        const mode = input.mode === 'new' || !id ? 'new' : 'update'
        const name = String(input.name || editor.currentSceneName || '未命名场景').trim().slice(0, 80)
        if (!name) return fail('INVALID_INPUT', '场景名称不能为空')
        const previous = scene.records.find((r) => r.id === id)
        const folder = input.folder !== undefined ? String(input.folder).slice(0, 120) : previous?.folder || ''
        const tags = Array.isArray(input.tags) ? input.tags.map(String).slice(0, 10) : previous?.tags || []
        const description =
          input.description !== undefined ? String(input.description).slice(0, 500) : previous?.description || ''
        try {
          const record = await scene.saveCurrentScene({
            name,
            folder,
            tags,
            description,
            mode,
            id: mode === 'update' ? id : undefined
          })
          return ok({
            id: record.id,
            name: record.name,
            folder: record.folder,
            tags: record.tags,
            updatedAt: record.updatedAt,
            coverPath: record.coverPath || '',
            mode
          })
        } catch (e: any) {
          if (e?.code === 'SCENE_CONFLICT') {
            return fail(
              'SCENE_CONFLICT',
              '磁盘版本已更新，其他标签页已修改该场景。请先加载最新磁盘版本，或由用户在界面里确认强制覆盖',
              ['本工具不会自动 force 覆盖']
            )
          }
          return fail('SAVE_FAILED', e?.message || String(e))
        }
      }
    },
    {
      name: 'scene.restore_backup',
      title: '恢复历史备份',
      description:
        '用指定 .bak 快照恢复当前场景，并重新载入编辑器。会先弹确认，恢复前不会自动删除当前文件以外的数据。',
      inputSchema: {
        type: 'object',
        required: ['bakName'],
        properties: {
          sceneId: { type: 'string', description: '场景 id；省略使用当前场景' },
          bakName: { type: 'string', description: '备份文件名，可从 scene.list_backups 获取' }
        }
      },
      annotations: { readOnlyHint: false, consequentialHint: true, untrustedContentHint: false },
      execute: async (input) => {
        const editor = useEditorStore()
        const scene = useSceneStore()
        const ws = useWorkspaceStore()
        if (!ws.connected) return fail('WORKSPACE_NOT_CONNECTED', '未连接数据目录，无法恢复备份')
        const id = String(input.sceneId || editor.currentSceneId || '')
        const bakName = String(input.bakName || '')
        if (!id) return fail('SCENE_NOT_OPENED', '当前没有打开的场景，也没有传 sceneId')
        if (!/^[a-zA-Z0-9_-]+$/.test(id)) return fail('INVALID_INPUT', 'sceneId 只能包含字母、数字、下划线和连字符')
        if (!bakName || bakName.includes('/') || bakName.includes('\\')) {
          return fail('INVALID_INPUT', 'bakName 必须是备份文件名，不能包含路径分隔符')
        }
        const backups = await scene.listBackups(id)
        if (!backups.some((b) => b.name === bakName)) {
          return fail('BACKUP_NOT_FOUND', `备份不存在：${bakName}`, undefined, {
            available: backups.slice(0, 20).map((b) => b.name)
          })
        }
        try {
          await scene.restoreBackup(id, bakName)
          return ok({ sceneId: id, restoredFrom: bakName, reloaded: true })
        } catch (e: any) {
          return fail('RESTORE_FAILED', e?.message || String(e))
        }
      }
    }
  ]
}
