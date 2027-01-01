import type {SmartTrigger} from './automationApi'
import {stateCheck} from './automationOptions'

type Item = {id:string, name:string, printerPart?:string, unit:string}
export function coolingSensors(items:readonly Item[]) {
  const temps=items.filter(i=>i.id.startsWith('sensor.') && ['°C','℃'].includes(i.unit)
    && !/目标|target/i.test(i.id+' '+i.name))
  function unique(re:RegExp) {
    const matches=temps.filter(i=>re.test(i.id+' '+i.name))
    return matches.length===1 ? matches[0] : undefined
  }
  return {
    job:items.find(i=>i.printerPart==='job' && i.id.startsWith('sensor.')),
    left:unique(/left_nozzle|nozzle_left|左喷嘴/i),
    right:unique(/right_nozzle|nozzle_right|右喷嘴/i),
    bed:unique(/bed_temp|热床/i),
    chamber:unique(/chamber_temp|腔温|腔体温度|机箱温度/i)
  }
}

// A single timed nozzle crossing can happen before the bed cools. Start the
// duration only when the entire set is true, regardless of the cooling order.
export function coolingTimer(triggers:SmartTrigger[]) {
  const timed=triggers.find(t=>t.type==='numeric' && t.forMinutes)
  if (timed?.type!=='numeric') return
  const parts=triggers.map(t=>{
    if ((t.type!=='numeric' && t.type!=='device_state') || !/^sensor\.[a-z0-9_]+$/.test(t.entityId)) throw new Error('打印机传感器无效')
    if (t.type==='device_state') return `is_state('${t.entityId}', 'finish')`
    if (!Number.isFinite(t.value)) throw new Error('冷却温度无效')
    return `0 < (states('${t.entityId}') | float(0)) < ${t.value}`
  })
  return {trigger:'template',id:'qg_event',alias:'栖光持续冷却',for:{minutes:timed.forMinutes},
    value_template:'{{ '+parts.join(' and ')+' }}'}
}

// Action-level check also runs when HA skips the automation's top-level conditions.
export function coolingGuard(triggers:SmartTrigger[]) {
  return {alias:'栖光打印冷却复核',condition:'and',conditions:[
    {condition:'template',value_template:coolingTimer(triggers)
      ? "{{ trigger is defined and trigger.platform == 'template' }}"
      : "{{ trigger is defined and trigger.platform in ['state', 'numeric_state'] }}"},
    ...triggers.map(t=>t.type==='numeric' ? {...stateCheck(t),above:0} : stateCheck(t))
  ]}
}

export function verifyCooling(triggers:SmartTrigger[],items:readonly Item[]) {
  const {job,left,right,bed,chamber}=coolingSensors(items)
  if(!job || !left || !right || !bed) return false
  const required=new Set([left.id,right.id,bed.id])
  const temps=triggers.filter(t=>t.type==='numeric')
  if (temps.some(t=>t.forMinutes && (!Number.isInteger(t.forMinutes) || t.forMinutes<1 || t.forMinutes>180))) return false
  return required.size===3 && triggers.length===temps.length+1 &&
    triggers.some(t=>t.type==='device_state' && t.entityId===job.id && t.state==='finish' && !t.from && !t.forMinutes) &&
    temps.every(t=>!t.attribute && t.direction==='below' && t.value>0 && t.value<=45 &&
      (required.delete(t.entityId) || t.entityId===chamber?.id)) && !required.size
}
