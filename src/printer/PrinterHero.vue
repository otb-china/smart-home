<script setup lang="ts">
import {Camera, Lightbulb, Power} from 'lucide-vue-next'
import type {PrinterJobInfo, PrinterNozzleInfo} from '../capabilities'
import type {LinkedPlugReadout} from '../plugLinks'

defineProps<{
  info: PrinterJobInfo
  primaryLeftNozzle?: PrinterNozzleInfo
  rightNozzle?: PrinterNozzleInfo
  showChassis: boolean
  chamberLit: boolean
  anyNozzleHot: boolean
  poweredOff: boolean
  online: boolean
  busy: boolean
  hasLamp: boolean
  lampOn: boolean
  lampDisabled: boolean
  hasCamera: boolean
  cameraOpen: boolean
  linkedPlug: LinkedPlugReadout | null
}>()

const emit = defineEmits<{
  toggleLamp: []
  toggleCamera: []
  togglePower: []
}>()

function displayTarget(target?: string): string {
  if (target === undefined) return '0'
  const n = Number.parseFloat(target)
  return Number.isFinite(n) && n >= 0 ? String(Math.round(n)) : '0'
}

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
</script>

<template>
  <section class="pr-stage" :class="{lit: chamberLit && !poweredOff, off: poweredOff}" aria-label="设备状态与快捷控制">
    <div v-if="showChassis" class="pr-hero-visual">
      <!-- Center 3D Precision Printer Illustration (Tap chassis directly to toggle chamber light) -->
      <component
        :is="hasLamp ? 'button' : 'div'"
        :type="hasLamp ? 'button' : undefined"
        class="pr-chassis-wrap"
        :class="{interactive: hasLamp}"
        :disabled="hasLamp ? lampDisabled : undefined"
        :aria-label="hasLamp ? (lampOn ? '点击关闭腔灯' : '点击开启腔灯') : undefined"
        @click="hasLamp ? emit('toggleLamp') : undefined"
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

          <ellipse cx="114" cy="196" rx="75" ry="13" fill="url(#pr-floor-shadow)"/>

          <path d="M43 189 L57 190.1 L55.5 195.4 L44.5 194.5 Z" fill="#232a2e"/>
          <path d="M126 195.5 L140 196.6 L138.5 202 L127.5 201.1 Z" fill="#232a2e"/>
          <path d="M170 186.8 L183 182.4 L181.5 188 L171.2 191.5 Z" fill="#1b2124"/>

          <path d="M82 24 L186 32 L142 47 L38 39 Z" fill="url(#pr-roof-metal)"/>
          <path d="M84 27 L171 33.7 L140 44.2 L53 37.5 Z" fill="url(#pr-roof-glass)" stroke="rgba(255,255,255,0.16)" stroke-width="0.7"/>
          <path d="M84 27 L124 30.1 L93 40.6 L53 37.5 Z" fill="rgba(255,255,255,0.06)"/>

          <path d="M142 47 L186 32 L186 179 Q186 182 183 183 L142 197 Z" fill="url(#pr-side-metal)"/>
          <path d="M150 61.5 Q150 59.5 152 58.8 L176 50.7 Q178 50 178 52 L178 97 Q178 99 176 99.7 L152 107.8 Q150 108.5 150 106.5 Z" fill="#1a2226" stroke="rgba(255,255,255,0.1)" stroke-width="0.75"/>
          <path d="M152 72 L176 63.8 L176 74 L152 82.2 Z" fill="rgba(255,255,255,0.045)"/>
          <path d="M152 162 L176 153.8 M152 168 L176 159.8 M152 174 L176 165.8" stroke="rgba(14,20,24,0.42)" stroke-width="1.35" stroke-linecap="round"/>

          <path d="M38 39 L142 47 L142 197 L40.8 189.2 Q38 189 38 186.2 Z" fill="url(#pr-front-metal)"/>
          <line x1="38.5" y1="39.3" x2="141.6" y2="47.2" stroke="rgba(255,255,255,0.34)" stroke-width="0.9"/>
          <line x1="141.5" y1="47.5" x2="141.5" y2="196.4" stroke="rgba(255,255,255,0.22)" stroke-width="0.9"/>
          <line x1="142.2" y1="47" x2="185.6" y2="32.2" stroke="rgba(255,255,255,0.14)" stroke-width="0.8"/>
          <path d="M111 52.2 L131 53.7" stroke="rgba(255,255,255,0.3)" stroke-width="1.9" stroke-linecap="round"/>

          <path d="M48 56.8 L132 63.2 Q134 63.4 134 65.4 L134 182.4 Q134 184.4 132 184.2 L48 177.8 Q46 177.6 46 175.6 L46 58.6 Q46 56.6 48 56.8 Z" fill="url(#pr-chamber-wall)" stroke="#2e383d" stroke-width="1.2"/>

          <g clip-path="url(#pr-door-clip)">
            <rect v-if="chamberLit" x="45" y="55" width="90" height="132" fill="url(#pr-chamber-glow)"/>
            <path d="M64 64 L134 69.4 M64 64 L64 169 L134 174.4 M46 177.6 L64 169" fill="none" stroke="rgba(255,255,255,0.065)" stroke-width="0.9"/>
            <line x1="69" y1="65" x2="69" y2="169" stroke="rgba(210,224,230,0.12)" stroke-width="1.45"/>
            <line x1="120" y1="69" x2="120" y2="173" stroke="rgba(210,224,230,0.1)" stroke-width="1.35"/>

            <path d="M55 60.5 L125 65.9 L125 68.1 L55 62.7 Z" :fill="chamberLit ? '#fff5d8' : '#39464c'"/>

            <path d="M46 76.5 L134 83.3" stroke="#445158" stroke-width="2.6"/>
            <path d="M46 82.8 L134 89.6" stroke="#354046" stroke-width="2"/>

            <path d="M82 71.2 L106 73.1 Q108 73.3 108 75.3 L108 98.2 Q108 100.2 106 100 L82 98.1 Q80 97.9 80 95.9 L80 73 Q80 71 82 71.2 Z" :fill="chamberLit ? '#54636a' : '#3e4a50'" stroke="rgba(255,255,255,0.18)" stroke-width="0.85"/>
            <circle cx="94" cy="85.8" r="6" fill="#232c31" stroke="#6d7e85" stroke-width="1.1"/>
            <circle cx="94" cy="85.8" r="2.1" :fill="info.printing ? '#49c6b4' : '#8598a0'"/>
            <path d="M89.5 98.8 L91.5 99 L90.8 102.3 L90.1 102.2 Z M96.5 99.4 L98.5 99.6 L97.8 102.9 L97.1 102.8 Z" fill="#9fb0b7"/>
            <ellipse v-if="anyNozzleHot" cx="94" cy="103.5" rx="13" ry="4.8" fill="url(#pr-nozzle-heat)"/>

            <path d="M65 145.5 L131 150.6 L117 158.6 L51 153.5 Z" :fill="chamberLit ? '#4c5960' : '#333f45'" stroke="rgba(255,255,255,0.12)" stroke-width="0.8"/>
            <path d="M51 153.5 L117 158.6 L117 162.8 L51 157.7 Z" fill="#222b2f"/>
            <path d="M117 158.6 L131 150.6 L131 154.8 L117 162.8 Z" fill="#1a2125"/>
            <path v-if="info.bed?.hot" d="M53 153.7 L116 158.5" stroke="#f2a93b" stroke-width="1.9" stroke-linecap="round" opacity="0.9"/>

            <path d="M77 58.9 L134 63.3 L103 182.1 L46 177.6 Z" fill="url(#pr-glass-sheen)"/>
            <path d="M46 124 L134 74 L134 89 L46 139 Z" fill="rgba(255,255,255,0.035)"/>
          </g>

          <rect x="124.2" y="107" width="3.5" height="32" rx="1.75" fill="rgba(8,14,18,0.42)"/>
          <rect x="125.6" y="106" width="3.5" height="32" rx="1.75" fill="url(#pr-handle-metal)" stroke="rgba(16,24,28,0.28)" stroke-width="0.5"/>

          <path d="M47 22.8 L79.5 25.3 Q82 25.5 81.6 28 L79.5 40.2 Q79.2 42.4 76.8 42.2 L46.2 39.8 Q43.8 39.6 44.2 37.2 L45.3 25 Q45.5 22.7 47 22.8 Z" fill="#232b2f" stroke="#76848a" stroke-width="0.9"/>
          <line x1="47.2" y1="23.4" x2="79.2" y2="25.9" stroke="rgba(255,255,255,0.26)" stroke-width="0.7"/>
          <path d="M47.8 25.2 L78.4 27.6 L76.7 39.5 L46.5 37.2 Z" fill="#131b1e"/>
          <circle cx="55.2" cy="31.9" r="3.9" fill="none" :stroke="info.printing ? '#3ac2ae' : '#4a6066'" stroke-width="1.35"/>
          <circle cx="55.2" cy="31.9" r="1.2" :fill="info.printing ? '#80e2d2' : '#738b91'"/>
          <line x1="62.2" y1="29.4" x2="73.2" y2="30.2" stroke="#5f757b" stroke-width="1.35" stroke-linecap="round"/>
          <line x1="62" y1="33.1" x2="71.2" y2="33.8" stroke="#475a60" stroke-width="1.25" stroke-linecap="round"/>
          <line x1="61.7" y1="36.5" x2="68.5" y2="37" stroke="#3c4d52" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
      </component>

      <!-- Four Single-Line Frosted Glass Pills Floating Over Chassis Corners -->
      <div
        v-if="primaryLeftNozzle"
        class="pr-float-pill tl"
        :aria-label="thermalAria(primaryLeftNozzle.label, primaryLeftNozzle.current, primaryLeftNozzle.unit, primaryLeftNozzle.target)"
      >
        <span class="pr-fp-tag">
          <em v-if="primaryLeftNozzle.side === 'left'" class="pr-fp-lr">L</em>
          <svg class="pr-fp-ico" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M5.2 2.6 H12.8 V6.6 L10.3 9.6 H7.7 L5.2 6.6 Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/>
            <path d="M6.2 12.2 Q5.4 13.8 6.2 15.2 M9 12.2 Q8.2 13.8 9 15.2 M11.8 12.2 Q11 13.8 11.8 15.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="pr-fp-val">
          <b>{{primaryLeftNozzle.current}}</b>
          <em>/{{displayTarget(primaryLeftNozzle.target)}}{{primaryLeftNozzle.unit}}</em>
        </span>
      </div>

      <div
        v-if="rightNozzle"
        class="pr-float-pill tr"
        :aria-label="thermalAria(rightNozzle.label, rightNozzle.current, rightNozzle.unit, rightNozzle.target)"
      >
        <span class="pr-fp-tag">
          <em class="pr-fp-lr">R</em>
          <svg class="pr-fp-ico" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M5.2 2.6 H12.8 V6.6 L10.3 9.6 H7.7 L5.2 6.6 Z" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/>
            <path d="M6.2 12.2 Q5.4 13.8 6.2 15.2 M9 12.2 Q8.2 13.8 9 15.2 M11.8 12.2 Q11 13.8 11.8 15.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="pr-fp-val">
          <b>{{rightNozzle.current}}</b>
          <em>/{{displayTarget(rightNozzle.target)}}{{rightNozzle.unit}}</em>
        </span>
      </div>

      <div
        v-if="info.chamber"
        class="pr-float-pill bl"
        :aria-label="thermalAria('腔温', info.chamber.current, info.chamber.unit, info.chamber.target)"
      >
        <span class="pr-fp-tag">
          <svg class="pr-fp-ico" viewBox="0 0 18 18" aria-hidden="true">
            <rect x="2.5" y="2.5" width="13" height="13" rx="2.8" fill="none" stroke="currentColor" stroke-width="1.4"/>
            <path d="M6.4 6.2 Q5.6 9 6.4 11.8 M9 6.2 Q8.2 9 9 11.8 M11.6 6.2 Q10.8 9 11.6 11.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="pr-fp-val">
          <b>{{info.chamber.current}}</b>
          <em>/{{displayTarget(info.chamber.target)}}{{info.chamber.unit}}</em>
        </span>
      </div>

      <div
        v-if="info.bed"
        class="pr-float-pill br"
        :aria-label="thermalAria('热床', info.bed.current, info.bed.unit, info.bed.target)"
      >
        <span class="pr-fp-tag">
          <svg class="pr-fp-ico" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M5.6 4.8 Q4.7 7.4 5.6 10 M9 4.8 Q8.1 7.4 9 10 M12.4 4.8 Q11.5 7.4 12.4 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            <line x1="2.6" y1="13.8" x2="15.4" y2="13.8" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="pr-fp-val">
          <b>{{info.bed.current}}</b>
          <em>/{{displayTarget(info.bed.target)}}{{info.bed.unit}}</em>
        </span>
      </div>
    </div>

    <!-- Compact Centered Micro-Capsule Dock (Linked Plug Power + Light + Live Camera) -->
    <div v-if="linkedPlug || hasLamp || hasCamera" class="pr-quick-dock">
      <button
        v-if="linkedPlug"
        type="button"
        class="pr-pill-btn power"
        :class="{on: linkedPlug.on}"
        :disabled="!online || busy || !linkedPlug.canToggle"
        :aria-pressed="linkedPlug.on"
        :aria-label="linkedPlug.on ? '关闭打印机电源' : '开启打印机电源'"
        @click="emit('togglePower')"
      >
        <Power :size="14" :stroke-width="1.85" aria-hidden="true"/>
        <span>{{linkedPlug.on ? (linkedPlug.powerText ? `电源 · ${linkedPlug.powerText}` : '电源') : linkedPlug.off ? '已断电' : '电源'}}</span>
      </button>

      <button
        v-if="hasLamp"
        type="button"
        class="pr-pill-btn lamp"
        :class="{on: lampOn}"
        role="switch"
        aria-label="腔灯照明"
        :aria-checked="lampOn"
        :disabled="lampDisabled"
        @click="emit('toggleLamp')"
      >
        <Lightbulb :size="14" :stroke-width="1.8" aria-hidden="true"/>
        <span>照明</span>
      </button>

      <button
        v-if="hasCamera"
        type="button"
        class="pr-pill-btn cam"
        :class="{active: cameraOpen}"
        :aria-pressed="cameraOpen"
        :disabled="(!online || poweredOff) && !cameraOpen"
        @click="emit('toggleCamera')"
      >
        <Camera :size="14" :stroke-width="1.8" aria-hidden="true"/>
        <span>{{cameraOpen ? '收起' : '画面'}}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.pr-stage {
  flex: none;
  padding: 6px 4px 4px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  background: transparent;
}

.pr-stage.lit {
  background: radial-gradient(ellipse 52% 58% at 50% 42%, rgba(248, 224, 174, 0.3) 0%, transparent 72%);
}

.pr-stage.off .pr-chassis-svg {
  opacity: 0.72;
}

.pr-hero-visual {
  position: relative;
  width: 100%;
  max-width: 344px;
  margin: 0 auto;
  min-height: 192px;
  display: grid;
  place-items: center;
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

.pr-chassis-svg {
  width: 164px;
  height: 190px;
  display: block;
  overflow: visible;
}

.pr-float-pill {
  position: absolute;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.8);
  backdrop-filter: blur(12px) saturate(1.15);
  -webkit-backdrop-filter: blur(12px) saturate(1.15);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.92),
    0 2px 8px rgba(18, 42, 46, 0.06);
  pointer-events: none;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.pr-float-pill.tl {
  top: 22px;
  left: 2px;
}

.pr-float-pill.tr {
  top: 22px;
  right: 2px;
}

.pr-float-pill.bl {
  bottom: 24px;
  left: 2px;
}

.pr-float-pill.br {
  bottom: 24px;
  right: 2px;
}

.pr-fp-tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--pr-ink-body);
  flex: none;
}

.pr-fp-lr {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  color: var(--pr-ink-body);
}

.pr-fp-ico {
  width: 14px;
  height: 14px;
  color: var(--pr-ink-body);
  flex: none;
}

.pr-fp-val {
  display: inline-flex;
  align-items: baseline;
  gap: 1px;
  line-height: 1;
}

.pr-fp-val b {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--pr-ink-title);
}

.pr-fp-val em {
  font-style: normal;
  font-size: 11px;
  font-weight: 400;
  color: var(--pr-ink-muted);
}

.pr-quick-dock {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.pr-pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 31px;
  padding: 0 13px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: var(--card-ring), 0 1px 2px rgba(18, 42, 46, 0.03);
  color: var(--pr-ink-body);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.pr-pill-btn.power.on {
  background: rgba(255, 255, 255, 0.92);
  color: var(--pr-ok-ink);
  box-shadow: var(--card-ring), 0 1px 2px rgba(18, 42, 46, 0.03);
}

.pr-pill-btn.lamp.on {
  background: var(--amber-100);
  color: var(--pr-warn-ink);
  box-shadow: inset 0 0 0 1px rgba(223, 142, 34, 0.22);
}

.pr-pill-btn.cam.active {
  background: var(--ok-bg);
  color: var(--pr-ok-ink);
  box-shadow: inset 0 0 0 1px rgba(43, 122, 114, 0.22);
}

@media (max-width: 374px) {
  .pr-stage {
    padding: 4px 0 2px;
  }

  .pr-hero-visual {
    min-height: 176px;
  }

  .pr-chassis-svg {
    width: 150px;
    height: 174px;
  }

  .pr-float-pill {
    height: 29px;
    padding: 0 9px;
    gap: 5px;
  }

  .pr-fp-val b {
    font-size: 13px;
  }

  .pr-fp-val em {
    font-size: 10.5px;
  }
}
</style>
