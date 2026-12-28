import {fryerPhase,fryerPhases,type FryerPhase} from './fryerRules'
function reading(value:unknown) {
  if(typeof value==='string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) return Number(value)
  return typeof value==='number' ? value : NaN
}

export interface FryerStatusInfo {
  rows:{name:string,display:string}[]
  highlights:string[]
  active:boolean
  offline:boolean
  phaseKey?:FryerPhase
  phaseLabel:string
  currentTemp?:number
  targetTemp?:number
  remainingSec?:number
  remainingText?:string
}

// 美的云 T0x33 的烹饪数据附在连通性实体上，实体开关值只表示是否在线。
export function fryerStatus(value:string, attrs:Record<string,unknown>):FryerStatusInfo {
  const rows:{name:string,display:string}[]=[]
  if(value!=='on') {
    const label=value==='off'?'离线':'状态未知'
    return {rows,highlights:[label],active:false,offline:value==='off',phaseLabel:label}
  }
  const status=typeof attrs.work_status==='string' ? attrs.work_status.trim() : ''
  const key=fryerPhase(status)
  const active=key==='cooking'||key==='preheat'||key==='keep_warm'
  const phase=key ? fryerPhases[key].label : status
  if(phase) rows.push({name:'工作状态',display:phase})
  const current=reading(attrs.current_temp)
  const target=reading(attrs.target_temp)
  const seconds=reading(attrs.remain_work_time_sec)
  const currentTemp=Number.isFinite(current) ? current : undefined
  const temp=currentTemp!==undefined ? currentTemp+'°C' : ''
  if(temp) rows.push({name:'当前温度',display:temp})
  let remaining=''
  let targetTemp:number|undefined
  let remainingSec:number|undefined
  if(status && status!=='standby' && key!=='finished'){
    if(Number.isFinite(target) && target>0){
      targetTemp=target
      rows.push({name:'目标温度',display:target+'°C'})
    }
    if(Number.isInteger(seconds) && seconds>0){
      remainingSec=seconds
      remaining=seconds<60 ? seconds+' 秒' : Math.ceil(seconds/60)+' 分钟'
      rows.push({name:'剩余时间',display:remaining})
    }
  }
  return {
    rows,
    highlights:[phase || '在线',remaining ? '剩余 '+remaining : temp].filter(Boolean),
    active,
    offline:false,
    phaseKey:key,
    phaseLabel:phase || '在线',
    currentTemp,
    targetTemp,
    remainingSec,
    remainingText:remaining || undefined
  }
}
