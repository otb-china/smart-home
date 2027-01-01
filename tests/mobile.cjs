// No browser network, media or device services.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const vue=require('vue')
const compile=source=>ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
const updates={}
new Function('exports','require',compile(fs.readFileSync('src/deviceUpdates.ts','utf8')))(updates,()=>vue)
const states=vue.shallowRef({a:{state:'on'},b:{state:'off'}})
const devices=['a','b'].map(id=>updates.deviceStates([id],()=>states.value))
const list=vue.computed(()=>devices.map(d=>d.value))
const online=vue.ref(true)
let rendered=0
const cards=updates.mapCards(list,item=>({item,online:online.value,seq:++rendered}))
const initial=cards.value
states.value={...states.value,c:{}}
assert.equal(cards.value[0],initial[0])
assert.equal(rendered,2)
states.value={...states.value,b:{state:'on'}}
assert.equal(cards.value[0],initial[0])
assert.equal(cards.value[1].item.b.state,'on')
assert.equal(rendered,3)
states.value={a:states.value.a}
assert.equal(cards.value[1].item.b,undefined)
online.value=false
assert.ok(cards.value.every(c=>!c.online))

const source=fs.readFileSync('src/cap/CapCameraPreview.vue','utf8').split('<script setup lang="ts">')[1].split('</script>')[0]
function camera(stream){
  const timers=new Map()
  let start,close,seq=0
  const win={setTimeout(fn,delay){timers.set(++seq,{fn,delay});return seq},clearTimeout(id){timers.delete(id)}}
  const imports={...vue,onMounted:fn=>start=fn,onBeforeUnmount:fn=>close=fn,cameraStreamUrl:stream,signPath:async()=>''}
  const model=new Function('exports','require','window','defineProps','withDefaults','defineEmits',
    compile(source)+';return {player,playing,retry,failure,retrying}')( {},()=>imports,win,()=>({entityId:'camera.test'}),p=>p,()=>{})
  const video={canPlayType:()=>true,pause(){},load(){},removeAttribute(){},play(){this.onplaying()}}
  model.player.value=video
  return {model,start,close,timers,video,advance(ms){
    const [id,task]=[...timers].find(([,t])=>t.delay===ms)
    timers.delete(id)
    return task.fn()
  }}
}
async function run(){
  let calls=0
  const c=camera(async()=>++calls>2?'fixture':'')
  await c.start()
  await new Promise(setImmediate)
  assert.equal(c.model.retrying.value,true)
  await c.advance(1500)
  await new Promise(setImmediate)
  assert.equal(calls,2)
  assert.ok(c.model.failure.value)
  assert.equal(c.timers.size,0)
  c.model.retry()
  await new Promise(setImmediate)
  assert.ok(c.model.playing.value)
  c.video.onwaiting()
  c.close()
  assert.equal(c.timers.size,0)
  const slow=camera(()=>new Promise(()=>{}))
  slow.start()
  slow.advance(20000)
  await new Promise(setImmediate)
  slow.advance(1500)
  slow.advance(20000)
  await new Promise(setImmediate)
  assert.match(slow.model.failure.value,/超时/)
  slow.close()
  console.log('卡片局部更新、断线、视频超时与重试清理通过')
}
run().catch(e=>{console.error(e);process.exitCode=1})
