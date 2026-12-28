<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import {Zap, ChevronRight, ChevronDown, Check, ChevronsUpDown, Pencil} from 'lucide-vue-next'
import type {ElectricityAccount} from './home'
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
  analysis: [id:string]
  edit: []
  select: []
  resize: []
  drag: [event: PointerEvent, resize: boolean, el: HTMLElement]
}>()

const opened = ref(false)
const activeIdx = ref(0)
const showAllDays = ref(false)
const renaming = ref(false)
const aliasDraft = ref('')
const aliasInput = ref<HTMLInputElement>()

watch(() => props.accounts.length, len => {
  if (!len) opened.value = false
  if (activeIdx.value >= len) activeIdx.value = 0
})

watch(opened, isOpen => {
  if (!isOpen) renaming.value = false
})

const activeAccount = computed(() => props.accounts[activeIdx.value] ?? props.accounts[0])
const anyLowBalance = computed(() => props.accounts.some(a => a.lowBalance))
const lowBalanceNames = computed(() => props.accounts.filter(a => a.lowBalance).map(a => a.shortName))

const headerTitle = computed(() =>
  props.accounts.length === 1 ? `${props.accounts[0]!.shortName} · 用电` : '家庭用电'
)

const headerSub = computed(() => {
  if (props.syncing) return '同步电表数据中…'
  if (!props.online) return '连接中断，数据待刷新'
  if (lowBalanceNames.value.length) {
    return `${lowBalanceNames.value.join('、')}余额偏低`
  }
  if (props.accounts.length > 1) return `内蒙电网 · ${props.accounts.length} 个电表`
  const first = props.accounts[0]
  if (first?.latestDay?.date) return `内蒙电网 · 更新至 ${shortDate(first.latestDay.date)}`
  return '内蒙电网'
})

const squarePill = computed(() => {
  const first = props.accounts[0]
  if (!first || first.balance === undefined) return null
  return {text: `¥${fmtMoney(first.balance)}`, warn: first.lowBalance}
})

const singleMeterMetrics = computed(() => {
  const a = props.accounts[0]
  if (!a) return []
  const cols: {label: string, value: string, warn?: boolean}[] = []
  if (a.balance !== undefined) {
    cols.push({label: '电费余额', value: `¥${fmtMoney(a.balance)}`, warn: a.lowBalance})
  }
  if (a.latestDay) {
    cols.push({
      label: a.latestDay.date ? `${shortDate(a.latestDay.date)}用电` : '最近日用电',
      value: `${fmtKwh(a.latestDay.kwh)} 度`
    })
  }
  if (a.monthDailyKwh !== undefined && a.monthDailyLabel) {
    cols.push({label: `${a.monthDailyLabel}已出`, value: `${fmtKwh(a.monthDailyKwh)} 度`})
  } else if (a.tier?.totalBill !== undefined) {
    cols.push({label: a.tier.queryMonthLabel ? `${shortMonth(a.tier.queryMonthLabel)}电费` : '上期电费', value: `¥${fmtMoney(a.tier.totalBill)}`})
  } else if (a.currentBill !== undefined) {
    cols.push({label: '本期电费', value: `¥${fmtMoney(a.currentBill)}`})
  }
  return cols.slice(0, 3)
})

const visibleDaily = computed(() => activeAccount.value?.daily ?? [])

const sparkDays = computed(() => {
  const list = activeAccount.value?.daily ?? []
  return list.slice(0, 7).reverse()
})

const sparkMaxKwh = computed(() => Math.max(0.5, ...sparkDays.value.map(d => d.kwh)))

const maxDailyKwh = computed(() => {
  const vals = visibleDaily.value.map(d => d.kwh)
  return Math.max(1, ...vals)
})

const heroEstimate = computed(() => {
  const a = activeAccount.value
  if (!a) return null
  if (a.monthTierEstimate) {
    return {
      label: `${a.monthTierEstimate.monthLabel}预估`,
      amount: a.monthTierEstimate.estimatedBill,
      overBalance: a.balance !== undefined && a.monthTierEstimate.estimatedBill > a.balance
    }
  }
  if (a.monthFlatEstimate) {
    return {
      label: `${a.monthFlatEstimate.monthLabel}预估`,
      amount: a.monthFlatEstimate.estimatedBill,
      overBalance: a.balance !== undefined && a.monthFlatEstimate.estimatedBill > a.balance
    }
  }
  if (a.currentBill !== undefined) {
    return {label: '本期电费', amount: a.currentBill, overBalance: false}
  }
  return null
})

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

function shortMonth(label: string): string {
  return label.replace(/^20\d{2}年/, '')
}

function openDetail(index?: number) {
  if (props.cardEditing) {
    emit('select')
    return
  }
  if (typeof index === 'number' && index >= 0 && index < props.accounts.length) {
    activeIdx.value = index
  }
  showAllDays.value = false
  opened.value = true
}

function selectMeter(index: number) {
  activeIdx.value = index
  showAllDays.value = false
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
  <div
    class="energy-card"
    :class="[cardSize, {editing: cardEditing, selected: cardSelected, warn: anyLowBalance}]"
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
      <div v-if="accounts.length > 1" class="meter-strip" @click.stop>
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
            <strong :class="{warn: acc.lowBalance}">{{acc.balance !== undefined ? `¥${fmtMoney(acc.balance)}` : '—'}}</strong>
            <em v-if="acc.latestDay">{{fmtKwh(acc.latestDay.kwh)}}度</em>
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
      aria-label="调整家庭用电卡片大小"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>

  <!-- Electricity Detail Bottom Sheet -->
  <Teleport to="body">
    <div v-if="opened && activeAccount" class="energy-mask device-sheet-mask" @click.self="opened = false">
      <section
        v-sheet-dismiss="() => { opened = false }"
        class="energy-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="家庭用电详情"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>家庭用电</b>
            <div class="sheet-head-right">
              <button
                v-if="accountName"
                type="button"
                class="alias-btn"
                :class="{active: renaming}"
                aria-label="自定义电表别名"
                @click="toggleRename"
              >
                <Pencil :size="12" :stroke-width="2.2"/>
                <span>别名</span>
              </button>
              <button type="button" class="alias-btn" @click="opened=false; emit('analysis',activeAccount.id)">能耗<ChevronRight :size="13"/></button>
            </div>
          </div>
          <div v-if="accounts.length > 1" class="meter-tabs" role="tablist" aria-label="切换电表">
            <button
              v-for="(acc, idx) in accounts"
              :key="acc.id"
              type="button"
              role="tab"
              class="meter-tab"
              :aria-selected="idx === activeIdx"
              @click="selectMeter(idx)"
            >
              <span>{{acc.shortName}}</span>
              <em v-if="acc.balance !== undefined" :class="{warn: acc.lowBalance}">¥{{fmtMoney(acc.balance)}}</em>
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

        <!-- Hero Balance & Usage Card -->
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

        <!-- Daily Consumption Spark-Chart + Expandable Full List -->
        <div v-if="activeAccount.daily.length" class="sheet-card">
          <div class="block-head">
            <b>每日用电</b>
            <button
              v-if="activeAccount.daily.length > 7"
              type="button"
              class="toggle-more"
              @click="showAllDays = !showAllDays"
            >
              {{showAllDays ? '近 7 天图' : `全部 ${activeAccount.daily.length} 天`}}
            </button>
          </div>

          <div v-if="!showAllDays" class="spark-grid" role="list" aria-label="近7天每日用电">
            <div
              v-for="(pt, idx) in sparkDays"
              :key="pt.date"
              class="spark-col"
              :class="{latest: idx === sparkDays.length - 1}"
              role="listitem"
            >
              <span class="spark-val">{{fmtCompactKwh(pt.kwh)}}</span>
              <span class="spark-well">
                <i class="spark-bar" :style="{height: `${Math.max(8, Math.round((pt.kwh / sparkMaxKwh) * 100))}%`}"></i>
              </span>
              <span class="spark-date">{{shortDate(pt.date)}}</span>
            </div>
          </div>

          <div v-else class="daily-bars">
            <div v-for="(pt, idx) in visibleDaily" :key="pt.date" class="daily-row" :class="{latest: idx === 0}">
              <span class="d-date">{{pt.date.slice(5)}}</span>
              <span class="d-track">
                <i class="d-fill" :style="{width: `${Math.max(4, Math.round((pt.kwh / maxDailyKwh) * 100))}%`}"></i>
              </span>
              <strong class="d-val">{{fmtKwh(pt.kwh)}} 度</strong>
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
  gap: 5px;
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
  color: var(--ink-secondary);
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
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: energy-rise 220ms var(--ease-out);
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
  transition: transform 180ms ease;
}

.history-fold[open] .fold-ico {
  transform: rotate(180deg);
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
</style>
