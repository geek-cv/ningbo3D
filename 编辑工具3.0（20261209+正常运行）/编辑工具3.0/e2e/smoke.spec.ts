import { test, expect } from '@playwright/test'

/**
 * 基础回归：不依赖真实用户手势选择数据目录。
 * 覆盖「项目管理页可加载 → 进入编辑页 → 状态条/工具条渲染 → 保存弹窗可打开」。
 * 磁盘落盘链路（连接目录/原子写/备份）需在接入测试目录句柄后再补。
 */
test('项目管理页可加载并进入编辑页', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('header').first()).toContainText('三维场景编辑工具')
  const enter = page.getByRole('button', { name: '进入编辑' }).first()
  test.skip(!(await enter.count()), '当前环境没有可进入的项目')
  await enter.click()
  await expect(page.getByRole('button', { name: '项目列表' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('tab', { name: '模型库' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '场景库' })).toBeVisible()
  await expect(page.getByRole('button', { name: '保存' })).toBeVisible()
})

test('进入编辑时展示分阶段进度并最终就绪', async ({ page }) => {
  await page.goto('/')
  const enter = page.getByRole('button', { name: '进入编辑' }).first()
  test.skip(!(await enter.count()), '当前环境没有可进入的项目')
  // 人为延迟编辑面板模块，确保能稳定观察到进度遮罩
  await page.route('**/src/components/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150))
    await route.continue()
  })
  await enter.click()
  const mask = page.locator('.loading-mask')
  await expect(mask).toBeVisible()
  await expect(page.locator('.loading-label')).toContainText(/正在|编辑器已就绪/)
  await expect(page.locator('.loading-percent')).toBeVisible()
  await expect(page.locator('.loading-tip')).toContainText(/已用/)
  await expect(mask).toBeHidden({ timeout: 30_000 })
  await expect(page.locator('.viewport canvas')).toBeVisible()
})

test('保存弹窗可打开且输入框可用', async ({ page }) => {
  await page.goto('/')
  const enter = page.getByRole('button', { name: '进入编辑' }).first()
  test.skip(!(await enter.count()), '当前环境没有可进入的项目')
  await enter.click()
  const save = page.getByRole('button', { name: '保存' })
  await expect(save).toBeVisible({ timeout: 20_000 })
  test.skip(await save.isDisabled(), '未连接数据目录时保存按设计置灰')
  await save.click()
  await expect(page.getByRole('dialog', { name: '保存场景' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '场景名称' })).toBeVisible()
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.getByRole('dialog', { name: '保存场景' })).toBeHidden()
})

test('编辑页左右面板可折叠并恢复', async ({ page }) => {
  await page.goto('/')
  const enter = page.getByRole('button', { name: '进入编辑' }).first()
  test.skip(!(await enter.count()), '当前环境没有可进入的项目')
  await enter.click()
  await expect(page.getByRole('button', { name: '项目列表' })).toBeVisible({ timeout: 20_000 })

  const canvas = page.locator('.canvas-area')
  const before = await canvas.boundingBox()
  expect(before?.width).toBeGreaterThan(0)

  await page.getByRole('button', { name: '收起左侧面板' }).click()
  await expect(page.getByRole('button', { name: '展开左侧面板' })).toBeVisible()
  await page.waitForTimeout(500)
  const leftCollapsed = await canvas.boundingBox()
  expect(leftCollapsed!.width).toBeGreaterThan(before!.width + 200)

  await page.getByRole('button', { name: '收起右侧面板' }).click()
  await expect(page.getByRole('button', { name: '展开右侧面板' })).toBeVisible()
  await page.waitForTimeout(500)
  const bothCollapsed = await canvas.boundingBox()
  expect(bothCollapsed!.width).toBeGreaterThan(leftCollapsed!.width + 200)

  await page.getByRole('button', { name: '展开左侧面板' }).click()
  await page.getByRole('button', { name: '展开右侧面板' }).click()
  await expect(page.getByRole('tab', { name: '模型库' })).toBeVisible()
  await page.waitForTimeout(500)
  const restored = await canvas.boundingBox()
  expect(restored!.width).toBeLessThan(bothCollapsed!.width - 400)
})
