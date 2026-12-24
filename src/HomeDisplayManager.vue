<script setup lang="ts">
import {computed,type Component} from 'vue'
import {ChevronLeft,Lightbulb,ToggleRight,Radar,PlugZap,RotateCcw} from 'lucide-vue-next'

export interface AggregateOption {
  id:string
  name:string
  kind:'lighting'|'switches'|'presence'|'plugs'
  count:number
  unit:string
  visible:boolean
}

export interface DeviceDisplayOption {
  id:string
  name:string
  room:string
  brand:string
  icon:Component
  visible:boolean
}

const props=defineProps<{
  aggregates:AggregateOption[]
  devices:DeviceDisplayOption[]
  disabled?:boolean
}>()

const emit=defineEmits<{
  back:[]
  toggle:[id:string, visible:boolean]
  restoreAll:[]
}>()

const hiddenAggCount=computed(()=>props.aggregates.filter(a=>!a.visible).length)
const hiddenDeviceCount=computed(()=>props.devices.filter(d=>!d.visible).length)
const totalHidden=computed(()=>hiddenAggCount.value+hiddenDeviceCount.value)

const orderedDevices=computed(()=>[...props.devices].sort((a,b)=>Number(a.visible)-Number(b.visible)))
</script>

<template>
  <div class="manager">
    <div class="nav-row">
      <button class="back-btn" @click="emit('back')">
        <ChevronLeft :size="18"/>返回我的
      </button>
    </div>

    <div class="title-row">
      <h2>首页展示</h2>
      <button
        v-if="totalHidden>0"
        class="btn-secondary restore-btn"
        :disabled="disabled"
        @click="emit('restoreAll')"
      >
        <RotateCcw :size="14"/>全部显示
      </button>
    </div>
    <p class="subtitle">自定义全屋首页展示哪些聚合卡片与设备。移出或关闭的项仍完整保留在各自房间中，设置随 HA 账号同步。</p>

    <!-- Aggregate cards toggles -->
    <section class="panel-card">
      <div class="section-head">
        <h3>聚合卡片</h3>
        <span class="count-pill" :class="{muted:hiddenAggCount>0}">
          {{hiddenAggCount ? '已隐藏 '+hiddenAggCount+' 项' : '全部开启'}}
        </span>
      </div>
      <div class="item-list">
        <label
          v-for="agg in aggregates"
          :key="agg.id"
          class="toggle-row"
          :class="{off:!agg.visible, empty:agg.count===0}"
        >
          <span class="item-icon" :class="[agg.kind,{off:!agg.visible}]" aria-hidden="true">
            <Lightbulb v-if="agg.kind==='lighting'" :size="18" :stroke-width="2"/>
            <ToggleRight v-else-if="agg.kind==='switches'" :size="18" :stroke-width="2"/>
            <Radar v-else-if="agg.kind==='presence'" :size="18" :stroke-width="2"/>
            <PlugZap v-else :size="18" :stroke-width="2"/>
          </span>
          <span class="item-copy">
            <b>{{agg.name}}</b>
            <small>{{agg.count>0 ? agg.count+' '+agg.unit : '当前暂无设备'}}</small>
          </span>
          <input
            class="switch-input"
            type="checkbox"
            :checked="agg.visible"
            :disabled="disabled"
            :aria-label="'在首页展示'+agg.name"
            @change="emit('toggle',agg.id,!agg.visible)"
          >
        </label>
      </div>
    </section>

    <!-- Individual home devices toggles -->
    <section class="panel-card">
      <div class="section-head">
        <h3>首页设备</h3>
        <span class="count-pill" :class="{muted:hiddenDeviceCount>0}">
          {{!devices.length ? '暂无设备' : hiddenDeviceCount ? '已移出 '+hiddenDeviceCount+' / '+devices.length : '全部展示 · '+devices.length+' 台'}}
        </span>
      </div>
      <p class="hint">在全屋首页长按任意卡片也可快速批量移出首页；已移出的设备会置顶显示在此处，方便随时恢复。</p>

      <div v-if="!devices.length" class="empty-tip">
        当前没有独立的非聚合设备，各房间仍可查看全部设备。
      </div>
      <div v-else class="item-list">
        <label
          v-for="d in orderedDevices"
          :key="d.id"
          class="toggle-row"
          :class="{off:!d.visible}"
        >
          <span class="item-icon device" :class="{off:!d.visible}" aria-hidden="true">
            <component :is="d.icon" :size="18" :stroke-width="1.95"/>
          </span>
          <span class="item-copy">
            <span class="name-line">
              <b>{{d.name}}</b>
              <em v-if="!d.visible" class="hidden-tag">已移出</em>
            </span>
            <small>{{d.room}} · {{d.brand}}</small>
          </span>
          <input
            class="switch-input"
            type="checkbox"
            :checked="d.visible"
            :disabled="disabled"
            :aria-label="'在首页展示'+d.name"
            @change="emit('toggle',d.id,!d.visible)"
          >
        </label>
      </div>
    </section>
  </div>
</template>

<style scoped>
.manager {
  margin: 12px auto 0;
  max-width: 680px;
  overflow-wrap: anywhere;
}

.nav-row {
  margin-bottom: 14px;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 8px 14px 8px 10px;
  border-radius: var(--radius-pill);
  background: var(--surface-glass);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-xs);
  color: var(--ink-primary);
  font-size: 14px;
  font-weight: 600;
}

.title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.restore-btn {
  padding: 7px 13px;
  font-size: 13px;
  flex-shrink: 0;
}

.subtitle {
  margin: 0 0 14px;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.panel-card {
  padding: 16px;
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  margin-bottom: 12px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}

.section-head h3 {
  margin: 0;
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.count-pill {
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--teal-100);
  color: var(--teal-700);
  white-space: nowrap;
}

.count-pill.muted {
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.hint {
  margin: 0 0 12px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.empty-tip {
  padding: 18px 12px;
  border-radius: 14px;
  background: var(--surface-soft);
  text-align: center;
  font-size: 13px;
  color: var(--ink-muted);
}

.item-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 12px;
  border-radius: 15px;
  background: var(--surface-soft);
  cursor: pointer;
  transition: background-color 160ms ease, opacity 160ms ease;
}

.toggle-row.off {
  background: #f6f7f8;
}

.toggle-row.empty {
  opacity: 0.72;
}

.item-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  flex: none;
  background: #ffffff;
  color: var(--ink-secondary);
  transition: background-color 180ms ease, color 180ms ease;
}

.item-icon.lighting {
  background: #fff6dc;
  color: #c8840c;
}

.item-icon.switches {
  background: #e8f1fe;
  color: #2f74de;
}

.item-icon.presence,
.item-icon.plugs {
  background: #e2f5f0;
  color: #0b846d;
}

.item-icon.device {
  background: #ffffff;
  color: var(--teal-700);
}

.item-icon.off {
  background: #ebeeef;
  color: #8f9ba0;
}

.item-copy {
  flex: 1;
  min-width: 0;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.item-copy b {
  display: block;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.toggle-row.off .item-copy b {
  color: var(--ink-secondary);
}

.hidden-tag {
  flex: none;
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  background: #e6ebed;
  color: #637378;
}

.item-copy small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Modern toggle switch */
.switch-input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 44px;
  height: 26px;
  margin: 0;
  border-radius: var(--radius-pill);
  background: #d5e0e0;
  cursor: pointer;
  flex: none;
  transition: background-color var(--t-fast) ease;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
  transition: transform var(--t-base) var(--ease-out);
}

.switch-input:checked {
  background: var(--teal-600);
}

.switch-input:checked::after {
  transform: translateX(18px);
}

.switch-input:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
