<script setup lang="ts">
import {computed,nextTick,ref,watch} from 'vue'
import {ArrowLeft,ChevronRight,Power} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import OverviewCard from './OverviewCard.vue'
import {SWITCHES_CARD_ID,type Size} from './cardLayout'
import {busy,status,statesLoaded,statesVisible,setWallGroupPower,toggle,type Rocker} from './home'

type Wall={id:string,name:string,room:string,roomKey:string,rockers:Rocker[]}
export type WirelessSwitch={
  id:string
  name:string
  room:string
  battery?:string
  lowBattery?:boolean
  details:string
}

const props=defineProps<{
  cards:Wall[]
  wireless:WirelessSwitch[]
  rooms:Map<string,string>
  detailOpen:boolean
  cardSize:Size
  cardEditing:boolean
  cardSelected:boolean
}>()
const emit=defineEmits<{
  detail:[id:string]
  edit:[]
  select:[]
  resize:[]
  drag:[event:PointerEvent,resize:boolean,el:HTMLElement]
}>()
const opened=defineModel<boolean>('opened',{required:true})
const locked=computed(()=>!!busy.value || status.value!=='已连接')
const panel=ref<HTMLElement>()
const compact=ref(false)
watch(opened,()=>{compact.value=false})
const sections=new Map<string,Element>()
const WIRELESS_SECTION='__wireless__'
function setSection(id:string,el:unknown){
  if(el instanceof Element) sections.set(id,el)
  else sections.delete(id)
}
function jump(id:string){sections.get(id)?.scrollIntoView({block:'start',behavior:'smooth'})}
function open(roomId?:string){
  opened.value=true
  if(roomId) nextTick(()=>sections.get(roomId)?.scrollIntoView({block:'start'}))
}
function keyName(key:Rocker){
  return key.rocker?.title || key.rocker!.label
}
function describe(key:Rocker){
  const pos=key.rocker?.title && key.rocker.label!=='按键' ? key.rocker.label+' · ' : ''
  if(key.rocker?.mode==='无线开关') return pos ? pos+'无线' : '无线开关'
  if(!key.toggle) return pos+(['on','off'].includes(key.value)?'模式未知':key.display)
  return pos+key.display
}
function group(cards:Wall[],id:string,name:string){
  const keys=cards.flatMap(c=>c.rockers).filter(k=>k.rocker?.mode!=='无线开关')
  const available=keys.filter(k=>k.toggle)
  const on=available.filter(k=>k.value==='on').length
  const unknown=keys.length-available.length
  const syncingStates=!statesLoaded.value && (status.value==='连接中' || status.value==='重连中' || status.value==='已连接')
  const summary=syncingStates ? '同步状态中…' : !statesVisible.value?status.value:[
    on?on+' 个按键开启':available.length?(unknown?'可控按键已关闭':'全部关闭'):keys.length?'':'全部为无线按键',
    unknown?unknown+' 个状态未知':''
  ].filter(Boolean).join(' · ')
  const names=[...props.rooms.values()]
  const suffix=name.replace(/^\S+\s+/,'')
  const label=names.some(n=>n!==name && (n===suffix || n.endsWith(' '+suffix)))?name:suffix
  return {id,name,label,cards,summary,active:on>0,disabled:locked.value || !available.length}
}
const all=computed(()=>{
  const base=group(props.cards,'','全屋')
  if(!props.cards.length && props.wireless.length){
    return {...base,summary:props.wireless.length+' 个无线开关 · 只读'}
  }
  return base
})
const groups=computed(()=>{
  const map=new Map<string,Wall[]>()
  for(const card of props.cards){
    const list=map.get(card.roomKey) ?? []
    list.push(card)
    map.set(card.roomKey,list)
  }
  return Array.from(map,([id,list])=>group(list,id,props.rooms.get(id) ?? list[0]!.room))
})
const lowBatteryCount=computed(()=>props.wireless.filter(w=>w.lowBattery).length)
const wirelessSummary=computed(()=>[
  props.wireless.length+' 台 · 只读',
  lowBatteryCount.value ? lowBatteryCount.value+' 台低电量' : ''
].filter(Boolean).join(' · '))
const showAnchor=computed(()=>groups.value.length + (props.wireless.length ? 1 : 0) > 1)
function power(id:string){
  const g=id?groups.value.find(g=>g.id===id):all.value
  if(!g || g.disabled || props.cardEditing) return
  void setWallGroupPower(g.cards.map(c=>c.id),g.active?'off':'on')
}
</script>

<template>
  <OverviewCard :id="SWITCHES_CARD_ID" title="开关" switches :active="all.active"
    :summary="all.summary" :disabled="all.disabled" :groups="groups"
    :card-size="cardSize" :card-editing="cardEditing" :card-selected="cardSelected"
    @open="open" @power="power" @edit="emit('edit')" @select="emit('select')"
    @resize="emit('resize')" @drag="(event,resize,el)=>emit('drag',event,resize,el)"/>

  <Teleport to="body">
    <section
      v-if="opened"
      ref="panel"
      :inert="detailOpen"
      class="switch-panel device-sheet-mask"
      role="dialog"
      aria-modal="true"
      aria-label="全屋开关"
      @scroll="compact=!!panel && panel.scrollTop>46"
    >
      <div class="content">
        <header class="top">
          <button class="nav-icon" aria-label="返回首页" @click="opened=false">
            <ArrowLeft :size="22" :stroke-width="1.8"/>
          </button>
          <b v-if="compact" class="top-title">开关</b>
          <span class="nav-spacer" aria-hidden="true"></span>
        </header>

        <div class="title-row">
          <div>
            <h1>开关</h1>
            <small :class="{lit:all.active}">{{all.summary}}</small>
          </div>
          <button
            v-if="cards.length"
            class="power master-power"
            :class="{on:all.active}"
            :disabled="all.disabled"
            :aria-label="all.active?'关闭全屋开关':'开启全屋开关'"
            @click="power('')"
          >
            <Power :size="20" :stroke-width="2.1"/>
          </button>
        </div>

        <div v-if="showAnchor" class="anchor">
          <div class="strip">
            <button v-for="g in groups" :key="g.id" class="anchor-pill" :class="{bright:g.active}" @click="jump(g.id)">
              {{g.label}}
            </button>
            <button v-if="wireless.length" class="anchor-pill" :class="{warn:lowBatteryCount>0}" @click="jump(WIRELESS_SECTION)">
              无线开关
            </button>
          </div>
        </div>

        <article v-for="g in groups" :key="g.id" class="zone" :ref="el=>setSection(g.id,el)">
          <div class="room-head">
            <div>
              <b>{{g.label}}</b>
              <small :class="{lit:g.active}">{{g.summary}}</small>
            </div>
            <button
              class="power room-power"
              :class="{on:g.active}"
              :disabled="g.disabled"
              :aria-label="(g.active?'关闭':'开启')+g.name+'开关'"
              @click="power(g.id)"
            >
              <Power :size="17" :stroke-width="2.1"/>
            </button>
          </div>

          <div class="switch-list">
            <div v-for="card in g.cards" :key="card.id" class="switch-card" :class="{lit:card.rockers.some(k=>k.toggle && k.value==='on')}">
              <button class="switch-head" @click="emit('detail',card.id)">
                <span class="mini-plate" aria-hidden="true">
                  <span v-for="k in card.rockers" :key="k.id" class="mini-key" :class="{on:k.toggle && k.value==='on'}"><i/></span>
                </span>
                <span class="switch-name">{{card.name}}</span>
                <ChevronRight :size="17" class="switch-arrow"/>
              </button>

              <div class="keys">
                <button
                  v-for="k in card.rockers"
                  :key="k.id"
                  class="key-btn"
                  :disabled="locked || !k.toggle"
                  :class="{on:k.toggle && k.value==='on', wireless:k.rocker?.mode==='无线开关'}"
                  :aria-pressed="k.toggle && k.value==='on'"
                  @click="toggle(k.id)"
                >
                  <span class="key-top">
                    <Power :size="15" :stroke-width="2.2" class="key-pwr"/>
                    <span class="key-label">{{keyName(k)}}</span>
                  </span>
                  <small class="key-state">{{describe(k)}}</small>
                </button>
              </div>
            </div>
          </div>
        </article>

        <!-- Read-only Wireless Switches Section -->
        <article v-if="wireless.length" class="zone wireless-zone" :ref="el=>setSection(WIRELESS_SECTION,el)">
          <div class="room-head">
            <div>
              <b>无线开关</b>
              <small :class="{warn:lowBatteryCount>0}">{{wirelessSummary}}</small>
            </div>
          </div>

          <div class="wireless-card">
            <button
              v-for="w in wireless"
              :key="w.id"
              class="wireless-row"
              @click="emit('detail',w.id)"
            >
              <span class="wireless-icon" :class="{low:w.lowBattery}" aria-hidden="true">
                <DeviceGlyph kind="wireless_switch"/>
              </span>
              <span class="wireless-copy">
                <b>{{w.name}}</b>
                <small>{{w.details}}</small>
              </span>
              <span v-if="w.battery" class="battery-pill" :class="{low:w.lowBattery}">
                {{w.lowBattery ? '低电量 '+w.battery : w.battery}}
              </span>
              <ChevronRight :size="16" class="switch-arrow"/>
            </button>
          </div>
        </article>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.switch-panel {
  --safe: env(safe-area-inset-top, 0px);
  position: fixed;
  inset: 0;
  z-index: 15;
  overflow-y: auto;
  overscroll-behavior: contain;
  background-color: var(--bg-top);
  background-image: var(--apple-wallpaper);
  background-attachment: fixed;
  color: var(--ink-primary);
  scrollbar-width: none;
}

.switch-panel::-webkit-scrollbar {
  display: none;
}

.content {
  max-width: 720px;
  margin: auto;
  padding: 0 12px calc(44px + env(safe-area-inset-bottom));
}

.top,
.anchor {
  position: sticky;
  margin: 0 -12px;
  background: rgba(207, 226, 232, 0.78);
  backdrop-filter: blur(24px) saturate(175%);
  -webkit-backdrop-filter: blur(24px) saturate(175%);
}

.top {
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: calc(48px + var(--safe));
  padding: var(--safe) 4px 0;
}

.nav-icon,
.nav-spacer {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: var(--ink-primary);
}

.top-title {
  font-size: 17px;
  font-weight: 600;
  color: var(--ink-primary);
}

.title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 4px 14px;
}

.title-row h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.2;
  color: var(--ink-primary);
}

small {
  display: block;
  font-size: 12.5px;
  color: var(--ink-muted);
  margin-top: 3px;
}

small.lit {
  color: var(--teal-700);
  font-weight: 500;
}

small.warn {
  color: #b4690e;
  font-weight: 500;
}

.power {
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.78);
  color: var(--ink-primary);
  box-shadow: inset 0 0 0 0.5px rgba(20, 56, 60, 0.06);
  flex: none;
  transition: transform 140ms var(--ease-out), background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.master-power {
  width: 42px;
  height: 42px;
}

.room-power {
  width: 34px;
  height: 34px;
}

.power.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.anchor {
  top: calc(48px + var(--safe));
  z-index: 4;
  padding: 4px 0 12px;
}

.strip {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 0 12px;
}

.strip::-webkit-scrollbar {
  display: none;
}

.anchor-pill {
  flex: none;
  min-width: calc((100% - 24px) / 4);
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 10px 12px 15px;
  border-radius: 15px;
  background: rgba(255, 255, 255, 0.62);
  box-shadow: var(--card-ring), 0 3px 10px rgba(15, 45, 58, 0.045);
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  transition: background-color 180ms ease, box-shadow 180ms ease;
}

.anchor-pill.bright {
  background: rgba(255, 255, 255, 0.94);
  font-weight: 600;
  box-shadow: inset 0 1px 0 #ffffff, 0 4px 12px rgba(15, 45, 58, 0.075);
}

.anchor-pill::after {
  content: '';
  position: absolute;
  bottom: 6px;
  width: 12px;
  height: 3px;
  border-radius: 3px;
  background: rgba(20, 56, 60, 0.14);
  transition: background-color 180ms ease;
}

.anchor-pill.bright::after {
  background: var(--teal-600);
}

.anchor-pill.warn::after {
  background: #f59e0b;
}

.anchor + .zone::before {
  content: '';
  display: block;
  height: 1px;
  margin: 2px 2px 0;
  background: rgba(20, 56, 60, 0.08);
}

.zone {
  scroll-margin-top: calc(108px + var(--safe));
}

.room-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 20px 4px 10px;
}

.room-head b {
  font-size: 16px;
  font-weight: 600;
  color: var(--ink-primary);
}

.switch-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.switch-card {
  background: rgba(255, 255, 255, 0.56);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  border-radius: 22px;
  padding: 14px;
  box-shadow: var(--card-ring), 0 6px 20px rgba(15, 45, 58, 0.055);
  transition: background-color 220ms ease, box-shadow 220ms ease;
}

.switch-card.lit {
  background: rgba(255, 255, 255, 0.94);
  box-shadow: inset 0 1px 0 #ffffff, 0 10px 28px rgba(15, 45, 58, 0.095), 0 2px 6px rgba(25, 134, 120, 0.08);
}

.switch-head {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding-bottom: 12px;
  text-align: left;
}

.mini-plate {
  display: flex;
  gap: 1.5px;
  width: 28px;
  height: 28px;
  padding: 2.5px;
  border-radius: 7px;
  background: #e7eaee;
  flex: none;
}

.mini-key {
  flex: 1;
  display: flex;
  justify-content: center;
  padding-top: 4px;
  border-radius: 4px;
  background: linear-gradient(180deg, #ffffff 0%, #f3f5f7 100%);
}

.mini-key i {
  display: block;
  width: 4px;
  height: 1.5px;
  border-radius: 2px;
  background: #cfd5dc;
}

.mini-key.on i {
  background: var(--teal-600);
}

.switch-name {
  flex: 1;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.switch-arrow {
  color: var(--ink-muted);
  opacity: 0.65;
  flex: none;
}

.keys {
  display: flex;
  gap: 8px;
}

.key-btn {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 11px 6px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.58);
  box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.72);
  color: var(--ink-primary);
  transition: transform 140ms var(--ease-out), background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.switch-card.lit .key-btn:not(.on):not(.wireless) {
  background: #eff4f4;
  box-shadow: none;
}

.key-btn:active:not(:disabled) {
  transform: scale(0.96);
}

.key-top {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
}

.key-pwr {
  flex: none;
}

.key-label {
  font-size: 13.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.key-state {
  margin: 0;
  font-size: 11.5px;
  color: #7c8591;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.key-btn.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.key-btn.on .key-state {
  color: rgba(255, 255, 255, 0.86);
}

.key-btn.wireless {
  opacity: 0.84;
  background: #f4f7f7;
  color: var(--ink-secondary);
}

.key-btn.wireless .key-state {
  color: var(--teal-700);
}

/* Read-only Wireless Switches Card */
.wireless-card {
  background: rgba(255, 255, 255, 0.58);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  border-radius: 22px;
  padding: 4px 14px;
  box-shadow: var(--card-ring), 0 6px 20px rgba(15, 45, 58, 0.055);
}

.wireless-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 12px 0;
  text-align: left;
}

.wireless-row + .wireless-row {
  border-top: 1px solid var(--border-subtle);
}

.wireless-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  flex: none;
}

.wireless-icon.low {
  background: #fef5e7;
  color: #c2780c;
}

.wireless-copy {
  flex: 1;
  min-width: 0;
}

.wireless-copy b {
  display: block;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wireless-copy small {
  margin-top: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.battery-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: #eef3f3;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}

.battery-pill.low {
  background: #fef3dc;
  color: #b4690e;
}
</style>
