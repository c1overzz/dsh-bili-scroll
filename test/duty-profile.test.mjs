// node --test test/duty-profile.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readLedger, syncDutyProfile } from '../lib/duty-profile.mjs'

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'bili-duty-profile-'))
  const src = join(base, 'template')
  const dest = join(base, 'profile')
  const ledger = join(base, 'shipped.json')
  mkdirSync(src, { recursive: true })
  writeFileSync(join(src, 'cordis.patch.yml'), 'template: v1\n')
  writeFileSync(join(src, 'cordis.yml'), '# yml v1\n')
  writeFileSync(join(src, 'package.json'), '{"name":"dsh-profile-bili-duty","v":1}\n')
  return { base, src, dest, ledger, cleanup: () => rmSync(base, { recursive: true, force: true }) }
}

test('#210：首次铺模板，再同步一次不重复写', () => {
  const f = fixture()
  try {
    const r1 = syncDutyProfile(f.src, f.dest, f.ledger)
    assert.equal(r1.ok, true)
    assert.deepEqual(r1.created.sort(), ['cordis.patch.yml', 'cordis.yml', 'package.json'])
    assert.equal(readFileSync(join(f.dest, 'cordis.patch.yml'), 'utf8'), 'template: v1\n')
    const r2 = syncDutyProfile(f.src, f.dest, f.ledger)
    assert.deepEqual([r2.created.length, r2.updated.length, r2.preserved.length, r2.pendingNew.length], [0, 0, 0, 0])
  } finally { f.cleanup() }
})

test('#210：用户改了 cordis.patch.yml / package.json，模板升级不覆盖他们，新版另存 .new；没改的文件照常升级', () => {
  const f = fixture()
  try {
    syncDutyProfile(f.src, f.dest, f.ledger)
    const userPatch = 'template: v1\n- id: llm-pi-ai\n  config:\n    providers:\n      gw:\n        baseURL: http://x\n'
    const userPkg = '{"name":"dsh-profile-bili-duty","v":1,"dsh":{"profile":{"bundles":["@deepseek-ai/dsh-base","@deepseek-ai/dsh-headless","my-llm-plugin"]}}}\n'
    writeFileSync(join(f.dest, 'cordis.patch.yml'), userPatch)
    writeFileSync(join(f.dest, 'package.json'), userPkg)

    writeFileSync(join(f.src, 'cordis.patch.yml'), 'template: v2\n')
    writeFileSync(join(f.src, 'cordis.yml'), '# yml v2\n')
    writeFileSync(join(f.src, 'package.json'), '{"name":"dsh-profile-bili-duty","v":2}\n')
    const logs = []
    const r = syncDutyProfile(f.src, f.dest, f.ledger, (m) => logs.push(m))
    assert.equal(r.ok, true)
    assert.deepEqual(r.updated.sort(), ['cordis.yml'])
    assert.deepEqual(r.preserved.sort(), ['cordis.patch.yml', 'package.json'])
    assert.deepEqual(r.pendingNew.sort(), ['cordis.patch.yml', 'package.json'])
    // 用户版本原样保留
    assert.equal(readFileSync(join(f.dest, 'cordis.patch.yml'), 'utf8'), userPatch)
    assert.equal(readFileSync(join(f.dest, 'package.json'), 'utf8'), userPkg)
    // 新版另存
    assert.equal(readFileSync(join(f.dest, 'cordis.patch.yml.new'), 'utf8'), 'template: v2\n')
    assert.equal(readFileSync(join(f.dest, 'package.json.new'), 'utf8'), '{"name":"dsh-profile-bili-duty","v":2}\n')
    // 没改的照常升
    assert.equal(readFileSync(join(f.dest, 'cordis.yml'), 'utf8'), '# yml v2\n')
    // 账本对用户改过的文件保留旧的已发指纹，之后仍会继续判为“改过”
    const led = readLedger(f.ledger)
    assert.notEqual(led['cordis.patch.yml'], undefined)
    assert.ok(logs.some((m) => m.includes('你改过')))
    // 同版本再跑不重复写 .new / 不重复提示
    const r2 = syncDutyProfile(f.src, f.dest, f.ledger, (m) => logs.push(m))
    assert.equal(r2.pendingNew.length, 0)
    assert.equal(r2.preserved.length, 2)
  } finally { f.cleanup() }
})

test('#210：老版本没有账本、文件与新版模板不同 ⇒ 当作用户改过，保留原件并另存 .new', () => {
  const f = fixture()
  try {
    mkdirSync(f.dest, { recursive: true })
    writeFileSync(join(f.dest, 'cordis.patch.yml'), 'old-but-customized: true\n')
    const r = syncDutyProfile(f.src, f.dest, f.ledger)
    assert.equal(r.ok, true)
    assert.deepEqual(r.preserved, ['cordis.patch.yml'])
    assert.equal(readFileSync(join(f.dest, 'cordis.patch.yml'), 'utf8'), 'old-but-customized: true\n')
    assert.equal(readFileSync(join(f.dest, 'cordis.patch.yml.new'), 'utf8'), 'template: v1\n')
    // 其余两份是新建的
    assert.equal(existsSync(join(f.dest, 'cordis.yml')), true)
    assert.equal(existsSync(join(f.dest, 'package.json.new')), false)
  } finally { f.cleanup() }
})
