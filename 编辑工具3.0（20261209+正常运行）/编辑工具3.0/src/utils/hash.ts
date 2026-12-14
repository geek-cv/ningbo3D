/**
 * SHA-256 计算（含非安全上下文降级实现）
 * ------------------------------------------------------------
 * 浏览器只在「安全上下文」（https / localhost / 127.0.0.1）下提供 crypto.subtle；
 * 通过局域网 IP 或 http 域名访问时 crypto.subtle 为 undefined，直接调用会抛出
 * "Cannot read properties of undefined (reading 'digest')"。
 * 这里优先使用原生实现，不可用时退回纯 JS 增量实现，保证任何部署方式都能上传模型。
 */

/** 轮常量（SHA-256 前 64 个质数立方根小数部分） */
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
])

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n))
}

/** 增量 SHA-256，便于分块处理大文件时不卡住主线程 */
export class Sha256 {
  private h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ])
  private w = new Uint32Array(64)
  /** 未满 64 字节的残留数据 */
  private buffer = new Uint8Array(64)
  private bufferLength = 0
  private totalLength = 0

  update(data: Uint8Array) {
    this.totalLength += data.length
    let offset = 0
    // 先补满上次残留
    if (this.bufferLength) {
      const needed = 64 - this.bufferLength
      if (data.length < needed) {
        this.buffer.set(data, this.bufferLength)
        this.bufferLength += data.length
        return this
      }
      this.buffer.set(data.subarray(0, needed), this.bufferLength)
      this.compress(this.buffer, 0)
      this.bufferLength = 0
      offset = needed
    }
    while (offset + 64 <= data.length) {
      this.compress(data, offset)
      offset += 64
    }
    if (offset < data.length) {
      this.buffer.set(data.subarray(offset), 0)
      this.bufferLength = data.length - offset
    }
    return this
  }

  digest(): Uint8Array {
    const bitLen = this.totalLength * 8
    const rest = this.bufferLength
    const padLen = rest < 56 ? 64 : 128
    const tail = new Uint8Array(padLen)
    tail.set(this.buffer.subarray(0, rest))
    tail[rest] = 0x80
    const view = new DataView(tail.buffer)
    view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000))
    view.setUint32(padLen - 4, bitLen >>> 0)
    for (let i = 0; i < padLen; i += 64) this.compress(tail, i)

    const out = new Uint8Array(32)
    const outView = new DataView(out.buffer)
    this.h.forEach((v, i) => outView.setUint32(i * 4, v))
    return out
  }

  private compress(chunk: Uint8Array, offset: number) {
    const view = new DataView(chunk.buffer, chunk.byteOffset + offset, 64)
    const W = this.w
    for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(i * 4)
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0
    }

    const H = this.h
    let a = H[0]
    let b = H[1]
    let c = H[2]
    let d = H[3]
    let e = H[4]
    let f = H[5]
    let g = H[6]
    let h = H[7]
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }

    H[0] = (H[0] + a) >>> 0
    H[1] = (H[1] + b) >>> 0
    H[2] = (H[2] + c) >>> 0
    H[3] = (H[3] + d) >>> 0
    H[4] = (H[4] + e) >>> 0
    H[5] = (H[5] + f) >>> 0
    H[6] = (H[6] + g) >>> 0
    H[7] = (H[7] + h) >>> 0
  }
}

function toHex(bytes: Uint8Array): string {
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0')
  return hex
}

/** 原生 crypto.subtle 是否可用（非安全上下文下为 undefined） */
export function hasSubtleCrypto(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle?.digest)
}

/** 计算 ArrayBuffer 的 SHA-256，返回小写十六进制字符串 */
export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (hasSubtleCrypto()) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', buffer)
      return toHex(new Uint8Array(digest))
    } catch (e) {
      console.warn('[hash] 原生 SHA-256 失败，改用 JS 实现', e)
    }
  }
  return toHex(new Sha256().update(new Uint8Array(buffer)).digest())
}

/** 计算 Blob 的 SHA-256；无原生实现时按 4MB 分块增量计算，避免阻塞界面 */
export async function sha256HexOfBlob(blob: Blob, onProgress?: (percent: number) => void): Promise<string> {
  if (hasSubtleCrypto()) {
    try {
      return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())))
    } catch (e) {
      console.warn('[hash] 原生 SHA-256 失败，改用 JS 实现', e)
    }
  }
  const CHUNK = 4 * 1024 * 1024
  const total = blob.size || 1
  const hasher = new Sha256()
  for (let start = 0; start < blob.size; start += CHUNK) {
    const end = Math.min(blob.size, start + CHUNK)
    hasher.update(new Uint8Array(await blob.slice(start, end).arrayBuffer()))
    onProgress?.(Math.min(100, Math.round((end / total) * 100)))
    // 让出主线程，避免大文件计算期间界面无响应
    await new Promise((r) => setTimeout(r, 0))
  }
  return toHex(hasher.digest())
}
