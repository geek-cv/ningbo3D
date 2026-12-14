import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'

async function enterEditor(page: Page) {
  await page.goto('/')
  const enter = page.getByRole('button', { name: '进入编辑' }).first()
  test.skip(!(await enter.count()), '当前环境没有可进入的项目')
  await enter.click()
  await expect(page.getByRole('button', { name: '项目列表' })).toBeVisible({ timeout: 20_000 })
}

async function openScene(page: Page, name: string) {
  await page.getByRole('tab', { name: '场景库' }).click()
  await page.getByPlaceholder('搜索场景名称 / 标签').fill(name)
  await page.waitForTimeout(200)
  await page.locator('.scene-card').filter({ hasText: name }).first().click()
  await page.locator('.loading-mask').waitFor({ state: 'hidden', timeout: 60_000 })
  await page.waitForTimeout(300)
}

test('管理页三模块可检索并切换布局', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.manage-header')).toContainText('三维场景编辑工具')

  await page.locator('.module-tabs .tab').filter({ hasText: '模型库管理' }).click()
  const modelSearch = page.getByPlaceholder('按模型名称 / ID / 描述 / 标签检索…')
  await expect(modelSearch).toBeVisible()
  const modelCount = page.locator('.model-manage .module-toolbar .count')
  const before = Number((await modelCount.innerText()).match(/共\s*(\d+)/)?.[1] || 0)
  expect(before).toBeGreaterThan(0)
  await modelSearch.fill('ATS_GuiTi')
  await expect.poll(async () => Number((await modelCount.innerText()).match(/共\s*(\d+)/)?.[1] || 0)).toBeLessThan(before)
  await page.locator('.model-manage .module-toolbar .layout-toggle span').nth(1).click()
  await expect(page.locator('.model-manage .model-table')).toBeVisible()

  await page.locator('.module-tabs .tab').filter({ hasText: '场景库管理' }).click()
  const sceneSearch = page.getByPlaceholder('按场景名称 / 标签 / 描述检索…')
  await expect(sceneSearch).toBeVisible()
  await sceneSearch.fill('桌瓶')
  await page.waitForTimeout(200)
  await expect(page.locator('.scene-manage .scene-card').first()).toBeVisible()

  await page.locator('.module-tabs .tab').filter({ hasText: '项目管理' }).click()
  const projectSearch = page.getByPlaceholder('按项目名称模糊检索…')
  await expect(projectSearch).toBeVisible()
  await page.locator('.manage-page .toolbar .layout-toggle span').nth(1).click()
  await expect(page.locator('.project-table')).toBeVisible()
})

test('模型库检索、分类切换与未连接目录的禁用态', async ({ page }) => {
  await enterEditor(page)
  await expect(page.getByRole('tab', { name: '模型库' })).toHaveClass(/is-active/)
  const search = page.getByPlaceholder('搜索模型名称 / ID')
  await expect(search).toBeVisible()
  await expect(page.locator('.model-library .model-card').first()).toBeVisible()
  await search.fill('ATS_GuiTi')
  await expect(page.locator('.model-library .model-card')).toHaveCount(1)
  await search.fill('绝对不存在的模型XYZ')
  await expect(page.locator('.model-library .empty-tip')).toContainText('没有匹配的模型')
  await search.fill('')
  await page.locator('.model-library .group-tab').filter({ hasText: '机柜类型' }).click()
  await expect(page.locator('.model-library .group-tab.active')).toHaveText('机柜类型')

  // 未连接本地数据目录时：保存与上传按设计禁用
  await expect(page.locator('.editor-toolbar .save-btn')).toBeDisabled()
  await expect(page.locator('.model-library .lib-toolbar .el-button.is-disabled').first()).toBeVisible()
})

test('场景库可保存弹窗、下载 JSON、打开场景并截图', async ({ page }) => {
  await enterEditor(page)
  await page.getByRole('tab', { name: '场景库' }).click()
  await page.getByPlaceholder('搜索场景名称 / 标签').fill('桌瓶')
  await page.waitForTimeout(200)

  // 保存弹窗 UI（未连接目录时仅验证可打开与字段完整）
  await page.locator('.scene-library .lib-toolbar .el-button').first().click()
  const saveDialog = page.getByRole('dialog', { name: '保存场景' })
  await expect(saveDialog).toBeVisible()
  await expect(saveDialog.getByPlaceholder('如：信号设备室-光达站')).toBeVisible()
  await saveDialog.getByRole('button', { name: '取消' }).click()
  await expect(saveDialog).toBeHidden()

  const card = page.locator('.scene-card').filter({ hasText: '桌瓶' }).first()
  await expect(card).toBeVisible()
  const downloadPromise = page.waitForEvent('download', { timeout: 20_000 })
  await card.locator('[title="下载 JSON"]').click()
  const download = await downloadPromise
  const path = await download.path()
  expect(path).toBeTruthy()
  const data = JSON.parse(fs.readFileSync(path!, 'utf8'))
  expect(Array.isArray(data.models)).toBeTruthy()
  expect(data.models.length).toBeGreaterThan(0)

  // 打开场景后截图导出，验证按需渲染下截图链路仍可用
  await card.click()
  await page.locator('.loading-mask').waitFor({ state: 'hidden', timeout: 60_000 })
  await page.waitForTimeout(500)
  const shotPromise = page.waitForEvent('download', { timeout: 20_000 })
  await page.locator('.rail.right .rail-btn').nth(8).click()
  const shot = await shotPromise
  const shotPath = await shot.path()
  expect(shot.suggestedFilename()).toMatch(/\.jpg$/i)
  expect(fs.statSync(shotPath!).size).toBeGreaterThan(20_000)
})

test('相机点位可新增、跳转与删除', async ({ page }) => {
  await enterEditor(page)
  const panel = page.locator('.camera-panel')
  await expect(panel.locator('.title')).toContainText('相机点位（0）')
  await panel.locator('.panel-header button').click()
  const box = page.locator('.el-message-box')
  await expect(box).toBeVisible()
  await box.locator('input').fill('回归测试点位')
  await box.getByRole('button', { name: '确定' }).click()
  await expect(panel.locator('.title')).toContainText('相机点位（1）')
  await expect(panel.locator('.camera-item .name')).toHaveText('回归测试点位')

  const item = panel.locator('.camera-item').first()
  await item.hover()
  await item.locator('[title="删除"]').click()
  const confirm = page.locator('.el-message-box')
  await expect(confirm).toBeVisible()
  await confirm.getByRole('button', { name: '确定' }).click()
  await expect(panel.locator('.title')).toContainText('相机点位（0）')
})

test('大场景世界大纲默认折叠且可展开收起', async ({ page }) => {
  await enterEditor(page)
  await openScene(page, '全景-光达站')
  await expect(page.locator('.outline-panel .title')).toContainText('世界大纲（1104）')
  const treeNodes = page.locator('.outline-panel .el-tree-node')
  const folded = await treeNodes.count()
  expect(folded).toBeGreaterThan(0)
  expect(folded).toBeLessThan(300)

  await page.locator('.outline-panel .head-ops .el-icon').nth(1).click()
  await page.waitForTimeout(300)
  expect(await treeNodes.count()).toBeLessThanOrEqual(folded)

  await page.locator('.outline-panel .head-ops .el-icon').nth(0).click()
  await page.waitForTimeout(500)
  expect(await treeNodes.count()).toBeGreaterThan(1000)
})

test('批量生成弹窗三类入口与设备室生成可用', async ({ page }) => {
  await enterEditor(page)
  await page.locator('.rail.right .rail-btn').nth(5).click()
  const dialog = page.getByRole('dialog', { name: '批量生成场景' })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('tab', { name: '信号设备室' })).toBeVisible()
  await page.getByRole('tab', { name: '全景车站' }).click()
  await expect(page.getByRole('button', { name: '生成全景车站' })).toBeVisible()
  await page.getByRole('tab', { name: '轨道车站' }).click()
  await expect(page.getByRole('button', { name: '生成轨道车站' })).toBeVisible()
  await page.getByRole('tab', { name: '信号设备室' }).click()
  await page.getByRole('button', { name: '生成设备室场景' }).click()
  await page.waitForFunction(() => /实例\s*[1-9]/.test(document.querySelector('header')?.textContent || ''), null, { timeout: 60_000 })
  await expect(page.locator('.outline-panel .title')).not.toContainText('世界大纲（0）')
})
