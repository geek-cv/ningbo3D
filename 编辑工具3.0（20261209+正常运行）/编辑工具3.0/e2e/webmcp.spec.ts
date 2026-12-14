import { test, expect } from '@playwright/test'

const P0_TOOLS = ['scene.get_summary', 'scene.find_objects', 'scene.get_object', 'workspace.get_status']

test('WebMCP P0 只读工具注册并可调用', async ({ page }) => {
  await page.goto('/?webmcp=1')
  await expect(page.locator('header').first()).toContainText('三维场景编辑工具')

  // 等 Polyfill 安装 + 工具注册完成
  await page.waitForFunction(
    async (names) => {
      const context = (document as any).modelContext
      if (!context) return false
      const tools = await context.getTools()
      return names.every((name) => tools.some((tool) => tool.name === name))
    },
    P0_TOOLS,
    { timeout: 20_000 }
  )

  const tools = await page.evaluate(async () => {
    const context = (document as any).modelContext
    return (await context.getTools()).map((tool) => tool.name)
  })
  for (const name of P0_TOOLS) expect(tools).toContain(name)

  // 概览工具返回可解析的 JSON，且是只读结果
  const summary = await page.evaluate(async () => {
    const context = (document as any).modelContext
    const tool = (await context.getTools()).find((item) => item.name === 'scene.get_summary')!
    return JSON.parse(await context.executeTool(tool))
  })
  expect(summary.ok).toBe(true)
  expect(summary.data.project.name).toBeTruthy()
  expect(summary.data.counts).toHaveProperty('instances')
  expect(summary.data.workspace).toHaveProperty('status')

  // 目录状态工具可调用
  const workspace = await page.evaluate(async () => {
    const context = (document as any).modelContext
    const tool = (await context.getTools()).find((item) => item.name === 'workspace.get_status')!
    return JSON.parse(await context.executeTool(tool))
  })
  expect(workspace.ok).toBe(true)
  expect(workspace.data).toHaveProperty('status')
  expect(workspace.data).toHaveProperty('canSave')

  // 缺少参数时返回结构化错误，而不是抛异常
  const badObject = await page.evaluate(async () => {
    const context = (document as any).modelContext
    const tool = (await context.getTools()).find((item) => item.name === 'scene.get_object')!
    return JSON.parse(await context.executeTool(tool, {}))
  })
  expect(badObject.ok).toBe(false)
  expect(badObject.error.code).toBe('INVALID_INPUT')
})

test('WebMCP P0 工具能读取真实打开的样例场景', async ({ page }) => {
  await page.goto('/?webmcp=1')
  await page.getByRole('button', { name: '进入编辑' }).first().click()
  await page.getByRole('tab', { name: '场景库' }).click()
  await page.locator('.scene-card').filter({ hasText: '桌瓶' }).first().click()
  await page.waitForFunction(() => {
    const text = document.querySelector('header')?.textContent || ''
    return /实例\s*[1-9]/.test(text)
  })

  const summary = await page.evaluate(async () => {
    const context = (document as any).modelContext
    const tool = (await context.getTools()).find((item: any) => item.name === 'scene.get_summary')
    return JSON.parse(await context.executeTool(tool))
  })
  expect(summary.ok).toBe(true)
  expect(summary.data.scene.name).toBe('桌瓶')
  expect(summary.data.counts.instances).toBeGreaterThan(0)

  const found = await page.evaluate(async () => {
    const context = (document as any).modelContext
    const tool = (await context.getTools()).find((item: any) => item.name === 'scene.find_objects')
    return JSON.parse(await context.executeTool(tool, { query: '桌', maxResults: 10 }))
  })
  expect(found.ok).toBe(true)
  expect(found.data.totalMatched).toBeGreaterThan(0)
  expect(found.data.items[0]).toHaveProperty('path')

  const detail = await page.evaluate(async (id) => {
    const context = (document as any).modelContext
    const tool = (await context.getTools()).find((item: any) => item.name === 'scene.get_object')
    return JSON.parse(await context.executeTool(tool, { id }))
  }, found.data.items[0].id)
  expect(detail.ok).toBe(true)
  expect(detail.data.pathIds.length).toBeGreaterThan(0)
  expect(detail.data).toHaveProperty('approxWorldPosition')
})
