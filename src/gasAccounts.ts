import type {HassEntities} from 'home-assistant-js-websocket'

interface GasMonth {month:string; usage?:number; amount?:number}
export interface GasAccount {
  id:string
  label:string
  balanceId?:string
  balance?:number
  arrears?:number
  remaining?:number
  reportedAt?:string
  reading?:number
  readAt?:string
  monthly:GasMonth[]
}

function numeric(value:unknown) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

const validMonth = /^\d{4}(0[1-9]|1[0-2])$/
export const gasMonthLabel = (month:string) => month.slice(0,4)+'年'+Number(month.slice(4))+'月'

export function readGasAccounts(
  registry:readonly {platform:string; disabled_by?:string; device_id:string; entity_id:string; original_name?:string}[],
  states:HassEntities
) {
  const groups = new Map<string,GasAccount>()
  for (const e of registry) {
    if (e.platform !== 'qiguang_gas' || e.disabled_by || !e.device_id || !e.entity_id.startsWith('sensor.')) continue
    const state = states[e.entity_id]
    const attrs = state?.attributes ?? {}
    const name = e.original_name || attrs.friendly_name || ''
    const id = e.device_id
    const acc:GasAccount = groups.get(id) ?? {id,label:'燃气',monthly:[]}
    groups.set(id,acc)
    const val = numeric(state?.state)
    if (name.endsWith('账户余额')) {
      acc.balanceId = e.entity_id
      acc.balance = val
    } else if (name.endsWith('欠费金额')) acc.arrears = val
    else if (name.endsWith('最近抄表读数')) {
      acc.reading = val
      if (val !== undefined && typeof attrs.read_at === 'string') acc.readAt = attrs.read_at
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
  const list = [...groups.values()].sort((a,b)=>a.id.localeCompare(b.id))
  list.forEach((a,i)=>{
    if (list.length>1) a.label += String(i+1)
    a.monthly.sort((x,y)=>y.month.localeCompare(x.month))
  })
  return list
}

export function gasAnswer(text:string, accounts:GasAccount[], today:string) {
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
