import type {VoiceCard} from './voice'
import type {SmartAction} from './automationApi'
import {resolveVacuumRooms,ECOVACS_V2_FREECLEAN_MODEL} from './home'
import {
  UNSAFE_CONTROL_RE,
  isEntityReadonlyQuirk,
  shortEntityLabel,
  formatDurationMinutes
} from './entityQuirks'
import {parseEnumNumberMeta} from './capabilities'

type Step={service:string,summary:string,data?:Record<string,unknown>}
export type ApplianceOption={key:string,room:string,label:string,domain:string,entityId:string,actions:Step[]}

const AUTOMATABLE_AUX_SWITCH_RE = /(照明|夜灯|指示灯|氛围灯|显示屏|uv|紫外|杀菌|除菌|抑菌|负离子|自动风干|过湿保护|自动集尘|auto[-_\s]?empty|速冷|速冻|深冷|快烘|加速洗|睡眠模式|勿扰|云智能|动态增容|自动定温|保温)/i
const AUTOMATABLE_BTN_RE = /(清空垃圾桶|集尘|开始自清洁|停止自清洁|停止烹饪|取消烹饪|停止工作)/i

function cleanRuleSuffix(raw: string, cardName: string, cardRoom: string): string {
  const short = shortEntityLabel(raw, cardName, cardRoom)
  if (/^auto[-_\s]?empty$/i.test(short)) return '自动集尘'
  return short
    .replace(/^(?:自定义功能|自定义服务|自定义|加湿器|空气净化器|净化器|热水壶|电饭煲|风扇|开关|清洁)\s+/, '')
    .replace(/^(显示屏|指示灯)\s+(开关|亮度)$/, '$1$2')
    .trim() || short
}

export function appliances(cards:readonly VoiceCard[],roomOf:(c:VoiceCard)=>string) {
  const out:ApplianceOption[]=[]
  for(const c of cards){
    if(c.isPrinter){
      const room=roomOf(c)
      for(const i of c.items){
        if(i.printerPart==='lamp' && i.id.startsWith('light.')){
          out.push({
            key:i.id,
            entityId:i.id,
            domain:'light',
            room,
            label:`${room} · ${c.name} · 照明`,
            actions:[{service:'turn_on',summary:'开启'},{service:'turn_off',summary:'关闭'}]
          })
        }
      }
      continue
    }
    if(c.isLock||c.isLamp||c.isPlug||c.rockers.length||c.isWirelessSwitch||c.presence||c.isGasGuard||c.isThermometer||c.fryerEntityId) continue
    const room=roomOf(c)
    for(const i of c.items){
      if(UNSAFE_CONTROL_RE.test(i.id+' '+i.name) || isEntityReadonlyQuirk(i.id,i.name,c.model)) continue
      const actions:Step[]=[]
      const add=(service:string,summary:string,data?:Record<string,unknown>)=>actions.push({service,summary,data})
      const power=(on=true,off=true)=>{if(on)add('turn_on','开启');if(off)add('turn_off','关闭')}
      const modes=(key:string,title:string,list:string[])=>{
        for(const value of list) add('set_'+key,title+' · '+value,{[key]:value})
      }
      const range=(key:string,title:string,min:number,max:number,step:number,unit:string)=>{
        if(![min,max,step].every(Number.isFinite)||step<=0||max<min) return
        const seen=new Set<number>()
        for(let j=0;j<=Math.min(1000,Math.ceil((max-min)/step));j++){
          const n=Number((min+j*step).toFixed(4))
          const value=key==='percentage'?Math.round(n):n
          if(value>max||seen.has(value)) continue
          seen.add(value)
          add(key==='volume_level'?'volume_set':'set_'+key,title+' '+value+unit,{[key]:key==='volume_level'?value/100:value})
        }
      }
      const {climate:ac,waterHeater:wh,humidifier:h,fan:f,media:m,cover:b,vacuum:v}=i
      if(ac){
        power(ac.canTurnOn,ac.canTurnOff)
        modes('hvac_mode','模式',ac.hvacModes.filter(x=>x!=='off'))
        modes('preset_mode','预设',ac.presetModes)
        modes('fan_mode','风速',ac.fanModes)
        modes('swing_mode','扫风',ac.swingModes)
        if(ac.canTargetTemp)range('temperature','温度',ac.minTemp,ac.maxTemp,ac.step,'°C')
      }else if(wh){
        if(wh.canPower) power()
        modes('operation_mode','模式',wh.modes)
        if(wh.canTargetTemp)range('temperature','水温',wh.minTemp,wh.maxTemp,1,'°C')
      }else if(h){
        power()
        modes('mode','模式',h.modes)
        range('humidity','目标湿度',h.minHumidity,h.maxHumidity,1,'%')
      }else if(f){
        power()
        modes('preset_mode','模式',f.presetModes)
        if(f.canSpeed)range('percentage','风速',f.step,100,f.step,'%')
        if(f.canOscillate)for(const oscillating of [true,false])add('oscillate',oscillating?'开始摇头':'停止摇头',{oscillating})
      }else if(m){
        power(m.canTurnOn,m.canTurnOff)
        if(m.canPlay)add('media_play','播放')
        if(m.canPause)add('media_pause','暂停播放')
        if(m.canVolume)range('volume_level','音量',0,100,1,'%')
        if(m.canSelectSource && m.sourceList.length>1){
          for(const source of m.sourceList) add('select_source','输入源 · '+source,{source})
        }
      }else if(b){
        if(b.canOpen)add('open_cover','打开')
        if(b.canClose)add('close_cover','关闭')
        if(b.canStop)add('stop_cover','停止')
        if(b.canPosition)range('cover_position','开度',0,100,1,'%')
        for(const a of actions) if(a.data)a.data={position:a.data.cover_position}
      }else if(v){
        modes('fan_speed','吸力',v.fanSpeeds)
      }else if((i.id.startsWith('switch.')||i.id.startsWith('light.'))&&i.toggle&&(i.priority>=5||AUTOMATABLE_AUX_SWITCH_RE.test(i.id+' '+i.name))){
        power()
      }else if(i.id.startsWith('button.')&&i.pressable&&AUTOMATABLE_BTN_RE.test(i.id+' '+i.name)){
        add('press','执行')
      }else if(i.id.startsWith('select.')&&i.choices.length>1 && /工作模式|清洁模式|清扫模式|work_mode|风速|风档|水量|水流|water_level|净化模式|加湿模式|自动清空频率|珍品变温|亮度|加热模式|烘干方式|烘干强度/.test(i.name+i.id)){
        for(const option of i.choices)add('select_option',option,{option})
      }else if(i.id.startsWith('number.')&&i.range){
        const short=shortEntityLabel(i.name,c.name,c.room)
        const enumMeta=parseEnumNumberMeta(short,i.range)
        if(enumMeta){
          for(const opt of enumMeta.options) add('set_value',opt.label,{value:Number(opt.value)})
        }else if(/(倒计时.*时长|延时.*(?:时长|时间)|定时.*时长|倒计时关闭|delay.?off|countdown)/i.test(i.id+' '+short) && !/(剩余|left_time|remain|预约)/.test(i.id+' '+short)){
          const unit=(i.range.unit||i.unit||'min').toLowerCase()
          const isHour=unit==='h'||unit==='hr'||unit==='hour'||unit==='小时'
          const presets=isHour?[0,1,2,4,8]:[0,15,30,60,120]
          for(const val of presets){
            if(val>=i.range.min&&val<=i.range.max){
              add('set_value',val===0?'关闭倒计时':(isHour?`${val}小时后关闭`:`${formatDurationMinutes(val)}后关闭`),{value:val})
            }
          }
        }else if(/targettemperature|目标温度|设定温度|目标湿度|targethumidity|风速|转速/i.test(i.id+i.name)
          && !/预约|resn|节能|saving|保温|keep|校准|保护|阈值|报警/i.test(i.id+i.name)){
          const {min,max,step}=i.range
          if(step>0 && max>=min && (max-min)/step<=1000){
            for(let j=0;j<=Math.round((max-min)/step);j++){
              const value=Number((min+j*step).toFixed(4))
              if(value<=max)add('set_value',value+i.unit,{value})
            }
          }
        }else if(c.isVacuum && /清扫次数|清洁次数|clean.?count/i.test(i.name+i.id)){
          for(const value of i.choices.map(Number).filter(n=>Number.isInteger(n)&&n>0))add('set_value',value+' 次',{value})
        }
      }
      if(!actions.length)continue
      const suffix=/^(select|number|switch|light|button)\./.test(i.id)?' · '+cleanRuleSuffix(i.name,c.name,c.room):''
      out.push({key:i.id,entityId:i.id,domain:i.id.split('.')[0]!,room,label:room+' · '+c.name+suffix,actions})
    }
  }
  return out
}

export function vacuumAreas(c:VoiceCard){
  const item=c.items.find(i=>i.vacuum)
  if(!item?.vacuum?.sendCommand || !ECOVACS_V2_FREECLEAN_MODEL.test(c.model))return []
  const map=c.items.find(i=>/活动地图|active.?map/i.test(i.name+i.id))?.display
  return resolveVacuumRooms(c.id,item.id,item.vacuum.rooms,map).filter(r=>/^\d+$/.test(r.id))
}
export function areaAction(id:string,label:string,rooms:string[]):Extract<SmartAction,{type:'appliance'}>{
  return {type:'appliance',entityId:id,domain:'vacuum',label,service:'send_command',summary:'选区清扫',
    data:{command:'clean_V2',params:{act:'start',content:{type:'freeClean',value:rooms.map(r=>'1,'+r).join(';')}}}}
}
export function areaIds(data?:Record<string,unknown>){
  const params=data?.params as {content?:{value?:string}}|undefined
  const value=params?.content?.value
  return typeof value==='string' && /^1,\d+(;1,\d+)*$/.test(value)?value.split(';').map(x=>x.slice(2)):[]
}
