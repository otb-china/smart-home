<script setup lang="ts">
import {ref,watch} from 'vue'
import {haAutomations,automationState,haSendWsMessage} from './home'
import {describeAction,describeTrigger,toHaConditions,type SmartAutomationDraft} from './automationApi'
import {isEvent,slotCheck,stateCheck,validateSlots} from './automationOptions'
import {presenceLight} from './automationLighting'

const props=defineProps<{draft:SmartAutomationDraft,second?:SmartAutomationDraft,lookup:(id:string)=>string,disabled:boolean}>()
const lines=ref<string[]>([])
const busy=ref(false)
let version=0
watch(()=>JSON.stringify([props.draft,props.second,props.disabled]),()=>{version++;lines.value=[];busy.value=false})

// 只使用中枢的条件测试接口。时段和日出日落按 HA 所在时区判断。
async function test(condition:Record<string,unknown>) {
  const data=await haSendWsMessage<{result?:boolean}>({type:'test_condition',condition})
  if(typeof data.result!=='boolean') throw new Error()
  return data.result
}
async function preview(d:SmartAutomationDraft) {
  const out:string[]=[]
  if(!d.triggers.length) return ['请先添加触发条件']
  if(!d.actions.length && !d.slots?.length) return ['请先添加动作']
  try {validateSlots(d.slots??[])} catch(e){return [(e as Error).message]}
  if(d.entityId && !haAutomations.value.find(a=>a.id===d.entityId)?.enabled) return ['规则停用或不可用']
  if(d.pauseUntil && d.pauseUntil>Date.now()/1000) return ['暂停中，到期后等待新的触发']
  const last=haAutomations.value.find(a=>a.id===d.entityId)?.lastTriggered
  if(last && d.cooldown && Date.parse(last)+d.cooldown*60000>Date.now())return ['仍在冷却中']
  if(d.daily){
    const used=Number(automationState(d.daily.id)?.state)
    if(!Number.isFinite(used))return ['计数器不可用']
    if(last && used>=d.daily.max && await test({condition:'template',value_template:'{{ '+Date.parse(last)/1000+" >= as_timestamp(today_at('00:00')) }}"}))return ['已达每日次数上限']
  }
  const events=d.triggers.filter(isEvent)
  const states=d.triggers.filter(t=>!isEvent(t))
  if(d.matchAll && events.length>1) return ['全部满足时最多选一个时间、转换或持续数值事件']
  const results=await Promise.all(states.map(t=>test(stateCheck(t))))
  const waiting=states.filter((_,i)=>!results[i]).map(describeTrigger)
  if((d.matchAll && waiting.length)||(!d.matchAll && states.length && !results.some(Boolean))) {
    out.push('未满足或状态未知 · '+waiting.join('、'))
    if(!events.length||d.matchAll) return out
  }
  if(events.length && (d.matchAll || !results.some(Boolean))) return [...out,'等待实际事件 · '+events.map(describeTrigger).join('、')]
  for(const c of toHaConditions(d.window)) {
    if(!await test(c)) return [c.condition==='numeric_state'?'照度未满足或不可用':c.alias==='栖光暗光'?'当前为白天且光线充足':'当前不在生效时段或星期内']
  }
  let actions=d.actions
  if(d.slots?.length) {
    const hits=await Promise.all(d.slots.map(s=>test(slotCheck(s))))
    const slot=d.slots.find((_,i)=>hits[i])
    if(slot) {out.push('命中 '+slot.after+'–'+slot.before);actions=slot.actions}
    else if(!actions.length) return ['未命中时段，未设置默认动作']
    else out.push('使用默认动作')
  }
  const protectedRule=d.recover!==false && !d.slots?.length && !!presenceLight(d.triggers,d.actions)
  let later=false
  const affected=new Set<string>()
  for(const a of actions) {
    if(a.type==='delay') later=true
    if(a.type!=='light'||later) {
      out.push((later?'计划 · ':'预计 · ')+describeAction(a))
      if(a.type==='switch') a.entityIds.forEach(id=>affected.add(id))
      continue
    }
    for(const id of a.entityIds){
      const s=automationState(id)
      const name=props.lookup(id)
      const held=s?.context.user_id && !s.context.parent_id && Date.now()-Date.parse(s.last_changed)<300000
      const brightness=a.state==='on' && id.startsWith('light.') ? a.brightnessPct:undefined
      const reason=affected.has(id)?'依赖前一步回报':!s || !['on','off'].includes(s.state)?'状态不可用':
        held && (protectedRule || a.state==='on' && s.state==='off')?'手动保护中':
        s.state===a.state && (brightness===undefined || Math.abs(Number(s.attributes.brightness)-Math.round(brightness*2.55))<=1)?'已是目标状态':''
      out.push(reason?name+' · '+reason:'预计 · '+describeAction({...a,label:name,brightnessPct:brightness}))
      affected.add(id)
    }
  }
  return out
}
async function run(){
  const key=++version
  busy.value=true
  try {
    const report:string[]=[]
    for(const d of [props.draft,props.second]) if(d) {
      if(props.second) report.push(d.name)
      report.push(...await preview(d))
    }
    if(key===version) lines.value=report
  } catch {if(key===version) lines.value=['条件暂时无法核对，请检查配置或中枢连接。']}
  finally {if(key===version) busy.value=false}
}
</script>
<template>
  <div class="simulation">
    <button type="button" :disabled="disabled||busy" @click="run">{{busy?'正在核对…':'模拟执行 · 不控制设备'}}</button>
    <div v-if="lines.length" role="status">
      <small>按点击时的状态预览，不发送指令或通知。实际执行仍需触发。</small>
      <p v-for="(line,i) in lines" :key="i">{{line}}</p>
    </div>
  </div>
</template>
<style scoped>
.simulation{font-size:13px;line-height:1.6;color:var(--ink-primary);overflow-wrap:anywhere}
button{width:100%;background:var(--surface-soft);color:var(--teal-700);font-weight:600;padding:13px;border-radius:13px}
button:disabled{opacity:.5}
p{margin:4px 0}
small{display:block;margin:10px 0;color:var(--ink-muted)}
</style>
