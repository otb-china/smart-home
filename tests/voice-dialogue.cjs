// node tests/voice-dialogue.cjs — no HA, microphone or cloud access
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
global.window = global
const rooms = new Map([['a','客厅'],['b','厨房'],['c','卧室']])
const cards = Array.from(rooms, ([roomKey,room]) => ({
  id:roomKey,roomKey,room,name:'主灯',rockers:[],highlights:[],hasLamp:true,
  items:[{id:roomKey,name:'主灯',light:{dimmable:true,percent:60},toggle:true,value:'on'}]
}))
const calls = []
const mocks = {
  haScenes:{value:[]},haScripts:{value:[]},status:{value:'已连接'},
  timerCommand:()=>null,voiceHomeRequest:()=>null,isSmartCreationRequest:()=>false,
  isCompoundCommand:()=>false,lampDisplayName:c=>c.name,
  adjustLight:async(...args)=>{calls.push(args);return true},toggleRoomLights:async(...args)=>{calls.push(args);return true},
  buildAiCatalog:()=>[],requestAiIntent:()=>assert.fail('意外转给云端')
}
function loadSource(file){
  const result={}
  const code=fs.readFileSync(require.resolve('../src/'+file+'.ts'),'utf8')
  new Function('exports','require',ts.transpile(code,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}))(result,()=>mocks)
  return result
}
const policy=loadSource('featurePolicy')
mocks.features=policy.resolveFeatures('personal')
mocks.isRestrictedQuery=text=>policy.blockedQuery(mocks.features,text)
const gas=loadSource('utilityAccounts')
Object.assign(mocks,{utilityAccounts:{value:[]},waterAnswer:gas.waterAnswer,gasAnswer:gas.gasAnswer,todayCN:()=> '2026-12-28'})
const voice=loadSource('voice')
async function test(){
  let context
  async function say(text){
    const reply=await voice.runVoiceCommand(text,cards,rooms,context)
    context=reply.context
    return reply.text
  }
  for(const phrase of ['我没说打开客厅灯','客厅灯没打开','客厅灯打开失败','没让你关闭厨房灯','打开客厅灯没反应','不要打开客厅灯','客厅灯打开了吗','别关掉客厅灯','客厅灯关了吗','打开客厅灯，算了','厨房灯调到50%了吗','别把客厅灯关了','打开客厅灯，不对，是书房','打开客厅灯，不对，是卧室吗']){
    await say(phrase)
    assert.equal(calls.length,0,phrase)
  }
  assert.match(await say('打开主灯'),/同名/)
  assert.match(await say('打开厨房吊灯'),/房间/)
  cards[0].items[0].value='unavailable'
  assert.match(await say('客厅灯亮着吗'),/同步|确认/)
  cards[0].items[0].value='on'
  assert.equal(calls.length,0)
  assert.match(await say('客厅灯打开了吗'),/亮|开着/)
  await say('打开客厅灯，不对，是卧室')
  assert.deepEqual(calls.shift(),[['c'],'on',true])
  await say('谢谢')
  await say('调到百分之五十')
  assert.deepEqual(calls.shift(),['c','brightness',50])
  await say('厨房呢')
  assert.equal(context.room.key,'b')
  await say('把上一个房间的灯关掉')
  assert.deepEqual(calls.shift(),[['c'],'off',true])
  await say('开灯')
  await say('客厅')
  assert.deepEqual(calls.shift(),[['a'],'on',true])
  assert.match(await say('客厅灯亮度多少'),/60%/)
  await say('厨房灯开着吗')
  await say('刚才客厅那个关掉')
  assert.deepEqual(calls.shift(),[['a'],'off',true])
  context=undefined
  assert.match(await say('把它关掉'),/哪/)
  assert.match(await say('把上一个房间的灯关掉'),/哪个房间/)
  await say('不要关掉它')
  await say('开门')
  assert.equal(calls.length,0)
  const group=cards.map((c,i)=>({...c,items:[{...c.items[0],toggle:i!==0,value:i?'off':'unavailable'}]}))
  const closeAll=()=>voice.runVoiceCommand('关闭全屋灯光',group,rooms)
  assert.match((await closeAll()).text,/1 盏状态未确认/)
  assert.equal(calls.length,0)
  group[1].items[0].value='on'
  assert.match((await closeAll()).text,/跳过/)
  assert.deepEqual(calls.shift(),[['b'],'off',false])
  mocks.isCompoundCommand=()=>true
  mocks.requestAiIntent=async()=>[{type:'light_power',state:'off',all:true}]
  assert.match((await closeAll()).text,/跳过/)
  assert.deepEqual(calls.shift(),[['b'],'off',false])
  mocks.requestAiIntent=async()=>[{type:'light_power',state:'on',room:'客厅',target:'不存在的台灯'}]
  assert.equal((await closeAll()).tone,'warn')
  assert.equal(calls.length,0)
  for(const mode of ['hidden','cancel','fallback']){
    const controller=new AbortController()
    let finish
    mocks.requestAiIntent=()=>new Promise(resolve=>{finish=resolve})
    const task=voice.runVoiceCommand('关闭全屋灯光',cards,rooms,undefined,controller.signal)
    await new Promise(setImmediate)
    if(mode==='hidden')global.document={hidden:true}
    else controller.abort()
    finish(mode==='fallback'?null:[{type:'light_power',state:'off',all:true}])
    await task
    delete global.document
    assert.equal(calls.length,0,mode)
  }
  const controller=new AbortController()
  const send=mocks.toggleRoomLights
  mocks.toggleRoomLights=async(...args)=>{controller.abort();return send(...args)}
  mocks.requestAiIntent=async()=>[{type:'light_power',state:'on',room:'厨房'},{type:'light_brightness',room:'厨房',percent:70}]
  await voice.runVoiceCommand('打开厨房灯再调亮',cards,rooms,undefined,controller.signal)
  assert.equal(calls.length,1)
  assert.deepEqual(calls.shift(),[['b'],'on',true])
  mocks.isCompoundCommand=()=>false
  mocks.toggleRoomLights=send
  const run=()=>voice.runVoiceCommand('关闭客厅灯',cards,rooms)
  for(const send of [()=>undefined,async()=>false,async()=>{throw Error('拒绝')}]) {
    mocks.toggleRoomLights=send
    assert.equal((await run()).tone,'warn')
  }
  const originalTimer=global.setTimeout
  try {
    let deadline,resolve
    global.setTimeout=(fn,ms)=>{assert.equal(ms,4000);deadline=fn}
    let sent=0
    mocks.toggleRoomLights=()=>new Promise(done=>{sent++;resolve=done})
    const delayed=run()
    await new Promise(setImmediate)
    resolve(true)
    assert.equal((await delayed).tone,'ok')
    const pending=run()
    await new Promise(setImmediate)
    deadline()
    const reply=await pending
    assert.equal(reply.tone,'warn')
    assert.match(reply.text,/还没回复/)
    resolve(true)
    assert.equal(sent,2)
  } finally { global.setTimeout=originalTimer }
  mocks.adjustLight=async id=>id==='a'
  assert.equal((await voice.runVoiceCommand('全屋灯调亮一点',cards,rooms)).tone,'warn')
  // 合成双能源数据，传感器 ID 无英文后缀，燃气不能回退到电费余额。
  const registry=[],states={}
  for (const [key,name,state,attributes] of [
    ['a','账户余额','75.01'],['b','欠费金额','0'],['c','最近抄表读数','99'],
    ['d','表内余气','unavailable'],['e','最近账期燃气费','9.4',{month:'202611'}],
    ['f','最近账期用气量','4',{month:'202611',history:{202610:{usage:0,amount:0},202611:{usage:4,amount:9.4}}}]
  ]){
    registry.push({platform:'qiguang_gas',device_id:'g',entity_id:'sensor.'+key,original_name:name})
    states['sensor.'+key]={state,attributes}
  }
  mocks.utilityAccounts.value=gas.readUtilityAccounts(registry,states)
  const meter=mocks.utilityAccounts.value[0]
  assert.equal(meter.balanceId,'sensor.a')
  assert.equal(meter.monthly.length,2)
  assert.match(await say('燃气余额还剩多少钱'),/75.01元/)
  assert.match(await say('燃气欠费多少'),/0元/)
  assert.match(await say('上个月燃气费多少'),/11月.*4方.*9.4元/)
  assert.match(await say('10月用气量'),/0方/)
  assert.match(await say('本月燃气费多少'),/暂无账单/)
  assert.match(await say('燃气还剩几方'),/暂无数据/)
  assert.match(await say('燃气表读数'),/99方/)
  assert.equal(gas.gasAnswer('厨房天然气浓度多少',[meter],''),undefined)
  states['sensor.a'].state='unavailable'
  assert.equal(gas.readUtilityAccounts(registry,states)[0].balance,undefined)
  Object.assign(mocks,{utilityBalanceSensors:{value:[{id:meter.balanceId,label:'燃气余额'}]},
    cleanSpeechTranscript:s=>s,routeLabel:()=> '手机',makeRoute:()=>undefined,
    reminderSettings:{value:{mode:'phone',speaker:'',start:'22:00',end:'07:00'}},
    electricityAccounts:{value:[{entityIds:['sensor.power_balance']}]}})
  Object.assign(mocks,loadSource('automationApi'),loadSource('smartDraft'))
  const printer={name:'拓竹打印机',room:'客厅',items:[{printerPart:'job',id:'sensor.printer_status'}]}
  const done=await mocks.parseSmartVoiceDraft('打印完成后手机提醒我',[printer],rooms)
  assert.deepEqual(done.draft.draft.triggers,[{type:'device_state',entityId:'sensor.printer_status',label:printer.name,from:'running',state:'finish',forMinutes:0}])
  assert.equal(done.draft.draft.actions[0].type,'notify')
  assert.equal(done.draft.draft.actions[0].printerReport,undefined)
  const costTypo=await mocks.parseSmartVoiceDraft('打印机打印文提醒我并加上耗电筒计',[printer],rooms)
  assert.equal(costTypo.draft.draft.actions[0].type,'notify')
  assert.deepEqual(costTypo.draft.draft.actions[0].printerReport,{entityId:'sensor.printer_status'})
  const costFull=await mocks.parseSmartVoiceDraft('打印机打印完提醒我并加上耗材和耗电统计',[printer],rooms)
  assert.deepEqual(costFull.draft.draft.actions[0].printerReport,{entityId:'sensor.printer_status'})
  assert.ok((await mocks.parseSmartVoiceDraft('打印失败提醒我',[printer],rooms)).error)
  const reply=await voice.runVoiceCommand('燃气余额低于二十元提醒我',cards,rooms)
  const rule=reply.smartDraft.draft
  assert.equal(rule.triggers[0].entityId,'sensor.a')
  assert.equal(rule.triggers[0].value,20)
  assert.equal(rule.triggers[0].direction,'below')
  assert.equal(rule.actions[0].type,'notify')
  for(const [id,name,state,attributes] of [
    ['w','账户余额','311'],['r','最近抄表读数','85'],['q','欠费金额','0'],
    ['u','最近账期用水量','15',{history:[
      {date:'2026-11-06',start:'2026-08-04',end:'2026-11-05',usage:15,amount:51}
    ]}]
  ]){
    registry.push({platform:'qiguang_water',device_id:'water',entity_id:'sensor.'+id,original_name:name})
    states['sensor.'+id]={state,attributes}
  }
  states['sensor.a'].state='75.01'
  mocks.utilityAccounts.value=gas.readUtilityAccounts(registry,states)
  mocks.utilityBalanceSensors.value.push({id:'sensor.w',label:'水费余额'})
  assert.match(await say('水费余额还有多少'),/311元/)
  assert.match(await say('最近用水量'),/15吨.*51元/)
  assert.match(await say('今天用水量'),/账期/)
  assert.match(await say('水表读数'),/85吨/)
  assert.match(await say('燃气余额多少'),/75.01元/)
  for(const [name,id] of [['水费','sensor.w'],['燃气','sensor.a']]){
    const result=await voice.runVoiceCommand(name+'余额低于30元提醒我',cards,rooms)
    assert.equal(result.smartDraft.draft.triggers[0].entityId,id)
  }
  mocks.utilityBalanceSensors.value=[]
  assert.equal((await voice.runVoiceCommand('燃气余额低于30元提醒我',cards,rooms)).smartDraft,undefined)
  mocks.toggleRoomLights=send
  mocks.features=policy.resolveFeatures('commercial')
  mocks.requestAiIntent=()=>assert.fail('商用版意外调用云端')
  mocks.buildAiCatalog=()=>assert.fail('商用版意外构建设备目录')
  for(const q of ['水费余额','燃气还剩几方','电费余额','水费低于20元提醒我','手机推送']){
    const blocked=await voice.runVoiceCommand(q,cards,rooms)
    assert.match(blocked.text,/未开放/)
    assert(!blocked.smartDraft)
  }
  assert.match((await mocks.parseSmartVoiceDraft('门口有人时给我发手机提醒',cards,rooms)).error,/未开放/)
  assert.equal(mocks.utilityBalanceDraft('sensor.w'),null)
  assert.equal((await run()).tone,'ok')
  assert.deepEqual(calls.pop(),[['a'],'off',true])

  // Linked-plug voice safety + printer chamber light & power tests
  mocks.features=policy.resolveFeatures('personal')
  Object.assign(mocks, loadSource('entityQuirks'))
  Object.assign(mocks, loadSource('capabilities'))
  Object.assign(mocks, loadSource('plugLinks'))
  const plugCalls=[]
  const haCalls=[]
  mocks.savedPlugLinks={value:{plug_printer:'dev_printer',plug_washer:'dev_washer'}}
  mocks.setPlugPower=async(ids,state)=>{plugCalls.push({ids,state});return true}
  mocks.haCallHaService=async(domain,service,data,target)=>{haCalls.push({domain,service,data,target});return true}

  const printerCard={
    id:'dev_printer',roomKey:'a',room:'客厅',name:'拓竹打印机',isPrinter:true,rockers:[],highlights:[],
    items:[
      {id:'sensor.p_status',name:'打印状态',value:'running',display:'打印中',printerPart:'job'},
      {id:'sensor.p_nozzle',name:'左喷嘴温度',value:'220',display:'220 °C',unit:'°C',deviceClass:'temperature',printerPart:'nozzle'},
      {id:'light.p_lamp',name:'腔体灯',value:'off',display:'关',printerPart:'lamp'}
    ]
  }
  const printerPlug={
    id:'plug_printer',roomKey:'a',room:'客厅',name:'3D打印机',isPlug:true,active:true,rockers:[],highlights:[],
    plug:{id:'switch.plug_printer',toggle:true,value:'on',display:'开启'},items:[]
  }
  const kitchenPlug={
    id:'plug_kitchen',roomKey:'b',room:'厨房',name:'厨房插座',isPlug:true,active:true,rockers:[],highlights:[],
    plug:{toggle:true,value:'on',display:'开启'},items:[]
  }
  const washerCard={
    id:'dev_washer',roomKey:'c',room:'卧室',name:'洗衣机',isAppliance:true,applianceType:'washer',rockers:[],highlights:[],
    items:[{id:'sensor.w_state',name:'运行状态',value:'washing',display:'洗涤中'}]
  }
  const washerPlug={
    id:'plug_washer',roomKey:'c',room:'卧室',name:'洗衣机插座',isPlug:true,active:true,rockers:[],highlights:[],
    plug:{toggle:true,value:'on',display:'开启'},items:[]
  }
  const linkedCards=[...cards,printerCard,printerPlug,kitchenPlug,washerCard,washerPlug]

  // 1) Batch "关闭全屋插座" skips device-bound plugs and only turns off independent plugs
  const allOff=await voice.runVoiceCommand('关闭全屋插座',linkedCards,rooms)
  assert.equal(allOff.tone,'ok')
  assert.deepEqual(plugCalls.shift(),{ids:['plug_kitchen'],state:'off'})

  // 2) Room batch "关闭客厅插座" where only plug in 客厅 is bound -> does not cut power
  const roomOff=await voice.runVoiceCommand('关闭客厅插座',linkedCards,rooms)
  assert.match(roomOff.text,/已关联至专属设备|不参与批量/)
  assert.equal(plugCalls.length,0)

  // 3) Printer print control remains strictly read-only
  const printStart=await voice.runVoiceCommand('让打印机开始打印',linkedCards,rooms)
  assert.equal(printStart.tone,'warn')
  assert.match(printStart.text,/只读/)
  assert.equal(haCalls.length,0)

  // 4) Printer chamber light can be turned on via voice
  const lampOn=await voice.runVoiceCommand('打开打印机照明',linkedCards,rooms)
  assert.equal(lampOn.tone,'ok')
  assert.deepEqual(haCalls.shift(),{domain:'light',service:'turn_on',data:{},target:{entity_id:'light.p_lamp'}})

  // 5) Cutting power to printing printer is blocked by safety guard
  const cutPrinting=await voice.runVoiceCommand('给打印机断电',linkedCards,rooms)
  assert.equal(cutPrinting.tone,'warn')
  assert.match(cutPrinting.text,/已拦截断电/)
  assert.equal(plugCalls.length,0)

  // 6) Cutting power while nozzle is still hot (>50°C) is also blocked
  printerCard.items[0].value='idle'
  printerCard.items[0].display='待机'
  printerCard.items[1].value='68'
  printerCard.items[1].display='68 °C'
  const cutHot=await voice.runVoiceCommand('关闭3D打印机插座',linkedCards,rooms)
  assert.equal(cutHot.tone,'warn')
  assert.match(cutHot.text,/已拦截断电.*68/)
  assert.equal(plugCalls.length,0)

  // 7) Cutting power when idle & cooled succeeds
  printerCard.items[1].value='32'
  printerCard.items[1].display='32 °C'
  const cutCool=await voice.runVoiceCommand('给打印机断电',linkedCards,rooms)
  assert.equal(cutCool.tone,'ok')
  assert.deepEqual(plugCalls.shift(),{ids:['plug_printer'],state:'off'})

  // 8) Chamber light rejected gracefully when printer plug is off
  printerPlug.plug.value='off'
  const lampWhileOff=await voice.runVoiceCommand('打开打印机照明',linkedCards,rooms)
  assert.equal(lampWhileOff.tone,'warn')
  assert.match(lampWhileOff.text,/已断电/)
  assert.equal(haCalls.length,0)

  // 9) Named bound plug for running washer is blocked, allowed when idle
  const cutWasherBusy=await voice.runVoiceCommand('关闭洗衣机插座',linkedCards,rooms)
  assert.equal(cutWasherBusy.tone,'warn')
  assert.match(cutWasherBusy.text,/已拦截断电/)
  assert.equal(plugCalls.length,0)
  washerCard.items[0].value='standby'
  washerCard.items[0].display='待机'
  const cutWasherIdle=await voice.runVoiceCommand('关闭洗衣机插座',linkedCards,rooms)
  assert.equal(cutWasherIdle.tone,'ok')
  assert.deepEqual(plugCalls.shift(),{ids:['plug_washer'],state:'off'})

  // 10) Voice automation drafts for printer lighting & cooling auto power-off
  Object.assign(mocks,loadSource('automationOptions'),loadSource('printerCooling'))
  const smartDraftMod = loadSource('smartDraft')
  assert.equal(smartDraftMod.isSmartCreationRequest('打印机开始打印时自动打开照明'), true)
  assert.equal(smartDraftMod.isSmartCreationRequest('打印完成后自动关闭照明'), true)
  assert.equal(smartDraftMod.isSmartCreationRequest('打印机喷嘴温度低于45度持续5分钟自动断电'), true)

  const lightStart = await smartDraftMod.parseSmartVoiceDraft('打印机开始打印时自动打开照明', linkedCards, rooms)
  assert.deepEqual(lightStart.draft.draft.triggers, [
    {type:'device_state',label:'拓竹打印机',entityId:'sensor.p_status',state:'running',forMinutes:0}
  ])
  assert.deepEqual(lightStart.draft.draft.actions, [
    {type:'appliance',domain:'light',entityId:'light.p_lamp',label:'客厅 · 拓竹打印机 · 照明',service:'turn_on',summary:'开启'}
  ])

  const lightFinish = await smartDraftMod.parseSmartVoiceDraft('打印完成后自动关闭照明', linkedCards, rooms)
  assert.deepEqual(lightFinish.draft.draft.triggers, [
    {type:'device_state',label:'拓竹打印机',entityId:'sensor.p_status',from:'running',state:'finish',forMinutes:0}
  ])
  assert.deepEqual(lightFinish.draft.draft.actions, [
    {type:'appliance',domain:'light',entityId:'light.p_lamp',label:'客厅 · 拓竹打印机 · 照明',service:'turn_off',summary:'关闭'}
  ])

  const coolingText='打印机喷嘴低于45度持续5分钟自动断电'
  assert.match((await smartDraftMod.parseSmartVoiceDraft(coolingText,linkedCards,rooms)).error,/左右喷嘴/)
  printerCard.items.push({id:'sensor.right_nozzle',name:'右喷嘴温度',unit:'°C'},
    {id:'sensor.bed_temp',name:'热床温度',unit:'°C'},
    {id:'sensor.bed_target',name:'热床目标温度',unit:'°C'})
  const coolOff = await smartDraftMod.parseSmartVoiceDraft(coolingText, linkedCards, rooms)
  const draft=coolOff.draft.draft
  assert.equal(draft.matchAll,true)
  assert.equal(draft.actions[0].cooling,true)
  assert.equal(draft.triggers[0].forMinutes,5)
  assert.equal(mocks.verifyCooling(draft.triggers,printerCard.items),true)
  assert.equal(mocks.verifyCooling(draft.triggers.slice(1),printerCard.items),false)
  const checks=mocks.coolingGuard(draft.triggers).conditions
  assert.equal(checks.length,5)
  assert.deepEqual(checks.slice(1).map(c=>c.entity_id),['sensor.p_nozzle','sensor.right_nozzle','sensor.bed_temp','sensor.p_status'])
  assert.equal(checks.at(-1).state,'finish')
  assert.ok(checks.slice(1,4).every(c=>c.below===45))
  delete mocks.savedPlugLinks.value.plug_printer
  assert.match((await smartDraftMod.parseSmartVoiceDraft(coolingText,linkedCards,rooms)).error,/关联/)
  mocks.savedPlugLinks.value.plug_printer='dev_printer'
  const coolDefault = await smartDraftMod.parseSmartVoiceDraft('打印机冷却后自动关闭打印机电源', linkedCards, rooms)
  assert.equal(coolDefault.draft.draft.triggers[0].value, 45)
  assert.equal(coolDefault.draft.draft.actions[0].entityIds[0], 'switch.plug_printer')

  console.log('语音对话、控制结果、自用和商用水气权限回归通过')
}
test().catch(err=>{console.error(err);process.exitCode=1})
