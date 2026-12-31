// Offline checks for smart plug -> device binding, wattage telemetry, safety guard & offline suppression.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(source, imports = {}) {
  const out = {}
  const js = ts.transpile(source, {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS})
  new Function('exports', 'require', js)(out, key => imports[key])
  return out
}

const read = name => fs.readFileSync('src/' + name + '.ts', 'utf8')
const entityQuirks = load(read('entityQuirks'))
const capabilities = load(read('capabilities'), {'./entityQuirks': entityQuirks})
const plugLinks = load(read('plugLinks'), {
  './capabilities': capabilities,
  './entityQuirks': entityQuirks
})
const deviceGlyph = load(read('deviceGlyph'))
const homeTools = load(read('homeTools'), {
  './deviceGlyph': deviceGlyph,
  './alertThresholds': {DEFAULT_ALERT_THRESHOLDS: {lithium: 20, dry: 5, supply: 15}}
})

const mkCard = (overrides) => ({
  id: 'dev_x',
  name: '测试设备',
  room: '客厅',
  brand: '米家',
  active: false,
  items: [],
  ...overrides
})

// 1. normalizePlugLinks enforces valid plug -> eligible non-plug target & 1-to-1 uniqueness
const plug1 = mkCard({id: 'plug_1', name: '3D打印机', isPlug: true})
const plug2 = mkCard({id: 'plug_2', name: '备用插座', isPlug: true})
const printer = mkCard({id: 'printer_1', name: '拓竹打印机', brand: '拓竹', isPrinter: true})
const fryer = mkCard({id: 'fryer_1', name: '空气炸锅', brand: '美的'})
const lamp = mkCard({id: 'lamp_1', name: '吸顶灯', isLamp: true})
const lock = mkCard({id: 'lock_1', name: '智能门锁', isLock: true})
const sensor = mkCard({id: 'pres_1', name: '人在传感器', presence: '无人'})

const normalized = plugLinks.normalizePlugLinks({
  plug_1: 'printer_1',
  plug_2: 'printer_1', // duplicate target should be ignored
  plug_missing: 'fryer_1',
  printer_1: 'fryer_1', // non-plug source ignored
  plug_self: 'plug_self'
}, [plug1, plug2, printer, fryer, lamp, lock, sensor])
assert.deepEqual(normalized, {plug_1: 'printer_1'})

const rejected = plugLinks.normalizePlugLinks({
  plug_1: 'lamp_1',
  plug_2: 'lock_1'
}, [plug1, plug2, lamp, lock, sensor])
assert.deepEqual(rejected, {})

assert.equal(plugLinks.isEligiblePlugTarget(printer), true)
assert.equal(plugLinks.isEligiblePlugTarget(fryer), true)
assert.equal(plugLinks.isEligiblePlugTarget(lamp), false)
assert.equal(plugLinks.isEligiblePlugTarget(lock), false)
assert.equal(plugLinks.isEligiblePlugTarget(sensor), false)

// 2. extractPlugPowerReadout reads on/off state & filters real wattage from power protection thresholds
const plugOn = mkCard({
  id: 'plug_1',
  name: '3D打印机',
  isPlug: true,
  plug: {id: 'switch.p1', toggle: true, value: 'on', display: '开启'},
  items: [
    {id: 'sensor.p1_power_limit', name: '3D打印机 功率保护阈值', value: '2200', display: '2200 W', deviceClass: 'power', unit: 'W', toggle: false, choices: []},
    {id: 'sensor.p1_power', name: '3D打印机 电功率', value: '18.4', display: '18.4 W', deviceClass: 'power', unit: 'W', toggle: false, choices: []}
  ]
})
const rOn = plugLinks.extractPlugPowerReadout(plugOn, true)
assert.equal(rOn.on, true)
assert.equal(rOn.off, false)
assert.equal(rOn.canToggle, true)
assert.equal(rOn.powerText, '18W')

const plugOff = mkCard({
  id: 'plug_1',
  name: '3D打印机',
  isPlug: true,
  plug: {id: 'switch.p1', toggle: true, value: 'off', display: '关闭'},
  items: [
    {id: 'sensor.p1_power', name: '3D打印机 电功率', value: '18.4', display: '18.4 W', deviceClass: 'power', unit: 'W', toggle: false, choices: []}
  ]
})
const rOff = plugLinks.extractPlugPowerReadout(plugOff, true)
assert.equal(rOff.on, false)
assert.equal(rOff.off, true)
assert.equal(rOff.powerText, '')

// 3. plugOffConfirmReason protects active printing & hot nozzle (>= 50°C), allows instant off when cooled & idle
const printingPrinter = mkCard({
  id: 'printer_1',
  name: '拓竹打印机',
  isPrinter: true,
  items: [
    {id: 'sensor.x2d_print_status', name: '打印状态', value: 'running', display: 'running', deviceClass: '', unit: '', toggle: false, choices: []},
    {id: 'sensor.x2d_left_nozzle_temp', name: '左喷嘴温度', value: '220', display: '220°C', deviceClass: 'temperature', unit: '°C', toggle: false, choices: []}
  ]
})
const warnPrinting = plugLinks.plugOffConfirmReason(printingPrinter, true)
assert.ok(warnPrinting && /中断打印/.test(warnPrinting.message))

const hotIdlePrinter = mkCard({
  id: 'printer_1',
  name: '拓竹打印机',
  isPrinter: true,
  items: [
    {id: 'sensor.x2d_print_status', name: '打印状态', value: 'finish', display: 'finish', deviceClass: '', unit: '', toggle: false, choices: []},
    {id: 'sensor.x2d_left_nozzle_temp', name: '左喷嘴温度', value: '142', display: '142°C', deviceClass: 'temperature', unit: '°C', toggle: false, choices: []},
    {id: 'sensor.x2d_right_nozzle_temp', name: '右喷嘴温度', value: '36', display: '36°C', deviceClass: 'temperature', unit: '°C', toggle: false, choices: []}
  ]
})
const warnHot = plugLinks.plugOffConfirmReason(hotIdlePrinter, true)
assert.ok(warnHot && warnHot.message.includes('142°C'))

const coolIdlePrinter = mkCard({
  id: 'printer_1',
  name: '拓竹打印机',
  isPrinter: true,
  items: [
    {id: 'sensor.x2d_print_status', name: '打印状态', value: 'finish', display: 'finish', deviceClass: '', unit: '', toggle: false, choices: []},
    {id: 'sensor.x2d_left_nozzle_temp', name: '左喷嘴温度', value: '33', display: '33°C', deviceClass: 'temperature', unit: '°C', toggle: false, choices: []},
    {id: 'sensor.x2d_right_nozzle_temp', name: '右喷嘴温度', value: '35', display: '35°C', deviceClass: 'temperature', unit: '°C', toggle: false, choices: []}
  ]
})
assert.equal(plugLinks.plugOffConfirmReason(coolIdlePrinter, true), null)
assert.equal(plugLinks.plugOffConfirmReason(fryer, true), null)

const runningWasher = mkCard({
  id: 'washer_1',
  name: '洗衣机',
  applianceType: 'washer',
  items: [
    {id: 'sensor.washer_phase', name: '程序运行节点', value: '洗涤中', display: '洗涤中', deviceClass: '', unit: '', toggle: false, choices: []}
  ]
})
const warnWasher = plugLinks.plugOffConfirmReason(runningWasher, true)
assert.ok(warnWasher && warnWasher.title.includes('洗衣机') && warnWasher.message.includes('洗涤中'))

const idleWasher = mkCard({
  id: 'washer_1',
  name: '洗衣机',
  applianceType: 'washer',
  items: [
    {id: 'sensor.washer_phase', name: '程序运行节点', value: '待机状态', display: '待机状态', deviceClass: '', unit: '', toggle: false, choices: []}
  ]
})
assert.equal(plugLinks.plugOffConfirmReason(idleWasher, true), null)

// 4. homeOfflineDevices skips devices whose linked plug is confirmed off
const offlinePrinter = mkCard({
  id: 'printer_1',
  name: '拓竹打印机',
  isPrinter: true,
  items: [
    {id: 'sensor.x2d_print_status', name: '打印状态', value: 'unavailable', display: '不可用', lastChanged: '2026-12-31T01:00:00Z', deviceClass: '', unit: '', toggle: false, choices: []}
  ]
})
assert.equal(homeTools.homeOfflineDevices([offlinePrinter], Date.parse('2026-12-31T02:00:00Z')).length, 1)
assert.equal(homeTools.homeOfflineDevices([offlinePrinter], Date.parse('2026-12-31T02:00:00Z'), new Set(['printer_1'])).length, 0)

console.log('Plug link checks passed')
