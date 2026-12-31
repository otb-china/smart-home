<script lang="ts">
import {ref as moduleRef} from 'vue'
import {loadHaAutomation} from './automationApi'
import {allActions} from './automationOptions'
import type {HaAutomation} from './home'

type CachedRule = {entities: Set<string>, unsupported: boolean}
const ruleLinksCache = new Map<string, Promise<CachedRule>>()
const ruleLinksRevision = moduleRef(0)

function ruleCacheKey(r: HaAutomation) {
  return `${r.id}|${r.configId}|${r.name}`
}

function readRuleEntities(r: HaAutomation): Promise<CachedRule> {
  const k = ruleCacheKey(r)
  const hit = ruleLinksCache.get(k)
  if (hit) return hit
  const req = loadHaAutomation(r.id, r.configId, r.name, id => id)
    .then(({draft: d, unsupported}) => {
      const entities = new Set<string>()
      for (const t of d.triggers) if ('entityId' in t) entities.add(t.entityId)
      if (d.window.lux) entities.add(d.window.lux.id)
      for (const a of allActions(d)) {
        if ('entityId' in a) entities.add(a.entityId)
        else if ('entityIds' in a) for (const id of a.entityIds) entities.add(id)
        else if (a.type === 'notify' && a.printerReport?.entityId) entities.add(a.printerReport.entityId)
      }
      return {entities, unsupported}
    })
    .catch(err => {
      if (ruleLinksCache.get(k) === req) ruleLinksCache.delete(k)
      throw err
    })
  ruleLinksCache.set(k, req)
  return req
}

export function invalidateDeviceRulesCache() {
  ruleLinksCache.clear()
  ruleLinksRevision.value++
}
</script>

<script setup lang="ts">
import {computed, inject, ref, watch, onBeforeUnmount} from 'vue'
import {Link2, ChevronRight, Plus} from 'lucide-vue-next'
import {haAutomations, status, type cards} from './home'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'

const props = defineProps<{card: (typeof cards.value)[number]}>()
const navigate = inject<(cardId: string, rule?: HaAutomation) => void>('deviceRules')

const open = ref(false)
useBackLayer(open, () => { open.value = false })
const loading = ref(false)
const loaded = ref(false)
const ids = ref<string[]>([])
const partial = ref(false)

const linked = computed(() => haAutomations.value.filter(r => ids.value.includes(r.id)))
const online = computed(() => status.value === '已连接')
const autoSig = computed(() => JSON.stringify(haAutomations.value.map(ruleCacheKey)))
const hasRules = computed(() => loaded.value && linked.value.length > 0)
const createLabel = computed(() => props.card.fryerEntityId ? '添加炸锅提醒' : '以此设备创建自动化')

let version = 0
onBeforeUnmount(() => version++)

watch(() => props.card.id, () => {
  open.value = false
})

watch([online, () => props.card.id, autoSig, ruleLinksRevision], async () => {
  const key = ++version
  if (!navigate || props.card.isLock || !online.value) {
    ids.value = []
    loaded.value = false
    loading.value = false
    partial.value = false
    return
  }

  const activeKeys = new Set(haAutomations.value.map(ruleCacheKey))
  for (const k of ruleLinksCache.keys()) if (!activeKeys.has(k)) ruleLinksCache.delete(k)

  loading.value = true
  partial.value = false
  const entities = new Set(props.card.items.map(i => i.id))
  const found: string[] = []
  const queue = [...haAutomations.value]

  async function worker() {
    while (key === version && queue.length) {
      const r = queue.shift()!
      try {
        const parsed = await readRuleEntities(r)
        if (key !== version) return
        if (parsed.unsupported) partial.value = true
        for (const id of parsed.entities) {
          if (entities.has(id)) {
            found.push(r.id)
            break
          }
        }
      } catch {
        if (key === version) partial.value = true
      }
    }
  }

  await Promise.all([worker(), worker(), worker()])
  if (key === version) {
    ids.value = found
    loaded.value = true
    loading.value = false
  }
}, {immediate: true})

function openRule(rule?: HaAutomation) {
  if (!navigate) return
  open.value = false
  navigate(props.card.id, rule)
}
</script>

<template>
  <button
    v-if="navigate && !card.isLock"
    type="button"
    class="dr-badge"
    :class="{has: hasRules}"
    :aria-label="hasRules ? `关联自动化（${linked.length} 条）` : '关联自动化'"
    :title="hasRules ? `关联自动化（${linked.length} 条）` : '关联自动化'"
    @click.stop="open = true"
  >
    <Link2 :size="14" :stroke-width="2.1" aria-hidden="true"/>
    <span v-if="hasRules" class="dr-badge-num">{{linked.length}}</span>
  </button>

  <Teleport to="body">
    <div v-if="open" class="dr-mask device-sheet-mask" @click.self="open = false">
      <section
        v-sheet-dismiss="() => { open = false }"
        class="dr-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="card.name + '关联自动化'"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="dr-sheet-head">
            <b>关联自动化</b>
            <small>{{card.name}}</small>
          </div>
        </div>

        <div class="dr-panel">
          <p v-if="!online" class="dr-empty">中枢未连接</p>
          <p v-else-if="loading && !loaded" class="dr-empty">正在查找关联规则…</p>
          <template v-else>
            <div v-if="linked.length" class="dr-list">
              <button
                v-for="r in linked"
                :key="r.id"
                type="button"
                class="dr-rule"
                @click="openRule(r)"
              >
                <i class="dr-dot" :class="{on: r.enabled}" aria-hidden="true"></i>
                <span class="dr-rule-name" :class="{off: !r.enabled}">{{r.name}}</span>
                <small v-if="!r.enabled" class="dr-off-tag">已停用</small>
                <ChevronRight :size="14.5" :stroke-width="2" class="dr-arrow" aria-hidden="true"/>
              </button>
            </div>
            <p v-else class="dr-empty">暂无关联自动化</p>
            <p v-if="partial" class="dr-sub-note">部分高级规则未能完整核对</p>
          </template>
        </div>

        <button
          v-if="online"
          type="button"
          class="dr-create-btn"
          @click="openRule()"
        >
          <Plus :size="15" :stroke-width="2.3" aria-hidden="true"/>
          <span>{{createLabel}}</span>
        </button>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.dr-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 30px;
  height: 30px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--surface-soft);
  color: var(--ink-muted);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  flex: none;
  margin-left: auto;
}

.dr-badge:active {
  transform: scale(0.95);
}

.dr-badge.has {
  padding: 0 10px;
  background: var(--ok-bg);
  color: var(--ok-text);
}

.dr-badge-num {
  line-height: 1;
}

.dr-mask {
  position: fixed;
  inset: 0;
  z-index: 36;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: dr-fade 150ms ease;
}

.dr-sheet {
  width: min(100%, 540px);
  max-height: 70dvh;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: #f3f6f6;
  border-radius: 24px 24px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: dr-rise 200ms var(--ease-out);
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 2;
  margin: 0 -14px;
  padding: 10px 14px 8px;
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

.dr-sheet-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.dr-sheet-head b {
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.dr-sheet-head small {
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dr-panel {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
  overflow: hidden;
}

.dr-list {
  display: flex;
  flex-direction: column;
}

.dr-rule {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 46px;
  padding: 10px 14px;
  text-align: left;
  color: var(--ink-primary);
}

.dr-rule:active {
  transform: none;
}

.dr-rule + .dr-rule::before {
  content: '';
  position: absolute;
  top: 0;
  left: 30px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.dr-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-muted);
  opacity: 0.45;
  flex: none;
}

.dr-dot.on {
  background: var(--ok-text);
  opacity: 1;
}

.dr-rule-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dr-rule-name.off {
  color: var(--ink-muted);
}

.dr-off-tag {
  font-size: 11.5px;
  color: var(--ink-muted);
  flex: none;
}

.dr-arrow {
  color: var(--ink-muted);
  opacity: 0.52;
  flex: none;
}

.dr-empty {
  margin: 0;
  padding: 18px 14px;
  text-align: center;
  font-size: 13px;
  color: var(--ink-muted);
}

.dr-sub-note {
  margin: 0;
  padding: 0 14px 12px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.dr-create-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 100%;
  height: 44px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-xs);
  color: var(--ok-text);
  font-size: 13.5px;
  font-weight: 600;
}

.dr-create-btn:active {
  transform: none;
}

@keyframes dr-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes dr-rise {
  from { transform: translateY(24px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
