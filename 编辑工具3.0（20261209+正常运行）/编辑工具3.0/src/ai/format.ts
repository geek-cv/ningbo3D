import type { WebMCPResult } from '@/webmcp/result'

function asAny(value: unknown): any {
  return value as any
}

function vec(value: unknown): string {
  const arr = Array.isArray(value) ? value : []
  return arr.map((item) => (Number.isFinite(Number(item)) ? Number(item).toFixed(2).replace(/\.00$/, '') : '?')).join(', ')
}

/** 把工具 JSON 结果压缩成人类可读摘要；完整 JSON 仍保留在工具卡片里可展开 */
export function formatToolResult(name: string, result: WebMCPResult<unknown>): string {
  if (!result.ok) {
    if (result.error?.code === 'USER_CANCELLED') return '已取消执行，场景未发生变化。'
    return `调用失败：${result.error?.message || '未知错误'}${result.error?.code ? `（${result.error.code}）` : ''}`
  }
  const data = asAny(result.data)

  if (name === 'scene.get_summary') {
    const counts = data?.counts || {}
    const box = data?.boundingBox
    return [
      `项目：${data?.project?.name || '未选择'}；场景：${data?.scene?.name || '新建场景'}`,
      `实例 ${counts.instances ?? 0} 个，根节点 ${counts.rootNodes ?? 0} 个，选中 ${counts.selected ?? 0} 个，模型 ${counts.models ?? 0} 个`,
      `未保存改动：${counts.dirty ? '有' : '无'}；目录状态：${data?.workspace?.status || '未知'}`,
      box ? `包围盒中心 (${vec(box.center)})，尺寸 (${vec(box.size)})` : '当前没有包围盒数据'
    ].join('\n')
  }

  if (name === 'scene.find_objects') {
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return '没有匹配到对象，可换关键词或减少过滤条件。'
    const lines = items.slice(0, 10).map((item: any, index: number) => {
      return `${index + 1}. ${item.name}（${item.id}）\n   ${item.path}\n   模型 ${item.modelName || item.modelId}，位置 (${vec(item.position)})`
    })
    const more = data.totalMatched > items.length ? `\n共匹配 ${data.totalMatched} 个，已返回 ${items.length} 个。` : ''
    return `${lines.join('\n')}${more}`
  }

  if (name === 'scene.get_object') {
    if (!data) return '未找到对象。'
    const states = Array.isArray(data.states) && data.states.length ? data.states.map((s: any) => `${s.aspectName}=${s.stateValue}`).join('，') : '无'
    return [
      `${data.name}（${data.id}）`,
      `路径：${data.path}`,
      `模型：${data.modelName || data.modelId}；子对象 ${data.childCount} 个；子树 ${data.subtreeCount} 个节点`,
      `局部位置 (${vec(data.position)})，近似世界坐标 (${vec(data.approxWorldPosition)})`,
      `可见：${data.visible ? '是' : '否'}；锁定：${data.locked ? '是' : '否'}；状态：${states}`
    ].join('\n')
  }

  if (name === 'workspace.get_status') {
    return [
      `数据目录：${data?.statusLabel || data?.status}`,
      `根目录：${data?.root || '未选择'}；项目目录：${data?.projectFolder || '未选择'}`,
      `当前项目：${data?.project?.name || '未选择'}；可保存：${data?.canSave ? '是' : '否'}`
    ].join('\n')
  }

  if (name === 'view.focus_object') {
    return `已聚焦并选中「${data?.name || data?.id}」\n路径：${data?.path || ''}`
  }

  if (name === 'view.frame_all') return '已把相机调整到全场景取景。'

  if (name === 'view.apply_camera_preset') {
    const camera = data?.camera || {}
    return `已跳转到相机点位「${camera.name || camera.id}」\n位置 (${vec(camera.position)})，目标 (${vec(camera.target)})`
  }

  if (name === 'scene.get_camera_state') {
    return `相机位置 (${vec(data?.position)})，观察目标 (${vec(data?.target)})`
  }

  if (name === 'selection.set') {
    const ids = Array.isArray(data?.selectedIds) ? data.selectedIds : []
    const missing = Array.isArray(data?.missingIds) && data.missingIds.length ? `；${data.missingIds.length} 个 id 不存在` : ''
    return `已选中 ${ids.length} 个对象${missing}。\n${ids.slice(0, 12).join('、')}`
  }

  if (name === 'selection.transform') {
    return `已对 ${data?.updated || 0} 个对象执行批量变换，可在历史面板撤销。${data?.missingIds?.length ? `\n有 ${data.missingIds.length} 个 id 不存在，已跳过。` : ''}`
  }

  if (name.startsWith('object.')) {
    const actionMap: Record<string, string> = {
      'object.set_transform': '已更新对象变换',
      'object.rename': '已重命名对象',
      'object.set_label': '已更新文字标签',
      'object.set_visible': '已更新对象可见性',
      'object.set_locked': '已更新对象锁定状态',
      'object.set_state': '已更新对象状态'
    }
    return `${actionMap[name] || '已更新对象'}：${data?.path || data?.id || ''}`
  }

  if (name === 'history.undo') return `已撤销一步；还可撤销 ${data?.canUndo ? '是' : '否'}，可重做 ${data?.canRedo ? '是' : '否'}。`
  if (name === 'history.redo') return `已重做一步；还可撤销 ${data?.canUndo ? '是' : '否'}，可重做 ${data?.canRedo ? '是' : '否'}。`

  if (name === 'model.search') {
    const items = Array.isArray(data?.items) ? data.items : []
    if (!items.length) return '没有匹配到模型。'
    return `匹配 ${data?.matched || items.length} 个模型，返回前 ${items.length} 个：\n${items
      .slice(0, 8)
      .map((m: any, i: number) => `${i + 1}. ${m.name}（${m.id}）${m.stateAspects?.length ? `；状态：${m.stateAspects.join('、')}` : ''}`)
      .join('\n')}`
  }

  if (name === 'model.get_states') {
    const aspects = Array.isArray(data?.aspects) ? data.aspects : []
    if (!aspects.length) return `模型「${data?.name || data?.id}」没有可配置状态。`
    return `模型「${data?.name}」的状态维度：\n${aspects
      .map((a: any) => `- ${a.aspectName}：${a.values.map((v: any) => v.name).join(' / ')}`)
      .join('\n')}`
  }

  if (name === 'model.add_to_scene') return `已把模型「${data?.model}」加入场景，对象为「${data?.name}」（${data?.id}），已自动选中。`

  if (name === 'scene.generate_equipment_room') return `已生成 ${data?.cabinets || 0} 个机柜、${data?.boards || 0} 块板卡。`
  if (name === 'scene.generate_station') return `已生成车站「${data?.main || ''}」及 ${data?.devices || 0} 个设备。`
  if (name === 'scene.generate_track') return `已生成 ${data?.segments || 0} 段轨道、${data?.devices || 0} 个设备。`

  if (name === 'scene.save') return `场景已保存：「${data?.name}」（${data?.id}），模式 ${data?.mode === 'new' ? '另存为' : '覆盖更新'}。`

  if (name === 'scene.list_backups') {
    const backups = Array.isArray(data?.backups) ? data.backups : []
    if (!backups.length) return '当前场景没有历史备份。'
    return `共 ${backups.length} 份备份：\n${backups.slice(0, 8).map((b: any) => `- ${b.name}（${b.lastModifiedText}）`).join('\n')}`
  }

  if (name === 'scene.restore_backup') return `已恢复到备份「${data?.restoredFrom}」，并重新载入编辑器。`

  if (name === 'scene.validate') {
    const counts = data?.counts || {}
    const issues = Array.isArray(data?.issues) ? data.issues : []
    const head = `校验完成：错误 ${counts.errors || 0} 个，警告 ${counts.warnings || 0} 个，提示 ${counts.info || 0} 个`
    if (!issues.length) return `${head}，未发现问题。`
    return `${head}\n${issues.slice(0, 8).map((i: any) => `- [${i.severity}] ${i.message}${i.path ? `（${i.path}）` : ''}`).join('\n')}`
  }

  const text = JSON.stringify(result.data, null, 2)
  return text.length > 2000 ? `${text.slice(0, 2000)}…` : text
}
