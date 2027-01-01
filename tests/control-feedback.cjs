// node tests/control-feedback.cjs — 以模拟 HA 推送验证设备回报，禁止触达真实设备。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const vue=require('vue')
global.window=global
function moduleFor(name,callService){
  const mod={}
  const src=fs.readFileSync(require.resolve('../src/'+name+'.ts'),'utf8')
  new Function('exports','require',ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(mod,id=>id==='vue'?vue:{callService})
  return mod
}
async function check(){
  const {createControlFeedback,controlSamples}=moduleFor('controlFeedback',async()=>{})
  const states={a:{state:'off'},b:{state:'off'}}
  const feedback=createControlFeedback(()=>states,assert.fail)
  await feedback.send({},'switch','turn_on',{},{entity_id:['a','b']})
  states.a.state='on'
  feedback.reconcile()
  states.a.state='off'
  states.b.state='on'
  feedback.reconcile()
  assert.equal(controlSamples.value[0].result,'等待回报')
  states.a.state='on'
  feedback.reconcile()
  assert.equal(controlSamples.value[0].result,'状态确认')

  let sent=0
  const robot=moduleFor('controlFeedback',async()=>{sent++})
  states.robot={state:'docked'}
  const tracked=robot.createControlFeedback(()=>states,assert.fail)
  const start=()=>tracked.send({},'vacuum','start',{},{entity_id:'robot'})
  await Promise.all([start(),start()])
  await start()
  assert.equal(sent,1)
  assert.equal(robot.controlSamples.value[0].result,'等待回报')
  states.robot.state='cleaning'
  tracked.reconcile()
  assert.equal(robot.controlSamples.value[0].result,'状态确认')
  await tracked.send({},'vacuum','return_to_base',{},{entity_id:'robot'})
  states.robot.state='docked'
  tracked.reconcile()
  assert.equal(robot.controlSamples.value[0].result,'状态确认')
  assert.equal(sent,2)

  const {createLightCommands}=moduleFor('lightCommands')
  const lights=createLightCommands(()=>{},async(_,domain)=>{if(domain==='switch')throw Error('failed')})
  const ids=['light.a','switch.b']
  assert.equal(await lights.power({},ids,'on'),false)
  assert(!lights.pending.has('switch.b'))
  assert(lights.pending.has('light.a'))
  lights.reconcile({'light.a':{state:'on'}})
  assert.equal(lights.pending.size,0)
  assert.equal(await lights.power({},['light.a'],'off',()=>({'light.a':{state:'off'}})),true)
  assert.equal(lights.pending.size,0)
  console.log('分批状态回报、混合灯组失败与同步回归通过')
}
check().catch(e=>{console.error(e);process.exitCode=1})
