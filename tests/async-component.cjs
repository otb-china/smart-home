// Offline checks for async chunk error recovery, reload loop guard & idle prefetch.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function loadAsyncMod(env) {
  const storage = new Map()
  let reloads = 0
  const listeners = new Map()
  const notice = {value: ''}
  const win = {
    sessionStorage: {
      getItem: k => storage.has(k) ? storage.get(k) : null,
      setItem: (k, v) => { storage.set(k, String(v)) }
    },
    location: {reload: () => { reloads++ }},
    addEventListener: (name, fn) => { listeners.set(name, fn) },
    setTimeout: (fn) => { fn(); return 1 },
    clearTimeout: () => {}
  }
  const nav = {onLine: true, connection: undefined, ...(env?.navigator ?? {})}
  const doc = {hidden: false, ...(env?.document ?? {})}
  const mocks = {
    defineAsyncComponent: opts => opts,
    notice
  }
  const code = ts.transpile(
    fs.readFileSync(require.resolve('../src/asyncComponent.ts'), 'utf8'),
    {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}
  )
  const mod = {}
  new Function('exports', 'require', 'window', 'navigator', 'document', code)(
    mod, () => mocks, win, nav, doc
  )
  return {mod, notice, listeners, getReloads: () => reloads, nav, doc}
}

async function run() {
  // 1) Chunk error detection
  const ctx = loadAsyncMod()
  assert.equal(ctx.mod.isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://home.otblab.cc/assets/PrinterPanel-abc.js')), true)
  assert.equal(ctx.mod.isChunkLoadError(new TypeError('Importing a module script failed.')), true)
  assert.equal(ctx.mod.isChunkLoadError({name: 'ChunkLoadError', message: 'oops'}), true)
  assert.equal(ctx.mod.isChunkLoadError(new Error('Unable to preload CSS for /assets/foo.css')), true)
  assert.equal(ctx.mod.isChunkLoadError(new Error('normal business error')), false)

  // 2) Stale chunk reload succeeds once, then cooldown blocks loop within 60s
  assert.equal(ctx.mod.recoverFromStaleChunk(100_000), true)
  assert.equal(ctx.getReloads(), 1)
  assert.equal(ctx.mod.recoverFromStaleChunk(110_000), false)
  assert.equal(ctx.getReloads(), 1)
  assert.equal(ctx.mod.recoverFromStaleChunk(165_000), true)
  assert.equal(ctx.getReloads(), 2)

  // 3) Offline skips reload and surfaces offline notice on lazyComponent failure
  const offlineCtx = loadAsyncMod({navigator: {onLine: false}})
  assert.equal(offlineCtx.mod.recoverFromStaleChunk(200_000), false)
  assert.equal(offlineCtx.getReloads(), 0)
  const compOpts = offlineCtx.mod.lazyComponent(() => Promise.reject(new Error('Failed to fetch dynamically imported module')))
  let failed = false
  compOpts.onError(new Error('Failed to fetch dynamically imported module'), () => assert.fail('offline should not retry'), () => { failed = true }, 1)
  assert.equal(failed, true)
  assert.match(offlineCtx.notice.value, /离线/)

  // 4) vite:preloadError prevents default and triggers guarded reload once, then shows notice
  const preloadCtx = loadAsyncMod()
  preloadCtx.mod.installChunkErrorRecovery()
  const handler = preloadCtx.listeners.get('vite:preloadError')
  assert.equal(typeof handler, 'function')
  let prevented = false
  handler({preventDefault: () => { prevented = true }})
  assert.equal(prevented, true)
  assert.equal(preloadCtx.getReloads(), 1)
  handler({preventDefault: () => {}})
  assert.equal(preloadCtx.getReloads(), 1)
  assert.match(preloadCtx.notice.value, /刷新/)

  // 5) Idle prefetch respects saveData / 2g and deduplicates keys
  const saveDataCtx = loadAsyncMod({navigator: {onLine: true, connection: {saveData: true}}})
  let called = 0
  saveDataCtx.mod.scheduleIdlePrefetch([['a', async () => { called++ }]])
  await new Promise(setImmediate)
  assert.equal(called, 0)

  const normalCtx = loadAsyncMod()
  const loaded = []
  normalCtx.mod.scheduleIdlePrefetch([
    ['k1', async () => { loaded.push('k1') }],
    ['k2', async () => { loaded.push('k2') }]
  ])
  await new Promise(r => setTimeout(r, 20))
  assert.deepEqual(loaded, ['k1', 'k2'])
  // Calling again with same keys does not re-fetch
  normalCtx.mod.scheduleIdlePrefetch([['k1', async () => { loaded.push('k1-again') }]])
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(loaded, ['k1', 'k2'])

  console.log('Async chunk recovery & idle prefetch checks passed')
}

run().catch(err => {
  console.error(err)
  process.exitCode = 1
})
