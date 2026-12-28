/**
 * 在 DSH Desktop（Electron）里找内置的 dsh CLI（issue #209）。
 *
 * 桌面版把 dsh 打在 `resources/app.asar` 里，它不是真目录 ⇒ 旧的 scanForDsh 只认真目录，翻不到。
 * 已见两种 asar 布局：
 *   · DSH NEXT 2.0.29：app.asar/node_modules/@deepseek-ai/dsh/lib/bin.js
 *   · DSH Desktop 2.0.18：app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js
 * Electron 的 fs 支持把 asar 当目录读；先各自试 existsSync，若都看不到（部分环境下 existsSync 不认
 * asar 虚拟路径），只要外层 app.asar 存在，就按 DSH NEXT 的现代布局兜底返回候选路径。
 * ⚠️ Electron 里 statSync(app.asar).isFile() 是 false（isDirectory() 才是 true）——别拿 isFile 拦它。
 */
import { join } from 'node:path'
import { existsSync as realExistsSync } from 'node:fs'

export const DESKTOP_ASAR_CLI_RELATIVE = [
  ['node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'],
  ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'],
]

/** 给定资源根（通常是 resources/），返回 asar 内 dsh CLI 的候选路径（按优先级）。 */
export function desktopAsarCliCandidates(resourcesRoot) {
  if (!resourcesRoot) return []
  const asar = join(resourcesRoot, 'app.asar')
  return DESKTOP_ASAR_CLI_RELATIVE.map((rel) => join(asar, ...rel))
}

/** 在若干 resources 根下找 app.asar 里的 dsh CLI；找不到返回 ''。 */
export function findDesktopAsarCli(roots, { existsSync = realExistsSync } = {}) {
  for (const root of roots || []) {
    if (!root) continue
    const asar = join(root, 'app.asar')
    // ⚠️ Electron 的 asar 补丁把 app.asar 当“目录”看（statSync(...).isFile() 是 false、isDirectory() 是 true），
    //    所以这里只认它存在，不能要求 isFile()。
    let present = false
    try { present = Boolean(existsSync(asar)) } catch { /* 看不到就试下一个根 */ }
    if (!present) continue
    const cands = desktopAsarCliCandidates(root)
    for (const cand of cands) {
      try { if (existsSync(cand)) return cand } catch { /* asar 虚拟路径在个别环境 existsSync 会抛错 */ }
    }
    // 外层 asar 确实在，只是 existsSync 看不进虚拟路径：按现代布局（DSH NEXT）兜底
    return cands[0]
  }
  return ''
}

/** Windows 的 .cmd/.bat 不能用 shell:false 的 spawn 直接跑（会 EINVAL；过 shell 又有注入面）。 */
export function isWindowsBatchShim(filePath, platform = process.platform) {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(String(filePath || ''))
}
