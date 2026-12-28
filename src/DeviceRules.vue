<script setup lang="ts">
import {computed, inject, ref, watch, onBeforeUnmount} from 'vue'
import {Sparkles, ChevronDown, ChevronRight, Plus} from 'lucide-vue-next'
import {haAutomations, status, type HaAutomation, type cards} from './home'
import {loadHaAutomation} from './automationApi'
import {allActions} from './automationOptions'

const props = defineProps<{card: (typeof cards.value)[number]}>()
const navigate = inject<(cardId: string, rule?: HaAutomation) => void>('deviceRules')

const expanded = ref(false)
const loading = ref(false)
const loaded = ref(false)
const ids = ref<string[]>([])
const partial = ref(false)

const linked = computed(() => haAutomations.value.filter(r => ids.value.includes(r.id)))
const online = computed(() => status.value === '已连接')
const autoSig = computed(() => JSON.stringify(haAutomations.value.map(a => [a.id, a.configId, a.name])))
const createLabel = computed(() => props.card.fryerEntityId ? '添加炸锅提醒' : '以此设备创建自动化')

let version = 0
let lastFetchedKey = ''
onBeforeUnmount(() => version++)

watch(() => props.card.id, () => {
  version++
  expanded.value = false
  loading.value = false
  loaded.value = false
  ids.value = []
  partial.value = false
  lastFetchedKey = ''
})

watch([expanded, online, () => props.card.id, autoSig], async () => {
  if (!expanded.value) return
  if (!online.value) {
    loading.value = false
    return
  }
  const fetchKey = `${props.card.id}|${autoSig.value}`
  if (loaded.value && lastFetchedKey === fetchKey) return

  const key = ++version
  loading.value = true
  partial.value = false
  const found: string[] = []
  const entities = new Set(props.card.items.map(i => i.id))
  const queue = [...haAutomations.value]

  async function read() {
    while (key === version && queue.length) {
      const r = queue.shift()!
      try {
        const {draft: d, unsupported} = await loadHaAutomation(r.id, r.configId, r.name, id => id)
        if (key !== version) return
        if (unsupported) partial.value = true
        if (
          d.triggers.some(t => 'entityId' in t && entities.has(t.entityId)) ||
          (d.window.lux && entities.has(d.window.lux.id)) ||
          allActions(d).some(a => 'entityId' in a ? entities.has(a.entityId) : 'entityIds' in a && a.entityIds.some(id => entities.has(id)))
        ) {
          found.push(r.id)
        }
      } catch {
        if (key === version) partial.value = true
      }
    }
  }

  await Promise.all([read(), read(), read()])
  if (key === version) {
    ids.value = found
    loaded.value = true
    lastFetchedKey = fetchKey
    loading.value = false
  }
})
</script>

<template>
  <section v-if="navigate && !card.isLock" class="dr-card">
    <button
      type="button"
      class="dr-head"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <span class="dr-icon" aria-hidden="true">
        <Sparkles :size="14" :stroke-width="2"/>
      </span>
      <span class="dr-title">关联自动化</span>
      <small v-if="loaded && !loading" class="dr-count">
        {{linked.length ? `${linked.length} 条` : '暂无'}}
      </small>
      <ChevronDown :size="15" :stroke-width="2" class="dr-chevron" :class="{open: expanded}" aria-hidden="true"/>
    </button>

    <div v-if="expanded" class="dr-body">
      <p v-if="!online" class="dr-note">中枢未连接</p>
      <template v-else>
        <p v-if="loading && !linked.length" class="dr-note">正在查找关联规则…</p>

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
              <ChevronRight :size="14" :stroke-width="2" class="dr-arrow" aria-hidden="true"/>
            </button>
          </div>
          <p v-else class="dr-note">暂无关联自动化</p>
          <p v-if="partial" class="dr-note sub">部分高级规则未能完整核对</p>
        </template>

        <button type="button" class="dr-create" @click="navigate(card.id)">
          <Plus :size="14.5" :stroke-width="2.2" aria-hidden="true"/>
          <span>{{createLabel}}</span>
        </button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.dr-card {
  flex: none;
  border-radius: 16px;
  background: var(--surface-soft);
  overflow: hidden;
}

.dr-head {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 11px 14px;
  text-align: left;
  color: var(--ink-primary);
}

.dr-head:active {
  transform: none;
}

.dr-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: var(--ok-bg);
  color: var(--ok-text);
  flex: none;
}

.dr-title {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.dr-count {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.dr-chevron {
  color: var(--ink-muted);
  opacity: 0.65;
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
  gap: 9px;
  width: 100%;
  min-height: 44px;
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
  font-size: 13.5px;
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

.dr-note {
  margin: 0;
  padding: 11px 14px;
  font-size: 12.5px;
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
  gap: 5px;
  width: 100%;
  height: 42px;
  border-top: 1px solid var(--border-subtle);
  color: var(--ok-text);
  font-size: 13px;
  font-weight: 600;
}

.dr-create:active {
  transform: none;
}
</style>
