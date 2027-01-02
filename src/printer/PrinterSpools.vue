<script setup lang="ts">
import {Droplets, Flame, Thermometer} from 'lucide-vue-next'
import type {PrinterAccessoryGroup, PrinterSpoolSlot} from '../capabilities'
import {filamentColorLabel} from '../printer'

defineProps<{
  amsGroups: readonly PrinterAccessoryGroup[]
  singleSpools: readonly PrinterAccessoryGroup[]
}>()

function spoolCode(accIdx: number, slot: PrinterSpoolSlot, slotIdx: number): string {
  const prefix = String.fromCharCode(65 + Math.min(accIdx, 25))
  const m = slot.label.match(/(\d+)/)
  return `${prefix}${m ? m[1] : slotIdx + 1}`
}

function isSpoolLoaded(slot?: PrinterSpoolSlot): boolean {
  if (!slot || slot.empty || slot.unknown) return false
  return !['空', '未进料', '待确认', '未识别', '?'].includes(slot.material)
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
</script>

<template>
  <template v-if="amsGroups.length || singleSpools.length">
    <svg class="pr-svg-defs" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pr-spool-cyl-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.22"/>
          <stop offset="18%" stop-color="#ffffff" stop-opacity="0.3"/>
          <stop offset="36%" stop-color="#ffffff" stop-opacity="0.06"/>
          <stop offset="70%" stop-color="#000000" stop-opacity="0.1"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.34"/>
        </linearGradient>
        <linearGradient id="pr-spool-flange-shadow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.16"/>
          <stop offset="16%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="50%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="66%" stop-color="#000000" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.24"/>
        </linearGradient>
      </defs>
    </svg>

    <div class="pr-sec-head">
      <span>耗材</span>
    </div>

    <!-- AMS Units -->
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
            <span class="pr-spool-mat">{{slot.empty ? '空' : slot.unknown ? '未识别' : slot.material}}</span>
            <span class="pr-spool-color">{{spoolColorName(slot) || (slot.empty || slot.unknown ? '—' : '')}}</span>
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
              <template v-else>{{slot.empty ? '空槽' : slot.unknown ? '待读取' : '已载入'}}</template>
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

    <!-- External Spools Card -->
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
</template>

<style scoped>
.pr-svg-defs {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
}

.pr-sec-head {
  flex: none;
  padding: 2px 4px 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  letter-spacing: 0.02em;
}

.pr-card {
  flex: none;
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-xs);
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
</style>
