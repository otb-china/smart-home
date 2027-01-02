// Offline printer detail checks. No HA connection or printer commands.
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
const {extractPrinterInfo} = load(read('capabilities'), {'./entityQuirks': load(read('entityQuirks'))})
const {parseSpoolMeta} = load('export ' + read('home').match(/function parseSpoolMeta[^]*?\n\}/)[0])
function sensor(name, loaded, attrs = {}, value = 'PLA') {
  return {id:'sensor.' + name, name, value, display:value, subDevice:name, subDeviceModel:'External Spool',
    spool:parseSpoolMeta(value, {type:'PLA', color:'#000000FF', empty:false, in_extruder:loaded, ...attrs})}
}
const slots = (...items) => extractPrinterInfo({items}, true).accessories.flatMap(a => a.slots)
for (const right of [true,false]) {
  const pair = slots(sensor('left', !right), sensor('right', right))
  assert.equal(pair[+right].material, 'PLA')
  assert.equal(pair[+right].color, '#000000')
  assert.equal(pair[+right].active, false)
  assert.equal(pair[+!right].material, '未进料')
  assert.equal(pair[+!right].color, undefined)
}
assert.equal(slots(sensor('left', false, {active:true}))[0].active, false)
assert.equal(slots(sensor('right', true, {active:true}))[0].active, true)
assert.equal(slots(sensor('left', false, {empty:true}))[0].material, '空')
assert.equal(slots(sensor('left', undefined))[0].material, '待确认')
assert.equal(slots(sensor('left', true, {}, 'unavailable'))[0].material, '待确认')
const tray = {...sensor('tray_1', false, {remain:83, color:'#0078BFFF', color_name:'Lake Blue'}), subDeviceModel:'AMS 2 Pro'}
assert.equal(slots(tray)[0].material, 'PLA')
assert.equal(slots(tray)[0].remain, 83)
assert.equal(slots(tray)[0].colorName, 'Lake Blue')
// Unassigned/unknown AMS tray (#00000000 + ? + unknown:true) must NOT be mislabeled as transparent
const unknownTray = {
  id: 'sensor.ams_tray_1', name: '1 槽', value: '?', display: '?', subDevice: '拓竹耗材箱', subDeviceModel: 'AMS 2 Pro',
  spool: parseSpoolMeta('?', {type: '?', name: '?', color: '#00000000', remain: -1, empty: false, unknown: true})
}
const unknownSlot = slots(unknownTray)[0]
assert.equal(unknownSlot.material, '未识别')
assert.equal(unknownSlot.unknown, true)
assert.equal(unknownSlot.transparent, undefined)
assert.equal(unknownSlot.color, undefined)
// Genuine clear filament (#FFFFFF00) remains transparent
const clearTray = {
  id: 'sensor.ams_tray_2', name: '2 槽', value: 'PETG', display: 'PETG', subDevice: '拓竹耗材箱', subDeviceModel: 'AMS 2 Pro',
  spool: parseSpoolMeta('PETG', {type: 'PETG', color: '#FFFFFF00', remain: 80, empty: false, unknown: false})
}
const clearSlot = slots(clearTray)[0]
assert.equal(clearSlot.material, 'PETG')
assert.equal(clearSlot.transparent, true)
assert.equal(clearSlot.unknown, undefined)
assert.equal(slots(sensor('left', false, {color_name:'Black'}))[0].colorName, undefined)
assert.equal(slots(sensor('right', true, {color_name:'Black'}))[0].colorName, 'Black')

// Verify dual-nozzle telemetry, target temps, print_status priority over current_stage, speed & fans
const x2dInfo = extractPrinterInfo({
  items: [
    {id:'sensor.x2d_current_stage', name:'当前阶段', value:'idle', display:'idle'},
    {id:'sensor.x2d_print_status', name:'打印状态', value:'finish', display:'finish'},
    {id:'sensor.x2d_print_progress', name:'打印进度', value:'100', display:'100%'},
    {id:'sensor.x2d_current_layer', name:'当前层', value:'6', display:'6'},
    {id:'sensor.x2d_total_layer_count', name:'总层数', value:'6', display:'6'},
    {id:'sensor.x2d_left_nozzle_temperature', name:'左喷嘴温度', value:'36', display:'36°C', unit:'°C'},
    {id:'sensor.x2d_left_nozzle_target_temperature', name:'左喷嘴目标温度', value:'0', display:'0°C', unit:'°C'},
    {id:'sensor.x2d_right_nozzle_temperature', name:'右喷嘴温度', value:'38', display:'38°C', unit:'°C'},
    {id:'sensor.x2d_right_nozzle_target_temperature', name:'右喷嘴目标温度', value:'0', display:'0°C', unit:'°C'},
    {id:'sensor.x2d_bed_temperature', name:'热床温度', value:'31', display:'31°C', unit:'°C'},
    {id:'sensor.x2d_bed_target_temperature', name:'热床目标温度', value:'0', display:'0°C', unit:'°C'},
    {id:'sensor.x2d_chamber_temperature', name:'打印仓温度', value:'31', display:'31°C', unit:'°C'},
    {id:'sensor.x2d_chamber_target_temperature', name:'室目标温度', value:'0', display:'0°C', unit:'°C'},
    {id:'sensor.x2d_speed_profile', name:'速度配置文件', value:'standard', display:'standard'},
    {id:'sensor.x2d_part_fan_speed', name:'零件风扇转速', value:'0', display:'0%'},
    {id:'sensor.ams_temperature', name:'拓竹耗材箱 温度', value:'31.2', display:'31.2°C', deviceClass:'temperature', subDevice:'拓竹耗材箱'},
    {id:'sensor.ams_drying_temperature', name:'拓竹耗材箱 干燥温度', value:'55', display:'55°C', deviceClass:'temperature', subDevice:'拓竹耗材箱'},
    {id:'sensor.ams_humidity', name:'拓竹耗材箱 湿度', value:'29', display:'29%', deviceClass:'humidity', subDevice:'拓竹耗材箱'},
    {id:'sensor.ams_connected_nozzle', name:'拓竹耗材箱 连接喷嘴', value:'left', display:'left', subDevice:'拓竹耗材箱'},
    {...sensor('tray_1', false, {remain:83}), subDevice:'拓竹耗材箱', subDeviceModel:'AMS 2 Pro'}
  ]
}, true)
assert.equal(x2dInfo.stateText, '已完成')
assert.equal(x2dInfo.tone, 'done')
assert.equal(x2dInfo.progress, 100)
assert.equal(x2dInfo.layerShort, '6/6')
assert.equal(x2dInfo.nozzles.length, 2)
assert.equal(x2dInfo.nozzles[0].current, '36')
assert.equal(x2dInfo.nozzles[0].target, '0')
assert.equal(x2dInfo.nozzles[1].current, '38')
assert.equal(x2dInfo.bed.current, '31')
assert.equal(x2dInfo.bed.target, '0')
assert.equal(x2dInfo.chamber.current, '31')
assert.equal(x2dInfo.chamber.target, '0')
assert.equal(x2dInfo.speedText, '标准')
assert.equal(x2dInfo.fanText, '关闭')
assert.equal(x2dInfo.accessories[0].tempText, '31.2°C')
assert.equal(x2dInfo.accessories[0].humText, '29%')
assert.equal(x2dInfo.accessories[0].connectedNozzle, 'left')
console.log('Printer spool checks passed')
const {printerRole,printerMediaPath,formatPrintTitle,filamentColorLabel}=load(read('printer'))
assert.equal(filamentColorLabel('Lake Blue', '#0078BF'),'湖蓝')
assert.equal(filamentColorLabel('Matte Ash Grey', '#9B9EA0'),'灰白')
assert.equal(filamentColorLabel('Blue Gray', '#5B6579'),'蓝灰')
assert.equal(filamentColorLabel('Peanut Brown', '#B89B7A'),'花生棕')
assert.equal(filamentColorLabel('Jade White', '#FFFFFF'),'玉石白')
assert.equal(filamentColorLabel(undefined, '#1672CC'),'湖蓝')
assert.equal(filamentColorLabel(undefined, '#5C6873'),'蓝灰')
assert.equal(filamentColorLabel(undefined, '#000000'),'黑色')
assert.equal(filamentColorLabel(undefined, undefined, true),'透明')
assert.equal(formatPrintTitle('手工版机盖开孔画线板【v1.1】_手工版机盖开孔画线板'),'手工版机盖开孔画线板【v1.1】')
assert.equal(formatPrintTitle('手工版机盖开孔画线板【v1.1】 _手工版机盖开孔画线板'),'手工版机盖开孔画线板【v1.1】')
assert.equal(formatPrintTitle('手工版机盖开孔画线板_手工版机盖开孔画线板'),'手工版机盖开孔画线板')
assert.equal(formatPrintTitle('手工版机盖开孔画线板_手工版机盖开孔画线板【v1.1】'),'手工版机盖开孔画线板【v1.1】')
assert.equal(formatPrintTitle('【v1.1】手工版机盖开孔画线板_手工版机盖开孔画线板'),'【v1.1】手工版机盖开孔画线板')
assert.equal(formatPrintTitle('手工版机盖开孔画线板_底盖'),'手工版机盖开孔画线板_底盖')
assert.equal(formatPrintTitle('手工版机盖开孔画线板_第2盘'),'手工版机盖开孔画线板_第2盘')
assert.equal(formatPrintTitle('2026支架_26'),'2026支架_26')
assert.equal(formatPrintTitle('机盖画线板.gcode.3mf'),'机盖画线板')
assert.equal(printerRole('bambu_lab','light.enclosure','','','printer_chamber'),'lamp')
assert.equal(printerRole('bambu_lab','light.enclosure','','',undefined),undefined)
assert.equal(printerRole('other','light.enclosure','','','printer_chamber'),undefined)
assert.equal(printerRole('bambu_lab','select.x2d_printing_speed','printing_speed','打印速度',undefined),'speed')
assert.equal(printerRole('bambu_lab','select.x2d_airduct_mode','airduct_mode','风道模式',undefined),undefined)
assert.equal(printerRole('other','select.x2d_printing_speed','printing_speed','打印速度',undefined),undefined)
assert.equal(printerRole('bambu_lab','image.job','cover_image',''),'cover')
assert.equal(printerRole('bambu_lab','image.pick','pick_image',''),undefined)
assert.equal(printerRole('bambu_lab','sensor.job','','打印状态'),'job')
assert.equal(printerMediaPath('camera','camera.x2d'),'/api/camera_proxy/camera.x2d')
assert.equal(printerMediaPath('cover','image.x2d'),'/api/image_proxy/image.x2d')
assert.equal(printerMediaPath('camera','camera.foo/../other'),'')

const applianceRules = load(read('applianceRules'), {
  './home': {resolveVacuumRooms: () => [], ECOVACS_V2_FREECLEAN_MODEL: /^$/},
  './entityQuirks': load(read('entityQuirks')),
  './capabilities': load(read('capabilities'), {'./entityQuirks': load(read('entityQuirks'))})
})
const printerAutoOpts = applianceRules.appliances([{
  id: 'printer_1',
  name: '拓竹打印机',
  room: '客厅',
  isPrinter: true,
  rockers: [],
  items: [
    {id: 'light.x2d_chamber_light', name: '腔灯', printerPart: 'lamp', toggle: true, choices: [], value: 'off', display: '关闭'},
    {id: 'select.x2d_speed', name: '打印速度', printerPart: 'speed', toggle: false, choices: ['silent', 'standard'], value: 'standard', display: '标准'},
    {id: 'button.x2d_stop', name: '停止工作', toggle: false, pressable: true, choices: [], value: '', display: ''}
  ]
}], c => c.room)
assert.equal(printerAutoOpts.length, 1)
assert.equal(printerAutoOpts[0].entityId, 'light.x2d_chamber_light')
assert.equal(printerAutoOpts[0].domain, 'light')
assert.deepEqual(printerAutoOpts[0].actions.map(a => a.service), ['turn_on', 'turn_off'])

const printerCostMod = load(read('printerCost'), {
  './features': {features: {bambu: true, electricity: true}},
  './home': {haSendWsMessage: async () => null}
})
assert.equal(
  printerCostMod.formatJobCostBrief({
    finished_at: '2026-12-31T16:00:00+08:00',
    printer_entity_id: 'sensor.x2d_print_status',
    printer_name: '拓竹打印机',
    task_name: '画线板',
    duration_sec: 5040,
    weight_g: 32.5,
    filament_cost: 2.28,
    materials: [],
    energy_kwh: 0.24,
    energy_cost: 0.1,
    energy_source: 'meter',
    electricity_price: 0.415,
    total_cost: 2.38
  }),
  '耗材 32.5g (¥2.28) · 耗电 0.24度 (¥0.10) · 共 ¥2.38'
)
assert.equal(printerCostMod.fmtJobDuration(5040), '1小时24分')

// Verify automationApi round-trip for qiguang_energy.notify_printer_report
let savedAutoPayload = null
const lighting=load(read('automationLighting'))
const options=load(read('automationOptions'),{'./automationLighting':lighting})
const cooling=load(read('printerCooling'),{'./automationOptions':options})
const coolingCards={value:[]}
const autoApi = load(read('automationApi'), {
  './features': {features: {phonePush: true, bambu: true, electricity: true}},
  './fryerRules': {describeFryer: () => '', fryerGuard: {}, fryerTrigger: () => ({}), readFryerTrigger: () => null},
  './reminders': {reminderStep: () => ({}), readRoute: () => undefined, routeLabel: () => '手机提醒'},
  './ruleLimits': {limitBlocks: () => ({conditions: [], actions: []}), readLimits: (c, a) => ({conditions: c, actions: a, options: {}})},
  './applianceRules': {areaIds: () => [], areaAction: () => ({})},
  './automationOptions': options,
  './automationLighting': lighting,
  './printerCooling': cooling,
  './preferences': {savedPlugLinks:{value:{plug:'printer'}}},
  './home': {
    automationState: () => undefined,
    cards: coolingCards,
    haAutomations: {value: []},
    haCallHaService: async () => {},
    haRequestConfig: async (_url, opts) => {
      if (opts?.method === 'POST') {
        savedAutoPayload = JSON.parse(opts.body)
        return {}
      }
      return savedAutoPayload
    },
    haSendWsMessage: async () => ({config: savedAutoPayload}),
    notice: {value: ''}
  }
})
async function reportRoundTrip() {
  const id = await autoApi.saveHaAutomation({
    configId: 'qg_printer_cost_test',
    name: '拓竹打印机打印完成与消耗提醒',
    triggers: [{type: 'device_state', entityId: 'sensor.x2d_print_status', label: '拓竹打印机', from: 'running', state: 'finish', forMinutes: 0}],
    window: autoApi.defaultConditionWindow(),
    actions: [{type: 'notify', title: '拓竹打印机 · 打印完成', body: '拓竹打印机已完成打印', printerReport: {entityId: 'sensor.x2d_print_status'}}]
  })
  assert.equal(id, 'qg_printer_cost_test')
  assert.equal(savedAutoPayload.actions[0].action, 'qiguang_energy.notify_printer_report')
  assert.equal(savedAutoPayload.actions[0].data.printer_entity_id, 'sensor.x2d_print_status')
  const loaded = await autoApi.loadHaAutomation('automation.test', id, 'fallback', x => x)
  assert.equal(loaded.unsupported, false)
  assert.equal(loaded.draft.actions.length, 1)
  assert.deepEqual(loaded.draft.actions[0].printerReport, {entityId: 'sensor.x2d_print_status'})
  assert.match(autoApi.describeAction(loaded.draft.actions[0]), /含耗材与耗电统计/)
}

async function galleryTest(){
  await reportRoundTrip()
  const temps=['sensor.left_nozzle','sensor.right_nozzle','sensor.bed_temp']
  coolingCards.value=[
    {id:'printer',isPrinter:true,items:[{id:'sensor.job',printerPart:'job'},...temps.map(id=>({id,name:id,unit:'°C'}))]},
    {id:'plug',isPlug:true,plug:{id:'switch.plug'}}
  ]
  const draft={name:'冷却',matchAll:true,window:autoApi.defaultConditionWindow(),
    triggers:[...temps.map(entityId=>({type:'numeric',entityId,direction:'below',value:45})),
      {type:'device_state',entityId:'sensor.job',state:'finish',forMinutes:0}],
    actions:[{type:'switch',cooling:true,state:'off',entityIds:['switch.plug'],label:'供电'}]}
  const id=await autoApi.saveHaAutomation(draft)
  assert.equal(savedAutoPayload.conditions[0].conditions.length,4)
  assert.equal(savedAutoPayload.actions[0].conditions.length,5)
  assert.equal(savedAutoPayload.actions[1].action,'switch.turn_off')
  const roundTrip=await autoApi.loadHaAutomation('automation.test',id,'fallback',x=>x)
  assert.equal(roundTrip.unsupported,false)
  assert.equal(roundTrip.draft.actions[0].cooling,true)
  await autoApi.saveHaAutomation(roundTrip.draft)
  await assert.rejects(autoApi.saveHaAutomation({...draft,matchAll:false}),/关联插座/)
  savedAutoPayload.actions[0].conditions.pop()
  assert.equal((await autoApi.loadHaAutomation('automation.test',id,'fallback',x=>x)).unsupported,true)
  draft.triggers[0].forMinutes=5
  await autoApi.saveHaAutomation(draft)
  const timer=savedAutoPayload.triggers.at(-1)
  assert.equal(timer.trigger,'template')
  assert.equal(timer.for.minutes,5)
  assert.ok(savedAutoPayload.triggers.slice(0,-1).every(t=>t.enabled===false))
  for(const id of [...temps,'sensor.job'])assert.ok(timer.value_template.includes(id))
  assert.equal((await autoApi.loadHaAutomation('automation.test',id,'fallback',x=>x)).unsupported,false)
  coolingCards.value=[]
  await assert.rejects(autoApi.saveHaAutomation(draft),/关联插座/)
  const printer=load(read('printer'))
  const root=printer.printerCacheRoot('X2D_TEST')
  assert.equal(printer.printerCacheRoot('../another'),'')
  const node=(file,dir=false)=>({media_content_id:root+file,can_expand:dir})
  const browse=async id=>id===root+'cache' ?
    [node('cache/10-上一次.gcode.png'),node('cache/上一次.png'),node('cache/另一件.jpg')] :
    [node('cache',true),node('active-cover.png'),node('本次.png'),node('../other.png'),node('foo.3mf'),
      {media_content_id:root.replace('TEST','OTHER')+'secret.png'}]
  const list=await printer.cachedPrintCovers(root,browse,()=>true,'本次')
  assert.deepEqual(list.map(x=>x.name),['上一次','另一件'])
  assert.deepEqual(await printer.cachedPrintCovers(root,browse,()=>false,''),[])
  assert.deepEqual(await printer.cachedPrintCovers(root,async()=>[],()=>true,''),[])
  console.log('Printer gallery checks passed')
}
galleryTest().catch(e=>{console.error(e);process.exitCode=1})
