import type {HassEntities} from 'home-assistant-js-websocket'

interface UtilityBill {month:string; start?:string; end?:string; usage?:number; amount?:number}
export interface UtilityAccount {
  water:boolean
  id:string
  label:string
  entityId?:string
  balanceId?:string
  balance?:number
  arrears?:number
  remaining?:number
  reportedAt?:string
  reading?:number
  readAt?:string
  monthly:UtilityBill[]
}

function numeric(value:unknown) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

const validMonth = /^\d{4}(0[1-9]|1[0-2])$/
export const gasMonthLabel = (month:string) => month.slice(0,4)+'年'+Number(month.slice(4))+'月'

export function readUtilityAccounts(
  registry:readonly {platform:string; disabled_by?:string; device_id:string; entity_id:string; original_name?:string}[],
  states:HassEntities
) {
  const groups = new Map<string,UtilityAccount>()
  for (const e of registry) {
    const water = e.platform === 'qiguang_water'
    if ((!water && e.platform !== 'qiguang_gas') || e.disabled_by || !e.device_id || !e.entity_id.startsWith('sensor.')) continue
    const state = states[e.entity_id]
    const attrs = state?.attributes ?? {}
    const name = e.original_name || attrs.friendly_name || ''
    const id = e.device_id
    const acc:UtilityAccount = groups.get(id) ?? {id,water,label:water?'水费':'燃气',monthly:[]}
    groups.set(id,acc)
    if (!acc.entityId) acc.entityId = e.entity_id
    const val = numeric(state?.state)
    if (name.endsWith('账户余额')) {
      acc.balanceId = e.entity_id
      acc.balance = val
    } else if (name.endsWith('欠费金额')) acc.arrears = val
    else if (name.endsWith('最近抄表读数')) {
      acc.reading = val
      if (val !== undefined && typeof attrs.read_at === 'string') acc.readAt = attrs.read_at
    } else if (water && val !== undefined && /最近账期(用水量|水费)$/.test(name)) {
      const periods = new Map(acc.monthly.map(bill=>[bill.month,bill]))
      for (const bill of Array.isArray(attrs.history) ? attrs.history : []) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(bill?.date)) continue
        periods.set(bill.date,{month:bill.date, start:bill.start, end:bill.end,
          usage:numeric(bill.usage), amount:numeric(bill.amount)})
      }
      const period = String(attrs.period)
      if (/^\d{4}-\d{2}-\d{2}$/.test(period)) {
        const current = periods.get(period) ?? {month:period}
        if (name.endsWith('水费')) current.amount=val
        else current.usage=val
        periods.set(period,current)
      }
      acc.monthly=[...periods.values()]
    } else if (name.endsWith('表内余气') && val !== undefined && attrs.reported_at) {
      acc.remaining = val
      acc.reportedAt = String(attrs.reported_at)
    } else if (val !== undefined && /最近账期(用气量|燃气费)$/.test(name)) {
      const merge = (month:string, usage?:number, amount?:number) => {
        if (!validMonth.test(month) || (usage === undefined && amount === undefined)) return
        let row = acc.monthly.find(m=>m.month===month)
        if (!row) acc.monthly.push(row={month})
        if (usage !== undefined) row.usage = usage
        if (amount !== undefined) row.amount = amount
      }
      if (name.endsWith('用气量')) {
        for (const [month, item] of Object.entries(attrs.history ?? {})) {
          if (item && typeof item === 'object') {
            const bill = item as Record<string,unknown>
            merge(month,numeric(bill.usage),numeric(bill.amount))
          }
        }
        merge(String(attrs.month),val)
      } else merge(String(attrs.month),undefined,val)
    }
  }
  const list = [...groups.values()].sort((a,b)=>Number(a.water)-Number(b.water) || a.id.localeCompare(b.id))
  list.forEach(a=>{
    const same=list.filter(b=>b.water===a.water)
    if (same.length>1) a.label += String(same.indexOf(a)+1)
    a.monthly.sort((x,y)=>y.month.localeCompare(x.month))
  })
  return list
}

export function waterAnswer(text:string, accounts:UtilityAccount[]) {
  if (!/水费|水表|供排水|自来水|用水量|用了多少水|用了几吨水/.test(text) || /洗衣机|热水器|净水器|洗碗机/.test(text)) return
  if (!accounts.length) return '暂未接入供排水。'
  return accounts.map(a=>{
    const show=(n:number|undefined,unit:string)=>n===undefined?'暂无数据':n+unit
    if (/欠费|欠了/.test(text)) return a.label+'欠费'+show(a.arrears,'元')
    if (/余额|剩|还有/.test(text)) return a.label+'余额'+show(a.balance,'元')
    if (/昨天|今天|昨日|每天|周|月|年/.test(text)) return '网厅按账期结算，暂时只能查询最近账期。'
    if (/抄表|读数|水表/.test(text)) return '最近抄表读数'+show(a.reading,'吨')
    const bill=a.monthly[0]
    return bill ? a.label+'最近账期用水'+show(bill.usage,'吨')+'，费用'+show(bill.amount,'元') : '暂无水费账单'
  }).join('。')+'。'
}

export function gasAnswer(text:string, accounts:UtilityAccount[], today:string) {
  if (/泄漏|漏气|浓度|卫士|报警|安全|阀门/.test(text)) return
  if (!/气费|燃气表|煤气表|中燃|用气量|余气|用气.*(?:多少|几方)|用了多少气|用了几方气|(?:天然气|燃气|煤气).*(?:剩|余额|账单|欠费|几方|多少|抄表)|(?:余额|账单|欠费|几方|多少).*(?:天然气|燃气|煤气)/.test(text)) return
  if (!accounts.length) return '暂未接入中燃在线。'
  return accounts.map(a=>{
    const show = (n:number|undefined,unit:string)=>n===undefined?'暂无数据':n+unit
    const prefix = a.label
    if (/余气|(?:剩|还有).*(?:方|立方|多少气)/.test(text)) return prefix+'表内余气'+show(a.remaining,'方')
    if (/抄表|读数/.test(text)) return prefix+'最近抄表读数'+show(a.reading,'方')
    if (/欠费/.test(text)) return prefix+'欠费'+show(a.arrears,'元')
    if (/余额|还剩|剩余|还有多少|剩多少钱/.test(text)) return prefix+'余额'+show(a.balance,'元')
    if (/昨天|今天|昨日|每天|上周|今年|去年/.test(text)) return '中燃目前仅提供月度账单。'
    const year = Number(today.slice(0,4)), month = Number(today.slice(5,7))
    const explicit = text.match(/(?:(\d{4})年)?(\d{1,2})月/)
    const key = /上个?月/.test(text) ? (month===1 ? (year-1)+'12' : String(year*100+month-1))
      : /本月|这个月|当月/.test(text) ? String(year*100+month)
      : explicit ? (explicit[1] || String(year)) + explicit[2]!.padStart(2,'0') : ''
    const bill = key ? a.monthly.find(x=>x.month===key) : a.monthly[0]
    if (!bill) return prefix+(key ? gasMonthLabel(key) : '')+'暂无账单'
    return prefix+gasMonthLabel(bill.month)+'用气量'+show(bill.usage,'方')+'，费用'+show(bill.amount,'元')
  }).join('。')+'。'
}
