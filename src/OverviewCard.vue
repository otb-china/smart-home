<script setup lang="ts">
import {onBeforeUnmount} from 'vue'
import {AlertTriangle,ChevronRight,Check,ChevronsUpDown,Lightbulb,Power,ShieldCheck,Wifi,WifiOff} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {Size} from './cardLayout'

const props=defineProps<{
  id:string
  title:string
  issues?:boolean
  offline?:boolean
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
    :class="[cardSize,{plugs,presence:presence||issues||offline,switches,'lit-any':active,editing:cardEditing,selected:cardSelected}]"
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
    <span v-if="issues" class="fixture-icon well check-icon" :class="{warn:active}" aria-hidden="true">
      <AlertTriangle v-if="active" :size="19" :stroke-width="2"/>
      <ShieldCheck v-else :size="19" :stroke-width="2"/>
    </span>
    <span v-else-if="offline" class="fixture-icon well check-icon offline-icon" :class="{danger:active}" aria-hidden="true">
      <WifiOff v-if="active" :size="18" :stroke-width="2"/>
      <Wifi v-else :size="19" :stroke-width="2"/>
    </span>
    <span v-else-if="plugs || presence" class="fixture-icon" :class="{well:true, active}" aria-hidden="true">
      <DeviceGlyph :kind="plugs ? 'plug' : 'presence'" :active="active"/>
    </span>
    <span v-else-if="switches" class="plate-icon" :class="{active}" aria-hidden="true">
      <span class="plate-key"><i/></span>
      <span class="plate-key"><i/></span>
      <span class="plate-key"><i/></span>
    </span>
    <span v-else class="fixture-icon lighting-well" :class="{active}" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <path class="lamp-cord" d="M20 5v5" :stroke="active ? '#6f6659' : '#7b858c'" stroke-width="1.8" stroke-linecap="round"/>
        <path class="lamp-shade" d="M9 26.5C9 18.5 13.8 11.5 20 11.5s11 7 11 15H9Z" :fill="active ? '#3a342c' : '#5b656c'"/>
        <ellipse cx="20" cy="27" rx="10.5" ry="2.6" :fill="active ? '#ffcf5c' : '#d5dbe0'"/>
        <ellipse v-if="active" cx="20" cy="29.5" rx="7.5" ry="2.2" fill="#ffe699" opacity="0.78"/>
      </svg>
    </span>

    <button class="entry-copy" @keydown.enter.shift.prevent.stop="emit('edit')" @click.stop="activateOverview">
      <b>{{title}}</b>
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
    <span v-else-if="presence || issues || offline" class="more-badge" aria-hidden="true">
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

    <div v-if="cardSize==='wide' && !presence && !issues && !offline" class="strip room-strip" @click.stop>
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
  border-radius: 20px;
  background: #ffffff;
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
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(223, 142, 34, 0.16), 0 3px 10px rgba(223, 142, 34, 0.06), 0 1px 2px rgba(18, 42, 46, 0.02);
}

.overview.presence.lit-any,
.overview.plugs.lit-any,
.overview.switches.lit-any {
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(25, 94, 90, 0.08), var(--shadow-sm);
}

.overview.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 4px 16px rgba(25, 110, 102, 0.14);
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
  background: linear-gradient(145deg, #f0f3f5, #e5eaed);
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
  background: var(--teal-600);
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
  top: 0;
  bottom: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: stretch;
}

.overview.presence.wide .more-badge,
.overview.presence.wide .overview-tick {
  top: 0;
  bottom: 0;
  margin: auto 0;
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
  width: 100%;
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
  top: 0;
  bottom: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: stretch;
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
.plugs small.lit,
.switches small.lit {
  color: var(--teal-700);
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
  background: linear-gradient(145deg, #eba63e, #df8e22);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(223, 142, 34, 0.28);
}

.mini-bulb.lit {
  background: #faedd6;
  color: var(--amber-600);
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
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.switches .mini-bulb.lit {
  background: var(--teal-100);
  color: var(--teal-700);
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
  top: 0;
  bottom: 0;
  margin: auto 0;
  right: 10px;
}

.overview.selected .overview-tick {
  background: var(--teal-600);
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
  border: 1px solid rgba(20, 56, 60, 0.12);
  color: var(--teal-600);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
  touch-action: none;
  cursor: nwse-resize;
  transform: rotate(45deg);
}

.overview .handle:active:not(:disabled) {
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
  background: #f2f5f5;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.room-chip.bright {
  background: #fdf6e7;
  color: #8c5a0d;
  box-shadow: inset 0 0 0 1px rgba(229, 157, 40, 0.18);
}

.plugs .room-chip.bright,
.switches .room-chip.bright {
  background: var(--teal-50);
  color: var(--teal-800);
  box-shadow: inset 0 0 0 1px rgba(25, 110, 102, 0.16);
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
.overview.presence .check-icon {
  padding: 0;
  color: var(--teal-700);
  background: #edf5f3;
  box-shadow: none;
}
.overview.presence .check-icon svg {
  width: 19px;
  height: 19px;
}
.overview.mini .check-icon svg {
  width: 16px;
  height: 16px;
}
.overview.presence .check-icon.warn {
  color: #9e6c24;
  background: #f7f1e5;
}
.overview.presence .check-icon.danger {
  color: #9c524e;
  background: #f6eded;
}
.overview.presence:has(.check-icon) .entry-copy small {
  color: var(--ink-muted);
  font-weight: 400;
  white-space: nowrap;
  display: block;
}

@media (max-width: 385px) {
  .overview {
    border-radius: 18px;
  }

  .fixture-icon,
  .icon-tile,
  .plate-icon {
    top: 12px;
    left: 12px;
    width: 36px;
    height: 36px;
  }

  .overview.presence.wide .fixture-icon {
    top: 50%;
    left: 12px;
    width: 34px;
    height: 34px;
  }

  .overview.mini .fixture-icon,
  .overview.mini .icon-tile,
  .overview.mini .plate-icon {
    top: 50%;
    left: 10px;
    width: 30px;
    height: 30px;
  }

  .entry-copy {
    left: 57px;
    top: 13px;
    right: 54px;
  }

  .overview.presence.wide .entry-copy {
    left: 55px;
    right: 48px;
    top: 0;
  }

  .entry-copy b {
    font-size: 14.5px;
  }

  .overview.square .entry-copy {
    top: auto;
    left: 12px;
    right: 12px;
    bottom: 12px;
  }

  .overview.mini .entry-copy {
    left: 46px;
    right: 44px;
    top: 0;
  }

  .overview.mini .entry-copy b {
    font-size: 13.5px;
  }

  small {
    font-size: 11.5px;
  }

  .master-bulb {
    top: 12px;
    right: 12px;
    width: 36px;
    height: 36px;
  }

  .overview.mini .master-bulb {
    top: 50%;
    right: 10px;
    width: 30px;
    height: 30px;
  }

  .room-strip {
    bottom: 11px;
    gap: 6px;
    padding: 0 12px;
  }

  .room-chip {
    padding: 2.5px 2.5px 2.5px 3.5px;
    font-size: 12.5px;
  }

  .mini-bulb {
    width: 26px;
    height: 26px;
  }

  .room-chip-name {
    padding: 4px 8px 4px 5px;
  }
}
</style>
