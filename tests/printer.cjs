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
const tray = {...sensor('tray_1', false, {remain:83}), subDeviceModel:'AMS 2 Pro'}
assert.equal(slots(tray)[0].material, 'PLA')
assert.equal(slots(tray)[0].remain, 83)
console.log('Printer spool checks passed')
const {printerRole,printerMediaPath}=load(read('printer'))
assert.equal(printerRole('bambu_lab','light.enclosure','','','printer_chamber'),'lamp')
assert.equal(printerRole('bambu_lab','light.enclosure','','',undefined),undefined)
assert.equal(printerRole('other','light.enclosure','','','printer_chamber'),undefined)
assert.equal(printerRole('bambu_lab','image.job','cover_image',''),'cover')
assert.equal(printerRole('bambu_lab','image.pick','pick_image',''),undefined)
assert.equal(printerRole('bambu_lab','sensor.job','','打印状态'),'job')
assert.equal(printerMediaPath('camera','camera.x2d'),'/api/camera_proxy_stream/camera.x2d')
assert.equal(printerMediaPath('cover','image.x2d'),'/api/image_proxy/image.x2d')
assert.equal(printerMediaPath('camera','camera.foo/../other'),'')

async function galleryTest(){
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
