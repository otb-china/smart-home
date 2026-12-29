<script setup lang="ts">
import {computed, ref, shallowRef, onBeforeUnmount, watch} from 'vue'
import {ArrowUpCircle, Check, Loader2} from 'lucide-vue-next'
import {notice, type HaAutomation} from './home'
import {loadHaAutomation, upgradePayload, upgradeRule, describeTrigger, describeAction} from './automationApi'
import {vSheetDismiss} from './sheetDismiss'

const props = defineProps<{rules: HaAutomation[], online: boolean, lookup: (id: string) => string}>()
const emit = defineEmits<{updated: []}>()

type Candidate = {rule: HaAutomation, source: string, summary: string}
const choices = shallowRef<Candidate[]>([])
const ids = ref<string[]>([])
const phase = ref<'closed' | 'loading' | 'select' | 'confirm' | 'saving'>('closed')
const skippedCount = ref(0)
let version = 0

const allSelected = computed(() =>
  choices.value.length > 0 && ids.value.length === choices.value.length
)

const visibleChoices = computed(() =>
  phase.value === 'select' ? choices.value : choices.value.filter(c => ids.value.includes(c.rule.id))
)

function close() {
  version++
  phase.value = 'closed'
  ids.value = []
  choices.value = []
  skippedCount.value = 0
}

function toggleSelectAll() {
  ids.value = allSelected.value ? [] : choices.value.map(c => c.rule.id)
}

function toggleOne(id: string) {
  if (phase.value !== 'select') return
  const idx = ids.value.indexOf(id)
  if (idx >= 0) ids.value = ids.value.filter(x => x !== id)
  else ids.value = [...ids.value, id]
}

watch(() => props.online, close)
onBeforeUnmount(close)

async function scan() {
  close()
  const key = version
  phase.value = 'loading'
  const rows: Candidate[] = []
  let skipped = 0
  for (const rule of props.rules) {
    if (version !== key) return
    try {
      const res = await loadHaAutomation(rule.id, rule.configId, rule.name, props.lookup)
      if (res.recovery && !res.needsPresenceGuard && !res.legacyLux) continue
      if (!res.source || !upgradePayload(rule, res)) { skipped++; continue }
      rows.push({
        rule,
        source: res.source,
        summary: describeTrigger(res.draft.triggers[0]!) + ' · ' + describeAction(res.draft.actions[0]!)
      })
    } catch { skipped++ }
  }
  if (version !== key) return
  if (!rows.length) {
    close()
    emit('updated')
    if (skipped) notice.value = '未能核对规则，正在刷新列表'
    return
  }
  choices.value = rows
  skippedCount.value = skipped
  phase.value = 'select'
}

async function apply() {
  if (phase.value !== 'confirm' || !props.online) return
  phase.value = 'saving'
  const key = version
  let done = 0
  const failed: string[] = []
  for (const {rule, source} of choices.value.filter(c => ids.value.includes(c.rule.id))) {
    if (key !== version) return
    try { await upgradeRule(rule, source); done++ } catch { failed.push(rule.name) }
  }
  if (key !== version) return
  notice.value = '已升级 ' + done + ' 条' + (failed.length ? '，以下未确认成功：' + failed.join('、') : '')
  close()
  emit('updated')
}
</script>

<template>
  <button
    v-if="rules.length"
    type="button"
    class="upg-trigger"
    :disabled="!online || phase !== 'closed'"
    @click="scan"
  >
    <ArrowUpCircle :size="14" :stroke-width="2.1"/>
    <span>升级 {{rules.length}}</span>
  </button>

  <Teleport to="body">
    <div
      v-if="phase !== 'closed'"
      class="upg-mask device-sheet-mask"
      @click.self="phase !== 'saving' && close()"
    >
      <section
        v-sheet-dismiss="phase !== 'saving' ? close : false"
        class="upg-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="升级旧规则"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>{{phase === 'confirm' ? '确认升级' : '升级旧规则'}}</b>
            <button
              v-if="phase === 'select' && choices.length"
              type="button"
              class="upg-select-all"
              @click="toggleSelectAll"
            >
              {{allSelected ? '取消全选' : '全选'}}
            </button>
          </div>
        </div>

        <div v-if="phase === 'loading' || phase === 'saving'" class="upg-busy">
          <Loader2 :size="20" :stroke-width="2.2" class="upg-spin"/>
          <span>{{phase === 'loading' ? '正在核对规则配置…' : '正在逐条升级规则…'}}</span>
        </div>

        <template v-else>
          <p class="upg-desc">
            <template v-if="phase === 'confirm'">
              确认升级以下 {{ids.length}} 条规则，升级后立即生效。
            </template>
            <template v-else>
              升级后启用夜间免邻屋余光干扰、冲突保护、防漏关及手动 5 分钟保护{{skippedCount ? `（已跳过 ${skippedCount} 条）` : ''}}。
            </template>
          </p>

          <div v-if="visibleChoices.length" class="upg-list">
            <button
              v-for="c in visibleChoices"
              :key="c.rule.id"
              type="button"
              class="upg-row"
              :class="{selected: ids.includes(c.rule.id), locked: phase === 'confirm'}"
              :aria-pressed="ids.includes(c.rule.id)"
              @click="toggleOne(c.rule.id)"
            >
              <span class="upg-check" :class="{on: ids.includes(c.rule.id)}" aria-hidden="true">
                <Check v-if="ids.includes(c.rule.id)" :size="12" :stroke-width="3"/>
              </span>
              <span class="upg-copy">
                <span class="upg-title">
                  <b>{{c.rule.name}}</b>
                  <em v-if="!c.rule.enabled" class="upg-off-tag">已停用</em>
                </span>
                <small>{{c.summary}}</small>
              </span>
            </button>
          </div>

          <div class="upg-actions">
            <button
              type="button"
              class="upg-secondary"
              @click="phase === 'confirm' ? (phase = 'select') : close()"
            >
              {{phase === 'confirm' ? '返回修改' : '取消'}}
            </button>
            <button
              v-if="phase === 'select'"
              type="button"
              class="upg-primary"
              :disabled="!ids.length"
              @click="phase = 'confirm'"
            >
              下一步{{ids.length ? `（${ids.length} 条）` : ''}}
            </button>
            <button
              v-else
              type="button"
              class="upg-primary"
              :disabled="!online || !ids.length"
              @click="apply"
            >
              确认升级 {{ids.length}} 条
            </button>
          </div>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.upg-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.86);
  box-shadow: var(--card-ring), var(--shadow-xs);
  color: var(--teal-700);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}

.upg-mask {
  position: fixed;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: upg-fade 160ms ease;
}

.upg-sheet {
  width: min(100%, 600px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: upg-rise 220ms var(--ease-out);
}

.sheet-sticky-top {
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sheet-head b {
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.upg-select-all {
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 12.5px;
  font-weight: 600;
}

.upg-busy {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 36px 12px;
  font-size: 13.5px;
  color: var(--ink-secondary);
}

.upg-spin {
  color: var(--teal-700);
  animation: upg-spin 1s linear infinite;
}

.upg-desc {
  margin: 0 2px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.upg-list {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.upg-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 13px 14px;
  text-align: left;
  transition: background-color 140ms ease;
}

.upg-row + .upg-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 46px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.upg-row:active:not(.locked) {
  background: var(--surface-soft);
  transform: none;
}

.upg-row.locked {
  cursor: default;
}

.upg-check {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1.5px solid #c3d0d3;
  background: transparent;
  color: #ffffff;
  flex: none;
  transition: background-color 140ms ease, border-color 140ms ease;
}

.upg-check.on {
  background: var(--teal-700);
  border-color: var(--teal-700);
}

.upg-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.upg-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.upg-title b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.upg-off-tag {
  font-style: normal;
  padding: 1px 6px;
  border-radius: 6px;
  background: var(--surface-soft);
  color: var(--ink-muted);
  font-size: 10.5px;
  font-weight: 500;
  flex: none;
}

.upg-copy small {
  font-size: 12px;
  line-height: 1.35;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.upg-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-top: 4px;
}

.upg-secondary,
.upg-primary {
  height: 44px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 600;
}

.upg-secondary {
  flex: 0 0 auto;
  min-width: 96px;
  padding: 0 18px;
  background: #ffffff;
  box-shadow: var(--card-ring);
  color: var(--ink-secondary);
}

.upg-primary {
  flex: 1;
  padding: 0 18px;
  background: var(--teal-700);
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

@keyframes upg-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes upg-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}

@keyframes upg-spin {
  to { transform: rotate(360deg); }
}
</style>
