// node --test test/
// #206（2026-11-27 用户报）：改配置触发 HMR 时，apply 会再跑一遍 ——
// 旧实例的工具没注销，第二次 ctx.tools.register 同名工具直接抛
// "tool ... is already registered" ⇒ 整行 failed、所有 bili_* 工具下线。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'bili-hmr-'))
const savedDshHome = process.env.DSH_HOME
process.env.DSH_HOME = home
const { apply } = await import('../index.js')
if (savedDshHome === undefined) delete process.env.DSH_HOME
else process.env.DSH_HOME = savedDshHome

test.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))

let seq = 0
const makeCtx = () => {
  const root = join(home, `host-${++seq}`)
  mkdirSync(join(root, 'bili-duty'), { recursive: true })
  writeFileSync(join(root, 'bili-duty', 'config.json'), JSON.stringify({
    pythonPath: join(root, 'no-such-python'),
    dshBin: join(root, 'fake-dsh.js'),
  }), 'utf8')
  const names = new Set()
  const disposers = []
  const ctx = {
    get: (k) => (k === 'dshHomePath' ? (...seg) => join(root, ...seg) : undefined),
    logger: { info() {}, warn() {} },
    tools: {
      register: (t) => {
        const name = t?.name ?? String(t)
        // 宿主的行为：同名注册直接抛（NamedEntries.duplicateError）
        if (names.has(name)) throw new Error(`tool "${name}" is already registered`)
        names.add(name)
        return () => { names.delete(name) }
      },
    },
    webServer: { register: () => () => {} },
    effect: (fn) => { const d = fn(); disposers.push(d); return d },
    settings: { register: () => ({}) },
    slots: { inject() {}, register: () => ({}) },
  }
  return { ctx, names, disposers }
}

const disposeAll = (disposers) => {
  for (const d of disposers.splice(0)) if (typeof d === 'function') d()
}

test('#206：dispose 旧实例后，第二次 apply 不再撞名（热重载可重入）', () => {
  const { ctx, names, disposers } = makeCtx()
  apply(ctx, {})
  assert.ok(names.size > 0, '第一次 apply 应该注册到工具')
  disposeAll(disposers)          // 模拟宿主 HMR 的「旧实例 dispose」
  apply(ctx, {})                 // 模拟「新实例 apply」—— 修好之前这里会抛
  disposeAll(disposers)
})

test('#206：旧实例没 dispose 就直接再 apply，会撞名（证明这条测试抓得住原 bug）', () => {
  const { ctx, disposers } = makeCtx()
  apply(ctx, {})
  assert.throws(() => apply(ctx, {}), /already registered/)
  disposeAll(disposers)
})
