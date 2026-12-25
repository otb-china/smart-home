<script setup lang="ts">
import {onBeforeUnmount} from 'vue'
import {ChevronRight,Check,ChevronsUpDown,Lightbulb,Power} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {Size} from './cardLayout'

const props=defineProps<{
  id:string
  title:string
  plugs?:boolean
  switches?:boolean
  presence?:boolean
  summary:string
  active:boolean
  disabled:boolean
  groups:{id:string,name:string,label:string,state?:string,active:boolean,disabled:boolean}[]
  cardSize:Size
  cardEditing:boolean
  cardSelected:boolean
}>()
const emit=defineEmits<{
  open:[roomId?:string]
  power:[id:string]
  detail:[id:string]
  edit:[]
  select:[]
  resize:[]
  drag:[event:PointerEvent,resize:boolean,el:HTMLElement]
}>()
let overviewHold:number|undefined
let overviewHeld=false
let overviewOrigin:[number,number]=[0,0]
function cancelOverviewHold(){ window.clearTimeout(overviewHold) }
function startOverview(event:PointerEvent){
  if(!event.isPrimary || event.button!==0){ cancelOverviewHold(); return }
  overviewHeld=false
  const el=event.currentTarget as HTMLElement
  overviewOrigin=[event.clientX,event.clientY]
  if(props.cardEditing){
    emit('drag',event,!!(event.target as Element).closest('.handle'),el)
    return
  }
  if((event.target as Element).closest('.master-bulb,.room-chip')) return
  el.setPointerCapture(event.pointerId)
  cancelOverviewHold()
  overviewHold=window.setTimeout(()=>{
    overviewHeld=true
    emit('edit')
    emit('drag',event,false,el)
  },500)
}
function moveOverview(event:PointerEvent){
  if(event.buttons && Math.hypot(event.clientX-overviewOrigin[0],event.clientY-overviewOrigin[1])>8){
    cancelOverviewHold()
    overviewHeld=true
  }
}
function activateOverview(){
  if(overviewHeld){ overviewHeld=false; return }
  if(props.cardEditing) emit('select')
  else emit('open')
}
onBeforeUnmount(cancelOverviewHold)
</script>

<template>
  <!-- Home Dashboard Overview Card -->
  <div
    class="overview"
    :class="[cardSize,{plugs,presence,switches,'lit-any':active,editing:cardEditing,selected:cardSelected}]"
    :data-card="id"
    @pointerdown="startOverview"
    @pointermove="moveOverview"
    @pointercancel="cancelOverviewHold"
    @pointerup="cancelOverviewHold"
    @touchmove="overviewHeld && cardEditing && cardSelected && $event.cancelable && $event.preventDefault()"
    @contextmenu.prevent
    @click="activateOverview"
  >
    <!-- Unified 38x38 icon slot -->
    <span v-if="plugs || presence" class="fixture-icon" :class="{well:true, active}" aria-hidden="true">
      <DeviceGlyph :kind="plugs ? 'plug' : 'presence'" :active="active"/>
    </span>
    <span v-else-if="switches" class="plate-icon" :class="{active}" aria-hidden="true">
      <span class="plate-key"><i/></span>
      <span class="plate-key"><i/></span>
      <span class="plate-key"><i/></span>
    </span>
    <span v-else class="fixture-icon lighting-well" :class="{active}" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <path d="M20 5v5" stroke="#6f6659" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M9 26.5C9 18.5 13.8 11.5 20 11.5s11 7 11 15H9Z" :fill="active ? '#3a342c' : '#434b50'"/>
        <ellipse cx="20" cy="27" rx="10.5" ry="2.6" :fill="active ? '#ffcf5c' : '#f1d391'"/>
        <ellipse v-if="active" cx="20" cy="29.5" rx="7.5" ry="2.2" fill="#ffe699" opacity="0.78"/>
      </svg>
    </span>

    <button class="entry-copy" @keydown.enter.shift.prevent.stop="emit('edit')" @click.stop="activateOverview">
      <b>{{cardSize==='mini' && presence?'人在':cardSize==='mini' && plugs?'插座':title}}</b>
      <small :class="{lit:active}">{{summary}}</small>
    </button>

    <button
      v-if="cardEditing"
      class="overview-tick"
      :aria-label="'选择'+title+'卡片'"
      :aria-pressed="cardSelected"
      @click.stop="activateOverview"
    >
      <Check v-if="cardSelected" :size="13" :stroke-width="3"/>
    </button>
    <span v-else-if="presence" class="more-badge" aria-hidden="true">
      <ChevronRight :size="16" :stroke-width="2.1"/>
    </span>
    <button
      v-else
      class="bulb master-bulb"
      :class="{lit:active}"
      :disabled="disabled"
      :aria-label="(active?'关闭':'开启')+'全屋'+title"
      @click.stop="emit('power','')"
    >
      <component :is="switches || plugs?Power:Lightbulb" :size="cardSize==='mini'?15:18" :fill="!switches && !plugs && active?'currentColor':'none'" :stroke-width="2"/>
    </button>

    <div v-if="cardSize==='wide' && !presence" class="strip room-strip" @click.stop>
      <div
        v-for="g in groups"
        :key="g.id"
        class="room-chip"
        :class="{bright:g.active}"
      >
        <button
          type="button"
          class="bulb mini-bulb"
          :class="{lit:g.active}"
          :disabled="cardEditing || g.disabled"
          :aria-label="(g.active?'关闭':'开启')+g.name+title"
          :aria-pressed="g.active"
          @click.stop="emit('power',g.id)"
        >
          <component :is="switches || plugs?Power:Lightbulb" :size="14" :fill="!switches && !plugs && g.active?'currentColor':'none'" :stroke-width="2.1"/>
        </button>
        <button
          type="button"
          class="room-chip-name"
          :disabled="cardEditing"
          :aria-label="'查看'+g.name+title"
          @click.stop="emit('open',g.id)"
        >{{g.label}}</button>
      </div>
    </div>

    <button
      v-if="cardEditing"
      class="handle"
      :aria-label="'调整'+title+'卡片大小'"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>
</template>

<style scoped>
.overview {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  border-radius: 18px;
  background: var(--surface);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: var(--card-ring), var(--shadow-sm);
  color: var(--ink-primary);
  font-size: 15px;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: manipulation;
  cursor: pointer;
  transition: box-shadow 200ms ease, background 200ms ease;
}

.overview.lit-any:not(.presence):not(.plugs):not(.switches) {
  background: linear-gradient(135deg, rgba(255, 253, 245, 0.95) 0%, rgba(255, 244, 218, 0.88) 100%);
  box-shadow: inset 0 0 0 1px rgba(229, 157, 40, 0.2), 0 8px 22px rgba(205, 138, 28, 0.1);
}

.overview.presence.lit-any,
.overview.plugs.lit-any {
  background: linear-gradient(135deg, rgba(246, 253, 251, 0.95) 0%, rgba(230, 247, 242, 0.9) 100%);
  box-shadow: inset 0 0 0 1px rgba(25, 134, 120, 0.18), 0 8px 22px rgba(20, 108, 98, 0.09);
}

.overview.switches.lit-any {
  background: linear-gradient(135deg, rgba(247, 251, 255, 0.95) 0%, rgba(234, 243, 255, 0.9) 100%);
  box-shadow: inset 0 0 0 1px rgba(59, 123, 224, 0.18), 0 8px 22px rgba(46, 103, 196, 0.09);
}

.overview.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px #00c48c, 0 4px 16px rgba(0, 196, 140, 0.14);
}

.overview button:active:not(:disabled) {
  transform: none;
}

/* Unified top-left icon containers */
.fixture-icon,
.icon-tile,
.plate-icon {
  position: absolute;
  top: 14px;
  left: 14px;
  width: 38px;
  height: 38px;
}

.fixture-icon {
  display: grid;
  place-items: center;
  border-radius: 12px;
  padding: 3px;
  transition: background 200ms ease, box-shadow 200ms ease;
}

.fixture-icon.lighting-well {
  background: linear-gradient(145deg, #fdf5e3, #f6e7c6);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

.fixture-icon.lighting-well.active {
  background: linear-gradient(145deg, #fde8b2, #f8cf73);
  box-shadow: 0 3px 10px rgba(229, 157, 40, 0.22);
}

.presence .fixture-icon.well {
  background: linear-gradient(145deg, #ebf5f3, #dcedea);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

.presence .fixture-icon.well.active {
  background: linear-gradient(145deg, #d1f2e9, #b5e7db);
}

.plugs .fixture-icon.well {
  background: linear-gradient(145deg, #ecf4f9, #dcebf4);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85);
}

.plugs .fixture-icon.well.active {
  background: linear-gradient(145deg, #d2f2ea, #b7e7dc);
}

.fixture-icon svg {
  width: 100%;
  height: 100%;
  display: block;
}

.icon-tile {
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: #f2f4f6;
  color: #6b7b7e;
  transition: background-color 200ms ease, color 200ms ease;
}

.icon-tile.active {
  background: #e2f5f0;
  color: #0b846d;
}

/* Minimal matte ceramic 3-gang switch thumbnail */
.plate-icon {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: #e7eaee;
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.05);
}

.plate-key {
  flex: 1;
  display: flex;
  justify-content: center;
  padding-top: 5px;
  border-radius: 5px;
  background: linear-gradient(180deg, #ffffff 0%, #f3f5f7 100%);
  box-shadow: 0 1px 1.5px rgba(0, 0, 0, 0.08);
}

.plate-key i {
  display: block;
  width: 5px;
  height: 2px;
  border-radius: 2px;
  background: #d0d5dc;
  transition: background-color 180ms ease;
}

.plate-icon.active .plate-key:first-child i {
  background: #3b82f6;
}

.overview.presence.wide .fixture-icon {
  top: 50%;
  left: 13px;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
}

.overview.presence.wide .entry-copy {
  left: 60px;
  right: 54px;
  top: 50%;
  transform: translateY(-50%);
}

.overview.presence.wide .more-badge,
.overview.presence.wide .overview-tick {
  top: 50%;
  transform: translateY(-50%);
}

.overview.presence.square .entry-copy small {
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.overview.mini .fixture-icon,
.overview.mini .icon-tile,
.overview.mini .plate-icon {
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
}

.overview.mini .icon-tile {
  border-radius: 10px;
}

.overview.mini .plate-icon {
  border-radius: 8px;
  padding: 2.5px;
}

.entry-copy {
  position: absolute;
  left: 62px;
  top: 15px;
  right: 60px;
  display: block;
  text-align: left;
  min-width: 0;
  overflow: hidden;
}

.entry-copy b,
.entry-copy small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.entry-copy b {
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-primary);
}

.overview.square .entry-copy {
  left: 14px;
  top: auto;
  bottom: 14px;
  right: 14px;
}

.overview.mini .entry-copy {
  left: 48px;
  right: 48px;
  top: 50%;
  transform: translateY(-50%);
}

.overview.mini.editing .entry-copy {
  right: 38px;
}

.overview.presence.mini:not(.editing) .entry-copy {
  right: 12px;
}

.overview.mini .entry-copy b {
  font-size: 14px;
}

small {
  display: block;
  font-size: 12px;
  color: #8c8e94;
  margin-top: 2px;
}

small.lit {
  color: #c28012;
  font-weight: 500;
}

.presence small.lit,
.plugs small.lit {
  color: #0b846d;
}

.switches small.lit {
  color: #2f74de;
}

/* Top-right controls */
.more-badge {
  position: absolute;
  top: 17px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f4f6;
  color: #7c8b8e;
}

.presence.mini .more-badge {
  display: none;
}

.bulb {
  display: grid;
  place-items: center;
  border-radius: 50%;
  flex: none;
  background: #eceff2;
  color: #5c6870;
  transition: background 180ms ease, color 180ms ease, transform 140ms var(--ease-out), box-shadow 180ms ease;
}

.overview:not(.presence):not(.plugs):not(.switches) .master-bulb:not(.lit) {
  background: linear-gradient(145deg, #f8f1e2, #f1e5cb);
  color: #9b722b;
}

.master-bulb {
  position: absolute;
  top: 14px;
  right: 14px;
  width: 38px;
  height: 38px;
}

.overview.square .master-bulb {
  width: 36px;
  height: 36px;
}

.overview.mini .master-bulb {
  top: 50%;
  right: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
}

.overview .master-bulb:active:not(:disabled) {
  transform: scale(0.92);
}

.overview.mini .master-bulb:active:not(:disabled) {
  transform: translateY(-50%) scale(0.92);
}

.mini-bulb {
  width: 28px;
  height: 28px;
}

.overview .mini-bulb:active:not(:disabled) {
  transform: scale(0.9);
}

.bulb.lit {
  background: linear-gradient(135deg, #e59d28, #f0b84b);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(229, 157, 40, 0.26);
}

.mini-bulb.lit {
  background: #fbf0d3;
  color: #c87e12;
  box-shadow: none;
}

.plugs .bulb.lit {
  background: linear-gradient(135deg, #17826f, #229c87);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 130, 111, 0.24);
}

.plugs .mini-bulb.lit {
  background: #e1f3ee;
  color: #157662;
  box-shadow: none;
}

.switches .bulb.lit {
  background: linear-gradient(135deg, #3b7be0, #5593f2);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(59, 123, 224, 0.24);
}

.switches .mini-bulb.lit {
  background: #e6effd;
  color: #2f6dd0;
  box-shadow: none;
}

/* Editing selection & resize handle */
.overview-tick {
  position: absolute;
  top: 13px;
  right: 13px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #eceef0;
}

.overview.mini .overview-tick {
  top: 50%;
  transform: translateY(-50%);
  right: 10px;
}

.overview.selected .overview-tick {
  background: #00c48c;
  color: #ffffff;
}

.overview .handle {
  position: absolute;
  right: -2px;
  bottom: -2px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid #e5e7eb;
  color: #00c48c;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
  touch-action: none;
  cursor: nwse-resize;
  transform: rotate(45deg);
}

/* Horizontal room strip */
.strip {
  display: flex;
  align-items: center;
  overflow-x: auto;
  scrollbar-width: none;
  touch-action: pan-x pan-y;
}

.strip::-webkit-scrollbar {
  display: none;
}

.room-strip {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 13px;
  gap: 7px;
  padding: 0 14px;
  -webkit-mask-image: linear-gradient(90deg, #000 94%, transparent);
  mask-image: linear-gradient(90deg, #000 94%, transparent);
}

.overview.editing .room-strip {
  opacity: 0.45;
  pointer-events: none;
}

.room-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  padding: 3px 3px 3px 4px;
  border-radius: 999px;
  background: rgba(235, 240, 241, 0.72);
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.room-chip.bright {
  background: rgba(255, 255, 255, 0.96);
  color: var(--ink-primary);
  box-shadow: 0 1px 6px rgba(18, 45, 49, 0.06), inset 0 0 0 0.5px rgba(229, 157, 40, 0.22);
}

.plugs .room-chip.bright {
  box-shadow: 0 1px 6px rgba(18, 45, 49, 0.06), inset 0 0 0 0.5px rgba(21, 118, 98, 0.2);
}

.switches .room-chip.bright {
  box-shadow: 0 1px 6px rgba(18, 45, 49, 0.06), inset 0 0 0 0.5px rgba(47, 109, 208, 0.2);
}

.room-chip-name {
  padding: 5px 9px 5px 6px;
  border-radius: 0 999px 999px 0;
  white-space: nowrap;
  color: inherit;
  font-weight: inherit;
  line-height: 1.2;
}

.overview .room-chip-name:active:not(:disabled) {
  opacity: 0.65;
}
</style>
