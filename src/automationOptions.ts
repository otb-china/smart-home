import type {Limits} from './ruleLimits'
import type {SmartAutomationDraft, SmartAction, SmartTrigger} from './automationApi'
import {sameConfig} from './automationLighting'

export type Slot = {after:string,before:string,actions:SmartAction[]}
export type RuleOptions = Limits & {matchAll?:boolean, slots?:Slot[], pauseUntil?:number, recover?:boolean}
type Block = Record<string,unknown>
export const scheduled = (t:SmartTrigger)=>t.type==='time'||t.type==='sun'
export const isEvent=(t:SmartTrigger)=>t.type==='fryer'||scheduled(t)||(t.type==='numeric'&&!!t.forMinutes)||(t.type==='device_state'&&!!t.from)
export function allActions(d:SmartAutomationDraft) {
  return [...d.actions,...(d.slots??[]).flatMap(s=>s.actions)]
}
export function stateCheck(t:SmartTrigger):Block {
  if(t.type==='numeric') return {condition:'numeric_state',entity_id:t.entityId,...(t.attribute?{attribute:t.attribute}:{}),[t.direction]:t.value,...(t.upper!==undefined?{below:t.upper}:{})}
  if(t.type==='presence'||t.type==='device_state') return {condition:'state',entity_id:t.entityId,
    state:t.type==='presence'?(t.occupied?'on':'off'):t.state,
    ...(t.forMinutes?{for:{minutes:t.forMinutes}}:{})}
  throw new Error('定时和日出日落只能作为触发事件')
}
export function allCheck(triggers:SmartTrigger[]) {
  const events=triggers.filter(isEvent)
  if(events.length>1) throw new Error('全部满足时最多选择一个时间、状态转换或持续数值事件')
  const conditions=triggers.filter(t=>!isEvent(t)).map(stateCheck)
  if(events.length) conditions.push({condition:'trigger',id:'qg_event'})
  return {alias:'栖光全部满足',condition:'and',conditions}
}
export function pauseCheck(until:number) {
  if(!Number.isSafeInteger(until)||until<=0) throw new Error('恢复时间无效')
  return {alias:'栖光暂停至 '+until,condition:'template',value_template:'{{ as_timestamp(now()) >= '+until+' }}'}
}
export function slotCheck(slot:Pick<Slot,'after'|'before'>) {
  return {condition:'time',after:slot.after+':00',before:slot.before+':00'}
}
export function validateSlots(slots:Slot[]) {
  const spans:[string,string][]=[]
  const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/
  for(const {after,before,actions} of slots) {
    if(!time.test(after)||!time.test(before)||after===before) throw new Error('请填写不同的起止时间')
    if(!actions.length) throw new Error(after+'–'+before+' 尚未添加动作')
    const ranges:[string,string][]=after<before?[[after,before]]:[[after,'24:00'],['00:00',before]]
    for(const [l,r] of ranges) {
      if(l===r) continue
      if(spans.some(([x,y])=>x<r && y>l)) throw new Error('分时动作的时段不能重叠')
      spans.push([l,r])
    }
  }
}

export function readOptions(triggers:SmartTrigger[], rawTriggers:Block[], conditions:Block[]) {
  const rest:Block[]=[]
  const options:RuleOptions={}
  for(const c of conditions) {
    if(c.alias==='栖光全部满足'){
      if(options.matchAll || triggers.length<2 || !sameConfig(c,allCheck(triggers))) throw new Error()
      options.matchAll=true
    } else if(String(c.alias).startsWith('栖光暂停至 ')){
      const until=Number(String(c.alias).slice('栖光暂停至 '.length))
      if(options.pauseUntil||!sameConfig(c,pauseCheck(until))) throw new Error()
      options.pauseUntil=until
    } else rest.push(c)
  }
  if(rawTriggers.some((r,i)=>(r.id==='qg_event')!==!!(options.matchAll && triggers[i] && isEvent(triggers[i]!)))) throw new Error()
  return {options,rest}
}

export function readSlots(raw:Block[], parse:(value:unknown)=>{actions:SmartAction[],unsupported:boolean},
  encode:(actions:SmartAction[])=>Block[]) {
  const item=raw[0]
  if(item?.alias!=='栖光分时动作') return
  if(raw.length!==1 || !Array.isArray(item.choose) || !item.choose.length || Object.keys(item).some(k=>!['alias','choose','default'].includes(k))) throw new Error()
  function steps(value:unknown) {
    const result=parse(value)
    if(result.unsupported||!Array.isArray(value)) throw new Error()
    // HA 名称可能变化，只忽略简单服务的展示名，嵌套动作仍须完全匹配。
    const strip=(a:Block)=>a.action ? {...a,alias:''}:a
    if(!sameConfig(value.map(strip),encode(result.actions).map(strip))) throw new Error()
    return result.actions
  }
  const slots:Slot[]=item.choose.map(branch=>{
    const c=branch.conditions[0]
    const slot={after:c.after.slice(0,5),before:c.before.slice(0,5),actions:steps(branch.sequence)}
    if(!sameConfig(branch,{conditions:[slotCheck(slot)],sequence:branch.sequence})) throw new Error()
    return slot
  })
  validateSlots(slots)
  return {slots,actions:steps(item.default??[])}
}
