<script setup lang="ts">
import {Sparkles} from 'lucide-vue-next'
import {vSheetDismiss} from './sheetDismiss'
import type {ReleaseNote} from './changelog'

defineProps<{
  open: boolean
  appVersion: string
  releases: readonly ReleaseNote[]
}>()

const emit = defineEmits<{
  close: []
  tapVersion: []
  previewHighlight: [release: ReleaseNote]
}>()
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="cl-mask device-sheet-mask" @click.self="emit('close')">
      <section
        v-sheet-dismiss="() => emit('close')"
        class="cl-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="更新日志"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>更新日志</b>
            <button type="button" class="cl-ver-pill" aria-label="当前版本" @click="emit('tapVersion')">当前 v{{appVersion}}</button>
          </div>
        </div>

        <article v-for="(rel, idx) in releases" :key="rel.version" class="cl-card">
          <header class="cl-head">
            <div class="cl-head-left">
              <b>v{{rel.version}}</b>
              <span v-if="idx === 0" class="cl-latest">最新</span>
              <button
                v-if="rel.highlight"
                type="button"
                class="cl-tour-btn"
                @click="emit('previewHighlight', rel)"
              >
                <Sparkles :size="11" :stroke-width="2.2"/>
                <span>亮点导览</span>
              </button>
            </div>
            <small>{{rel.date}}</small>
          </header>
          <ul class="cl-list">
            <li v-for="(item, i) in rel.items" :key="i" class="cl-item">
              <span class="cl-tag" :class="item.tag === '新增' ? 'new' : item.tag === '修复' ? 'fix' : 'opt'">{{item.tag}}</span>
              <span class="cl-text">{{item.text}}</span>
            </li>
          </ul>
        </article>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
/* Changelog Bottom Sheet */
.cl-mask {
  position: fixed;
  inset: 0;
  z-index: 26;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: cl-fade 160ms ease;
}

.cl-sheet {
  width: min(100%, 600px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: cl-rise 220ms var(--ease-out);
}

.cl-sheet .sheet-sticky-top {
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
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.cl-ver-pill {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.cl-card {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 15px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.cl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cl-head-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.cl-head-left b {
  font-size: 15.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.cl-latest {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 10.5px;
  font-weight: 600;
}

.cl-tour-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 21px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--local-bg);
  color: var(--local-text);
  font-size: 10.5px;
  font-weight: 600;
}

.cl-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.cl-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.cl-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.cl-tag {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 19px;
  margin-top: 1.5px;
  padding: 0 6.5px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
}

.cl-tag.new {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.cl-tag.opt {
  background: var(--local-bg);
  color: var(--local-text);
}

.cl-tag.fix {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.cl-text {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink-secondary);
}

@keyframes cl-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes cl-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
