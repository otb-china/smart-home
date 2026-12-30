<script setup lang="ts">
import {computed} from 'vue'
import DeviceGlyph from '../DeviceGlyph.vue'
import DeviceRules from '../DeviceRules.vue'
import type {DeviceGlyphKind} from '../deviceGlyph'
import type {cards} from '../home'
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

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { transform: translateY(32px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
