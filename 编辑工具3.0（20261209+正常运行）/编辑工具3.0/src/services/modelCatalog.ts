/** 从 public/models/_index.json 载入参考项目模型清单 */
import type { ModelItem } from '@/types'
import { assetUrl } from '@/utils/common'

let cache: ModelItem[] | null = null

export async function loadModelCatalog(): Promise<ModelItem[]> {
  if (cache) return cache
  const res = await fetch(assetUrl('models/_index.json'), { cache: 'no-cache' })
  if (!res.ok) throw new Error('模型清单载入失败：models/_index.json')
  const list = (await res.json()) as ModelItem[]
  cache = list.map((m) => ({
    ...m,
    modelUrl: m.modelUrl.startsWith('http') ? m.modelUrl : assetUrl(m.modelUrl),
    cover: m.cover ? assetUrl(m.cover) : undefined
  }))
  return cache
}

/** 载入示例场景清单 */
export interface SampleScene {
  name: string
  folder: string
  url: string
  cover: string
}
export async function loadSampleManifest(): Promise<SampleScene[]> {
  try {
    const res = await fetch(assetUrl('samples/manifest.json'))
    if (!res.ok) return []
    const list = (await res.json()) as SampleScene[]
    return list.map((s) => ({ ...s, url: assetUrl(s.url), cover: s.cover ? assetUrl(s.cover) : '' }))
  } catch {
    return []
  }
}
