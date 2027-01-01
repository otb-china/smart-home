<script setup lang="ts">
import {
  Check,
  ChevronRight,
  LayoutGrid,
  Mic,
  PlugZap,
  Printer,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-vue-next'
import type {Component} from 'vue'
import type {HighlightIcon, HighlightTarget} from './changelog'
import type {ActiveWhatsNew} from './whatsNew'
import {vSheetDismiss} from './sheetDismiss'

defineProps<{
  open: boolean
  entry: ActiveWhatsNew
  availableTargets: ReadonlySet<HighlightTarget>
  visitedTargets?: ReadonlySet<HighlightTarget>
}>()

const emit = defineEmits<{
  close: []
  navigate: [target: HighlightTarget]
  openChangelog: []
}>()

const ICONS: Record<HighlightIcon, Component> = {
  sparkles: Sparkles,
  plug: PlugZap,
  printer: Printer,
  mic: Mic,
  layout: LayoutGrid,
  shield: ShieldCheck
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="wn-mask device-sheet-mask" @click.self="emit('close')">
      <section
        v-sheet-dismiss="() => emit('close')"
        class="wn-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="'版本新变化 v' + entry.version"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="wn-top-row">
            <span class="wn-badge">新变化 · v{{entry.version}}</span>
            <button type="button" class="wn-close" aria-label="关闭更新引导" @click="emit('close')">
              <X :size="16" :stroke-width="2.1"/>
            </button>
          </div>
        </div>

        <header class="wn-hero">
          <h2>{{entry.highlight.headline}}</h2>
          <p v-if="entry.highlight.subtitle">{{entry.highlight.subtitle}}</p>
        </header>

        <div class="wn-card">
          <div v-for="(item, idx) in entry.highlight.items" :key="idx" class="wn-row">
            <span class="wn-ico" :class="'tone-' + item.tone" aria-hidden="true">
              <component :is="ICONS[item.icon]" :size="18" :stroke-width="1.95"/>
            </span>
            <div class="wn-copy">
              <div class="wn-row-head">
                <b>{{item.title}}</b>
                <button
                  v-if="item.action && availableTargets.has(item.action.target)"
                  type="button"
                  class="wn-action"
                  :class="{visited: visitedTargets?.has(item.action.target)}"
                  @click="emit('navigate', item.action.target)"
                >
                  <Check v-if="visitedTargets?.has(item.action.target)" :size="12" :stroke-width="2.4"/>
                  <span>{{visitedTargets?.has(item.action.target) ? '已看' : item.action.label}}</span>
                  <ChevronRight v-if="!visitedTargets?.has(item.action.target)" :size="13" :stroke-width="2.2"/>
                </button>
              </div>
              <p>{{item.desc}}</p>
            </div>
          </div>
        </div>

        <footer class="wn-foot">
          <button type="button" class="wn-cta" @click="emit('close')">知道了</button>
          <button type="button" class="wn-more" @click="emit('openChangelog')">查看完整更新日志</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.wn-mask {
  position: fixed;
  inset: 0;
  z-index: 27;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: wn-fade 160ms ease;
}

.wn-sheet {
  width: min(100%, 540px);
  max-height: 84dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: wn-rise 240ms var(--ease-out);
}

.wn-sheet .sheet-sticky-top {
  margin: 0 -16px;
  padding: 10px 16px 4px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto;
  flex: none;
}

.wn-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.wn-badge {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  font-variant-numeric: tabular-nums;
}

.wn-close {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: rgba(18, 42, 46, 0.06);
  color: var(--ink-secondary);
  flex: none;
}

.wn-hero {
  padding: 2px 2px 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.wn-hero h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--ink-primary);
}

.wn-hero p {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ink-muted);
}

.wn-card {
  flex: none;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.wn-row {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 15px;
}

.wn-row + .wn-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 65px;
  right: 15px;
  height: 1px;
  background: var(--border-subtle);
}

.wn-ico {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  flex: none;
  margin-top: 1px;
}

.wn-ico.tone-teal {
  background: #eaf5f2;
  color: #19665e;
}

.wn-ico.tone-amber {
  background: #fdf2e6;
  color: #b4651c;
}

.wn-ico.tone-sky {
  background: #edf4fb;
  color: #2b6496;
}

.wn-ico.tone-violet {
  background: #f1effa;
  color: #5c509c;
}

.wn-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.wn-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.wn-row-head b {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-primary);
}

.wn-copy p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-secondary);
}

.wn-action {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 25px;
  padding: 0 8px 0 10px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
  transition: transform 130ms var(--ease-out), opacity 130ms ease;
}

.wn-action:active {
  transform: scale(0.96);
}

.wn-action.visited {
  padding: 0 9px;
  gap: 3px;
  background: var(--surface-soft);
  color: var(--ink-muted);
  font-weight: 500;
}

.wn-foot {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding-top: 2px;
}

.wn-cta {
  width: 100%;
  height: 46px;
  border-radius: var(--radius-pill);
  background: linear-gradient(142deg, #185855 0%, #1e6e68 52%, #134546 100%);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.015em;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 8px 20px rgba(17, 68, 66, 0.2);
  transition: transform 140ms var(--ease-out);
}

.wn-cta:active {
  transform: scale(0.985);
}

.wn-more {
  padding: 4px 10px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-muted);
}

@keyframes wn-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes wn-rise {
  from { transform: translateY(28px); opacity: 0.72; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
