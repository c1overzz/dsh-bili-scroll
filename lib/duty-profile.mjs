/**
 * 值班轮最小权限 profile（~/.dsh/profiles/bili-duty）的同步逻辑（issue #210）。
 *
 * 老做法 `cpSync(src, dest, { recursive: true, force: true })` 每次启动把整个目录覆盖，
 * 用户往里加的 provider（cordis.patch.yml 的 providers 段）和 bundles / dependencies 全被冲掉。
 * 现在按「记账」发版（和 ensureCharter 一个思路）：
 *   · 没账本又没有这份文件 ⇒ 铺模板
 *   · 磁盘上的文件 == 我们这次要发的 ⇒ 只补记账
 *   · 我们上次发的那份（账本 sha）== 磁盘上的 ⇒ 用户没动过 ⇒ 随版本升级覆盖
 *   · 其余（用户改过 / 老版本没账本分不清）⇒ 一个字不动，新版另存 <文件>.new
 * 这样牺牲了一点「改了安全模板也能自动升级」，但绝不再吞用户自己加的 provider / bundle。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'

const sha = (buf) => createHash('sha256').update(buf).digest('hex')

function listFiles(dir, prefix = '') {
  const out = []
  let ents = []
  try { ents = readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of ents) {
    const rel = prefix ? prefix + '/' + e.name : e.name
    if (e.isDirectory()) out.push(...listFiles(join(dir, e.name), rel))
    else if (e.isFile()) out.push(rel)
  }
  return out
}

function relToParts(rel) { return rel.split('/').filter(Boolean) }

export function readLedger(ledgerFile) {
  try {
    const v = JSON.parse(readFileSync(ledgerFile, 'utf8'))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch { return {} }
}

/**
 * 同步模板到值班 profile。
 * @param {string} srcDir 插件内的 profile-template/bili-duty
 * @param {string} destDir ~/.dsh/profiles/bili-duty
 * @param {string} ledgerFile 记录“上次我们发出去的 sha”的 JSON（放 stateDir 下）
 * @param {(msg: string) => void} log
 */
export function syncDutyProfile(srcDir, destDir, ledgerFile, log = () => {}) {
  const result = { ok: false, created: [], updated: [], preserved: [], pendingNew: [], errors: [] }
  try {
    if (!existsSync(srcDir)) { result.errors.push('template missing: ' + srcDir); return result }
    const files = listFiles(srcDir)
    if (!files.length) { result.errors.push('template empty: ' + srcDir); return result }
    mkdirSync(destDir, { recursive: true })
    const oldLedger = readLedger(ledgerFile)
    const ledger = { ...oldLedger }
    let ledgerChanged = false

    for (const rel of files) {
      try {
        const from = join(srcDir, ...relToParts(rel))
        const to = join(destDir, ...relToParts(rel))
        const incoming = readFileSync(from)
        const incomingSha = sha(incoming)
        if (!existsSync(to)) {
          mkdirSync(dirname(to), { recursive: true })
          writeFileSync(to, incoming)
          ledger[rel] = incomingSha
          ledgerChanged = true
          result.created.push(rel)
          continue
        }
        const onDisk = readFileSync(to)
        const onDiskSha = sha(onDisk)
        if (onDisk.equals(incoming)) {
          // 已经是同一份：补上账本（老版本升级上来的第一次会走这里）
          if (ledger[rel] !== incomingSha) { ledger[rel] = incomingSha; ledgerChanged = true }
          continue
        }
        const shipped = oldLedger[rel]
        if (shipped && onDiskSha === shipped) {
          // 上次就是我们发的、他没动过 ⇒ 可以随版本升级覆盖
          writeFileSync(to, incoming)
          ledger[rel] = incomingSha
          ledgerChanged = true
          result.updated.push(rel)
          log(`最小权限 profile 已更新：${rel}`)
          continue
        }
        // 用户改过（或老版本没账本、分不清）⇒ 一个字不动，新版另存 .new
        result.preserved.push(rel)
        const newPath = to + '.new'
        let existingNew = null
        try { existingNew = readFileSync(newPath) } catch { /* 没有 .new 就写 */ }
        if (!existingNew || !existingNew.equals(incoming)) {
          writeFileSync(newPath, incoming)
          result.pendingNew.push(rel)
          log(`⚠️ 最小权限 profile 的 ${rel} 你改过 ⇒ 保留你的版本；新版另存为 ${newPath}，自己合一下`)
        }
      } catch (e) {
        result.errors.push(rel + ': ' + String(e?.message ?? e))
        log(`同步最小权限 profile 的 ${rel} 失败：` + String(e?.message ?? e))
      }
    }
    if (ledgerChanged) {
      try {
        mkdirSync(dirname(ledgerFile), { recursive: true })
        writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + '\n', 'utf8')
      } catch (e) {
        result.errors.push('ledger: ' + String(e?.message ?? e))
        log('写最小权限 profile 账本失败：' + String(e?.message ?? e))
      }
    }
    result.ok = existsSync(join(destDir, 'cordis.patch.yml'))
    return result
  } catch (e) {
    result.errors.push(String(e?.message ?? e))
    return result
  }
}
