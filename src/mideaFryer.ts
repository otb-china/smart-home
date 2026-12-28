import {fryerPhase,fryerPhases} from './fryerRules'
function reading(value:unknown) {
  if(typeof value==='string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) return Number(value)
  return typeof value==='number' ? value : NaN
}

// 美的云 T0x33 的烹饪数据附在连通性实体上，实体开关值只表示是否在线。
export function fryerStatus(value:string, attrs:Record<string,unknown>) {
  const rows:{name:string,display:string}[]=[]
  if(value!=='on') return {rows,highlights:[value==='off'?'离线':'状态未知'],active:false,offline:value==='off'}
  const status=typeof attrs.work_status==='string' ? attrs.work_status.trim() : ''
  const key=fryerPhase(status)
  const active=key==='cooking'||key==='preheat'||key==='keep_warm'
  const phase=key ? fryerPhases[key].label : status
  if(phase) rows.push({name:'工作状态',display:phase})
  const current=reading(attrs.current_temp)
  const target=reading(attrs.target_temp)
  const seconds=reading(attrs.remain_work_time_sec)
  const temp=Number.isFinite(current) ? current+'°C' : ''
  if(temp) rows.push({name:'当前温度',display:temp})
  let remaining=''
  if(status && status!=='standby' && key!=='finished'){
    if(Number.isFinite(target) && target>0)
      rows.push({name:'目标温度',display:target+'°C'})
    if(Number.isInteger(seconds) && seconds>0){
      remaining=seconds<60 ? seconds+' 秒' : Math.ceil(seconds/60)+' 分钟'
      rows.push({name:'剩余时间',display:remaining})
    }
  }
  return {rows,highlights:[phase || '在线',remaining ? '剩余 '+remaining : temp].filter(Boolean),active,offline:false}
}
