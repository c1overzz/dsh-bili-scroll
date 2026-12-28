import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs'

export function markRoundLog(path) {
  try { return statSync(path) } catch (error) {
    return error.code === 'ENOENT' ? null : undefined
  }
}

export function readRoundTail(path, mark) {
  if (mark === undefined) return ''
  const fd = openSync(path, 'r')
  try {
    const end = fstatSync(fd)
    const sameFile = mark && mark.dev === end.dev && mark.ino === end.ino
    const start = sameFile && end.size >= mark.size ? mark.size : 0
    // 6000 UTF-16 code units occupy at most 18000 UTF-8 bytes.
    const offset = Math.max(start, end.size - 18000)
    const bytes = Buffer.alloc(end.size - offset)
    let count = 0
    while (count < bytes.length) {
      const n = readSync(fd, bytes, count, bytes.length - count, offset + count)
      if (!n) break
      count += n
    }
    return bytes.toString('utf8', 0, count).slice(-6000).replace(/^[\uDC00-\uDFFF]/u, '')
  } finally { closeSync(fd) }
}
