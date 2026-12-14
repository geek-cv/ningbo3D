/** 全局快捷键：撤销/重做、保存、删除、复制粘贴、打组/解组、Esc 取消选择 */
import { useEditorStore } from '@/stores/editorStore'
import { ElMessage } from 'element-plus'

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

export function useRouterShortcuts() {
  const editor = useEditorStore()

  const handler = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return
    const mod = e.ctrlKey || e.metaKey

    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      const done = e.shiftKey ? editor.redo() : editor.undo()
      ElMessage.info(done ? (e.shiftKey ? '已重做' : '已撤销') : e.shiftKey ? '没有可重做的操作' : '没有可撤销的操作')
      return
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      if (editor.redo()) ElMessage.success('已重做')
      return
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault()
      editor.requestSave()
      return
    }
    if (mod && e.key.toLowerCase() === 'c') {
      if (!editor.selectedIds.length) return
      e.preventDefault()
      const count = editor.copySelection()
      ElMessage.success(`已复制 ${count} 个对象，Ctrl+V 粘贴`)
      return
    }
    if (mod && e.key.toLowerCase() === 'v') {
      e.preventDefault()
      const ids = editor.pasteClipboard()
      if (ids.length) ElMessage.success(`已粘贴 ${ids.length} 个对象`)
      else ElMessage.warning('剪贴板为空，请先选择对象并按 Ctrl+C')
      return
    }
    if (e.key === 'Escape') {
      editor.clearSelection()
      return
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!editor.selectedIds.length) return
      e.preventDefault()
      editor.removeInstances(editor.selectedIds)
      ElMessage.success(`已删除 ${editor.selectedIds.length} 个对象`)
      return
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault()
      const ids = editor.duplicateInstances(editor.selectedIds)
      editor.setSelection(ids)
      ElMessage.success(`已复制 ${ids.length} 个对象`)
      return
    }
    if (mod && e.key.toLowerCase() === 'g') {
      e.preventDefault()
      if (e.shiftKey) {
        if (editor.selectedIds.length !== 1) return ElMessage.warning('请选择一个组再解组')
        editor.ungroup(editor.selectedIds[0])
        ElMessage.success('已解组')
      } else {
        if (editor.selectedIds.length < 2) return ElMessage.warning('至少选择 2 个对象才能打组')
        editor.groupInstances(editor.selectedIds)
        ElMessage.success('已打组')
      }
    }
  }

  window.addEventListener('keydown', handler)
  return () => window.removeEventListener('keydown', handler)
}
