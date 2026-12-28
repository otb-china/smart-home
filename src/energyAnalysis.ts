import type {ElectricityAccount} from './home'

export interface MeterData {
  days: Record<string,string>
  limit?:number
  minimum?:number
  enabled?:boolean
  alerts?:{date:string,text:string}[]
  failure?:string
}
export interface Wash {at:string,count:number,water:number,power:number}
export interface EnergyData {meters:Record<string,MeterData>,washers:Record<string,Wash[]>}
export const periods = ['日','周','月','年'] as const
export type Period = typeof periods[number]
const iso = (d:Date)=>d.toISOString().slice(0,10)
export const todayCN = ()=>iso(new Date(Date.now()+8*3600000))
const shift = (day:string,n:number)=>iso(new Date(Date.parse(day)+86400000*n))
const monthStart = (day:string,n=0)=>iso(new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7)-1+n,1)))
const monthKey = (day:string)=>day.slice(0,7).replace('-','')
const count = (from:string,to:string)=>Math.round((Date.parse(to)-Date.parse(from))/86400000)
export const fmt = (n?:number)=>n===undefined?'—':String(+n.toFixed(2))

export function analyze(account:ElectricityAccount, meter:MeterData|undefined, period:Period, offset:number, today:string) {
  const days=new Map<string,number>()
  for(const [key,v] of Object.entries(meter?.days??{})) if(key<today && Number.isFinite(+v)) days.set(key,+v)
  for(const d of account.daily) if(d.date<today && d.kwh>=0) days.set(d.date,d.kwh)
  const bills=new Map(account.monthly.filter(b=>b.month<monthKey(today)).map(b=>[b.month,b]))
  const start=(day:string,step:number)=>{
    if(period==='日')return shift(day,step)
    if(period==='周')return shift(day,step*7-(new Date(day).getUTCDay()+6)%7)
    return period==='月'?monthStart(day,step):monthStart(day.slice(0,4)+'-01-01',step*12)
  }
  const available=[...days.keys()].sort()
  const anchor=available[available.length-1]??today
  const from=start(anchor,offset), end=start(from,1)
  const last=[...days.keys()].filter(d=>d>=from && d<end).sort().pop()
  const until=end>today?(last?shift(last,1):from):end
  function total(begin:string,stop:string) {
    let sum=0, covered=0
    for(let day=begin;day<stop;) {
      const bill=bills.get(monthKey(day)), next=monthStart(day,1)
      if(day.endsWith('-01') && next<=stop && bill?.kwh!==undefined) {
        sum+=bill.kwh
        covered+=count(day,next)
        day=next
      } else {
        if(days.has(day)){sum+=days.get(day)!; covered++}
        day=shift(day,1)
      }
    }
    return {value:covered?sum:undefined,covered,complete:covered>0 && covered===count(begin,stop)}
  }
  const current=total(from,until)
  const compare=(other:string)=>{
    if(!current.complete)return
    const full=until===end
    const stop=full?start(other,1):period==='年'?monthStart(other,+until.slice(5,7)-1):other
    const target=full?stop:shift(stop,period==='年'?+until.slice(8)-1:current.covered)
    if(target>start(other,1))return
    const prior=total(other,target)
    if(!prior.complete || !prior.value)return
    return (current.value!/prior.value-1)*100
  }
  const previousYear=String(+from.slice(0,4)-1)+from.slice(4)
  const prior=compare(start(from,-1))
  const yearly=period==='年'||period==='周'||iso(new Date(previousYear))!==previousYear?undefined:compare(previousYear)
  const bars=Array.from({length:period==='年'?12:period==='月'?count(from,end):7},(_,i)=>{
    const day=period==='年'?monthStart(from,i):shift(from,period==='日'?i-6:i)
    const next=period==='年'?monthStart(day,1):shift(day,1)
    const point=total(day,next)
    return {day,label:Number(period==='年'?day.slice(5,7):day.slice(8)),...point}
  })
  const label=period==='年'?from.slice(0,4)+'年':period==='月'?from.slice(0,7):period==='周'?from+' 至 '+shift(end,-1).slice(5):from
  const months=[...bills.keys()].map(m=>m.slice(0,4)+'-'+m.slice(4)+'-01')
  const first=period==='日'||period==='周'?available[0]:[...available,...months].sort()[0]
  const detailDays=bars.filter(b=>b.value!==undefined).length
  const bill=period==='月'?bills.get(monthKey(from))?.bill:undefined
  const estimate=account.monthTierEstimate?.estimatedBill??account.monthFlatEstimate?.estimatedBill
  const cost=bill??(period==='月' && !offset && account.monthDailyEndDate?.startsWith(from.slice(0,7))?estimate:undefined)
  const billChange=(months:number)=>{
    const base=bills.get(monthKey(monthStart(from,-months)))?.bill
    return bill!==undefined && base?(bill/base-1)*100:undefined
  }
  return {label,bars,detailDays,prior,yearly,current,billPrior:billChange(1),billYearly:billChange(12),canBack:!!first && first<from,cost,estimated:bill===undefined,last}
}
