import {shallowRef} from 'vue'
import {callService, type HassEntities, type HassEntity} from 'home-assistant-js-websocket'

type Sample = {
  domain:string
  result:'等待回报'|'状态确认'|'服务返回'|'未确认'|'调用失败'|'连接中断'|'已被后续操作替代'
  response?:number
  confirmed?:number
}
export const controlSamples = shallowRef<Sample[]>([])

// 仅对能明确对应到 HA 状态的指令核对结果，按钮、场景等只统计服务耗时。
function expectation(domain:string, service:string, data:object) {
  const args = data as Record<string,unknown>
  if (domain==='vacuum') {
    if (service==='start' || (service==='send_command' && ['clean_V2','spot_area'].includes(String(args.command)))) {
      return (s:HassEntity)=>s.state==='cleaning'
    }
    if (service==='pause') return (s:HassEntity)=>s.state==='paused'
    if (service==='return_to_base') return (s:HassEntity)=>['returning','docked'].includes(s.state)
    if (service==='set_fan_speed' && args.fan_speed!==undefined) return (s:HassEntity)=>s.attributes.fan_speed===args.fan_speed
  }
  if (service==='set_value' && domain==='number') return (s:HassEntity)=>Number(s.state)===args.value
  if (service==='select_option' && domain==='select') return (s:HassEntity)=>s.state===args.option
  if (domain==='climate' && service==='set_hvac_mode') return (s:HassEntity)=>s.state===args.hvac_mode
  if (['climate','water_heater','fan','humidifier'].includes(domain) && service.startsWith('set_')) {
    const key = service.slice(4)
    if (args[key]!==undefined) return (s:HassEntity)=>s.attributes[key]===args[key]
  }
  if (!['light','switch','fan','humidifier','climate'].includes(domain) || !['turn_on','turn_off'].includes(service)) return
  if (service==='turn_off') return (s:HassEntity)=>s.state==='off'
  return (s:HassEntity)=>(domain==='climate' ? !['off','unknown','unavailable'].includes(s.state) : s.state==='on')
    && (args.brightness===undefined || Math.abs(Number(s.attributes.brightness)-Number(args.brightness))<=2)
    && (args.color_temp_kelvin===undefined || Math.abs(Number(s.attributes.color_temp_kelvin)-Number(args.color_temp_kelvin))<=50)
}

export function createControlFeedback(read:()=>HassEntities, warn:(text:string)=>void) {
  const active = new Set<{check:()=>void, cancel:()=>void}>()
  const latest = new Map<string,Sample>()
  const requests=new WeakMap<Sample,{key:string,promise:ReturnType<typeof callService>}>()
  const send:typeof callService = async (c,domain,service,data={},target,returnResponse)=>{
    const raw=target?.entity_id
    const ids=typeof raw==='string' ? [raw] : raw ?? []
    const matches=expectation(domain,service,data)
    // Only coalesce identical single-device requests while their state is outstanding.
    const key=matches && typeof raw==='string' && !returnResponse && ['switch','vacuum'].includes(domain)
      ? JSON.stringify([domain,service,data,target]) : ''
    const prev=key && typeof raw==='string' ? latest.get(raw) : undefined
    const existing=prev && requests.get(prev)
    if(existing?.key===key) return existing.promise
    const started=performance.now()
    const elapsed=()=>Math.round(performance.now()-started)
    const sample:Sample={domain,result:'等待回报'}
    const publish=()=>{controlSamples.value=[...controlSamples.value]}
    controlSamples.value=[sample,...controlSamples.value.slice(0,49)]
    const waiting=new Set(matches ? ids.filter(id=>!read()[id] || !matches(read()[id]!)) : [])
    for (const id of ids) latest.set(id,sample)
    let timer:number | undefined
    let rejectPending:(e:Error)=>void
    const stopped=new Promise<never>((_,reject)=>{rejectPending=reject})
    function finish(result:Sample['result']) {
      if (!active.delete(task)) return
      window.clearTimeout(timer)
      requests.delete(sample)
      for(const id of ids) if(latest.get(id)===sample) latest.delete(id)
      sample.result=result
      publish()
    }
    function check() {
      if(!active.has(task)) return
      // 多设备回报可能分批到达，早先已满足的设备也可能再次改变。
      for(const id of ids) {
        if(latest.get(id)!==sample) {
          if(sample.response!==undefined) finish('已被后续操作替代')
          return
        }
        const state=read()[id]
        if(matches && (!state || !matches(state))) waiting.add(id)
        else waiting.delete(id)
      }
      if(waiting.size) sample.confirmed=undefined
      if(!waiting.size && sample.confirmed===undefined && matches && ids.length && needsChange) sample.confirmed=elapsed()
      if(sample.response!==undefined && !waiting.size) finish(sample.confirmed===undefined?'服务返回':'状态确认')
    }
    const needsChange=waiting.size>0
    const task={check,cancel:()=>{finish('连接中断');rejectPending(new Error('连接中断'))}}
    active.forEach(t=>t.check())
    active.add(task)
    timer=window.setTimeout(()=>{
      const replaced=ids.some(id=>latest.get(id)!==sample)
      finish(replaced?'已被后续操作替代':'未确认')
      if(!replaced && domain!=='light' && waiting.size) {
        warn(domain==='vacuum'?'扫地机状态未确认，未自动重发':'设备状态未确认，请核对设备，未自动重发')
      }
      rejectPending(new Error('设备响应超时'))
    },12000)
    try {
      const promise=Promise.race([callService(c,domain,service,data,target,returnResponse),stopped])
      if(key) requests.set(sample,{key,promise})
      const result=await promise
      sample.response=elapsed()
      check()
      publish()
      return result
    } catch(error) {
      finish('调用失败')
      throw error
    }
  }
  return {send, reconcile:()=>active.forEach(t=>t.check()), reset:(clear=false)=>{
    active.forEach(t=>t.cancel())
    if(clear) controlSamples.value=[]
  }}
}
