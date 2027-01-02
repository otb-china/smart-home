<script setup lang="ts">
import {features} from './features'
import {computed, nextTick, onBeforeUnmount, ref, watch} from 'vue'
import {Zap, Bell, ChevronLeft, ChevronRight, ChevronDown, Check, ChevronsUpDown, Pencil, RefreshCw, SlidersHorizontal} from 'lucide-vue-next'
import {useBackLayer} from './backStack'
import {gasMonthLabel} from './utilityAccounts'
import {utilityAccounts, haSendWsMessage, refreshUtilityEntities, notice, type ElectricityAccount} from './home'
import {analyze, fmt, periods, todayCN, type Period, type EnergyData} from './energyAnalysis'
import {saveMeterAlias, accountName} from './preferences'
import {ENERGY_CARD_ID, type Size} from './cardLayout'
import {vSheetDismiss} from './sheetDismiss'

const props = withDefaults(defineProps<{
  accounts: readonly ElectricityAccount[]
  online: boolean
  syncing?: boolean
  cardSize?: Size
  cardEditing?: boolean
  cardSelected?: boolean
}>(), {
  cardSize: 'wide',
  cardEditing: false,
  cardSelected: false
})

const emit = defineEmits<{
  edit: []
  select: []
  resize: []
  drag: [event: PointerEvent, resize: boolean, el: HTMLElement]
}>()

const opened = ref(false)
useBackLayer(opened,()=>{ opened.value=false })
const activeIdx = ref(0)
const utilityId = ref('')
const utilityFocus = ref('')
const activeUtility = computed(()=>utilityAccounts.value.find(a=>a.id===utilityId.value)
  ?? (!props.accounts.length ? utilityAccounts.value[0] : undefined))
const meterCount = computed(()=>props.accounts.length+utilityAccounts.value.length)
const activeTabIndex = computed(() => {
  if (activeUtility.value) {
    const idx = utilityAccounts.value.findIndex(u => u.id === activeUtility.value!.id)
    return props.accounts.length + Math.max(0, idx)
  }
  return Math.min(activeIdx.value, Math.max(0, props.accounts.length - 1))
})

const sheetEl = ref<HTMLElement>()
const stageEl = ref<HTMLElement>()
const tabsEl = ref<HTMLElement>()
let tabAnim: Animation | null = null
let tabSwipe: {
  startX: number
  startY: number
  lastDx: number
  lastOffset: number
  lastOpacity: number
  width: number
  canLeft: boolean
  canRight: boolean
  lock: '' | 'x' | 'y'
  samples: {x: number; t: number}[]
} | null = null

function swallowTabSwipeClick(e: MouseEvent) {
  e.preventDefault()
  e.stopImmediatePropagation()
}

function animateTabStage(keyframes: Keyframe[], duration: number) {
  const el = stageEl.value
  if (!el) return
  tabAnim?.cancel()
  tabAnim = null
  el.style.transform = ''
  el.style.opacity = ''
  el.style.willChange = ''
  if (typeof el.animate !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const anim = el.animate(keyframes, {duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)'})
  tabAnim = anim
  anim.onfinish = () => { if (tabAnim === anim) tabAnim = null }
  anim.oncancel = () => { if (tabAnim === anim) tabAnim = null }
}

function finishTabSwitch(prev: number, next: number, fromSwipe: boolean) {
  void nextTick(() => {
    const el = tabsEl.value?.children[next] as HTMLElement | undefined
    el?.scrollIntoView({behavior: 'smooth', inline: 'nearest', block: 'nearest'})
    if (sheetEl.value && sheetEl.value.scrollTop > 0) sheetEl.value.scrollTop = 0
    if (next !== prev) {
      const dir = next > prev ? 1 : -1
      const dist = fromSwipe ? 52 : 30
      animateTabStage(
        [{transform: `translate3d(${dir * dist}px, 0, 0)`, opacity: fromSwipe ? 0.5 : 0.7}, {transform: 'translate3d(0, 0, 0)', opacity: 1}],
        fromSwipe ? 200 : 180
      )
    }
  })
}

function selectUtility(id:string, animate = false, fromSwipe = false) {
  const prev = activeTabIndex.value
  const uIdx = utilityAccounts.value.findIndex(u => u.id === id)
  const next = uIdx >= 0 ? props.accounts.length + uIdx : prev
  renaming.value=false
  utilityId.value=id
  utilityFocus.value=''
  const wasOpen = opened.value
  opened.value=true
  if (animate && wasOpen && next !== prev) finishTabSwitch(prev, next, fromSwipe)
}

function switchTabByIndex(nextIdx: number, fromSwipe = false) {
  if (nextIdx < 0 || nextIdx >= meterCount.value || nextIdx === activeTabIndex.value) return
  if (nextIdx < props.accounts.length) {
    selectMeter(nextIdx, true, fromSwipe)
  } else {
    const util = utilityAccounts.value[nextIdx - props.accounts.length]
    if (util) selectUtility(util.id, true, fromSwipe)
  }
}

function tabSwipeVelocity(samples: {x: number; t: number}[]) {
  if (samples.length < 2) return 0
  const end = samples[samples.length - 1]!
  let ref = samples[0]!
  for (let i = samples.length - 2; i >= 0; i--) {
    ref = samples[i]!
    if (end.t - ref.t >= 45) break
  }
  const dt = end.t - ref.t
  return dt < 4 ? 0 : (end.x - ref.x) / dt
}

function onSheetTouchStart(e: TouchEvent) {
  if (e.touches.length !== 1 || meterCount.value <= 1) { tabSwipe = null; return }
  const touch = e.touches[0]!
  // Leave viewport edges free for HarmonyOS / iOS system back gesture
  if (touch.clientX < 20 || touch.clientX > window.innerWidth - 20) { tabSwipe = null; return }
  if (e.target instanceof Element && e.target.closest('.line-wrap,input,textarea,select,.meter-tabs,[data-no-tab-swipe]')) {
    tabSwipe = null
    return
  }
  const idx = activeTabIndex.value
  tabSwipe = {
    startX: touch.clientX,
    startY: touch.clientY,
    lastDx: 0,
    lastOffset: 0,
    lastOpacity: 1,
    width: stageEl.value?.offsetWidth || window.innerWidth || 360,
    canLeft: idx > 0,
    canRight: idx < meterCount.value - 1,
    lock: '',
    samples: [{x: touch.clientX, t: performance.now()}]
  }
}

function onSheetTouchMove(e: TouchEvent) {
  if (!tabSwipe || e.touches.length !== 1 || meterCount.value <= 1) { onSheetTouchEnd(true); return }
  if (sheetEl.value?.style.transform) { onSheetTouchEnd(true); return }
  const touch = e.touches[0]!
  const dx = touch.clientX - tabSwipe.startX
  const dy = touch.clientY - tabSwipe.startY
  if (!tabSwipe.lock) {
    if (Math.hypot(dx, dy) < 7) return
    if (Math.abs(dx) > Math.abs(dy) * 1.15) {
      tabSwipe.lock = 'x'
      tabAnim?.cancel()
      tabAnim = null
      if (stageEl.value) stageEl.value.style.willChange = 'transform, opacity'
    } else {
      tabSwipe.lock = 'y'
      return
    }
  }
  if (tabSwipe.lock !== 'x') return
  tabSwipe.lastDx = dx
  const now = performance.now()
  tabSwipe.samples.push({x: touch.clientX, t: now})
  while (tabSwipe.samples.length > 6 && now - tabSwipe.samples[0]!.t > 80) tabSwipe.samples.shift()

  const atBoundary = (dx > 0 && !tabSwipe.canLeft) || (dx < 0 && !tabSwipe.canRight)
  const abs = Math.abs(dx)
  const offset = atBoundary
    ? Math.sign(dx) * (1 - 1 / (1 + abs / 110)) * 38
    : Math.sign(dx) * Math.min(tabSwipe.width * 0.54, abs <= 140 ? abs * 0.82 : 115 + (abs - 140) * 0.4)
  const opacity = atBoundary ? 1 : Math.max(0.7, 1 - Math.abs(offset) / (tabSwipe.width * 1.15))
  tabSwipe.lastOffset = offset
  tabSwipe.lastOpacity = opacity
  const el = stageEl.value
  if (el) {
    el.style.transform = `translate3d(${offset.toFixed(1)}px, 0, 0)`
    el.style.opacity = opacity.toFixed(3)
  }
  if (e.cancelable) e.preventDefault()
}

function onSheetTouchEnd(cancelled = false) {
  const s = tabSwipe
  tabSwipe = null
  if (!s || s.lock !== 'x') return

  if (Math.abs(s.lastDx) > 10) {
    window.addEventListener('click', swallowTabSwipeClick, {capture: true, once: true})
    window.setTimeout(() => window.removeEventListener('click', swallowTabSwipeClick, true), 110)
  }

  if (!cancelled && meterCount.value > 1) {
    const vx = tabSwipeVelocity(s.samples)
    const flickBack = (s.lastDx > 0 && vx < -0.25) || (s.lastDx < 0 && vx > 0.25)
    const threshold = Math.min(50, Math.max(36, s.width * 0.13))
    if (!flickBack && (Math.abs(s.lastDx) >= threshold || (Math.abs(s.lastDx) >= 16 && Math.abs(vx) >= 0.26))) {
      const dir = s.lastDx < 0 ? 1 : -1
      const next = activeTabIndex.value + dir
      if (next >= 0 && next < meterCount.value) {
        switchTabByIndex(next, true)
        return
      }
    }
  }

  animateTabStage(
    [{transform: `translate3d(${s.lastOffset.toFixed(1)}px, 0, 0)`, opacity: s.lastOpacity}, {transform: 'translate3d(0, 0, 0)', opacity: 1}],
    190
  )
}

onBeforeUnmount(() => {
  tabAnim?.cancel()
  tabAnim = null
})
const renaming = ref(false)
const aliasDraft = ref('')
const aliasInput = ref<HTMLInputElement>()

// Multi-period trend & household alert archive (from qiguang_energy)
const energyData = ref<EnergyData>()
const archiveBusy = ref(false)
const archiveError = ref('')
const today = ref(todayCN())
const period = ref<Period>('月')
const offset = ref(0)
const focusDay = ref('')
const alertsOpen = ref(false)
const pushOpen = ref(false)

watch(() => props.accounts.length, len => {
  if (!len && !utilityAccounts.value.length) opened.value = false
  if (activeIdx.value >= len) activeIdx.value = 0
})

async function loadArchive() {
  if (!props.online || !props.accounts.length || archiveBusy.value) return
  archiveBusy.value = true
  today.value = todayCN()
  try {
    energyData.value = await haSendWsMessage<EnergyData>({type: 'qiguang_energy/summary'})
    archiveError.value = ''
  } catch {
    // 若中枢未安装 qiguang_energy，仍使用现有电表日常读数，不阻断展示
  } finally {
    archiveBusy.value = false
  }
}

watch(opened, isOpen => {
  if (!isOpen) {
    renaming.value = false
    tabSwipe = null
    tabAnim?.cancel()
    tabAnim = null
    return
  }
  offset.value = 0
  focusDay.value = ''
  utilityFocus.value = ''
  void loadArchive()
})

watch(() => props.online, isOnline => {
  if (isOnline && opened.value && !energyData.value) void loadArchive()
})

watch([period, activeIdx], () => {
  offset.value = 0
  focusDay.value = ''
})

watch(offset, () => {
  focusDay.value = ''
})

const activeAccount = computed(() => props.accounts[activeIdx.value] ?? props.accounts[0])

const REFRESH_COOLDOWN_MS = 30_000
const refreshingScope = ref('')
const cooldownUntil = ref<Record<string, number>>({})
const cooldownNow = ref(Date.now())
let cooldownTimer: number | undefined

function syncCooldownTimer() {
  const now = Date.now()
  cooldownNow.value = now
  const hasActive = Object.values(cooldownUntil.value).some(ts => ts > now)
  if (hasActive && cooldownTimer === undefined) {
    cooldownTimer = window.setInterval(() => {
      const t = Date.now()
      cooldownNow.value = t
      if (!Object.values(cooldownUntil.value).some(ts => ts > t)) {
        window.clearInterval(cooldownTimer)
        cooldownTimer = undefined
      }
    }, 1000)
  } else if (!hasActive && cooldownTimer !== undefined) {
    window.clearInterval(cooldownTimer)
    cooldownTimer = undefined
  }
}

const currentRefreshScope = computed(() =>
  activeUtility.value ? `util:${activeUtility.value.id}` : 'elec'
)

const currentRefreshIds = computed<string[]>(() => {
  if (activeUtility.value) {
    const id = activeUtility.value.balanceId || activeUtility.value.entityId
    return id ? [id] : []
  }
  const balanceIds = props.accounts.flatMap(a =>
    a.entityIds.filter(id => id.endsWith('_balance') || id.includes('balance'))
  )
  const activeIds = activeAccount.value?.entityIds ?? []
  return [...new Set([...balanceIds, ...activeIds])]
})

const isRefreshingCurrent = computed(() => refreshingScope.value === currentRefreshScope.value)

const refreshCooldownSec = computed(() => {
  const until = cooldownUntil.value[currentRefreshScope.value] ?? 0
  return Math.max(0, Math.ceil((until - cooldownNow.value) / 1000))
})

async function refreshActiveMeter() {
  const scope = currentRefreshScope.value
  const ids = currentRefreshIds.value
  if (!props.online || !ids.length || refreshingScope.value || refreshCooldownSec.value > 0) return

  const utilTarget = activeUtility.value
  const beforeUtilBal = utilTarget?.balance
  const beforeElecBal = new Map(props.accounts.map(a => [a.id, a.balance]))

  refreshingScope.value = scope
  try {
    await refreshUtilityEntities(ids)
    await new Promise(resolve => window.setTimeout(resolve, 350))
    if (utilTarget) {
      const latest = utilityAccounts.value.find(u => u.id === utilTarget.id)
      const afterBal = latest?.balance
      if (afterBal !== undefined && afterBal !== beforeUtilBal) {
        notice.value = `${utilTarget.label}余额已更新：¥${fmtMoney(afterBal)}`
      } else {
        notice.value = `已重新查询${utilTarget.label}，余额暂未变化（网厅入账可能有延迟）`
      }
    } else {
      void loadArchive()
      const changed = props.accounts.filter(a => a.balance !== undefined && a.balance !== beforeElecBal.get(a.id))
      if (changed.length) {
        notice.value = '电费余额已更新：' + changed.map(a => `${a.shortName} ¥${fmtMoney(a.balance!)}`).join(' · ')
      } else {
        notice.value = '已重新查询电费，余额暂未变化（蒙电入账可能有延迟）'
      }
    }
    cooldownUntil.value = {...cooldownUntil.value, [scope]: Date.now() + REFRESH_COOLDOWN_MS}
    syncCooldownTimer()
  } catch {
    notice.value = '重新查询失败，请稍后重试或检查中枢状态'
  } finally {
    if (refreshingScope.value === scope) refreshingScope.value = ''
  }
}

onBeforeUnmount(() => {
  if (cooldownTimer !== undefined) {
    window.clearInterval(cooldownTimer)
    cooldownTimer = undefined
  }
})
const activeEntityId = computed(() => activeAccount.value?.entityIds.find(id => energyData.value?.meters[id]))
const activeMeter = computed(() => (activeEntityId.value ? energyData.value?.meters[activeEntityId.value] : undefined))

const trend = computed(() =>
  activeAccount.value ? analyze(activeAccount.value, activeMeter.value, period.value, offset.value, today.value) : null
)
const trendPeak = computed(() => Math.max(0.5, ...(trend.value?.bars.map(b => b.value ?? 0) ?? [])))
const focusedBar = computed(() => trend.value?.bars.find(b => b.day === focusDay.value))
const fmtChange = (v?: number) => v === undefined ? '' : `${v > 0 ? '+' : ''}${fmt(v)}%`

interface LinePoint {
  day: string
  label: number
  value: number
  x: number
  y: number
  xPct: number
  yPct: number
}

function buildMonotonePath(pts: LinePoint[]): string {
  if (!pts.length) return ''
  if (pts.length === 1) return `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`
  const n = pts.length
  const d: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1]!.x - pts[i]!.x || 1
    d.push((pts[i + 1]!.y - pts[i]!.y) / dx)
  }
  const m: number[] = new Array(n).fill(0)
  m[0] = d[0]!
  m[n - 1] = d[n - 2]!
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1]! * d[i]! <= 0) m[i] = 0
    else m[i] = (d[i - 1]! + d[i]!) / 2
  }
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]!) < 1e-6) {
      m[i] = 0
      m[i + 1] = 0
    } else {
      const a = m[i]! / d[i]!
      const b = m[i + 1]! / d[i]!
      const s = Math.hypot(a, b)
      if (s > 3) {
        m[i] = (3 / s) * a * d[i]!
        m[i + 1] = (3 / s) * b * d[i]!
      }
    }
  }
  let path = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i]!
    const p1 = pts[i + 1]!
    const dx = (p1.x - p0.x) / 3
    const c1x = p0.x + dx
    const c1y = Math.max(4, Math.min(96, p0.y + m[i]! * dx))
    const c2x = p1.x - dx
    const c2y = Math.max(4, Math.min(96, p1.y - m[i + 1]! * dx))
    path += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`
  }
  return path
}

const monthChart = computed(() => {
  const t = trend.value
  if (!t || period.value !== '月' || !t.detailDays) return null
  const W = 320
  const H = 100
  const PAD_X = 8
  const TOP = 12
  const BOT = 94
  const total = Math.max(2, t.bars.length)
  const peak = trendPeak.value

  const points: LinePoint[] = []
  const segments: {line: string, area: string}[] = []
  let run: LinePoint[] = []

  const flush = () => {
    if (run.length >= 2) {
      const line = buildMonotonePath(run)
      const first = run[0]!
      const last = run[run.length - 1]!
      segments.push({
        line,
        area: `${line} L ${last.x.toFixed(2)} ${BOT} L ${first.x.toFixed(2)} ${BOT} Z`
      })
    }
    run = []
  }

  for (let i = 0; i < t.bars.length; i++) {
    const b = t.bars[i]!
    if (b.value === undefined) {
      flush()
      continue
    }
    const x = PAD_X + (i / (total - 1)) * (W - PAD_X * 2)
    const y = BOT - (b.value / peak) * (BOT - TOP)
    const pt: LinePoint = {day: b.day, label: b.label, value: b.value, x, y, xPct: (x / W) * 100, yPct: (y / H) * 100}
    points.push(pt)
    run.push(pt)
  }
  flush()

  const activeDay = focusDay.value || t.last || points[points.length - 1]?.day || ''
  const active = points.find(p => p.day === activeDay) ?? points[points.length - 1]
  const avg = t.current.covered && t.current.value !== undefined ? t.current.value / t.current.covered : undefined
  const avgY = avg !== undefined ? BOT - (avg / peak) * (BOT - TOP) : undefined
  const axisTicks = t.bars
    .map((b, i) => ({label: b.label, xPct: ((PAD_X + (i / (total - 1)) * (W - PAD_X * 2)) / W) * 100, idx: i}))
    .filter((_, idx, arr) => idx === 0 || idx === arr.length - 1 || (idx % 5 === 0 && arr.length - 1 - idx >= 3))

  return {W, H, BOT, points, segments, active, avg, avgY, avgYPct: avgY !== undefined ? (avgY / H) * 100 : undefined, axisTicks}
})

let scrubbing = false
function pickMonthPoint(event: PointerEvent) {
  const chart = monthChart.value
  const el = event.currentTarget as HTMLElement | null
  if (!chart || !el || !chart.points.length) return
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return
  const pct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100))
  let best = chart.points[0]!
  let minDist = Math.abs(best.xPct - pct)
  for (const pt of chart.points) {
    const d = Math.abs(pt.xPct - pct)
    if (d < minDist) {
      minDist = d
      best = pt
    }
  }
  focusDay.value = best.day
}

function onLineDown(event: PointerEvent) {
  if (!event.isPrimary) return
  scrubbing = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  pickMonthPoint(event)
}

function onLineMove(event: PointerEvent) {
  if (!scrubbing) return
  pickMonthPoint(event)
}

function onLineUp() {
  scrubbing = false
}

const allAlerts = computed(() =>
  props.accounts.flatMap(a => {
    const id = a.entityIds.find(k => energyData.value?.meters[k])
    return (energyData.value?.meters[id ?? '']?.alerts ?? []).map(row => ({...row, name: a.shortName}))
  }).sort((a, b) => b.date.localeCompare(a.date))
)

async function saveMeterPush(patch: {enabled?: boolean, minimum?: number, limit?: number}) {
  const m = activeMeter.value
  const acc = activeAccount.value
  if (!m || !acc || !activeEntityId.value || archiveBusy.value) return
  archiveBusy.value = true
  try {
    await haSendWsMessage({
      type: 'qiguang_energy/settings',
      entity: activeEntityId.value,
      label: acc.shortName.slice(0, 24),
      enabled: m.enabled ?? false,
      minimum: m.minimum ?? 50,
      limit: m.limit ?? 100,
      ...patch
    })
    Object.assign(m, patch)
    if (patch.enabled === false) delete m.failure
    archiveError.value = ''
  } catch {
    archiveError.value = '推送设置未保存，请重试'
  } finally {
    archiveBusy.value = false
  }
}
function meterMonthEstimate(acc: ElectricityAccount): {amount: number, label: string, overBalance: boolean} | null {
  if (acc.monthTierEstimate) {
    return {
      amount: acc.monthTierEstimate.estimatedBill,
      label: `${acc.monthTierEstimate.monthLabel}预估`,
      overBalance: acc.balance !== undefined && acc.monthTierEstimate.estimatedBill > acc.balance
    }
  }
  if (acc.monthFlatEstimate) {
    return {
      amount: acc.monthFlatEstimate.estimatedBill,
      label: `${acc.monthFlatEstimate.monthLabel}预估`,
      overBalance: acc.balance !== undefined && acc.monthFlatEstimate.estimatedBill > acc.balance
    }
  }
  if (acc.currentBill !== undefined) {
    return {
      amount: acc.currentBill,
      label: '本期电费',
      overBalance: acc.balance !== undefined && acc.currentBill > acc.balance
    }
  }
  return null
}

const anyLowBalance = computed(() =>
  props.accounts.some(a => a.lowBalance) || utilityAccounts.value.some(u => (u.arrears ?? 0) > 0)
)
const lowBalanceNames = computed(() => props.accounts.filter(a => a.lowBalance).map(a => a.shortName))

const utilityUnit = computed(() => activeUtility.value?.water ? ' 吨' : ' m³')

function shortGasMonth(month: string): string {
  if (!/^\d{6}$/.test(month)) return month
  const m = Number(month.slice(4))
  return month.slice(0, 4) === today.value.slice(0, 4) ? `${m}月` : `${month.slice(2, 4)}年${m}月`
}

function formatWaterPeriod(bill: {month: string; start?: string; end?: string}, compact = false): string {
  const sm = bill.start?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const em = bill.end?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (sm && em) {
    const sY = sm[1]!, sM = Number(sm[2]), sD = Number(sm[3])
    const eY = em[1]!, eM = Number(em[2]), eD = Number(em[3])
    if (compact) return sY === eY && sM === eM ? `${eM}月` : `${sM}–${eM}月`
    return sY === eY ? `${sY}.${sM}.${sD}–${eM}.${eD}` : `${sY}.${sM}.${sD}–${eY}.${eM}.${eD}`
  }
  return compact ? shortDate(bill.month) : bill.month
}

const utilityHeroRight = computed(() => {
  const u = activeUtility.value
  if (!u) return null
  if ((u.arrears ?? 0) > 0) {
    return {label: '欠费金额', amount: u.arrears!, warn: true}
  }
  const latest = u.monthly[0]
  if (latest?.amount !== undefined) {
    return {
      label: u.water
        ? (latest.start && latest.end ? `${formatWaterPeriod(latest, true)}水费` : '最近账期水费')
        : `${shortGasMonth(latest.month)}气费`,
      amount: latest.amount,
      warn: false
    }
  }
  return null
})

const utilityTrayCells = computed(() => {
  const u = activeUtility.value
  if (!u) return []
  const unit = u.water ? ' 吨' : ' m³'
  const cells: {value: string; label: string}[] = []
  const latest = u.monthly[0]
  if (latest?.usage !== undefined) {
    cells.push({
      value: `${fmtKwh(latest.usage)}${unit}`,
      label: u.water
        ? (latest.start && latest.end ? `${formatWaterPeriod(latest, true)}用水` : '最近账期用水')
        : `${shortGasMonth(latest.month)}用气`
    })
  }
  if (u.reading !== undefined) {
    cells.push({
      value: `${fmtKwh(u.reading)}${unit}`,
      label: u.readAt ? `抄表 ${shortDate(u.readAt.slice(0, 10))}` : '最近抄表'
    })
  }
  if (u.remaining !== undefined) {
    cells.push({
      value: `${fmtKwh(u.remaining)} m³`,
      label: u.reportedAt ? `余气 ${shortDate(u.reportedAt.slice(0, 10))}` : '表内余气'
    })
  } else {
    const recent = u.monthly.slice(0, 12)
    const withUsage = recent.filter(b => b.usage !== undefined)
    if (withUsage.length >= 2) {
      const total = Math.round(withUsage.reduce((s, b) => s + (b.usage ?? 0), 0) * 100) / 100
      const years = new Set(withUsage.map(b => b.month.slice(0, 4)))
      const withCost = recent.filter(b => b.amount !== undefined)
      if (u.reading !== undefined && total === u.reading && withCost.length >= 2) {
        const totalCost = Math.round(withCost.reduce((s, b) => s + (b.amount ?? 0), 0) * 100) / 100
        const feeKind = u.water ? '水费' : '气费'
        cells.push({
          value: `¥${fmtMoney(totalCost)}`,
          label: years.size === 1 ? `${withUsage[0]!.month.slice(0, 4)}年${feeKind}` : `近${withCost.length}期${feeKind}`
        })
      } else {
        cells.push({
          value: `${fmtKwh(total)}${unit}`,
          label: years.size === 1 ? `${withUsage[0]!.month.slice(0, 4)}年累计` : `近${withUsage.length}期累计`
        })
      }
    }
  }
  return cells
})

const utilityChart = computed(() => {
  const u = activeUtility.value
  if (!u) return null
  const recent = u.monthly.slice(0, 12).slice().reverse()
  if (recent.length < 2) return null
  const bars = recent.map(b => ({
    key: b.month,
    usage: b.usage,
    amount: b.amount,
    axisLabel: u.water ? formatWaterPeriod(b, true) : `${Number(b.month.slice(4))}月`,
    fullLabel: u.water ? formatWaterPeriod(b, false) : gasMonthLabel(b.month)
  }))
  const peak = Math.max(1, ...bars.map(b => b.usage ?? 0))
  const totalUsage = Math.round(bars.reduce((s, b) => s + (b.usage ?? 0), 0) * 100) / 100
  const hasUsage = bars.some(b => b.usage !== undefined)
  const hasCost = bars.some(b => b.amount !== undefined)
  const totalCost = hasCost ? Math.round(bars.reduce((s, b) => s + (b.amount ?? 0), 0) * 100) / 100 : undefined
  const active = bars.find(b => b.key === utilityFocus.value) ?? bars[bars.length - 1]!
  return {bars, peak, totalUsage, hasUsage, totalCost, active, showVals: bars.length <= 7}
})

const totals = computed(() => {
  const accs = props.accounts
  if (accs.length <= 1) return null
  const ests = accs.map(a => meterMonthEstimate(a)).filter((e): e is NonNullable<ReturnType<typeof meterMonthEstimate>> => !!e)
  const monthBill = ests.length ? Math.round(ests.reduce((s, e) => s + e.amount, 0) * 100) / 100 : undefined
  const monthLabel = accs.find(a => a.monthDailyLabel)?.monthDailyLabel ?? '本月'

  const months = accs.map(a => a.monthDailyKwh).filter((v): v is number => v !== undefined)
  const monthKwh = months.length ? Math.round(months.reduce((s, v) => s + v, 0) * 100) / 100 : undefined

  return {monthBill, monthLabel, monthKwh}
})

const headerTitle = computed(() =>
  utilityAccounts.value.length ? (props.accounts.length || utilityAccounts.value.length>1 ? '能耗' : utilityAccounts.value[0]!.water ? '用水' : '燃气') : props.accounts.length === 1 ? `${props.accounts[0]!.shortName} · 用电` : '用电'
)

const headerSub = computed(() => {
  if (props.syncing) return '同步中…'
  if (!props.online) return '连接中断，数据待刷新'
  if (utilityAccounts.value.length) {
    const meter = utilityAccounts.value[0]!
    if (!props.accounts.length && props.cardSize==='wide') return utilityAccounts.value.map(a=>a.label).join(' · ')
    if (!props.accounts.length) return meter.balance === undefined ? '余额暂不可用' : meter.label+'余额 ¥'+fmtMoneyInt(meter.balance)
    if (lowBalanceNames.value.length) return lowBalanceNames.value.join('、')+'余额偏低'
    if (props.cardSize !== 'wide') return meter.balance===undefined ? meter.label+'余额暂不可用' : meter.label+'余额 ¥'+fmtMoneyInt(meter.balance)
    const tot = totals.value
    if (tot) {
      const parts: string[] = []
      if (tot.monthBill !== undefined) parts.push(`${tot.monthLabel}电费预估 ¥${fmtMoneyInt(tot.monthBill)}`)
      if (tot.monthKwh !== undefined) parts.push(`${fmtCompactKwh(tot.monthKwh)}度`)
      if (parts.length) return parts.join(' · ')
    }
    const first = props.accounts[0]
    if (first) {
      const est = meterMonthEstimate(first)
      const parts: string[] = []
      if (est) parts.push(`${est.label} ¥${fmtMoneyInt(est.amount)}`)
      if (first.monthDailyKwh !== undefined) parts.push(`${fmtCompactKwh(first.monthDailyKwh)}度`)
      if (parts.length) return parts.join(' · ')
    }
    return '能耗余额'
  }
  const tot = totals.value
  if (lowBalanceNames.value.length) {
    const low = `${lowBalanceNames.value.join('、')}余额偏低`
    if (props.cardSize === 'wide' && tot?.monthBill !== undefined) {
      return `${low} · 预估 ¥${fmtMoneyInt(tot.monthBill)}`
    }
    return low
  }
  if (tot) {
    if (props.cardSize === 'wide') {
      const parts: string[] = []
      if (tot.monthBill !== undefined) parts.push(`${tot.monthLabel}预估 ¥${fmtMoneyInt(tot.monthBill)}`)
      if (tot.monthKwh !== undefined) parts.push(`${fmtCompactKwh(tot.monthKwh)}度`)
      if (parts.length) return parts.join(' · ')
      return `内蒙电网 · ${props.accounts.length} 个电表`
    }
    if (tot.monthBill !== undefined) {
      return props.cardSize === 'square' && tot.monthKwh !== undefined
        ? `${tot.monthLabel}预估 · ${fmtCompactKwh(tot.monthKwh)}度`
        : `${tot.monthLabel}预估`
    }
    return `内蒙电网 · ${props.accounts.length} 个电表`
  }
  const first = props.accounts[0]
  if (props.cardSize === 'wide' && first) {
    const est = meterMonthEstimate(first)
    const parts: string[] = []
    if (est) parts.push(`${est.label} ¥${fmtMoneyInt(est.amount)}`)
    if (first.monthDailyKwh !== undefined) parts.push(`${fmtCompactKwh(first.monthDailyKwh)}度`)
    if (parts.length) return parts.join(' · ')
  }
  if (first?.latestDay?.date) return `内蒙电网 · 更新至 ${shortDate(first.latestDay.date)}`
  return '内蒙电网'
})

const squarePill = computed(() => {
  if (utilityAccounts.value.length) return null
  const tot = totals.value
  if (tot && tot.monthBill !== undefined) {
    return {text: `¥${fmtMoneyInt(tot.monthBill)}`, warn: anyLowBalance.value}
  }
  const first = props.accounts[0]
  if (!first) return null
  const est = meterMonthEstimate(first)
  if (est) return {text: `¥${fmtMoneyInt(est.amount)}`, warn: first.lowBalance || est.overBalance}
  if (first.balance !== undefined) return {text: `¥${fmtMoneyInt(first.balance)}`, warn: first.lowBalance}
  return null
})

const singleMeterMetrics = computed(() => {
  const a = props.accounts[0]
  if (!a) return []
  const est = meterMonthEstimate(a)
  const cols: {label: string, value: string, warn?: boolean}[] = []
  if (a.balance !== undefined) {
    cols.push({label: '电费余额', value: `¥${fmtMoneyInt(a.balance)}`, warn: a.lowBalance || !!est?.overBalance})
  }
  if (est) {
    cols.push({label: est.label, value: `¥${fmtMoneyInt(est.amount)}`})
  }
  if (a.monthDailyKwh !== undefined && a.monthDailyLabel) {
    cols.push({label: `${a.monthDailyLabel}已出`, value: `${Math.round(a.monthDailyKwh)} 度`})
  } else if (a.latestDay) {
    cols.push({
      label: a.latestDay.date ? `${shortDate(a.latestDay.date)}用电` : '最近日用电',
      value: `${Math.round(a.latestDay.kwh)} 度`
    })
  }
  return cols.slice(0, 3)
})

const heroEstimate = computed(() => (activeAccount.value ? meterMonthEstimate(activeAccount.value) : null))

const tierProgress = computed(() => {
  const est = activeAccount.value?.monthTierEstimate
  if (!est) return null
  const scaleMax = Math.max(Math.round(est.t2Limit * 1.18), Math.ceil(est.kwh * 1.06))
  const t1Kwh = Math.min(est.kwh, est.t1Limit)
  const t2Kwh = Math.max(0, Math.min(est.kwh, est.t2Limit) - est.t1Limit)
  const t3Kwh = Math.max(0, est.kwh - est.t2Limit)
  return {
    t1FillPct: (t1Kwh / scaleMax) * 100,
    t2FillPct: (t2Kwh / scaleMax) * 100,
    t3FillPct: (t3Kwh / scaleMax) * 100,
    t1Pct: (est.t1Limit / scaleMax) * 100,
    t2Pct: (est.t2Limit / scaleMax) * 100
  }
})

function fmtCompactKwh(n: number): string {
  if (n >= 100) return String(Math.round(n))
  if (n >= 10) return n.toFixed(1).replace(/\.0$/, '')
  return n.toFixed(1).replace(/\.0$/, '')
}

function fmtMoney(n: number): string {
  return Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2).replace(/0$/, '')
}

function fmtMoneyInt(n: number): string {
  if (Math.abs(n) > 0 && Math.abs(n) < 1) return fmtMoney(n)
  return String(Math.round(n))
}

function fmtKwh(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '')
}

function shortDate(iso: string): string {
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/)
  return m ? `${Number(m[1])}/${Number(m[2])}` : iso
}

function shortDateZh(iso: string): string {
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/)
  return m ? `${Number(m[1])}月${Number(m[2])}日` : iso
}

function openDetail(index?: number) {
  if (props.cardEditing) {
    emit('select')
    return
  }
  utilityId.value=''
  if (typeof index === 'number' && index >= 0 && index < props.accounts.length) {
    activeIdx.value = index
  }
  opened.value = true
}

function selectMeter(index: number, animate = false, fromSwipe = false) {
  const prev = activeTabIndex.value
  utilityId.value=''
  activeIdx.value = index
  if (animate && opened.value && index !== prev) finishTabSwitch(prev, index, fromSwipe)
  if (renaming.value) {
    const acc = props.accounts[index]
    aliasDraft.value = acc?.hasCustomAlias ? acc.shortName : ''
    void nextTick(() => aliasInput.value?.focus())
  }
}

function toggleRename() {
  if (renaming.value) {
    renaming.value = false
    return
  }
  const acc = activeAccount.value
  if (!acc) return
  aliasDraft.value = acc.hasCustomAlias ? acc.shortName : acc.shortName
  renaming.value = true
  void nextTick(() => {
    aliasInput.value?.focus()
    aliasInput.value?.select()
  })
}

function submitAlias() {
  const acc = activeAccount.value
  if (!acc) return
  const trimmed = aliasDraft.value.trim()
  saveMeterAlias(acc.id, trimmed === acc.defaultShortName ? '' : trimmed)
  renaming.value = false
}

function resetAlias() {
  const acc = activeAccount.value
  if (!acc) return
  saveMeterAlias(acc.id, '')
  renaming.value = false
}

// Long-press to enter edit mode & drag/resize forwarding (matches OverviewCard / DeviceCard)
let holdTimer: number | undefined
let startX = 0
let startY = 0
let longPressed = false

function clearHold() {
  window.clearTimeout(holdTimer)
  holdTimer = undefined
}

function onPointerDown(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  const target = event.target as HTMLElement | null
  const isHandle = !!target?.closest('.handle')
  const el = event.currentTarget as HTMLElement
  if (props.cardEditing) {
    if (target?.closest('.tick')) return
    emit('drag', event, isHandle, el)
    return
  }
  if (target?.closest('button')) return
  startX = event.clientX
  startY = event.clientY
  longPressed = false
  clearHold()
  holdTimer = window.setTimeout(() => {
    longPressed = true
    emit('edit')
    emit('drag', event, false, el)
  }, 500)
}

function onPointerMove(event: PointerEvent) {
  if (!holdTimer) return
  if (Math.hypot(event.clientX - startX, event.clientY - startY) > 10) clearHold()
}

function onCardClick() {
  clearHold()
  if (longPressed) {
    longPressed = false
    return
  }
  openDetail()
}
</script>

<template>
  <slot v-if="$slots.default" :open="openDetail"/>
  <div
    v-else
    class="energy-card"
    :class="[cardSize, {editing: cardEditing, selected: cardSelected, warn: anyLowBalance, combined: utilityAccounts.length>0}]"
    :data-card="ENERGY_CARD_ID"
    role="button"
    tabindex="0"
    :aria-label="headerTitle"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="clearHold"
    @pointercancel="clearHold"
    @click="onCardClick"
    @keydown.enter.prevent="openDetail()"
    @keydown.space.prevent="openDetail()"
  >
    <span class="icon-well" :class="{warn: anyLowBalance}" aria-hidden="true">
      <Zap :size="cardSize === 'mini' ? 16 : 19" :stroke-width="2.1"/>
    </span>

    <span class="copy">
      <b>{{headerTitle}}</b>
      <small :class="{warn: anyLowBalance}">{{headerSub}}</small>
    </span>

    <button
      v-if="cardEditing"
      type="button"
      class="tick"
      :aria-label="'选择' + headerTitle"
      :aria-pressed="cardSelected"
      @click.stop="emit('select')"
    >
      <Check v-if="cardSelected" :size="13" :stroke-width="3"/>
    </button>

    <span v-else-if="cardSize === 'wide'" class="more-badge" aria-hidden="true">
      <ChevronRight :size="15" :stroke-width="2.2"/>
    </span>

    <template v-if="cardSize === 'wide'">
      <div v-if="accounts.length > 1 || utilityAccounts.length" class="meter-strip" :class="{compact:meterCount>2}" @click.stop>
        <button
          v-for="(acc, idx) in accounts"
          :key="acc.id"
          type="button"
          class="meter-col"
          :disabled="cardEditing"
          @click.stop="openDetail(idx)"
        >
          <span class="meter-name">{{acc.shortName}}</span>
          <span class="meter-nums">
            <strong :class="{warn: acc.lowBalance || meterMonthEstimate(acc)?.overBalance}">
              {{acc.balance !== undefined ? `¥${fmtMoneyInt(acc.balance)}` : '—'}}
            </strong>
            <em v-if="meterMonthEstimate(acc)">预估 {{fmtMoneyInt(meterMonthEstimate(acc)!.amount)}}</em>
            <em v-else-if="acc.latestDay">{{Math.round(acc.latestDay.kwh)}}度</em>
          </span>
        </button>
        <button v-for="meter in utilityAccounts" :key="meter.id" class="meter-col" type="button"
          :disabled="cardEditing" @click.stop="selectUtility(meter.id)">
          <span class="meter-name">{{meter.label}}</span>
          <span class="meter-nums">
            <strong :class="{warn: (meter.arrears ?? 0)>0}">{{meter.balance===undefined ? '—' : '¥'+fmtMoneyInt(meter.balance)}}</strong>
            <em v-if="meter.arrears" class="warn">欠费 {{fmtMoneyInt(meter.arrears)}}</em>
            <em v-else-if="meter.monthly[0]?.amount!==undefined">上期 {{fmtMoneyInt(meter.monthly[0].amount)}}</em>
            <em v-else-if="meter.monthly[0]?.usage!==undefined">上期 {{Math.round(meter.monthly[0].usage)}}{{meter.water?'吨':'m³'}}</em>
            <em v-else-if="meter.reading!==undefined">抄表 {{Math.round(meter.reading)}}{{meter.water?'吨':'m³'}}</em>
          </span>
        </button>
      </div>

      <div v-else-if="singleMeterMetrics.length" class="meter-strip single">
        <div v-for="col in singleMeterMetrics" :key="col.label" class="meter-col static">
          <span class="meter-name">{{col.label}}</span>
          <strong class="meter-single-val" :class="{warn: col.warn}">{{col.value}}</strong>
        </div>
      </div>
    </template>

    <template v-else-if="!cardEditing && cardSize === 'square'">
      <span v-if="squarePill" class="square-pill" :class="{warn: squarePill.warn}">{{squarePill.text}}</span>
    </template>

    <template v-else-if="!cardEditing">
      <span v-if="squarePill" class="mini-val" :class="{warn: squarePill.warn}">{{squarePill.text}}</span>
    </template>

    <button
      v-if="cardEditing"
      type="button"
      class="handle"
      aria-label="调整能耗卡片大小"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>

  <Teleport to="body">
    <div v-if="opened && (activeAccount || activeUtility)" class="energy-mask device-sheet-mask" @click.self="opened = false">
      <section
        ref="sheetEl"
        v-sheet-dismiss="() => { opened = false }"
        class="energy-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="headerTitle+'详情'"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>{{utilityAccounts.length ? headerTitle : '用电'}}</b>
            <div class="sheet-head-right">
              <button
                v-if="currentRefreshIds.length"
                type="button"
                class="alias-btn refresh-btn"
                :class="{active: isRefreshingCurrent}"
                :disabled="!online || !!refreshingScope || refreshCooldownSec > 0"
                :aria-label="activeUtility ? `刷新${activeUtility.label}余额` : '刷新电费余额'"
                @click="refreshActiveMeter"
              >
                <RefreshCw :size="12" :stroke-width="2.2" :class="{spinning: isRefreshingCurrent}"/>
                <span>{{isRefreshingCurrent ? '查询中' : refreshCooldownSec > 0 ? `${refreshCooldownSec}s` : '刷新'}}</span>
              </button>
              <button
                v-if="accountName && !activeUtility"
                type="button"
                class="alias-btn"
                :class="{active: renaming}"
                aria-label="自定义电表别名"
                @click="toggleRename"
              >
                <Pencil :size="12" :stroke-width="2.2"/>
                <span>别名</span>
              </button>
            </div>
          </div>
          <div v-if="meterCount > 1" ref="tabsEl" class="meter-tabs" :class="{compact:meterCount>2}" role="tablist" aria-label="切换表计">
            <button
              v-for="(acc, idx) in accounts"
              :key="acc.id"
              type="button"
              role="tab"
              class="meter-tab"
              :aria-selected="!activeUtility && idx === activeIdx"
              @click="selectMeter(idx, true)"
            >
              <span>{{acc.shortName}}</span>
              <em v-if="acc.balance !== undefined" :class="{warn: acc.lowBalance}">¥{{fmtMoney(acc.balance)}}</em>
            </button>
            <button v-for="meter in utilityAccounts" :key="meter.id" type="button" role="tab" class="meter-tab"
              :aria-selected="activeUtility?.id===meter.id" @click="selectUtility(meter.id, true)">
              <span>{{meter.label}}</span>
              <em v-if="meter.balance!==undefined">¥{{fmtMoney(meter.balance)}}</em>
            </button>
          </div>
          <form v-if="renaming && activeAccount" class="alias-bar" @submit.prevent="submitAlias">
            <input
              ref="aliasInput"
              v-model="aliasDraft"
              type="text"
              maxlength="16"
              class="alias-input"
              :placeholder="`自定义「${activeAccount.defaultShortName}」别名，如车位充电桩`"
              @keydown.esc.stop="renaming = false"
            />
            <button v-if="activeAccount.hasCustomAlias" type="button" class="alias-reset" @click="resetAlias">默认</button>
            <button type="submit" class="alias-save">保存</button>
          </form>
        </div>

        <div
          ref="stageEl"
          class="sheet-stage"
          @touchstart.passive="onSheetTouchStart"
          @touchmove="onSheetTouchMove"
          @touchend="onSheetTouchEnd(false)"
          @touchcancel="onSheetTouchEnd(true)"
        >
        <template v-if="activeUtility">
          <div class="sheet-card hero-card">
            <div class="hero-top">
              <div class="hero-bal">
                <span class="hero-label">{{activeUtility.water ? '水费余额' : '燃气余额'}}</span>
                <div class="hero-amount" :class="{warn:(activeUtility.arrears ?? 0)>0}">
                  <small v-if="activeUtility.balance!==undefined">¥</small>
                  <strong>{{activeUtility.balance===undefined ? '—' : fmtMoney(activeUtility.balance)}}</strong>
                </div>
              </div>
              <div v-if="utilityHeroRight" class="hero-est">
                <span class="hero-label">{{utilityHeroRight.label}}</span>
                <div class="hero-est-val" :class="{warn: utilityHeroRight.warn}">
                  <small>¥</small><b>{{fmtMoney(utilityHeroRight.amount)}}</b>
                </div>
              </div>
            </div>
            <div v-if="utilityTrayCells.length" class="summary-tray">
              <div v-for="cell in utilityTrayCells" :key="cell.label" class="sum-cell">
                <b>{{cell.value}}</b>
                <span>{{cell.label}}</span>
              </div>
            </div>
          </div>

          <div v-if="utilityChart" class="sheet-card">
            <div class="block-head">
              <b>{{activeUtility.water ? '账期用水趋势' : '月度用气趋势'}}</b>
              <small v-if="utilityChart.hasUsage">{{activeUtility.monthly.length > 12 ? '近' : '共'}} {{utilityChart.bars.length}} 期 · {{fmtKwh(utilityChart.totalUsage)}}{{utilityUnit}}</small>
            </div>
            <div class="trend-bars" :class="{sparse: utilityChart.bars.length <= 5}">
              <button
                v-for="b in utilityChart.bars"
                :key="b.key"
                type="button"
                class="trend-col"
                :class="{hot: b.key === utilityChart.active.key, empty: b.usage === undefined}"
                :aria-label="b.fullLabel + ' ' + (b.usage === undefined ? '暂无' : fmtKwh(b.usage) + utilityUnit)"
                @click="utilityFocus = utilityFocus === b.key ? '' : b.key"
              >
                <span v-if="utilityChart.showVals" class="trend-val">{{b.usage !== undefined ? fmtCompactKwh(b.usage) + (activeUtility.water ? '吨' : '') : ''}}</span>
                <span class="trend-well">
                  <i class="trend-bar" :style="{height: `${b.usage === undefined ? 4 : b.usage === 0 ? 6 : Math.max(10, Math.round((b.usage / utilityChart.peak) * 100))}%`}"></i>
                </span>
                <span class="trend-lbl">{{b.axisLabel}}</span>
              </button>
            </div>
            <div class="trend-foot">
              <span>
                {{utilityChart.active.fullLabel}} ·
                <b>{{utilityChart.active.usage === undefined ? '暂无用量' : fmtKwh(utilityChart.active.usage) + utilityUnit}}</b><template v-if="utilityChart.active.amount !== undefined"> · ¥{{fmtMoney(utilityChart.active.amount)}}</template>
              </span>
              <span v-if="utilityChart.totalCost !== undefined" class="trend-delta">共 ¥{{fmtMoney(utilityChart.totalCost)}}</span>
            </div>
          </div>

          <details v-if="activeUtility.monthly.length" :key="activeUtility.id" class="sheet-card history-fold">
            <summary>
              <span>历史账单（共 {{activeUtility.monthly.length}} 期）</span>
              <ChevronDown :size="15" class="fold-ico"/>
            </summary>
            <div class="history-list">
              <div v-for="bill in activeUtility.monthly" :key="bill.month" class="history-row">
                <span class="h-month">{{activeUtility.water ? formatWaterPeriod(bill) : gasMonthLabel(bill.month)}}</span>
                <span class="h-kwh">{{bill.usage===undefined ? '—' : fmtKwh(bill.usage)+utilityUnit}}</span>
                <strong class="h-bill">{{bill.amount===undefined ? '—' : '¥'+fmtMoney(bill.amount)}}</strong>
              </div>
            </div>
          </details>

          <div class="sheet-foot">
            <span>{{activeUtility.water ? '呼和浩特市供排水' : '中燃在线'}}</span>
            <span v-if="activeUtility.readAt">抄表于 {{activeUtility.readAt.slice(0, 10)}}</span>
          </div>
        </template>
        <template v-else-if="activeAccount">
        <div class="sheet-card hero-card">
          <div class="hero-top">
            <div class="hero-bal">
              <span class="hero-label">
                电费余额
                <em v-if="heroEstimate?.overBalance" class="est-over-bal">本月预估超余额</em>
              </span>
              <div class="hero-amount" :class="{warn: activeAccount.lowBalance || heroEstimate?.overBalance}">
                <small v-if="activeAccount.balance !== undefined">¥</small>
                <strong>{{activeAccount.balance !== undefined ? fmtMoney(activeAccount.balance) : '—'}}</strong>
              </div>
            </div>
            <div v-if="heroEstimate" class="hero-est">
              <span class="hero-label">{{heroEstimate.label}}</span>
              <div class="hero-est-val">
                <small>¥</small>
                <b>{{fmtMoney(heroEstimate.amount)}}</b>
              </div>
            </div>
          </div>

          <div class="summary-tray">
            <div class="sum-cell">
              <b>{{activeAccount.latestDay ? `${fmtKwh(activeAccount.latestDay.kwh)} 度` : '—'}}</b>
              <span>{{activeAccount.latestDay?.date ? `${shortDateZh(activeAccount.latestDay.date)}用电` : '最近日用电'}}</span>
            </div>
            <div v-if="activeAccount.monthDailyKwh !== undefined && activeAccount.monthDailyLabel" class="sum-cell">
              <b>{{fmtKwh(activeAccount.monthDailyKwh)}} 度</b>
              <span>{{activeAccount.monthDailyLabel}}已出({{activeAccount.monthDailyDays}}天)</span>
            </div>
            <div v-if="activeAccount.recent7Kwh !== undefined" class="sum-cell">
              <b>{{fmtKwh(activeAccount.recent7Kwh)}} 度</b>
              <span>近7天累计</span>
            </div>
          </div>
        </div>

        <!-- Current Month Estimated Tier Progress (residential tiered meters only) -->
        <div v-if="activeAccount.monthTierEstimate && tierProgress" class="sheet-card">
          <div class="block-head">
            <div class="block-title-row">
              <b>{{activeAccount.monthTierEstimate.monthLabel}}阶梯估算</b>
              <span class="tier-badge" :class="`t${activeAccount.monthTierEstimate.currentTier}`">
                第 {{activeAccount.monthTierEstimate.currentTier}} 档 · {{activeAccount.monthTierEstimate.currentPrice}}元/度
              </span>
            </div>
            <small>截至 {{shortDate(activeAccount.monthTierEstimate.throughDate)}}</small>
          </div>
          <div class="tier-bar-wrap">
            <div class="tier-bar-track">
              <i
                v-if="tierProgress.t1FillPct > 0"
                class="tier-seg t1"
                :style="{width: `${tierProgress.t1FillPct.toFixed(1)}%`}"
              ></i>
              <i
                v-if="tierProgress.t2FillPct > 0"
                class="tier-seg t2"
                :style="{width: `${tierProgress.t2FillPct.toFixed(1)}%`}"
              ></i>
              <i
                v-if="tierProgress.t3FillPct > 0"
                class="tier-seg t3"
                :style="{width: `${tierProgress.t3FillPct.toFixed(1)}%`}"
              ></i>
              <span class="tier-tick" :style="{left: `${tierProgress.t1Pct.toFixed(1)}%`}" aria-hidden="true"></span>
              <span class="tier-tick" :style="{left: `${tierProgress.t2Pct.toFixed(1)}%`}" aria-hidden="true"></span>
            </div>
            <div class="tier-axis">
              <span>0</span>
              <span :style="{left: `${tierProgress.t1Pct.toFixed(1)}%`}" class="axis-mark">{{activeAccount.monthTierEstimate.t1Limit}}度</span>
              <span :style="{left: `${tierProgress.t2Pct.toFixed(1)}%`}" class="axis-mark">{{activeAccount.monthTierEstimate.t2Limit}}度</span>
            </div>
          </div>
          <div class="est-foot">
            <span v-if="activeAccount.monthTierEstimate.nextTier && activeAccount.monthTierEstimate.remainingToNext !== undefined">
              距第 {{activeAccount.monthTierEstimate.nextTier}} 档（{{activeAccount.monthTierEstimate.nextTierPrice}}元/度）还剩
              <b>{{fmtKwh(activeAccount.monthTierEstimate.remainingToNext)}} 度</b>
            </span>
            <span v-else-if="activeAccount.monthTierEstimate.exceedTier2 !== undefined">
              已超出二档 <b>{{fmtKwh(activeAccount.monthTierEstimate.exceedTier2)}} 度</b>（三档 {{activeAccount.monthTierEstimate.t3Price}}元/度）
            </span>
          </div>
          <div class="est-breakdown">
            <div v-for="row in activeAccount.monthTierEstimate.breakdown" :key="row.tier" class="est-b-row">
              <span class="est-b-name">
                <i class="tier-dot" :class="`t${row.tier}`" aria-hidden="true"></i>
                {{row.label}}
              </span>
              <small class="est-b-meta">{{row.price}}元/度</small>
              <small class="est-b-kwh">{{fmtKwh(row.kwh)}}度</small>
              <b class="est-b-bill">¥{{fmtMoney(row.bill)}}</b>
            </div>
          </div>
        </div>

        <!-- Non-Tiered Rate Card (EV Charger / Flat-Rate Meter) -->
        <div v-else-if="activeAccount.monthFlatEstimate" class="sheet-card rate-card">
          <div class="rate-left">
            <span class="tier-badge t1">
              {{activeAccount.monthFlatEstimate.isFixedRate ? '非阶梯单价' : '按均价估算'}}
            </span>
            <small>按近 {{activeAccount.monthFlatEstimate.sampleMonths}} 月账单推算</small>
          </div>
          <div class="rate-right">
            <b>{{activeAccount.monthFlatEstimate.unitPrice}}</b>
            <span>元/度</span>
          </div>
        </div>

        <!-- Multi-Period Consumption Trend (日 / 周 / 月 / 年) -->
        <div v-if="trend" class="sheet-card">
          <div class="block-head">
            <b>用电趋势</b>
            <div class="trend-seg" role="tablist" aria-label="统计周期">
              <button
                v-for="p in periods"
                :key="p"
                type="button"
                role="tab"
                class="trend-seg-btn"
                :class="{on: period === p}"
                :aria-selected="period === p"
                @click="period = p"
              >{{p}}</button>
            </div>
          </div>

          <div class="trend-nav">
            <button type="button" class="trend-nav-btn" aria-label="上一期" :disabled="!trend.canBack" @click="offset--">
              <ChevronLeft :size="16"/>
            </button>
            <div class="trend-nav-mid">
              <b>{{trend.label}}</b>
              <small v-if="trend.current.value !== undefined">
                {{fmt(trend.current.value)}} 度<template v-if="trend.cost !== undefined"> · {{trend.estimated ? '预估' : '账单'}} ¥{{fmt(trend.cost)}}</template>
              </small>
            </div>
            <button type="button" class="trend-nav-btn" aria-label="下一期" :disabled="offset >= 0" @click="offset++">
              <ChevronRight :size="16"/>
            </button>
          </div>

          <!-- Month View: Smooth Gradient Area/Line Chart -->
          <div v-if="period === '月' && monthChart" class="line-wrap" data-no-sheet-dismiss>
            <div
              class="line-stage"
              role="img"
              :aria-label="trend.label + '每日用电折线图'"
              @pointerdown="onLineDown"
              @pointermove="onLineMove"
              @pointerup="onLineUp"
              @pointercancel="onLineUp"
            >
              <svg
                class="line-svg"
                :viewBox="`0 0 ${monthChart.W} ${monthChart.H}`"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="ec-month-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="var(--teal-600)" stop-opacity="0.24"/>
                    <stop offset="100%" stop-color="var(--teal-600)" stop-opacity="0.01"/>
                  </linearGradient>
                </defs>

                <!-- Subtle Daily Average Reference Line -->
                <line
                  v-if="monthChart.avgY !== undefined"
                  x1="0"
                  :x2="monthChart.W"
                  :y1="monthChart.avgY"
                  :y2="monthChart.avgY"
                  class="line-avg"
                  vector-effect="non-scaling-stroke"
                />

                <!-- Gradient Area Fill -->
                <path
                  v-for="(seg, idx) in monthChart.segments"
                  :key="'a' + idx"
                  :d="seg.area"
                  fill="url(#ec-month-grad)"
                />

                <!-- Smooth Celadon Stroke -->
                <path
                  v-for="(seg, idx) in monthChart.segments"
                  :key="'l' + idx"
                  :d="seg.line"
                  fill="none"
                  class="line-stroke"
                  vector-effect="non-scaling-stroke"
                />
              </svg>

              <!-- Daily Average Label -->
              <span
                v-if="monthChart.avg !== undefined && monthChart.avgYPct !== undefined"
                class="line-avg-tag"
                :style="{top: `${monthChart.avgYPct.toFixed(2)}%`}"
              >日均 {{fmt(monthChart.avg)}}</span>

              <!-- Active Point Hairline & Crisp Circular Dot -->
              <template v-if="monthChart.active">
                <i
                  class="line-guide"
                  :style="{left: `${monthChart.active.xPct.toFixed(2)}%`, top: `${monthChart.active.yPct.toFixed(2)}%`}"
                  aria-hidden="true"
                ></i>
                <i
                  class="line-dot"
                  :style="{left: `${monthChart.active.xPct.toFixed(2)}%`, top: `${monthChart.active.yPct.toFixed(2)}%`}"
                  aria-hidden="true"
                ></i>
              </template>
            </div>

            <div class="line-axis" aria-hidden="true">
              <span
                v-for="tick in monthChart.axisTicks"
                :key="tick.idx"
                :style="{left: `${tick.xPct.toFixed(2)}%`}"
              >{{tick.label}}日</span>
            </div>
          </div>

          <!-- Week & Year Views: Crisp Bar Chart -->
          <div v-else-if="trend.detailDays" class="trend-bars">
            <button
              v-for="b in trend.bars"
              :key="b.day"
              type="button"
              class="trend-col"
              :class="{
                hot: focusDay ? b.day === focusDay : (period === '年' ? trend.last?.startsWith(b.day.slice(0, 7)) : b.day === trend.last),
                empty: b.value === undefined
              }"
              :aria-label="b.day + ' ' + fmt(b.value) + '度'"
              @click="focusDay = focusDay === b.day ? '' : b.day"
            >
              <span v-if="period === '周'" class="trend-val">{{b.value !== undefined ? fmtCompactKwh(b.value) : ''}}</span>
              <span class="trend-well">
                <i class="trend-bar" :style="{height: `${b.value !== undefined ? Math.max(8, Math.round((b.value / trendPeak) * 100)) : 4}%`}"></i>
              </span>
              <span class="trend-lbl">{{period === '年' ? b.label + '月' : b.label}}</span>
            </button>
          </div>
          <p v-else class="trend-empty">该时段暂无逐日明细</p>

          <div class="trend-foot">
            <span v-if="focusedBar">
              {{period === '年' ? focusedBar.day.slice(0, 7) : focusedBar.day}} ·
              <b>{{focusedBar.value === undefined ? '暂无数据' : fmt(focusedBar.value) + ' 度'}}</b>{{focusedBar.value !== undefined && !focusedBar.complete ? '（部分）' : ''}}
            </span>
            <span v-else-if="period === '月' && monthChart?.active">
              {{monthChart.active.day}} · <b>{{fmt(monthChart.active.value)}} 度</b>
            </span>
            <span v-else-if="trend.current.covered && trend.current.value !== undefined">
              日均 <b>{{fmt(trend.current.value / trend.current.covered)}} 度</b>
            </span>
            <span v-else>点击查看具体用量</span>

            <span v-if="trend.prior !== undefined || trend.yearly !== undefined" class="trend-delta">
              <template v-if="trend.prior !== undefined">{{period === '年' ? '同比' : '环比'}} {{fmtChange(trend.prior)}}</template>
              <template v-if="trend.prior !== undefined && trend.yearly !== undefined"> · </template>
              <template v-if="trend.yearly !== undefined">同比 {{fmtChange(trend.yearly)}}</template>
            </span>
          </div>
        </div>

        <!-- Household Alerts & Per-Meter Push Thresholds -->
        <div v-if="energyData && (allAlerts.length || activeMeter)" class="sheet-card alert-group-card">
          <div class="ag-item">
            <button type="button" class="ag-head" :aria-expanded="alertsOpen" @click="alertsOpen = !alertsOpen">
              <span class="ag-left">
                <Bell :size="14.5" :stroke-width="2" class="ag-ico"/>
                <b>用电预警记录</b>
              </span>
              <span class="ag-meta">{{allAlerts.length ? `${allAlerts.length} 条` : '暂无'}}</span>
              <ChevronDown :size="15" class="fold-ico" :class="{open: alertsOpen}"/>
            </button>
            <div v-if="alertsOpen" class="ag-body">
              <div v-if="allAlerts.length" class="alert-list">
                <div v-for="(r, i) in allAlerts" :key="i" class="alert-row">
                  <small>{{r.date}} · {{r.name}}</small>
                  <span>{{r.text}}</span>
                </div>
              </div>
              <p v-else class="ag-empty">暂无异常用电记录</p>
            </div>
          </div>

          <div v-if="features.phonePush && activeMeter" class="ag-item">
            <button type="button" class="ag-head" :aria-expanded="pushOpen" @click="pushOpen = !pushOpen">
              <span class="ag-left">
                <SlidersHorizontal :size="14.5" :stroke-width="2" class="ag-ico"/>
                <b>预警推送设置</b>
              </span>
              <span class="ag-meta" :class="{on: activeMeter.enabled}">{{activeMeter.enabled ? '已开启' : '已关闭'}}</span>
              <ChevronDown :size="15" class="fold-ico" :class="{open: pushOpen}"/>
            </button>
            <div v-if="pushOpen" class="ag-body push-body">
              <div class="push-toggle-row">
                <span class="push-copy">
                  <b>{{activeAccount.shortName}} · 随手开推送</b>
                  <small>异常耗电或余额偏低时主动通知</small>
                </span>
                <button
                  type="button"
                  role="switch"
                  class="e-switch"
                  :aria-checked="!!activeMeter.enabled"
                  :disabled="archiveBusy"
                  :aria-label="activeAccount.shortName + '推送提醒'"
                  @click="saveMeterPush({enabled: !activeMeter.enabled})"
                />
              </div>

              <div class="push-block">
                <div class="push-lbl">
                  <span>单日异常高出前 14 天日均</span>
                  <b>+{{activeMeter.limit ?? 100}}%</b>
                </div>
                <div class="push-pills">
                  <button
                    v-for="n in [50, 100, 150, 200]"
                    :key="n"
                    type="button"
                    class="push-pill"
                    :class="{on: (activeMeter.limit ?? 100) === n}"
                    :disabled="archiveBusy"
                    @click="saveMeterPush({limit: n})"
                  >{{n}}%</button>
                </div>
              </div>

              <div class="push-block">
                <div class="push-lbl">
                  <span>电费余额低于</span>
                  <b>¥{{activeMeter.minimum ?? 50}}</b>
                </div>
                <div class="push-pills">
                  <button
                    v-for="n in [10, 20, 50, 100]"
                    :key="n"
                    type="button"
                    class="push-pill"
                    :class="{on: (activeMeter.minimum ?? 50) === n}"
                    :disabled="archiveBusy"
                    @click="saveMeterPush({minimum: n})"
                  >{{n}} 元</button>
                </div>
              </div>

              <p v-if="archiveError || activeMeter.failure" class="ag-warn">
                {{archiveError || `${activeMeter.failure} 推送失败`}}
              </p>
            </div>
          </div>
        </div>

        <!-- Collapsible Monthly History -->
        <details v-if="activeAccount.monthly.length" class="sheet-card history-fold">
          <summary>
            <span>历史月度账单（近 {{activeAccount.monthly.length}} 个月）</span>
            <ChevronDown :size="15" class="fold-ico"/>
          </summary>
          <div class="history-list">
            <div v-for="m in activeAccount.monthly" :key="m.month" class="history-row">
              <span class="h-month">{{m.label}}</span>
              <span v-if="m.kwh !== undefined" class="h-kwh">{{fmtKwh(m.kwh)}} 度</span>
              <strong v-if="m.bill !== undefined" class="h-bill">¥{{fmtMoney(m.bill)}}</strong>
            </div>
          </div>
        </details>

        <div class="sheet-foot">
          <span>{{activeAccount.name}}</span>
          <span v-if="activeAccount.lastQuery">同步于 {{activeAccount.lastQuery.slice(5, 16)}}</span>
        </div>
        <p v-if="activeAccount.balanceNote" class="sheet-disclaimer">结算系统余额（上月结转+本月缴费），实际余额以表计显示为准</p>
      </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.energy-card {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  color: var(--ink-primary);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
  cursor: pointer;
  transition: box-shadow 200ms ease, background-color 200ms ease;
}

.energy-card.warn {
  box-shadow: inset 0 0 0 1px rgba(223, 142, 34, 0.16), var(--shadow-sm);
}

.energy-card.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 4px 16px rgba(25, 110, 102, 0.14);
}

.energy-card button:active:not(:disabled) {
  transform: none;
}

.icon-well {
  position: absolute;
  top: 15px;
  left: 14px;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: #f0f6f5;
  color: var(--teal-700);
}

.icon-well.warn {
  background: #fcf4e6;
  color: var(--amber-500);
}

.copy {
  position: absolute;
  top: 16px;
  left: 62px;
  right: 54px;
  min-width: 0;
  overflow: hidden;
  text-align: left;
}

.copy b,
.copy small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.copy b {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-primary);
}

.copy small {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.3;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.copy small.warn {
  color: var(--amber-600);
  font-weight: 500;
}

.more-badge {
  position: absolute;
  top: 19px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #f2f5f5;
  color: var(--ink-muted);
}

.meter-strip {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: stretch;
  padding: 6px 4px;
  border-radius: 13px;
  background: #f5f7f7;
  overflow-x: auto;
  scrollbar-width: none;
}

.meter-strip.compact {
  bottom: 10px;
  padding: 5px 4px;
}
.meter-strip.compact .meter-col {
  min-width: 76px;
  gap: 1px;
  padding: 1px 4px;
}
.meter-strip.compact .meter-col + .meter-col::before {
  height: 26px;
}
.meter-strip.compact .meter-nums {
  flex-direction: column;
  align-items: center;
  gap: 1px;
}
.meter-strip.compact .meter-nums strong {
  line-height: 1.2;
}
.meter-strip.compact .meter-nums em {
  font-size: 10.5px;
  line-height: 1.2;
}
.meter-tabs.compact { overflow-x: auto; scrollbar-width: none; }
.meter-tabs.compact .meter-tab { min-width: 72px; padding-inline: 4px; }
.meter-tabs.compact em { display: none; }

.meter-strip::-webkit-scrollbar {
  display: none;
}

.energy-card.editing .meter-strip {
  opacity: 0.45;
  pointer-events: none;
}

.meter-col {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 2px 8px;
  border-radius: 9px;
  text-align: center;
  transition: background-color 140ms ease;
}

.meter-col:not(.static):active {
  background: rgba(18, 42, 46, 0.045);
}

.meter-col + .meter-col::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 20px;
  background: rgba(18, 42, 46, 0.08);
}

.meter-name {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.25;
  color: var(--ink-muted);
}

.meter-nums {
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  gap: 6px;
  max-width: 100%;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.meter-nums strong,
.meter-single-val {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.meter-nums strong.warn,
.meter-single-val.warn {
  color: var(--amber-600);
}

.meter-nums em {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

.meter-nums em.warn {
  color: var(--amber-600);
}

/* Square layout */
.energy-card.square .copy {
  top: auto;
  bottom: 14px;
  left: 14px;
  right: 14px;
}

.square-pill {
  position: absolute;
  top: 18px;
  right: 14px;
  padding: 3px 8px;
  border-radius: 999px;
  background: #f3f6f6;
  color: var(--ink-primary);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.square-pill.warn {
  background: #fcf4e6;
  color: var(--amber-600);
}

/* Mini layout */
.energy-card.mini .icon-well {
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
  border-radius: 10px;
}

.energy-card.mini .copy {
  top: 50%;
  left: 48px;
  right: 64px;
  transform: translateY(-50%);
}

.energy-card.mini.combined:not(.editing) .copy { right: 12px; }

.energy-card.mini.editing .copy {
  right: 38px;
}

.energy-card.mini .copy b {
  font-size: 13.5px;
}

.mini-val {
  position: absolute;
  top: 50%;
  right: 12px;
  transform: translateY(-50%);
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.mini-val.warn {
  color: var(--amber-600);
}

/* Edit mode controls */
.tick {
  position: absolute;
  top: 13px;
  right: 13px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #eceef0;
}

.energy-card.mini .tick {
  top: 0;
  bottom: 0;
  margin: auto 0;
  right: 10px;
}

.energy-card.editing.selected .tick {
  background: var(--teal-700);
  color: #ffffff;
}

.handle {
  position: absolute;
  right: -2px;
  bottom: -2px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid rgba(20, 56, 60, 0.12);
  color: var(--teal-600);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
  touch-action: none;
  cursor: nwse-resize;
  transform: rotate(45deg);
}

.energy-card .handle:active:not(:disabled) {
  transform: rotate(45deg);
}

/* Detail Bottom Sheet */
.energy-mask {
  position: fixed;
  inset: 0;
  z-index: 24;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: energy-fade 160ms ease;
}

.energy-sheet {
  width: min(100%, 600px);
  max-height: 86dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: energy-rise 220ms var(--ease-out);
}

.sheet-stage {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0 -14px;
  padding: 10px 14px 10px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.sheet-head b {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
}

.sheet-head-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.alias-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.06);
}

.alias-btn.active {
  background: var(--teal-100);
  color: var(--teal-700);
  font-weight: 600;
  box-shadow: none;
}

.alias-btn:disabled {
  opacity: 0.56;
  cursor: default;
}

.refresh-btn span {
  font-variant-numeric: tabular-nums;
}

.spinning {
  animation: energy-spin 1s linear infinite;
}

@keyframes energy-spin {
  to { transform: rotate(360deg); }
}

.provider-pill {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: #e9f2f0;
  color: var(--teal-700);
  font-size: 11.5px;
  font-weight: 600;
}

.alias-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
}

.alias-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 9px;
  background: #f5f7f7;
  font-size: 13px;
  color: var(--ink-primary);
}

.alias-input::placeholder {
  color: var(--ink-muted);
}

.alias-reset {
  height: 32px;
  padding: 0 10px;
  border-radius: 9px;
  background: #f3f6f6;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  flex: none;
}

.alias-save {
  height: 32px;
  padding: 0 13px;
  border-radius: 9px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
  flex: none;
}

.meter-tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: 14px;
  background: rgba(18, 42, 46, 0.055);
}

.meter-tab {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 10px;
  border-radius: 11px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-secondary);
  transition: background-color 160ms ease, color 160ms ease, box-shadow 160ms ease;
}

.meter-tab span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meter-tab em {
  font-style: normal;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  opacity: 0.72;
}

.meter-tab em.warn {
  color: var(--amber-600);
  opacity: 1;
}

.meter-tab[aria-selected="true"] {
  background: #ffffff;
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(18, 42, 46, 0.08);
}

/* Pure white Dawn-White gallery cards inside sheet */
.sheet-card {
  flex: none;
  padding: 15px 15px 14px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 2px 8px rgba(18, 42, 46, 0.032);
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.hero-card {
  padding: 16px 14px 12px;
  gap: 14px;
}

.hero-top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  padding: 0 2px;
}

.hero-bal {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.hero-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

.hero-amount {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  line-height: 1;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.hero-amount small {
  font-size: 17px;
  font-weight: 600;
}

.hero-amount strong {
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -0.035em;
}

.hero-amount.warn {
  color: var(--amber-600);
}

.hero-est {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex: none;
}

.hero-est-val {
  display: inline-flex;
  align-items: baseline;
  gap: 1px;
  line-height: 1.1;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.hero-est-val small {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.hero-est-val b {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.hero-est-val.warn,
.hero-est-val.warn small {
  color: var(--amber-600);
}

.summary-tray {
  display: flex;
  align-items: center;
  padding: 10px 4px;
  border-radius: 13px;
  background: #f5f7f7;
}

.sum-cell {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0 6px;
  text-align: center;
}

.sum-cell + .sum-cell::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 18px;
  background: rgba(18, 42, 46, 0.08);
}

.sum-cell b {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.sum-cell span {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  white-space: nowrap;
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.block-title-row {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.block-head b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.block-head small {
  font-size: 11.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.toggle-more {
  padding: 4px 10px;
  border-radius: 999px;
  background: #f3f6f6;
  color: var(--teal-700);
  font-size: 11.5px;
  font-weight: 600;
}

.tier-badge {
  display: inline-flex;
  align-items: center;
  height: 21px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tier-badge.t1 {
  background: #e9f5f2;
  color: var(--teal-700);
}

.tier-badge.t2 {
  background: #fcf3e3;
  color: var(--amber-600);
}

.tier-badge.t3 {
  background: #faeeed;
  color: var(--danger-text);
}

.tier-bar-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.tier-bar-track {
  position: relative;
  display: flex;
  height: 8px;
  border-radius: 999px;
  background: #edf1f2;
  overflow: hidden;
}

.tier-seg {
  display: block;
  height: 100%;
  transition: width 240ms var(--ease-out);
}

.tier-seg.t1 {
  background: var(--teal-600);
}

.tier-seg.t2 {
  background: var(--amber-500);
}

.tier-seg.t3 {
  background: var(--danger-text);
}

.tier-tick {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: #ffffff;
}

.tier-axis {
  position: relative;
  height: 15px;
  font-size: 10.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.axis-mark {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  white-space: nowrap;
}

.est-foot {
  font-size: 12px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.est-foot b {
  color: var(--ink-primary);
  font-weight: 600;
}

.est-over-bal {
  font-style: normal;
  padding: 2px 7px;
  border-radius: 999px;
  background: #fcf3e3;
  color: var(--amber-600);
  font-size: 10.5px;
  font-weight: 600;
}

.est-breakdown {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 9px;
  border-top: 1px solid rgba(18, 42, 46, 0.06);
}

.est-b-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.est-b-name {
  flex: 1;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-secondary);
  font-weight: 500;
}

.tier-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
}

.tier-dot.t1 { background: var(--teal-600); }
.tier-dot.t2 { background: var(--amber-500); }
.tier-dot.t3 { background: var(--danger-text); }

.est-b-meta {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.est-b-kwh {
  min-width: 48px;
  text-align: right;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.est-b-bill {
  min-width: 52px;
  text-align: right;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

/* Non-tiered rate strip card */
.rate-card {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: 13px 15px;
}

.rate-left {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}

.rate-left small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.rate-right {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  font-variant-numeric: tabular-nums;
}

.rate-right b {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--teal-700);
}

.rate-right span {
  font-size: 11.5px;
  color: var(--ink-muted);
}

/* 7-day vertical column spark chart */
.spark-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
  padding-top: 4px;
}

.spark-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  font-variant-numeric: tabular-nums;
}

.spark-val {
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1;
  color: var(--ink-muted);
  white-space: nowrap;
}

.spark-col.latest .spark-val {
  color: var(--teal-700);
  font-weight: 700;
}

.spark-well {
  width: 100%;
  max-width: 22px;
  height: 70px;
  border-radius: 7px;
  background: #f2f5f5;
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}

.spark-bar {
  display: block;
  width: 100%;
  border-radius: 7px 7px 3px 3px;
  background: #8cc2ba;
  transition: height 240ms var(--ease-out);
}

.spark-col.latest .spark-bar {
  background: var(--teal-700);
}

.spark-date {
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: -0.02em;
  color: var(--ink-muted);
  white-space: nowrap;
}

.spark-col.latest .spark-date {
  color: var(--ink-primary);
  font-weight: 600;
}

.daily-bars {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.daily-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-variant-numeric: tabular-nums;
}

.d-date {
  width: 44px;
  flex: none;
  font-size: 12px;
  color: var(--ink-muted);
}

.daily-row.latest .d-date {
  color: var(--ink-primary);
  font-weight: 600;
}

.d-track {
  flex: 1;
  height: 6px;
  border-radius: 999px;
  background: #eef2f2;
  overflow: hidden;
}

.d-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: #8cc2ba;
}

.daily-row.latest .d-fill {
  background: var(--teal-700);
}

.d-val {
  width: 58px;
  flex: none;
  text-align: right;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.history-fold {
  padding: 13px 15px;
  gap: 0;
}

.history-fold summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
  cursor: pointer;
}

.history-fold summary::-webkit-details-marker {
  display: none;
}

.fold-ico {
  color: var(--ink-muted);
  flex: none;
  transition: transform 180ms ease;
}

.fold-ico.open,
.history-fold[open] .fold-ico {
  transform: rotate(180deg);
}

/* Multi-Period Trend Card */
.trend-seg {
  display: inline-grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 2px;
  padding: 2px;
  border-radius: 9px;
  background: var(--surface-soft);
}

.trend-seg-btn {
  min-width: 30px;
  height: 24px;
  padding: 0 7px;
  border-radius: 7px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

.trend-seg-btn:active {
  transform: none;
}

.trend-seg-btn.on {
  background: var(--surface);
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: 0 1px 2.5px rgba(18, 42, 46, 0.08);
}

.trend-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.trend-nav-btn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.trend-nav-btn:disabled {
  opacity: 0.34;
}

.trend-nav-mid {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}

.trend-nav-mid b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.trend-nav-mid small {
  font-size: 11.5px;
  color: var(--ink-muted);
}

/* Smooth Area/Line Chart (Month View) */
.line-wrap {
  display: flex;
  flex-direction: column;
  gap: 5px;
  user-select: none;
  -webkit-user-select: none;
}

.line-stage {
  position: relative;
  width: 100%;
  height: 112px;
  touch-action: pan-y;
  cursor: crosshair;
}

.line-svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.line-avg {
  stroke: var(--ink-muted);
  stroke-opacity: 0.3;
  stroke-width: 1;
  stroke-dasharray: 3 3;
}

.line-stroke {
  stroke: var(--teal-600);
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.line-avg-tag {
  position: absolute;
  right: 2px;
  transform: translateY(-115%);
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--surface);
  color: var(--ink-muted);
  font-size: 9.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  opacity: 0.9;
}

.line-guide {
  position: absolute;
  bottom: 6%;
  width: 1px;
  transform: translateX(-0.5px);
  background: linear-gradient(180deg, rgba(223, 142, 34, 0.55), rgba(223, 142, 34, 0.08));
  pointer-events: none;
}

.line-dot {
  position: absolute;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  background: var(--amber-500);
  border: 2px solid var(--surface);
  box-shadow: 0 0 0 3px rgba(223, 142, 34, 0.2);
  pointer-events: none;
}

.line-axis {
  position: relative;
  height: 14px;
  font-size: 10px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.line-axis span {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  white-space: nowrap;
}

.line-axis span:first-child {
  transform: translateX(0);
}

.line-axis span:last-child {
  transform: translateX(-100%);
}

.trend-bars {
  display: flex;
  align-items: stretch;
  gap: 4px;
  height: 116px;
  padding-top: 2px;
}

.trend-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  padding: 0;
}

.trend-col:active {
  transform: none;
}

.trend-val {
  height: 13px;
  font-size: 10px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.trend-col.hot .trend-val {
  color: var(--amber-600);
  font-weight: 600;
}

.trend-well {
  width: 100%;
  flex: 1;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.trend-bar {
  display: block;
  width: 72%;
  max-width: 22px;
  border-radius: 5px;
  background: #84bdb4;
  transition: height 180ms var(--ease-out), background-color 140ms ease;
}

.trend-bars.dense .trend-bar {
  width: 82%;
  border-radius: 3px;
}

.trend-bars.sparse .trend-bar {
  max-width: 30px;
  border-radius: 7px;
}

.trend-col.hot .trend-bar {
  background: var(--amber-500);
}

.trend-col.empty .trend-bar {
  background: var(--border-subtle);
}

.trend-lbl {
  height: 13px;
  font-size: 10px;
  color: var(--ink-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.trend-col.hot .trend-lbl {
  color: var(--ink-primary);
  font-weight: 600;
}

.trend-empty {
  margin: 14px 0;
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.trend-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
  font-size: 11.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.trend-foot b {
  color: var(--ink-primary);
  font-weight: 600;
}

.trend-delta {
  color: var(--ink-secondary);
}

/* Household Alerts & Push Thresholds Grouped Card */
.alert-group-card {
  padding: 0;
  gap: 0;
  overflow: hidden;
}

.ag-item + .ag-item {
  border-top: 1px solid var(--border-subtle);
}

.ag-head {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 46px;
  padding: 11px 15px;
  text-align: left;
  color: var(--ink-primary);
}

.ag-head:active {
  transform: none;
}

.ag-left {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.ag-left b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.ag-ico {
  color: var(--ok-text);
  flex: none;
}

.ag-meta {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ag-meta.on {
  color: var(--ok-text);
  font-weight: 500;
}

.ag-body {
  padding: 0 15px 14px;
}

.alert-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.alert-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--surface-soft);
  font-size: 12.5px;
  color: var(--ink-primary);
}

.alert-row small {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.ag-empty {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

.ag-warn {
  margin: 0;
  font-size: 11.5px;
  color: var(--warn-text);
}

.push-body {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding-top: 2px;
}

.push-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 12px;
  background: var(--surface-soft);
}

.push-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.push-copy b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.push-copy small {
  font-size: 11px;
  color: var(--ink-muted);
}

.e-switch {
  position: relative;
  width: 40px;
  height: 22px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  transition: background-color 180ms ease;
}

.e-switch:active {
  transform: none;
}

.e-switch::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 2.5px rgba(0, 0, 0, 0.16);
  transition: transform 180ms var(--ease-out);
}

.e-switch[aria-checked="true"] {
  background: var(--teal-700);
}

.e-switch[aria-checked="true"]::after {
  transform: translateX(18px);
}

.push-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.push-lbl {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-secondary);
}

.push-lbl b {
  font-weight: 600;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
}

.push-pills {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.push-pill {
  height: 30px;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.push-pill:active {
  transform: none;
}

.push-pill.on {
  background: var(--ok-bg);
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.history-list {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.history-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #f6f8f8;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.h-month {
  flex: 1;
  color: var(--ink-primary);
  font-weight: 500;
}

.h-kwh {
  color: var(--ink-secondary);
}

.h-bill {
  min-width: 62px;
  text-align: right;
  font-weight: 600;
  color: var(--ink-primary);
}

.sheet-foot {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 4px 0;
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.sheet-foot span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sheet-disclaimer {
  flex: none;
  margin: -4px 4px 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--ink-muted);
  opacity: 0.78;
}

@keyframes energy-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes energy-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}

@media (max-width: 385px) {
  .energy-card {
    border-radius: 18px;
  }

  .icon-well {
    top: 12px;
    left: 12px;
    width: 35px;
    height: 35px;
    border-radius: 11px;
  }

  .copy {
    top: 12px;
    left: 55px;
    right: 46px;
  }

  .copy b {
    font-size: 14px;
  }

  .copy small {
    font-size: 11.5px;
  }

  .energy-card.square .copy {
    top: auto;
    bottom: 12px;
    left: 12px;
    right: 12px;
  }

  .energy-card.mini .icon-well {
    top: 50%;
    left: 10px;
    width: 30px;
    height: 30px;
  }

  .energy-card.mini .copy {
    top: 50%;
    left: 46px;
  }

  .energy-card.mini .copy b {
    font-size: 13px;
  }

  .more-badge {
    top: 15px;
    right: 12px;
    width: 26px;
    height: 26px;
  }

  .meter-strip {
    left: 10px;
    right: 10px;
    bottom: 9px;
    padding: 5px 3px;
    border-radius: 12px;
  }

  .meter-strip.compact {
    bottom: 9px;
    padding: 4.5px 3px;
  }

  .meter-strip.compact .meter-col {
    min-width: 68px;
    padding: 1px 2px;
  }

  .meter-name {
    font-size: 10.5px;
  }

  .meter-nums strong,
  .meter-single-val {
    font-size: 13px;
  }

  .meter-strip.compact .meter-nums em {
    font-size: 10px;
  }
}
</style>
