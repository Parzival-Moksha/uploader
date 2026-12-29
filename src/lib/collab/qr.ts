/**
 * Local QR encoder for room invites and world links (byte mode, correction M, versions 1-10, up to 213 bytes).
 * A link can grant entry, so the picture must be drawn without sending the link to an outside service.
 * Follows ISO/IEC 18004 (structure after Project Nayuki's reference encoder), checked module for module
 * against segno in src/lib/__tests__/collab-qr.test.ts.
 */

/** Per version, error correction M: [EC codewords per block, [blocks, data codewords][] ]. */
const ECC_M: Record<number, [number, Array<[number, number]>]> = {
  1: [10, [[1, 16]]],
  2: [16, [[1, 28]]],
  3: [26, [[1, 44]]],
  4: [18, [[2, 32]]],
  5: [24, [[2, 43]]],
  6: [16, [[4, 27]]],
  7: [18, [[4, 31]]],
  8: [22, [[2, 38], [2, 39]]],
  9: [22, [[3, 36], [2, 37]]],
  10: [26, [[4, 43], [1, 44]]],
}
const ALIGN: Record<number, number[]> = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
}
const MAX_VERSION = 10

export interface QrCode {
  version: number
  mask: number
  size: number
  /** modules[y][x], true = dark. */
  modules: boolean[][]
}

function dataCodewords(version: number): number {
  return ECC_M[version][1].reduce((sum, [blocks, data]) => sum + blocks * data, 0)
}

function gfMul(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root)
      if (j + 1 < degree) result[j] ^= result[j + 1]
    }
    root = gfMul(root, 0x02)
  }
  return result
}

function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor) })
  }
  return result
}

function utf8(text: string): number[] {
  return Array.from(new TextEncoder().encode(text))
}

/** Encodes text (UTF-8, byte mode, level M). mask: 0-7, or omit to pick the lowest-penalty one. */
export function encodeQr(text: string, forcedMask?: number): QrCode {
  const bytes = utf8(text)
  let version = 1
  for (; version <= MAX_VERSION; version++) {
    const ccBits = version <= 9 ? 8 : 16
    if (4 + ccBits + bytes.length * 8 <= dataCodewords(version) * 8) break
  }
  if (version > MAX_VERSION) throw new Error('qr: text too long')
  const capacity = dataCodewords(version) * 8

  // Data bits: mode, count, bytes, terminator, pad to a byte, pad codewords.
  const bits: number[] = []
  const put = (value: number, length: number) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1) }
  put(0b0100, 4)
  put(bytes.length, version <= 9 ? 8 : 16)
  for (const b of bytes) put(b, 8)
  put(0, Math.min(4, capacity - bits.length))
  put(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0))

  // Blocks, error correction, interleaving.
  const [ecLen, groups] = ECC_M[version]
  const divisor = rsDivisor(ecLen)
  const blocks: Array<{ data: number[]; ec: number[] }> = []
  let offset = 0
  for (const [count, length] of groups) {
    for (let k = 0; k < count; k++) {
      const part = data.slice(offset, offset + length)
      offset += length
      blocks.push({ data: part, ec: rsRemainder(part, divisor) })
    }
  }
  const codewords: number[] = []
  const maxData = Math.max(...blocks.map(b => b.data.length))
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) codewords.push(b.data[i])
  for (let i = 0; i < ecLen; i++) for (const b of blocks) codewords.push(b.ec[i])

  const size = version * 4 + 17
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const setFn = (x: number, y: number, dark: boolean) => { modules[y][x] = dark; isFunction[y][x] = true }

  // Timing, finders, alignment, format (reserved), version.
  for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0) }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy
        if (x < 0 || x >= size || y < 0 || y >= size) continue
        const dist = Math.max(Math.abs(dx), Math.abs(dy))
        setFn(x, y, dist !== 2 && dist !== 4)
      }
    }
  }
  const align = ALIGN[version]
  const last = align.length - 1
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) setFn(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }
  const drawFormat = (mask: number) => {
    const value = (0 << 3) | mask // level M = 00
    let rem = value
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const f = ((value << 10) | rem) ^ 0x5412
    const bit = (i: number) => ((f >>> i) & 1) !== 0
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(i))
    setFn(8, 7, bit(6))
    setFn(8, 8, bit(7))
    setFn(7, 8, bit(8))
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i))
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(i))
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(i))
    setFn(8, size - 8, true)
  }
  drawFormat(0)
  if (version >= 7) {
    let rem = version
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const v = (version << 12) | rem
    for (let i = 0; i < 18; i++) {
      const dark = ((v >>> i) & 1) !== 0
      const a = size - 11 + (i % 3), b = Math.floor(i / 3)
      setFn(a, b, dark)
      setFn(b, a, dark)
    }
  }

  // Codewords, zigzag from the bottom right.
  let bitIndex = 0
  const totalBits = codewords.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? size - 1 - vert : vert
        if (isFunction[y][x] || bitIndex >= totalBits) continue
        modules[y][x] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0
        bitIndex++
      }
    }
  }

  const applyMask = (mask: number) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (isFunction[y][x]) continue
        let invert: boolean
        switch (mask) {
          case 0: invert = (x + y) % 2 === 0; break
          case 1: invert = y % 2 === 0; break
          case 2: invert = x % 3 === 0; break
          case 3: invert = (x + y) % 3 === 0; break
          case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break
          case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break
          case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break
          default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
        }
        if (invert) modules[y][x] = !modules[y][x]
      }
    }
  }

  let mask = forcedMask ?? -1
  if (mask < 0) {
    let best = Infinity
    for (let m = 0; m < 8; m++) {
      applyMask(m)
      drawFormat(m)
      const score = penalty(modules)
      if (score < best) { best = score; mask = m }
      applyMask(m) // undo (XOR)
    }
  }
  applyMask(mask)
  drawFormat(mask)
  return { version, mask, size, modules }
}

function penalty(modules: boolean[][]): number {
  const size = modules.length
  let result = 0
  const addHistory = (run: number, history: number[]) => {
    if (history[0] === 0) run += size
    history.pop()
    history.unshift(run)
  }
  const countPatterns = (h: number[]) => {
    const n = h[1]
    const core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n
    return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0)
  }
  const terminate = (color: boolean, run: number, history: number[]) => {
    if (color) { addHistory(run, history); run = 0 }
    run += size
    addHistory(run, history)
    return countPatterns(history)
  }
  for (const vertical of [false, true]) {
    for (let a = 0; a < size; a++) {
      let color = false
      let run = 0
      const history = [0, 0, 0, 0, 0, 0, 0]
      for (let b = 0; b < size; b++) {
        const dark = vertical ? modules[b][a] : modules[a][b]
        if (dark === color) {
          run++
          if (run === 5) result += 3
          else if (run > 5) result++
        } else {
          addHistory(run, history)
          if (!color) result += countPatterns(history) * 40
          color = dark
          run = 1
        }
      }
      result += terminate(color, run, history) * 40
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x]
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) result += 3
    }
  }
  let dark = 0
  for (const row of modules) for (const m of row) if (m) dark++
  const total = size * size
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1
  return result + k * 10
}

/** An SVG path (one unit per module, a 4-module quiet zone included in the viewBox the caller sets). */
export function qrSvgPath(code: QrCode, quiet = 4): string {
  const parts: string[] = []
  code.modules.forEach((row, y) => {
    row.forEach((dark, x) => { if (dark) parts.push(`M${x + quiet} ${y + quiet}h1v1h-1z`) })
  })
  return parts.join('')
}

/** An inline image for both the share panel and the QR field in tool replies.
 * Only the generated path and integer dimensions enter the SVG. Keep Copy available on overlong links. */
export function worldQrImage(link: string): string | undefined {
  if (!link || link.length > 213 || utf8(link).length > 213) return undefined
  const code = encodeQr(link)
  const box = code.size + 8
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box * 16}" height="${box * 16}" viewBox="0 0 ${box} ${box}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path fill="black" d="${qrSvgPath(code)}"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
