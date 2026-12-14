import { createEditTools } from './scene.edit'
import { createGenerateTools } from './scene.generate'
import { createModelTools } from './model'
import { createSceneReadTools } from './scene.read'
import { createViewTools } from './scene.view'
import { createWorkspaceTools } from './scene.workspace'

/** 全部 MCP 工具：查询、视图、选择、模型、生成、编辑、历史、保存与诊断 */
export function createAllSceneTools() {
  return [
    ...createSceneReadTools(),
    ...createViewTools(),
    ...createEditTools(),
    ...createModelTools(),
    ...createGenerateTools(),
    ...createWorkspaceTools()
  ]
}
