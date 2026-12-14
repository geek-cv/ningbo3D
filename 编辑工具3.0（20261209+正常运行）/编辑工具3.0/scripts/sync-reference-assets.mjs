/**
 * 同步参考项目模型资源
 * ------------------------------------------------------------
 * 把参考项目（scene-editor-dist）中的全部 GLB 模型、封面图、模型元数据 JSON
 * 拷贝到新工程的 public/models 下，并生成前端直接消费的模型清单 _index.json。
 * 同时挑选若干示例场景拷贝到 public/samples，供场景库「打开示例场景」使用。
 *
 * 用法：node scripts/sync-reference-assets.mjs [参考项目根目录]
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC =
  process.argv[2] ||
  '/Users/jinguiwang/Documents/0.Daily/2026 年/26.中车-宁慈线项目智能运维系统三维授权技术服务/2.工作推进/scene-editor-dist'

const srcModels = path.join(SRC, 'static/models')
const srcScenes = path.join(SRC, 'static/scenes')
const dstModels = path.join(ROOT, 'public/models')
const dstSamples = path.join(ROOT, 'public/samples')

if (!fs.existsSync(srcModels)) {
  console.error('参考模型目录不存在：', srcModels)
  process.exit(1)
}

fs.mkdirSync(dstModels, { recursive: true })
fs.mkdirSync(dstSamples, { recursive: true })

const files = fs.readdirSync(srcModels)
let copied = 0
for (const f of files) {
  const from = path.join(srcModels, f)
  if (!fs.statSync(from).isFile()) continue
  const to = path.join(dstModels, f)
  if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) {
    fs.copyFileSync(from, to)
    copied++
  }
}

/** 读取全部模型元数据，组装清单 */
const metas = files
  .filter((f) => f.endsWith('.json') && f !== '_list.json')
  .map((f) => JSON.parse(fs.readFileSync(path.join(srcModels, f), 'utf8')))
  .filter((m) => m && m.id && m.name)

const manifest = metas
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((m) => ({
    id: m.id,
    name: m.name,
    categories: m.categories || {},
    boundingBox: m.boundingBox || { position: [0, 0, 0], size: [1, 1, 1] },
    description: m.description || '',
    stateAspects: m.stateAspects || [],
    tags: m.tags || [],
    modelUrl: `models/${m.name}.glb`,
    cover: fs.existsSync(path.join(srcModels, `${m.name}.jpg`)) ? `models/${m.name}.jpg` : undefined
  }))

fs.writeFileSync(path.join(dstModels, '_index.json'), JSON.stringify(manifest, null, 2))
console.log(`模型资源同步完成：${manifest.length} 个模型，本次拷贝 ${copied} 个文件`)

/* ---------------- 示例场景 ---------------- */
const sampleList = [
  { name: '桌瓶', file: '桌瓶.json' },
  { name: '自建场景1', file: '自建场景1.json' },
  { name: '4道岔（股道类型）', folder: '车站股道类型', file: '车站股道类型/4道岔.json' },
  { name: '宁机柜ATS（宁波8号线）', folder: '宁波地铁8号线', file: '宁波地铁8号线/宁机柜ATS.json' },
  { name: '长沙机柜48U', file: '长沙机柜48U.json' },
  { name: '信号设备室-光达站', file: '信号设备室-光达站.json' },
  { name: '模板车站', file: '模板车站.json' },
  { name: '全景-光达站', folder: '全景车站v1', file: '全景车站v1/光达.json' }
]

const samples = []
for (const s of sampleList) {
  const from = path.join(srcScenes, s.file)
  if (!fs.existsSync(from)) continue
  const outName = path.basename(s.file)
  fs.copyFileSync(from, path.join(dstSamples, outName))
  const coverName = outName.replace(/\.json$/, '.jpg')
  const coverFrom = path.join(path.dirname(from), coverName)
  const hasCover = fs.existsSync(coverFrom)
  if (hasCover) fs.copyFileSync(coverFrom, path.join(dstSamples, coverName))
  samples.push({
    name: s.name,
    folder: s.folder || '',
    url: `samples/${outName}`,
    cover: hasCover ? `samples/${coverName}` : ''
  })
}
fs.writeFileSync(
  path.join(dstSamples, 'manifest.json'),
  JSON.stringify(samples, null, 2)
)

/** 项目配置（分类 + 生成参数）也一并拷入 src/data，作为新建项目的种子 */
const projectJson = path.join(SRC, 'static/project.json')
if (fs.existsSync(projectJson)) {
  fs.mkdirSync(path.join(ROOT, 'src/data'), { recursive: true })
  fs.copyFileSync(projectJson, path.join(ROOT, 'src/data/project-config.seed.json'))
}

console.log(`示例场景同步完成：${samples.length} 个`)
