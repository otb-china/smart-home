<script setup lang="ts">
import {computed, ref} from 'vue'
import {ChevronDown, Search} from 'lucide-vue-next'
import {shortEntityLabel} from '../entityQuirks'
import {developerMode} from '../devMode'

const props = withDefaults(defineProps<{
  items: readonly {id: string; name: string; display: string; eventDetails?: string}[]
  cardName: string
  cardRoom?: string
  searchThreshold?: number
  alwaysSearch?: boolean
}>(), {
  cardRoom: '',
  searchThreshold: 8,
  alwaysSearch: false
})

const query = ref('')

function labelOf(name: string) {
  return shortEntityLabel(name, props.cardName, props.cardRoom)
}

const showSearch = computed(() => props.alwaysSearch || props.items.length > props.searchThreshold)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return props.items
  return props.items.filter(i =>
    i.name.toLowerCase().includes(q) ||
    i.display.toLowerCase().includes(q) ||
    (i.eventDetails && i.eventDetails.toLowerCase().includes(q))
  )
})
</script>

<template>
  <details v-if="developerMode" class="all-entities">
    <summary>全部状态 ({{items.length}})<ChevronDown :size="13" aria-hidden="true"/></summary>
    <label v-if="showSearch" class="entity-search" data-no-sheet-dismiss>
      <Search :size="14" aria-hidden="true"/>
      <input v-model="query" type="search" placeholder="筛选属性名称或状态">
    </label>
    <div class="raw-list">
      <div v-for="i in filtered" :key="i.id" class="raw-row">
        <span class="raw-copy">
          <span class="raw-name">{{labelOf(i.name)}}</span>
          <small v-if="i.eventDetails" class="raw-sub">{{i.eventDetails}}</small>
        </span>
        <b class="raw-val">{{i.display}}</b>
      </div>
    </div>
  </details>
</template>

<style scoped>
.all-entities {
  flex: none;
  margin-top: 2px;
}

.all-entities summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 10px 0 4px;
  font-size: 12px;
  color: var(--ink-muted);
  cursor: pointer;
}

.all-entities summary::-webkit-details-marker {
  display: none;
}

.all-entities[open] summary svg {
  transform: rotate(180deg);
}

.all-entities summary svg {
  transition: transform 180ms ease;
}

.entity-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  margin-top: 8px;
  padding: 0 12px;
  border-radius: 12px;
  background: var(--surface-soft);
  color: var(--ink-muted);
}

.entity-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  font-size: 13px;
  color: var(--ink-primary);
  outline: none;
}

.raw-list {
  margin-top: 8px;
  border-radius: 14px;
  background: var(--surface-soft);
  padding: 2px 12px;
}

.raw-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 0;
  font-size: 12px;
}

.raw-row + .raw-row {
  border-top: 1px solid var(--border-subtle);
}

.raw-copy {
  flex: 1;
  min-width: 0;
}

.raw-name {
  display: block;
  color: var(--ink-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.raw-sub {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.raw-val {
  color: var(--ink-primary);
  font-weight: 600;
  flex: none;
  max-width: 48%;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
</style>
