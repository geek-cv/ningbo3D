import { FsAccessAdapter } from './fsAccessAdapter'
import type { StorageAdapter } from './types'

let adapter: StorageAdapter | null = null

export function getStorageAdapter(): StorageAdapter {
  if (!adapter) adapter = new FsAccessAdapter()
  return adapter
}
