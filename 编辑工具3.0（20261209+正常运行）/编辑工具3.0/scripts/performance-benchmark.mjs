import { chromium } from '@playwright/test'

const URL = 'http://localhost:5182/'
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const cdp = await page.context().newCDPSession(page)
await cdp.send('Performance.enable')

const readMetrics = async () => {
  const { metrics } = await cdp.send('Performance.getMetrics')
  return Object.fromEntries(metrics.map((m) => [m.name, m.value]))
}
const idleCpu = async (seconds) => {
  const a = await readMetrics()
  await page.waitForTimeout(seconds * 1000)
  const b = await readMetrics()
  return {
    taskCpuPct: +(((b.TaskDuration - a.TaskDuration) / seconds) * 100).toFixed(1),
    scriptCpuPct: +(((b.ScriptDuration - a.ScriptDuration) / seconds) * 100).toFixed(1),
    layoutCpuPct: +(((b.LayoutDuration - a.LayoutDuration) / seconds) * 100).toFixed(1)
  }
}
const waitEditor = async () => {
  await page.getByRole('button', { name: '项目列表' }).waitFor({ timeout: 30000 })
}
const loadingDone = async () => {
  await page.locator('.loading-mask').waitFor({ state: 'hidden', timeout: 90000 })
}
const openScene = async (name) => {
  await page.getByRole('tab', { name: '场景库' }).click()
  const search = page.getByPlaceholder('搜索场景名称 / 标签')
  await search.fill(name)
  await page.waitForTimeout(300)
  const t0 = Date.now()
  await page.locator('.scene-card').filter({ hasText: name }).first().click()
  await loadingDone()
  const elapsed = Date.now() - t0
  await page.waitForTimeout(800)
  const count = await page.locator('.viewport-footer').innerText()
  return { elapsed, count }
}

const t0 = Date.now()
await page.goto(URL, { waitUntil: 'load' })
const loadMs = Date.now() - t0
await page.waitForTimeout(800)
const nav = await page.evaluate(() => {
  const n = performance.getEntriesByType('navigation')[0]
  const paint = performance.getEntriesByType('paint').map((p) => ({ name: p.name, start: Math.round(p.startTime) }))
  return { domContentLoaded: Math.round(n.domContentLoadedEventEnd), loadEvent: Math.round(n.loadEventEnd), paint, domNodes: document.querySelectorAll('*').length }
})
const initIdle = await idleCpu(2)
console.log('INITIAL', { loadMs, ...nav, ...initIdle })

const tEnter = Date.now()
await page.getByRole('button', { name: '进入编辑' }).first().click()
await waitEditor()
const enterMs = Date.now() - tEnter
await page.waitForTimeout(600)
const editorIdle = await idleCpu(2)
console.log('EDITOR_ENTER', { enterMs, domNodes: await page.locator('*').count(), ...editorIdle })

const small = await openScene('桌瓶')
const smallIdle = await idleCpu(2)
console.log('SCENE_SMALL', { ...small, domNodes: await page.locator('*').count(), treeNodes: await page.locator('.el-tree-node').count(), ...smallIdle })

const large = await openScene('全景-光达站')
console.log('SCENE_LARGE', { ...large, domNodes: await page.locator('*').count(), treeNodes: await page.locator('.el-tree-node').count() })
console.log('SCENE_LARGE_IDLE', await idleCpu(3))

await page.screenshot({ path: '/tmp/se-benchmark-large.png' })
await browser.close()
