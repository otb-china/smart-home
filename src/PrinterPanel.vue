<script lang="ts">
import type {PrinterCostSnapshot} from './printerCost'

const signedCoverCache = new Map<string, {url: string; expiresAt: number}>()
let cachedCostSnap: PrinterCostSnapshot | null = null
</script>

<script setup lang="ts">
import {computed, inject, ref, watch, onUnmounted} from 'vue'
import {busy, status, type cards, signPath, haCallHaService, notice} from './home'
import {features} from './features'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPrinterInfo} from './capabilities'
import {AlertTriangle, Box, ChevronRight, PlugZap} from 'lucide-vue-next'
import {printerMediaPath} from './printer'
import {PLUG_LINKS_KEY, type PlugLinksApi} from './plugLinks'
import {
  FILAMENT_PRICE_FIELDS,
  fetchPrinterCost,
  savePrinterCostConfig,
  fmtJobDuration,
  fmtGrams,
  fmtKwh,
  fmtYuan,
  type PrinterJobRecord
} from './printerCost'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import CapCameraPreview from './cap/CapCameraPreview.vue'
import CapJobCostSheet, {type JobCostElectricityState, type JobCostHistoryItem, type JobCostUnitField} from './cap/CapJobCostSheet.vue'
import PrinterHero from './printer/PrinterHero.vue'
import PrinterSpools from './printer/PrinterSpools.vue'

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
const hasChassisHero = computed(() => !!(info.value.nozzles.length || info.value.bed || info.value.chamber))
const chamberLit = computed(() => lamp.value?.value === 'on')
const anyNozzleHot = computed(() => info.value.nozzles.some(n => n.hot))

const plugLinks = inject<PlugLinksApi>(PLUG_LINKS_KEY)
const linkedPlug = computed(() => plugLinks?.linkedPlugReadoutFor(props.card.id) ?? null)
const poweredOff = computed(() => !!linkedPlug.value?.off)
const showChassis = computed(() => hasChassisHero.value || poweredOff.value)
const hasHeroStage = computed(() => !!(showChassis.value || lamp.value || cameraItem.value || linkedPlug.value))

const pending = ref(false)
const lampDisabled = computed(() =>
  pending.value || !online.value || poweredOff.value || !lamp.value || !['on', 'off'].includes(lamp.value.value)
)

async function switchLamp() {
  const item = lamp.value
  if (lampDisabled.value || !item) return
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

const activeCameraEntityId = computed(() =>
  cameraItem.value && online.value && visible.value && cameraItem.value.value !== 'unavailable'
    ? cameraItem.value.id
    : ''
)

const coverPath = computed(() =>
  coverItem.value && online.value && visible.value && coverItem.value.value !== 'unavailable'
    ? printerMediaPath('cover', coverItem.value.id)
    : ''
)

const coverSource = ref('')
const coverFailed = ref(false)
let coverRetried = false
watch(() => props.card.id, () => { cameraOpen.value = false })

async function loadCoverSource(url: string, version: string, forceRefresh = false) {
  const key = `${url}|${version}`
  if (!forceRefresh) {
    const hit = signedCoverCache.get(key)
    if (hit && hit.expiresAt > Date.now()) {
      coverFailed.value = false
      coverSource.value = hit.url
      return
    }
  } else {
    signedCoverCache.delete(key)
  }
  const signed = await signPath(url, 300)
  if (coverPath.value !== url || (coverItem.value?.value ?? '') !== version) return
  if (signed) {
    signedCoverCache.set(key, {url: signed, expiresAt: Date.now() + 240_000})
    if (signedCoverCache.size > 16) {
      const oldest = signedCoverCache.keys().next().value
      if (oldest) signedCoverCache.delete(oldest)
    }
    coverFailed.value = false
    coverSource.value = signed
  } else {
    coverFailed.value = true
  }
}

watch([coverPath, () => coverItem.value?.value ?? ''], ([url, version]) => {
  coverRetried = false
  coverFailed.value = false
  if (!url) {
    coverSource.value = ''
    return
  }
  const hit = signedCoverCache.get(`${url}|${version}`)
  if (hit && hit.expiresAt > Date.now()) {
    coverSource.value = hit.url
    return
  }
  coverSource.value = ''
  void loadCoverSource(url, version)
}, {immediate: true})

function onCoverImgError() {
  const url = coverPath.value
  const version = coverItem.value?.value ?? ''
  if (!coverRetried && url && online.value) {
    coverRetried = true
    void loadCoverSource(url, version, true)
    return
  }
  coverFailed.value = true
}

function toggleCamera() {
  if (!online.value && !cameraOpen.value) return
  cameraOpen.value = !cameraOpen.value
}

const clampedProgress = computed(() =>
  info.value.progress === null ? null : Math.max(0, Math.min(100, Math.round(info.value.progress)))
)
const isActiveJob = computed(() => !poweredOff.value && (info.value.tone === 'running' || info.value.tone === 'paused'))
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
const costSnap = ref<PrinterCostSnapshot | null>(cachedCostSnap)
const costUnavailable = ref(false)
const costLoading = ref(false)
const costSaving = ref(false)
const costSheetOpen = ref(false)
const elecMode = ref<'auto' | 'custom'>('auto')
const elecInput = ref('')
const filamentInputs = ref<Record<string, string>>({})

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
    cachedCostSnap = snap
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

const displayCostJob = computed<PrinterJobRecord | null>(() =>
  isActiveJob.value ? activeCostJob.value : latestCostJob.value
)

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

function fmtFinishedAt(iso: string): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const d = new Date(ts)
  const now = new Date()
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return `今天 ${hhmm}`
  return `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`
}

const costElectricityState = computed<JobCostElectricityState | null>(() => {
  const snap = costSnap.value
  if (!snap) return null
  return {
    mode: elecMode.value,
    input: elecInput.value,
    resolvedPrice: snap.resolved_electricity_price,
    sourceLabel: snap.electricity_source === 'meter' ? '蒙电居民档位' : '默认参考价'
  }
})

const costUnitFields = computed<JobCostUnitField[]>(() =>
  FILAMENT_PRICE_FIELDS.map(f => ({
    key: f.key,
    label: f.label,
    value: filamentInputs.value[f.key] ?? f.placeholder,
    unit: '元',
    placeholder: f.placeholder
  }))
)

const costHistoryItems = computed<JobCostHistoryItem[]>(() => {
  const snap = costSnap.value
  if (!snap?.jobs.length) return []
  const eid = jobStatusEntityId.value
  return snap.jobs
    .filter(j => !eid || j.printer_entity_id === eid)
    .slice(0, 8)
    .map((job, idx) => {
      const meta: string[] = []
      const at = fmtFinishedAt(job.finished_at)
      if (at) meta.push(at)
      const dur = fmtJobDuration(job.duration_sec)
      if (dur) meta.push(dur)
      if (job.weight_g !== null && job.weight_g > 0) {
        meta.push(`耗材 ${fmtGrams(job.weight_g)}${job.filament_cost !== null ? ` (${fmtYuan(job.filament_cost)})` : ''}`)
      }
      if (job.energy_kwh !== null) {
        meta.push(`耗电 ${fmtKwh(job.energy_kwh)}${job.energy_cost !== null ? ` (${fmtYuan(job.energy_cost)})` : ''}`)
      }
      return {
        key: job.finished_at + idx,
        title: job.task_name || '未命名任务',
        total: job.total_cost !== null ? fmtYuan(job.total_cost) : undefined,
        meta
      }
    })
})

function openCostSheet() {
  costSheetOpen.value = true
  if (online.value && costSupported.value) void loadPrinterCost()
}

function onUpdateUnitPrice(key: string, value: string) {
  filamentInputs.value = {...filamentInputs.value, [key]: value}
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
      cachedCostSnap = updated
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

    <!-- 1. Enlarged 3D Printer + Floating Frosted Temp Pills + Compact Dock -->
    <PrinterHero
      v-if="hasHeroStage"
      :info="info"
      :primary-left-nozzle="primaryLeftNozzle"
      :right-nozzle="rightNozzle"
      :show-chassis="showChassis"
      :chamber-lit="chamberLit"
      :any-nozzle-hot="anyNozzleHot"
      :powered-off="poweredOff"
      :online="online"
      :busy="!!busy"
      :has-lamp="!!lamp"
      :lamp-on="lamp?.value === 'on'"
      :lamp-disabled="lampDisabled"
      :has-camera="!!cameraItem"
      :camera-open="cameraOpen"
      :linked-plug="linkedPlug"
      @toggle-lamp="switchLamp"
      @toggle-camera="toggleCamera"
      @toggle-power="plugLinks?.toggleLinkedPlug(card.id)"
    />

    <!-- Inline Reusable Live Camera Preview -->
    <CapCameraPreview
      v-if="cameraOpen && visible"
      :key="activeCameraEntityId"
      :entity-id="activeCameraEntityId"
      :unavailable-text="!online ? '中枢连接中断' : cameraItem?.value==='unavailable' ? '中枢报告摄像头不可用' : '未找到摄像头'"
      title="实时画面"
      aria-label="打印机实时画面"
      @close="cameraOpen = false"
    />

    <!-- 2. Quiet Job Status Card + Per-Job Cost Summary Bar -->
    <section class="pr-card pr-job-card">
      <div class="pr-job-main">
        <span class="pr-thumb" :class="{empty: !(coverSource && !coverFailed)}" aria-hidden="true">
          <img
            v-if="coverSource && !coverFailed"
            :src="coverSource"
            alt=""
            referrerpolicy="no-referrer"
            @error="onCoverImgError"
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
    <PrinterSpools :ams-groups="amsGroups" :single-spools="singleSpools"/>

    <!-- 5. Unified Collapsible All Entities -->
    <AllEntitiesDrawer :items="card.items" :card-name="card.name" :card-room="card.room"/>

    <!-- 6. Reusable Per-Job Cost Settings & History Sheet -->
    <CapJobCostSheet
      :open="costSheetOpen"
      title="打印消耗与单价"
      :online="online"
      :ready="!!costSnap"
      :loading="costLoading"
      :unavailable="costUnavailable"
      unavailable-text="中枢组件尚未更新，部署新版「栖光 · 蒙电日用量」后即可记录每次打印的耗材克数、电度数与费用。"
      :saving="costSaving"
      :meter-row="{label: '计量插座', value: plugMeterLabel}"
      :electricity="costElectricityState"
      unit-price-title="耗材单价（元 / kg）"
      :unit-prices="costUnitFields"
      history-title="最近打印消耗"
      :history="costHistoryItems"
      @close="costSheetOpen = false"
      @save="submitCostSettings"
      @update:electricity-mode="elecMode = $event"
      @update:electricity-input="elecInput = $event"
      @update:unit-price="onUpdateUnitPrice"
    />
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

.pr-card {
  flex: none;
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-xs);
}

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
</style>
