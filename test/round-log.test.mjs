import test from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { markRoundLog, readRoundTail } from '../lib/round-log.mjs'

test('diagnostic tail starts at this round’s byte offset and handles truncation', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bili-round-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'duty.log')
  const first = markRoundLog(path)
  const old = '上一轮📝 NO_ADAPTER MISSING_CREDENTIAL\n'
  writeFileSync(path, old)
  assert.equal(readRoundTail(path, first), old)
  const mark = markRoundLog(path)
  assert.equal(readRoundTail(path, mark), '')
  const current = '本轮📝 TRANSPORT: Connection error.'
  appendFileSync(path, current)
  assert.equal(readRoundTail(path, mark), current)
  appendFileSync(path, '字'.repeat(7000))
  assert.equal(readRoundTail(path, mark), '字'.repeat(6000))
  writeFileSync(path, '轮转后')
  assert.equal(readRoundTail(path, mark), '轮转后')
})
