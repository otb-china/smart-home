import type {cards} from './home'

type Card = (typeof cards.value)[number]
type Item = Card['items'][number]
export type DeviceRow = {id:string, name:string, room:string, message:string, group:string}
function row(c:Card, group:string, message:string):DeviceRow {
  return {id:c.id, name:c.name, room:c.room, group, message}
}
const valid = (i:Item) => !!i.value && !['unknown','unavailable'].includes(i.value)
export function consumableReading(i:Item) {
  if(!valid(i)) return
  if(i.id.startsWith('binary_sensor.') && /(滤芯|滤网|耗材).*(更换|不足|到期|提醒)/.test(i.name) && i.value==='on')
    return {value:0,display:'需更换',warn:true}
  if(!i.id.startsWith('sensor.') || /(时间|小时|天|hour|day|重置|复位)/i.test(i.name)) return
  if(!/(滤芯|滤网|过滤|边刷|主刷|滚刷|拖布|尘袋|除菌|海绵|耗材).*(寿命|剩余|百分比|比例|life|left|remain)|filter.?life|brush.?life|剩余寿命/i.test(i.name)) return
  if(i.unit && !/^(%|％|percent)$/i.test(i.unit)) return
  const n=Number(i.value)
  if(Number.isFinite(n) && n>=0 && n<=100) return {value:Math.round(n),display:Math.round(n)+'%',warn:n<=15}
}

function readableItems(c:Card) {
  return c.items.filter(i=>!/^(event|button|update|image|camera|number|select|text)\./.test(i.id))
}

function isDeviceOffline(c:Card) {
  const readings=readableItems(c)
  return readings.some(i=>i.lastChanged) && readings.every(i=>i.value==='unavailable')
}

function deviceIssues(c:Card) {
  const readings=readableItems(c)
  if(readings.some(i=>i.lastChanged) && readings.every(i=>i.value==='unavailable')) return []
  const messages=new Set<string>()
  for(const i of readings) {
    if(!valid(i)) continue
    const label=i.name.replace(c.name,'').trim()
    if(i.id.startsWith('binary_sensor.') && i.value==='on' && (i.deviceClass==='battery'||/低电量|电量低/.test(label))) messages.add('电量低')
    if(i.id.startsWith('sensor.') && (i.battery || /电池电量|电池百分比|锂电池|干电池|猫眼电量/.test(label)) &&
        !/阈值|电压|低电量|电量低/.test(label) && (!i.unit || i.unit==='%')) {
      const n=Number(i.value)
      if(n>=0 && n<=20) messages.add((/锂|猫眼/.test(label)?'锂电池':/干电池/.test(label)?'干电池':'电量')+' '+n+'%')
    }
    const supply=consumableReading(i)
    if(supply?.warn) messages.add((label||'耗材')+' '+supply.display)
  }
  if(c.isVacuum && c.items.some(i=>i.id.startsWith('vacuum.') && i.value==='error')) messages.add('扫地机异常')
  return [...messages]
}

export function lockState(c:Card) {
  const lock=c.items.find(i=>i.id.startsWith('lock.') && valid(i))
  const sensors=c.items.filter(i=>/^(sensor|binary_sensor)\./.test(i.id) && valid(i))
  const doorOpen=sensors.some(i=>((i.deviceClass==='door'||/门未关|虚掩|开门状态/.test(i.name)) && i.value==='on') ||
    (/门状态|门磁|门未关|虚掩|门开关状态/.test(i.name) && /未关|虚掩|打开|开启/.test(i.display)))
  const bolt=sensors.find(i=>/锁舌|门锁状态|上锁状态/.test(i.name) && /已上锁|未上锁|已解锁|未锁|卡阻/.test(i.display))
  const text=lock?.display || bolt?.display || '锁定状态未知'
  const locked=lock ? lock.value==='locked' : bolt?.display==='已上锁'
  return {text:doorOpen?'门未关 · '+text:text, attention:doorOpen || !locked}
}

export function homeIssues(list:readonly Card[]) {
  const issues:DeviceRow[]=[]
  for(const c of list) {
    const notes=deviceIssues(c)
    if(notes.length) issues.push(row(c,'需要关注',notes.join(' · ')))
  }
  return issues
}

export function homeOfflineDevices(list:readonly Card[]) {
  const offline:DeviceRow[]=[]
  for(const c of list) {
    if(isDeviceOffline(c)) offline.push(row(c,'离线或不可用','离线或不可用'))
  }
  return offline
}
