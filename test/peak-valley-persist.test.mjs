// node --test test/
// #206 问题 2：设置页把「峰谷时段自动刷」打开后，peakValley 必须落到 config.json；
// 以前热重载会把这次写入整条回滚，日志里连一条带 peakValley 的「设置已更新」都没有。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'bili-peak-'))
const savedDshHome = process.env.DSH_HOME
process.env.DSH_HOME = home
const { apply } = await import('../index.js')
if (savedDshHome === undefined) delete process.env.DSH_HOME
else process.env.DSH_HOME = savedDshHome

test.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))

const root = join(home, 'host')
const stateDir = join(root, 'bili-duty')
mkdirSync(stateDir, { recursive: true })
writeFileSync(join(stateDir, 'config.json'), JSON.stringify({
  pythonPath: join(root, 'no-such-python'),
  dshBin: join(root, 'fake-dsh.js'),
}), 'utf8')

const defs = new Map()
const disposers = []
apply({
  get: (k) => (k === 'dshHomePath' ? (...seg) => join(root, ...seg) : undefined),
  logger: { info() {}, warn() {} },
  tools: {
    register: (t) => {
      defs.set(t.name, t)
      const dispose = () => { defs.delete(t.name) }
      disposers.push(dispose)
      return dispose
    },
  },
  webServer: { register: () => () => {} },
  effect: (fn) => { const d = fn(); disposers.push(d); return d },
  settings: { register: () => ({}) },
  slots: { inject() {}, register: () => ({}) },
}, {})
test.after(() => { for (const d of disposers.splice(0)) if (typeof d === 'function') d() })

const cfgOnDisk = () => JSON.parse(readFileSync(join(stateDir, 'config.json'), 'utf8'))

test('#206：bili_config 改 peakValley 会落进 config.json', async () => {
  const tool = defs.get('bili_config')
  assert.ok(tool, 'bili_config 没注册上')
  await tool.execute({ patch: { peakValley: true, noon: true, night: true } }, {})
  const saved = cfgOnDisk()
  assert.equal(saved.peakValley, true, JSON.stringify(saved))
  assert.equal(saved.noon, true)
  assert.equal(saved.night, true)
})

test('#206：再读回来 peakValley 不会掉（loadCfg 认插件面板那份）', async () => {
  const tool = defs.get('bili_config')
  const r = await tool.execute({}, {})
  assert.equal(r.config.peakValley, true, JSON.stringify(r.config))
})
