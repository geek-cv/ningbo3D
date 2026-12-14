export type ToolCategoryId = 'query' | 'view' | 'model' | 'generate' | 'edit' | 'save'

export interface ToolCategory {
  id: ToolCategoryId
  label: string
  description: string
  names: string[]
}

/** 工具分类只用于界面分组和提示，不改变工具名称与 schema */
export const TOOL_CATEGORIES: ToolCategory[] = [
  {
    id: 'query',
    label: '查询诊断',
    description: '只读：场景概览、对象检索、校验、相机读取',
    names: [
      'scene.get_summary',
      'scene.find_objects',
      'scene.get_object',
      'workspace.get_status',
      'scene.validate',
      'scene.get_camera_state'
    ]
  },
  {
    id: 'view',
    label: '视图与选中',
    description: '聚焦、全场景取景、相机点位、选择与批量变换',
    names: ['view.focus_object', 'view.frame_all', 'view.apply_camera_preset', 'selection.set', 'selection.transform']
  },
  {
    id: 'model',
    label: '模型库',
    description: '模型检索、状态维度、加入场景',
    names: ['model.search', 'model.get_states', 'model.add_to_scene']
  },
  {
    id: 'generate',
    label: '批量生成',
    description: '设备室、车站、轨道批量布设',
    names: ['scene.generate_equipment_room', 'scene.generate_station', 'scene.generate_track']
  },
  {
    id: 'edit',
    label: '场景编辑',
    description: '变换、改名、标签、显隐、锁定、状态',
    names: [
      'object.set_transform',
      'object.rename',
      'object.set_label',
      'object.set_visible',
      'object.set_locked',
      'object.set_state'
    ]
  },
  {
    id: 'save',
    label: '历史与保存',
    description: '撤销重做、保存、备份与恢复',
    names: ['history.undo', 'history.redo', 'scene.save', 'scene.list_backups', 'scene.restore_backup']
  }
]

export function categoryOfTool(name: string): ToolCategory | undefined {
  return TOOL_CATEGORIES.find((category) => category.names.includes(name))
}
