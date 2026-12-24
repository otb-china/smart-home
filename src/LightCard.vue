<script setup lang="ts">
import {computed,ref,onBeforeUnmount,watch} from 'vue'
import {Power,Lightbulb,LampDesk,LampCeiling,Check,ChevronsUpDown} from 'lucide-vue-next'
import type {Size} from './lampLayout'
import {toggle,adjustLight,status,type LightItem,type Adjustment} from './home'

const props=defineProps<{item:LightItem,name:string,room:string,size:Size,editing:boolean,selected:boolean}>()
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
  if((event.target as Element).closest('input,.power')) return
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
const icon=computed(()=>/台灯|桌灯/.test(props.name)?LampDesk:/吊灯|顶灯/.test(props.name)?LampCeiling:Lightbulb)
const preview=ref<number>()
const percent=computed(()=>preview.value ?? props.item.light.percent ?? 100)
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
  <div class="lamp" :class="[size,{on,editing,selected}]" :data-lamp="item.id"
    @pointerdown="start" @pointermove="moving" @pointercancel="cancelHold" @pointerup="cancelHold"
    @touchmove="held && editing && selected && $event.cancelable && $event.preventDefault()" @contextmenu.prevent @click="activate">
    <div class="symbol" aria-hidden="true">
      <i v-if="/射灯|卧灯|卧室灯|客厅灯|餐厅灯/.test(name)" class="moon"/>
      <i v-else-if="/灯带/.test(name)" class="spot"/>
      <component v-else :is="icon" :size="31" :stroke-width="1.5"/>
    </div>
    <button class="title" @keydown.enter.shift.prevent.stop="emit('edit')" @click.stop="activate">
      <b>{{name}}</b>
      <small>{{room}}<template v-if="!item.toggle"> · {{item.display}}</template><template v-else-if="on && !editing && item.light.dimmable && item.light.percent!=null"> · {{percent}}%</template></small>
    </button>
    <button v-if="editing" class="tick" :aria-label="'选择'+name" :aria-pressed="selected" @click.stop="activate"><Check v-if="selected" :size="14" :stroke-width="3"/></button>
    <button v-else-if="size!=='mini'" class="power" :disabled="disabled || item.powerBusy" :aria-busy="item.switching" :aria-label="(on?'关闭':'开启')+name" :aria-pressed="on" @click.stop="toggle(item.id)">
      <Power :size="17"/>
    </button>
    <input v-if="size==='wide' && item.light.dimmable" type="range" min="1" max="100" :value="percent"
      :style="{'--fill':percent+'%'}" :disabled="editing || disabled || !on" :aria-label="name+'亮度'"
      @click.stop @input="input($event,'brightness')" @change="input($event,'brightness',true)" @pointercancel="stopPreview" @blur="stopPreview"/>
    <button v-if="editing" class="handle" :aria-label="'调整'+name+'大小'" @click.stop="emit('resize')">
      <ChevronsUpDown :size="13" :stroke-width="3"/>
    </button>
  </div>
</template>
<style scoped>
.lamp{position:relative;min-width:0;border-radius:20px;background:#eee;color:#141414;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:pan-y;cursor:pointer}
.on,.editing{background:#fff;color:#141414}
.editing.selected{touch-action:none}
.lamp button{padding:0;background:transparent;color:inherit}
.symbol,.power,.tick,.handle{position:absolute;display:grid;place-items:center;border-radius:50%}
.symbol{top:12px;left:12px;width:36px;height:36px;color:#aaa}
.on .symbol{color:#e0ae42}
.moon,.spot{display:block;width:100%;height:100%;border-radius:50%}
.moon{background:radial-gradient(circle at 19% 50%,#fafafa 47%,#f1deae 50%)}
.spot{background:radial-gradient(circle,#d5a164 12%,#382c22 24%,#101010 43%,#ddd 58%,transparent 68%)}
.lamp .title{position:absolute;left:56px;top:12px;right:52px;display:block;text-align:left;min-height:36px;overflow:hidden;border-radius:0}
.title b,small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.title b{font-size:14px}
small{font-size:12px;color:#888;margin-top:2px}
.square .title{left:14px;top:auto;bottom:13px;right:16px}
.mini .title{right:8px;left:46px}
.mini.editing .title{right:36px}
.mini .symbol{left:7px;top:50%;transform:translateY(-50%);width:32px;height:32px}
.mini b{font-size:13px}
.lamp .power{width:36px;height:36px;top:12px;right:12px;background:#ddd}
.lamp .tick{top:13px;right:13px;width:22px;height:22px;background:#eee}
.mini .tick{top:9px;right:9px}
.on .power,.selected .tick{background:#00c795;color:white}
.lamp .handle{right:-2px;bottom:-2px;width:28px;height:28px;background:white;border:1px solid #eee;color:#00be8e;touch-action:none;cursor:nwse-resize;transform:rotate(45deg)}
input{position:absolute;bottom:10px;left:12px;width:calc(100% - 24px);height:44px;margin:0;appearance:none;border:10px solid transparent;border-width:10px 0;border-radius:24px;background:linear-gradient(90deg,#ffb800 var(--fill),#eee var(--fill)) padding-box;cursor:pointer;touch-action:pan-y}
input:disabled{background:#dadada padding-box;pointer-events:none}
input::-webkit-slider-thumb{appearance:none;width:15px;height:15px;background:white;border-radius:50%;box-shadow:0 1px 3px #0001}
input::-moz-range-thumb{width:15px;height:15px;background:white;border:none;border-radius:50%}
input:disabled::-webkit-slider-thumb{background:#e6e6e6}
.editing input{opacity:.44}
.editing.on input{background:linear-gradient(90deg,#ffca52 var(--fill),#eee var(--fill)) padding-box}
</style>
