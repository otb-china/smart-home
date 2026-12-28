<script lang="ts">
import {loadHaAutomation} from './automationApi'
import {allActions} from './automationOptions'
import type {HaAutomation} from './home'

type CachedRule = {entities: Set<string>, unsupported: boolean}
const ruleLinksCache = new Map<string, Promise<CachedRule>>()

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
}
</script>

<script setup lang="ts">
import {computed, inject, ref, watch, onBeforeUnmount} from 'vue'
import {Link2, ChevronDown, ChevronRight, Plus} from 'lucide-vue-next'
import {haAutomations, status, type cards} from './home'

const props = defineProps<{card: (typeof cards.value)[number]}>()
const navigate = inject<(cardId: string, rule?: HaAutomation) => void>('deviceRules')

const expanded = ref(false)
const loading = ref(false)
const loaded = ref(false)
const ids = ref<string[]>([])
const partial = ref(false)

const linked = computed(() => haAutomations.value.filter(r => ids.value.includes(r.id)))
const online = computed(() => status.value === '已连接')
const autoSig = computed(() => JSON.stringify(haAutomations.value.map(ruleCacheKey)))
const createLabel = computed(() => props.card.fryerEntityId ? '添加炸锅提醒' : '创建关联自动化')

let version = 0
onBeforeUnmount(() => version++)

watch(() => props.card.id, () => {
  expanded.value = false
})

watch([online, () => props.card.id, autoSig], async () => {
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
</script>

<template>
  <section v-if="navigate && !card.isLock" class="dr-wrap" :class="{open: expanded}">
    <button
      type="button"
      class="dr-trigger"
      :class="{has: loaded && linked.length > 0}"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <span class="dr-trigger-left">
        <Link2 :size="13" :stroke-width="2.1" aria-hidden="true"/>
        <span>自动化<template v-if="loaded"> ({{linked.length}})</template></span>
      </span>
      <ChevronDown :size="13" :stroke-width="2" class="dr-chevron" :class="{open: expanded}" aria-hidden="true"/>
    </button>

    <div v-if="expanded" class="dr-body">
      <p v-if="!online" class="dr-note">中枢未连接</p>
      <template v-else>
        <p v-if="loading && !loaded" class="dr-note">正在查找关联规则…</p>

        <template v-else>
          <div v-if="linked.length" class="dr-list">
            <button
              v-for="r in linked"
              :key="r.id"
              type="button"
              class="dr-rule"
              @click="navigate(card.id, r)"
            >
              <i class="dr-dot" :class="{on: r.enabled}" aria-hidden="true"></i>
              <span class="dr-rule-name" :class="{off: !r.enabled}">{{r.name}}</span>
              <small v-if="!r.enabled" class="dr-off-tag">已停用</small>
              <ChevronRight :size="13.5" :stroke-width="2" class="dr-arrow" aria-hidden="true"/>
            </button>
          </div>
          <p v-else class="dr-note">暂无关联自动化</p>
          <p v-if="partial" class="dr-note sub">部分高级规则未能完整核对</p>
        </template>

        <button type="button" class="dr-create" @click="navigate(card.id)">
          <Plus :size="14" :stroke-width="2.2" aria-hidden="true"/>
          <span>{{createLabel}}</span>
        </button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.dr-wrap {
  flex: none;
  border-radius: 14px;
  transition: background-color 180ms ease;
}

.dr-wrap.open {
  background: var(--surface-soft);
}

.dr-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
}

.dr-trigger:active {
  transform: none;
}

.dr-trigger.has {
  color: var(--ok-text);
  opacity: 1;
}

.dr-wrap.open .dr-trigger {
  justify-content: space-between;
  padding: 10px 12px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-primary);
  opacity: 1;
}

.dr-trigger-left {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dr-wrap.open .dr-trigger-left svg {
  color: var(--ok-text);
}

.dr-chevron {
  flex: none;
  transition: transform 180ms var(--ease-out);
}

.dr-chevron.open {
  transform: rotate(180deg);
}

.dr-body {
  border-top: 1px solid var(--border-subtle);
}

.dr-list {
  display: flex;
  flex-direction: column;
}

.dr-rule {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 8px 12px;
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
  left: 26px;
  right: 12px;
  height: 1px;
  background: var(--border-subtle);
}

.dr-dot {
  width: 5.5px;
  height: 5.5px;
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
  font-size: 13px;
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
  font-size: 11px;
  color: var(--ink-muted);
  flex: none;
}

.dr-arrow {
  color: var(--ink-muted);
  opacity: 0.5;
  flex: none;
}

.dr-note {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  color: var(--ink-muted);
}

.dr-note.sub {
  padding-top: 0;
  font-size: 11.5px;
}

.dr-create {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  height: 38px;
  border-top: 1px solid var(--border-subtle);
  color: var(--ok-text);
  font-size: 12.5px;
  font-weight: 600;
}

.dr-create:active {
  transform: none;
}
</style>
