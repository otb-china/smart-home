<script setup lang="ts">
import {computed} from 'vue'
import {AlertTriangle,ChevronLeft,Thermometer,WifiOff,Zap,CloudSun} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'

export interface AggregateOption {
  id:string
  name:string
  kind:'weather'|'env'|'lighting'|'switches'|'presence'|'plugs'|'energy'|'issues'|'offline'
  count:number
  unit:string
  subtitle?:string
  visible:boolean
}

const props=defineProps<{
  aggregates:AggregateOption[]
  disabled?:boolean
}>()

const emit=defineEmits<{
  back:[]
  toggle:[id:string, visible:boolean]
  restoreAll:[]
}>()

const hiddenCount=computed(()=>props.aggregates.filter(a=>!a.visible).length)

const SECTION_DEFS: {key:string, title:string, kinds:AggregateOption['kind'][]}[] = [
  {key:'overview', title:'环境与能源', kinds:['env','weather','energy']},
  {key:'devices', title:'设备聚合', kinds:['lighting','switches','plugs','presence']},
  {key:'health', title:'状态巡检', kinds:['issues','offline']}
]

const sections=computed(()=>
  SECTION_DEFS
    .map(sec=>{
      const items=sec.kinds
        .map(kind=>props.aggregates.find(a=>a.kind===kind))
        .filter((a): a is AggregateOption => !!a)
      return {
        key:sec.key,
        title:sec.title,
        items,
        shown:items.filter(a=>a.visible).length
      }
    })
    .filter(sec=>sec.items.length>0)
)
</script>

<template>
  <div class="manager">
    <div class="head-bar">
      <button type="button" class="back-icon" aria-label="返回我的" @click="emit('back')">
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>首页</h2>
      <button
        v-if="hiddenCount>0"
        type="button"
        class="head-action"
        :disabled="disabled"
        @click="emit('restoreAll')"
      >
        全部开启
      </button>
    </div>

    <div v-for="sec in sections" :key="sec.key" class="display-section">
      <div class="sec-head">
        <h3>{{sec.title}}</h3>
        <small>{{sec.shown}} / {{sec.items.length}}</small>
      </div>
      <section class="list-card">
        <div
          v-for="agg in sec.items"
          :key="agg.id"
          class="toggle-row"
          :class="{off:!agg.visible, empty:agg.count===0}"
        >
          <span class="item-icon" :class="[agg.kind,{off:!agg.visible}]" aria-hidden="true">
            <AlertTriangle v-if="agg.kind==='issues'" :size="19" class="env-svg"/>
            <WifiOff v-else-if="agg.kind==='offline'" :size="18" class="env-svg"/>
            <CloudSun v-else-if="agg.kind==='weather'" :size="19" :stroke-width="2" class="env-svg"/>
            <Thermometer v-else-if="agg.kind==='env'" :size="19" :stroke-width="2" class="env-svg"/>
            <Zap v-else-if="agg.kind==='energy'" :size="18" :stroke-width="2.1" class="env-svg"/>
            <svg v-else-if="agg.kind==='lighting'" viewBox="0 0 40 40" fill="none" class="agg-svg">
              <path d="M20 5v5" stroke="#6f6659" stroke-width="1.8" stroke-linecap="round"/>
              <path d="M9 26.5C9 18.5 13.8 11.5 20 11.5s11 7 11 15H9Z" fill="#40484d"/>
              <ellipse cx="20" cy="27" rx="10.5" ry="2.6" :fill="agg.visible ? '#ffcf5c' : '#d8dce0'"/>
            </svg>
            <span v-else-if="agg.kind==='switches'" class="mini-plate">
              <span class="mp-key"><i/></span>
              <span class="mp-key"><i/></span>
              <span class="mp-key"><i/></span>
            </span>
            <DeviceGlyph v-else-if="agg.kind==='presence'" kind="presence" :active="agg.visible"/>
            <DeviceGlyph v-else kind="plug" :active="agg.visible"/>
          </span>
          <span class="item-copy">
            <b>{{agg.name}}</b>
            <small>{{agg.subtitle ?? (agg.count>0 ? agg.count+' '+agg.unit : '当前暂无设备')}}</small>
          </span>
          <input
            class="switch-input"
            type="checkbox"
            role="switch"
            :checked="agg.visible"
            :disabled="disabled"
            :aria-label="'在首页展示'+agg.name"
            @change="emit('toggle',agg.id,!agg.visible)"
          >
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.manager {
  margin: 0 auto;
  max-width: 640px;
  overflow-wrap: anywhere;
}

.head-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 calc(-1 * var(--shell-x)) 6px;
  padding: calc(14px + env(safe-area-inset-top)) var(--shell-x) 10px;
  background: rgba(237, 242, 242, 0.88);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.back-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ink-primary);
  flex: none;
}

.head-bar h2 {
  margin: 0;
  flex: 1;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.head-action {
  padding: 6px 13px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.78);
  color: var(--teal-700);
  font-size: 12.5px;
  font-weight: 600;
  flex: none;
}

.display-section {
  margin-bottom: 14px;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 4px 8px;
}

.sec-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.sec-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.list-card {
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.toggle-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  transition: opacity var(--t-fast) ease;
}

.toggle-row + .toggle-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 64px;
  right: 16px;
  height: 1px;
  background: rgba(20, 56, 60, 0.065);
}

.toggle-row.off {
  opacity: 0.78;
}

.toggle-row.empty {
  opacity: 0.56;
}

.item-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 3px;
  border-radius: 11px;
  background: linear-gradient(145deg, #ecf5f3, #dcedea);
  flex: none;
}

.item-icon.weather,
.item-icon.env,
.item-icon.energy {
  background: linear-gradient(145deg, #edf7f5, #d8eee9);
  color: var(--teal-700);
}

.item-icon.issues {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.item-icon.offline {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.item-icon.lighting {
  background: linear-gradient(145deg, #fdf5e3, #f6e7c6);
}

.item-icon.plugs {
  background: linear-gradient(145deg, #ecf4f9, #dcebf4);
}

.item-icon.switches {
  padding: 0;
  background: transparent;
}

.item-icon.off {
  filter: grayscale(0.4);
  opacity: 0.75;
}

.agg-svg {
  width: 100%;
  height: 100%;
  display: block;
}

.mini-plate {
  display: flex;
  gap: 1.5px;
  width: 34px;
  height: 34px;
  padding: 3px;
  border-radius: 9px;
  background: #e7eaee;
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.05);
}

.mp-key {
  flex: 1;
  display: flex;
  justify-content: center;
  padding-top: 4px;
  border-radius: 4px;
  background: linear-gradient(180deg, #ffffff 0%, #f3f5f7 100%);
  box-shadow: 0 1px 1px rgba(0, 0, 0, 0.08);
}

.mp-key i {
  display: block;
  width: 4px;
  height: 2px;
  border-radius: 2px;
  background: #cfd5dc;
}

.item-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.switch-input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 42px;
  height: 24px;
  margin: 0;
  flex: none;
  border-radius: var(--radius-pill);
  background: #d5e0e0;
  cursor: pointer;
  transition: background-color var(--t-fast) ease;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  transition: transform var(--t-base) var(--ease-out);
}

.switch-input:checked {
  background: var(--teal-700);
}

.switch-input:checked::after {
  transform: translateX(18px);
}

.switch-input:disabled {
  opacity: 0.48;
  cursor: default;
}
</style>
