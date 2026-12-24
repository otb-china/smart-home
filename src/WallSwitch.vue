<script setup lang="ts">
import {computed} from 'vue'
import {ArrowLeft,Lightbulb,Power,PowerOff,Radio,ChevronRight,History,LayoutGrid,Clock,MoreVertical} from 'lucide-vue-next'
import {busy,home,notice,status,setWallPower,toggle,type Rocker} from './home'

const props=defineProps<{card:{id:string,name:string,room:string,rockers:Rocker[]}}>()
defineEmits<{back:[],properties:[]}>()
const locked=computed(()=>!!busy.value || status.value!=='已连接')
function room(key:Rocker){return key.rocker?.room || props.card.room}
function description(key:Rocker){
  if(key.rocker?.mode==='无线开关') return '已转无线开关'
  if(key.value!=='on' && key.value!=='off') return key.display
  return key.toggle ? key.display : '模式待确认'
}
const links=[
  {icon:LayoutGrid,name:'智能场景',path:'/config/scene/dashboard'},
  {icon:Clock,name:'定时与延时开关',path:'/config/automation/dashboard'},
  {icon:History,name:'日志',path:'/logbook'}
]
</script>

<template>
  <div class="wall device-sheet-mask" role="dialog" aria-modal="true" :aria-label="card.name">
    <div class="wall-inner">
      <header class="bar">
        <button class="bar-btn" aria-label="返回" @click="$emit('back')">
          <ArrowLeft :size="22" :stroke-width="1.8"/>
        </button>
        <div class="bar-title">
          <b>{{card.name}}</b>
          <small>{{card.room}} · {{status}}</small>
        </div>
        <button class="bar-btn" aria-label="全部设备属性" @click="$emit('properties')">
          <MoreVertical :size="20" :stroke-width="1.9"/>
        </button>
      </header>

      <!-- Matte ceramic physical switch plate -->
      <div class="face-shell">
        <div class="face">
          <button
            v-for="key in card.rockers"
            :key="key.id"
            class="rocker"
            :class="{on:key.toggle && key.value==='on', wireless:key.rocker?.mode==='无线开关'}"
            :aria-pressed="key.toggle && key.value==='on'"
            :disabled="locked || !key.toggle"
            @click="toggle(key.id)"
          >
            <i class="led" aria-hidden="true"/>
            <span class="rocker-copy">
              <b>{{key.rocker!.label}}</b>
              <small>{{key.rocker?.mode==='无线开关' ? '无线' : room(key)}}</small>
            </span>
          </button>
        </div>
      </div>

      <p v-if="notice" role="status" class="wall-notice">{{notice}}</p>

      <!-- Rocker keys list -->
      <section class="card list">
        <button class="list-head" @click="$emit('properties')">
          <span>按键状态</span>
          <span class="head-more">全部属性 <ChevronRight :size="15"/></span>
        </button>
        <div class="key-rows">
          <div v-for="key in card.rockers" :key="key.id" class="key-row">
            <span
              class="key-icon"
              :class="{on:key.toggle && key.value==='on', wireless:key.rocker?.mode==='无线开关'}"
              aria-hidden="true"
            >
              <Radio v-if="key.rocker?.mode==='无线开关'" :size="18" :stroke-width="2"/>
              <Lightbulb v-else :size="19" :fill="key.toggle && key.value==='on'?'currentColor':'none'" :stroke-width="1.9"/>
            </span>
            <div class="key-info">
              <b>{{key.rocker!.label}}</b>
              <small>{{room(key)}} · <em :class="{wireless:key.rocker!.mode==='无线开关', on:key.toggle && key.value==='on'}">{{description(key)}}</em></small>
            </div>
            <button
              v-if="key.toggle"
              class="key-power"
              :class="{on:key.value==='on'}"
              :aria-label="key.rocker!.label+key.display"
              :aria-pressed="key.value==='on'"
              :disabled="locked"
              @click="toggle(key.id)"
            >
              <Power :size="18" :stroke-width="2.1"/>
            </button>
            <span v-else-if="key.rocker?.mode==='无线开关'" class="wireless-pill">无线</span>
          </div>
        </div>
      </section>

      <!-- All On / All Off -->
      <div class="batch">
        <button
          v-for="target in (['on','off'] as const)"
          :key="target"
          class="batch-card"
          :class="target"
          :disabled="locked || !card.rockers.some(k=>k.toggle && k.value!==target)"
          @click="setWallPower(card.id,target)"
        >
          <span class="batch-icon" :class="target" aria-hidden="true">
            <Power v-if="target==='on'" :size="18" :stroke-width="2.1"/>
            <PowerOff v-else :size="18" :stroke-width="2"/>
          </span>
          <span>{{target==='on'?'总开':'总关'}}</span>
        </button>
      </div>

      <!-- Grouped HA shortcut links -->
      <section class="card links-card">
        <a v-for="link in links" :key="link.path" class="link-row" :href="home+link.path" target="_blank" rel="noopener noreferrer">
          <span class="link-icon" aria-hidden="true"><component :is="link.icon" :size="18" :stroke-width="1.9"/></span>
          <div class="link-copy">
            <b>{{link.name}}</b>
            <small>在 Home Assistant 中查看</small>
          </div>
          <ChevronRight :size="17" class="link-arrow"/>
        </a>
      </section>
    </div>
  </div>
</template>

<style scoped>
.wall {
  position: fixed;
  inset: 0;
  z-index: 30;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #f2f3f5;
  color: #1a1a1a;
  scrollbar-width: none;
}

.wall::-webkit-scrollbar {
  display: none;
}

.wall-inner {
  max-width: 540px;
  margin: auto;
  padding: 0 12px calc(32px + env(safe-area-inset-bottom));
}

.bar {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 -12px;
  padding: calc(8px + env(safe-area-inset-top)) 4px 8px;
  background: rgba(242, 243, 245, 0.9);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.bar-btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: #1f1f1f;
  flex: none;
}

.bar-title {
  flex: 1;
  min-width: 0;
  text-align: center;
}

.bar-title b {
  display: block;
  font-size: 16.5px;
  font-weight: 600;
  color: #1a1a1a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

small {
  display: block;
  font-size: 12px;
  color: #8c8e94;
  font-weight: 400;
}

/* Matte Ceramic Physical Switch Panel */
.face-shell {
  width: min(82%, 312px);
  height: clamp(224px, 70vw, 304px);
  margin: 18px auto 22px;
  padding: 8px;
  border-radius: 24px;
  background: linear-gradient(160deg, #ffffff 0%, #eff1f4 100%);
  box-shadow:
    0 12px 32px rgba(15, 23, 42, 0.08),
    0 2px 6px rgba(15, 23, 42, 0.04),
    inset 0 1px 0 rgba(255, 255, 255, 0.95);
}

.face {
  display: flex;
  width: 100%;
  height: 100%;
  gap: 4px;
  padding: 4px;
  border-radius: 17px;
  background: #dfe3e8;
  box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.08);
}

.rocker {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 20px 6px 26px;
  border-radius: 13px;
  background: linear-gradient(180deg, #fafbfc 0%, #ffffff 74%, #f0f2f5 100%);
  box-shadow:
    0 4px 0 #d2d7de,
    0 6px 10px rgba(0, 0, 0, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  color: #2c333d;
  opacity: 1;
  transition: transform 140ms var(--ease-out), box-shadow 160ms ease, background 160ms ease;
}

.rocker:disabled {
  opacity: 1;
}

.rocker.on {
  background: linear-gradient(180deg, #eff2f6 0%, #f9fafb 35%, #ffffff 100%);
  box-shadow:
    inset 0 3px 6px rgba(15, 23, 42, 0.06),
    0 1px 0 #d5dae0;
  transform: translateY(2px);
}

.rocker.wireless {
  color: #6b7684;
}

.led {
  display: block;
  width: 20px;
  height: 3.5px;
  border-radius: 999px;
  background: #d8dde3;
  transition: background-color 200ms ease, box-shadow 200ms ease;
}

.rocker.on .led {
  background: #3b82f6;
  box-shadow: 0 0 10px rgba(59, 130, 246, 0.65);
}

.rocker-copy {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  max-width: 100%;
}

.rocker-copy b {
  font-size: 14px;
  font-weight: 600;
  color: #1f242c;
}

.rocker-copy small {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.wall-notice {
  margin: 0 0 10px;
  padding: 10px 14px;
  border-radius: 14px;
  background: #ffffff;
  color: #4b5563;
  font-size: 13px;
}

/* Cards */
.card {
  background: #ffffff;
  border-radius: 20px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
  overflow: hidden;
}

.list {
  padding: 14px 16px 6px;
}

.list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
  color: #1a1a1a;
}

.head-more {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 12.5px;
  font-weight: 500;
  color: #8c8e94;
}

.key-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid #f0f2f4;
}

.key-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: #f2f4f6;
  color: #6b7280;
  flex: none;
  transition: background-color 180ms ease, color 180ms ease;
}

.key-icon.on {
  background: #e8f1fe;
  color: #3b82f6;
}

.key-icon.wireless {
  background: #f1f5fa;
  color: #5a8de4;
}

.key-info {
  flex: 1;
  min-width: 0;
}

.key-info b {
  display: block;
  font-size: 15px;
  font-weight: 600;
  color: #1a1a1a;
}

.key-info small {
  margin-top: 2px;
}

em {
  font-style: normal;
}

em.on {
  color: #2f74de;
  font-weight: 500;
}

em.wireless {
  color: #3b82f6;
}

.key-power {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: #e8eaee;
  color: #2c333d;
  flex: none;
}

.key-power.on {
  background: #3b82f6;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(59, 130, 246, 0.28);
}

.wireless-pill {
  font-size: 12px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 999px;
  background: #eef4fe;
  color: #3b82f6;
  flex: none;
}

/* Batch All On / All Off */
.batch {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin: 10px 0;
}

.batch-card {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 13px 15px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
  font-size: 15px;
  font-weight: 600;
  color: #1a1a1a;
}

.batch-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  flex: none;
}

.batch-icon.on {
  background: #e8f1fe;
  color: #3b82f6;
}

.batch-icon.off {
  background: #f2f4f6;
  color: #5c6570;
}

/* Grouped HA links card */
.links-card {
  padding: 0 16px;
}

.link-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 0;
  color: #1a1a1a;
  text-decoration: none;
}

.link-row:hover {
  text-decoration: none;
}

.link-row + .link-row {
  border-top: 1px solid #f0f2f4;
}

.link-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: #f2f4f6;
  color: #4f5b67;
  flex: none;
}

.link-copy {
  flex: 1;
  min-width: 0;
}

.link-copy b {
  display: block;
  font-size: 14.5px;
  font-weight: 600;
}

.link-copy small {
  margin-top: 2px;
}

.link-arrow {
  color: #a0a8b0;
  flex: none;
}
</style>
