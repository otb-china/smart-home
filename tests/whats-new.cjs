// Offline checks for What's New version gating, new-device suppression, feature filtering & dismissal.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function loadMod(file, mocks, storageInit = {}) {
  const store = new Map(Object.entries(storageInit))
  const localStorage = {
    get length() { return store.size },
    key: i => Array.from(store.keys())[i] ?? null,
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: k => { store.delete(k) }
  }
  const code = ts.transpile(
    fs.readFileSync(require.resolve('../src/' + file + '.ts'), 'utf8'),
    {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS}
  )
  const mod = {}
  new Function('exports', 'require', 'localStorage', code)(mod, () => mocks, localStorage)
  return {mod, store}
}

const policy = loadMod('featurePolicy', {}).mod
const personalChangelog = loadMod('changelog', {features: policy.resolveFeatures('personal')}).mod
const commercialChangelog = loadMod('changelog', {features: policy.resolveFeatures('commercial')}).mod

const personalReleases = personalChangelog.visibleReleases()
const commercialReleases = commercialChangelog.visibleReleases()
const rel34Personal = personalReleases.find(r => r.version === '1.0.34')
const rel34Commercial = commercialReleases.find(r => r.version === '1.0.34')
assert.ok(rel34Personal?.highlight?.items.some(i => i.icon === 'printer'), 'personal edition keeps Bambu highlight')
assert.ok(!rel34Commercial?.highlight?.items.some(i => i.icon === 'printer'), 'commercial edition filters Bambu highlight')
assert.ok((rel34Commercial?.highlight?.items.length ?? 0) >= 2, 'commercial edition retains non-private highlights')

const sampleReleases = [
  {version: '1.0.36', date: '2027-01-03', items: [{tag: '修复', text: '小修'}]},
  {
    version: '1.0.35',
    date: '2027-01-02',
    items: [{tag: '新增', text: '重磅变化'}],
    highlight: {headline: '新变化', items: [{icon: 'sparkles', tone: 'teal', title: 'T', desc: 'D'}]}
  },
  {version: '1.0.34', date: '2027-01-01', items: [{tag: '优化', text: '旧版'}]}
]

// 1) Semver comparison
const {mod: wn} = loadMod('whatsNew', {})
assert.equal(wn.compareSemver('1.0.35', '1.0.34'), 1)
assert.equal(wn.compareSemver('1.0.9', '1.0.34'), -1)
assert.equal(wn.compareSemver('v1.0.35', '1.0.35'), 0)

// 2) Brand-new device: does NOT show upgrade modal, silently records current version
{
  const {mod, store} = loadMod('whatsNew', {}, {})
  assert.equal(mod.resolvePendingWhatsNew(sampleReleases, '1.0.35'), null)
  assert.equal(store.get(mod.WHATS_NEW_SEEN_KEY), '1.0.35')
}

// 3) Returning device upgrading before key existed: shows current release highlight once
{
  const {mod} = loadMod('whatsNew', {}, {'smart-home:hub:v1:/': 'https://ha.otblab.cc'})
  const pending = mod.resolvePendingWhatsNew(sampleReleases, '1.0.35')
  assert.equal(pending?.version, '1.0.35')
  mod.markWhatsNewSeen('1.0.35')
  assert.equal(mod.resolvePendingWhatsNew(sampleReleases, '1.0.35'), null)
}

// 4) Upgrading from 1.0.35 -> 1.0.36 (patch without highlight): stays silent
{
  const {mod} = loadMod('whatsNew', {}, {'qiguang:whats_new_seen': '1.0.35'})
  assert.equal(mod.resolvePendingWhatsNew(sampleReleases, '1.0.36'), null)
}

// 5) Upgrading from 1.0.34 -> 1.0.36 (skipped 1.0.35 which had a highlight): still surfaces 1.0.35 highlight once
{
  const {mod} = loadMod('whatsNew', {}, {'qiguang:whats_new_seen': '1.0.34'})
  const pending = mod.resolvePendingWhatsNew(sampleReleases, '1.0.36')
  assert.equal(pending?.version, '1.0.35')
  mod.markWhatsNewSeen('1.0.36')
  assert.equal(mod.resolvePendingWhatsNew(sampleReleases, '1.0.36'), null)
}

console.log('Whats New version gating & feature filtering checks passed')
