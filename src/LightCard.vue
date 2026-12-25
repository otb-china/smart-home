<script setup lang="ts">
import {computed,ref,onBeforeUnmount,watch} from 'vue'
import {Power,Check,ChevronsUpDown} from 'lucide-vue-next'
import type {Size} from './lampLayout'
import {toggle,adjustLight,status,type LightItem,type Adjustment} from './home'

const props=defineProps<{item:LightItem,name:string,room:string,size:Size,editing:boolean,selected:boolean,elevated?:boolean,inGroup?:boolean}>()
const emit=defineEmits<{edit:[],select:[],detail:[],resize:[],drag:[event:PointerEvent,resize:boolean,el:HTMLElement]}>()
let hold:number|undefined
let held=false
function cancelHold(){ window.clearTimeout(hold) }
function start(event:PointerEvent){
  if(!event.isPrimary || event.button!==0){cancelHold();return}
  held=false
  const el=event.currentTarget as HTMLElement
  origin=[event.clientX,event.clientY]
  if(props.editing){
    emit('drag',event,!!(event.target as Element).closest('.handle'),el)
    return
  }
  if((event.target as Element).closest('input,.power,.slider-box')) return
  el.setPointerCapture(event.pointerId)
  cancelHold()
  hold=window.setTimeout(()=>{
    held=true
    emit('edit')
    emit('drag',event,false,el)
  },500)
}
let origin=[0,0] as [number,number]
function moving(event:PointerEvent){
  if(event.buttons && Math.hypot(event.clientX-origin[0],event.clientY-origin[1])>8){
    cancelHold()
    held=true
  }
}
function activate(){
  if(held){held=false;return}
  if(props.editing) emit('select')
  else if(props.size==='mini' && !disabled.value && !props.item.powerBusy) void toggle(props.item.id)
  else emit('detail')
}
onBeforeUnmount(cancelHold)
const on=computed(()=>props.item.value==='on')
const disabled=computed(()=>!props.item.toggle || props.item.switching || status.value!=='已连接')
const glyph=computed<'strip'|'ceiling'|'desk'|'moon'|'bulb'>(()=>{
  if(/灯带/.test(props.name)) return 'strip'
  if(/吊灯|顶灯|吸顶/.test(props.name)) return 'ceiling'
  if(/台灯|桌灯/.test(props.name)) return 'desk'
  if(/射灯|筒灯|卧灯|卧室灯|客厅灯|餐厅灯|玄关灯/.test(props.name)) return 'moon'
  return 'bulb'
})
const preview=ref<number>()
const percent=computed(()=>preview.value ?? props.item.light.percent ?? 100)
const fillRatio=computed(()=>Math.max(0,Math.min(1,(percent.value-1)/99)))
let lastSent=0
function stopPreview() {
  preview.value=undefined
  lastSent=0
}
watch([on,disabled],stopPreview)
function input(event:Event,field:Adjustment,commit=false) {
  const value=(event.target as HTMLInputElement).valueAsNumber
  const now=performance.now()
  if(commit) {
    stopPreview()
  } else {
    preview.value=value
    if(lastSent && now-lastSent<160) return
    lastSent=now
  }
  void adjustLight(props.item.id,field,value)
}
</script>

<template>
  <div class="lamp" :class="[size,{on,editing,selected,elevated,switching:item.switching}]" :data-lamp="item.id" :data-card="item.id"
    @pointerdown="start" @pointermove="moving" @pointercancel="cancelHold" @pointerup="cancelHold"
    @touchmove="held && editing && selected && $event.cancelable && $event.preventDefault()" @contextmenu.prevent @click="activate">

    <div class="symbol" :class="glyph" aria-hidden="true">
      <!-- Crescent moon (spot/room main light, Mi Home style) -->
      <svg v-if="glyph==='moon'" viewBox="0 0 40 40" fill="none">
        <path
          d="M13.3 7.7A14 14 0 1 1 13.3 32.3A12.5 12.5 0 0 0 13.3 7.7Z"
          :fill="on ? '#f6be3b' : '#d8dde2'"
        />
      </svg>

      <!-- Ceiling / pendant minimal ring (Mi Home style) -->
      <svg v-else-if="glyph==='ceiling'" viewBox="0 0 40 40" fill="none">
        <circle
          cx="20" cy="20" r="14.5"
          :fill="on ? '#fff8e2' : '#f4f5f6'"
          :stroke="on ? '#f5b82e' : '#d5d7db'"
          stroke-width="1.35"
        />
        <circle v-if="on" cx="20" cy="20" r="8" fill="#fde69b" opacity="0.65"/>
      </svg>

      <!-- Light strip -->
      <svg v-else-if="glyph==='strip'" viewBox="0 0 40 40" fill="none">
        <rect
          x="5.5" y="14" width="29" height="12" rx="6"
          :fill="on ? '#fff5d1' : '#eff0f2'"
          :stroke="on ? '#f5b82e' : '#d5d7db'"
          stroke-width="1.35"
        />
        <circle cx="12.5" cy="20" r="2.2" :fill="on ? '#f5b01e' : '#c8cbd0'"/>
        <circle cx="20" cy="20" r="2.2" :fill="on ? '#f5b01e' : '#c8cbd0'"/>
        <circle cx="27.5" cy="20" r="2.2" :fill="on ? '#f5b01e' : '#c8cbd0'"/>
      </svg>

      <!-- Desk lamp -->
      <svg v-else-if="glyph==='desk'" viewBox="0 0 40 40" fill="none">
        <path d="M13 15.5L16.5 9h7L27 15.5a1 1 0 0 1-.88 1.5H13.88a1 1 0 0 1-.88-1.5Z"
          :fill="on ? '#f8c346' : '#e6e8ec'" :stroke="on ? '#e5a317' : '#c4c7cc'" stroke-width="1.3"/>
        <path d="M20 17v12M14.5 29h11" :stroke="on ? '#c98a12' : '#a8acb3'" stroke-width="1.6" stroke-linecap="round"/>
      </svg>

      <!-- Minimal bulb -->
      <svg v-else viewBox="0 0 40 40" fill="none">
        <path d="M20 7.5a9.5 9.5 0 0 0-5.4 17.32c.83.57 1.4 1.45 1.54 2.43h7.72c.14-.98.71-1.86 1.54-2.43A9.5 9.5 0 0 0 20 7.5Z"
          :fill="on ? '#fde28a' : '#eff0f2'" :stroke="on ? '#f0ae1e' : '#c9ccd1'" stroke-width="1.4"/>
        <path d="M16.8 30.8h6.4" :stroke="on ? '#d99614' : '#b2b6bc'" stroke-width="1.6" stroke-linecap="round"/>
      </svg>
    </div>

    <button class="title" @keydown.enter.shift.prevent.stop="emit('edit')" @click.stop="activate">
      <b>{{name}}</b>
      <small v-if="inGroup" :class="{lit:on && item.toggle}">
        <template v-if="!item.toggle">{{item.display}}</template>
        <template v-else-if="on && !editing && item.light.dimmable && item.light.percent!=null">亮度 {{percent}}%</template>
        <template v-else-if="on">已开启</template>
        <template v-else>已关闭</template>
      </small>
      <small v-else>{{room}}<template v-if="!item.toggle"> · {{item.display}}</template><template v-else-if="on && !editing && item.light.dimmable && item.light.percent!=null"> · {{percent}}%</template></small>
    </button>

    <button v-if="editing" class="tick" :aria-label="'选择'+name" :aria-pressed="selected" @click.stop="activate">
      <Check v-if="selected" :size="13" :stroke-width="3"/>
    </button>
    <button v-else-if="size!=='mini'" class="power" :disabled="disabled || item.powerBusy" :aria-busy="item.switching" :aria-label="(on?'关闭':'开启')+name" :aria-pressed="on" @click.stop="toggle(item.id)">
      <Power :size="17" :stroke-width="2"/>
    </button>

    <!-- Custom inset pill slider matching Mi Home proportions -->
    <div v-if="size==='wide' && item.light.dimmable" class="slider-box" :class="{disabled:editing || disabled || !on}" @click.stop>
      <div class="slider-track" :style="{'--ratio':String(fillRatio)}">
        <div class="slider-fill"></div>
        <div class="slider-thumb"></div>
      </div>
      <input
        class="slider-native"
        type="range"
        min="1"
        max="100"
        :value="percent"
        :disabled="editing || disabled || !on"
        :aria-label="name+'亮度'"
        @click.stop
        @input="input($event,'brightness')"
        @change="input($event,'brightness',true)"
        @pointercancel="stopPreview"
        @blur="stopPreview"
      />
    </div>

    <button v-if="editing" class="handle" :aria-label="'调整'+name+'大小'" @click.stop="emit('resize')">
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>
</template>

<style scoped>
.lamp {
  position: relative;
  min-width: 0;
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.56);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  box-shadow: var(--card-ring), 0 6px 20px rgba(15, 45, 58, 0.055);
  color: var(--ink-primary);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
  cursor: pointer;
  transition: background-color 220ms ease, box-shadow 220ms ease;
}

.lamp.on,
.lamp.elevated.on {
  background: rgba(255, 255, 255, 0.95);
  box-shadow: inset 0 1px 0 #ffffff, 0 10px 28px rgba(15, 45, 58, 0.095), 0 2px 6px rgba(255, 159, 10, 0.08);
}

.lamp.editing {
  background: rgba(255, 255, 255, 0.84);
}

.lamp.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 4px 14px rgba(25, 110, 102, 0.12);
}

.lamp button {
  padding: 0;
  background: transparent;
  color: inherit;
}

.lamp button:active:not(:disabled) {
  transform: none;
}

.symbol,
.power,
.tick,
.handle {
  position: absolute;
  display: grid;
  place-items: center;
}

.symbol {
  top: 15px;
  left: 14px;
  width: 38px;
  height: 38px;
}

.symbol svg {
  width: 100%;
  height: 100%;
  display: block;
}

.lamp .title {
  position: absolute;
  left: 62px;
  top: 16px;
  right: 64px;
  display: block;
  text-align: left;
  min-height: 36px;
  overflow: hidden;
  border-radius: 0;
}

.title b,
small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title b {
  font-size: 15px;
  font-weight: 500;
  line-height: 1.3;
  color: var(--ink-primary);
}

small {
  font-size: 12.5px;
  line-height: 1.35;
  color: var(--ink-muted);
  margin-top: 2px;
}

small.lit {
  color: #d97706;
  font-weight: 500;
}

.square .title {
  left: 16px;
  top: auto;
  bottom: 14px;
  right: 16px;
}

.mini .title {
  right: 12px;
  left: 52px;
  top: 50%;
  transform: translateY(-50%);
  min-height: 0;
}

.mini.editing .title {
  right: 38px;
}

.mini .symbol {
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  width: 34px;
  height: 34px;
}

.mini b {
  font-size: 14px;
}

.lamp .power {
  width: 38px;
  height: 38px;
  top: 15px;
  right: 15px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.72);
  box-shadow: inset 0 0 0 0.5px rgba(18, 52, 66, 0.08), 0 2px 6px rgba(15, 45, 58, 0.05);
  color: var(--ink-primary);
  transition: transform 140ms var(--ease-out), background 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.lamp .power:active:not(:disabled) {
  transform: scale(0.91);
}

.on .power {
  background: linear-gradient(145deg, #ffb320, #ff9500);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(255, 149, 0, 0.34);
}

.switching .power {
  animation: lamp-pulse 0.9s ease-in-out infinite;
}

.lamp .tick {
  top: 14px;
  right: 14px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #eceef0;
}

.mini .tick {
  top: 50%;
  transform: translateY(-50%);
  right: 12px;
}

.selected .tick {
  background: var(--teal-600);
  color: #ffffff;
}

.lamp .handle {
  right: -2px;
  bottom: -2px;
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

/* Inset Pill Brightness Slider (Mi Home precision) */
.slider-box {
  position: absolute;
  left: 15px;
  right: 15px;
  bottom: 14px;
  height: 36px;
  display: flex;
  align-items: center;
}

.slider-track {
  position: relative;
  width: 100%;
  height: 24px;
  border-radius: 999px;
  background: #eceef0;
  overflow: hidden;
  pointer-events: none;
}

.slider-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(24px + (100% - 24px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, #ffbd2e, #ffca4d);
  transition: opacity 150ms ease;
}

.slider-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 24px) * var(--ratio));
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}

.slider-box.disabled .slider-track {
  background: #e6e7e9;
}

.slider-box.disabled .slider-fill {
  opacity: 0;
}

.slider-box.disabled .slider-thumb {
  background: #eef2f3;
  box-shadow: none;
}

.editing.on .slider-box .slider-fill {
  opacity: 0.45;
}

.editing .slider-box .slider-thumb {
  opacity: 0.65;
}

.slider-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
  touch-action: pan-y;
}

.slider-native:disabled {
  pointer-events: none;
  cursor: default;
}

@keyframes lamp-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}
</style>
