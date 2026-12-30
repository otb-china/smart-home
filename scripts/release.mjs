#!/usr/bin/env node
import {execFileSync} from 'node:child_process'
import {readFileSync, writeFileSync} from 'node:fs'
import {dirname, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkgPath = resolve(root, 'package.json')
const changelogPath = resolve(root, 'src/changelog.ts')

const DOC_ONLY_RE = /^(AGENTS\.md|OPS\.md|STORAGE\.md|README\.md|scripts\/release\.mjs|\.github\/)/

function git(args, opts = {}) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: opts.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
  })
}

function runCmd(cmd, args) {
  execFileSync(cmd, args, {cwd: root, stdio: 'inherit'})
}

function printHelp() {
  console.log(`栖光一键发版工具（自动递增版本号、写入更新日志、校验并推送上线）

用法：
  pnpm release                        默认递增修订号（patch，如 1.0.15 -> 1.0.16）并推送
  pnpm release:dry                    预览将生成的版本号与更新日志，不改文件、不推送
  pnpm release minor                  递增次版本号（如 1.0.15 -> 1.1.0）
  pnpm release major                  递增主版本号（如 1.0.15 -> 2.0.0）
  pnpm release --note "更新说明"      手动指定更新要点（可重复多次；支持 "新增:" / "修复:" / "优化:" 前缀）
  pnpm release --no-push              只更新版本与日志并本地提交，不推送远程
  pnpm release --help                 显示此帮助
`)
}

function parseArgs(argv) {
  let bump = 'patch'
  let dryRun = false
  let noPush = false
  const notes = []

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') continue
    if (arg === '-h' || arg === '--help') {
      printHelp()
      process.exit(0)
    }
    if (arg === '--dry-run' || arg === '-d') {
      dryRun = true
      continue
    }
    if (arg === '--no-push') {
      noPush = true
      continue
    }
    if (arg === 'patch' || arg === 'minor' || arg === 'major') {
      bump = arg
      continue
    }
    if (arg === '--patch' || arg === '--minor' || arg === '--major') {
      bump = arg.slice(2)
      continue
    }
    if (arg === '--note' || arg === '-n') {
      const val = argv[++i]
      if (!val || !val.trim()) {
        console.error('错误：--note 后面需要填写具体的更新说明。')
        process.exit(1)
      }
      notes.push(val.trim())
      continue
    }
    if (arg.startsWith('--note=')) {
      const val = arg.slice('--note='.length).trim()
      if (!val) {
        console.error('错误：--note= 后面需要填写具体的更新说明。')
        process.exit(1)
      }
      notes.push(val)
      continue
    }
    console.error(`错误：无法识别的参数 "${arg}"。运行 pnpm release --help 查看用法。`)
    process.exit(1)
  }

  return {bump, dryRun, noPush, notes}
}

function nextVersion(current, bump) {
  const m = current.trim().match(/^(\d+)\.(\d+)\.(\d+)$/)
  if (!m) {
    throw new Error(`package.json 版本号格式异常：${current}`)
  }
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  if (bump === 'major') return `${major + 1}.0.0`
  if (bump === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

function localDateStr() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function inferTag(raw) {
  const explicit = raw.match(/^(新增|优化|修复)\s*[:：]\s*(.+)$/)
  if (explicit) {
    return {tag: explicit[1], text: explicit[2].trim()}
  }
  const cleaned = raw
    .replace(/^(?:feat|fix|perf|refactor|style|docs|chore)(?:\([^)]+\))?\s*[:：]\s*/i, '')
    .replace(/[。！!；;]+$/, '')
    .trim()
  if (/^(新增|添加|加入|接入|支持|上线|实现|提供)|新增/.test(cleaned)) {
    return {tag: '新增', text: cleaned}
  }
  if (/^(修复|解决|修正|避免|防止|处理)|修复|异常|兜底|防误触|\bbug\b/i.test(cleaned)) {
    return {tag: '修复', text: cleaned}
  }
  return {tag: '优化', text: cleaned}
}

function inferRequires(text, files) {
  const reqs = new Set()
  const scope = `${text} ${files.join(' ')}`
  const hasUtilityFiles = files.some(f => /EnergyCard|utilityAccounts|qiguang_gas|qiguang_water|impc_energy/i.test(f))
  if (/蒙电|电表|阶梯电价|充电桩|impc_energy|qiguang_energy/i.test(scope) && (hasUtilityFiles || /电费|用电|电表|阶梯电价|充电桩/.test(text))) {
    reqs.add('electricity')
  }
  if (/中燃|燃气表|燃气费|qiguang_gas/i.test(scope) && (hasUtilityFiles || /燃气/.test(text))) {
    reqs.add('gas')
  }
  if (/供排水|春华水务|水表|水费|qiguang_water/i.test(scope) && (hasUtilityFiles || /水费|水表|用水/.test(text))) {
    reqs.add('water')
  }
  if (/手机推送|phonePush|bark|主动提醒|勿扰时段/i.test(text)) {
    reqs.add('phonePush')
  }
  return [...reqs]
}

function escapeTsSingle(str) {
  return str.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function formatReleaseEntry(version, date, items) {
  const lines = [
    '  {',
    `    version: '${escapeTsSingle(version)}',`,
    `    date: '${escapeTsSingle(date)}',`,
    '    items: ['
  ]
  items.forEach((item, idx) => {
    const comma = idx < items.length - 1 ? ',' : ''
    lines.push('      {')
    lines.push(`        tag: '${item.tag}',`)
    if (item.requires?.length) {
      lines.push(`        text: '${escapeTsSingle(item.text)}',`)
      lines.push(`        requires: [${item.requires.map(k => `'${k}'`).join(', ')}]`)
    } else {
      lines.push(`        text: '${escapeTsSingle(item.text)}'`)
    }
    lines.push(`      }${comma}`)
  })
  lines.push('    ]')
  lines.push('  },')
  return lines.join('\n')
}

function collectCommitsSinceLastRelease() {
  let baseCommit = ''
  try {
    baseCommit = git(['log', '-n', '1', '--format=%H', '--grep=^v[0-9]\\+\\.[0-9]\\+\\.[0-9]\\+']).trim()
  } catch {}
  if (!baseCommit) {
    try {
      baseCommit = git(['log', '-n', '1', '--format=%H', '--', 'src/changelog.ts']).trim()
    } catch {}
  }

  const range = baseCommit ? `${baseCommit}..HEAD` : 'HEAD'
  const raw = git(['log', '--no-merges', '--format=%H%x1f%s', range]).trim()
  if (!raw) return {baseCommit, commits: []}

  const commits = raw
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const [hash, subject = ''] = line.split('\x1f')
      const filesRaw = git(['diff-tree', '--no-commit-id', '--name-only', '-r', hash]).trim()
      const files = filesRaw ? filesRaw.split('\n').filter(Boolean) : []
      return {hash, subject: subject.trim(), files}
    })
  return {baseCommit, commits}
}

function buildItems(notes, commits) {
  if (notes.length) {
    return notes.map(raw => {
      const {tag, text} = inferTag(raw)
      return {tag, text, requires: inferRequires(text, [])}
    })
  }

  const userCommits = commits.filter(c => c.files.some(f => !DOC_ONLY_RE.test(f)))
  const source = userCommits.length ? userCommits : commits

  const seen = new Set()
  const items = []
  for (const c of source) {
    const {tag, text} = inferTag(c.subject)
    if (!text || seen.has(text)) continue
    seen.add(text)
    items.push({tag, text, requires: inferRequires(text, c.files)})
  }
  return items
}

function buildCommitSummary(items) {
  const parts = items.slice(0, 2).map(i => i.text)
  const joined = parts.join('；')
  return joined.length > 48 ? `${joined.slice(0, 47)}…` : joined
}

function main() {
  const {bump, dryRun, noPush, notes} = parseArgs(process.argv.slice(2))

  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim()
  if (branch !== 'master') {
    console.error(`错误：当前分支为 "${branch}"，请切换到 master 分支后再执行发布。`)
    process.exit(1)
  }

  const dirtyTracked = git(['status', '--porcelain', '--untracked-files=no']).trim()
  if (dirtyTracked) {
    console.error('错误：工作区还有未提交的改动，请先完成本地 git commit 后再运行 pnpm release：\n' + dirtyTracked)
    process.exit(1)
  }

  const pkgRaw = readFileSync(pkgPath, 'utf8')
  const pkg = JSON.parse(pkgRaw)
  const currentVer = String(pkg.version || '').trim()
  const {commits} = collectCommitsSinceLastRelease()

  let unpushedCount = 0
  try {
    unpushedCount = Number(git(['rev-list', '--count', 'origin/master..HEAD']).trim()) || 0
  } catch {}

  if (!commits.length && !notes.length) {
    if (unpushedCount > 0) {
      if (dryRun) {
        console.log(`[dry-run] 当前版本 v${currentVer} 已完成发版提交但尚未推送（${unpushedCount} 个提交待推送），将直接推送上线，不重复递增版本号。`)
        return
      }
      if (noPush) {
        console.log(`当前版本 v${currentVer} 已完成发版提交（未推送）。`)
        return
      }
      console.log(`检测到 v${currentVer} 发版提交尚未推送，正在直接推送到 origin/master…`)
      git(['push', 'origin', 'master'], {inherit: true})
      console.log(`已推送 v${currentVer} 上线。`)
      return
    }
    console.log(`当前已是最新已发布版本 v${currentVer}，没有新的提交需要发布。`)
    console.log('如需手动补充说明并强制发版，可使用：pnpm release --note "你的更新说明"')
    return
  }

  const targetVer = nextVersion(currentVer, bump)
  const today = localDateStr()
  const items = buildItems(notes, commits)
  if (!items.length) {
    console.error('错误：未能生成有效的更新日志条目，请使用 --note "更新说明" 手动指定。')
    process.exit(1)
  }

  const changelogRaw = readFileSync(changelogPath, 'utf8')
  const marker = 'const RAW_RELEASES: readonly ReleaseNote[] = [\n'
  const markerIdx = changelogRaw.indexOf(marker)
  if (markerIdx === -1) {
    throw new Error('无法定位 src/changelog.ts 中的 RAW_RELEASES 数组定义。')
  }

  const versionNeedle = new RegExp(`("version"\\s*:\\s*")${currentVer.replace(/\./g, '\\.')}(")`)
  if (!versionNeedle.test(pkgRaw)) {
    throw new Error('无法在 package.json 中安全替换 version 字段。')
  }

  const nextPkgRaw = pkgRaw.replace(versionNeedle, `$1${targetVer}$2`)
  const entryBlock = formatReleaseEntry(targetVer, today, items)
  const nextChangelogRaw =
    changelogRaw.slice(0, markerIdx + marker.length) +
    entryBlock +
    '\n' +
    changelogRaw.slice(markerIdx + marker.length)

  const commitMsg = `v${targetVer}: ${buildCommitSummary(items)}`
  const touchedFiles = new Set(commits.flatMap(c => c.files))
  const needNodeCheck = [...touchedFiles].some(f => f === 'vite.config.ts' || f.startsWith('server/') || f.startsWith('worker/'))

  console.log(`\n准备发布：v${currentVer} -> v${targetVer}（${today}，包含 ${commits.length} 次提交）`)
  console.log('将写入 src/changelog.ts：\n')
  console.log(entryBlock)
  console.log(`\n发版提交说明：${commitMsg}`)

  if (dryRun) {
    console.log('\n[dry-run] 仅预览，未修改任何文件、未提交、未推送。')
    return
  }

  writeFileSync(pkgPath, nextPkgRaw, 'utf8')
  writeFileSync(changelogPath, nextChangelogRaw, 'utf8')

  try {
    console.log('\n[1/3] 运行类型校验…')
    runCmd(process.execPath, [resolve(root, 'node_modules/vue-tsc/bin/vue-tsc.js'), '--noEmit', '-p', 'tsconfig.app.json'])
    runCmd(process.execPath, [resolve(root, 'tests/security.mjs')])
    if (needNodeCheck) {
      runCmd(process.execPath, [resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', 'tsconfig.node.json'])
      runCmd(process.execPath, ['--check', resolve(root, 'worker/cloudflare-dashboard-worker.js')])
    }
  } catch (err) {
    writeFileSync(pkgPath, pkgRaw, 'utf8')
    writeFileSync(changelogPath, changelogRaw, 'utf8')
    if (err instanceof Error && !('status' in err && typeof err.status === 'number' && err.status !== 0)) {
      console.error(err.message)
    }
    console.error('\n发布校验失败，已自动回滚 package.json 与 src/changelog.ts，请修复后重试。')
    process.exit(1)
  }

  console.log('\n[2/3] 创建发版提交…')
  git(['add', 'package.json', 'src/changelog.ts'])
  git(['commit', '-m', commitMsg], {inherit: true})
  const shortHash = git(['rev-parse', '--short', 'HEAD']).trim()

  if (noPush) {
    console.log(`\n已完成本地发版提交 v${targetVer}（${shortHash}），按 --no-push 暂未推送。`)
    return
  }

  console.log('\n[3/3] 推送到 origin/master 触发部署…')
  try {
    git(['push', 'origin', 'master'], {inherit: true})
  } catch {
    console.error(`\n本地发版提交 v${targetVer}（${shortHash}）已创建，但推送失败。请检查网络后运行 git push origin master。`)
    process.exit(1)
  }

  console.log(`\n发布完成：v${targetVer}（${shortHash}），已推送至 origin/master 触发 GitHub Pages 部署。`)
}

main()
