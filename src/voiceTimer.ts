import {computed,ref,watch} from 'vue'
import {hasHaService,haSendWsMessage,waitForTimerEvent} from './home'
import {timerOwner} from './preferences'
import {parseTimer,durationLabel} from './timerSpeech'
import type {VoiceReply} from './voice'

type Timer={id:string,seconds:number,end:number,mode:'local'|'pending'|'remote'|'unknown'}
export const activeTimer=ref<Timer>()
export const timerFinished=ref('')
const now=ref(Date.now())
export const remaining=computed(()=>Math.max(0,Math.ceil(((activeTimer.value?.end??0)-now.value)/1000)))
let interval:number|undefined
let busy=false

function save(timer?:Timer){
  try {
    if(timerOwner.value){
      if(timer)sessionStorage.setItem(timerOwner.value,JSON.stringify(timer))
      else sessionStorage.removeItem(timerOwner.value)
    }
  } catch { /* 禁用浏览器存储时仍可在本页计时。 */ }
  activeTimer.value=timer
}
function tick(){
  now.value=Date.now()
  const t=activeTimer.value
  if(!t||t.end>now.value)return
  save()
  timerFinished.value=durationLabel(t.seconds)+'计时结束。'
}
watch(activeTimer,t=>{
  window.clearInterval(interval)
  if(t){
    tick()
    if(activeTimer.value)interval=window.setInterval(tick,500)
  }
},{flush:'sync'})
watch(timerOwner,(key,old)=>{
  if(!old && key && activeTimer.value){
    save(activeTimer.value)
    return
  }
  activeTimer.value=undefined
  timerFinished.value=''
  try {
    if(old && old!==key)sessionStorage.removeItem(old)
    if(!key)return
    const t=JSON.parse(sessionStorage.getItem(key)??'null') as Timer|null
    if(t && /^[a-f0-9]{24}$/.test(t.id) && Number.isInteger(t.seconds) && t.seconds>0 && t.seconds<=86400 &&
      Number.isSafeInteger(t.end) && t.end<=Date.now()+86400000 && t.end>Date.now()-60000 &&
      ['local','pending','remote','unknown'].includes(t.mode)){
      activeTimer.value={...t,mode:t.mode==='local'?'local':'unknown'}
    }else sessionStorage.removeItem(key)
  }catch{}
},{immediate:true})
document.addEventListener('visibilitychange',tick)
window.addEventListener('pageshow',tick)

const warn=(text:string):VoiceReply=>({tone:'warn',text})
function event(t:Timer,name:string){return 'qg_timer_'+t.id+'_'+name}
async function start(t:Timer){
  const title=durationLabel(t.seconds)
  const key=timerOwner.value
  let sent=false
  let failed=false
  try {
    if(await hasHaService('rest_command','qiguang_push') && activeTimer.value?.id===t.id){
      await waitForTimerEvent(event(t,'started'),()=>{
        if(timerOwner.value!==key||activeTimer.value?.id!==t.id||Date.now()>=t.end)throw new Error('expired')
        sent=true
        const ms=t.end-Date.now()
        return haSendWsMessage({type:'execute_script',sequence:[
          {event:event(t,'started')},
          {wait_for_trigger:[{trigger:'event',event_type:event(t,'cancel')}],timeout:{milliseconds:ms},continue_on_timeout:true},
          {if:[{condition:'template',value_template:'{{ wait.trigger is not none }}'}],
            then:[{event:event(t,'cancelled')}],
            else:[{action:'rest_command.qiguang_push',data:{title:'栖光 · 计时结束',body:title+'时间到了。'}}]}
        ]},ms+20000).catch(error=>{
          failed=true
          if(activeTimer.value?.id===t.id)save({...t,mode:'unknown'})
          throw error
        })
      })
      if(!failed && activeTimer.value?.id===t.id){
        save({...t,mode:'remote'})
        return
      }
    }
  } catch { /* 未确认时保留本地截止时间，不重发推送任务。 */ }
  if(activeTimer.value?.id===t.id)save({...t,mode:sent?'unknown':'local'})
}

export async function timerCommand(raw:string):Promise<VoiceReply|undefined>{
  tick()
  const current=activeTimer.value
  const intent=parseTimer(raw)??(current&&/^(?:还有多久|还剩多久|还剩多少时间|还剩几分钟)[。？！?!]?$/.test(raw.trim())?{kind:'query'}:undefined)
  if(!intent)return
  if(intent.kind==='invalid')return warn('请说清计时时长，例如“计时25分钟”或“倒计时一分半”。支持 1 秒到 24 小时。')
  if(busy)return warn('计时操作处理中，请稍候。')
  if(intent.kind==='query')return {tone:'info',text:current?'计时还剩'+durationLabel(remaining.value)+'。':'当前没有进行中的计时。'}
  if(intent.kind==='cancel'){
    if(!current)return {tone:'info',text:'当前没有进行中的计时。'}
    busy=true
    try{
      if(current.mode!=='local'){
        await waitForTimerEvent(event(current,'cancelled'),()=>haSendWsMessage({type:'execute_script',sequence:[{event:event(current,'cancel')}]}))
      }
      if(activeTimer.value?.id!==current.id)return warn('计时已结束。')
      save()
      return {tone:'ok',text:'已取消计时。'}
    }catch{return warn('未收到中枢取消确认，计时仍保留，到点可能收到提醒。')}
    finally{busy=false}
  }
  if(intent.kind!=='start')return
  if(current)return warn('已有计时，还剩'+durationLabel(remaining.value)+'。请先取消再开始新的计时。')
  busy=true
  try{
    const id=Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('')
    const t:Timer={id,seconds:intent.seconds,end:Date.now()+intent.seconds*1000,mode:'pending'}
    timerFinished.value=''
    save(t)
    await start(t)
    tick()
    if(activeTimer.value?.id!==id)return {tone:'info',text:'计时已结束。'}
    const mode=activeTimer.value.mode
    return {tone:'ok',text:'已开始'+durationLabel(intent.seconds)+'计时。'+(mode==='remote'?'到点会向手机发送提醒。':
      mode==='local'?'仅页面内提醒，请保持栖光在前台。':'后台提醒未确认，请保持栖光在前台。')}
  }finally{busy=false}
}
