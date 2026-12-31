<script setup lang="ts">
import {computed, inject} from 'vue'
import {PlugZap, Power} from 'lucide-vue-next'
import DeviceGlyph from '../DeviceGlyph.vue'
import DeviceRules from '../DeviceRules.vue'
import type {DeviceGlyphKind} from '../deviceGlyph'
import {busy, status, type cards} from '../home'
import {PLUG_LINKS_KEY, type PlugLinksApi} from '../plugLinks'
import {vSheetDismiss} from '../sheetDismiss'

type SheetCard = (typeof cards.value)[number] & {glyph: DeviceGlyphKind}

const props = withDefaults(defineProps<{
  card: SheetCard
  active?: boolean
  subtitle?: string
  showRules?: boolean
  sheetClass?: string
}>(), {
  showRules: true,
  sheetClass: ''
})

const emit = defineEmits<{close: []}>()

const glyphActive = computed(() => props.active ?? props.card.active)
const subText = computed(() => props.subtitle ?? `${props.card.room} · ${props.card.brand}`)

const plugLinks = inject<PlugLinksApi>(PLUG_LINKS_KEY)
const linkedPlug = computed(() =>
  !props.card.isPrinter && !props.card.isPlug
    ? plugLinks?.linkedPlugReadoutFor(props.card.id) ?? null
    : null
)
const plugLocked = computed(() => status.value !== '已连接' || !!busy.value || !linkedPlug.value?.canToggle)
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div
      v-sheet-dismiss="() => emit('close')"
      class="sheet-box cap-sheet"
      :class="sheetClass"
      role="dialog"
      aria-modal="true"
      :aria-label="card.name"
    >
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="cap-head">
          <span class="cap-icon">
            <DeviceGlyph :kind="card.glyph" :active="glyphActive"/>
          </span>
          <div class="cap-meta">
            <h3>{{card.name}}</h3>
            <small>{{subText}}</small>
          </div>
          <slot name="header-extra"/>
          <DeviceRules v-if="showRules" :card="card"/>
        </div>
      </div>

      <div v-if="linkedPlug && plugLinks" class="cap-linked-plug">
        <button
          type="button"
          class="cap-lp-info"
          :aria-label="`查看关联插座 ${linkedPlug.plugName}`"
          @click="plugLinks.openPlugDetail(linkedPlug.plugId, card.id)"
        >
          <span class="cap-lp-ico" :class="{on: linkedPlug.on}" aria-hidden="true">
            <PlugZap :size="15" :stroke-width="2"/>
          </span>
          <span class="cap-lp-copy">
            <b>{{linkedPlug.plugName}}</b>
            <small :class="{on: linkedPlug.on}">
              {{linkedPlug.on ? (linkedPlug.powerText ? `供电中 · ${linkedPlug.powerText}` : '供电中') : linkedPlug.off ? '已断电' : '电源未知'}}
            </small>
          </span>
        </button>
        <button
          type="button"
          class="cap-lp-power"
          :class="{on: linkedPlug.on}"
          :disabled="plugLocked"
          :aria-label="`${linkedPlug.on ? '关闭' : '开启'}${linkedPlug.plugName}电源`"
          :aria-pressed="linkedPlug.on"
          @click="plugLinks.toggleLinkedPlug(card.id)"
        >
          <Power :size="16" :stroke-width="2.2"/>
        </button>
      </div>

      <slot/>
    </div>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.cap-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 11px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.cap-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.cap-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.cap-meta {
  flex: 1;
  min-width: 0;
}

.cap-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-linked-plug {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 18px;
  background: var(--surface-soft);
}

.cap-lp-info {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
}

.cap-lp-ico {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-secondary);
  flex: none;
}

.cap-lp-ico.on {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.cap-lp-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cap-lp-copy b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-lp-copy small {
  font-size: 11.5px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.cap-lp-copy small.on {
  color: var(--teal-700);
}

.cap-lp-power {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: #e5ebed;
  color: var(--ink-primary);
  flex: none;
}

.cap-lp-power.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { transform: translateY(32px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
