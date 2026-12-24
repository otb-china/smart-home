<script setup lang="ts">
import {computed,onBeforeUnmount,type Component} from 'vue'
import {Check,ChevronsUpDown} from 'lucide-vue-next'
import type {Size} from './cardLayout'

export interface DeviceCardData {
  id:string
  name:string
  room:string
  brand:string
  active:boolean
  icon:Component
  highlights:string[]
  items:{id:string,name:string,value:string,display:string,toggle:boolean,choices:string[],powerBusy:boolean}[]
}

const props=defineProps<{
  card:DeviceCardData
  size:Size
  editing:boolean
  selected:boolean
}>()

const emit=defineEmits<{
  open:[]
  edit:[]
  select:[]
  resize:[]
  drag:[event:PointerEvent,resize:boolean,el:HTMLElement]
}>()

let hold:number|undefined
let held=false
let origin:[number,number]=[0,0]

function cancelHold(){ window.clearTimeout(hold) }

function start(event:PointerEvent){
  if(!event.isPrimary || event.button!==0){ cancelHold(); return }
  held=false
  const el=event.currentTarget as HTMLElement
  origin=[event.clientX,event.clientY]
  if(props.editing){
    emit('drag',event,!!(event.target as Element).closest('.handle'),el)
    return
  }
  el.setPointerCapture(event.pointerId)
  cancelHold()
  hold=window.setTimeout(()=>{
    held=true
    emit('edit')
    emit('drag',event,false,el)
  },500)
}

function moving(event:PointerEvent){
  if(event.buttons && Math.hypot(event.clientX-origin[0],event.clientY-origin[1])>8){
    cancelHold()
    held=true
  }
}

function activate(){
  if(held){ held=false; return }
  if(props.editing) emit('select')
  else emit('open')
}

onBeforeUnmount(cancelHold)

const primaryState=computed(()=>{
  const toggleItem=props.card.items.find(i=>i.toggle)
  return toggleItem?.display || props.card.items[0]?.display || '—'
})

const shortSummary=computed(()=>{
  if(props.card.highlights.length) return props.card.highlights[0]!
  return primaryState.value
})

function splitChip(text:string){
  const idx=text.indexOf(' ')
  if(idx<0) return {label:'',value:text}
  return {label:text.slice(0,idx),value:text.slice(idx+1)}
}
</script>

<template>
  <div
    class="dcard"
    :class="[size,{active:card.active,editing,selected}]"
    :data-card="card.id"
    role="button"
    tabindex="0"
    :aria-label="editing ? '选择'+card.name : '查看'+card.name"
    @pointerdown="start"
    @pointermove="moving"
    @pointercancel="cancelHold"
    @pointerup="cancelHold"
    @touchmove="held && editing && selected && $event.cancelable && $event.preventDefault()"
    @contextmenu.prevent
    @click="activate"
    @keydown.enter.prevent="activate"
    @keydown.space.prevent="activate"
    @keydown.enter.shift.prevent.stop="emit('edit')"
  >
    <span class="icon-box" :class="{active:card.active}" aria-hidden="true">
      <component :is="card.icon" :size="size==='mini'?17:20" :stroke-width="1.9"/>
    </span>

    <div class="title-block">
      <b>{{card.name}}</b>
      <small v-if="size==='wide'">{{card.room}} · {{card.brand}}</small>
      <small v-else>{{card.room}} · {{shortSummary}}</small>
    </div>

    <button
      v-if="editing"
      class="tick"
      :aria-label="'选择'+card.name"
      :aria-pressed="selected"
      @click.stop="activate"
    >
      <Check v-if="selected" :size="13" :stroke-width="3"/>
    </button>
    <template v-else-if="size==='square'">
      <span v-if="card.active" class="status-badge on">开启</span>
      <span v-else class="count-badge">{{card.items.length}} 项</span>
    </template>
    <span v-else-if="size==='wide' && card.active" class="active-dot" aria-hidden="true"></span>

    <!-- Wide card bottom bar -->
    <div v-if="size==='wide'" class="wide-foot">
      <div v-if="card.highlights.length" class="chips">
        <span v-for="hl in card.highlights" :key="hl" class="chip">
          <template v-if="splitChip(hl).label">
            <em>{{splitChip(hl).label}}</em>
            <strong>{{splitChip(hl).value}}</strong>
          </template>
          <strong v-else>{{hl}}</strong>
        </span>
      </div>
      <div v-else class="state-row">
        <span class="state-pill" :class="{on:card.active}">{{primaryState}}</span>
        <span class="item-count">{{card.items.length}} 项</span>
      </div>
    </div>

    <button
      v-if="editing"
      class="handle"
      :aria-label="'调整'+card.name+'大小'"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>
</template>

<style scoped>
.dcard {
  position: relative;
  min-width: 0;
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  color: var(--ink-primary);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
  cursor: pointer;
  transition: box-shadow 180ms ease, background-color 180ms ease;
}

.dcard.active {
  box-shadow: 0 4px 16px rgba(17, 94, 89, 0.085);
}

.dcard.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px #00c48c, 0 4px 16px rgba(0, 196, 140, 0.14);
}

.dcard button {
  padding: 0;
  background: transparent;
  color: inherit;
}

.dcard button:active:not(:disabled) {
  transform: none;
}

.icon-box {
  position: absolute;
  top: 14px;
  left: 14px;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.icon-box.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-500));
  color: #ffffff;
}

.title-block {
  position: absolute;
  left: 62px;
  top: 15px;
  right: 42px;
  min-width: 0;
  overflow: hidden;
}

.title-block b,
.title-block small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title-block b {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-primary);
}

.title-block small {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--ink-muted);
}

/* Square layout: icon top-left, badge top-right, title bottom */
.square .title-block {
  left: 14px;
  top: auto;
  bottom: 14px;
  right: 14px;
}

/* Mini layout: single compact row */
.mini .icon-box {
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 34px;
  height: 34px;
  border-radius: 11px;
}

.mini .title-block {
  left: 52px;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
}

.mini.editing .title-block {
  right: 38px;
}

.mini .title-block b {
  font-size: 13.5px;
}

/* Top-right status indicators */
.status-badge,
.count-badge {
  position: absolute;
  top: 15px;
  right: 13px;
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  line-height: 1.3;
}

.status-badge.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.count-badge {
  background: var(--surface-soft);
  color: var(--ink-muted);
  font-weight: 500;
}

.active-dot {
  position: absolute;
  top: 18px;
  right: 16px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--teal-500);
  box-shadow: 0 0 0 3px rgba(29, 161, 139, 0.16);
}

/* Wide bottom highlights / state */
.wide-foot {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 13px;
  overflow: hidden;
}

.chips {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}

.chips::-webkit-scrollbar {
  display: none;
}

.chip {
  flex: none;
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 9px;
  background: var(--surface-soft);
  font-size: 12px;
  line-height: 1.35;
  white-space: nowrap;
}

.chip em {
  font-style: normal;
  color: var(--ink-muted);
}

.chip strong {
  font-weight: 600;
  color: var(--ink-primary);
}

.state-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.state-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
  max-width: 72%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.state-pill.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.item-count {
  font-size: 12px;
  color: var(--ink-muted);
  white-space: nowrap;
}

/* Editing tick & resize handle */
.tick {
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

.mini .tick {
  top: 50%;
  transform: translateY(-50%);
  right: 10px;
}

.selected .tick {
  background: #00c48c;
  color: #ffffff;
}

.handle {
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
</style>
