// ░▒▓ LOG LINES — a log that only grows, read from where the last read stopped ▓▒░
// An agent's session log can pass a gigabyte, and one text in Node ends at 537 million characters: read whole, the
// largest logs failed every time and took hundreds of megabytes with them (28 Dec). Here a log goes through one buffer:
// only a line that carries `mark` becomes text, and the page's server gets its turn after every piece.
// Server-side only.

import { promises as fs } from 'node:fs'

export interface LogLineOptions {
  /** Only lines holding this become text. */
  mark: string
  /** A line longer than this is skipped, not held (an embedded picture; the counts are short lines). */
  maxLine?: number
  /** Bytes read at a time. */
  piece?: number
}

/** Whether a line ends right before byte `offset`. If not, this is no longer the log that was read up to there. */
export async function lineEndsBefore(file: string, offset: number): Promise<boolean> {
  if (offset <= 0) return true
  const handle = await fs.open(file, 'r')
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(1), 0, 1, offset - 1)
    return bytesRead === 1 && buffer[0] === 10
  } finally {
    await handle.close()
  }
}

/**
 * Hands every whole line from byte `from` on that holds the mark to `onLine`; returns where to go on next time.
 * A last line still being written waits for its end.
 */
export async function readLogLines(file: string, from: number, { mark, maxLine = 8 << 20, piece = 1 << 20 }: LogLineOptions, onLine: (line: string) => void): Promise<number> {
  const wanted = Buffer.from(mark)
  const handle = await fs.open(file, 'r')
  try {
    const buffer = Buffer.allocUnsafe(piece)
    let at = from
    let next = from
    let held: Buffer[] = []
    let heldBytes = 0
    let tooLong = false
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, piece, at)
      if (!bytesRead) return next
      const got = buffer.subarray(0, bytesRead)
      let start = 0
      for (let end = got.indexOf(10); end >= 0; end = got.indexOf(10, start)) {
        const tail = got.subarray(start, end)
        const line = heldBytes ? Buffer.concat([...held, tail]) : tail
        if (!tooLong && line.includes(wanted)) onLine(line.toString('utf8'))
        held = []
        heldBytes = 0
        tooLong = false
        start = end + 1
        next = at + start
      }
      const rest = got.subarray(start)
      if (!tooLong && heldBytes + rest.length > maxLine) {
        tooLong = true
        held = []
        heldBytes = 0
      } else if (!tooLong && rest.length) {
        held.push(Buffer.from(rest))
        heldBytes += rest.length
      }
      at += bytesRead
      await new Promise(resolve => setImmediate(resolve))
    }
  } finally {
    await handle.close()
  }
}
