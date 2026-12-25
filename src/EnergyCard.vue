<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import {Zap, ChevronRight, ChevronDown, Check, ChevronsUpDown, Pencil} from 'lucide-vue-next'
import type {ElectricityAccount} from './home'
import {saveMeterAlias, accountName} from './preferences'
import type {Size} from './cardLayout'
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

const visibleDaily = computed(() => {
  const list = activeAccount.value?.daily ?? []
  return showAllDays.value ? list : list.slice(0, 7)
})

const maxDailyKwh = computed(() => {
  const vals = visibleDaily.value.map(d => d.kwh)
  return Math.max(1, ...vals)
})

const sheetThirdMetric = computed(() => {
  const a = activeAccount.value
  if (!a) return null
  if (a.monthDailyKwh !== undefined && a.monthDailyLabel) {
    return {
      label: `${a.monthDailyLabel}已出${a.monthDailyDays ? `(${a.monthDailyDays}天)` : ''}`,
      value: `${fmtKwh(a.monthDailyKwh)} 度`
    }
  }
  if (a.currentBill !== undefined) {
    return {label: '本期电费', value: `¥${fmtMoney(a.currentBill)}`}
  }
  if (a.tier?.totalBill !== undefined) {
    return {label: a.tier.queryMonthLabel ? `${shortMonth(a.tier.queryMonthLabel)}电费` : '上期电费', value: `¥${fmtMoney(a.tier.totalBill)}`}
  }
  if (a.recent7Kwh !== undefined) {
    return {label: '近7天累计', value: `${fmtKwh(a.recent7Kwh)} 度`}
  }
  return null
})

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
  }, 520)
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

    <template v-else-if="cardSize === 'wide'">
      <span class="more-badge" aria-hidden="true">
        <ChevronRight :size="15" :stroke-width="2.2"/>
      </span>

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

    <template v-else-if="cardSize === 'square'">
      <span v-if="squarePill" class="square-pill" :class="{warn: squarePill.warn}">{{squarePill.text}}</span>
    </template>

    <template v-else>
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
              <span class="provider-pill">内蒙电网</span>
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

        <!-- Core 3-column summary tray -->
        <div class="summary-tray">
          <div class="sum-cell">
            <b :class="{warn: activeAccount.lowBalance}">
              {{activeAccount.balance !== undefined ? `¥${fmtMoney(activeAccount.balance)}` : '—'}}
            </b>
            <span>电费余额</span>
          </div>
          <div class="sum-cell">
            <b>{{activeAccount.latestDay ? `${fmtKwh(activeAccount.latestDay.kwh)} 度` : '—'}}</b>
            <span>{{activeAccount.latestDay?.date ? `${shortDateZh(activeAccount.latestDay.date)}用电` : '最近日用电'}}</span>
          </div>
          <div v-if="sheetThirdMetric" class="sum-cell">
            <b>{{sheetThirdMetric.value}}</b>
            <span>{{sheetThirdMetric.label}}</span>
          </div>
        </div>

        <p v-if="activeAccount.balanceNote" class="balance-note">{{activeAccount.balanceNote}}</p>

        <!-- Tier Bill Summary (or Latest Monthly Bill for non-tiered meters like EV chargers) -->
        <div v-if="activeAccount.tier" class="detail-block">
          <div class="block-head">
            <b>阶梯电费</b>
            <small v-if="activeAccount.tier.queryMonthLabel">{{activeAccount.tier.queryMonthLabel}}</small>
          </div>
          <div class="tier-grid">
            <div v-if="activeAccount.tier.currentTier" class="tier-item">
              <span>当前档位</span>
              <b>{{/^\d+$/.test(activeAccount.tier.currentTier) ? `第 ${activeAccount.tier.currentTier} 档` : activeAccount.tier.currentTier}}</b>
            </div>
            <div v-if="activeAccount.tier.currentPrice !== undefined" class="tier-item">
              <span>当前电价</span>
              <b>{{activeAccount.tier.currentPrice}} 元/度</b>
            </div>
            <div v-if="activeAccount.tier.totalConsumption !== undefined" class="tier-item">
              <span>当期电量</span>
              <b>{{fmtKwh(activeAccount.tier.totalConsumption)}} 度</b>
            </div>
            <div v-if="activeAccount.tier.totalBill !== undefined" class="tier-item">
              <span>当期电费</span>
              <b>¥{{fmtMoney(activeAccount.tier.totalBill)}}</b>
            </div>
          </div>
          <div v-if="activeAccount.tier.tiers.length" class="tier-rows">
            <div v-for="(t, i) in activeAccount.tier.tiers" :key="i" class="tier-row">
              <span>{{t.label}}</span>
              <small v-if="t.price !== undefined">{{t.price}}元/度</small>
              <small v-if="t.kwh !== undefined">{{fmtKwh(t.kwh)}}度</small>
              <b v-if="t.bill !== undefined">¥{{fmtMoney(t.bill)}}</b>
            </div>
          </div>
        </div>
        <div v-else-if="activeAccount.monthly.length" class="detail-block">
          <div class="block-head">
            <b>{{activeAccount.priceName || '上期账单'}}</b>
            <small>{{activeAccount.monthly[0]!.label}}</small>
          </div>
          <div class="tier-grid">
            <div v-if="activeAccount.monthly[0]!.kwh !== undefined" class="tier-item">
              <span>当期电量</span>
              <b>{{fmtKwh(activeAccount.monthly[0]!.kwh!)}} 度</b>
            </div>
            <div v-if="activeAccount.monthly[0]!.bill !== undefined" class="tier-item">
              <span>当期电费</span>
              <b>¥{{fmtMoney(activeAccount.monthly[0]!.bill!)}}</b>
            </div>
          </div>
        </div>

        <!-- Daily Consumption Bars -->
        <div v-if="activeAccount.daily.length" class="detail-block">
          <div class="block-head">
            <b>每日用电</b>
            <div class="block-right">
              <small v-if="activeAccount.recent7Kwh !== undefined">近7天 {{fmtKwh(activeAccount.recent7Kwh)}} 度</small>
              <button
                v-if="activeAccount.daily.length > 7"
                type="button"
                class="toggle-more"
                @click="showAllDays = !showAllDays"
              >
                {{showAllDays ? '收起' : `全部 ${activeAccount.daily.length} 天`}}
              </button>
            </div>
          </div>
          <div class="daily-bars">
            <div v-for="pt in visibleDaily" :key="pt.date" class="daily-row">
              <span class="d-date">{{pt.date.slice(5)}}</span>
              <span class="d-track">
                <i class="d-fill" :style="{width: `${Math.max(4, Math.round((pt.kwh / maxDailyKwh) * 100))}%`}"></i>
              </span>
              <strong class="d-val">{{fmtKwh(pt.kwh)}} 度</strong>
            </div>
          </div>
        </div>

        <!-- Collapsible Monthly History -->
        <details v-if="activeAccount.monthly.length" class="history-fold">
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

.energy-card.editing.selected .tick {
  background: var(--teal-700);
  color: #ffffff;
}

.handle {
  position: absolute;
  right: 4px;
  bottom: 4px;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  color: #8a999c;
  transform: rotate(-45deg);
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
  max-height: 84dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: energy-rise 220ms var(--ease-out);
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0 -16px;
  padding: 10px 16px 8px;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sheet-head b {
  font-size: 17px;
  font-weight: 700;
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
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: #f3f5f5;
  color: var(--ink-secondary);
  font-size: 11.5px;
  font-weight: 500;
}

.alias-btn.active {
  background: var(--teal-100);
  color: var(--teal-700);
  font-weight: 600;
}

.provider-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: #f2f6f5;
  color: var(--teal-700);
  font-size: 11.5px;
  font-weight: 600;
}

.alias-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border-radius: 13px;
  background: #f4f6f6;
}

.alias-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 9px;
  background: #ffffff;
  font-size: 13px;
  color: var(--ink-primary);
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.08);
}

.alias-input::placeholder {
  color: var(--ink-muted);
}

.alias-reset {
  height: 32px;
  padding: 0 10px;
  border-radius: 9px;
  background: #ffffff;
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
  gap: 8px;
  padding: 4px;
  border-radius: 14px;
  background: #f4f6f6;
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
  border-radius: 10px;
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
  opacity: 0.78;
}

.meter-tab em.warn {
  color: var(--amber-600);
  opacity: 1;
}

.meter-tab[aria-selected="true"] {
  background: #ffffff;
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(18, 42, 46, 0.06);
}

.summary-tray {
  display: flex;
  align-items: center;
  padding: 13px 6px;
  border-radius: 16px;
  background: #f5f7f7;
}

.sum-cell {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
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
  height: 22px;
  background: rgba(18, 42, 46, 0.08);
}

.sum-cell b {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.sum-cell b.warn {
  color: var(--amber-600);
}

.sum-cell span {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-muted);
  white-space: nowrap;
}

.balance-note {
  margin: -4px 4px 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-muted);
}

.detail-block {
  padding: 13px 14px;
  border-radius: 16px;
  background: #f7f9f9;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.block-head b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.block-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.block-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.toggle-more {
  padding: 3px 9px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--teal-700);
  font-size: 11.5px;
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.06);
}

.tier-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.tier-item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 11px;
  background: #ffffff;
}

.tier-item span {
  font-size: 12px;
  color: var(--ink-muted);
}

.tier-item b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.tier-rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tier-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-secondary);
  padding: 4px 2px;
}

.tier-row span {
  flex: 1;
  color: var(--ink-primary);
  font-weight: 500;
}

.tier-row small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.tier-row b {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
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

.d-track {
  flex: 1;
  height: 7px;
  border-radius: 999px;
  background: #eaeff0;
  overflow: hidden;
}

.d-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--teal-600);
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
  border-radius: 16px;
  background: #f7f9f9;
  padding: 12px 14px;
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
  gap: 6px;
}

.history-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #ffffff;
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
  font-size: 11.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.sheet-foot span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
