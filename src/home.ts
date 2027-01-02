import {deviceStates} from './deviceUpdates'
import {printerRole, printerCacheRoot} from './printer'
import {createRuleGuard} from './ruleExecution'
import {features, restrictMeters} from './features'
import {filterRegistry, permitsPayload} from './featurePolicy'
import {readUtilityAccounts} from './utilityAccounts'
import {fryerStatus} from './mideaFryer'
import {createRoute,probeConnection,usingLan} from './haRoute'
import {clearVacuumMapCache} from './vacuumMap'
import {clearPreferences,connectPreferences,preloadCachedPreferences,refreshPreferences,accountName,preferenceWarning,extras,savedVacuumMaps,savedMeterAliases,savePreference} from './preferences'
export {extras,savedVacuumMaps,saveVacuumMap,vacuumPrefsReady,type VacuumRoomMeta} from './preferences'
import {home, hubAddress, selectHub} from './hub'
import {createControlFeedback} from './controlFeedback'
import {createLightCommands} from './lightCommands'
import {UNSAFE_CONTROL_RE, MAX_SAFE_NUMBER_STEPS, isEntityReadonlyQuirk} from './entityQuirks'
import { computed, ref, shallowRef } from 'vue'
import { Auth, ERR_INVALID_AUTH, genClientId, getAuth, createConnection, subscribeEntities, callService, type AuthData, type Connection, type HassEntities, type HassEntity } from 'home-assistant-js-websocket'

interface Device { entry_type?:string; manufacturer?:string; id:string; name:string; name_by_user?:string; area_id?:string; model?:string; serial_number?:string; identifiers?:[string,string][]; via_device_id?:string | null; config_entries?:string[] }
interface Entity { translation_key?:string; name?:string; original_name?:string; entity_id:string; platform:string; device_id:string; area_id?:string; disabled_by?:string }
interface Area { area_id:string; name:string }
const mideaPlatforms = new Set(['midea', 'midea_auto_cloud', 'midea_ac_lan', 'meiju'])
const brands:Record<string,string> = {
  xiaomi_home:'米家', haier:'海尔智家', ecovacs:'科沃斯', bambu_lab:'拓竹',
  ...Object.fromEntries([...mideaPlatforms].map(id => [id, '美的']))
}
const services = new Set(['sun','backup','google_translate','met','hassio','radio_browser','shopping_list','impc_energy','qiguang_gas','qiguang_water','qweather','ha_qweather_pro','qweather_pro','tianqi','colorfulclouds','caiyun'])
const devices = ref<Device[]>([])
const entities = ref<Entity[]>([])
const areas = ref<Area[]>([])
const states = shallowRef<HassEntities>({})
export const miotLink=computed(()=>states.value['sensor.qiguang_miot_link']?.state)
let stopRoute:(()=>void)|undefined
const weatherLabels:Record<string,string> = {
  'clear-night':'晴夜', sunny:'晴', cloudy:'阴', partlycloudy:'多云', fog:'雾', hail:'冰雹',
  lightning:'雷电', 'lightning-rainy':'雷雨', pouring:'大雨', rainy:'雨', snowy:'雪',
  'snowy-rainy':'雨夹雪', windy:'有风', 'windy-variant':'多云有风', exceptional:'异常天气'
}
const sunTime = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const WEATHER_PLATFORM_RANK: Record<string, number> = {
  qweather: 1,
  ha_qweather_pro: 1,
  qweather_pro: 1,
  colorfulclouds: 2,
  caiyun: 2,
  tianqi: 3,
  met: 9
}

const weatherIds = computed(() => {
  const disabled = new Set(entities.value.filter(e => !!e.disabled_by && e.entity_id.startsWith('weather.')).map(e => e.entity_id))
  const list: {id: string, rank: number}[] = []
  const seen = new Set<string>()
  for (const e of entities.value) {
    if (!e.disabled_by && e.entity_id.startsWith('weather.')) {
      seen.add(e.entity_id)
      list.push({id: e.entity_id, rank: WEATHER_PLATFORM_RANK[e.platform] ?? 5})
    }
  }
  for (const id of Object.keys(states.value)) {
    if (id.startsWith('weather.') && !disabled.has(id) && !seen.has(id)) {
      const rank = /qweather|hefeng/i.test(id) ? 1 : /caiyun|colorful/i.test(id) ? 2 : /tianqi/i.test(id) ? 3 : /met/i.test(id) ? 9 : 5
      list.push({id, rank})
    }
  }
  return list.sort((a, b) => a.rank - b.rank).map(x => x.id)
})

const weatherSensorIds = computed(() => {
  const cnPlatforms = new Set(['qweather', 'ha_qweather_pro', 'qweather_pro', 'colorfulclouds', 'caiyun', 'tianqi'])
  return entities.value
    .filter(e => !e.disabled_by && e.entity_id.startsWith('sensor.') && cnPlatforms.has(e.platform))
    .map(e => e.entity_id)
    .slice(0, 24)
})

export const utilityAccounts = computed(()=>readUtilityAccounts(entities.value, states.value))
export const utilityBalanceSensors = computed(()=>utilityAccounts.value.flatMap(a=>a.balanceId
  ? [{id:a.balanceId,label:a.label+'余额',unit:'元',defaultDir:'below' as const,defaultVal:30}]
  : []))

const impcEnergyIds = computed(()=>{
  if (!features.electricity) return [] as string[]
  const disabled = new Set(entities.value.filter(e=>!!e.disabled_by).map(e=>e.entity_id))
  const ids = new Set<string>()
  for (const e of entities.value) {
    if (!e.disabled_by && (e.platform==='impc_energy' || e.entity_id.startsWith('sensor.impc_energy_'))) {
      ids.add(e.entity_id)
    }
  }
  for (const id of Object.keys(states.value)) {
    if (id.startsWith('sensor.impc_energy_') && !disabled.has(id)) ids.add(id)
  }
  return [...ids]
})

export interface ElectricityDailyPoint {
  date: string
  kwh: number
}

export interface ElectricityMonthlyPoint {
  month: string
  label: string
  kwh?: number
  bill?: number
}

export interface ElectricityTierItem {
  label: string
  price?: number
  kwh?: number
  bill?: number
}

export interface ElectricityTierInfo {
  queryMonth?: string
  queryMonthLabel?: string
  currentTier?: string
  currentPrice?: number
  totalConsumption?: number
  totalBill?: number
  tierSpreadBill?: number
  priceName?: string
  tiers: ElectricityTierItem[]
}

export interface ElectricityMonthTierEstimate {
  monthLabel: string
  throughDate: string
  days: number
  kwh: number
  currentTier: 1 | 2 | 3
  currentPrice: number
  estimatedBill: number
  nextTier?: 2 | 3
  nextTierPrice?: number
  remainingToNext?: number
  exceedTier2?: number
  t1Limit: number
  t2Limit: number
  t1Price: number
  t2Price: number
  t3Price: number
  breakdown: {tier: 1 | 2 | 3, label: string, price: number, kwh: number, bill: number}[]
}

export interface ElectricityFlatEstimate {
  monthLabel: string
  throughDate: string
  days: number
  kwh: number
  unitPrice: number
  isFixedRate: boolean
  sampleMonths: number
  estimatedBill: number
}

export interface ElectricityAccount {
  id: string
  name: string
  shortName: string
  defaultShortName: string
  hasCustomAlias: boolean
  balance?: number
  balanceNote?: string
  lastQuery?: string
  latestDay?: ElectricityDailyPoint
  daily: ElectricityDailyPoint[]
  recent7Kwh?: number
  monthDailyKwh?: number
  monthDailyLabel?: string
  monthDailyDays?: number
  monthDailyEndDate?: string
  currentBill?: number
  currentPeriodKwh?: number
  monthly: ElectricityMonthlyPoint[]
  tier?: ElectricityTierInfo
  monthTierEstimate?: ElectricityMonthTierEstimate
  monthFlatEstimate?: ElectricityFlatEstimate
  priceName?: string
  lowBalance: boolean
  entityIds: string[]
}

function toFiniteNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v === 'string') {
    const s = v.trim()
    if (!s || /^(unknown|unavailable|none|null)$/i.test(s)) return undefined
    const n = Number(s)
    return Number.isFinite(n) ? n : undefined
  }
  return undefined
}

function formatYearMonthZh(raw?: string): string | undefined {
  if (!raw) return undefined
  const m = raw.trim().match(/^(20\d{2})[-/]?(\d{2})$/)
  if (!m) return raw.trim()
  return `${m[1]}年${Number(m[2])}月`
}

function formatMeterShortName(raw: string, fallbackKey: string): string {
  let s = raw
    .replace(/^(?:内蒙电网[：:]|内蒙古电力[：:]|电费余额_|每日电量_|历史电费_|阶梯电费_)/, '')
    .trim()
  if (!s) return `电表 ${fallbackKey.slice(-4)}`
  const beforeUnit = s.replace(/\*?号楼.*$/, '').replace(/\*+\d*-\d*\*+$/, '').trim()
  if (beforeUnit.length >= 2) s = beforeUnit
  if (s.length > 6) {
    const withoutCity = s.replace(/^(?:内蒙古自治区|内蒙古|呼和浩特市?|包头市?|鄂尔多斯市?|乌海市?|赤峰市?|通辽市?|呼伦贝尔市?|巴彦淖尔市?|乌兰察布市?)/, '').trim()
    if (withoutCity.length >= 2) s = withoutCity
  }
  return s || `电表 ${fallbackKey.slice(-4)}`
}

export const electricityAccounts = computed<ElectricityAccount[]>(() => {
  const ids = impcEnergyIds.value
  if (!ids.length) return []

  const regMap = new Map(entities.value.map(e => [e.entity_id, e]))
  type Bucket = {
    key: string
    name: string
    balance?: HassEntity
    daily?: HassEntity
    history?: HassEntity
    tier?: HassEntity
    entityIds: string[]
  }
  const buckets = new Map<string, Bucket>()

  for (const id of ids) {
    const st = states.value[id]
    const reg = regMap.get(id)
    const attrs = (st?.attributes ?? {}) as Record<string, unknown>
    const friendly = typeof attrs.friendly_name === 'string' ? attrs.friendly_name.trim() : ''
    const regName = (reg?.name || reg?.original_name || '').trim()
    const displayName = friendly || regName

    const idMatch = id.match(/^sensor\.impc_energy_(.+?)_(balance|daily_consumption|history|tier_bill|tiered_bill)$/)
    const accNum = attrs.account_number !== undefined && attrs.account_number !== null ? String(attrs.account_number).trim() : ''
    const suffixName = displayName.includes('_') ? displayName.slice(displayName.indexOf('_') + 1).trim() : ''
    const accName = typeof attrs.account_name === 'string' && attrs.account_name.trim() ? attrs.account_name.trim() : suffixName

    const key = accNum || idMatch?.[1] || accName || id
    let kind: 'balance' | 'daily' | 'history' | 'tier' | null = null
    if (idMatch) {
      kind = idMatch[2] === 'balance' ? 'balance'
        : idMatch[2] === 'daily_consumption' ? 'daily'
          : idMatch[2] === 'history' ? 'history'
            : 'tier'
    } else if (/电费余额|余额/.test(displayName)) kind = 'balance'
    else if (/每日电量|日用电/.test(displayName)) kind = 'daily'
    else if (/历史电费|历史/.test(displayName)) kind = 'history'
    else if (/阶梯电费|阶梯/.test(displayName)) kind = 'tier'

    if (!kind) continue
    let b = buckets.get(key)
    if (!b) {
      b = {key, name: accName, entityIds: []}
      buckets.set(key, b)
    }
    if (accName && (!b.name || accName.length > b.name.length)) b.name = accName
    b.entityIds.push(id)
    if (st) b[kind] = st
  }

  const accounts: ElectricityAccount[] = []
  for (const b of buckets.values()) {
    const balAttrs = (b.balance?.attributes ?? {}) as Record<string, unknown>
    const balance = toFiniteNumber(b.balance?.state)
    const balanceNote = typeof balAttrs.desc === 'string' ? balAttrs.desc.trim() : undefined
    let lastQuery = typeof balAttrs.last_query === 'string' ? balAttrs.last_query.trim() : undefined

    const daily: ElectricityDailyPoint[] = []
    if (b.daily) {
      const dAttrs = (b.daily.attributes ?? {}) as Record<string, unknown>
      if (!lastQuery && typeof dAttrs.last_query === 'string') lastQuery = dAttrs.last_query.trim()
      for (const [k, v] of Object.entries(dAttrs)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue
        const n = toFiniteNumber(v)
        if (n !== undefined) daily.push({date: k, kwh: Number(n.toFixed(2))})
      }
      daily.sort((x, y) => y.date.localeCompare(x.date))
    }
    const dailyFallback = toFiniteNumber(b.daily?.state)
    const latestDay = daily[0] ?? (dailyFallback !== undefined ? {date: '', kwh: Number(dailyFallback.toFixed(2))} : undefined)
    const recent7 = daily.slice(0, 7)
    const recent7Kwh = recent7.length >= 2
      ? Number(recent7.reduce((sum, p) => sum + p.kwh, 0).toFixed(2))
      : undefined

    let monthDailyKwh: number | undefined
    let monthDailyLabel: string | undefined
    let monthDailyDays: number | undefined
    let monthDailyEndDate: string | undefined
    if (daily.length) {
      const targetYm = daily[0]!.date.slice(0, 7)
      const sameMonth = daily.filter(p => p.date.startsWith(targetYm))
      if (sameMonth.length) {
        monthDailyKwh = Number(sameMonth.reduce((sum, p) => sum + p.kwh, 0).toFixed(2))
        monthDailyLabel = `${Number(targetYm.slice(5, 7))}月`
        monthDailyDays = sameMonth.length
        monthDailyEndDate = daily[0]!.date
      }
    }

    let currentBill: number | undefined
    let currentPeriodKwh: number | undefined
    const monthly: ElectricityMonthlyPoint[] = []
    if (b.history) {
      const hAttrs = (b.history.attributes ?? {}) as Record<string, unknown>
      if (!lastQuery && typeof hAttrs.last_query === 'string') lastQuery = hAttrs.last_query.trim()
      const cur = hAttrs.current
      if (cur && typeof cur === 'object' && !Array.isArray(cur)) {
        const curObj = cur as Record<string, unknown>
        currentBill = toFiniteNumber(curObj.bill ?? curObj.cost ?? curObj.fee)
        currentPeriodKwh = toFiniteNumber(curObj.consumption ?? curObj.kwh ?? curObj.electricity)
      }
      const histUnit = String(hAttrs.unit_of_measurement ?? '')
      for (const [k, v] of Object.entries(hAttrs)) {
        const ym = k.match(/^(20\d{2})[-/]?(\d{2})$/)
        if (!ym) continue
        const month = `${ym[1]}${ym[2]}`
        const label = `${ym[1]}年${Number(ym[2])}月`
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          const obj = v as Record<string, unknown>
          const kwh = toFiniteNumber(obj.consumption ?? obj.kwh ?? obj.electricity ?? obj.power)
          const bill = toFiniteNumber(obj.bill ?? obj.cost ?? obj.fee ?? obj.money ?? obj.amount)
          if (kwh !== undefined || bill !== undefined) {
            monthly.push({month, label, kwh, bill})
          }
        } else {
          const num = toFiniteNumber(v)
          if (num !== undefined) {
            monthly.push(histUnit.includes('元') ? {month, label, bill: num} : {month, label, kwh: num})
          }
        }
      }
      monthly.sort((x, y) => y.month.localeCompare(x.month))
    }

    let tier: ElectricityTierInfo | undefined
    let meterPriceName: string | undefined
    if (b.tier) {
      const tAttrs = (b.tier.attributes ?? {}) as Record<string, unknown>
      if (!lastQuery && typeof tAttrs.last_query === 'string') lastQuery = tAttrs.last_query.trim()
      const queryMonth = tAttrs.query_month !== undefined && tAttrs.query_month !== null ? String(tAttrs.query_month).trim() : undefined
      const currentTier = tAttrs.current_tier !== undefined && tAttrs.current_tier !== null ? String(tAttrs.current_tier).trim() : undefined
      const currentPrice = toFiniteNumber(tAttrs.current_price)
      const totalConsumption = toFiniteNumber(tAttrs.total_consumption)
      const totalBill = toFiniteNumber(tAttrs.total_bill) ?? toFiniteNumber(b.tier.state)
      const tierSpreadBill = toFiniteNumber(tAttrs.tier_spread_bill)
      const priceName = typeof tAttrs.price_name === 'string' && tAttrs.price_name.trim() ? tAttrs.price_name.trim() : undefined
      meterPriceName = priceName
      const tiers: ElectricityTierItem[] = []
      if (Array.isArray(tAttrs.tiers)) {
        for (const item of tAttrs.tiers) {
          if (!item || typeof item !== 'object') continue
          const obj = item as Record<string, unknown>
          const rawTierNum = toFiniteNumber(obj.tier ?? obj.level)
          const price = toFiniteNumber(obj.price ?? obj.unit_price)
          const kwh = toFiniteNumber(obj.consumption ?? obj.kwh ?? obj.electricity)
          const bill = toFiniteNumber(obj.bill ?? obj.cost ?? obj.fee)
          if (rawTierNum === 0 && (price ?? 0) <= 0 && (kwh ?? 0) <= 0 && (bill ?? 0) <= 0) continue
          const tierLabel = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim()
            : obj.tier !== undefined ? `第 ${obj.tier} 档`
              : obj.level !== undefined ? `第 ${obj.level} 档` : ''
          if (tierLabel || price !== undefined || kwh !== undefined || bill !== undefined) {
            tiers.push({label: tierLabel || `第 ${tiers.length + 1} 档`, price, kwh, bill})
          }
        }
      }
      const hasRealTierData =
        (currentPrice ?? 0) > 0 ||
        (totalConsumption ?? 0) > 0 ||
        (totalBill ?? 0) > 0 ||
        tiers.some(t => (t.price ?? 0) > 0 || (t.kwh ?? 0) > 0 || (t.bill ?? 0) > 0)
      if (hasRealTierData) {
        tier = {
          queryMonth,
          queryMonthLabel: formatYearMonthZh(queryMonth),
          currentTier,
          currentPrice,
          totalConsumption,
          totalBill,
          tierSpreadBill,
          priceName,
          tiers
        }
      }
    }

    let monthTierEstimate: ElectricityMonthTierEstimate | undefined
    if (tier && monthDailyKwh !== undefined && monthDailyLabel && monthDailyEndDate && monthDailyDays) {
      const t1Price = tier.tiers[0]?.price ?? 0.415
      const t2Price = tier.tiers[1]?.price ?? Number((t1Price + 0.05).toFixed(3))
      const t3Price = tier.tiers[2]?.price ?? Number((t1Price + 0.3).toFixed(3))
      const t1Limit = tier.tiers.length >= 2 && tier.tiers[0]?.kwh && tier.tiers[0].kwh >= 100 ? tier.tiers[0].kwh : 170
      const t2Limit = t1Limit === 170 ? 260 : Math.round(t1Limit * 1.53)
      const kwh = monthDailyKwh
      const t1Kwh = Number(Math.min(kwh, t1Limit).toFixed(2))
      const t2Kwh = Number(Math.max(0, Math.min(kwh, t2Limit) - t1Limit).toFixed(2))
      const t3Kwh = Number(Math.max(0, kwh - t2Limit).toFixed(2))
      const t1Bill = Number((t1Kwh * t1Price).toFixed(2))
      const t2Bill = Number((t2Kwh * t2Price).toFixed(2))
      const t3Bill = Number((t3Kwh * t3Price).toFixed(2))
      const estimatedBill = Number((t1Kwh * t1Price + t2Kwh * t2Price + t3Kwh * t3Price).toFixed(2))
      const breakdown: ElectricityMonthTierEstimate['breakdown'] = [
        {tier: 1, label: '第 1 档', price: t1Price, kwh: t1Kwh, bill: t1Bill}
      ]
      if (t2Kwh > 0) breakdown.push({tier: 2, label: '第 2 档', price: t2Price, kwh: t2Kwh, bill: t2Bill})
      if (t3Kwh > 0) breakdown.push({tier: 3, label: '第 3 档', price: t3Price, kwh: t3Kwh, bill: t3Bill})
      const currentTier: 1 | 2 | 3 = kwh > t2Limit ? 3 : kwh > t1Limit ? 2 : 1
      const currentPrice = currentTier === 3 ? t3Price : currentTier === 2 ? t2Price : t1Price
      monthTierEstimate = {
        monthLabel: monthDailyLabel,
        throughDate: monthDailyEndDate,
        days: monthDailyDays,
        kwh,
        currentTier,
        currentPrice,
        estimatedBill,
        nextTier: currentTier === 1 ? 2 : currentTier === 2 ? 3 : undefined,
        nextTierPrice: currentTier === 1 ? t2Price : currentTier === 2 ? t3Price : undefined,
        remainingToNext: currentTier === 1
          ? Number((t1Limit - kwh).toFixed(2))
          : currentTier === 2
            ? Number((t2Limit - kwh).toFixed(2))
            : undefined,
        exceedTier2: currentTier === 3 ? Number((kwh - t2Limit).toFixed(2)) : undefined,
        t1Limit,
        t2Limit,
        t1Price,
        t2Price,
        t3Price,
        breakdown
      }
    }

    let monthFlatEstimate: ElectricityFlatEstimate | undefined
    if (!monthTierEstimate && monthDailyKwh !== undefined && monthDailyLabel && monthDailyEndDate && monthDailyDays) {
      const validMonths = monthly.filter(m => (m.kwh ?? 0) >= 1 && (m.bill ?? 0) > 0).slice(0, 6)
      if (validMonths.length) {
        const rates = validMonths.map(m => m.bill! / m.kwh!)
        const isFixedRate = rates.length === 1 || (Math.max(...rates) - Math.min(...rates) <= 0.008)
        const sample = validMonths.slice(0, 3)
        const sumKwh = sample.reduce((s, m) => s + m.kwh!, 0)
        const sumBill = sample.reduce((s, m) => s + m.bill!, 0)
        const unitPrice = Number((sumBill / sumKwh).toFixed(3))
        if (unitPrice > 0) {
          monthFlatEstimate = {
            monthLabel: monthDailyLabel,
            throughDate: monthDailyEndDate,
            days: monthDailyDays,
            kwh: monthDailyKwh,
            unitPrice,
            isFixedRate,
            sampleMonths: sample.length,
            estimatedBill: Number((monthDailyKwh * unitPrice).toFixed(2))
          }
        }
      }
    }

    const rawName = b.name || `电表 ${b.key.slice(-4)}`
    const accountId = `impc:${b.key}`
    const defaultShortName = formatMeterShortName(rawName, b.key)
    const customAlias = savedMeterAliases.value[accountId]?.trim()
    accounts.push({
      id: accountId,
      name: rawName,
      shortName: customAlias || defaultShortName,
      defaultShortName,
      hasCustomAlias: !!customAlias,
      balance,
      balanceNote,
      lastQuery,
      latestDay,
      daily,
      recent7Kwh,
      monthDailyKwh,
      monthDailyLabel,
      monthDailyDays,
      monthDailyEndDate,
      currentBill,
      currentPeriodKwh,
      monthly,
      tier,
      monthTierEstimate,
      monthFlatEstimate,
      priceName: meterPriceName,
      lowBalance: balance !== undefined && balance < 50,
      entityIds: b.entityIds
    })
  }

  return accounts
})

export interface HaScene { id: string, name: string }
export const haScenes = computed<HaScene[]>(()=>{
  const disabled = new Set(entities.value.filter(e=>!!e.disabled_by && e.entity_id.startsWith('scene.')).map(e=>e.entity_id))
  const list: HaScene[] = []
  for (const [id, st] of Object.entries(states.value)) {
    if (!id.startsWith('scene.') || disabled.has(id) || st.state === 'unavailable') continue
    const rawName = typeof st.attributes?.friendly_name === 'string' ? st.attributes.friendly_name.trim() : ''
    list.push({id, name: rawName || id.slice(6)})
  }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
})

export interface HaScript {
  id: string
  slug: string
  name: string
  running: boolean
  lastTriggered?: string
  icon?: string
  isQiguang: boolean
}

export const haScripts = computed<HaScript[]>(() => {
  const disabled = new Set(entities.value.filter(e => !!e.disabled_by && e.entity_id.startsWith('script.')).map(e => e.entity_id))
  const list: HaScript[] = []
  for (const [id, st] of Object.entries(states.value)) {
    if (!id.startsWith('script.') || disabled.has(id) || st.state === 'unavailable') continue
    const slug = id.slice(7)
    const attrs = (st.attributes ?? {}) as Record<string, unknown>
    const rawName = typeof attrs.friendly_name === 'string' ? attrs.friendly_name.trim() : ''
    const lastTriggered = typeof attrs.last_triggered === 'string' && attrs.last_triggered ? attrs.last_triggered : undefined
    const icon = typeof attrs.icon === 'string' ? attrs.icon : undefined
    list.push({
      id,
      slug,
      name: rawName || slug,
      running: st.state === 'on',
      lastTriggered,
      icon,
      isQiguang: slug.startsWith('qg_')
    })
  }
  return list.sort((a, b) => Number(b.isQiguang) - Number(a.isQiguang) || a.name.localeCompare(b.name, 'zh-Hans-CN'))
})

export interface HaAutomation {
  id: string
  configId: string
  name: string
  enabled: boolean
  running: boolean
  lastTriggered?: string
  description?: string
  isQiguang: boolean
}

export function automationState(id: string) {
  return status.value === '已连接' ? states.value[id] : undefined
}

export const automationCounters=computed(()=>Object.values(states.value).filter(s=>s.entity_id.startsWith('counter.')).map(s=>({
  id:s.entity_id,name:s.attributes.friendly_name||s.entity_id,max:s.attributes.maximum,min:s.attributes.minimum
})))
export const haAutomations = computed<HaAutomation[]>(() => {
  const disabled = new Set(entities.value.filter(e => !!e.disabled_by && e.entity_id.startsWith('automation.')).map(e => e.entity_id))
  const list: HaAutomation[] = []
  for (const [id, st] of Object.entries(states.value)) {
    if (!id.startsWith('automation.') || disabled.has(id) || st.state === 'unavailable') continue
    const attrs = (st.attributes ?? {}) as Record<string, unknown>
    const configId = typeof attrs.id === 'string' || typeof attrs.id === 'number' ? String(attrs.id).trim() : ''
    const rawName = typeof attrs.friendly_name === 'string' ? attrs.friendly_name.trim() : ''
    const lastTriggered = typeof attrs.last_triggered === 'string' && attrs.last_triggered ? attrs.last_triggered : undefined
    const currentCount = typeof attrs.current === 'number' ? attrs.current : 0
    const description = typeof attrs.description === 'string' && attrs.description.trim() ? attrs.description.trim() : undefined
    list.push({
      id,
      configId,
      name: rawName || id.slice(11),
      enabled: st.state === 'on',
      running: currentCount > 0,
      lastTriggered,
      description,
      isQiguang: configId.startsWith('qg_')
    })
  }
  return list.sort((a, b) => Number(b.isQiguang) - Number(a.isQiguang) || Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, 'zh-Hans-CN'))
})

export interface OutdoorWeather {
  temp: string
  sky: string
  sun: {kind: 'rise' | 'set', label: string, time: string}[]
  source?: string
  apparentTemp?: string
  humidity?: number
  aqi?: number
  aqiLabel?: string
  aqiTone?: 'good' | 'ok' | 'warn' | 'bad'
  pm25?: number
  precipSummary?: string
  warning?: string
  warningDetail?: string
}

function classifyAqi(aqi: number): {label: string, tone: 'good' | 'ok' | 'warn' | 'bad'} {
  if (aqi <= 50) return {label: '优', tone: 'good'}
  if (aqi <= 100) return {label: '良', tone: 'ok'}
  if (aqi <= 150) return {label: '轻度', tone: 'warn'}
  return {label: '较差', tone: 'bad'}
}

function translateSkyCondition(raw: string, attrs: Record<string, unknown>): string {
  const cnAttr = typeof attrs.condition_cn === 'string' ? attrs.condition_cn.trim()
    : typeof attrs.skycon === 'string' ? attrs.skycon.trim()
      : typeof attrs.text === 'string' ? attrs.text.trim() : ''
  if (cnAttr && /[\u4e00-\u9fff]/.test(cnAttr)) return cnAttr
  if (weatherLabels[raw]) return weatherLabels[raw]!
  if (/[\u4e00-\u9fff]/.test(raw)) return raw
  return raw
}

export const outdoorWeather = computed<OutdoorWeather | null>(() => {
  const weatherId = weatherIds.value.find(id => {
    const w = states.value[id]
    return !!w && !['unknown', 'unavailable'].includes(w.state)
  })
  const weather = weatherId ? states.value[weatherId] : undefined
  const weatherPlatform = weatherId ? entities.value.find(e => e.entity_id === weatherId)?.platform : undefined
  const source = weatherPlatform === 'qweather_pro' || weatherPlatform === 'ha_qweather_pro' || weatherPlatform === 'qweather' || (weatherId && /qweather|hefeng/i.test(weatherId))
    ? '和风天气'
    : weatherPlatform === 'colorfulclouds' || weatherPlatform === 'caiyun' || (weatherId && /caiyun|colorful/i.test(weatherId))
      ? '彩云天气'
      : weatherPlatform === 'tianqi' || (weatherId && /tianqi/i.test(weatherId))
        ? '中国天气'
        : weatherPlatform === 'met' ? 'Met.no' : undefined
  const sun = states.value['sun.sun']
  const sunList: {kind: 'rise' | 'set', label: string, time: string}[] = []
  if (sun && ['above_horizon', 'below_horizon'].includes(sun.state)) {
    for (const [key, label, kind] of [['next_rising', '日出', 'rise'], ['next_setting', '日落', 'set']] as const) {
      const date = Date.parse(sun.attributes[key])
      if (Number.isFinite(date)) sunList.push({kind, label, time: sunTime.format(date)})
    }
  }
  if (!weather && !sunList.length) return null

  const attrs = (weather?.attributes ?? {}) as Record<string, unknown>
  const tempNum = toFiniteNumber(attrs.temperature)
  const tempUnit = typeof attrs.temperature_unit === 'string' ? attrs.temperature_unit : '°C'
  const temp = tempNum !== undefined ? `${tempNum} ${tempUnit}` : ''
  const sky = weather ? translateSkyCondition(weather.state, attrs) : ''

  let apparentNum = toFiniteNumber(attrs.apparent_temperature ?? attrs.feels_like ?? attrs.feel_temp)
  let humidity = toFiniteNumber(attrs.humidity)
  let aqi = toFiniteNumber(attrs.aqi)
  let aqiLabel = typeof attrs.aqi_category === 'string' ? attrs.aqi_category.trim()
    : typeof attrs.air_quality === 'string' ? attrs.air_quality.trim() : undefined
  let pm25 = toFiniteNumber(attrs.pm25 ?? attrs.pm2_5)
  let precipSummary: string | undefined
  let warning: string | undefined
  let warningDetail: string | undefined

  // Check QWeather / ColorfulClouds / Tianqi embedded warning attributes
  const NO_WARNING_RE = /^(?:0|none|null|off|false|ok|normal|clear|safe|no[_ -]?(?:warning|alert)s?|without[_ -]?(?:warning|alert)s?|无|暂无|无预警|暂无预警)$/i
  const extractAlertList = (raw: unknown) => {
    if (typeof raw === 'string') {
      const s = raw.trim()
      if (s && !NO_WARNING_RE.test(s)) warning = s
      return
    }
    if (Array.isArray(raw) && raw.length) {
      const first = raw[0]
      if (typeof first === 'string' && first.trim() && !NO_WARNING_RE.test(first.trim())) {
        warning = first.trim()
      } else if (first && typeof first === 'object') {
        const obj = first as Record<string, unknown>
        const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim()
          : typeof obj.headline === 'string' && obj.headline.trim() ? obj.headline.trim()
            : typeof obj.typeName === 'string' ? `${obj.typeName}${typeof obj.level === 'string' ? obj.level : ''}预警` : ''
        if (title && !NO_WARNING_RE.test(title)) warning = title
        const detail = typeof obj.text === 'string' ? obj.text.trim()
          : typeof obj.description === 'string' ? obj.description.trim() : ''
        if (detail) warningDetail = detail
      }
    }
  }
  extractAlertList(attrs.warning ?? attrs.warnings ?? attrs.alert ?? attrs.alerts)

  // Also scan companion Chinese weather sensors (e.g. QWeather Pro AQI / warning / feels_like / precip sensors)
  for (const sid of weatherSensorIds.value) {
    const st = states.value[sid]
    if (!st || ['unknown', 'unavailable'].includes(st.state)) continue
    const sAttrs = (st.attributes ?? {}) as Record<string, unknown>
    const label = `${sid} ${String(sAttrs.friendly_name ?? '')}`
    if (/(?:^|[_.\s])aqi(?:$|[_.\s])|air.?quality|空气质量/i.test(label)) {
      const n = toFiniteNumber(st.state) ?? toFiniteNumber(sAttrs.aqi ?? sAttrs.aqi_value ?? sAttrs.index)
      if (aqi === undefined && n !== undefined && n >= 0 && n <= 600) aqi = Math.round(n)
      if (pm25 === undefined) {
        const p = toFiniteNumber(sAttrs.pm25 ?? sAttrs.pm2_5 ?? sAttrs.pm2p5)
        if (p !== undefined && p >= 0 && p <= 1000) pm25 = Math.round(p)
      }
      if (!aqiLabel) {
        const grade = /优|良|轻度|中度|重度|严重/.test(st.state) ? st.state.trim()
          : typeof sAttrs.category === 'string' && sAttrs.category.trim() ? sAttrs.category.trim()
            : typeof sAttrs.level_name === 'string' && sAttrs.level_name.trim() ? sAttrs.level_name.trim() : ''
        if (grade) aqiLabel = grade
      }
    } else if (pm25 === undefined && /pm2[_.]?5/i.test(label)) {
      const n = toFiniteNumber(st.state)
      if (n !== undefined && n >= 0 && n <= 1000) pm25 = Math.round(n)
    } else if (apparentNum === undefined && /apparent|feels.?like|体感温度/i.test(label)) {
      const n = toFiniteNumber(st.state)
      if (n !== undefined) apparentNum = n
    } else if (humidity === undefined && /humidity|实时湿度|湿度/i.test(label)) {
      const n = toFiniteNumber(st.state)
      if (n !== undefined && n >= 0 && n <= 100) humidity = Math.round(n)
    } else if (!precipSummary && /minutely|precip|降水简报|分钟降水/i.test(label)) {
      const val = st.state.trim()
      if (val && /[\u4e00-\u9fff]/.test(val)) precipSummary = val
    } else if (!warning && /warning|alert|预警/i.test(label)) {
      const val = st.state.trim()
      if (!val || NO_WARNING_RE.test(val)) continue
      extractAlertList(sAttrs.warnings ?? sAttrs.warning ?? sAttrs.alerts ?? sAttrs.alert)
      if (!warning) {
        const title = typeof sAttrs.title === 'string' && sAttrs.title.trim() ? sAttrs.title.trim()
          : typeof sAttrs.headline === 'string' && sAttrs.headline.trim() ? sAttrs.headline.trim()
            : /^[a-z0-9_-]+$/i.test(val) ? '气象预警' : val
        warning = title
        const detail = typeof sAttrs.text === 'string' ? sAttrs.text.trim()
          : typeof sAttrs.description === 'string' ? sAttrs.description.trim() : ''
        if (detail) warningDetail = detail
      }
    }
  }

  const aqiMeta = aqi !== undefined
    ? classifyAqi(aqi)
    : aqiLabel
      ? (/优/.test(aqiLabel) ? {label: aqiLabel, tone: 'good' as const}
        : /良/.test(aqiLabel) ? {label: aqiLabel, tone: 'ok' as const}
          : /轻度/.test(aqiLabel) ? {label: aqiLabel, tone: 'warn' as const}
            : {label: aqiLabel, tone: 'bad' as const})
      : undefined
  if (!aqiLabel && aqiMeta) aqiLabel = aqiMeta.label

  return {
    temp,
    sky,
    sun: sunList,
    source,
    apparentTemp: apparentNum !== undefined ? `${Math.round(apparentNum)}°` : undefined,
    humidity: humidity !== undefined ? Math.round(humidity) : undefined,
    aqi,
    aqiLabel,
    aqiTone: aqiMeta?.tone,
    pm25,
    precipSummary,
    warning: warning ? warning.replace(/^.*?(?:发布)?(.{2,10}预警).*$/, '$1').slice(0, 20) : undefined,
    warningDetail: warningDetail || (warning && warning.length > 20 ? warning : undefined)
  }
})

export const conditions = computed(()=>{
  const w = outdoorWeather.value
  if (!w) return []
  const parts: string[] = []
  if (w.sky) parts.push(w.sky)
  if (w.temp) parts.push(w.temp)
  for (const s of w.sun) parts.push(`${s.label} ${s.time}`)
  return parts
})

export interface WeatherForecastDay {
  datetime: string
  condition: string
  conditionLabel: string
  temperature?: number
  templow?: number
  precipitationProbability?: number
  unit: string
}

let forecastCache: {entityId: string, ts: number, days: WeatherForecastDay[]} | null = null
let forecastInFlight: Promise<WeatherForecastDay[]> | null = null
const FORECAST_CACHE_MS = 15 * 60 * 1000

function parseForecastList(raw: unknown, unit: string): WeatherForecastDay[] {
  if (!Array.isArray(raw)) return []
  const out: WeatherForecastDay[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const dt = typeof obj.datetime === 'string' ? obj.datetime : ''
    if (!dt) continue
    const cond = typeof obj.condition === 'string' ? obj.condition : ''
    const temp = typeof obj.temperature === 'number' && Number.isFinite(obj.temperature) ? obj.temperature : undefined
    const low = typeof obj.templow === 'number' && Number.isFinite(obj.templow) ? obj.templow : undefined
    const pop = typeof obj.precipitation_probability === 'number' && Number.isFinite(obj.precipitation_probability)
      ? obj.precipitation_probability : undefined
    out.push({
      datetime: dt,
      condition: cond,
      conditionLabel: weatherLabels[cond] || cond || '未知',
      temperature: temp,
      templow: low,
      precipitationProbability: pop,
      unit
    })
  }
  return out
}

export async function fetchWeatherForecast(): Promise<WeatherForecastDay[]> {
  const c = connection
  if (!c || status.value !== '已连接') return []
  const entityId = weatherIds.value.find(id => states.value[id] && !['unknown', 'unavailable'].includes(states.value[id]!.state))
    ?? Object.keys(states.value).find(id => id.startsWith('weather.') && !['unknown', 'unavailable'].includes(states.value[id]!.state))
  if (!entityId) return []

  if (forecastCache && forecastCache.entityId === entityId && Date.now() - forecastCache.ts < FORECAST_CACHE_MS) {
    return forecastCache.days
  }
  if (forecastInFlight) return forecastInFlight

  const unit = String(states.value[entityId]?.attributes?.temperature_unit || '°C')
  const task = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (connection !== c || status.value !== '已连接') return []
      try {
        const res = await withTimeout(
          c.sendMessagePromise<{response?: Record<string, {forecast?: unknown}>}>({
            type: 'call_service',
            domain: 'weather',
            service: 'get_forecasts',
            service_data: {type: 'daily'},
            target: {entity_id: entityId},
            return_response: true
          }),
          9000,
          'weather_forecast_timeout'
        )
        const days = parseForecastList(res?.response?.[entityId]?.forecast, unit)
        if (days.length) {
          forecastCache = {entityId, ts: Date.now(), days}
          return days
        }
      } catch {
        if (attempt === 0) await new Promise(r => window.setTimeout(r, 400))
      }
    }

    const fallbackDays = parseForecastList(states.value[entityId]?.attributes?.forecast, unit)
    if (fallbackDays.length) {
      forecastCache = {entityId, ts: Date.now(), days: fallbackDays}
    }
    return fallbackDays
  })()

  forecastInFlight = task
  try {
    return await task
  } finally {
    if (forecastInFlight === task) forecastInFlight = null
  }
}
export const status = ref('未连接')
export const statesVisible = computed(() => status.value === '已连接' || (status.value === '重连中' && statesLoaded.value))
export const busy = ref('')
export const notice = ref('')
const feedback = createControlFeedback(()=>states.value,message=>{notice.value=message})
const lightCommands = createLightCommands(message=>{notice.value=message},feedback.send)
export const recoveryWarning = ref('')
let connection:Connection | undefined
export {home}
// Use the same device eligibility for brand discovery and the dashboard.
const deviceEntities = computed(()=>{
  const ids = new Set(devices.value.filter(d=>d.entry_type!=='service').map(d=>d.id))
  return entities.value.filter(e=>e.platform && !services.has(e.platform) && !e.disabled_by && ids.has(e.device_id))
})
const BAMBU_ACCESSORY_RE = /(?:^|[\s_-])(?:ams(?:\s*2|\s*lite|\s*ht)?|external.?spool|spool)(?:$|[\s_-\d])|耗材箱|外置料盘|料盘|供料/i
const BAMBU_PRINTER_ENTITY_RE = /(print_status|current_stage|print_progress|nozzle_temp|bed_temp|打印状态|当前阶段|打印进度|喷嘴温度|热床温度)/i

// Merge Bambu Lab accessory sub-devices (AMS / Left & Right External Spools) into their parent 3D printer card.
const printerParentMap = computed(() => {
  const byDev = new Map<string, Entity[]>()
  for (const e of deviceEntities.value) {
    if (e.platform !== 'bambu_lab') continue
    const list = byDev.get(e.device_id) ?? []
    list.push(e)
    byDev.set(e.device_id, list)
  }
  const bambuIds = new Set(byDev.keys())
  if (bambuIds.size <= 1) return new Map<string, string>()

  const devMap = new Map(devices.value.map(d => [d.id, d]))
  const hasPrinterEntity = (id: string) =>
    (byDev.get(id) ?? []).some(e => BAMBU_PRINTER_ENTITY_RE.test(`${e.entity_id} ${e.original_name || ''} ${e.name || ''}`))
  const isAccessoryMeta = (id: string) => {
    const d = devMap.get(id)
    if (!d) return false
    return BAMBU_ACCESSORY_RE.test(`${d.name_by_user || ''} ${d.name || ''} ${d.model || ''}`)
  }

  const parentOf = new Map<string, string>()

  // Pass 1: Follow HA via_device_id chain to root bambu_lab printer
  for (const id of bambuIds) {
    let cur = devMap.get(id)?.via_device_id || ''
    const seen = new Set([id])
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      const next = devMap.get(cur)?.via_device_id || ''
      if (!next || !bambuIds.has(next)) break
      cur = next
    }
    if (cur && cur !== id && bambuIds.has(cur)) parentOf.set(id, cur)
  }

  // Pass 2: Group remaining devices under the same config_entry
  const pickPrimary = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const aAcc = Number(isAccessoryMeta(a)), bAcc = Number(isAccessoryMeta(b))
      if (aAcc !== bAcc) return aAcc - bAcc
      const aCore = Number(hasPrinterEntity(a)), bCore = Number(hasPrinterEntity(b))
      if (aCore !== bCore) return bCore - aCore
      return (byDev.get(b)?.length ?? 0) - (byDev.get(a)?.length ?? 0)
    })[0]

  const byEntry = new Map<string, string[]>()
  for (const id of bambuIds) {
    if (parentOf.has(id)) continue
    const entry = devMap.get(id)?.config_entries?.[0]
    if (!entry) continue
    const list = byEntry.get(entry) ?? []
    list.push(id)
    byEntry.set(entry, list)
  }
  for (const group of byEntry.values()) {
    if (group.length <= 1) continue
    const mainId = pickPrimary(group)
    if (!mainId) continue
    for (const id of group) {
      if (id !== mainId && (isAccessoryMeta(id) || !hasPrinterEntity(id))) parentOf.set(id, mainId)
    }
  }

  // Pass 3: Fallback when via_device_id & config_entries are absent — attach orphan accessories to the matching single main printer
  const roots = [...bambuIds].filter(id => !parentOf.has(id))
  const mains = roots.filter(id => !isAccessoryMeta(id) || hasPrinterEntity(id))
  for (const id of roots) {
    if (!isAccessoryMeta(id) || hasPrinterEntity(id)) continue
    const area = devMap.get(id)?.area_id
    const sameArea = area ? mains.filter(m => devMap.get(m)?.area_id === area) : []
    const target = sameArea.length === 1 ? sameArea[0] : (mains.length === 1 ? mains[0] : undefined)
    if (target && target !== id) parentOf.set(id, target)
  }

  return parentOf
})

export const platforms = computed(()=>{
  const available = new Map<string,Set<string>>()
  const manufacturers = new Map(devices.value.map(d=>[d.id,d.manufacturer?.trim()]))
  const parents = printerParentMap.value
  for (const e of deviceEntities.value) {
    const ids = available.get(e.platform) ?? new Set<string>()
    ids.add(parents.get(e.device_id) ?? e.device_id)
    available.set(e.platform,ids)
  }
  return Array.from(available, ([id, ids])=>{
    const names = new Set(Array.from(ids,device=>manufacturers.get(device)))
    const manufacturer = names.size===1 ? [...names][0] : undefined
    return {id,name:brands[id] || manufacturer || id,count:ids.size,builtin:!!brands[id]}
  }).sort((a,b)=>Number(b.builtin)-Number(a.builtin))
})
const platformNames = computed(()=>new Map(platforms.value.map(p=>[p.id,p.name])))
export function showPlatform(id:string, enabled:boolean) {
  savePreference('platforms',enabled ? [...new Set([...extras.value,id])] : extras.value.filter(p=>p!==id))
}
// Only expose the controls registered for this hood. Read choices from live HA attributes.
function hoodChoices(domain:string, name:string, attrs:Record<string,unknown>):string[] {
  if (domain==='select' && ['工作模式','智慧风档位'].includes(name)) {
    return Array.isArray(attrs.options) ? attrs.options.filter(v=>typeof v==='string') : []
  }
  if (domain!=='number' || !['爆炒档风量','智慧风档风量','炖煮档风量'].includes(name)) return []
  const min=Number(attrs.min), max=Number(attrs.max)
  if (!Number.isInteger(min) || !Number.isInteger(max) || max<min || max-min>30 || Number(attrs.step)!==1) return []
  return Array.from({length:max-min+1},(_,i)=>String(min+i))
}
function ecovacsRange(domain:string, name:string, attrs:Record<string,unknown>) {
  if (domain!=='number' || !/(水流级别|水量|清扫次数|清洁次数|clean.?count|water)/i.test(name)) return null
  const min=Number(attrs.min), max=Number(attrs.max), step=Number(attrs.step ?? 1)
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || step<=0 || max<min) return null
  const count=Math.round((max-min)/step)
  if (count>100 || Math.abs(min+count*step-max)>1e-6) return null
  return {min, max, step, count}
}
function ecovacsChoices(domain:string, name:string, attrs:Record<string,unknown>):string[] {
  if (domain==='select' && /(自动清空频率|水流级别|水量|清扫模式|清洁模式|工作模式|work.?mode|water|活动地图|active.?map)/i.test(name)) {
    return Array.isArray(attrs.options) ? attrs.options.filter((v):v is string=>typeof v==='string') : []
  }
  const range = ecovacsRange(domain, name, attrs)
  if (!range) return []
  return Array.from({length:range.count+1},(_,i)=>String(Number((range.min+i*range.step).toFixed(4))))
}
export interface VacuumSegment { id: string, name: string, group?: string }
export const vacuumSegments = ref<Record<string, VacuumSegment[]>>({})

const ROOM_NAME_MAP: Record<string, string> = {
  kitchen: '厨房', living_room: '客厅', livingroom: '客厅', dining_room: '餐厅', diningroom: '餐厅',
  bedroom: '卧室', master_bedroom: '主卧', bathroom: '卫生间', washroom: '洗手间', restroom: '卫生间',
  study: '书房', balcony: '阳台', corridor: '走廊', hallway: '走廊', entryway: '玄关', entrance: '玄关',
  laundry: '洗衣房', storage: '储藏室', cloaks: '衣帽间', cloakroom: '衣帽间', kids_room: '儿童房',
  guest_room: '客卧', pet_room: '宠物房', fitness: '健身房', entertainment: '影音室',
  ke_ting: '客厅', can_ting: '餐厅', chu_fang: '厨房', zhu_wo: '主卧', ci_wo: '次卧',
  bei_wo: '北卧', nan_wo: '南卧', dong_wo: '东卧', xi_wo: '西卧', wo_shi: '卧室',
  er_tong_fang: '儿童房', ke_fang: '客房', shu_fang: '书房', zhu_wei: '主卫', ke_wei: '客卫',
  wei_sheng_jian: '卫生间', ce_suo: '厕所', xi_shu_qu: '洗漱区', gan_qu: '干区', shi_qu: '湿区',
  xuan_guan: '玄关', ru_hu: '入户', men_ting: '门厅', yang_tai: '阳台', nan_yang_tai: '南阳台',
  bei_yang_tai: '北阳台', sheng_huo_yang_tai: '生活阳台', zou_lang: '走廊', guo_dao: '过道',
  yi_mao_jian: '衣帽间', chu_wu_jian: '储物间', za_wu_jian: '杂物间', xi_yi_fang: '洗衣房',
  cha_shi: '茶室', lu_tai: '露台', che_ku: '车库'
}

export function translateRoomLabel(raw?: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || /^default$/i.test(trimmed)) return ''
  const slug = trimmed.toLowerCase().replace(/[\s-]+/g, '_')
  return ROOM_NAME_MAP[slug] ?? trimmed
}

export interface ResolvedVacuumRoom {
  id: string
  name: string
  rawName: string
  segmentName: string
  customName: string
  x?: number
  y?: number
  poly?: number[]
  ar?: number
}

export function vacuumMapKey(deviceId: string, mapName?: string) {
  return `${deviceId}:${(mapName || 'default').trim()}`
}

export function resolveVacuumRooms(
  deviceId: string,
  entityId: string,
  attrRooms: {name: string, id: string}[],
  mapName?: string
): ResolvedVacuumRoom[] {
  const segs = vacuumSegments.value[entityId] ?? []
  const saved = savedVacuumMaps.value[vacuumMapKey(deviceId, mapName)] ?? {}
  const segById = new Map<string, VacuumSegment>()
  for (const s of segs) {
    segById.set(s.id, s)
    const suffix = s.id.includes('_') ? s.id.split('_').pop()! : ''
    if (suffix && !segById.has(suffix)) segById.set(suffix, s)
  }
  const source = attrRooms.length
    ? attrRooms
    : segs.map(s => ({id: s.id.includes('_') ? s.id.split('_').pop()! : s.id, name: s.name}))
  const seen = new Set<string>()
  const list: ResolvedVacuumRoom[] = []
  for (const r of source) {
    if (seen.has(r.id)) continue
    seen.add(r.id)
    const seg = segById.get(r.id)
    const meta = saved[r.id]
    const customName = meta?.name?.trim() ?? ''
    const segmentName = seg?.name?.trim() ?? ''
    const label = customName || translateRoomLabel(segmentName) || translateRoomLabel(r.name) || `区域 ${r.id}`
    list.push({
      id: r.id,
      name: label,
      rawName: r.name,
      segmentName,
      customName,
      x: meta?.x,
      y: meta?.y,
      poly: meta?.poly,
      ar: meta?.ar
    })
  }
  return list
}

function vacuumRooms(raw:unknown):{name:string,id:string}[] {
  if (!raw || typeof raw!=='object') return []
  if (Array.isArray(raw)) {
    return raw.flatMap((entry,idx)=>{
      if (typeof entry==='string' || typeof entry==='number') return [{name:String(entry),id:String(entry)}]
      if (entry && typeof entry==='object') {
        const obj=entry as Record<string,unknown>
        const id=obj.id ?? obj.segment_id ?? obj.room_id ?? idx
        const name=obj.name ?? obj.label ?? obj.subtype ?? id
        return [{name:String(name),id:String(id)}]
      }
      return []
    })
  }
  const entries:{name:string,id:string}[]=[]
  for (const [k,v] of Object.entries(raw as Record<string,unknown>)) {
    if (Array.isArray(v)) {
      for (const item of v) entries.push({name:k,id:String(item)})
    } else {
      entries.push({name:k,id:String(v)})
    }
  }
  return entries
}
function vacuumSettings(attrs: Record<string,unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const fanSpeeds = Array.isArray(attrs.fan_speed_list)
    ? attrs.fan_speed_list.filter((v):v is string=>typeof v==='string') : []
  const fanSpeed = typeof attrs.fan_speed === 'string' ? attrs.fan_speed : null
  const rooms = vacuumRooms(attrs.rooms ?? attrs.segments)
  const attrKeys = Object.keys(attrs).filter(k=>!/token|secret|key|picture|password/i.test(k))
  return {
    features,
    start: !!(features & 8192),
    pause: !!(features & 4),
    stop: !!(features & 8),
    returnHome: !!(features & 16),
    sendCommand: !!(features & 256),
    locate: !!(features & 512),
    cleanArea: !!(features & 16384),
    fanSpeeds: (features & 32) && fanSpeeds.length ? fanSpeeds : [],
    fanSpeed,
    rooms,
    attrKeys
  }
}
function extractEventDetails(attrs?: Record<string,unknown>): string {
  if (!attrs) return ''
  const skip = new Set(['friendly_name','event_types','event_type','device_class','icon','restored','supported_features','attribution','entity_picture'])
  const parts: string[] = []
  for (const [k, v] of Object.entries(attrs)) {
    if (skip.has(k) || /token|secret|password|passwd|access/i.test(k)) continue
    if (v === null || v === undefined || v === '') continue
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      const valStr = typeof v === 'boolean' ? (v ? '是' : '否') : String(v)
      if (!valStr.trim()) continue
      parts.push(`${k}: ${valStr}`)
    }
  }
  return parts.join(' · ')
}

export type ApplianceType =
  | 'kettle' | 'cooker' | 'fridge' | 'water_heater' | 'washer' | 'dryer'
  | 'hood' | 'climate' | 'fan' | 'humidifier' | 'cover' | 'media'

const UNSAFE_CONTROL = UNSAFE_CONTROL_RE
const SAFE_APPLIANCE_BUTTON = /(开始|启动|暂停|继续|停止|取消|烧水|加热|保温|烹饪|煮饭|烘干|洗涤|脱水|清空|集尘|一键|除菌|杀菌|净化|换气|速冷|速冻|start|pause|stop|cancel|boil|cook|warm)/i

function detectApplianceType(platform: string, kind: string | undefined, name: string, entries: Entity[]): ApplianceType | null {
  // 美的设备先只读，避免将炸锅交给米家电饭煲的控制面板。
  if (mideaPlatforms.has(platform)) return null
  if (!['xiaomi_home', 'haier'].includes(platform) && !entries.some(e => /^(climate|water_heater|fan|humidifier|cover|media_player)\./.test(e.entity_id))) {
    return null
  }
  const hasDomain = (d: string) => entries.some(e => e.entity_id.startsWith(d + '.'))
  if (hasDomain('water_heater') || kind === 'waterheater' || /热水器/.test(name)) return 'water_heater'
  if (kind === 'fridge' || /冰箱/.test(name)) return 'fridge'
  if (kind === 'washer' || /洗衣机|洗烘/.test(name)) return 'washer'
  if (kind === 'dryer' || /干衣机|烘干机/.test(name)) return 'dryer'
  if (kind === 'hood' || /油烟机|烟机/.test(name)) return 'hood'
  if (['kettle', 'waterdispenser', 'waterpurifier'].includes(kind ?? '') || /水壶|烧水|饮水|茶吧|净水/.test(name)) return 'kettle'
  if (['cooker', 'induction', 'oven', 'microwave', 'fryer'].includes(kind ?? '') || /电饭|饭煲|饭锅|压力锅|电炖|炖锅|炸锅|微波|烤箱|电磁炉|蒸箱/.test(name)) return 'cooker'
  if (hasDomain('cover') || ['curtain', 'airer'].includes(kind ?? '') || /窗帘|晾衣/.test(name)) return 'cover'
  if (hasDomain('humidifier') || ['humidifier', 'dehumidifier'].includes(kind ?? '') || /加湿|除湿/.test(name)) return 'humidifier'
  if (hasDomain('climate') || ['aircondition', 'heater', 'bathheater'].includes(kind ?? '') || /空调|浴霸|取暖|暖风|地暖/.test(name)) return 'climate'
  if (hasDomain('fan') || ['fan', 'airp', 'airfresh'].includes(kind ?? '') || /风扇|落地扇|循环扇|净化|新风/.test(name)) return 'fan'
  if (hasDomain('media_player') || ['tv', 'speaker'].includes(kind ?? '') || /电视|音箱|小爱/.test(name)) return 'media'
  return null
}

function applianceRange(domain: string, attrs: Record<string, unknown>) {
  if (domain !== 'number') return null
  const min = Number(attrs.min), max = Number(attrs.max), step = Number(attrs.step ?? 1)
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) || step <= 0 || max <= min) return null
  const count = Math.round((max - min) / step)
  if (count > MAX_SAFE_NUMBER_STEPS) return null
  const unit = typeof attrs.unit_of_measurement === 'string' ? attrs.unit_of_measurement : ''
  return {min, max, step, count, unit}
}

function climateSettings(stateVal: string, attrs: Record<string, unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const hvacModes = Array.isArray(attrs.hvac_modes) ? attrs.hvac_modes.filter((v): v is string => typeof v === 'string') : []
  const presetModes = Array.isArray(attrs.preset_modes) ? attrs.preset_modes.filter((v): v is string => typeof v === 'string') : []
  const fanModes = Array.isArray(attrs.fan_modes) ? attrs.fan_modes.filter((v): v is string => typeof v === 'string') : []
  const swingModes = Array.isArray(attrs.swing_modes) ? attrs.swing_modes.filter((v): v is string => typeof v === 'string') : []
  const currentTemp = typeof attrs.current_temperature === 'number' ? attrs.current_temperature : null
  const targetTemp = typeof attrs.temperature === 'number' ? attrs.temperature : null
  const minTemp = typeof attrs.min_temp === 'number' ? attrs.min_temp : 16
  const maxTemp = typeof attrs.max_temp === 'number' ? attrs.max_temp : 30
  const step = typeof attrs.target_temp_step === 'number' && attrs.target_temp_step > 0 ? attrs.target_temp_step : 1
  return {
    hvacMode: stateVal,
    hvacModes,
    presetMode: typeof attrs.preset_mode === 'string' ? attrs.preset_mode : null,
    presetModes: ((features & 16) || presetModes.length) ? presetModes : [],
    currentTemp,
    targetTemp,
    minTemp,
    maxTemp,
    step,
    fanMode: typeof attrs.fan_mode === 'string' ? attrs.fan_mode : null,
    fanModes: ((features & 8) || fanModes.length) ? fanModes : [],
    swingMode: typeof attrs.swing_mode === 'string' ? attrs.swing_mode : null,
    swingModes: ((features & 32) || swingModes.length) ? swingModes : [],
    canTargetTemp: !!(features & 1) && maxTemp > minTemp,
    canTurnOn: !!(features & 256) || hvacModes.some(m => m !== 'off'),
    canTurnOff: !!(features & 128) || hvacModes.includes('off')
  }
}

function waterHeaterSettings(stateVal: string, attrs: Record<string, unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const modes = Array.isArray(attrs.operation_list) ? attrs.operation_list.filter((v): v is string => typeof v === 'string') : []
  const currentTemp = typeof attrs.current_temperature === 'number' ? attrs.current_temperature : null
  const targetTemp = typeof attrs.temperature === 'number' ? attrs.temperature : null
  const minTemp = typeof attrs.min_temp === 'number' ? attrs.min_temp : 30
  const maxTemp = typeof attrs.max_temp === 'number' ? attrs.max_temp : 75
  return {
    mode: stateVal,
    modes: (features & 2) && modes.length ? modes : [],
    currentTemp,
    targetTemp,
    minTemp,
    maxTemp,
    canTargetTemp: !!(features & 1) && maxTemp > minTemp,
    canPower: !!(features & 8) || modes.includes('off')
  }
}

function fanSettings(stateVal: string, attrs: Record<string, unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const presetModes = Array.isArray(attrs.preset_modes) ? attrs.preset_modes.filter((v): v is string => typeof v === 'string') : []
  const percentage = typeof attrs.percentage === 'number' ? attrs.percentage : null
  const step = typeof attrs.percentage_step === 'number' && attrs.percentage_step > 0 ? attrs.percentage_step : 1
  return {
    on: stateVal === 'on',
    percentage,
    step,
    oscillating: typeof attrs.oscillating === 'boolean' ? attrs.oscillating : null,
    presetMode: typeof attrs.preset_mode === 'string' ? attrs.preset_mode : null,
    presetModes: (features & 8) && presetModes.length ? presetModes : [],
    canSpeed: !!(features & 1),
    canOscillate: !!(features & 2)
  }
}

function humidifierSettings(stateVal: string, attrs: Record<string, unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const modes = Array.isArray(attrs.available_modes) ? attrs.available_modes.filter((v): v is string => typeof v === 'string') : []
  const currentHumidity = typeof attrs.current_humidity === 'number' ? attrs.current_humidity : null
  const targetHumidity = typeof attrs.humidity === 'number' ? attrs.humidity : null
  const minHumidity = typeof attrs.min_humidity === 'number' ? attrs.min_humidity : 30
  const maxHumidity = typeof attrs.max_humidity === 'number' ? attrs.max_humidity : 80
  return {
    on: stateVal === 'on',
    currentHumidity,
    targetHumidity,
    minHumidity,
    maxHumidity,
    mode: typeof attrs.mode === 'string' ? attrs.mode : null,
    modes: (features & 1) && modes.length ? modes : []
  }
}

function coverSettings(stateVal: string, attrs: Record<string, unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const position = typeof attrs.current_position === 'number' ? attrs.current_position : null
  return {
    state: stateVal,
    position,
    canOpen: !!(features & 1),
    canClose: !!(features & 2),
    canPosition: !!(features & 4),
    canStop: !!(features & 8)
  }
}

function mediaSettings(stateVal: string, attrs: Record<string, unknown>) {
  const features = typeof attrs.supported_features === 'number' ? attrs.supported_features : 0
  const volume = typeof attrs.volume_level === 'number' ? Math.round(attrs.volume_level * 100) : null
  const muted = typeof attrs.is_volume_muted === 'boolean' ? attrs.is_volume_muted : null
  const title = typeof attrs.media_title === 'string' ? attrs.media_title : ''
  const sourceList = Array.isArray(attrs.source_list)
    ? attrs.source_list.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : []
  const source = typeof attrs.source === 'string' && attrs.source.trim() ? attrs.source : null
  return {
    state: stateVal,
    volume,
    muted,
    title,
    source,
    sourceList,
    canPause: !!(features & 1),
    canVolume: !!(features & 4),
    canMute: !!(features & 8),
    canPrev: !!(features & 16),
    canNext: !!(features & 32),
    canTurnOn: !!(features & 128),
    canTurnOff: !!(features & 256),
    canSelectSource: !!(features & 2048) && sourceList.length > 0,
    canPlay: !!(features & 16384)
  }
}

function formatNumberDisplay(value:string, unit:string) {
  if (!/^-?\d+\.\d{3,}$/.test(value)) return value + unit
  return Number(Number(value).toFixed(1)) + unit
}
function rgbToHs(rgb: unknown): [number, number] | null {
  if (!Array.isArray(rgb) || rgb.length < 3) return null
  const r = Number(rgb[0]) / 255, g = Number(rgb[1]) / 255, b = Number(rgb[2]) / 255
  if (![r, g, b].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return null
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  const s = max === 0 ? 0 : (d / max) * 100
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60
    else if (max === g) h = ((b - r) / d + 2) * 60
    else h = ((r - g) / d + 4) * 60
  }
  return [Math.round(h) % 360, Math.round(s)]
}

function lightSettings(attrs: Record<string,unknown>) {
  const modes = Array.isArray(attrs.supported_color_modes) ? attrs.supported_color_modes : []
  const dimmable = modes.some(mode => ['brightness','color_temp','hs','xy','rgb','rgbw','rgbww','white'].includes(mode))
  const color = modes.some(mode => ['hs','xy','rgb','rgbw','rgbww'].includes(mode))
  const min = Number(attrs.min_color_temp_kelvin)
  const max = Number(attrs.max_color_temp_kelvin)
  const kelvin = Number(attrs.color_temp_kelvin)
  const level = attrs.brightness
  const rawHs = Array.isArray(attrs.hs_color) && attrs.hs_color.length >= 2
    ? [Number(attrs.hs_color[0]), Number(attrs.hs_color[1])] as const
    : null
  const hs: [number, number] | null = rawHs && Number.isFinite(rawHs[0]) && Number.isFinite(rawHs[1])
    ? [((Math.round(rawHs[0]) % 360) + 360) % 360, Math.max(0, Math.min(100, Math.round(rawHs[1])))]
    : rgbToHs(attrs.rgb_color)
  const effects = Array.isArray(attrs.effect_list)
    ? attrs.effect_list.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : []
  const effect = typeof attrs.effect === 'string' && attrs.effect.trim() ? attrs.effect : null
  return {
    dimmable,
    color,
    hs,
    effects,
    effect,
    percent: typeof level === 'number' && level > 0 && level <= 255 ? Math.max(1,Math.round(level*100/255)) : null,
    temperature: modes.includes('color_temp') && Number.isInteger(min) && Number.isInteger(max) && min>0 && min<max
      ? {min,max,value:kelvin>=min && kelvin<=max ? kelvin : null} : null
  }
}

const entitiesByDevice = computed(()=>{
  const map = new Map<string, Entity[]>()
  const parents = printerParentMap.value
  for (const e of deviceEntities.value) {
    if (!brands[e.platform] && !extras.value.includes(e.platform)) continue
    const targetId = parents.get(e.device_id) ?? e.device_id
    const list = map.get(targetId) ?? []
    list.push(e)
    map.set(targetId,list)
  }
  return map
})

const deviceById = computed(() =>
  new Map(devices.value.map(d => [d.id, d]))
)

function parseSpoolMeta(stateVal: string, attrs?: Record<string, unknown>) {
  if (!attrs) return undefined
  const hasSpoolAttr = 'color' in attrs || 'remain' in attrs || 'empty' in attrs || 'tray_weight' in attrs || 'tray_uuid' in attrs
  if (!hasSpoolAttr) return undefined
  const rawColor = typeof attrs.color === 'string' ? attrs.color.trim() : ''
  const hex = rawColor.replace(/^#/, '')
  const isUnsetColor = /^0{8}$/.test(hex)
  const isTransparent = !isUnsetColor && hex.length === 8 && hex.slice(6, 8) === '00'
  const color = !isUnsetColor && !isTransparent && /^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex) ? '#' + hex.slice(0, 6) : undefined
  const remainRaw = typeof attrs.remain === 'number' ? attrs.remain : Number.parseFloat(String(attrs.remain ?? ''))
  const remain = Number.isFinite(remainRaw) && remainRaw >= 0 && remainRaw <= 100 ? Math.round(remainRaw) : null
  const empty = attrs.empty === true || /^(empty|none|空)$/i.test(stateVal.trim())
  const typeStr = typeof attrs.type === 'string' && attrs.type.trim() ? attrs.type.trim() : ''
  const nameStr = typeof attrs.name === 'string' && attrs.name.trim() ? attrs.name.trim() : ''
  const colorNameStr = typeof attrs.color_name === 'string' && attrs.color_name.trim() ? attrs.color_name.trim() : ''
  const unknown = !empty && (attrs.unknown === true || typeStr === '?' || (!typeStr && stateVal.trim() === '?'))
  const material = empty
    ? ''
    : unknown
      ? '未识别'
      : (typeStr || (!/^(unknown|unavailable|empty|none|\?)$/i.test(stateVal.trim()) ? stateVal.trim() : ''))
  return {
    material,
    name: empty || unknown ? '' : nameStr,
    color: empty || unknown ? undefined : color,
    colorName: empty || unknown ? undefined : (colorNameStr || undefined),
    transparent: !empty && !unknown && isTransparent ? true : undefined,
    remain: empty ? null : remain,
    inExtruder: typeof attrs.in_extruder === 'boolean' ? attrs.in_extruder : undefined,
    active: attrs.active === true,
    empty,
    unknown: unknown ? true : undefined
  }
}

// Match the relay and its mode by channel name, preserving both physical position and Mijia/HA custom key name.
const rockerOrder=['按键','左键','中键','右键']
const genericChannelRe=/^(?:左键|中键|右键|按键)(?:[-_\s]*(?:开关|按键))?$|^开关$/
const nonLightRockerRe=/(排风|排气|换气|浴霸|风扇|暖风|吹风|热水器|插座|窗帘|晾衣|新风|空调|地暖|水泵|门禁|电机|净化|加湿)/

export function lampDisplayName(
  card:{name:string, room:string, items:{light:unknown}[]},
  item:{name:string, rocker?:{label:string, title?:string}}
){
  if(item.rocker){
    if(item.rocker.title) return item.rocker.title
    const shortRoom=card.room.replace(/^\S+\s+/,'') || card.room
    return item.rocker.label==='按键' ? `${shortRoom}灯` : `${shortRoom}${item.rocker.label}`
  }
  return card.items.filter(i=>i.light).length===1 ? card.name : item.name
}

function cleanKeyTitle(raw:string, pos:string){
  const s=raw.replace(/^[-·\s]+|[-·\s]+$/g,'').trim()
  if(!s || s===pos || genericChannelRe.test(s)) return undefined
  return s
}

function wallKeys(entries:Entity[], deviceName:string, snapshot:HassEntities){
  const keys=new Map<string,{label:string,title?:string,mode:string,room?:string}>()
  const modes=new Map<string,string>()
  const friendly=(e:Entity)=>(snapshot[e.entity_id]?.attributes.friendly_name || e.original_name || '').trim()
  const orig=(e:Entity)=>(e.original_name || '').trim()
  const putMode=(channel:string, stateVal:string)=>{
    if(!channel) return
    modes.set(channel,modes.has(channel)?'':stateVal)
  }
  for(const e of entries){
    if(e.platform!=='xiaomi_home' || !/^(select|sensor)\./.test(e.entity_id)) continue
    const val=snapshot[e.entity_id]?.state ?? ''
    const fMatch=friendly(e).match(/^(.+)\s+模式$/)
    if(fMatch) putMode('f:'+fMatch[1]!.trim(),val)
    const oMatch=orig(e).match(/^(.+)\s+模式$/)
    if(oMatch) putMode('o:'+oMatch[1]!.trim(),val)
  }
  for(const e of entries){
    if(e.platform!=='xiaomi_home' || !e.entity_id.startsWith('switch.')) continue
    const oStr=orig(e)
    const fStr=friendly(e)
    const oMatch=oStr.match(/^(.+?)\s+(左键|中键|右键|按键)$/)
    const fMatch=fStr.match(/^(.+?)\s+(左键|中键|右键|按键)$/)
    const match=oMatch && !oMatch[1]!.includes('*') ? oMatch : (fMatch && !fMatch[1]!.includes('*') ? fMatch : null)
    if(!match) continue
    const pos=match[2]!
    const mode=(oMatch ? modes.get('o:'+oMatch[1]!.trim()) : undefined)
      ?? (fMatch ? modes.get('f:'+fMatch[1]!.trim()) : undefined)
      ?? ''
    let title:string|undefined
    if(e.name?.trim()){
      const stripped=e.name.trim().replace(/\s+(左键|中键|右键|按键)$/,'').trim()
      title=cleanKeyTitle(stripped,pos)
    }
    if(!title && oMatch) title=cleanKeyTitle(oMatch[1]!,pos)
    if(!title && fMatch){
      let ch=fMatch[1]!.trim()
      if(deviceName && ch.startsWith(deviceName)) ch=ch.slice(deviceName.length).trim()
      title=cleanKeyTitle(ch,pos)
    }
    keys.set(e.entity_id,{
      label:pos,
      title,
      mode,
      room:areas.value.find(a=>a.area_id===e.area_id)?.name
    })
  }
  return keys
}

const cardReaders = computed(()=>devices.value.flatMap(device=>{
  if (printerParentMap.value.has(device.id)) return []
  const entries = entitiesByDevice.value.get(device.id)
  if (!entries?.length) return []
  const ids=entries.map(e=>e.entity_id)
  if (ids.some(id=>/^(binary_sensor|vacuum)\./.test(id))) ids.push('sensor.qiguang_presence_guard')
  const subset=deviceStates(ids,()=>states.value)
  return [computed(()=>buildDeviceCard(device,entries,subset.value))]
}))
export const cards = computed(()=>cardReaders.value.flatMap(reader=>reader.value))

function buildDeviceCard(device:Device, entries:Entity[], snapshot:HassEntities) {
  const first = entries.find(e=>brands[e.platform]) ?? entries[0]
  if (!first) return []
  // Switch entities can also be lock settings and alarm controls.
  const kind = device.model?.split('.')[1]
  const deviceLabel = device.name_by_user || device.name || device.model || '未命名设备'
  const wall=first.platform==='xiaomi_home' && kind==='switch'
  const hasOutletSwitch=entries.some(e=>e.entity_id.startsWith('switch.') && snapshot[e.entity_id]?.attributes.device_class==='outlet')
  const hasHigherDomain=entries.some(e=>/^(climate|water_heater|fan|humidifier|cover|media_player|vacuum|lock)\./.test(e.entity_id))
  const isPlug=!wall && !hasHigherDomain && (
    kind==='plug' ||
    hasOutletSwitch ||
    (/插座|插排|插线板|排插|smart\s*plug/i.test(deviceLabel) && entries.some(e=>e.entity_id.startsWith('switch.')))
  )
  const keys=wall ? wallKeys(entries, deviceLabel, snapshot) : undefined
  const isLockCandidate=!isPlug && !wall && (
    kind==='lock' ||
    entries.some(e=>e.entity_id.startsWith('lock.')) ||
    /门锁|智能锁/.test(deviceLabel)
  )
  const isPresenceCandidate=!isPlug && !wall && !isLockCandidate && !hasHigherDomain && (
    /人在传感器/.test(deviceLabel) ||
    entries.some(e=>e.entity_id.startsWith('binary_sensor.') && (
      (e.original_name || '').endsWith('有人无人状态') ||
      ['occupancy', 'presence'].includes(String(snapshot[e.entity_id]?.attributes.device_class || ''))
    ))
  )
  const isGateway=!isPlug && !wall && !isLockCandidate && !isPresenceCandidate && !hasHigherDomain && (
    kind==='gateway' || /网关|中枢/.test(deviceLabel)
  )
  const hasVacuumDomain=entries.some(e=>e.entity_id.startsWith('vacuum.'))
  const isBathHeater=!isPlug && !wall && !isLockCandidate && !isPresenceCandidate && !isGateway && !hasVacuumDomain && first.platform!=='ecovacs' && (
    kind==='bhf_light' || kind==='bathheater' || /浴霸/.test(deviceLabel)
  )
  const applianceType = !isPlug && !wall && !isLockCandidate && !isPresenceCandidate && !isGateway && !hasVacuumDomain && first.platform!=='ecovacs' && kind!=='light'
    ? detectApplianceType(first.platform, kind, deviceLabel, entries)
    : null
  const controls: Record<string,string[]> = {
    light:['light'],
    fan:['fan'], airp:['fan'], humidifier:['humidifier'], bhf_light:['light']
  }
  const allowed = first.platform === 'xiaomi_home' && kind ? controls[kind] : []
  const items = entries.map(e => {
    const state = snapshot[e.entity_id]
    const domain = e.entity_id.split('.')[0]!
    const pending = lightCommands.pending.get(e.entity_id)
    const value = pending?.power ?? state?.state ?? 'unavailable'
    const hood = e.platform==='haier' && device.model==='CXW-358-C5K90BGUD'
    const field = e.original_name || ''
    const displayName = (state?.attributes.friendly_name || field || e.entity_id).trim()
    const safeApplianceEntity = !!applianceType && !mideaPlatforms.has(e.platform) && !UNSAFE_CONTROL.test(displayName) && !UNSAFE_CONTROL.test(field) && !UNSAFE_CONTROL.test(e.entity_id) && !isEntityReadonlyQuirk(e.entity_id, displayName, device.model || '')
    const safePlugEntity = isPlug && !mideaPlatforms.has(e.platform) && !UNSAFE_CONTROL.test(displayName) && !UNSAFE_CONTROL.test(field) && !UNSAFE_CONTROL.test(e.entity_id) && !isEntityReadonlyQuirk(e.entity_id, displayName, device.model || '')
    const hoodSwitch = hood && domain==='switch' && ['开关机状态','照明状态'].includes(field)
    const applianceSwitch = safeApplianceEntity && !hood && domain==='switch'
    const applianceLight = safeApplianceEntity && domain==='light' && kind!=='light' && kind!=='bhf_light'
    const plugSwitch = safePlugEntity && domain==='switch'
    const plugIndicator = safePlugEntity && domain==='light' && /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(displayName || field || e.entity_id)
    const applianceButton = safeApplianceEntity && domain==='button' && (SAFE_APPLIANCE_BUTTON.test(displayName) || SAFE_APPLIANCE_BUTTON.test(field))
    const ecovacs = e.platform==='ecovacs'
    const ecovacsSwitch = ecovacs && domain==='switch' && /(Auto-empty|自动清空|自动集尘)$/i.test(displayName)
    const ecovacsButton = ecovacs && domain==='button' && /(清空垃圾桶|集尘)$/.test(displayName)
    const gatewayIndicator = isGateway && !UNSAFE_CONTROL.test(displayName) && !UNSAFE_CONTROL.test(field) &&
      (domain==='switch' || domain==='light') &&
      /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(displayName || field || e.entity_id)
    const gatewayIndicatorSelect = isGateway && !UNSAFE_CONTROL.test(displayName) && !UNSAFE_CONTROL.test(field) &&
      domain==='select' && /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(displayName || field || e.entity_id)
    const printerPart = printerRole(e.platform, e.entity_id, e.translation_key || '', field || displayName, state?.attributes.qiguang_role)
    const appRange = (safeApplianceEntity || safePlugEntity) && state && value!=='unavailable' ? applianceRange(domain, state.attributes) : null
    const ecoRange = ecovacs && state && value!=='unavailable' ? ecovacsRange(domain,displayName,state.attributes) : null
    const numRange = ecoRange
      ? {min:ecoRange.min, max:ecoRange.max, step:ecoRange.step, unit: typeof state?.attributes.unit_of_measurement === 'string' ? state.attributes.unit_of_measurement : ''}
      : appRange
        ? {min:appRange.min, max:appRange.max, step:appRange.step, unit:appRange.unit}
        : null
    const choices = state && value!=='unavailable'
      ? (hood
          ? hoodChoices(domain,field,state.attributes)
          : ecovacs
            ? ecovacsChoices(domain,displayName,state.attributes)
            : (gatewayIndicatorSelect || printerPart === 'speed')
              ? (Array.isArray(state.attributes.options)
                  ? state.attributes.options.filter((v):v is string=>typeof v==='string')
                  : [])
            : (safeApplianceEntity || safePlugEntity)
              ? (domain==='select' && Array.isArray(state.attributes.options)
                  ? state.attributes.options.filter((v):v is string=>typeof v==='string')
                  : appRange && appRange.count<=100
                    ? Array.from({length:appRange.count+1},(_,i)=>String(Number((appRange.min+i*appRange.step).toFixed(4))))
                    : [])
              : [])
      : []
    const label:Record<string,string> = {on:'开启',off:'关闭',unavailable:'不可用',unknown:'未知'}
    if(domain==='vacuum') {
      Object.assign(label,{docked:'已停靠',cleaning:'清扫中',returning:'回充中',idle:'空闲',paused:'已暂停',error:'故障'})
    }
    if(ecovacs && domain==='sensor' && /站点状态|基站状态/.test(displayName)) {
      Object.assign(label,{
        idle:'空闲',emptying:'集尘中',washing:'洗拖布中',drying:'烘干中',returning:'回充中',cleaning:'清洁中',
        emptying_dustbin:'自动集尘',washing_mop:'洗拖布中',drying_mop:'烘干拖布'
      })
    }
    if(domain==='climate') {
      Object.assign(label,{cool:'制冷',heat:'制热',heat_cool:'自动恒温',auto:'自动',dry:'除湿',fan_only:'送风',off:'已关闭'})
    }
    if(domain==='water_heater') {
      Object.assign(label,{eco:'节能',electric:'电加热',performance:'速热',high_demand:'增容',heat_pump:'热泵',gas:'燃气',off:'已关闭',on:'运行中'})
    }
    if(domain==='cover') {
      Object.assign(label,{open:'已打开',closed:'已关闭',opening:'正在打开',closing:'正在关闭'})
    }
    if(domain==='media_player') {
      Object.assign(label,{playing:'播放中',paused:'已暂停',idle:'空闲',standby:'待机',buffering:'缓冲中',off:'已关机',on:'已开启'})
    }
    const PLUG_AUX = /(保护|充满|断电|倒计时|延时|循环|勿扰|提醒|限制|指示灯|灯光|夜灯|童锁|物理锁|child|lock|led|indicator|countdown|timer|protect)/i
    const plugPower=isPlug && domain==='switch' && safePlugEntity && (
      e.platform==='xiaomi_home'
        ? [field,state?.attributes.friendly_name].some(name=>name && !name.includes('*') && (
            /(?:^|\s)开关\s+开关(?:状态)?$/.test(name.trim()) ||
            /(?:^|\s)(?:插孔|孔位|分控|通道|路|usb|socket|outlet)[\s\d一二三四五六]*开关(?:状态)?$/i.test(name.trim())
          ))
        : (state?.attributes.device_class==='outlet' || !PLUG_AUX.test(field + ' ' + displayName))
    )
    const presence=domain==='binary_sensor' && (
      (e.platform==='xiaomi_home' && [field,state?.attributes.friendly_name].some(name=>name?.trim().endsWith('有人无人状态'))) ||
      (isPresenceCandidate && ['occupancy', 'presence'].includes(String(state?.attributes.device_class || '')))
    )
    const rocker=keys?.get(e.entity_id)
    const wired=rocker && ['有线和无线开关','有线开关','普通开关'].includes(rocker.mode)
    const wiredLight=!!wired && !nonLightRockerRe.test(rocker?.title || '')
    const unit = state?.attributes.unit_of_measurement || ''
    const imagePicture = ecovacs && domain==='image' && typeof state?.attributes.entity_picture==='string' && state.attributes.entity_picture.startsWith('/')
      ? state.attributes.entity_picture : undefined
    const eventType = domain==='event' && typeof state?.attributes.event_type==='string' ? state.attributes.event_type : undefined
    const eventDetails = domain==='event' ? extractEventDetails(state?.attributes as Record<string,unknown> | undefined) : ''
    const lastChanged = typeof state?.last_changed==='string' ? state.last_changed : undefined
    const AUX_SWITCH = /(指示灯|灯光|氛围|夜灯|屏幕|屏显|显示|提示音|蜂鸣|声音|童锁|儿童锁|干燥|风干|除菌|杀菌|uv|紫外|负离子|离子|照明|换气|定时|预约|睡眠|自动|过热|防干烧|保温|辅热|电辅热|摆风|摇头|扫风|清空|集尘)/i
    const isPowerSwitch = (hoodSwitch || applianceSwitch) &&
      !AUX_SWITCH.test(field || displayName) &&
      /(开关机|电源|总开关|开机|开关状态|(?:^|\s)(?:主|主机|设备|加湿器|净化器|空气净化器|风扇|电风扇|空调|热水器|油烟机|洗衣机|干衣机|电水壶|水壶|电饭煲|电饭锅|电视|音箱)?开关$)/.test((field || displayName).trim())
    const standardLamp = e.platform !== 'bambu_lab' && domain==='light' && (
      e.platform==='xiaomi_home'
        ? (kind==='light' || kind==='bhf_light')
        : (!isPlug && !isGateway && !isLockCandidate && !applianceType && !hasVacuumDomain && !/(指示灯|状态灯|indicator|led)/i.test(displayName || field))
    )
    const accessory = e.device_id !== device.id ? deviceById.value.get(e.device_id) : undefined
    return {
      printerPart, plugPower, presence, rocker, imagePicture, eventType, eventDetails, lastChanged,
      subDevice: accessory?.name_by_user || accessory?.name || accessory?.model || undefined,
      subDeviceModel: accessory?.model,
      spool: e.platform === 'bambu_lab' && domain === 'sensor' ? parseSpoolMeta(value, state?.attributes as Record<string, unknown> | undefined) : undefined,
      range: numRange,
      pressable: (ecovacsButton || applianceButton) && value!=='unavailable',
      vacuum: domain==='vacuum' ? vacuumSettings(state?.attributes ?? {}) : null,
      climate: safeApplianceEntity && domain==='climate' && state ? climateSettings(value, state.attributes) : null,
      waterHeater: safeApplianceEntity && domain==='water_heater' && state ? waterHeaterSettings(value, state.attributes) : null,
      fan: (safeApplianceEntity || (e.platform==='xiaomi_home' && ['fan','airp'].includes(kind ?? ''))) && domain==='fan' && state ? fanSettings(value, state.attributes) : null,
      humidifier: (safeApplianceEntity || (e.platform==='xiaomi_home' && kind==='humidifier')) && domain==='humidifier' && state ? humidifierSettings(value, state.attributes) : null,
      cover: safeApplianceEntity && domain==='cover' && state ? coverSettings(value, state.attributes) : null,
      media: safeApplianceEntity && domain==='media_player' && state ? mediaSettings(value, state.attributes) : null,
      battery:state?.attributes.device_class==='battery' && domain==='sensor',
      deviceClass:typeof state?.attributes.device_class==='string' ? state.attributes.device_class : '',
      unit:typeof unit==='string' ? unit : '',
      id:e.entity_id, switching:!!pending?.power, powerBusy:!!(pending?.power || pending?.sending),
      choices,
      priority: isPowerSwitch ? 5
        : (hoodSwitch ? (field==='开关机状态'?4:field==='照明状态'?3:2)
          : (applianceSwitch || ecovacsSwitch) ? 2
          : (choices.length || numRange) ? 1 : 0),
      name:state?.attributes.friendly_name || e.entity_id,
      light: standardLamp
        ? lightSettings({...state?.attributes,...pending?.settings})
        : wiredLight ? lightSettings({}) : null,
      value,
      display:domain === 'binary_sensor' && ['on','off'].includes(value)
        ? (mideaPlatforms.has(e.platform) && state?.attributes.device_class==='connectivity'
            ? (value==='on'?'在线':'离线')
            : presence ? (value==='on'?'有人':'无人') : (value==='on'?'是':'否'))
        : domain === 'lock' && ['locked','unlocked','locking','unlocking','jammed'].includes(value)
          ? ({locked:'已上锁',unlocked:'未上锁',locking:'上锁中',unlocking:'开锁中',jammed:'锁体卡阻'}[value] ?? value)
          : label[value] ?? formatNumberDisplay(value, unit),
      toggle: (wall ? !!wired : hoodSwitch || applianceSwitch || applianceLight || plugSwitch || plugIndicator || ecovacsSwitch || gatewayIndicator || standardLamp || (e.platform==='xiaomi_home' && !!allowed?.includes(domain))) && ['on','off'].includes(value)
    }
  })
  items.sort((a,b)=>b.priority-a.priority || Number(b.toggle)-Number(a.toggle))
  const mains=items.filter(i=>i.plugPower)
  const plug=mains.length===1 ? mains[0] : undefined
  const plugOutlets=mains
  const occupancy=items.find(i=>i.presence)
  const isPresence=!!occupancy || (first.platform==='xiaomi_home' &&
    [device.name,device.name_by_user].some(name=>name?.includes('人在传感器')))
  const conflicts=snapshot['sensor.qiguang_presence_guard']?.attributes.conflicts
  const disputed=occupancy && conflicts?.[occupancy.id]===occupancy.value
  const presence=isPresence ? (!statesVisible.value ? '未知' : disputed ? '待核实' : occupancy?.display ?? '未知') : undefined
  const rockers=items.filter(i=>i.rocker).sort((a,b)=>rockerOrder.indexOf(a.rocker!.label)-rockerOrder.indexOf(b.rocker!.label))
  const hasLamp=items.some(i=>i.light)
  const isLamp=!rockers.length && hasLamp
  const vacuumItem=items.find(i=>i.vacuum)
  const review = vacuumItem && snapshot['sensor.qiguang_presence_guard']?.attributes.vacuum_flags?.[vacuumItem.id]
  const vacuumDisputed = !!vacuumItem && review?.state === vacuumItem.value &&
    ['cleaning','returning'].includes(vacuumItem.value)
  if (vacuumDisputed) vacuumItem.display = '状态待核实'
  const isLock=!isPlug && !isLamp && !isPresence && !rockers.length && !vacuumItem && (
    kind==='lock' ||
    items.some(i=>i.id.startsWith('lock.')) ||
    [device.name,device.name_by_user].some(n=>!!n && /门锁|智能锁/.test(n))
  )
  const disabledEntities=vacuumItem
    ? entities.value.filter(e=>e.device_id===device.id && !!e.disabled_by).map(e=>({
      id:e.entity_id,
      name:e.original_name || e.entity_id
    }))
    : []
  const isWirelessSwitch=!isPlug && !isLamp && !isPresence && !rockers.length && !isLock && !vacuumItem && !hasHigherDomain && (
    ['remote','sensor_switch'].includes(kind ?? '') ||
    items.some(i=>i.name.includes('开关传感器')) ||
    [device.name,device.name_by_user].some(name=>name?.includes('无线开关'))
  )
  const isAppliance = !!applianceType && !isPlug && !isLamp && !isPresence && !rockers.length && !isLock && !isWirelessSwitch && !vacuumItem
  const isThermometer = first.platform!=='bambu_lab' && !isPlug && !isLamp && !isPresence && !rockers.length && !isLock && !isWirelessSwitch && !vacuumItem && !isGateway && !isAppliance && (
    kind==='sensor_ht' ||
    /温湿度|温度计|湿度计/.test(deviceLabel) ||
    (items.some(i=>i.id.startsWith('sensor.') && (i.deviceClass==='temperature' || /温度/.test(i.name))) &&
      items.some(i=>i.id.startsWith('sensor.') && (i.deviceClass==='humidity' || /湿度/.test(i.name))))
  )
  const isGasGuard = !isPlug && !isLamp && !isPresence && !rockers.length && !isLock && !isWirelessSwitch && !vacuumItem && !isGateway && !isBathHeater && !isAppliance && !isThermometer && (
    ['sensor_natgas', 'sensor_smoke'].includes(kind ?? '') ||
    /天然气|燃气|可燃气体|烟雾卫士|烟感/.test(deviceLabel) ||
    items.some(i => /(天然气浓度|燃气浓度|%LEL|烟雾浓度)/i.test(i.name))
  )
  const isPrinter = !isPlug && !isLamp && !isPresence && !rockers.length && !isLock && !isWirelessSwitch && !vacuumItem && !isGateway && !isBathHeater && !isAppliance && !isThermometer && !isGasGuard && (
    first.platform === 'bambu_lab' ||
    /3d\s*打印|打印机|bambu|拓竹/i.test(deviceLabel + ' ' + (device.model || '')) ||
    items.some(i => /(print_progress|nozzle_temp|打印进度|喷嘴温度)/i.test(i.id + ' ' + i.name))
  )
  const printerActive = isPrinter && statesVisible.value && items.some(i =>
    i.id.startsWith('sensor.') &&
    /(print_status|current_stage|打印状态|工作状态)/i.test(i.id + ' ' + i.name) &&
    /(running|printing|prepare|preparing|slicing|打印中|准备中)/i.test(i.value + ' ' + i.display)
  )
  const gasGuardActive = isGasGuard && statesVisible.value && items.some(i => {
    if (i.id.startsWith('event.') || ['unknown','unavailable'].includes(i.value)) return false
    if (/(工作状态|监测状态|状态$)/.test(i.name)) return /(报警|告警|泄漏|超标|异常|故障|alarm|leak|warning)/i.test(i.display)
    if (/(天然气浓度|燃气浓度|%LEL)/i.test(i.name)) {
      const n = Number.parseFloat(i.value)
      return Number.isFinite(n) && n >= 8
    }
    return false
  })
  const hasPrimaryApplianceDomain = items.some(i => !!(i.climate || i.waterHeater || i.fan || i.humidifier || i.cover || i.media))
  const applianceActive = isAppliance && statesVisible.value && (
    hasPrimaryApplianceDomain
      ? (
          items.some(i => i.climate && !['off','unavailable','unknown'].includes(i.value)) ||
          items.some(i => i.waterHeater && !['off','unavailable','unknown'].includes(i.value)) ||
          items.some(i => i.fan && i.value==='on') ||
          items.some(i => i.humidifier && i.value==='on') ||
          items.some(i => i.cover && ['open','opening'].includes(i.value)) ||
          items.some(i => i.media && ['playing','on','buffering'].includes(i.value))
        )
      : (
          items.some(i => i.priority >= 5 && i.toggle && i.value==='on') ||
          items.some(i => !i.id.startsWith('event.') && /(运行状态|工作状态|烹饪状态|加热状态|洗涤状态|烘干状态)/.test(i.name) && /(运行|洗涤|漂洗|脱水|烘干|干燥|加热|烧水|沸腾|保温|定温|降温|烹饪|煮饭|工作|预约)/.test(i.display))
        )
  )
  const bathHeaterActive = isBathHeater && statesVisible.value && (
    items.some(i => i.climate && !['off','unavailable','unknown'].includes(i.value)) ||
    items.some(i => i.light && i.value==='on') ||
    items.some(i => i.toggle && /小夜灯|夜灯/.test(i.name) && i.value==='on')
  )
  const haierDeviceId = first.platform === 'haier'
    ? (device.serial_number?.trim() ||
      device.identifiers?.find(([dom]) => dom === 'haier')?.[1]?.trim() ||
      entries.map(e => e.entity_id.match(/^[^.]+\.haier_([0-9a-f]{8,})_/i)?.[1]).find(Boolean)?.toUpperCase() ||
      '')
    : ''
  const fryerLink = first.platform==='midea_auto_cloud' && items.find(i=>
    i.deviceClass==='connectivity' && i.id.startsWith('binary_sensor.') &&
    (device.model==='MF-KZC6502XM' || snapshot[i.id]?.attributes.category==='air-fryer')
  )
  const fryerEntityId = fryerLink ? fryerLink.id : undefined
  const fryer = fryerLink && status.value==='已连接'
    ? fryerStatus(fryerLink.value,snapshot[fryerLink.id]?.attributes ?? {})
    : null
  return [{fryerEntityId,fryer,isPlug,plug,plugOutlets,presence,isWirelessSwitch,isVacuum:!!vacuumItem,isLock,isGateway,isThermometer,isGasGuard,isPrinter,isBathHeater,isAppliance,applianceType,model:device.model || '',haierDeviceId,disabledEntities,id:device.id, name:deviceLabel,
    rockers,
    isLamp,
    hasLamp,
    areaId:device.area_id || first.area_id,
    room:areas.value.find(a=>a.area_id === (device.area_id || first.area_id))?.name || '未分区',
    brandKey:first.platform, brand:platformNames.value.get(first.platform) || first.platform, items,
    active:fryer ? fryer.active : vacuumItem
      ? statesVisible.value && !vacuumDisputed && ['cleaning','returning'].includes(vacuumItem.value)
      : isGasGuard
        ? gasGuardActive
      : isPrinter
        ? printerActive
      : isBathHeater
        ? bathHeaterActive
        : isGateway
          ? statesVisible.value && items.some(i=>!['unknown','unavailable'].includes(i.value))
          : isAppliance
            ? applianceActive
            : isPlug ? statesVisible.value && (plugOutlets.length > 1 ? plugOutlets.some(o => o.value === 'on') : plug?.value==='on') : items.some(i=>i.toggle && i.value==='on')}]
}
export const syncError = ref('')
export const subscriptionWarning = ref('')
export const registryLoaded = ref(false)
export const statesLoaded = ref(false)
export const syncing = ref(false)
export const lastSynced = ref(0)
const REGISTRY_STALE_MS = 2 * 60 * 1000
let pendingSync: number | undefined
let syncRetryTimer: number | undefined
let syncRetryCount = 0
let syncVersion = 0
let activeSync: { c: Connection; socket: unknown; version: number; promise: Promise<boolean> } | undefined
let statesReceived = false
let statesWaiters: Array<() => void> = []
let lastWsTrafficAt = 0

function withTimeout<T>(promise: Promise<T>, ms: number, label = 'timeout'): Promise<T> {
  let timer: number | undefined
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error(label)), ms)
    })
  ]).finally(() => window.clearTimeout(timer))
}

function resetStatesArrival() {
  statesReceived = false
  statesLoaded.value = false
}

function markStatesArrived() {
  if (statesReceived) return
  statesReceived = true
  statesLoaded.value = true
  const waiters = statesWaiters
  statesWaiters = []
  for (const resolve of waiters) resolve()
}

function waitForInitialStates(c: Connection, maxWaitMs = 5000): Promise<void> {
  if (statesReceived || connection !== c || !c.connected) return Promise.resolve()
  return new Promise(resolve => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      const idx = statesWaiters.indexOf(finish)
      if (idx !== -1) statesWaiters.splice(idx, 1)
      resolve()
    }
    const timer = window.setTimeout(finish, maxWaitMs)
    statesWaiters.push(finish)
  })
}

function cancelSync() {
  window.clearTimeout(pendingSync)
  pendingSync = undefined
  window.clearTimeout(syncRetryTimer)
  syncRetryTimer = undefined
  syncVersion++
  activeSync = undefined
}

// One device can register dozens of entities in quick succession.
function scheduleSync(c: Connection, force = false) {
  if (connection !== c || status.value !== '已连接' || pendingSync !== undefined) return
  if (!force && activeSync?.c === c && activeSync.socket === c.socket) return
  pendingSync = window.setTimeout(() => {
    pendingSync = undefined
    void sync({force})
  }, 500)
}

function watchRegistries(c: Connection) {
  // The websocket client restores subscriptions on reconnect.
  for (const registry of ['device', 'entity', 'area']) {
    void c.subscribeEvents(() => scheduleSync(c, true), registry + '_registry_updated').catch(() => {
      if (connection === c) subscriptionWarning.value = '部分设备变更无法实时接收，可点击右上角手动同步。'
    })
  }
}

export function syncOnReturn() {
  if (document.visibilityState !== 'visible' || !connection || status.value !== '已连接') return
  const stale = !registryLoaded.value || !!syncError.value || Date.now() - lastSynced.value >= REGISTRY_STALE_MS
  if (!stale) return
  if (activeSync?.c === connection && activeSync.socket === connection.socket) return
  scheduleSync(connection)
  void refreshPreferences(connection)
}
document.addEventListener('visibilitychange', syncOnReturn)

export async function manualSync(): Promise<boolean> {
  const c = connection
  if (!c || status.value !== '已连接' || syncing.value) return false
  syncing.value = true
  syncError.value = ''
  const start = performance.now()
  try {
    // Check socket liveness first so a zombie mobile tunnel reconnects immediately instead of hanging.
    const probeStart = Date.now()
    const alive = await probeConnection(c, usingLan.value ? 4000 : 7500) || lastWsTrafficAt > probeStart
    if (connection !== c) return false
    if (!alive) {
      if (!c.closeRequested) c.reconnect(true)
      return false
    }
    // Trigger link sensor refresh asynchronously without blocking the UI spinner on the 12s HA command.
    if (states.value['sensor.qiguang_miot_link']) {
      void callService(c, 'homeassistant', 'update_entity', {}, {entity_id: 'sensor.qiguang_miot_link'}).catch(() => {})
    }
    const [ok] = await Promise.all([sync({force:true}),refreshPreferences(c).catch(()=>{})])
    return connection===c && c.connected && ok
  } finally {
    const wait = Math.max(0, 350 - (performance.now() - start))
    if (wait) await new Promise(resolve => window.setTimeout(resolve, wait))
    syncing.value = false
  }
}

let restrictedSync: ((registry: Entity[]) => void) | undefined
const deniedEntities = new Set<string>()

function applyRegistry(nextDevices: Device[], nextEntities: Entity[]) {
  if (!restrictMeters) {
    devices.value = nextDevices
    entities.value = nextEntities
    return
  }
  const filtered = filterRegistry(features,nextDevices,nextEntities)
  for (const id of filtered.denied) deniedEntities.add(id)
  for (const e of filtered.entities) deniedEntities.delete(e.entity_id)
  devices.value = filtered.devices
  entities.value = filtered.entities
  restrictedSync?.(entities.value)
}

async function sync(options?: { force?: boolean }): Promise<boolean> {
  const c = connection
  const restoring = restrictMeters && c?.connected && status.value === '重连中'
  if (!c || (!restoring && status.value !== '已连接')) return false
  if (!options?.force && activeSync && activeSync.c === c && activeSync.socket === c.socket) {
    return activeSync.promise
  }
  cancelSync()
  const version = syncVersion
  const socket = c.socket
  const task = (async (): Promise<boolean> => {
    try {
      const list = <T>(type: string, ms: number) =>
        withTimeout(c.sendMessagePromise<T[]>({type: 'config/' + type + '_registry/list'}), ms, type + '_timeout')
      const localRoute = usingLan.value
      // Fetch compact device & area registries before the large entity registry to avoid huge coalesced frames.
      const [nextDevices, nextAreas] = await Promise.all([
        list<Device>('device', localRoute ? 12000 : 18000),
        list<Area>('area', localRoute ? 12000 : 18000)
      ])
      if (version !== syncVersion || connection !== c) return false
      const nextEntities = await list<Entity>('entity', localRoute ? 22000 : 32000)
      if (version !== syncVersion || connection !== c) return false
      applyRegistry(nextDevices,nextEntities)
      areas.value = nextAreas
      registryLoaded.value = true
      lastSynced.value = Date.now()
      syncError.value = ''
      syncRetryCount = 0
      saveRegistryCache()
      void refreshAllVacuumSegments(c)
      return true
    } catch (err) {
      if (version !== syncVersion || connection !== c) return false
      if (!c.connected) return false
      if (err instanceof Error && err.message.endsWith('_timeout')) {
        const probeStart = Date.now()
        const alive = await probeConnection(c, usingLan.value ? 3500 : 7500) || lastWsTrafficAt > probeStart
        if (connection !== c || c.socket !== socket || version !== syncVersion) return false
        if (!alive && !c.closeRequested) {
          c.reconnect(true)
          return false
        }
      }
      if (syncRetryCount < 3) {
        const delays = [2500, 6000, 12000]
        const delay = delays[syncRetryCount++] ?? 12000
        if (syncRetryCount >= 2) syncError.value = '设备列表同步较慢，正在自动重试…'
        syncRetryTimer = window.setTimeout(() => {
          syncRetryTimer = undefined
          if (connection === c && c.connected && c.socket === socket && version === syncVersion) void sync()
        }, delay)
      } else {
        syncError.value = '读取设备列表超时或失败，请点击重试或检查网络。'
      }
      return false
    } finally {
      if (activeSync?.version === version) activeSync = undefined
    }
  })()
  activeSync = {c, socket, version, promise: task}
  return task
}
const hassUrl = home.replace(/\/$/, '')
const authKey = (address:string) => `smart-home:ha:v1:${location.pathname}:${address}`
const registryCacheKey = `smart-home:registry:v1:${location.pathname}:${hassUrl}`
const key = authKey(hassUrl)
const preference = key + ':remember'
const switchKey = key + ':switch'
const accessCacheKey = key + ':access'
export const remember = ref(false)
export const hasSession = ref(false)
export const switchingAccount = ref(false)
export const storageWarning = ref('')
let auth: Auth | undefined

// Remove pre-upgrade persistent copies, including on the signed-out landing page.
for (const stale of [accessCacheKey, registryCacheKey, registryCacheKey.replace('registry:', 'vacuum-map:')]) {
  try { localStorage.removeItem(stale) } catch {}
}

function readCachedAccess(): {access_token: string, expires: number, expires_in: number, clientId: string} | null {
  try {
    const raw = sessionStorage.getItem(accessCacheKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as {access_token?: unknown, expires?: unknown, expires_in?: unknown, clientId?: unknown}
    if (
      typeof parsed?.access_token === 'string' && parsed.access_token &&
      typeof parsed.expires === 'number' && parsed.expires > Date.now() + 30_000 &&
      typeof parsed.expires_in === 'number'
    ) {
      return {
        access_token: parsed.access_token,
        expires: parsed.expires,
        expires_in: parsed.expires_in,
        clientId: typeof parsed.clientId === 'string' && parsed.clientId ? parsed.clientId : genClientId()
      }
    }
  } catch {}
  return null
}

function clearCachedAccess() {
  try { sessionStorage.removeItem(accessCacheKey) } catch {}
  try { localStorage.removeItem(accessCacheKey) } catch {}
}

interface CompressedState {
  s: string
  a?: Record<string, unknown>
  c?: unknown
  lc?: number
  lu?: number
}
interface CompressedDiff {
  '+'?: Partial<CompressedState>
  '-'?: { a?: string[] }
}
interface CompressedUpdates {
  a?: Record<string, CompressedState>
  c?: Record<string, CompressedDiff>
  r?: string[]
}

function decodeCompressedState(entityId: string, raw: CompressedState): HassEntity {
  const lc = new Date((raw.lc ?? 0) * 1000).toISOString()
  const lu = raw.lu && raw.lu !== raw.lc ? new Date(raw.lu * 1000).toISOString() : lc
  const c = raw.c
  return {
    entity_id: entityId,
    state: raw.s,
    attributes: raw.a ?? {},
    context: typeof c === 'string'
      ? {id: c, parent_id: null, user_id: null}
      : c && typeof c === 'object'
        ? {id: '', parent_id: null, user_id: null, ...(c as Partial<HassEntity['context']>)}
        : {id: '', parent_id: null, user_id: null},
    last_changed: lc,
    last_updated: lu
  }
}

function applyCompressedDiff(cur: HassEntity, diff: CompressedDiff): HassEntity {
  const next: HassEntity = {...cur}
  const add = diff['+']
  if (add) {
    if (add.s !== undefined) next.state = add.s
    if (add.c) {
      next.context = typeof add.c === 'string'
        ? {...cur.context, id: add.c}
        : {...cur.context, ...(add.c as Partial<HassEntity['context']>)}
    }
    if (add.lc) next.last_updated = next.last_changed = new Date(add.lc * 1000).toISOString()
    else if (add.lu) next.last_updated = new Date(add.lu * 1000).toISOString()
  }
  const addA = add?.a
  const remA = diff['-']?.a
  if (addA || remA) {
    const attrs: Record<string, unknown> = {...cur.attributes}
    if (remA) for (const k of remA) delete attrs[k]
    if (addA) {
      for (const [k, v] of Object.entries(addA)) {
        if (k === '__proto__') Object.defineProperty(attrs, k, {value: v, enumerable: true, configurable: true, writable: true})
        else attrs[k] = v
      }
    }
    next.attributes = attrs
  }
  return next
}

function applyCompressedUpdates(target: HassEntities, updates: CompressedUpdates, allowed?: Set<string>) {
  if (updates.a) {
    for (const [id, raw] of Object.entries(updates.a)) {
      if (!allowed || allowed.has(id)) target[id] = decodeCompressedState(id, raw)
    }
  }
  if (updates.r) {
    for (const id of updates.r) delete target[id]
  }
  if (updates.c) {
    for (const [id, diff] of Object.entries(updates.c)) {
      const old = target[id]
      if (old) target[id] = applyCompressedDiff(old, diff)
    }
  }
}

// Pick the ~100-180 core entities needed to paint the entire home dashboard immediately,
// avoiding waiting for 1,300+ diagnostic/event entities over slow remote tunnels.
function priorityEntityIds(): string[] {
  if (!registryLoaded.value || entities.value.length <= 220) return []
  const ids = new Set<string>(['sun.sun', 'sensor.qiguang_presence_guard', 'sensor.qiguang_miot_link', ...weatherIds.value, ...weatherSensorIds.value, ...impcEnergyIds.value])
  for (const e of entities.value) {
    if (!e.disabled_by && (e.platform==='qiguang_gas' || e.platform==='qiguang_water' || e.entity_id.startsWith('scene.') || e.entity_id.startsWith('script.'))) ids.add(e.entity_id)
  }
  const devMap = new Map(devices.value.map(d => [d.id, d]))
  for (const e of deviceEntities.value) {
    const domain = e.entity_id.split('.')[0]!
    if (domain === 'event' || domain === 'button') continue
    if (['light', 'vacuum', 'climate', 'water_heater', 'fan', 'humidifier', 'cover', 'media_player', 'lock'].includes(domain)) {
      ids.add(e.entity_id)
      continue
    }
    const d = devMap.get(e.device_id)
    const kind = d?.model?.split('.')[1]
    const dName = d?.name_by_user || d?.name || ''
    const fname = e.original_name || ''
    const probe = fname + ' ' + e.entity_id
    if (e.platform==='bambu_lab' && (
      domain === 'light' ||
      (domain === 'image' && /cover_image|封面图片|cover image/i.test(probe)) ||
      (domain === 'select' && /speed|速度/i.test(probe)) ||
      /print_status|打印状态|current_stage|当前阶段|progress|进度|layer|层|remaining_time|剩余时间|nozzle.*temp|喷嘴.*温度|bed.*temp|热床.*温度|chamber.*temp|打印仓.*温度|腔.*温度|室目标温度|tray|external.?spool|料盘|料槽|托盘|humidity|湿度|temperature|温度|connected_nozzle|连接喷嘴|drying|干燥/i.test(probe)
    )) {
      ids.add(e.entity_id)
      continue
    }
    if (e.platform === 'ecovacs') {
      ids.add(e.entity_id)
      continue
    }
    if (kind === 'plug') {
      if (
        (domain === 'switch' && (!fname || (/开关/.test(fname) && !/(充满|保护|锁|指示灯|童锁)/.test(fname)))) ||
        (domain === 'sensor' && /(电功率|耗电量|用电量|已工作时间|power|energy)/i.test(probe) && !/(保护|充满|持续|阈值)/.test(fname))
      ) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (kind === 'switch') {
      if (domain === 'switch' || ((domain === 'select' || domain === 'sensor') && /模式/.test(fname))) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (/人在传感器/.test(dName) || /有人无人状态$/.test(fname)) {
      if (
        (domain === 'binary_sensor' && (!fname || /有人|无人|存在|occupancy|presence/i.test(probe))) ||
        (domain === 'sensor' && /(光照|电池|电量|持续时长|距离|illuminance|battery|lux)/i.test(probe))
      ) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (['remote', 'sensor_switch'].includes(kind ?? '') || /无线开关/.test(dName)) {
      if (/(电池电量|电量低|模式)$/.test(fname)) ids.add(e.entity_id)
      continue
    }
    if (kind === 'gateway' || /网关|中枢/.test(dName)) {
      if (domain !== 'event' && domain !== 'button') ids.add(e.entity_id)
      continue
    }
    if (kind === 'bhf_light' || kind === 'bathheater' || /浴霸/.test(dName)) {
      if (domain !== 'event' && domain !== 'button') ids.add(e.entity_id)
      continue
    }
    if (['sensor_natgas', 'sensor_smoke'].includes(kind ?? '') || /天然气|燃气|烟雾/.test(dName)) {
      if (domain === 'sensor' || domain === 'binary_sensor') ids.add(e.entity_id)
      continue
    }
    if (kind === 'kettle' || /水壶|烧水/.test(dName)) {
      if (
        (domain === 'sensor' && /(status|temperature|warming_time|fault|工作状态|温度|定温时长|故障)/i.test(probe)) ||
        (domain === 'binary_sensor' && /(lifting|提起)/i.test(probe)) ||
        (domain === 'text' && /(heat_mode|boil_mode|通用模式)/i.test(probe))
      ) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (kind === 'cooker' || /电饭|饭煲|饭锅/.test(dName)) {
      if (
        (domain === 'sensor' && /(status|left_time|keepwarm_time|pre_left_time|total_time|no_pan|taste|fault|menu_id|工作状态|剩余|保温|有锅|口感|故障)/i.test(probe)) ||
        (domain === 'binary_sensor' && /(auto_keepwarm|自动保温)/i.test(probe))
      ) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (e.platform === 'haier') {
      if (/(开关机状态|照明状态|工作模式|智慧风档位|爆炒档风量|智慧风档风量|炖煮档风量|智能换气|风机风量|风机风压|延时状态|运行状态|剩余时间|剩余加热时间|干燥程序|程序运行节点|洗涤阶段|洗衣程序|剩余定时时间|剩余预约时间|剩余防皱时间|时间小时|时间分钟|提示信息|筒门状态|温度等级|干燥程度|洗涤水温|脱水转速|累计用电量|累计用水量|累计洗涤周期|快烘功能状态|除菌功能状态|加速洗功能状态|夜间洗功能状态|蒸汽洗状态|新风功能|当前温度|目标温度|室内温度|保温\/加热功能状态|加热模式|亮度等级|动态增容|手动3D|抑菌模式|抑菌提醒|云smart|冷藏室显示温度|冷冻室显示温度|珍品变温|冷藏杀菌|门开关状态|门2开关状态)/i.test(fname)) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (domain === 'sensor') {
      if (
        /(温度|室温|湿度|pm\s*2\.?5|pm\s*10|pm\s*1|空气质量|空气等级|aqi|电池电量|锂电池|干电池|猫眼电量|滤芯.*寿命|滤网.*寿命|剩余寿命|水量|水位|风干.*剩余|风干.*时间|工作状态|运行状态|烹饪状态|剩余时间|门状态|temp|humid|pm25|pm10|battery|filter)/i.test(probe) &&
        !/(小时|天|重置|复位|目标|设定|室外|芯片|cpu|reset|hour|day|outdoor)/i.test(probe)
      ) {
        ids.add(e.entity_id)
      }
      continue
    }
    if (domain === 'binary_sensor') {
      if (/(门状态|门开关|门磁|门未关|虚掩|缺水|电量低|更换|不足|到期)/.test(fname)) ids.add(e.entity_id)
      continue
    }
    if (domain === 'switch' && kind !== 'lock') {
      if (/(开关机|电源|总开关|开机|开关状态|^开关$|uv|紫外|杀菌|除菌|灯光|氛围灯|音箱模式|睡眠模式|麦克风|静音)/i.test(fname)) {
        ids.add(e.entity_id)
      }
    }
    if ((kind === 'wifispeaker' || /音箱|小爱/.test(dName)) && domain === 'notify') {
      if (/(play_text|execute_text_directive|播放文本|执行文本指令)/i.test(probe)) ids.add(e.entity_id)
    }
  }
  let autoCount = 0
  for (const e of entities.value) {
    if (ids.size >= 400 || autoCount >= 60) break
    if (!e.disabled_by && e.entity_id.startsWith('automation.')) {
      ids.add(e.entity_id)
      autoCount++
    }
  }
  return ids.size > 0 && ids.size <= 420 ? [...ids] : []
}

function compactDevice(d: Device): Device {
  const out: Device = {id: d.id, name: d.name}
  if (d.name_by_user) out.name_by_user = d.name_by_user
  if (d.area_id) out.area_id = d.area_id
  if (d.model) out.model = d.model
  if (d.entry_type) out.entry_type = d.entry_type
  if (d.manufacturer) out.manufacturer = d.manufacturer
  if (d.serial_number) out.serial_number = d.serial_number
  if (d.identifiers?.length) out.identifiers = d.identifiers
  return out
}

function compactEntity(e: Entity): Entity {
  const out: Entity = {entity_id: e.entity_id, platform: e.platform, device_id: e.device_id}
  if (e.name) out.name = e.name
  if (e.translation_key) out.translation_key = e.translation_key
  if (e.original_name) out.original_name = e.original_name
  if (e.area_id) out.area_id = e.area_id
  if (e.disabled_by) out.disabled_by = e.disabled_by
  return out
}

function saveRegistryCache() {
  if (restrictMeters) return
  if (!hassUrl || !devices.value.length) return
  try {
    const payload = {
      ts: lastSynced.value || Date.now(),
      devices: devices.value.map(compactDevice),
      areas: areas.value.map(a => ({area_id: a.area_id, name: a.name})),
      entities: entities.value.map(compactEntity),
      segments: vacuumSegments.value
    }
    sessionStorage.setItem(registryCacheKey, JSON.stringify(payload))
  } catch {}
}

function clearRegistryCache() {
  try { sessionStorage.removeItem(registryCacheKey) } catch {}
}

function hydrateRegistryCache(): boolean {
  if (restrictMeters) return false
  if (!hassUrl || registryLoaded.value) return registryLoaded.value
  try {
    const raw = sessionStorage.getItem(registryCacheKey)
    if (!raw) return false
    const parsed = JSON.parse(raw) as {
      ts?: unknown
      devices?: unknown
      areas?: unknown
      entities?: unknown
      segments?: unknown
    }
    if (
      typeof parsed?.ts !== 'number' || !Number.isFinite(parsed.ts) ||
      !Array.isArray(parsed.devices) || !parsed.devices.length ||
      !Array.isArray(parsed.areas) || !Array.isArray(parsed.entities)
    ) return false
    devices.value = parsed.devices as Device[]
    areas.value = parsed.areas as Area[]
    entities.value = parsed.entities as Entity[]
    if (parsed.segments && typeof parsed.segments === 'object' && !Array.isArray(parsed.segments)) {
      vacuumSegments.value = parsed.segments as Record<string, VacuumSegment[]>
    }
    lastSynced.value = parsed.ts
    registryLoaded.value = true
    return true
  } catch {
    return false
  }
}

function read(key: string, persistent = false) {
  try {
    return (persistent ? localStorage : sessionStorage).getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null, persistent = false) {
  try {
    const store = persistent ? localStorage : sessionStorage
    if (value === null) store.removeItem(key)
    else store.setItem(key, value)
  } catch {
    storageWarning.value = '浏览器存储不可用，无法保存设置或登录信息，请检查站点权限。'
  }
}

function saveTokens(data: AuthData | null) {
  if (!data?.refresh_token || auth?.data !== data) return
  write(key, data.refresh_token, remember.value)
  if (data.access_token && data.expires > Date.now()) {
    try {
      const store = sessionStorage
      store.setItem(accessCacheKey, JSON.stringify({
        access_token: data.access_token,
        expires: data.expires,
        expires_in: data.expires_in,
        clientId: data.clientId
      }))
    } catch {}
  } else {
    clearCachedAccess()
  }
}

async function revokeSession(address:string, token:string) {
  const body = new FormData()
  body.append('token', token)
  const result = await fetch(address+'/auth/revoke', {
    method:'POST', body, credentials:'omit', redirect:'error', signal:AbortSignal.timeout(8000)
  })
  if (!result.ok) throw new Error('revoke_failed')
}

function clearSession(remove = true) {
  runRule = createRuleGuard()
  stopRoute?.()
  stopRoute=undefined
  clearPreferences(remove)
  clearCachedAccess()
  clearVacuumMapCache(true)
  clearRegistryCache()
  cancelSync()
  markStatesArrived()
  resetStatesArrival()
  syncRetryCount = 0
  syncError.value = ''
  subscriptionWarning.value = ''
  if (remove) {
    write(key, null, false)
    write(key, null, true)
    write(switchKey, null, false)
    write(preference, null, false)
  }
  auth = undefined
  hasSession.value = false
  switchingAccount.value = false
  remember.value = false
  restrictedSync = undefined
  deniedEntities.clear()
  const old = connection
  connection = undefined
  old?.close()
  registryLoaded.value = false
  lastSynced.value = 0
  syncing.value = false
  devices.value = []
  entities.value = []
  areas.value = []
  vacuumSegments.value = {}
  lightCommands.reset()
  feedback.reset(true)
  recoveryWarning.value=''
  states.value = {}
  status.value = '未连接'
}

export async function logout() {
  const current = auth
  clearSession()
  notice.value = ''
  if (!current) return
  status.value = '退出中'
  try {
    await revokeSession(current.data.hassUrl, current.data.refresh_token)
  } catch {
    notice.value = '未能确认中枢已撤销授权，请在 Home Assistant 个人资料中检查。'
  } finally {
    status.value = '未连接'
  }
}

function expired() {
  clearSession()
  notice.value = '授权已失效，请重新连接 Home Assistant。'
}

export async function switchAccount() {
  const address = hubAddress(home)
  if (!address || !hasSession.value || status.value === '退出中' || switchingAccount.value) return
  switchingAccount.value = true
  notice.value = '正在前往授权页面…'
  try {
    selectHub(address, remember.value)
    write(preference, remember.value ? '1' : '0')
    write(switchKey, '1')
    await getAuth({
      hassUrl: address,
      limitHassInstance: true,
      redirectUrl: location.origin + location.pathname
    })
  } catch {
    switchingAccount.value = false
    write(switchKey, null)
    write(preference, null)
    notice.value = '暂时无法打开授权页面，已保留当前账号登录。'
  }
}

function restoreStoredSession(token: string, persistent: boolean) {
  remember.value = persistent
  hasSession.value = true
  preloadCachedPreferences()
  hydrateRegistryCache()
  const cached = readCachedAccess()
  auth = new Auth({
    hassUrl,
    clientId: cached?.clientId ?? genClientId(),
    refresh_token: token,
    access_token: cached?.access_token ?? '',
    expires: cached?.expires ?? 0,
    expires_in: cached?.expires_in ?? 0
  }, saveTokens)
}

export function reconnectNow() {
  recoveryWarning.value = ''
  if (connection && !connection.closeRequested) {
    connection.reconnect(true)
  } else if (hasSession.value && status.value === '未连接') {
    void login()
  }
}

export async function login(input = home) {
  const address = hubAddress(input)
  if (!address || (hasSession.value && address !== home) || status.value !== '未连接') return
  status.value = '连接中'
  notice.value = ''
  const callback = new URLSearchParams(location.search).has('auth_callback')
  const switching = callback && read(switchKey) === '1'
  let prevToken = ''
  let prevRemember = false
  if (switching) {
    switchingAccount.value = true
    write(switchKey, null)
    const temp = read(key)
    const persist = read(key, true)
    prevToken = temp || persist || ''
    prevRemember = !temp && !!persist
  }
  let current = auth
  let usedCachedAccess = false
  try {
    if (!current) {
      if (callback) {
        const pref = read(preference)
        remember.value = pref !== null ? pref === '1' : prevRemember
        write(preference, null)
      } else {
        selectHub(address,remember.value)
        sessionStorage.setItem(authKey(address)+':remember', remember.value ? '1' : '0')
      }
      current = auth = await getAuth({hassUrl:address, limitHassInstance:true, redirectUrl:location.origin+location.pathname, saveTokens})
      history.replaceState(null,'',location.pathname)
      if (switching) {
        clearPreferences(true)
        clearCachedAccess()
        clearVacuumMapCache(true)
        clearRegistryCache()
      }
      saveTokens(current.data)
      write(key, null, !remember.value)
      hasSession.value = true
      switchingAccount.value = false
      if (switching && prevToken && prevToken !== current.data.refresh_token) {
        void revokeSession(address, prevToken).catch(() => {
          if (auth === current) notice.value = '原账号授权撤销未确认，请在中枢个人资料中核对'
        })
      }
    } else {
      usedCachedAccess = !current.expired && !!current.accessToken
    }
    if (current !== auth) return
    const route=createRoute()
    const connOpts = {auth: current, createSocket: route.open, setupRetry: 2, connectTimeout: 20000}
    let c: Connection
    try {
      // Let createSocket overlap token refresh with WebSocket opening when expired; skip refresh entirely if cached access_token is still valid.
      c = await createConnection(connOpts)
    } catch (err) {
      if (err === ERR_INVALID_AUTH && usedCachedAccess && current === auth) {
        // Cached short-lived access_token may have been invalidated (e.g. HA restart); refresh once before giving up.
        clearCachedAccess()
        current.data.expires = 0
        await current.refreshAccessToken()
        if (current !== auth) return
        c = await createConnection(connOpts)
      } else {
        throw err
      }
    }
    if (current !== auth) return c.close()
    connection = c
    resetStatesArrival()
    syncRetryCount = 0
    // Two-stage state hydration: fetch ~100-300 core dashboard entities first on both initial load and reconnect
    // so slow remote tunnels recover fast, then establish the full 1,400+ entity subscription in the background.
    let fullReady = false
    let fullStarted = false
    let fullGeneration = 0
    let fullUnsub: (() => Promise<void>) | undefined
    let fastGeneration = 0
    let fastUnsub: (() => Promise<void>) | undefined
    let fastFallbackTimer: number | undefined
    let recoveryVersion = 0
    let staleStatesTimer: number | undefined
    let lastTrafficAt = Date.now()
    lastWsTrafficAt = lastTrafficAt
    const touchTraffic = () => {
      lastTrafficAt = Date.now()
      lastWsTrafficAt = lastTrafficAt
    }
    const clearStaleTimer = () => {
      window.clearTimeout(staleStatesTimer)
      staleStatesTimer = undefined
    }
    const stopWatch = route.watchRoute(
      c,
      () => fullReady && !busy.value && !lightCommands.pending.size && !activeSync,
      () => lastTrafficAt
    )
    stopRoute = () => {
      clearStaleTimer()
      stopFast()
      if (!restrictMeters) stopFull()
      stopWatch()
    }

    const stopFast = () => {
      fastGeneration++
      window.clearTimeout(fastFallbackTimer)
      fastFallbackTimer = undefined
      const u = fastUnsub
      fastUnsub = undefined
      if (u) void u().catch(() => {})
    }

    const stopFull = () => {
      fullGeneration++
      fullStarted = false
      fullReady = false
      const u = fullUnsub
      fullUnsub = undefined
      if (u) void u().catch(() => {})
    }

    const startFull = () => {
      window.clearTimeout(fastFallbackTimer)
      fastFallbackTimer = undefined
      if (fullStarted || connection !== c || !c.connected) return
      fullStarted = true
      const version = recoveryVersion
      const gen = ++fullGeneration
      const receive = (data:HassEntities) => {
        if (connection !== c || !c.connected) return
        if (!restrictMeters && (gen !== fullGeneration || version !== recoveryVersion)) return
        touchTraffic()
        clearStaleTimer()
        if (status.value==='重连中') status.value='已连接'
        recoveryWarning.value=''
        fullReady = true
        stopFast()
        states.value = data
        feedback.reconcile()
        lightCommands.reconcile(data)
        markStatesArrived()
      }
      if (!restrictMeters) {
        const snapshot: HassEntities = {}
        void c.subscribeMessage<CompressedUpdates>(updates => {
          if (connection !== c || !c.connected || gen !== fullGeneration || version !== recoveryVersion) return
          applyCompressedUpdates(snapshot, updates)
          receive({...snapshot})
        }, {type: 'subscribe_entities'}, {resubscribe: false}).then(unsub => {
          if (connection !== c || !c.connected || gen !== fullGeneration || version !== recoveryVersion) {
            void unsub().catch(() => {})
            return
          }
          fullUnsub = unsub
        }).catch(err => {
          if (connection !== c || !c.connected || gen !== fullGeneration || version !== recoveryVersion) return
          fullStarted = false
          if (err && typeof err === 'object' && 'code' in err && (err as {code?: unknown}).code === 'unknown_command') {
            fullStarted = true
            const legacyUnsub = subscribeEntities(c, receive)
            fullUnsub = async () => { legacyUnsub() }
          }
        })
        return
      }
      // 商用先核对注册表。刷新或重连更换订阅时丢弃旧回调，失败不降级到全量。
      let previous = ''
      let generation = 0
      let unsubscribe: (()=>Promise<void>) | undefined
      restrictedSync = registry => {
        const ids = registry.filter(e=>!e.disabled_by).map(e=>e.entity_id).sort()
        const key = JSON.stringify(ids)
        if (previous === key && fullReady) return
        previous = key
        const current = ++generation
        fullReady = false
        if (unsubscribe) void unsubscribe().catch(()=>{})
        unsubscribe = undefined
        const allowed = new Set(ids)
        states.value = Object.fromEntries(Object.entries(states.value).filter(([id])=>allowed.has(id)))
        const snapshot:HassEntities = {}
        if (!ids.length) return receive(snapshot)
        void c.subscribeMessage<CompressedUpdates>(updates=>{
          if (generation !== current || connection !== c || !c.connected) return
          applyCompressedUpdates(snapshot, updates, allowed)
          if (subscriptionWarning.value === '设备状态订阅失败，请重新同步。') subscriptionWarning.value = ''
          receive({...snapshot})
        }, {type:'subscribe_entities',entity_ids:ids}, {resubscribe:false}).then(stop=>{
          if (current !== generation || connection !== c) void stop().catch(()=>{})
          else unsubscribe = stop
        }).catch(()=>{
          if (current !== generation || connection !== c) return
          previous = ''
          subscriptionWarning.value = '设备状态订阅失败，请重新同步。'
        })
      }
    }

    const startFast = (autoFull = false) => {
      if (restrictMeters || connection !== c || !c.connected) return
      const fastIds = priorityEntityIds()
      if (!fastIds.length) {
        if (!fullStarted) startFull()
        return
      }
      stopFast()
      const gen = fastGeneration
      const version = recoveryVersion
      const fastStates: HassEntities = {}
      let fastArrived = false
      // Give fast priority entities a clean head start on slow remote tunnels before queuing the full snapshot.
      const fallbackMs = usingLan.value ? 1500 : 3000
      fastFallbackTimer = window.setTimeout(() => {
        fastFallbackTimer = undefined
        if (connection === c && c.connected && version === recoveryVersion && !fullStarted) startFull()
      }, fallbackMs)
      void c.subscribeMessage<CompressedUpdates>(
        updates => {
          if (connection !== c || !c.connected || fullReady || gen !== fastGeneration || version !== recoveryVersion) {
            if (gen === fastGeneration) stopFast()
            return
          }
          touchTraffic()
          clearStaleTimer()
          applyCompressedUpdates(fastStates, updates)
          if (status.value === '重连中') status.value = '已连接'
          recoveryWarning.value = ''
          states.value = {...fastStates}
          feedback.reconcile()
          lightCommands.reconcile(states.value)
          markStatesArrived()
          if (!fastArrived) {
            fastArrived = true
            if (autoFull && !fullStarted) startFull()
          }
        },
        {type: 'subscribe_entities', entity_ids: fastIds},
        {resubscribe: false}
      ).then(unsub => {
        if (connection !== c || fullReady || !c.connected || gen !== fastGeneration || version !== recoveryVersion) {
          void unsub().catch(() => {})
          return
        }
        fastUnsub = unsub
      }).catch(() => {
        if (connection === c && c.connected && version === recoveryVersion && !fullStarted) startFull()
      })
    }

    c.addEventListener('disconnected',()=>{
      if (connection !== c) return
      stopFast()
      if (!restrictMeters) stopFull()
      else fullReady = false
      cancelSync()
      status.value='重连中'
      recoveryVersion++
      statesReceived=false
      feedback.reset()
      lightCommands.reset()
      recoveryWarning.value=''
      // Preserve last-known states across mobile/tunnel reconnects so the page never flashes blank;
      // surface a gentle warning at 30s and only clear very stale values after 120s continuously offline.
      clearStaleTimer()
      if (!statesLoaded.value) {
        resetStatesArrival()
        states.value={}
      } else {
        staleStatesTimer = window.setTimeout(() => {
          staleStatesTimer = undefined
          if (connection !== c || status.value === '已连接') return
          recoveryWarning.value='网络波动或中枢响应较慢，正在继续重连'
          staleStatesTimer = window.setTimeout(() => {
            staleStatesTimer = undefined
            if (connection !== c || status.value === '已连接') return
            resetStatesArrival()
            recoveryWarning.value='连接中断时间较长，请检查网络或中枢状态'
            states.value = {}
          }, 90000)
        }, 30000)
      }
    })
    c.addEventListener('ready',()=>{
      if (connection !== c) return
      touchTraffic()
      const version = recoveryVersion
      syncRetryCount = 0
      if (restrictMeters) {
        if (!fullStarted) startFull()
        void sync({force:true})
      } else {
        // WebSocket 恢复不代表实体已恢复：先拉核心实体快速解锁操作，再后台补齐全量订阅。
        startFast(true)
      }
      void (async () => {
        const initialWait = usingLan.value ? 15000 : 22000
        await waitForInitialStates(c, initialWait)
        if (connection !== c || !c.connected || version!==recoveryVersion) return
        if (!statesReceived) {
          // Verify whether the socket is truly dead before tearing down a slow cellular transfer.
          const probeStart = Date.now()
          const alive = await probeConnection(c, usingLan.value ? 4500 : 7500) || lastTrafficAt > probeStart
          if (connection !== c || !c.connected || version!==recoveryVersion) return
          if (!statesReceived && !alive) {
            recoveryWarning.value='实时状态同步超时，正在继续重连'
            if (!c.closeRequested) c.reconnect(true)
            return
          }
          if (!statesReceived) {
            recoveryWarning.value='网络较慢，正在等待设备状态同步…'
            if (!restrictMeters && !fullStarted) startFull()
            await waitForInitialStates(c, 25000)
            if (connection !== c || !c.connected || version!==recoveryVersion) return
            if (!statesReceived) {
              recoveryWarning.value='实时状态同步较慢，正在继续重连'
              if (!c.closeRequested) c.reconnect(true)
              return
            }
          }
        }
        // User-data subscriptions auto-restore on reconnect; only force-pull if missing or previously failed.
        if (!accountName.value || !!preferenceWarning.value) {
          void refreshPreferences(c).catch(() => {})
        }
        // Always reconcile registries after reconnect (e.g. HA restarted or integrations changed while away).
        await sync()
      })()
    })
    c.addEventListener('reconnect-error',()=>{if (connection === c) expired()})
    status.value='已连接'

    if (restrictMeters) {
      startFull()
      watchRegistries(c)
      void connectPreferences(c).catch(()=>{})
      await sync({force:true})
      return
    }
    startFast()

    await waitForInitialStates(c, usingLan.value ? 5000 : 8000)
    if (connection !== c) return
    // Queue lightweight registry events & user preferences ahead of the heavy full-state snapshot.
    watchRegistries(c)
    void connectPreferences(c).catch(() => {})
    if (!fullStarted) startFull()
    // Always refresh registries on every page load/reload (stale-while-revalidate over instant cache paint).
    if (!registryLoaded.value || !!syncError.value) {
      await sync()
    } else {
      void sync()
    }
  } catch (error) {
    switchingAccount.value = false
    if (current !== auth) return
    if (callback) history.replaceState(null,'',location.pathname)
    if (switching && !current && prevToken) {
      auth = undefined
      status.value = '未连接'
      restoreStoredSession(prevToken, prevRemember)
      notice.value = '未完成账号切换，已保留原账号登录。'
      void login()
      return
    }
    if (error === ERR_INVALID_AUTH) return expired()
    status.value='未连接'
    notice.value='连接失败，请确认本机能打开中枢地址，并检查 HA 的跨域设置和 WebSocket 连接。'
  }
}
export type LightItem = (typeof cards.value)[number]['items'][number] & {light: ReturnType<typeof lightSettings>}
export type VacuumItem = (typeof cards.value)[number]['items'][number] & {vacuum: ReturnType<typeof vacuumSettings>}
export type ClimateItem = (typeof cards.value)[number]['items'][number] & {climate: ReturnType<typeof climateSettings>}
export type WaterHeaterItem = (typeof cards.value)[number]['items'][number] & {waterHeater: ReturnType<typeof waterHeaterSettings>}
export type FanItem = (typeof cards.value)[number]['items'][number] & {fan: ReturnType<typeof fanSettings>}
export type HumidifierItem = (typeof cards.value)[number]['items'][number] & {humidifier: ReturnType<typeof humidifierSettings>}
export type CoverItem = (typeof cards.value)[number]['items'][number] & {cover: ReturnType<typeof coverSettings>}
export type MediaItem = (typeof cards.value)[number]['items'][number] & {media: ReturnType<typeof mediaSettings>}
export type VacuumAction = 'start' | 'pause' | 'stop' | 'return_to_base' | 'stop_and_return' | 'locate' | 'set_fan_speed'
export type Adjustment = 'brightness' | 'color_temp_kelvin'

export async function toggleRoomLights(ids:string[], target?:'on'|'off', force = false) {
  if (!connection || status.value!=='已连接') return
  const requested = new Set(ids)
  const lights = cards.value.flatMap(card=>card.items)
    .filter(item=>item.light && item.toggle && requested.has(item.id))
  if (!lights.length) return
  const desired=target ?? (lights.some(item=>item.value==='on')?'off':'on')
  const diffTargets=lights.filter(item=>item.value!==desired).map(item=>item.id)
  const targets=force && target
    ? lights.map(item=>item.id)
    : diffTargets.length
      ? diffTargets
      : target && lights.length<=6 ? lights.map(item=>item.id) : []
  if(!targets.length || lights.some(item=>item.powerBusy)) return
  notice.value=''
  return lightCommands.power(connection,targets,desired,()=>states.value)
}

export async function adjustLight(id:string, field:Adjustment, value:number) {
  const item = cards.value.flatMap(c=>c.items).find(i=>i.id===id)
  if (!connection || status.value!=='已连接' || !item?.toggle || item.switching ||
      !item.light || item.value!=='on' || !Number.isInteger(value)) return
  const {temperature, dimmable} = item.light
  if (field==='brightness') {
    if (!dimmable || value<1 || value>100) return
    value = Math.round(value*255/100)
  } else if (!temperature || value<temperature.min || value>temperature.max) return
  if (lightCommands.pending.get(id)?.settings[field]===value) return
  notice.value=''
  return lightCommands.adjust(connection,id,{[field]:value},()=>states.value)
}

export async function setLightColor(id: string, hs: [number, number]) {
  const item = cards.value.flatMap(c => c.items).find(i => i.id === id)
  if (!connection || status.value !== '已连接' || !item?.toggle || item.switching || !item.light?.color) return
  const h = ((Math.round(hs[0]) % 360) + 360) % 360
  const s = Math.max(0, Math.min(100, Math.round(hs[1])))
  notice.value = ''
  return lightCommands.adjust(connection, id, {hs_color: [h, s]}, () => states.value)
}

export async function setLightEffect(id: string, effect: string) {
  const item = cards.value.flatMap(c => c.items).find(i => i.id === id)
  if (!connection || status.value !== '已连接' || !item?.toggle || item.switching || !item.light?.effects.includes(effect)) return
  notice.value = ''
  return lightCommands.adjust(connection, id, {effect}, () => states.value)
}

export type Rocker=(typeof cards.value)[number]['rockers'][number]
export function setWallPower(deviceId:string,target:'on'|'off'){
  return setWallGroupPower([deviceId],target)
}

export async function setWallGroupPower(deviceIds:string[],target:'on'|'off'){
  if(!connection || status.value!=='已连接' || busy.value) return
  const ids=new Set(deviceIds)
  const targets=cards.value.filter(c=>ids.has(c.id)).flatMap(c=>c.rockers)
    .filter(i=>i.toggle && i.value!==target)
  if(!targets.length) return
  return sendSwitchPower(targets,target)
}

export function setPlugPower(deviceIds:string[],target:'on'|'off'){
  if(!connection || status.value!=='已连接' || busy.value) return
  const ids=new Set(deviceIds)
  const targets=cards.value.flatMap(c => {
    if (!ids.has(c.id)) return []
    if (c.plugOutlets.length > 1) return c.plugOutlets.filter(o => o.toggle && o.value !== target)
    return c.plug?.toggle && c.plug.value !== target ? [c.plug] : []
  })
  return sendSwitchPower(targets,target)
}

async function sendSwitchPower(targets:{id:string}[],target:'on'|'off'){
  if(!connection || status.value!=='已连接' || busy.value || !targets.length) return
  busy.value=targets[0]!.id
  notice.value=''
  try{
    await feedback.send(connection,'switch',target==='on'?'turn_on':'turn_off',{}, {entity_id:targets.map(i=>i.id)})
    return true
  }catch{notice.value='操作失败，请检查设备连接'}
  finally{busy.value=''}
}

export async function fetchVacuumSegments(entityId: string): Promise<VacuumSegment[]> {
  const c = connection
  if (!c || status.value !== '已连接') return []
  try {
    const res = await c.sendMessagePromise<unknown>({type: 'vacuum/get_segments', entity_id: entityId})
    const rawList = Array.isArray(res)
      ? res
      : (res && typeof res === 'object' && Array.isArray((res as {segments?: unknown}).segments))
        ? (res as {segments: unknown[]}).segments
        : []
    const list: VacuumSegment[] = rawList.flatMap(entry => {
      if (!entry || typeof entry !== 'object') return []
      const obj = entry as Record<string, unknown>
      if (obj.id === undefined || obj.id === null) return []
      return [{
        id: String(obj.id),
        name: typeof obj.name === 'string' ? obj.name : '',
        group: typeof obj.group === 'string' ? obj.group : undefined
      }]
    })
    if (connection === c) {
      vacuumSegments.value = {...vacuumSegments.value, [entityId]: list}
      if (list.length) saveRegistryCache()
    }
    return list
  } catch {
    return []
  }
}

async function refreshAllVacuumSegments(c: Connection) {
  const vacEntities = entities.value.filter(e =>
    e.platform === 'ecovacs' && !e.disabled_by && e.entity_id.startsWith('vacuum.')
  )
  for (const e of vacEntities) {
    if (connection !== c) return
    await fetchVacuumSegments(e.entity_id)
  }
}

export interface PresenceLogEntry {
  id: string
  time: number
  title: string
  active: boolean
}

export async function fetchPresenceLogs(
  deviceName: string,
  entityIds: string[],
  nameMap: Record<string, string>,
  presenceId?: string,
  hours = 24
): Promise<PresenceLogEntry[]> {
  const c = connection
  if (!c || status.value !== '已连接' || !entityIds.length) return []
  const now = new Date()
  const start = new Date(now.getTime() - hours * 3600 * 1000)
  const startMs = start.getTime()

  const historyRes = await withTimeout(
    c.sendMessagePromise<Record<string, unknown[]>>({
      type: 'history/history_during_period',
      start_time: start.toISOString(),
      end_time: now.toISOString(),
      entity_ids: entityIds,
      minimal_response: false,
      no_attributes: false,
      significant_changes_only: false,
      include_start_time_state: false
    }),
    12000,
    'presence_history_timeout'
  ).catch(() => null)

  if (!historyRes || typeof historyRes !== 'object') return []

  const cleanLabel = (raw: string) =>
    raw.replace(deviceName, '')
      .replace(/^.*?人在传感器\s*/, '')
      .replace(/^\*+\s*/, '')
      .replace(/^(存在传感器|人体传感器|传感器)\s*/, '')
      .trim()

  const milestones = new Set([5, 10, 30, 60])
  const entries: PresenceLogEntry[] = []

  for (const [eid, rows] of Object.entries(historyRes)) {
    if (!Array.isArray(rows)) continue
    const base = cleanLabel(nameMap[eid] || eid)
    let prevState = ''
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as Record<string, unknown>
      const rawState = String(row.s ?? row.state ?? '').trim()
      if (!rawState || rawState === 'unknown' || rawState === 'unavailable') continue
      const attrs = (row.a ?? row.attributes) as Record<string, unknown> | undefined
      const stateTime = eid.startsWith('event.') ? Date.parse(rawState) : NaN
      const lu = typeof row.lc === 'number' ? row.lc * 1000
        : typeof row.lu === 'number' ? row.lu * 1000
          : typeof row.last_changed === 'string' ? Date.parse(row.last_changed)
            : typeof row.last_updated === 'string' ? Date.parse(row.last_updated) : NaN
      const ts = Number.isFinite(stateTime) ? stateTime : lu
      if (!Number.isFinite(ts) || ts < startMs) continue

      if (eid === presenceId || eid.startsWith('binary_sensor.')) {
        if (rawState === prevState) continue
        prevState = rawState
        if (rawState !== 'on' && rawState !== 'off') continue
        entries.push({
          id: `${eid}:${Math.round(ts / 1000)}:${i}`,
          time: ts,
          title: rawState === 'on' ? '检测到有人' : '变为无人',
          active: rawState === 'on'
        })
      } else if (eid.startsWith('event.')) {
        if (rawState === prevState) continue
        prevState = rawState
        const et = typeof attrs?.event_type === 'string' ? attrs.event_type.trim() : ''
        const title = et && !/^(triggered|unknown|unavailable)$/i.test(et)
          ? (base && !et.includes(base) && !/有人|无人|移动|静止|进入|离开/.test(et) ? `${base} · ${et}` : et)
          : (base || '触发感应')
        const active = /有人|移动|进入|接近/.test(title) && !/无人/.test(title)
        entries.push({
          id: `${eid}:${Math.round(ts / 1000)}:${i}`,
          time: ts,
          title,
          active
        })
      } else if (eid.startsWith('sensor.') && /(无人持续时长|有人持续时长)/.test(base)) {
        const num = Number.parseFloat(rawState)
        if (!Number.isFinite(num) || !milestones.has(Math.round(num))) continue
        const key = String(Math.round(num))
        if (key === prevState) continue
        prevState = key
        const isUnoccupied = /无人/.test(base)
        entries.push({
          id: `${eid}:${Math.round(ts / 1000)}:${i}`,
          time: ts,
          title: `${Math.round(num)}分钟持续${isUnoccupied ? '无人' : '有人'}`,
          active: !isUnoccupied
        })
      }
    }
  }

  entries.sort((a, b) => b.time - a.time)
  const deduped: PresenceLogEntry[] = []
  for (const item of entries) {
    const dup = deduped.find(e => e.title === item.title && Math.abs(e.time - item.time) <= 4000)
    if (!dup) deduped.push(item)
  }
  return deduped.slice(0, 40)
}

export interface GasGuardLogEntry {
  id: string
  time: number
  title: string
  tone: 'ok' | 'warn' | 'alert'
}

export async function fetchGasGuardLogs(
  entityIds: string[],
  hours = 168
): Promise<GasGuardLogEntry[]> {
  const c = connection
  if (!c || status.value !== '已连接' || !entityIds.length) return []
  const now = new Date()
  const start = new Date(now.getTime() - hours * 3600 * 1000)
  const startMs = start.getTime()

  const historyRes = await withTimeout(
    c.sendMessagePromise<Record<string, unknown[]>>({
      type: 'history/history_during_period',
      start_time: start.toISOString(),
      end_time: now.toISOString(),
      entity_ids: entityIds,
      minimal_response: false,
      no_attributes: true,
      significant_changes_only: false,
      include_start_time_state: false
    }),
    12000,
    'gas_history_timeout'
  ).catch(() => null)

  if (!historyRes || typeof historyRes !== 'object') return []

  const labelMap: Record<string, string> = {
    normal: '监测正常',
    preheating: '预热',
    preheat: '预热',
    warming: '预热',
    alarm: '气体泄漏报警',
    leak: '气体泄漏报警',
    warning: '浓度异常',
    fault: '设备故障',
    error: '设备故障',
    self_check: '自检中',
    checking: '自检中',
    offline: '设备离线'
  }
  const classifyTone = (title: string): 'ok' | 'warn' | 'alert' => {
    if (/(报警|告警|泄漏|超标|高浓度|故障|alarm|leak|fault|error)/i.test(title)) return 'alert'
    if (/(预热|自检|测试|异常|离线|preheat|warm|check|test|offline)/i.test(title)) return 'warn'
    return 'ok'
  }

  const entries: GasGuardLogEntry[] = []
  for (const [eid, rows] of Object.entries(historyRes)) {
    if (!Array.isArray(rows)) continue
    let prev = ''
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as Record<string, unknown>
      const raw = String(row.s ?? row.state ?? '').trim()
      if (!raw || raw === 'unknown' || raw === 'unavailable') continue
      const title = labelMap[raw.toLowerCase()] ?? raw
      if (title === prev) continue
      prev = title
      const lu = typeof row.lc === 'number' ? row.lc * 1000
        : typeof row.lu === 'number' ? row.lu * 1000
          : typeof row.last_changed === 'string' ? Date.parse(row.last_changed)
            : typeof row.last_updated === 'string' ? Date.parse(row.last_updated) : NaN
      if (!Number.isFinite(lu) || lu < startMs - 1000) continue
      entries.push({
        id: `${eid}:${Math.round(lu / 1000)}:${i}`,
        time: lu,
        title,
        tone: classifyTone(title)
      })
    }
  }

  entries.sort((a, b) => b.time - a.time)
  return entries.slice(0, 30)
}

export interface RelatedAutomation {
  id: string
  name: string
  enabled: boolean
  lastTriggered: number | null
}

export interface RelatedAutomationsResult {
  byEntity: Record<string, string[]>
  byDevice: string[]
  ok: boolean
}

export function resolveAutomation(id: string): RelatedAutomation {
  const st = states.value[id]
  const reg = entities.value.find(e => e.entity_id === id)
  const name = (typeof st?.attributes.friendly_name === 'string' && st.attributes.friendly_name.trim())
    || reg?.name?.trim()
    || reg?.original_name?.trim()
    || id.replace(/^automation\./, '').replace(/_/g, ' ')
  const lt = typeof st?.attributes.last_triggered === 'string' ? Date.parse(st.attributes.last_triggered) : NaN
  return {
    id,
    name,
    enabled: st ? st.state !== 'off' && st.state !== 'unavailable' : !reg?.disabled_by,
    lastTriggered: Number.isFinite(lt) ? lt : null
  }
}

export async function fetchRelatedAutomations(
  deviceId: string,
  entityIds: string[]
): Promise<RelatedAutomationsResult> {
  const c = connection
  if (!c || status.value !== '已连接') {
    return {byEntity: {}, byDevice: [], ok: false}
  }
  type RelatedRes = {automation?: unknown}
  const extractIds = (res: RelatedRes | null): string[] => {
    if (!res || !Array.isArray(res.automation)) return []
    const seen = new Set<string>()
    const out: string[] = []
    for (const v of res.automation) {
      if (typeof v === 'string' && v.startsWith('automation.') && !seen.has(v)) {
        seen.add(v)
        out.push(v)
      }
    }
    return out
  }

  const uniqueEntityIds = [...new Set(entityIds.filter(Boolean))]
  if (!deviceId && !uniqueEntityIds.length) {
    return {byEntity: {}, byDevice: [], ok: true}
  }

  let anyOk = false
  const query = (item_type: 'entity' | 'device', item_id: string) =>
    withTimeout(
      c.sendMessagePromise<RelatedRes>({type: 'search/related', item_type, item_id}),
      8000,
      'related_timeout'
    ).then(res => {
      anyOk = true
      return res
    }).catch(() => null)

  const [deviceRes, ...entityResList] = await Promise.all([
    deviceId ? query('device', deviceId) : Promise.resolve(null),
    ...uniqueEntityIds.map(eid => query('entity', eid))
  ])

  const byEntity: Record<string, string[]> = {}
  const matched = new Set<string>()
  uniqueEntityIds.forEach((eid, idx) => {
    const ids = extractIds(entityResList[idx] ?? null)
    if (ids.length) {
      byEntity[eid] = ids
      for (const id of ids) matched.add(id)
    }
  })

  const byDevice = extractIds(deviceRes).filter(id => !matched.has(id))
  return {byEntity, byDevice, ok: anyOk}
}

const SNAPSHOT_SECRET_KEY = /(token|secret|password|passwd|cookie|auth|picture|url|uri|ip|mac|bssid|ssid|uid|did|serial|sn$|latitude|longitude|gps|attribution|restored|icon|context)/i

export function exportDevDeviceSnapshot() {
  const areaMap = new Map(areas.value.map(a => [a.area_id, a.name]))
  const byDev = new Map<string, Entity[]>()
  for (const e of entities.value) {
    if (!e.device_id || services.has(e.platform)) continue
    const list = byDev.get(e.device_id) ?? []
    list.push(e)
    byDev.set(e.device_id, list)
  }
  const sanitizeAttrs = (attrs: Record<string, unknown> | undefined, sensitiveDevice: boolean) => {
    if (!attrs) return undefined
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(attrs)) {
      if (SNAPSHOT_SECRET_KEY.test(k) || v === null || v === undefined || v === '') continue
      if (sensitiveDevice && !['friendly_name', 'unit_of_measurement', 'device_class', 'options', 'supported_features'].includes(k)) {
        continue
      }
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        out[k] = typeof v === 'string' && v.length > 260 ? v.slice(0, 260) + '…' : v
      } else if (Array.isArray(v) && v.length <= 60) {
        out[k] = v
      } else if (typeof v === 'object' && Object.keys(v as object).length <= 30) {
        out[k] = v
      }
    }
    return Object.keys(out).length ? out : undefined
  }

  const snapshotDevices = devices.value
    .filter(d => d.entry_type !== 'service')
    .flatMap(d => {
      const list = byDev.get(d.id) ?? []
      if (!list.length) return []
      const first = list.find(e => brands[e.platform]) ?? list[0]!
      const name = d.name_by_user || d.name || d.model || '未命名设备'
      const kind = d.model?.split('.')[1] ?? ''
      const isLockOrPresence = kind === 'lock' || /门锁|智能锁|人在传感器/.test(name)
      return [{
        id: d.id,
        name,
        room: areaMap.get(d.area_id || first.area_id || '') || '未分区',
        platform: first.platform,
        brand: platformNames.value.get(first.platform) || first.platform,
        manufacturer: d.manufacturer || '',
        model: d.model || '',
        entities: list.map(e => {
          const st = states.value[e.entity_id]
          const domain = e.entity_id.split('.')[0] ?? ''
          return {
            entity_id: e.entity_id,
            domain,
            name: (typeof st?.attributes.friendly_name === 'string' && st.attributes.friendly_name) || e.name || e.original_name || e.entity_id,
            original_name: e.original_name || '',
            disabled_by: e.disabled_by || null,
            state: isLockOrPresence && domain === 'event' ? '[redacted]' : (st?.state ?? null),
            attributes: sanitizeAttrs(st?.attributes as Record<string, unknown> | undefined, isLockOrPresence)
          }
        })
      }]
    })

  return {
    exportedAt: new Date().toISOString(),
    deviceCount: snapshotDevices.length,
    devices: snapshotDevices
  }
}

export async function cameraStreamUrl(entityId:string) {
  if(!/^camera\.[a-z0-9_]+$/.test(entityId))return ''
  const {url}=await haSendWsMessage<{url:string}>({type:'camera/stream',entity_id:entityId,format:'hls'})
  return /^\/api\/hls\//.test(url) ? hassUrl+url : ''
}

export function printCacheFor(deviceId:string) {
  const device=deviceById.value.get(deviceId)
  return printerCacheRoot(device?.identifiers?.find(([domain])=>domain==='bambu_lab')?.[1])
}

export async function resolvePrintCover(deviceId:string,id:string) {
  const root=printCacheFor(deviceId)
  if(!root || !id.startsWith(root))return ''
  const {url}=await haSendWsMessage<{url:string}>({type:'media_source/resolve_media', media_content_id:id})
  const image=new URL(url,hassUrl)
  if(image.origin!==new URL(hassUrl).origin || !image.pathname.startsWith('/media/local/ha-bambulab/'))return ''
  return image.href
}

export async function signPath(path:string, expires=300):Promise<string | null> {
  const c=connection
  if(!c || status.value!=='已连接' || !path.startsWith('/')) return null
  try {
    const res=await c.sendMessagePromise<{path?:string}>({type:'auth/sign_path', path, expires})
    if(!res?.path || !res.path.startsWith('/')) return null
    return hassUrl + res.path
  } catch {
    return null
  }
}

export async function enableVacuumEntities(entityIds:string[]):Promise<boolean> {
  const c=connection
  if (!c || status.value!=='已连接' || busy.value || !entityIds.length) return false
  const allowPattern=/(工作模式|清扫模式|清洁模式|work.?mode|清扫次数|清洁次数|clean.?count)/i
  const valid=entities.value.filter(e=>
    e.platform==='ecovacs' && !!e.disabled_by && entityIds.includes(e.entity_id) &&
    (allowPattern.test(e.original_name || '') || allowPattern.test(e.entity_id))
  )
  if (!valid.length) return false
  busy.value='enable-vacuum-entities'
  notice.value=''
  try {
    for (const e of valid) {
      await c.sendMessagePromise({type:'config/entity_registry/update', entity_id:e.entity_id, disabled_by:null})
    }
    await new Promise(resolve=>window.setTimeout(resolve, 1000))
    await sync()
    notice.value='已启用清洁模式、效率与次数实体，等待设备同步状态'
    return true
  } catch {
    notice.value='自动启用失败，请在 Home Assistant 小科设备页手动启用'
    return false
  } finally { busy.value='' }
}

export const ECOVACS_V2_FREECLEAN_MODEL = /(?:^|\b)(?:X[2-9]|X1\d|T[2-9]0|N[2-9]0|YIKO)/i

export async function cleanVacuumRooms(id:string, roomIds:string[], cleanings=1, signal?:AbortSignal):Promise<boolean> {
  const card = cards.value.find(c=>c.items.some(i=>i.id===id))
  const item = card?.items.find((i):i is VacuumItem=>i.id===id && !!i.vacuum)
  if (!connection || !card || !item || status.value!=='已连接' || busy.value || item.value==='unavailable') return false
  const cap=item.vacuum
  if (!cap.sendCommand) return false
  const knownIds=new Set([
    ...cap.rooms.map(r=>r.id),
    ...(vacuumSegments.value[id] ?? []).map(s=>s.id.includes('_') ? s.id.split('_').pop()! : s.id)
  ])
  const ordered:string[]=[]
  for (const rid of roomIds) {
    if (knownIds.has(rid) && !ordered.includes(rid)) ordered.push(rid)
  }
  if (!ordered.length) return false
  const passes=Number.isInteger(cleanings) && cleanings>=1 && cleanings<=2 ? cleanings : 1
  const useV2FreeClean=ECOVACS_V2_FREECLEAN_MODEL.test(card.model)
  busy.value=id+':spot_area'
  notice.value=''
  try {
    if (useV2FreeClean) {
      const countItem=card.items.find(i=>i.id.startsWith('number.') && /(清扫次数|清洁次数|clean.?count)/i.test(i.id+' '+i.name))
      if (countItem && countItem.choices.includes(String(passes)) && Number(countItem.value)!==passes) {
        await feedback.send(connection,'number','set_value',{value:passes},{entity_id:countItem.id})
      }
      if(signal?.aborted)return false
      await feedback.send(connection,'vacuum','send_command',{
        command:'clean_V2',
        params:{
          act:'start',
          content:{
            type:'freeClean',
            value:ordered.map(rid=>`1,${rid}`).join(';')
          }
        }
      },{entity_id:id})
    } else {
      await feedback.send(connection,'vacuum','send_command',{
        command:'spot_area',
        params:{rooms:ordered.join(','), cleanings:passes}
      },{entity_id:id})
    }
    return true
  } catch {
    notice.value='区域清扫发送失败，请检查设备连接'
    return false
  } finally { busy.value='' }
}

export async function runVacuum(id:string, action:VacuumAction, fanSpeed?:string, signal?:AbortSignal) {
  const card = cards.value.find(c=>c.items.some(i=>i.id===id))
  const item = card?.items.find((i):i is VacuumItem=>i.id===id && !!i.vacuum)
  if (!connection || !card || !item || status.value!=='已连接' || busy.value || item.value==='unavailable') return
  const cap=item.vacuum
  const allowed=action==='start' ? cap.start
    : action==='pause' ? cap.pause
    : action==='stop' ? cap.stop
    : action==='return_to_base' || action==='stop_and_return' ? cap.returnHome
    : action==='locate' ? cap.locate
    : action==='set_fan_speed' && !!fanSpeed && cap.fanSpeeds.includes(fanSpeed) && cap.fanSpeed!==fanSpeed
  if (!allowed) return
  busy.value=id+':'+action
  notice.value=''
  try {
    if (action==='stop_and_return') {
      if (cap.stop && ['cleaning','paused','returning'].includes(item.value)) {
        await feedback.send(connection,'vacuum','stop',{},{entity_id:id})
        await new Promise(resolve=>window.setTimeout(resolve,450))
      }
      if(signal?.aborted)return false
      await feedback.send(connection,'vacuum','return_to_base',{},{entity_id:id})
    } else {
      const data=action==='set_fan_speed' ? {fan_speed:fanSpeed} : {}
      await feedback.send(connection,'vacuum',action,data,{entity_id:id})
    }
    return true
  } catch { notice.value='操作失败，请检查设备连接' }
  finally { busy.value='' }
}

async function invokeControl(busyKey: string, domain: string, service: string, data: Record<string, unknown>, entityId: string): Promise<boolean> {
  if (!connection || status.value !== '已连接' || busy.value) return false
  busy.value = busyKey
  notice.value = ''
  try {
    await feedback.send(connection, domain, service, data, {entity_id: entityId})
    return true
  } catch {
    notice.value = '操作失败，请检查设备连接'
    return false
  } finally {
    busy.value = ''
  }
}

export async function setNumberValue(id: string, value: number): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find(i => i.id === id)
  if (!item?.range || !id.startsWith('number.') || item.value === 'unavailable') return false
  const {min, max, step} = item.range
  if (!Number.isFinite(value) || value < min - 1e-6 || value > max + 1e-6) return false
  const snapped = Math.max(min, Math.min(max, Number((Math.round((value - min) / step) * step + min).toFixed(4))))
  if (Number(item.value) === snapped) return false
  return invokeControl(id, 'number', 'set_value', {value: snapped}, id)
}

export async function controlClimate(
  id: string,
  action: 'hvac_mode' | 'preset_mode' | 'temperature' | 'fan_mode' | 'swing_mode' | 'turn_on' | 'turn_off',
  value?: string | number
): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find((i): i is ClimateItem => i.id === id && !!i.climate)
  if (!item || item.value === 'unavailable') return false
  const c = item.climate
  if (action === 'turn_on') return c.canTurnOn ? invokeControl(id + ':on', 'climate', 'turn_on', {}, id) : false
  if (action === 'turn_off') return c.canTurnOff ? invokeControl(id + ':off', 'climate', 'turn_off', {}, id) : false
  if (action === 'hvac_mode' && typeof value === 'string' && c.hvacModes.includes(value) && c.hvacMode !== value) {
    return invokeControl(id + ':mode', 'climate', 'set_hvac_mode', {hvac_mode: value}, id)
  }
  if (action === 'preset_mode' && typeof value === 'string' && c.presetModes.includes(value) && (c.presetMode !== value || c.hvacMode === 'off')) {
    return invokeControl(id + ':preset', 'climate', 'set_preset_mode', {preset_mode: value}, id)
  }
  if (action === 'temperature' && typeof value === 'number' && c.canTargetTemp && value >= c.minTemp && value <= c.maxTemp && c.targetTemp !== value) {
    return invokeControl(id + ':temp', 'climate', 'set_temperature', {temperature: value}, id)
  }
  if (action === 'fan_mode' && typeof value === 'string' && c.fanModes.includes(value) && c.fanMode !== value) {
    return invokeControl(id + ':fan', 'climate', 'set_fan_mode', {fan_mode: value}, id)
  }
  if (action === 'swing_mode' && typeof value === 'string' && c.swingModes.includes(value) && c.swingMode !== value) {
    return invokeControl(id + ':swing', 'climate', 'set_swing_mode', {swing_mode: value}, id)
  }
  return false
}

export async function controlWaterHeater(
  id: string,
  action: 'turn_on' | 'turn_off' | 'temperature' | 'operation_mode',
  value?: string | number
): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find((i): i is WaterHeaterItem => i.id === id && !!i.waterHeater)
  if (!item || item.value === 'unavailable') return false
  const w = item.waterHeater
  if (action === 'turn_on') return w.canPower ? invokeControl(id + ':on', 'water_heater', 'turn_on', {}, id) : false
  if (action === 'turn_off') return w.canPower ? invokeControl(id + ':off', 'water_heater', 'turn_off', {}, id) : false
  if (action === 'temperature' && typeof value === 'number' && w.canTargetTemp && value >= w.minTemp && value <= w.maxTemp && w.targetTemp !== value) {
    return invokeControl(id + ':temp', 'water_heater', 'set_temperature', {temperature: value}, id)
  }
  if (action === 'operation_mode' && typeof value === 'string' && w.modes.includes(value) && w.mode !== value) {
    return invokeControl(id + ':mode', 'water_heater', 'set_operation_mode', {operation_mode: value}, id)
  }
  return false
}

let cachedServicesConn: Connection | undefined
let cachedServices: Record<string, Record<string, unknown>> | null = null

export async function hasHaService(domain: string, service: string): Promise<boolean> {
  const c = connection
  if (!c || status.value !== '已连接') return false
  if (cachedServicesConn !== c || !cachedServices) {
    const res = await withTimeout(
      c.sendMessagePromise<Record<string, Record<string, unknown>>>({type: 'get_services'}),
      8000,
      'services_timeout'
    ).catch(() => null)
    if (connection === c && res && typeof res === 'object') {
      cachedServicesConn = c
      cachedServices = res
    }
  }
  return Boolean(cachedServices?.[domain]?.[service])
}

export async function setHaierWaterHeaterTemp(cardId: string, temp: number): Promise<boolean> {
  const card = cards.value.find(c => c.id === cardId && c.brandKey === 'haier' && c.applianceType === 'water_heater')
  if (!card?.haierDeviceId || !connection || status.value !== '已连接' || busy.value) return false
  const rounded = Math.round(temp)
  if (!Number.isFinite(rounded) || rounded < 35 || rounded > 80) return false
  busy.value = cardId + ':temp'
  notice.value = ''
  try {
    await feedback.send(connection, 'haier', 'send_raw_command', {
      device_id: card.haierDeviceId,
      attrs: {targetTemperature: String(rounded)}
    })
    return true
  } catch {
    notice.value = '调温失败，请确认已关闭云智能且设备在线'
    return false
  } finally {
    busy.value = ''
  }
}

export async function controlFan(
  id: string,
  action: 'turn_on' | 'turn_off' | 'percentage' | 'preset_mode' | 'oscillate',
  value?: string | number | boolean
): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find((i): i is FanItem => i.id === id && !!i.fan)
  if (!item || item.value === 'unavailable') return false
  const f = item.fan
  if (action === 'turn_on') return invokeControl(id + ':on', 'fan', 'turn_on', {}, id)
  if (action === 'turn_off') return invokeControl(id + ':off', 'fan', 'turn_off', {}, id)
  if (action === 'percentage' && typeof value === 'number' && f.canSpeed && value >= 0 && value <= 100 && f.percentage !== value) {
    return invokeControl(id + ':pct', 'fan', 'set_percentage', {percentage: Math.round(value)}, id)
  }
  if (action === 'preset_mode' && typeof value === 'string' && f.presetModes.includes(value) && f.presetMode !== value) {
    return invokeControl(id + ':preset', 'fan', 'set_preset_mode', {preset_mode: value}, id)
  }
  if (action === 'oscillate' && typeof value === 'boolean' && f.canOscillate && f.oscillating !== value) {
    return invokeControl(id + ':osc', 'fan', 'oscillate', {oscillating: value}, id)
  }
  return false
}

export async function controlHumidifier(
  id: string,
  action: 'turn_on' | 'turn_off' | 'humidity' | 'mode',
  value?: string | number
): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find((i): i is HumidifierItem => i.id === id && !!i.humidifier)
  if (!item || item.value === 'unavailable') return false
  const h = item.humidifier
  if (action === 'turn_on') return invokeControl(id + ':on', 'humidifier', 'turn_on', {}, id)
  if (action === 'turn_off') return invokeControl(id + ':off', 'humidifier', 'turn_off', {}, id)
  if (action === 'humidity' && typeof value === 'number' && value >= h.minHumidity && value <= h.maxHumidity && h.targetHumidity !== value) {
    return invokeControl(id + ':hum', 'humidifier', 'set_humidity', {humidity: Math.round(value)}, id)
  }
  if (action === 'mode' && typeof value === 'string' && h.modes.includes(value) && h.mode !== value) {
    return invokeControl(id + ':mode', 'humidifier', 'set_mode', {mode: value}, id)
  }
  return false
}

export async function controlCover(
  id: string,
  action: 'open_cover' | 'close_cover' | 'stop_cover' | 'set_cover_position',
  position?: number
): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find((i): i is CoverItem => i.id === id && !!i.cover)
  if (!item || item.value === 'unavailable') return false
  const c = item.cover
  if (action === 'open_cover') return c.canOpen ? invokeControl(id + ':open', 'cover', 'open_cover', {}, id) : false
  if (action === 'close_cover') return c.canClose ? invokeControl(id + ':close', 'cover', 'close_cover', {}, id) : false
  if (action === 'stop_cover') return c.canStop ? invokeControl(id + ':stop', 'cover', 'stop_cover', {}, id) : false
  if (action === 'set_cover_position' && typeof position === 'number' && c.canPosition && position >= 0 && position <= 100 && c.position !== position) {
    return invokeControl(id + ':pos', 'cover', 'set_cover_position', {position: Math.round(position)}, id)
  }
  return false
}

export async function controlMedia(
  id: string,
  action: 'turn_on' | 'turn_off' | 'media_play_pause' | 'media_previous_track' | 'media_next_track' | 'volume_set' | 'volume_mute' | 'select_source',
  value?: number | boolean | string
): Promise<boolean> {
  const item = cards.value.flatMap(c => c.items).find((i): i is MediaItem => i.id === id && !!i.media)
  if (!item || item.value === 'unavailable') return false
  const m = item.media
  if (action === 'turn_on') return m.canTurnOn ? invokeControl(id + ':on', 'media_player', 'turn_on', {}, id) : false
  if (action === 'turn_off') return m.canTurnOff ? invokeControl(id + ':off', 'media_player', 'turn_off', {}, id) : false
  if (action === 'media_play_pause') return (m.canPlay || m.canPause) ? invokeControl(id + ':play', 'media_player', 'media_play_pause', {}, id) : false
  if (action === 'media_previous_track') return m.canPrev ? invokeControl(id + ':prev', 'media_player', 'media_previous_track', {}, id) : false
  if (action === 'media_next_track') return m.canNext ? invokeControl(id + ':next', 'media_player', 'media_next_track', {}, id) : false
  if (action === 'volume_set' && typeof value === 'number' && m.canVolume && value >= 0 && value <= 100) {
    return invokeControl(id + ':vol', 'media_player', 'volume_set', {volume_level: Number((value / 100).toFixed(2))}, id)
  }
  if (action === 'volume_mute' && typeof value === 'boolean' && m.canMute) {
    return invokeControl(id + ':mute', 'media_player', 'volume_mute', {is_volume_muted: value}, id)
  }
  if (action === 'select_source' && typeof value === 'string' && m.canSelectSource && m.sourceList.includes(value) && m.source !== value) {
    return invokeControl(id + ':src', 'media_player', 'select_source', {source: value}, id)
  }
  return false
}

export async function pressButton(id:string) {
  const item = cards.value.flatMap(c=>c.items).find(i=>i.id===id)
  if (!connection || !item?.pressable || status.value!=='已连接' || busy.value) return
  busy.value=id
  notice.value=''
  try {
    await feedback.send(connection,'button','press',{},{entity_id:id})
    return true
  } catch { notice.value='操作失败，请检查设备连接' }
  finally { busy.value='' }
}

export async function startRiceCooker(notifyId: string, mode: 1 | 2 | 3 | 4): Promise<boolean> {
  if (![1, 2, 3, 4].includes(mode) || !notifyId.startsWith('notify.')) return false
  const card = cards.value.find(c => c.applianceType === 'cooker' && c.items.some(i => i.id === notifyId))
  const item = card?.items.find(i => i.id === notifyId)
  if (!item || !/(start_cook|开始烹饪)/i.test(item.id + ' ' + item.name) || /自检|check|setting|log/i.test(item.id + ' ' + item.name)) {
    return false
  }
  return invokeControl(notifyId + ':' + mode, 'notify', 'send_message', {message: JSON.stringify([mode])}, notifyId)
}

export async function startKettleMode(
  textId: string,
  params: {heatTemp: number, keepWarm: boolean, keepWarmTemp: number, keepWarmMins: number}
): Promise<boolean> {
  if (!textId.startsWith('text.')) return false
  const card = cards.value.find(c => c.applianceType === 'kettle' && c.items.some(i => i.id === textId))
  const item = card?.items.find(i => i.id === textId)
  if (!item || !/(heat_mode|boil_mode|通用模式-加热|通用模式-煮沸)/i.test(item.id + ' ' + item.name)) {
    return false
  }
  const heatTemp = Math.round(params.heatTemp)
  const keepWarm = params.keepWarm ? 1 : 0
  const keepWarmTemp = Math.round(params.keepWarmTemp)
  const keepWarmMins = Math.round(params.keepWarmMins)
  if (heatTemp < 40 || heatTemp > 99 || keepWarmTemp < 35 || keepWarmTemp > 99 || keepWarmMins < 60 || keepWarmMins > 1440) {
    return false
  }
  const value = `${heatTemp},${keepWarm},${keepWarmTemp},${keepWarmMins}`
  return invokeControl(textId, 'text', 'set_value', {value}, textId)
}

const UNSAFE_SPEAKER_DIRECTIVE = /(门锁|智能锁|开锁|开门|解锁|反锁|撤防|报警|告警|恢复出厂|重置)/

export async function playSpeakerText(notifyId: string, text: string): Promise<boolean> {
  const clean = text.trim().slice(0, 200)
  if (!clean || !notifyId.startsWith('notify.')) return false
  const card = cards.value.find(c => c.applianceType === 'media' && c.items.some(i => i.id === notifyId))
  const item = card?.items.find(i => i.id === notifyId)
  if (!item || !/(play_text|播放文本)/i.test(item.id + ' ' + item.name)) return false
  return invokeControl(notifyId + ':tts', 'notify', 'send_message', {message: JSON.stringify([clean])}, notifyId)
}

export async function executeSpeakerDirective(notifyId: string, text: string, silent = true): Promise<boolean> {
  const clean = text.trim().slice(0, 120)
  if (!clean || !notifyId.startsWith('notify.')) return false
  if (UNSAFE_SPEAKER_DIRECTIVE.test(clean)) {
    notice.value = '出于安全考虑，不支持通过音箱指令操作门锁、安防或重置类功能'
    return false
  }
  const card = cards.value.find(c => c.applianceType === 'media' && c.items.some(i => i.id === notifyId))
  const item = card?.items.find(i => i.id === notifyId)
  if (!item || !/(execute_text_directive|执行文本指令)/i.test(item.id + ' ' + item.name)) return false
  return invokeControl(notifyId + ':dir', 'notify', 'send_message', {message: JSON.stringify([clean, Boolean(silent)])}, notifyId)
}

export async function stopSpeakerAlarm(buttonId: string): Promise<boolean> {
  if (!buttonId.startsWith('button.')) return false
  const card = cards.value.find(c => c.applianceType === 'media' && c.items.some(i => i.id === buttonId))
  const item = card?.items.find(i => i.id === buttonId)
  if (!item || !/(stop_alarm|停止闹钟)/i.test(item.id + ' ' + item.name)) return false
  return invokeControl(buttonId, 'button', 'press', {}, buttonId)
}

let runRule = createRuleGuard()

export async function activateScene(sceneId: string): Promise<boolean> {
  const st = states.value[sceneId]
  if (!st || st.state === 'unavailable') return false
  const domain = sceneId.startsWith('script.') ? 'script' : sceneId.startsWith('scene.') ? 'scene' : ''
  if (!domain) return false
  const session = connection
  const socket = session?.socket
  try {
    return await runRule(sceneId, st, async () => {
      if (domain === 'script') await checkRuleAccess('script',sceneId)
      if (session !== connection || !session?.connected || session.socket !== socket) return false
      return invokeControl(sceneId, domain, 'turn_on', {}, sceneId)
    })
  } catch (err) {
    notice.value = err instanceof Error ? err.message : '场景执行未确认'
    return false
  }
}

// Decoupled HA config & service bridge for Smart Automations / Scripts (two-way HA sync)
function checkPermission(payload:unknown) {
  if ((restrictMeters || !features.phonePush) && !permitsPayload(features,payload,deniedEntities)) {
    throw new Error('当前版本未开放此功能')
  }
}

// 已存在的规则也要复核。只限制启用和运行，保留停用、删除入口。
async function checkRuleAccess(domain:string, id:string) {
  if (!restrictMeters && features.phonePush) return
  if (!registryLoaded.value || !statesReceived || !id.startsWith(domain+'.')) throw new Error('请等待设备同步')
  if (domain === 'script') {
    const script = await haRequestConfig('/api/config/script/config/'+encodeURIComponent(id.slice(7)))
    if (!script) throw new Error('无法核验场景')
    checkPermission(script)
  } else if (domain === 'automation') {
    const result = await haSendWsMessage<{config?:unknown}>({type:'automation/config',entity_id:id})
    if (!result?.config) throw new Error('无法核验自动化')
    checkPermission(result.config)
  }
}

export async function haRequestConfig<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  if ((restrictMeters || !features.phonePush) && typeof init.body === 'string') {
    if (!registryLoaded.value || !statesReceived) throw new Error('请等待设备同步')
    checkPermission(JSON.parse(init.body))
  }
  if (!auth || !hassUrl || status.value !== '已连接') {
    throw new Error('中枢未连接，请稍后重试')
  }
  const current = auth
  if (current.expired) await current.refreshAccessToken()
  if (auth !== current) throw new Error('账号已切换，请重新核对')
  const token = current.accessToken
  if (!token) throw new Error('登录状态已过期，请重新登录')
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 12000)
  try {
    const res = await fetch(`${hassUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? {'Content-Type': 'application/json'} : {}),
        ...(init.headers as Record<string, string> | undefined)
      },
      redirect: 'error',
      signal: controller.signal
    })
    if (!res.ok) {
      throw new Error(`HA 请求失败（HTTP ${res.status}）`)
    }
    const text = await res.text()
    return (text ? JSON.parse(text) : null) as T
  } catch (err) {
    if (init.method && init.method !== 'GET' && (err instanceof TypeError || err instanceof DOMException || err instanceof SyntaxError)) {
      throw new Error('写入结果未确认，请先核对中枢列表，避免重复保存')
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('请求 HA 超时，请检查中枢连接后重试')
    }
    if (err instanceof TypeError) {
      throw new Error('浏览器拦截了跨域写入请求，请在 HA「设置 → 系统 → 网络」中配置 CORS 允许来源后重试')
    }
    throw err
  } finally {
    window.clearTimeout(timer)
  }
}

// 短暂监听一次性任务的回执，避免把请求发出误当作中枢已开始计时。
export async function waitForTimerEvent(event:string,send:()=>Promise<unknown>) {
  const c=connection
  if(!c||!c.connected||status.value!=='已连接') throw new Error('offline')
  let done!:()=>void
  const ack=new Promise<void>(resolve=>{done=resolve})
  const subscription=c.subscribeEvents(()=>done(),event)
  try {
    await withTimeout(subscription,3000)
    if(connection!==c||!c.connected) throw new Error('offline')
    await withTimeout(Promise.race([ack,send().then(()=>ack)]),4000)
  } finally {
    void subscription.then(unsub=>unsub()).catch(()=>{})
  }
}

export async function haSendWsMessage<T = unknown>(payload: Record<string, unknown>, timeoutMs = 10000): Promise<T> {
  checkPermission(payload)
  const c = connection
  if (!c || status.value !== '已连接') throw new Error('中枢未连接')
  return withTimeout(c.sendMessagePromise<T>(payload as {type: string} & Record<string, unknown>), timeoutMs, 'ha_ws_timeout')
}

export async function haCallHaService(
  domain: string,
  service: string,
  data: Record<string, unknown> = {},
  target?: {entity_id?: string | string[]}
): Promise<void> {
  checkPermission([domain+'.'+service,data,target])
  const c = connection
  if (!c || status.value !== '已连接') throw new Error('中枢未连接')
  const socket = c.socket
  const send = () => withTimeout(callService(c, domain, service, data, target), 10000, 'ha_service_timeout')
  if (['script','automation'].includes(domain) && ['turn_on','trigger'].includes(service)) {
    const id = target?.entity_id
    if (typeof id !== 'string' || !id.startsWith(domain+'.')) throw new Error('请指定单条规则')
    await checkRuleAccess(domain,id)
    if (connection !== c || !c.connected || c.socket !== socket) throw new Error('连接已变化，请重新核对')
    if (service === 'trigger' || domain === 'script') {
      await runRule(id, states.value[id], send)
      return
    }
  }
  await send()
}

export async function refreshUtilityEntities(entityIds: string[]): Promise<boolean> {
  const ids = [...new Set(entityIds.filter(id => id.startsWith('sensor.')))]
  if (!ids.length) return false
  checkPermission(['homeassistant.update_entity', {}, {entity_id: ids}])
  const c = connection
  if (!c || status.value !== '已连接') throw new Error('中枢未连接')
  await withTimeout(
    callService(c, 'homeassistant', 'update_entity', {}, {entity_id: ids}),
    25000,
    'ha_refresh_timeout'
  )
  return true
}

export async function toggle(id:string, choice?:string) {
  const item = cards.value.flatMap(c=>c.items).find(i=>i.id===id)
  if (!connection || !item || status.value!=='已连接') return
  const domain=id.split('.')[0]!
  if ((domain==='light' || (domain==='switch' && item.light)) && choice===undefined && item.toggle) {
    if (item.powerBusy) return
    notice.value=''
    return lightCommands.power(connection,[id],item.value==='off'?'on':'off')
  }
  if (busy.value) return
  let service:string
  let data:object={}
  if (choice!==undefined) {
    if (!item.choices.includes(choice) || item.value===choice || (domain==='number' && Number(item.value)===Number(choice))) return
    service=domain==='select'?'select_option':'set_value'
    data=domain==='select'?{option:choice}:{value:Number(choice)}
  } else {
    if (!item.toggle) return
    const on=item.value==='off'
    service=on?'turn_on':'turn_off'
  }
  busy.value=id
  notice.value=''
  try {
    await feedback.send(connection,domain,service,data, {entity_id:id})
    return true
  } catch { notice.value='操作失败，请检查设备连接' }
  finally {busy.value=''}
}
window.addEventListener('pageshow', event=>{
  if (switchingAccount.value) {
    switchingAccount.value = false
    write(switchKey, null)
    write(preference, null)
    if (notice.value === '正在前往授权页面…') notice.value = ''
  }
  if (event.persisted) syncOnReturn()
  if (event.persisted && !auth && status.value==='连接中') status.value='未连接'
})
if (new URLSearchParams(location.search).has('auth_callback')) {
  if (home) void login()
  else {
    write(switchKey, null)
    write(preference, null)
    history.replaceState(null,'',location.pathname)
    notice.value='未找到中枢地址，请在同一浏览器中重新授权。'
  }
} else if (home) {
  write(switchKey, null)
  write(preference, null)
  const temporary = read(key)
  const token = temporary || read(key, true)
  if (token) {
    restoreStoredSession(token, !temporary)
    void login()
  }
}

window.addEventListener('storage', event => {
  if (!remember.value || !auth || event.storageArea !== localStorage) return
  if (event.key !== key && event.key !== null) return
  if (event.newValue === auth.data.refresh_token) return
  clearSession(false)
  if (event.newValue) location.reload()
  else notice.value = '此设备已退出登录。'
})
