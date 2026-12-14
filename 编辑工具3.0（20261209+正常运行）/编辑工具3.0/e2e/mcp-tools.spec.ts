import { test, expect } from '@playwright/test'

async function enterEditor(page: import('@playwright/test').Page) {
  await page.goto('/?webmcp=1')
  await page.getByRole('button', { name: '进入编辑' }).first().click()
  await page.getByRole('tab', { name: '场景库' }).click()
  await page.locator('.scene-card').filter({ hasText: '桌瓶' }).first().click()
  await page.waitForFunction(() => /实例\s*[1-9]/.test(document.querySelector('header')?.textContent || ''))
}

async function execute(page: import('@playwright/test').Page, name: string, input: Record<string, unknown> = {}) {
  return page.evaluate(
    async ({ name, input }) => {
      const context = (document as any).modelContext
      const tool = (await context.getTools()).find((item: any) => item.name === name)
      if (!tool) return { ok: false, error: { code: 'TOOL_NOT_FOUND', message: name } }
      return JSON.parse(await context.executeTool(tool, input))
    },
    { name, input }
  ) as Promise<any>
}

async function executeWithConfirm(
  page: import('@playwright/test').Page,
  name: string,
  input: Record<string, unknown> = {}
) {
  const pending = execute(page, name, input)
  const dialog = page.locator('.el-message-box', { hasText: name })
  await expect(dialog).toBeVisible({ timeout: 10_000 })
  await dialog.getByRole('button', { name: '允许执行' }).click()
  return pending
}

test('P1-P4 工具注册齐全且面板按分类展示', async ({ page }) => {
  await page.goto('/?webmcp=1')
  await page.getByRole('button', { name: '进入编辑' }).first().click()

  const names = await page.evaluate(async () => {
    const context = (document as any).modelContext
    return (await context.getTools()).map((tool: any) => tool.name)
  })
  const expected = [
    'view.focus_object',
    'view.frame_all',
    'view.apply_camera_preset',
    'selection.set',
    'selection.transform',
    'model.search',
    'model.get_states',
    'model.add_to_scene',
    'scene.generate_equipment_room',
    'scene.generate_station',
    'scene.generate_track',
    'object.set_transform',
    'object.rename',
    'object.set_label',
    'object.set_visible',
    'object.set_locked',
    'object.set_state',
    'history.undo',
    'history.redo',
    'scene.save',
    'scene.list_backups',
    'scene.restore_backup',
    'scene.validate',
    'scene.get_camera_state'
  ]
  for (const name of expected) expect(names).toContain(name)
  expect(names.length).toBeGreaterThanOrEqual(28)

  await page.getByRole('button', { name: 'AI 对话' }).click()
  await expect(page.locator('.ai-badge')).toContainText('MCP · 28')
  await expect(page.locator('.category-tab')).toHaveCount(6)
  await expect(page.locator('.category-tab.active')).toContainText('查询诊断')
  await expect(page.locator('.quick-tool-grid .tool-chip')).toHaveCount(6)

  await page.locator('.category-tab', { hasText: '场景编辑' }).click()
  await expect(page.locator('.quick-tool-grid .tool-chip')).toHaveCount(6)
  await page.locator('.tool-search input').fill('标签')
  await expect(page.locator('.quick-tool-grid .tool-chip')).toHaveCount(1)
})

test('P1/P3/P4 工具可执行且写操作经过确认', async ({ page }) => {
  await enterEditor(page)

  const found = await execute(page, 'scene.find_objects', { query: '桌', maxResults: 5 })
  expect(found.ok).toBe(true)
  const id = found.data.items[0].id as string

  const selected = await execute(page, 'selection.set', { ids: [id] })
  expect(selected.ok).toBe(true)
  expect(selected.data.count).toBe(1)

  const focus = await execute(page, 'view.focus_object', { id })
  expect(focus.ok).toBe(true)
  expect(focus.data.id).toBe(id)

  const camera = await execute(page, 'scene.get_camera_state')
  expect(camera.ok).toBe(true)
  expect(camera.data.position).toHaveLength(3)

  const validate = await execute(page, 'scene.validate')
  expect(validate.ok).toBe(true)
  expect(validate.data.counts).toHaveProperty('errors')
  expect(validate.data.nodeCount).toBeGreaterThan(0)

  const rename = await executeWithConfirm(page, 'object.rename', { id, name: 'AI重命名测试' })
  expect(rename.ok).toBe(true)
  expect(rename.data.newName).toBe('AI重命名测试')

  const undo = await executeWithConfirm(page, 'history.undo')
  expect(undo.ok).toBe(true)

  const after = await execute(page, 'scene.get_object', { id })
  expect(after.ok).toBe(true)
  expect(after.data.name).not.toBe('AI重命名测试')
})

test('P2 模型检索与加入场景可执行', async ({ page }) => {
  await enterEditor(page)

  const models = await execute(page, 'model.search', { query: '圆木桌' })
  expect(models.ok).toBe(true)
  expect(models.data.items.length).toBeGreaterThan(0)
  const modelId = models.data.items[0].id as string

  const states = await execute(page, 'model.get_states', { modelId })
  expect(states.ok).toBe(true)
  expect(Array.isArray(states.data.aspects)).toBe(true)

  const add = await executeWithConfirm(page, 'model.add_to_scene', { modelId, position: [1, 0, 1] })
  expect(add.ok).toBe(true)
  expect(add.data.id).toBeTruthy()

  const detail = await execute(page, 'scene.get_object', { id: add.data.id })
  expect(detail.ok).toBe(true)
  expect(detail.data.modelId).toBe(modelId)

  const undo = await executeWithConfirm(page, 'history.undo')
  expect(undo.ok).toBe(true)
})
