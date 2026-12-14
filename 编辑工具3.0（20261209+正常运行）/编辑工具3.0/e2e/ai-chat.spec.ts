import { test, expect } from '@playwright/test'
import * as XLSX from 'xlsx'

async function enterEditor(page: import('@playwright/test').Page) {
  await page.goto('/?webmcp=1')
  await page.getByRole('button', { name: '进入编辑' }).first().click()
  await page.getByRole('button', { name: 'AI 对话' }).click()
  await expect(page.locator('.ai-panel')).toBeVisible()
}

test('编辑页 AI 面板可直接调用 MCP 工具', async ({ page }) => {
  await enterEditor(page)
  await page.locator('.suggestions button', { hasText: '场景概览' }).click()

  const tool = page.locator('.tool-card').first()
  await expect(tool).toContainText('scene.get_summary')
  await expect(tool).toContainText('成功')
  await expect(tool).toContainText('实例')

  // 按 JSON Schema 生成的表单可直接填写并执行
  await page.locator('.tool-chip', { hasText: '按条件查找场景对象' }).click()
  await expect(page.locator('.quick-form')).toBeVisible()
  await page.locator('.quick-form .el-input__inner').first().fill('隧道')
  await page.getByRole('button', { name: '执行工具' }).click()
  await expect(page.locator('.tool-card', { hasText: 'scene.find_objects' })).toContainText('成功')
})

test('配置模型后对话可触发 MCP 工具调用', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scene-editor-3.0:ai-config',
      JSON.stringify({
        baseUrl: 'http://localhost:5181/mock-llm/v1',
        model: 'mock-model',
        temperature: 0.2
      })
    )
  })

  let requests = 0
  await page.route('**/mock-llm/v1/chat/completions', async (route) => {
    requests += 1
    if (requests === 1) {
      const body = route.request().postDataJSON()
      expect(body.model).toBe('mock-model')
      expect(body.tools.some((tool: any) => tool.function.name === 'scene_get_summary')).toBe(true)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  { id: 'call_1', type: 'function', function: { name: 'scene_get_summary', arguments: '{}' } }
                ]
              }
            }
          ]
        })
      })
      return
    }

    const body = route.request().postDataJSON()
    expect(body.messages.some((message: any) => message.role === 'tool')).toBe(true)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '已读取当前场景概览，实例数量与目录状态见上方工具结果。' } }]
      })
    })
  })

  await enterEditor(page)
  await page.locator('.chat-input').fill('当前场景有多少实例？')
  await page.getByRole('button', { name: '发送' }).click()

  await expect(page.locator('.tool-card').first()).toContainText('scene.get_summary')
  await expect(page.locator('.tool-card').first()).toContainText('成功')
  await expect(page.locator('.msg-assistant .bubble', { hasText: '工具结果' })).toContainText('当前场景')
})

test('对话执行中展示当前任务状态与耗时', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scene-editor-3.0:ai-config',
      JSON.stringify({
        baseUrl: 'http://localhost:5181/mock-llm/v1',
        model: 'mock-model',
        temperature: 0.2
      })
    )
  })

  let requests = 0
  await page.route('**/mock-llm/v1/chat/completions', async (route) => {
    requests += 1
    if (requests === 1) {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  { id: 'call_1', type: 'function', function: { name: 'scene_get_summary', arguments: '{}' } }
                ]
              }
            }
          ]
        })
      })
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 600))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '已读取场景概览。' } }]
      })
    })
  })

  await enterEditor(page)
  await page.locator('.chat-input').fill('当前场景有多少实例？')
  await page.getByRole('button', { name: '发送' }).click()

  const running = page.locator('.running-card')
  await expect(running).toBeVisible()
  await expect(running).toContainText('模型正在分析')
  await expect(running).toContainText(/第\s*1\/30\s*轮/)
  await expect(page.locator('.chat-input')).toBeDisabled()

  await expect(page.locator('.tool-card').first()).toContainText('scene.get_summary')
  await expect(page.locator('.msg-assistant .bubble', { hasText: '已读取场景概览' })).toBeVisible()
  await expect(running).toBeHidden()
  await expect(page.locator('.chat-input')).toBeEnabled()
})

test('工具调用超过四轮后仍继续完成对话', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scene-editor-3.0:ai-config',
      JSON.stringify({
        baseUrl: 'http://localhost:5181/mock-llm/v1',
        model: 'mock-model',
        temperature: 0.2
      })
    )
  })

  let requests = 0
  await page.route('**/mock-llm/v1/chat/completions', async (route) => {
    requests += 1
    if (requests <= 7) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: `call_${requests}`,
                    type: 'function',
                    function: { name: 'scene_get_summary', arguments: '{}' }
                  }
                ]
              }
            }
          ]
        })
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '已完成 7 轮工具调用，场景读取完成。' } }]
      })
    })
  })

  await enterEditor(page)
  await page.locator('.chat-input').fill('连续读取七次场景概览后汇总')
  await page.getByRole('button', { name: '发送' }).click()

  await expect(page.locator('.tool-card')).toHaveCount(7, { timeout: 15_000 })
  await expect(page.locator('.msg-assistant .bubble', { hasText: '已完成 7 轮工具调用' })).toBeVisible()
  await expect(page.locator('.msg-assistant .bubble', { hasText: '对话失败' })).toHaveCount(0)
  expect(requests).toBe(8)
})


test('对话支持上传并解析 Excel 表格', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'scene-editor-3.0:ai-config',
      JSON.stringify({
        baseUrl: 'http://localhost:5181/mock-llm/v1',
        model: 'mock-model',
        temperature: 0.2
      })
    )
  })

  let capturedMessages: any[] = []
  await page.route('**/mock-llm/v1/chat/completions', async (route) => {
    const body = route.request().postDataJSON()
    capturedMessages = body?.messages || []
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { role: 'assistant', content: '表格已读取：设备清单包含 2 个工作表。' } }]
      })
    })
  })

  await enterEditor(page)

  const workbook = XLSX.utils.book_new()
  const deviceSheet = XLSX.utils.aoa_to_sheet([
    ['设备名称', '类型', '数量'],
    ['信号机', '信号', 12],
    ['转辙机', '轨道', 6]
  ])
  const cameraSheet = XLSX.utils.aoa_to_sheet([
    ['相机', '位置'],
    ['CAM-01', '站台'],
    ['CAM-02', '通道']
  ])
  XLSX.utils.book_append_sheet(workbook, deviceSheet, '设备清单')
  XLSX.utils.book_append_sheet(workbook, cameraSheet, '相机点位')
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })

  await page.locator('.excel-file-input').setInputFiles({
    name: '车站设备表.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer
  })

  await expect(page.locator('.composer-file')).toContainText('车站设备表.xlsx')
  await expect(page.locator('.composer-file')).toContainText('2 表 · 6 行')

  await page.getByTitle('预览解析结果').click()
  await expect(page.locator('.excel-preview-card')).toBeVisible()
  await expect(page.locator('.excel-preview-sub')).toContainText('6 行')
  await expect(page.locator('.excel-table')).toContainText('设备名称')
  await expect(page.locator('.excel-table')).toContainText('信号机')
  await page.locator('.excel-tab', { hasText: '相机点位' }).click()
  await expect(page.locator('.excel-table')).toContainText('CAM-01')
  await page.locator('.excel-preview-card .link').click()

  await page.locator('.chat-input').fill('汇总这两个工作表')
  await page.getByRole('button', { name: '发送' }).click()
  await expect(page.locator('.bubble-file')).toContainText('车站设备表.xlsx')
  await expect(page.locator('.msg-assistant .bubble', { hasText: '表格已读取' })).toBeVisible()

  const userMessage = capturedMessages.find((message) => message.role === 'user')
  expect(userMessage?.content).toContain('【用户上传的 Excel 表格】车站设备表.xlsx')
  expect(userMessage?.content).toContain('设备名称')
  expect(userMessage?.content).toContain('信号机')
  expect(userMessage?.content).toContain('相机点位')
  expect(userMessage?.content).toContain('CAM-01')
})
