// node --test test/dsh-cli.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { desktopAsarCliCandidates, findDesktopAsarCli, isWindowsBatchShim } from '../lib/dsh-cli.mjs'

function withRoot(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'bili-dsh-cli-'))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('#209：DSH NEXT 的 resources/app.asar 里，dsh CLI 在 node_modules 下（不是真目录也找得到）', () => {
  withRoot((root) => {
    writeFileSync(join(root, 'app.asar'), 'not a real directory')
    const got = findDesktopAsarCli([root])
    assert.equal(got, join(root, 'app.asar', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))
  })
})

test('#209：老桌面版布局 app.asar/dsh/node_modules/... 也能命中（Electron 的 existsSync 能看 asar 虚拟路径时）', () => {
  withRoot((root) => {
    writeFileSync(join(root, 'app.asar'), 'x')
    const legacy = join(root, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
    const existsSync = (p) => p === legacy || p === join(root, 'app.asar')
    const statSync = () => ({ isFile: () => true })
    assert.equal(findDesktopAsarCli([root], { existsSync, statSync }), legacy)
  })
})

test('#209：没有 app.asar / 空根 ⇒ 空串（回落到已有逻辑）', () => {
  withRoot((root) => {
    assert.equal(findDesktopAsarCli([root]), '')
    assert.equal(findDesktopAsarCli([]), '')
    assert.equal(findDesktopAsarCli([null, undefined]), '')
  })
  assert.deepEqual(desktopAsarCliCandidates(''), [])
})

test('#209：Windows 下 .cmd/.bat 不能 shell:false 直接 spawn；.exe 不算 batch shim', () => {
  assert.equal(isWindowsBatchShim('C:/npm/dsh.cmd', 'win32'), true)
  assert.equal(isWindowsBatchShim('C:/npm/dsh.BAT', 'win32'), true)
  assert.equal(isWindowsBatchShim('C:/npm/dsh.exe', 'win32'), false)
  assert.equal(isWindowsBatchShim('/usr/local/bin/dsh', 'linux'), false)
  assert.equal(isWindowsBatchShim('', 'win32'), false)
})
