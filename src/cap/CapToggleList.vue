<script setup lang="ts">
import {Lightbulb, Zap, ShieldCheck, Moon, Clock, SlidersHorizontal} from 'lucide-vue-next'
import type {AuxIconKind, AuxToggleCap} from '../capabilities'

defineProps<{
  items: readonly AuxToggleCap[]
  disabled?: boolean
}>()

const iconMap: Record<AuxIconKind, typeof Lightbulb> = {
  indicator: Lightbulb,
  light: Lightbulb,
  zap: Zap,
  shield: ShieldCheck,
  moon: Moon,
  clock: Clock,
  generic: SlidersHorizontal
}

function toneClass(kind: AuxIconKind, on: boolean) {
  if (!on) return 'off'
  if (kind === 'indicator' || kind === 'light') return 'amber'
  if (kind === 'moon') return 'indigo'
  return 'teal'
}
</script>

<template>
  <section v-if="items.length" class="cap-card cap-toggle-card">
    <div v-for="entry in items" :key="entry.id" class="cap-toggle-row">
      <span class="cap-row-ico" :class="toneClass(entry.icon, entry.on)" aria-hidden="true">
        <component :is="iconMap[entry.icon]" :size="16" :stroke-width="2"/>
      </span>
      <span class="cap-row-copy">
        <b>{{entry.label}}</b>
        <small v-if="entry.sub">{{entry.sub}}</small>
      </span>
      <button
        type="button"
        class="cap-switch"
        role="switch"
        :aria-label="entry.label"
        :aria-checked="entry.on"
        :disabled="disabled || entry.disabled"
        @click="entry.run()"
      />
    </div>
  </section>
</template>

<style scoped>
.cap-card {
  flex: none;
  border-radius: 18px;
  background: #f6f8f8;
  overflow: hidden;
}

.cap-toggle-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 52px;
  padding: 10px 14px;
}

.cap-toggle-row + .cap-toggle-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 56px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.cap-row-ico {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  flex: none;
  transition: background-color 160ms ease, color 160ms ease;
}

.cap-row-ico.off {
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-muted);
}

.cap-row-ico.teal {
  background: #e6f4f0;
  color: var(--teal-700);
}

.cap-row-ico.amber {
  background: #fdf2e3;
  color: #b4651c;
}

.cap-row-ico.indigo {
  background: #eceff9;
  color: #4a578f;
}

.cap-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cap-row-copy b {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-row-copy small {
  font-size: 11.5px;
  line-height: 1.3;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-switch {
  position: relative;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  transition: background-color 180ms ease;
}

.cap-switch:active {
  transform: none;
}

.cap-switch::before {
  content: '';
  position: absolute;
  inset: -8px -4px;
}

.cap-switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  transition: transform 180ms var(--ease-out);
}

.cap-switch[aria-checked="true"] {
  background: var(--teal-700);
}

.cap-switch[aria-checked="true"]::after {
  transform: translateX(18px);
}

.cap-switch:disabled {
  opacity: 0.45;
}
</style>
