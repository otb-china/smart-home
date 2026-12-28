import {sameConfig} from './automationLighting'

export const fryerPhases = {
  cooking: {label:'烹饪中', values:['working','cooking','work']},
  finished: {label:'已完成', values:['finished','finish']},
  paused: {label:'已暂停', values:['pause','paused']},
  preheat: {label:'预热中', values:['preheat']},
  keep_warm: {label:'保温中', values:['keep_warm']},
  standby: {label:'待机', values:['standby']}
}
export type FryerPhase = keyof typeof fryerPhases
export type FryerTrigger = {type:'fryer', entityId:string, label:string} & (
  {phase:FryerPhase} | {phase:'remaining', minutes:number}
)
export function fryerPhase(value:unknown) {
  return (Object.keys(fryerPhases) as FryerPhase[]).find(key=>fryerPhases[key].values.includes(String(value)))
}

export function describeFryer(t:FryerTrigger) {
  return t.label + (t.phase==='remaining' ? ' 剩余时间降至 '+t.minutes+' 分钟' : ' 变为'+fryerPhases[t.phase].label)
}

type Block = Record<string,unknown>
export function fryerTrigger(t:FryerTrigger):Block {
  const base={entity_id:[t.entityId],id:'qg_fryer'}
  if(t.phase!=='remaining') return {...base,trigger:'state',attribute:'work_status',to:fryerPhases[t.phase].values}
  if(!Number.isSafeInteger(t.minutes) || t.minutes<1 || !Number.isSafeInteger(t.minutes*60+1)) throw new Error('请填写有效的剩余分钟数')
  // HA 上下界均为开区间。剩余秒数为整数，包含正好 N 分钟，排除待机 0。
  return {...base,trigger:'numeric_state',attribute:'remain_work_time_sec',above:0,below:t.minutes*60+1}
}

export function readFryerTrigger(item:Block,lookup:(id:string)=>string):FryerTrigger|undefined {
  const entityId=Array.isArray(item.entity_id) ? item.entity_id[0] : undefined
  if(typeof entityId!=='string'||!entityId.startsWith('binary_sensor.')||!['qg_fryer','qg_event'].includes(String(item.id))) return
  const base={type:'fryer' as const,entityId,label:lookup(entityId)}
  let t:FryerTrigger
  if(item.attribute==='remain_work_time_sec'){
    const minutes=(Number(item.below)-1)/60
    if(!Number.isSafeInteger(minutes)||minutes<1||!Number.isSafeInteger(item.below)) return
    t={...base,phase:'remaining',minutes}
  }else{
    const phase=fryerPhase(Array.isArray(item.to)?item.to[0]:item.to)
    if(!phase)return
    t={...base,phase}
  }
  if(sameConfig(item,{...fryerTrigger(t),id:item.id}))return t
}

// 只校验炸锅事件，不拦截同一规则中的其他触发器。全部满足模式只允许一个事件。
export const fryerGuard = {
  alias:'栖光炸锅状态变化',condition:'template',
  value_template:`{% if trigger is not defined or trigger.id | default('') not in ['qg_fryer','qg_event'] %}
  true
{% else %}
  {% set old = trigger.from_state %}
  {% set new = trigger.to_state %}
  {{ old is not none and new is not none and old.state == 'on' and new.state == 'on'
     and old.attributes.work_status | default('') not in ['', 'unknown', 'unavailable']
     and (trigger.platform == 'state' or
          (new.attributes.work_status | default('') not in ['', 'unknown', 'unavailable', 'standby', 'finish', 'finished']
           and old.attributes.remain_work_time_sec | float(0) > new.attributes.remain_work_time_sec | float(0))) }}
{% endif %}`
}
