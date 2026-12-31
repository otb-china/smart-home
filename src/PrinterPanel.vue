<script setup lang="ts">
import {computed, inject, ref, watch, onUnmounted} from 'vue'
import {busy, status, type cards, signPath, haCallHaService, notice} from './home'
import {features} from './features'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPrinterInfo, type PrinterSpoolSlot} from './capabilities'
import {AlertTriangle, Box, Camera, ChevronRight, Droplets, Flame, Lightbulb, PlugZap, Power, Thermometer, X} from 'lucide-vue-next'
import {printerMediaPath, filamentColorLabel} from './printer'
import {PLUG_LINKS_KEY, type PlugLinksApi} from './plugLinks'
import {
  FILAMENT_PRICE_FIELDS,
  fetchPrinterCost,
  savePrinterCostConfig,
  fmtJobDuration,
  fmtGrams,
  fmtKwh,
  fmtYuan,
  type PrinterCostSnapshot,
  type PrinterJobRecord
} from './printerCost'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'
import PrinterCamera from './PrinterCamera.vue'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'

type Card = (typeof cards.value)[number] & {glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const info = computed(() => extractPrinterInfo(props.card, online.value))

const amsGroups = computed(() => info.value.accessories.filter(g => g.slots.length > 1 || !!g.envText))
const singleSpools = computed(() => info.value.accessories.filter(g => g.slots.length === 1 && !g.envText))
const lamp = computed(() => props.card.items.find(i => i.printerPart === 'lamp'))
const speedSelect = computed(() => props.card.items.find(i => i.printerPart === 'speed'))
const cameraItem = computed(() => props.card.items.find(i => i.printerPart === 'camera'))
const coverItem = computed(() => props.card.items.find(i => i.printerPart === 'cover'))

const SPEED_LABELS: Record<string, string> = {
  silent: '静音',
  standard: '标准',
  normal: '标准',
  sport: '运动',
  ludicrous: '狂暴'
}

function speedLabel(opt: string): string {
  return SPEED_LABELS[opt.trim().toLowerCase()] ?? opt
}

const speedChoices = computed(() => {
  const item = speedSelect.value
  if (!item || !item.choices.length || ['unavailable', 'unknown'].includes(item.value)) return []
  const cur = item.value.trim().toLowerCase()
  return item.choices.map(value => ({
    value,
    label: speedLabel(value),
    active: value.trim().toLowerCase() === cur
  }))
})

const activeSpeedLabel = computed(() => {
  const hit = speedChoices.value.find(o => o.active)
  return hit?.label || info.value.speedText
})

const leftNozzle = computed(() => info.value.nozzles.find(n => n.side === 'left'))
const rightNozzle = computed(() => info.value.nozzles.find(n => n.side === 'right'))
const singleNozzle = computed(() => info.value.nozzles.find(n => n.side === 'single'))
const primaryLeftNozzle = computed(() => leftNozzle.value ?? singleNozzle.value)
const hasChassisHero = computed(() =>
  !!(info.value.nozzles.length || info.value.bed || info.value.chamber)
)
const chamberLit = computed(() => lamp.value?.value === 'on')
const anyNozzleHot = computed(() => info.value.nozzles.some(n => n.hot))

const plugLinks = inject<PlugLinksApi>(PLUG_LINKS_KEY)
const linkedPlug = computed(() => plugLinks?.linkedPlugReadoutFor(props.card.id) ?? null)
const poweredOff = computed(() => !!linkedPlug.value?.off)
const showChassis = computed(() => hasChassisHero.value || poweredOff.value)
const hasHeroStage = computed(() =>
  !!(showChassis.value || lamp.value || cameraItem.value || linkedPlug.value)
)

function hasActiveTarget(target?: string): boolean {
  if (target === undefined) return false
  const n = Number.parseFloat(target)
  return Number.isFinite(n) && n > 0
}

function thermalAria(label: string, current: string, unit: string, target?: string): string {
  return hasActiveTarget(target)
    ? `${label}当前 ${current}${unit}，目标 ${target}${unit}`
    : `${label} ${current}${unit}`
}

const pending = ref(false)
async function switchLamp() {
  const item = lamp.value
  if (!online.value || pending.value || !item || !['on', 'off'].includes(item.value)) return
  pending.value = true
  try {
    await haCallHaService('light', item.value === 'on' ? 'turn_off' : 'turn_on', {}, {entity_id: item.id})
    for (let n = 0; n < 24 && lamp.value?.id === item.id && lamp.value.value === item.value && online.value; n++)
      await new Promise(resolve => setTimeout(resolve, 250))
    if (lamp.value?.id === item.id && lamp.value.value !== (item.value === 'on' ? 'off' : 'on')) notice.value = '腔灯状态未确认'
  } catch {
    notice.value = '腔灯操作失败'
  } finally {
    pending.value = false
  }
}

const speedPending = ref(false)
async function setSpeed(option: string) {
  const item = speedSelect.value
  if (!online.value || speedPending.value || !item || ['unavailable', 'unknown'].includes(item.value)) return
  if (item.value.trim().toLowerCase() === option.trim().toLowerCase()) return
  speedPending.value = true
  const target = option.trim().toLowerCase()
  try {
    await haCallHaService('select', 'select_option', {option}, {entity_id: item.id})
    for (let n = 0; n < 24 && speedSelect.value?.id === item.id && speedSelect.value.value.trim().toLowerCase() !== target && online.value; n++)
      await new Promise(resolve => setTimeout(resolve, 250))
    if (speedSelect.value?.id === item.id && speedSelect.value.value.trim().toLowerCase() !== target) {
      notice.value = info.value.printing ? '打印速度状态未确认' : '打印速度未确认（打印中才可切换）'
    }
  } catch {
    notice.value = '打印速度切换失败'
  } finally {
    speedPending.value = false
  }
}

const cameraOpen = ref(false)
const visible = ref(!document.hidden)
const onVisibility = () => { visible.value = !document.hidden }
document.addEventListener('visibilitychange', onVisibility)
onUnmounted(() => document.removeEventListener('visibilitychange', onVisibility))

const cameraPath = computed(() =>
  cameraItem.value && online.value && visible.value && cameraItem.value.value !== 'unavailable'
    ? printerMediaPath('camera', cameraItem.value.id)
    : ''
)

const coverPath = computed(() =>
  coverItem.value && online.value && visible.value && coverItem.value.value !== 'unavailable'
    ? printerMediaPath('cover', coverItem.value.id)
    : ''
)

// Auto-sign live cover thumbnail so the job status card shows the current model plate preview
const coverSource = ref('')
const coverFailed = ref(false)
watch(() => props.card.id, () => { cameraOpen.value = false })
watch([coverPath, () => coverItem.value?.value ?? ''], async ([url], _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  coverSource.value = ''
  coverFailed.value = false
  if (!url) return
  const signed = await signPath(url, 60)
  if (!current) return
  if (signed) coverSource.value = signed
  else coverFailed.value = true
}, {immediate: true})

function toggleCamera() {
  if (!online.value && !cameraOpen.value) return
  cameraOpen.value = !cameraOpen.value
}

function spoolCode(accIdx: number, slot: PrinterSpoolSlot, slotIdx: number): string {
  const prefix = String.fromCharCode(65 + Math.min(accIdx, 25))
  const m = slot.label.match(/(\d+)/)
  return `${prefix}${m ? m[1] : slotIdx + 1}`
}

function isSpoolLoaded(slot?: PrinterSpoolSlot): boolean {
  if (!slot || slot.empty) return false
  return !['空', '未进料', '待确认'].includes(slot.material)
}

function isLowSpool(slot: PrinterSpoolSlot): boolean {
  return !slot.empty && slot.remain != null && slot.remain <= 15
}

function spoolFill(slot?: PrinterSpoolSlot): string {
  if (!slot || slot.empty || !slot.color) return 'var(--pr-spool-empty)'
  return slot.color
}

function spoolColorName(slot?: PrinterSpoolSlot): string {
  if (!isSpoolLoaded(slot)) return ''
  return filamentColorLabel(slot?.colorName, slot?.color, slot?.transparent)
}

function spoolInk(slot?: PrinterSpoolSlot): string {
  if (!slot || slot.empty || !slot.color) return 'var(--pr-spool-empty-ink)'
  const clean = slot.color.replace('#', '')
  if (clean.length !== 6) return 'rgba(255, 255, 255, 0.88)'
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum > 0.6 ? 'rgba(46, 62, 66, 0.84)' : 'rgba(255, 255, 255, 0.88)'
}

function isLightFilament(hex?: string): boolean {
  if (!hex) return false
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return false
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.78
}

function shortExtName(name: string): string {
  if (/左/.test(name)) return '左外置'
  if (/右/.test(name)) return '右外置'
  return name.replace(/料盘$/, '') || name
}

const clampedProgress = computed(() =>
  info.value.progress === null ? null : Math.max(0, Math.min(100, Math.round(info.value.progress)))
)

const isActiveJob = computed(() =>
  !poweredOff.value && (info.value.tone === 'running' || info.value.tone === 'paused')
)

const jobStateText = computed(() => poweredOff.value ? '已断电' : info.value.stateText)
const jobTone = computed(() => poweredOff.value ? 'idle' : info.value.tone)
const jobHintText = computed(() => poweredOff.value ? '' : info.value.hintText)

const doneLayerLabel = computed(() => {
  const s = info.value.layerShort
  if (!s) return ''
  const m = s.match(/^(\d+)\/(\d+)$/)
  if (m && m[1] === m[2]) return `共 ${m[2]} 层`
  return `${s} 层`
})

// ── Per-job Filament & Electricity Cost Tracking (HA qiguang_energy 1.3+) ──
const jobStatusEntityId = computed(() => props.card.items.find(i => i.printerPart === 'job')?.id ?? '')
const costSupported = computed(() => features.bambu && features.electricity && !!jobStatusEntityId.value)
const costSnap = ref<PrinterCostSnapshot | null>(null)
const costUnavailable = ref(false)
const costLoading = ref(false)
const costSaving = ref(false)
const costSheetOpen = ref(false)
const elecMode = ref<'auto' | 'custom'>('auto')
const elecInput = ref('')
const filamentInputs = ref<Record<string, string>>({})

useBackLayer(costSheetOpen, () => { costSheetOpen.value = false })

function fillCostForm(snap: PrinterCostSnapshot) {
  if (snap.config.electricity_price !== null) {
    elecMode.value = 'custom'
    elecInput.value = String(snap.config.electricity_price)
  } else {
    elecMode.value = 'auto'
    elecInput.value = String(snap.resolved_electricity_price)
  }
  const map: Record<string, string> = {}
  for (const f of FILAMENT_PRICE_FIELDS) {
    const val = snap.config.filament_prices[f.key]
    map[f.key] = val !== undefined ? String(val) : f.placeholder
  }
  filamentInputs.value = map
}

async function loadPrinterCost() {
  if (!costSupported.value || !online.value) return
  costLoading.value = true
  try {
    let snap = await fetchPrinterCost()
    if (!snap) return
    costUnavailable.value = false
    const linkedId = linkedPlug.value?.plugId ?? ''
    if (linkedId && snap.config.plug_device_id !== linkedId) {
      try {
        const updated = await savePrinterCostConfig({plug_device_id: linkedId})
        if (updated) snap = updated
      } catch {
        // 非管理员或瞬时失败时仍展示只读快照
      }
    }
    costSnap.value = snap
    fillCostForm(snap)
  } catch (err) {
    const code = (err as {code?: string})?.code
    costUnavailable.value = code === 'unknown_command' || code === 'not_found' || !costSnap.value
  } finally {
    costLoading.value = false
  }
}

watch([online, () => props.card.id, () => linkedPlug.value?.plugId ?? ''], () => {
  if (online.value && costSupported.value) void loadPrinterCost()
}, {immediate: true})

const activeCostJob = computed<PrinterJobRecord | null>(() => {
  const eid = jobStatusEntityId.value
  if (!eid || !costSnap.value) return null
  return costSnap.value.active[eid] ?? null
})

const latestCostJob = computed<PrinterJobRecord | null>(() => {
  const snap = costSnap.value
  if (!snap?.jobs.length) return null
  const eid = jobStatusEntityId.value
  return snap.jobs.find(j => !eid || j.printer_entity_id === eid) ?? snap.jobs[0] ?? null
})

const displayCostJob = computed<PrinterJobRecord | null>(() => {
  if (isActiveJob.value) return activeCostJob.value
  return latestCostJob.value
})

const costSummaryParts = computed(() => {
  const job = displayCostJob.value
  if (!job) return null
  const filament = job.weight_g !== null && job.weight_g > 0
    ? (job.filament_cost !== null ? `耗材 ${fmtGrams(job.weight_g)} · ${fmtYuan(job.filament_cost)}` : `耗材 ${fmtGrams(job.weight_g)}`)
    : ''
  const energy = job.energy_kwh !== null
    ? (job.energy_cost !== null ? `耗电 ${fmtKwh(job.energy_kwh)} · ${fmtYuan(job.energy_cost)}` : `耗电 ${fmtKwh(job.energy_kwh)}`)
    : ''
  const detail = [filament, energy].filter(Boolean).join('　')
  if (!detail) return null
  const total = job.total_cost !== null ? fmtYuan(job.total_cost) : ''
  return {detail, total}
})

const plugMeterLabel = computed(() => {
  if (!linkedPlug.value) return '未关联插座'
  const ps = costSnap.value?.plug_sensors
  if (!ps) return linkedPlug.value.plugName
  if (ps.has_energy) return `${linkedPlug.value.plugName}（电量计）`
  if (ps.has_power) return `${linkedPlug.value.plugName}（功率估算）`
  return `${linkedPlug.value.plugName}（无计量实体）`
})

const costHistory = computed(() => {
  const snap = costSnap.value
  if (!snap?.jobs.length) return []
  const eid = jobStatusEntityId.value
  return snap.jobs.filter(j => !eid || j.printer_entity_id === eid).slice(0, 8)
})

function fmtFinishedAt(iso: string): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const now = new Date()
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return `今天 ${hhmm}`
  return `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`
}

function openCostSheet() {
  costSheetOpen.value = true
  if (online.value && costSupported.value) void loadPrinterCost()
}

async function submitCostSettings() {
  if (costSaving.value || !online.value) return
  let electricity_price: number | null = null
  if (elecMode.value === 'custom') {
    const parsed = Number.parseFloat(elecInput.value)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 20) {
      notice.value = '请填写 0–20 元/度以内的电价'
      return
    }
    electricity_price = Math.round(parsed * 10000) / 10000
  }
  const filament_prices: Record<string, number> = {}
  for (const f of FILAMENT_PRICE_FIELDS) {
    const parsed = Number.parseFloat(filamentInputs.value[f.key] ?? '')
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 5000) {
      notice.value = `请填写有效的 ${f.label} 单价（元/kg）`
      return
    }
    filament_prices[f.key] = Math.round(parsed * 100) / 100
  }
  costSaving.value = true
  try {
    const updated = await savePrinterCostConfig({
      plug_device_id: linkedPlug.value?.plugId ?? costSnap.value?.config.plug_device_id ?? '',
      electricity_price,
      filament_prices
    })
    if (updated) {
      costSnap.value = updated
      fillCostForm(updated)
      notice.value = '耗材与电价设置已保存'
    }
  } catch (err) {
    const code = (err as {code?: string})?.code
    notice.value = code === 'unauthorized' ? '仅家庭管理员可修改单价' : '保存失败，请确认中枢已更新至 1.3.0'
  } finally {
    costSaving.value = false
  }
}
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="info.printing && !poweredOff"
    :show-rules="card.items.some(i => i.printerPart === 'job')"
    sheet-class="printer-sheet"
    @close="emit('close')"
  >
    <template v-if="linkedPlug && plugLinks" #header-extra>
      <button
        type="button"
        class="pr-head-plug"
        :class="{on: linkedPlug.on}"
        :aria-label="`管理关联插座 ${linkedPlug.plugName}`"
        :title="`关联插座：${linkedPlug.plugName}`"
        @click.stop="plugLinks.openPlugDetail(linkedPlug.plugId, card.id)"
      >
        <PlugZap :size="14" :stroke-width="2" aria-hidden="true"/>
      </button>
    </template>
    <!-- Shared vector shading definitions for 3D filament spools -->
    <svg class="pr-svg-defs" width="0" height="0" aria-hidden="true">
      <defs>
        <linearGradient id="pr-spool-cyl-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f7fafa" stop-opacity="0.22"/>
          <stop offset="22%" stop-color="#ffffff" stop-opacity="0.34"/>
          <stop offset="46%" stop-color="#f4f8f8" stop-opacity="0.1"/>
          <stop offset="78%" stop-color="#1a2629" stop-opacity="0.08"/>
          <stop offset="100%" stop-color="#141e21" stop-opacity="0.24"/>
        </linearGradient>
        <linearGradient id="pr-spool-flange-shadow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.1"/>
          <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="50%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="66%" stop-color="#000000" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.24"/>
        </linearGradient>
      </defs>
    </svg>

    <!-- 1. Open Borderless Hardware Hero Stage: 3D Printer + Corner Temps + Compact Dock -->
    <section v-if="hasHeroStage" class="pr-stage" :class="{lit: chamberLit && !poweredOff, off: poweredOff}" aria-label="设备状态与快捷控制">
      <div v-if="showChassis" class="pr-stage-grid">
        <!-- Left Telemetry Column: Left/Single Nozzle (Top) & Chamber (Bottom) -->
        <div class="pr-therm-col left">
          <div
            v-if="primaryLeftNozzle"
            class="pr-therm left"
            :class="{heating: hasActiveTarget(primaryLeftNozzle.target), live: primaryLeftNozzle.active}"
            :aria-label="thermalAria(primaryLeftNozzle.label, primaryLeftNozzle.current, primaryLeftNozzle.unit, primaryLeftNozzle.target)"
          >
            <span class="pr-therm-label">
              <i v-if="primaryLeftNozzle.active" class="pr-therm-dot" aria-hidden="true"/>
              <span>{{primaryLeftNozzle.label}}</span>
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5.2 2.6 H12.8 V6.6 L10.3 9.6 H7.7 L5.2 6.6 Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/>
                <path d="M6.2 12.2 Q5.4 13.8 6.2 15.2 M9 12.2 Q8.2 13.8 9 15.2 M11.8 12.2 Q11 13.8 11.8 15.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
              </svg>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{primaryLeftNozzle.current}}</span>
              <em class="pr-therm-unit">{{primaryLeftNozzle.unit}}</em>
            </div>
            <span class="pr-therm-sub" :class="{hidden: !hasActiveTarget(primaryLeftNozzle.target)}">
              {{hasActiveTarget(primaryLeftNozzle.target) ? `/${primaryLeftNozzle.target}°` : '·'}}
            </span>
          </div>
          <span v-else class="pr-therm-spacer" aria-hidden="true"/>

          <div
            v-if="info.chamber"
            class="pr-therm left"
            :class="{heating: hasActiveTarget(info.chamber.target)}"
            :aria-label="thermalAria('腔温', info.chamber.current, info.chamber.unit, info.chamber.target)"
          >
            <span class="pr-therm-label">
              <span>腔温</span>
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <rect x="2.5" y="2.5" width="13" height="13" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.4"/>
                <path d="M6.4 6.2 Q5.6 9 6.4 11.8 M9 6.2 Q8.2 9 9 11.8 M11.6 6.2 Q10.8 9 11.6 11.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
              </svg>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{info.chamber.current}}</span>
              <em class="pr-therm-unit">{{info.chamber.unit}}</em>
            </div>
            <span class="pr-therm-sub" :class="{hidden: !hasActiveTarget(info.chamber.target)}">
              {{hasActiveTarget(info.chamber.target) ? `/${info.chamber.target}°` : '·'}}
            </span>
          </div>
        </div>

        <!-- Center 3D Precision Printer Illustration (Tap chassis directly to toggle chamber light) -->
        <component
          :is="lamp ? 'button' : 'div'"
          :type="lamp ? 'button' : undefined"
          class="pr-chassis-wrap"
          :class="{interactive: !!lamp}"
          :disabled="lamp ? (pending || !online || !['on', 'off'].includes(lamp.value)) : undefined"
          :aria-label="lamp ? (lamp.value === 'on' ? '点击关闭腔灯' : '点击开启腔灯') : undefined"
          @click="lamp ? switchLamp() : undefined"
        >
          <svg class="pr-chassis-svg" viewBox="28 16 170 198" aria-hidden="true">
            <defs>
              <radialGradient id="pr-floor-shadow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#1a2e32" stop-opacity="0.18"/>
                <stop offset="56%" stop-color="#1a2e32" stop-opacity="0.07"/>
                <stop offset="100%" stop-color="#1a2e32" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="pr-roof-metal" x1="0" y1="0" x2="1" y2="0.6">
                <stop offset="0%" stop-color="#a8b4ba"/>
                <stop offset="52%" stop-color="#8d9aa0"/>
                <stop offset="100%" stop-color="#768389"/>
              </linearGradient>
              <linearGradient id="pr-roof-glass" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#455158"/>
                <stop offset="55%" stop-color="#333e44"/>
                <stop offset="100%" stop-color="#273035"/>
              </linearGradient>
              <linearGradient id="pr-front-metal" x1="0" y1="0" x2="1" y2="0.35">
                <stop offset="0%" stop-color="#849197"/>
                <stop offset="48%" stop-color="#6b777d"/>
                <stop offset="92%" stop-color="#78858b"/>
                <stop offset="100%" stop-color="#5d686e"/>
              </linearGradient>
              <linearGradient id="pr-side-metal" x1="0" y1="0" x2="1" y2="0.2">
                <stop offset="0%" stop-color="#5b666c"/>
                <stop offset="55%" stop-color="#4b555b"/>
                <stop offset="100%" stop-color="#3f484e"/>
              </linearGradient>
              <linearGradient id="pr-chamber-wall" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#303c42"/>
                <stop offset="54%" stop-color="#252f34"/>
                <stop offset="100%" stop-color="#1c2428"/>
              </linearGradient>
              <radialGradient id="pr-chamber-glow" cx="50%" cy="6%" r="78%">
                <stop offset="0%" stop-color="#fff4d6" stop-opacity="0.62"/>
                <stop offset="42%" stop-color="#f8dfa4" stop-opacity="0.24"/>
                <stop offset="100%" stop-color="#f8dfa4" stop-opacity="0"/>
              </radialGradient>
              <radialGradient id="pr-nozzle-heat" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#f6ae3c" stop-opacity="0.72"/>
                <stop offset="100%" stop-color="#f6ae3c" stop-opacity="0"/>
              </radialGradient>
              <linearGradient id="pr-glass-sheen" x1="0" y1="0" x2="0.9" y2="1">
                <stop offset="0%" stop-color="#ffffff" stop-opacity="0.2"/>
                <stop offset="42%" stop-color="#ffffff" stop-opacity="0.06"/>
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="pr-handle-metal" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#d2dce0"/>
                <stop offset="60%" stop-color="#a5b2b8"/>
                <stop offset="100%" stop-color="#7f8c92"/>
              </linearGradient>
              <clipPath id="pr-door-clip">
                <path d="M48 56.8 L132 63.2 Q134 63.4 134 65.4 L134 182.4 Q134 184.4 132 184.2 L48 177.8 Q46 177.6 46 175.6 L46 58.6 Q46 56.6 48 56.8 Z"/>
              </clipPath>
            </defs>

            <!-- Soft Studio Plinth Contact Shadow -->
            <ellipse cx="114" cy="196" rx="75" ry="13" fill="url(#pr-floor-shadow)"/>

            <!-- Precision Rubber Feet -->
            <path d="M43 189 L57 190.1 L55.5 195.4 L44.5 194.5 Z" fill="#232a2e"/>
            <path d="M126 195.5 L140 196.6 L138.5 202 L127.5 201.1 Z" fill="#232a2e"/>
            <path d="M170 186.8 L183 182.4 L181.5 188 L171.2 191.5 Z" fill="#1b2124"/>

            <!-- Top Brushed Aluminum Roof Frame -->
            <path d="M82 24 L186 32 L142 47 L38 39 Z" fill="url(#pr-roof-metal)"/>
            <!-- Recessed Tinted Top Glass Lid -->
            <path d="M84 27 L171 33.7 L140 44.2 L53 37.5 Z" fill="url(#pr-roof-glass)" stroke="rgba(255,255,255,0.16)" stroke-width="0.7"/>
            <path d="M84 27 L124 30.1 L93 40.6 L53 37.5 Z" fill="rgba(255,255,255,0.06)"/>

            <!-- Right 3D Brushed Side Panel -->
            <path d="M142 47 L186 32 L186 179 Q186 182 183 183 L142 197 Z" fill="url(#pr-side-metal)"/>
            <!-- Signature Smoked Side Observation Window -->
            <path d="M150 61.5 Q150 59.5 152 58.8 L176 50.7 Q178 50 178 52 L178 97 Q178 99 176 99.7 L152 107.8 Q150 108.5 150 106.5 Z" fill="#1a2226" stroke="rgba(255,255,255,0.1)" stroke-width="0.75"/>
            <path d="M152 72 L176 63.8 L176 74 L152 82.2 Z" fill="rgba(255,255,255,0.045)"/>
            <!-- Subtle Lower Side Ventilation Louvers -->
            <path d="M152 162 L176 153.8 M152 168 L176 159.8 M152 174 L176 165.8" stroke="rgba(14,20,24,0.42)" stroke-width="1.35" stroke-linecap="round"/>

            <!-- Front Anodized Aluminum Chassis Bezel -->
            <path d="M38 39 L142 47 L142 197 L40.8 189.2 Q38 189 38 186.2 Z" fill="url(#pr-front-metal)"/>
            <!-- Machined Chamfer Specular Catchlights -->
            <line x1="38.5" y1="39.3" x2="141.6" y2="47.2" stroke="rgba(255,255,255,0.34)" stroke-width="0.9"/>
            <line x1="141.5" y1="47.5" x2="141.5" y2="196.4" stroke="rgba(255,255,255,0.22)" stroke-width="0.9"/>
            <line x1="142.2" y1="47" x2="185.6" y2="32.2" stroke="rgba(255,255,255,0.14)" stroke-width="0.8"/>
            <!-- Subtle Front Upper Brand Accent Line -->
            <path d="M111 52.2 L131 53.7" stroke="rgba(255,255,255,0.3)" stroke-width="1.9" stroke-linecap="round"/>

            <!-- Smoked Front Glass Door Frame -->
            <path d="M48 56.8 L132 63.2 Q134 63.4 134 65.4 L134 182.4 Q134 184.4 132 184.2 L48 177.8 Q46 177.6 46 175.6 L46 58.6 Q46 56.6 48 56.8 Z" fill="url(#pr-chamber-wall)" stroke="#2e383d" stroke-width="1.2"/>

            <!-- Chamber Precision Interior (Clipped to Glass Door) -->
            <g clip-path="url(#pr-door-clip)">
              <!-- Live Overhead Chamber Light Illumination -->
              <rect v-if="chamberLit" x="45" y="55" width="90" height="132" fill="url(#pr-chamber-glow)"/>
              <!-- Interior Depth Walls (Exact Parallel 3D Projection) -->
              <path d="M64 64 L134 69.4 M64 64 L64 169 L134 174.4 M46 177.6 L64 169" fill="none" stroke="rgba(255,255,255,0.065)" stroke-width="0.9"/>
              <!-- Twin Z-Axis Chrome Leadscrews -->
              <line x1="69" y1="65" x2="69" y2="169" stroke="rgba(210,224,230,0.12)" stroke-width="1.45"/>
              <line x1="120" y1="69" x2="120" y2="173" stroke="rgba(210,224,230,0.1)" stroke-width="1.35"/>

              <!-- Overhead LED Strip -->
              <path d="M55 60.5 L125 65.9 L125 68.1 L55 62.7 Z" :fill="chamberLit ? '#fff5d8' : '#39464c'"/>

              <!-- Upper Carbon XY Gantry Rails -->
              <path d="M46 76.5 L134 83.3" stroke="#445158" stroke-width="2.6"/>
              <path d="M46 82.8 L134 89.6" stroke="#354046" stroke-width="2"/>

              <!-- Precision Dual-Extruder Toolhead -->
              <path d="M82 71.2 L106 73.1 Q108 73.3 108 75.3 L108 98.2 Q108 100.2 106 100 L82 98.1 Q80 97.9 80 95.9 L80 73 Q80 71 82 71.2 Z" :fill="chamberLit ? '#54636a' : '#3e4a50'" stroke="rgba(255,255,255,0.18)" stroke-width="0.85"/>
              <!-- Cooling Duct Ring -->
              <circle cx="94" cy="85.8" r="6" fill="#232c31" stroke="#6d7e85" stroke-width="1.1"/>
              <circle cx="94" cy="85.8" r="2.1" :fill="info.printing ? '#49c6b4' : '#8598a0'"/>
              <!-- Dual Nozzle Tips -->
              <path d="M89.5 98.8 L91.5 99 L90.8 102.3 L90.1 102.2 Z M96.5 99.4 L98.5 99.6 L97.8 102.9 L97.1 102.8 Z" fill="#9fb0b7"/>
              <!-- Subtle Thermal Glow Under Hot Nozzle -->
              <ellipse v-if="anyNozzleHot" cx="94" cy="103.5" rx="13" ry="4.8" fill="url(#pr-nozzle-heat)"/>

              <!-- Textured PEI Build Plate / Heatbed (True Parallel 3D Slab) -->
              <path d="M65 145.5 L131 150.6 L117 158.6 L51 153.5 Z" :fill="chamberLit ? '#4c5960' : '#333f45'" stroke="rgba(255,255,255,0.12)" stroke-width="0.8"/>
              <path d="M51 153.5 L117 158.6 L117 162.8 L51 157.7 Z" fill="#222b2f"/>
              <path d="M117 158.6 L131 150.6 L131 154.8 L117 162.8 Z" fill="#1a2125"/>
              <!-- Heated Bed Edge Accent -->
              <path v-if="info.bed?.hot" d="M53 153.7 L116 158.5" stroke="#f2a93b" stroke-width="1.9" stroke-linecap="round" opacity="0.9"/>

              <!-- Crisp Specular Front Glass Reflection -->
              <path d="M77 58.9 L134 63.3 L103 182.1 L46 177.6 Z" fill="url(#pr-glass-sheen)"/>
              <path d="M46 124 L134 74 L134 89 L46 139 Z" fill="rgba(255,255,255,0.035)"/>
            </g>

            <!-- Flush Vertical Brushed Aluminum Door Handle + Soft Shadow -->
            <rect x="124.2" y="107" width="3.5" height="32" rx="1.75" fill="rgba(8,14,18,0.42)"/>
            <rect x="125.6" y="106" width="3.5" height="32" rx="1.75" fill="url(#pr-handle-metal)" stroke="rgba(16,24,28,0.28)" stroke-width="0.5"/>

            <!-- Sleek Flush Angled Touchscreen (Perspective-Matched to Top Bezel) -->
            <path d="M47 22.8 L79.5 25.3 Q82 25.5 81.6 28 L79.5 40.2 Q79.2 42.4 76.8 42.2 L46.2 39.8 Q43.8 39.6 44.2 37.2 L45.3 25 Q45.5 22.7 47 22.8 Z" fill="#232b2f" stroke="#76848a" stroke-width="0.9"/>
            <line x1="47.2" y1="23.4" x2="79.2" y2="25.9" stroke="rgba(255,255,255,0.26)" stroke-width="0.7"/>
            <path d="M47.8 25.2 L78.4 27.6 L76.7 39.5 L46.5 37.2 Z" fill="#131b1e"/>
            <!-- Mini Display Status Ring & Telemetry Bars -->
            <circle cx="55.2" cy="31.9" r="3.9" fill="none" :stroke="info.printing ? '#3ac2ae' : '#4a6066'" stroke-width="1.35"/>
            <circle cx="55.2" cy="31.9" r="1.2" :fill="info.printing ? '#80e2d2' : '#738b91'"/>
            <line x1="62.2" y1="29.4" x2="73.2" y2="30.2" stroke="#5f757b" stroke-width="1.35" stroke-linecap="round"/>
            <line x1="62" y1="33.1" x2="71.2" y2="33.8" stroke="#475a60" stroke-width="1.25" stroke-linecap="round"/>
            <line x1="61.7" y1="36.5" x2="68.5" y2="37" stroke="#3c4d52" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </component>

        <!-- Right Telemetry Column: Right Nozzle (Top) & Heatbed (Bottom) -->
        <div class="pr-therm-col right">
          <div
            v-if="rightNozzle"
            class="pr-therm right"
            :class="{heating: hasActiveTarget(rightNozzle.target), live: rightNozzle.active}"
            :aria-label="thermalAria(rightNozzle.label, rightNozzle.current, rightNozzle.unit, rightNozzle.target)"
          >
            <span class="pr-therm-label">
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5.2 2.6 H12.8 V6.6 L10.3 9.6 H7.7 L5.2 6.6 Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/>
                <path d="M6.2 12.2 Q5.4 13.8 6.2 15.2 M9 12.2 Q8.2 13.8 9 15.2 M11.8 12.2 Q11 13.8 11.8 15.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
              </svg>
              <span>{{rightNozzle.label}}</span>
              <i v-if="rightNozzle.active" class="pr-therm-dot" aria-hidden="true"/>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{rightNozzle.current}}</span>
              <em class="pr-therm-unit">{{rightNozzle.unit}}</em>
            </div>
            <span class="pr-therm-sub" :class="{hidden: !hasActiveTarget(rightNozzle.target)}">
              {{hasActiveTarget(rightNozzle.target) ? `/${rightNozzle.target}°` : '·'}}
            </span>
          </div>
          <span v-else class="pr-therm-spacer" aria-hidden="true"/>

          <div
            v-if="info.bed"
            class="pr-therm right"
            :class="{heating: hasActiveTarget(info.bed.target)}"
            :aria-label="thermalAria('热床', info.bed.current, info.bed.unit, info.bed.target)"
          >
            <span class="pr-therm-label">
              <svg class="pr-therm-ico" viewBox="0 0 18 18" aria-hidden="true">
                <path d="M5.6 4.8 Q4.7 7.4 5.6 10 M9 4.8 Q8.1 7.4 9 10 M12.4 4.8 Q11.5 7.4 12.4 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
                <line x1="2.6" y1="13.8" x2="15.4" y2="13.8" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
              </svg>
              <span>热床</span>
            </span>
            <div class="pr-therm-val-row">
              <span class="pr-therm-val">{{info.bed.current}}</span>
              <em class="pr-therm-unit">{{info.bed.unit}}</em>
            </div>
            <span class="pr-therm-sub" :class="{hidden: !hasActiveTarget(info.bed.target)}">
              {{hasActiveTarget(info.bed.target) ? `/${info.bed.target}°` : '·'}}
            </span>
          </div>
        </div>
      </div>

      <!-- Compact Centered Micro-Capsule Dock (Linked Plug Power + Light + Live Camera) -->
      <div v-if="linkedPlug || lamp || cameraItem" class="pr-quick-dock">
        <button
          v-if="linkedPlug && plugLinks"
          type="button"
          class="pr-pill-btn power"
          :class="{on: linkedPlug.on}"
          :disabled="!online || !!busy || !linkedPlug.canToggle"
          :aria-pressed="linkedPlug.on"
          :aria-label="linkedPlug.on ? '关闭打印机电源' : '开启打印机电源'"
          @click="plugLinks.toggleLinkedPlug(card.id)"
        >
          <Power :size="14" :stroke-width="1.85" aria-hidden="true"/>
          <span>{{linkedPlug.on ? (linkedPlug.powerText ? `电源 · ${linkedPlug.powerText}` : '电源') : linkedPlug.off ? '已断电' : '电源'}}</span>
        </button>

        <button
          v-if="lamp"
          type="button"
          class="pr-pill-btn lamp"
          :class="{on: lamp.value === 'on'}"
          role="switch"
          aria-label="腔灯照明"
          :aria-checked="lamp.value === 'on'"
          :disabled="pending || !online || poweredOff || !['on', 'off'].includes(lamp.value)"
          @click="switchLamp"
        >
          <Lightbulb :size="14" :stroke-width="1.8" aria-hidden="true"/>
          <span>照明</span>
        </button>

        <button
          v-if="cameraItem"
          type="button"
          class="pr-pill-btn cam"
          :class="{active: cameraOpen}"
          :aria-pressed="cameraOpen"
          :disabled="(!online || poweredOff) && !cameraOpen"
          @click="toggleCamera"
        >
          <Camera :size="14" :stroke-width="1.8" aria-hidden="true"/>
          <span>{{cameraOpen ? '收起' : '画面'}}</span>
        </button>
      </div>
    </section>

    <!-- Inline Expanded Live Camera Preview (anchored directly under 画面 pill) -->
    <section v-if="cameraOpen && visible" class="pr-card pr-media-card">
      <div class="pr-media-head">
        <span>实时画面</span>
        <button type="button" class="pr-media-close" aria-label="收起实时画面" @click="cameraOpen = false">
          <X :size="14"/>
        </button>
      </div>
      <div class="pr-media-stage">
        <PrinterCamera v-if="cameraPath" :key="cameraPath" :entity-id="cameraItem!.id"/>
        <span v-else>摄像头暂不可用</span>
      </div>
    </section>

    <!-- 2. Quiet Job Status Card (Floating 3D Model + Current/Last Print Status) -->
    <section class="pr-card pr-job-card">
      <div class="pr-job-main">
        <span class="pr-thumb" :class="{empty: !(coverSource && !coverFailed)}" aria-hidden="true">
          <img
            v-if="coverSource && !coverFailed"
            :src="coverSource"
            alt=""
            referrerpolicy="no-referrer"
            @error="coverFailed = true"
          />
          <Box v-else :size="20" :stroke-width="1.65" class="pr-thumb-ph"/>
        </span>

        <div class="pr-job-body">
          <div class="pr-job-top">
            <span class="pr-job-status" :class="jobTone">
              <i class="pr-status-dot" :class="{pulse: jobTone === 'running'}" aria-hidden="true"/>
              <span>{{jobStateText}}</span>
            </span>
            <span v-if="isActiveJob && info.remainText" class="pr-job-sub">· {{info.remainText}}</span>
            <span v-else-if="!isActiveJob && !poweredOff && doneLayerLabel" class="pr-job-sub">· {{doneLayerLabel}}</span>

            <strong v-if="isActiveJob && clampedProgress !== null" class="pr-job-pct">{{clampedProgress}}<em>%</em></strong>
          </div>

          <div
            v-if="isActiveJob && clampedProgress !== null"
            class="pr-job-prog"
          >
            <div
              class="pr-job-track"
              role="progressbar"
              :aria-valuenow="clampedProgress"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <div class="pr-job-fill" :class="info.tone" :style="{width: clampedProgress + '%'}"/>
            </div>
            <span v-if="info.layerShort" class="pr-job-layer">{{info.layerShort}} 层</span>
          </div>
        </div>
      </div>

      <div v-if="info.alertText && !poweredOff" class="pr-job-alert">
        <AlertTriangle :size="14"/>
        <span>{{info.alertText}}</span>
      </div>
      <p v-else-if="jobHintText" class="pr-job-hint">{{jobHintText}}</p>

      <button
        v-if="costSupported"
        type="button"
        class="pr-cost-bar"
        @click="openCostSheet"
      >
        <span class="pr-cost-line" :class="{muted: !costSummaryParts}">
          {{costSummaryParts ? costSummaryParts.detail : '耗材与耗电统计 · 单价设置'}}
        </span>
        <strong v-if="costSummaryParts?.total" class="pr-cost-total">{{costSummaryParts.total}}</strong>
        <ChevronRight :size="14" :stroke-width="2" class="pr-cost-chev" aria-hidden="true"/>
      </button>
    </section>

    <!-- 3. Printing Speed Control (only when exposed by printer) -->
    <section v-if="speedChoices.length" class="pr-card pr-speed-card">
      <div class="pr-speed-head">
        <span class="pr-speed-title">打印速度</span>
        <small class="pr-speed-cur">{{speedPending ? '切换中…' : activeSpeedLabel}}</small>
      </div>
      <div class="pr-speed-seg" role="radiogroup" aria-label="打印速度">
        <button
          v-for="opt in speedChoices"
          :key="opt.value"
          type="button"
          role="radio"
          :aria-checked="opt.active"
          :class="{active: opt.active}"
          :disabled="speedPending || !online"
          @click="setSpeed(opt.value)"
        >{{opt.label}}</button>
      </div>
    </section>

    <!-- 4. Filament & Spools (AMS 3D Spools + External Spools) -->
    <template v-if="amsGroups.length || singleSpools.length">
      <div class="pr-sec-head">
        <span>耗材</span>
      </div>

      <!-- 4a. AMS Units -->
      <section v-for="(acc, accIdx) in amsGroups" :key="acc.name" class="pr-card pr-ams-card">
        <div class="pr-ams-head">
          <div class="pr-ams-title">
            <span class="pr-ams-name">{{acc.name}}</span>
            <span v-if="acc.connectedNozzle" class="pr-link-tag">
              {{acc.connectedNozzle === 'left' ? '左喷嘴' : '右喷嘴'}}
            </span>
            <span v-if="acc.drying" class="pr-dry-tag">
              <Flame :size="11"/>干燥中
            </span>
          </div>
          <div v-if="acc.humText || acc.tempText || acc.envText" class="pr-env-pill">
            <template v-if="acc.humText || acc.tempText">
              <span v-if="acc.humText" class="pr-env-bit">
                <Droplets :size="12" class="pr-hum-ico"/>{{acc.humText}}
              </span>
              <i v-if="acc.humText && acc.tempText" class="pr-env-sep"/>
              <span v-if="acc.tempText" class="pr-env-bit">
                <Thermometer :size="12" class="pr-tmp-ico"/>{{acc.tempText}}
              </span>
            </template>
            <span v-else class="pr-env-bit">{{acc.envText}}</span>
          </div>
        </div>

        <div
          v-if="acc.slots.length"
          class="pr-spools-row"
          :style="{'--slot-cols': Math.min(Math.max(acc.slots.length, 2), 4)}"
        >
          <div
            v-for="(slot, slotIdx) in acc.slots"
            :key="slot.id"
            class="pr-spool-item"
            :class="{active: slot.active, empty: slot.empty}"
          >
            <div class="pr-spool-head">
              <span class="pr-spool-mat">{{slot.empty ? '空' : slot.material}}</span>
              <span class="pr-spool-color">{{spoolColorName(slot) || (slot.empty ? '—' : '')}}</span>
            </div>

            <svg class="pr-spool-svg" viewBox="0 0 72 78" aria-hidden="true">
              <ellipse cx="36" cy="69" rx="21" ry="3.8" class="sp-shadow"/>
              <rect
                v-if="slot.active"
                x="24"
                y="58"
                width="4"
                height="16"
                rx="2"
                :fill="spoolFill(slot)"
              />
              <ellipse cx="19" cy="36" rx="8.4" ry="25.5" class="sp-flange-back"/>
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                :fill="spoolFill(slot)"
                class="sp-drum"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-cyl-shade)"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-flange-shadow)"
              />
              <ellipse cx="48.6" cy="36" rx="8.5" ry="25.5" class="sp-flange-edge"/>
              <ellipse cx="50.4" cy="36" rx="8.4" ry="25.5" class="sp-flange-front"/>
              <ellipse cx="50.4" cy="36" rx="4.6" ry="14" class="sp-hub-ring"/>
              <ellipse cx="50.4" cy="36" rx="2.5" ry="7.6" class="sp-core-hole"/>
              <text
                x="26"
                y="40.2"
                text-anchor="middle"
                class="sp-code"
                :fill="spoolInk(slot)"
              >{{spoolCode(accIdx, slot, slotIdx)}}</text>
              <circle
                v-if="slot.active"
                cx="26"
                cy="50.2"
                r="2.5"
                class="sp-active-dot"
              />
            </svg>

            <div class="pr-spool-foot">
              <small class="pr-spool-pct" :class="{live: slot.active, low: isLowSpool(slot)}">
                <template v-if="slot.active">在用</template>
                <template v-else-if="!slot.empty && slot.remain != null">{{slot.remain}}%</template>
                <template v-else>{{slot.empty ? '空槽' : '已载入'}}</template>
              </small>
              <div class="pr-spool-bar" :class="{empty: slot.empty || slot.remain == null}">
                <i
                  v-if="!slot.empty && slot.remain != null"
                  :class="{light: isLightFilament(slot.color)}"
                  :style="{width: Math.max(16, Math.min(100, slot.remain)) + '%', background: slot.color || 'var(--teal-600)'}"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 4b. External Spools Card -->
      <section v-if="singleSpools.length" class="pr-card pr-ext-card">
        <div class="pr-card-head">
          <span>外置料盘</span>
        </div>
        <div class="pr-ext-grid" :class="{single: singleSpools.length === 1}">
          <div
            v-for="acc in singleSpools"
            :key="acc.name"
            class="pr-ext-item"
            :class="{loaded: isSpoolLoaded(acc.slots[0]), active: acc.slots[0]?.active}"
          >
            <svg class="pr-spool-svg ext" viewBox="0 0 72 78" aria-hidden="true">
              <ellipse cx="36" cy="69" rx="21" ry="3.8" class="sp-shadow"/>
              <rect
                v-if="isSpoolLoaded(acc.slots[0])"
                x="24"
                y="58"
                width="4"
                height="16"
                rx="2"
                :fill="spoolFill(acc.slots[0])"
              />
              <ellipse cx="19" cy="36" rx="8.4" ry="25.5" class="sp-flange-back"/>
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                :fill="spoolFill(acc.slots[0])"
                class="sp-drum"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-cyl-shade)"
              />
              <path
                d="M19 13 L48 13 A7.4 23 0 0 1 48 59 L19 59 A7.4 23 0 0 1 19 13 Z"
                fill="url(#pr-spool-flange-shadow)"
              />
              <ellipse cx="48.6" cy="36" rx="8.5" ry="25.5" class="sp-flange-edge"/>
              <ellipse cx="50.4" cy="36" rx="8.4" ry="25.5" class="sp-flange-front"/>
              <ellipse cx="50.4" cy="36" rx="4.6" ry="14" class="sp-hub-ring"/>
              <ellipse cx="50.4" cy="36" rx="2.5" ry="7.6" class="sp-core-hole"/>
              <text
                x="26"
                y="40.2"
                text-anchor="middle"
                class="sp-code ext"
                :fill="spoolInk(acc.slots[0])"
              >Ext</text>
            </svg>

            <div class="pr-ext-copy">
              <div class="pr-ext-top">
                <span class="pr-ext-side">{{shortExtName(acc.name)}}</span>
                <em v-if="acc.slots[0]?.active" class="pr-ext-badge live">在用</em>
                <em v-else-if="isSpoolLoaded(acc.slots[0])" class="pr-ext-badge">已进料</em>
              </div>
              <div class="pr-ext-val">
                <span class="pr-ext-mat" :class="{muted: !isSpoolLoaded(acc.slots[0])}">
                  {{acc.slots[0]?.material || '空'}}
                </span>
                <span v-if="spoolColorName(acc.slots[0])" class="pr-ext-color">
                  · {{spoolColorName(acc.slots[0])}}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </template>

    <AllEntitiesDrawer
      :items="card.items"
      :card-name="card.name"
      :card-room="card.room"
    />

    <!-- Per-job Cost Settings & History Sheet -->
    <Teleport to="body">
      <div v-if="costSheetOpen" class="pc-mask device-sheet-mask" @click.self="costSheetOpen = false">
        <section
          v-sheet-dismiss="() => { costSheetOpen = false }"
          class="pc-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="打印消耗与单价设置"
        >
          <div class="sheet-sticky-top">
            <div class="sheet-grabber" aria-hidden="true"></div>
            <div class="pc-head">
              <b>打印消耗与单价</b>
              <button
                v-if="costSnap && !costUnavailable"
                type="button"
                class="pc-save-btn"
                :disabled="costSaving || !online"
                @click="submitCostSettings"
              >{{costSaving ? '保存中…' : '保存'}}</button>
            </div>
          </div>

          <p v-if="!online" class="pc-empty">中枢未连接</p>
          <p v-else-if="costLoading && !costSnap" class="pc-empty">正在读取配置…</p>
          <p v-else-if="costUnavailable && !costSnap" class="pc-empty">
            中枢组件尚未更新，部署新版「栖光 · 蒙电日用量」后即可记录每次打印的耗材克数、电度数与费用。
          </p>
          <template v-else-if="costSnap">
            <!-- Metering & Electricity Unit Price -->
            <div class="pc-card">
              <div class="pc-row">
                <span class="pc-row-label">计量插座</span>
                <span class="pc-row-val">{{plugMeterLabel}}</span>
              </div>
              <div class="pc-row stack">
                <div class="pc-row-head">
                  <span class="pc-row-label">电价来源</span>
                  <div class="pc-seg" role="radiogroup" aria-label="电价来源">
                    <button
                      type="button"
                      role="radio"
                      :class="{on: elecMode === 'auto'}"
                      :aria-checked="elecMode === 'auto'"
                      @click="elecMode = 'auto'"
                    >自动电表</button>
                    <button
                      type="button"
                      role="radio"
                      :class="{on: elecMode === 'custom'}"
                      :aria-checked="elecMode === 'custom'"
                      @click="elecMode = 'custom'"
                    >自定义</button>
                  </div>
                </div>
                <div v-if="elecMode === 'auto'" class="pc-hint">
                  当前自动读取：{{costSnap.resolved_electricity_price}} 元/度（{{costSnap.electricity_source === 'meter' ? '蒙电居民档位' : '默认参考价'}}）
                </div>
                <label v-else class="pc-num-field">
                  <span>单价</span>
                  <input
                    v-model="elecInput"
                    type="number"
                    inputmode="decimal"
                    step="0.01"
                    min="0"
                    max="20"
                    placeholder="0.415"
                  />
                  <em>元/度</em>
                </label>
              </div>
            </div>

            <!-- Filament Unit Prices (RMB / kg) -->
            <h4 class="pc-sec-title">耗材单价（元 / kg）</h4>
            <div class="pc-card pc-mat-grid">
              <label v-for="f in FILAMENT_PRICE_FIELDS" :key="f.key" class="pc-mat-cell">
                <span>{{f.label}}</span>
                <div class="pc-mat-input">
                  <input
                    v-model="filamentInputs[f.key]"
                    type="number"
                    inputmode="decimal"
                    step="1"
                    min="0"
                    max="5000"
                    :placeholder="f.placeholder"
                  />
                  <em>元</em>
                </div>
              </label>
            </div>

            <!-- Recent Print Consumption History -->
            <template v-if="costHistory.length">
              <h4 class="pc-sec-title">最近打印消耗</h4>
              <div class="pc-card pc-history">
                <div v-for="(job, idx) in costHistory" :key="job.finished_at + idx" class="pc-job">
                  <div class="pc-job-top">
                    <span class="pc-job-title">{{job.task_name || '未命名任务'}}</span>
                    <strong v-if="job.total_cost !== null" class="pc-job-total">{{fmtYuan(job.total_cost)}}</strong>
                  </div>
                  <div class="pc-job-meta">
                    <span v-if="fmtFinishedAt(job.finished_at)">{{fmtFinishedAt(job.finished_at)}}</span>
                    <span v-if="fmtJobDuration(job.duration_sec)">{{fmtJobDuration(job.duration_sec)}}</span>
                    <span v-if="job.weight_g !== null && job.weight_g > 0">
                      耗材 {{fmtGrams(job.weight_g)}}{{job.filament_cost !== null ? ` (${fmtYuan(job.filament_cost)})` : ''}}
                    </span>
                    <span v-if="job.energy_kwh !== null">
                      耗电 {{fmtKwh(job.energy_kwh)}}{{job.energy_cost !== null ? ` (${fmtYuan(job.energy_cost)})` : ''}}
                    </span>
                  </div>
                </div>
              </div>
            </template>
          </template>
        </section>
      </div>
    </Teleport>
  </DeviceSheetShell>
</template>

<style scoped>
:deep(.cap-sheet.printer-sheet) {
  --pr-ink-title: #384a4e;
  --pr-ink-file: #44565a;
  --pr-ink-body: #5b6d71;
  --pr-ink-muted: #86969a;
  --pr-ink-soft: #9eabaf;
  --pr-ok-ink: #327c74;
  --pr-warn-ink: #b68038;
  --pr-spool-empty: #cfd8db;
  --pr-spool-empty-ink: #647579;
  background: var(--bg-base);
}

:deep(.cap-sheet.printer-sheet .sheet-sticky-top) {
  background: var(--bg-base);
}

:deep(.cap-sheet.printer-sheet .cap-meta h3) {
  color: var(--pr-ink-title);
  font-weight: 600;
}

.pr-head-plug {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-muted);
  margin-right: -4px;
  flex: none;
}

.pr-head-plug.on {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
}

.pr-svg-defs {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}

.pr-card {
  flex: none;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
}

.pr-sec-head {
  flex: none;
  padding: 2px 4px 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  letter-spacing: 0.02em;
}

.pr-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-body);
}

/* 2. Quiet Job Status Card */
.pr-job-card {
  padding: 11px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pr-job-main {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.pr-thumb {
  width: 54px;
  height: 54px;
  border-radius: 13px;
  display: grid;
  place-items: center;
  flex: none;
  padding: 1px;
}

.pr-thumb.empty {
  width: 44px;
  height: 44px;
  background: var(--surface-soft);
}

.pr-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 10px;
  display: block;
  filter: drop-shadow(0 3px 8px rgba(18, 42, 46, 0.1));
}

.pr-thumb-ph {
  color: var(--ink-muted);
  opacity: 0.72;
}

.pr-job-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pr-job-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.pr-job-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  color: var(--pr-ink-body);
  flex: none;
}

.pr-job-status.running,
.pr-job-status.done {
  color: var(--pr-ok-ink);
}

.pr-job-status.paused {
  color: var(--pr-warn-ink);
}

.pr-job-status.warn {
  color: var(--danger-text);
}

.pr-status-dot {
  width: 5.5px;
  height: 5.5px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}

.pr-status-dot.pulse {
  animation: pr-pulse 1.8s ease-in-out infinite;
}

@keyframes pr-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.42; transform: scale(0.8); }
}

.pr-job-sub {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--pr-ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-job-pct {
  margin-left: auto;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--pr-ink-title);
  flex: none;
}

.pr-job-pct em {
  font-style: normal;
  font-size: 11px;
  font-weight: 400;
  margin-left: 1px;
  color: var(--pr-ink-soft);
}

.pr-job-name {
  font-size: 13.5px;
  font-weight: 500;
  line-height: 1.45;
  letter-spacing: -0.005em;
  color: var(--pr-ink-file);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.pr-job-name.single {
  display: block;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.pr-job-prog {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 1px;
}

.pr-job-track {
  flex: 1;
  min-width: 0;
  height: 4.5px;
  border-radius: 999px;
  background: rgba(25, 94, 90, 0.09);
  overflow: hidden;
}

.pr-job-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--teal-700), var(--teal-500));
  transition: width 260ms var(--ease-out);
}

.pr-job-fill.paused,
.pr-job-fill.warn {
  background: linear-gradient(90deg, var(--amber-600), var(--amber-400));
}

.pr-job-layer {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex: none;
}

.pr-job-alert {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 11px;
  border-radius: 12px;
  background: var(--warn-bg);
  color: var(--warn-text);
  font-size: 12.5px;
  font-weight: 500;
}

.pr-job-hint {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Inline Expanded Live Camera Preview */
.pr-media-card {
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  animation: pr-reveal 180ms var(--ease-out);
}

@keyframes pr-reveal {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.pr-media-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pr-media-head span {
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-title);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-media-close {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.pr-media-stage {
  display: grid;
  place-items: center;
  min-height: 76px;
  border-radius: 14px;
  background: var(--surface-soft);
  overflow: hidden;
  color: var(--ink-muted);
  font-size: 12.5px;
}

/* 1. Open Borderless Hardware Hero Stage (3D Printer + Symmetric Corner Thermal Telemetry) */
.pr-stage {
  flex: none;
  padding: 2px 4px 2px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: transparent;
}

.pr-stage.lit {
  background: radial-gradient(ellipse 52% 58% at 50% 42%, rgba(248, 224, 174, 0.3) 0%, transparent 72%);
}

.pr-stage.off .pr-chassis-svg {
  opacity: 0.72;
}

.pr-stage-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: stretch;
  gap: 14px;
}

.pr-chassis-wrap {
  display: grid;
  place-items: center;
  border-radius: 16px;
}

.pr-chassis-wrap.interactive:active:not(:disabled) {
  transform: scale(0.975);
}

.pr-chassis-wrap.interactive:disabled {
  opacity: 1;
}

.pr-quick-dock {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.pr-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 31px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: var(--card-ring), 0 1px 3px rgba(18, 42, 46, 0.04);
  color: var(--pr-ink-body);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pr-pill-btn.power.on {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
  box-shadow: inset 0 0 0 1px rgba(43, 122, 114, 0.22);
}

.pr-pill-btn.lamp.on {
  background: var(--amber-100);
  color: var(--pr-warn-ink);
  box-shadow: inset 0 0 0 1px rgba(223, 142, 34, 0.24), 0 2px 6px rgba(182, 128, 56, 0.1);
}

.pr-pill-btn.cam.active {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
  box-shadow: inset 0 0 0 1px rgba(43, 122, 114, 0.22);
}

.pr-chassis-svg {
  width: 142px;
  height: 165px;
  display: block;
  overflow: visible;
}

.pr-therm-col {
  display: grid;
  grid-template-rows: 1fr 1fr;
  align-content: stretch;
  padding: 16px 0 12px;
  gap: 8px;
  min-width: 0;
}

.pr-therm-col.left {
  justify-items: end;
  text-align: right;
}

.pr-therm-col.right {
  justify-items: start;
  text-align: left;
}

.pr-therm-spacer {
  min-height: 1px;
}

.pr-therm {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2.5px;
  min-width: 0;
}

.pr-therm.left {
  align-items: flex-end;
}

.pr-therm.right {
  align-items: flex-start;
}

.pr-therm-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.2;
  color: var(--pr-ink-muted);
  white-space: nowrap;
}

.pr-therm-ico {
  width: 12.5px;
  height: 12.5px;
  color: var(--pr-ink-soft);
  flex: none;
}

.pr-therm.live .pr-therm-label {
  color: var(--pr-ink-body);
}

.pr-therm-dot {
  width: 4.5px;
  height: 4.5px;
  border-radius: 50%;
  background: var(--pr-ok-ink);
  flex: none;
}

.pr-therm-val-row {
  display: inline-flex;
  align-items: baseline;
  gap: 1.5px;
  font-variant-numeric: tabular-nums;
}

.pr-therm-val {
  font-size: 19.5px;
  font-weight: 500;
  line-height: 1.1;
  letter-spacing: -0.02em;
  color: var(--pr-ink-title);
}

.pr-therm.heating .pr-therm-val {
  color: var(--pr-warn-ink);
}

.pr-therm-unit {
  font-style: normal;
  font-size: 11px;
  font-weight: 400;
  color: var(--pr-ink-soft);
}

.pr-therm.heating .pr-therm-unit {
  color: var(--pr-warn-ink);
  opacity: 0.72;
}

.pr-therm-sub {
  font-size: 10.5px;
  font-weight: 400;
  line-height: 1.25;
  color: var(--pr-ink-soft);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pr-therm-sub.hidden {
  visibility: hidden;
}

/* 3. Printing Speed Card */
.pr-speed-card {
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-speed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pr-speed-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-body);
}

.pr-speed-cur {
  font-size: 12px;
  font-weight: 500;
  color: var(--pr-ok-ink);
}

.pr-speed-seg {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 4px;
  padding: 4px;
  border-radius: 13px;
  background: var(--surface-soft);
}

.pr-speed-seg button {
  min-height: 34px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--pr-ink-body);
}

.pr-speed-seg button.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

/* 4a. AMS 3D Spools Card */
.pr-ams-card {
  padding: 14px 14px 15px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.pr-ams-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.pr-ams-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.pr-ams-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--pr-ink-title);
}

.pr-link-tag {
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--teal-50);
  color: var(--pr-ok-ink);
  font-size: 11px;
  font-weight: 500;
}

.pr-dry-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--warn-bg);
  color: var(--pr-warn-ink);
  font-size: 11px;
  font-weight: 500;
}

.pr-env-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--surface-soft);
  font-size: 11.5px;
  font-weight: 500;
  color: var(--pr-ink-body);
  font-variant-numeric: tabular-nums;
}

.pr-env-bit {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.pr-hum-ico {
  color: #5b94c2;
}

.pr-tmp-ico {
  color: #bc8644;
}

.pr-env-sep {
  width: 1px;
  height: 10px;
  background: var(--border-default);
}

.pr-spools-row {
  display: grid;
  grid-template-columns: repeat(var(--slot-cols, 4), minmax(0, 1fr));
  gap: 6px;
}

.pr-spool-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 6px 2px 5px;
  border-radius: 14px;
  min-width: 0;
}

.pr-spool-item.active {
  background: var(--teal-50);
  box-shadow: inset 0 0 0 1px rgba(25, 94, 90, 0.12);
}

.pr-spool-item.empty {
  opacity: 0.56;
}

.pr-spool-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  max-width: 100%;
}

.pr-spool-mat {
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: 0.015em;
  color: var(--pr-ink-body);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-spool-color {
  font-size: 10.5px;
  font-weight: 400;
  line-height: 1.3;
  min-height: 14px;
  color: var(--pr-ink-muted);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-spool-item.empty .pr-spool-mat {
  color: var(--pr-ink-muted);
}

.pr-spool-item.empty .pr-spool-color {
  color: var(--pr-ink-soft);
}

.pr-spool-svg {
  width: min(60px, 100%);
  height: auto;
  aspect-ratio: 72 / 78;
  display: block;
  flex: none;
}

.pr-spool-svg.ext {
  width: 50px;
}

.sp-shadow {
  fill: rgba(18, 42, 46, 0.11);
}

.sp-flange-back {
  fill: #8d9ba0;
}

.sp-flange-edge {
  fill: #9aa7ac;
}

.sp-flange-front {
  fill: #dce4e7;
  stroke: rgba(18, 42, 46, 0.09);
  stroke-width: 0.65;
}

.sp-hub-ring {
  fill: #c1ccd0;
  stroke: rgba(255, 255, 255, 0.5);
  stroke-width: 0.6;
}

.sp-core-hole {
  fill: #5a686e;
}

.sp-drum {
  stroke: rgba(18, 42, 46, 0.12);
  stroke-width: 0.75;
}

.sp-code {
  font-size: 10.8px;
  font-weight: 500;
  letter-spacing: -0.01em;
}

.sp-code.ext {
  font-size: 10px;
}

.sp-active-dot {
  fill: var(--teal-500);
  stroke: #ffffff;
  stroke-width: 1.25;
}

.pr-spool-foot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 100%;
}

.pr-spool-pct {
  font-size: 11.5px;
  font-weight: 400;
  line-height: 1.1;
  color: var(--pr-ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-spool-pct.live {
  color: var(--pr-ok-ink);
  font-weight: 500;
}

.pr-spool-pct.low {
  color: var(--pr-warn-ink);
  font-weight: 500;
}

.pr-spool-item.empty .pr-spool-pct {
  color: var(--pr-ink-soft);
  font-weight: 400;
}

.pr-spool-bar {
  width: 38px;
  height: 3.5px;
  border-radius: 999px;
  background: rgba(18, 42, 46, 0.085);
  overflow: hidden;
}

.pr-spool-bar.empty {
  background: rgba(18, 42, 46, 0.05);
}

.pr-spool-bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
  opacity: 0.82;
}

.pr-spool-bar i.light {
  box-shadow: inset 0 0 0 0.75px rgba(18, 42, 46, 0.22);
}

/* 4b. External Spools Card */
.pr-ext-card {
  padding: 13px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-ext-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  position: relative;
}

.pr-ext-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.pr-ext-grid:not(.single)::before {
  content: '';
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: 50%;
  width: 1px;
  background: var(--border-subtle);
}

.pr-ext-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 8px;
  min-width: 0;
}

.pr-ext-item:not(.loaded) .pr-spool-svg {
  opacity: 0.56;
}

.pr-ext-item:first-child {
  padding-left: 2px;
}

.pr-ext-item:last-child:not(:first-child) {
  padding-left: 14px;
}

.pr-ext-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
}

.pr-ext-top {
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
}

.pr-ext-side {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--pr-ink-muted);
  white-space: nowrap;
}

.pr-ext-val {
  display: flex;
  align-items: baseline;
  gap: 3px;
  max-width: 100%;
  min-width: 0;
}

.pr-ext-mat {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--pr-ink-title);
  white-space: nowrap;
}

.pr-ext-mat.muted {
  color: var(--pr-ink-muted);
  font-weight: 400;
}

.pr-ext-color {
  font-size: 12px;
  font-weight: 400;
  color: var(--pr-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-ext-badge {
  font-style: normal;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  background: var(--surface-soft);
  color: var(--pr-ink-body);
  white-space: nowrap;
}

.pr-ext-badge.live {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
}

/* Quiet Cost Summary Bar inside Job Card */
.pr-cost-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin-top: 2px;
  padding: 9px 2px 0;
  border-top: 1px solid var(--border-subtle);
  text-align: left;
  color: var(--pr-ink-body);
}

.pr-cost-bar:active {
  transform: none;
  opacity: 0.72;
}

.pr-cost-line {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  font-weight: 400;
  color: var(--pr-ink-muted);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pr-cost-line.muted {
  color: var(--pr-ink-muted);
  font-weight: 400;
}

.pr-cost-total {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--pr-ok-ink);
  font-variant-numeric: tabular-nums;
}

.pr-cost-chev {
  color: var(--pr-ink-soft);
  flex: none;
}

/* Cost Settings & History Bottom Sheet */
.pc-mask {
  position: fixed;
  inset: 0;
  z-index: 44;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: pc-fade 150ms ease;
}

.pc-sheet {
  width: min(100%, 540px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 24px 24px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: pc-rise 200ms var(--ease-out);
}

.pc-sheet .sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -14px;
  padding: 10px 14px 8px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pc-sheet .sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.pc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.pc-head b {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-primary);
}

.pc-save-btn {
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--teal-600);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
}

.pc-save-btn:disabled {
  opacity: 0.48;
}

.pc-empty {
  margin: 0;
  padding: 20px 14px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink-muted);
  text-align: center;
}

.pc-sec-title {
  margin: 4px 4px -2px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
}

.pc-card {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
  overflow: hidden;
}

.pc-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
}

.pc-row + .pc-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.pc-row.stack {
  flex-direction: column;
  align-items: stretch;
  gap: 9px;
}

.pc-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.pc-row-label {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.pc-row-val {
  font-size: 12.5px;
  color: var(--ink-secondary);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc-seg {
  display: inline-grid;
  grid-template-columns: repeat(2, auto);
  gap: 2px;
  padding: 3px;
  border-radius: 11px;
  background: rgba(18, 42, 46, 0.06);
}

.pc-seg button {
  height: 26px;
  padding: 0 10px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.pc-seg button.on {
  background: #ffffff;
  color: var(--ok-text);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.08);
}

.pc-hint {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pc-num-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  background: #f5f7f8;
  font-size: 13px;
  color: var(--ink-secondary);
}

.pc-num-field input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  text-align: right;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  outline: none;
}

.pc-num-field em {
  font-style: normal;
  font-size: 12px;
  color: var(--ink-muted);
}

.pc-mat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 12px;
}

.pc-mat-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 12px;
  background: #f5f7f8;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
}

.pc-mat-input {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
}

.pc-mat-input input {
  width: 54px;
  border: none;
  background: transparent;
  text-align: right;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
  outline: none;
}

.pc-mat-input em {
  font-style: normal;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.pc-history {
  display: flex;
  flex-direction: column;
}

.pc-job {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 11px 14px;
}

.pc-job + .pc-job::before {
  content: '';
  position: absolute;
  top: 0;
  left: 14px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.pc-job-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.pc-job-title {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pc-job-total {
  flex: none;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ok-text);
  font-variant-numeric: tabular-nums;
}

.pc-job-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 11.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

@keyframes pc-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes pc-rise {
  from { transform: translateY(24px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}

@media (max-width: 374px) {
  .pr-stage {
    padding: 0 2px 2px;
  }

  .pr-stage-grid {
    gap: 10px;
  }

  .pr-chassis-svg {
    width: 130px;
    height: 152px;
  }

  .pr-therm-val {
    font-size: 18.5px;
  }
}
</style>
