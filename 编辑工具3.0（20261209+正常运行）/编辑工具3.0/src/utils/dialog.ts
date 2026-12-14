import { ElMessageBox } from 'element-plus'

/** 确认框：取消/关闭时返回 false，避免 async 事件处理里出现未捕获的 cancel 拒绝 */
export async function askConfirm(message: string, title: string, options: Record<string, unknown> = {}) {
  try {
    await ElMessageBox.confirm(message, title, { type: 'warning', ...options })
    return true
  } catch {
    return false
  }
}

/** 输入框：取消/关闭时返回 null */
export async function askInput(message: string, title: string, options: Record<string, unknown> = {}) {
  try {
    const { value } = await ElMessageBox.prompt(message, title, options)
    return value as string
  } catch {
    return null
  }
}
