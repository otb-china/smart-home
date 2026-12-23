<script setup lang="ts">
import {computed,ref,onBeforeUnmount,watch} from 'vue'
import {Power,Lightbulb,LampDesk,LampCeiling,Sun,SunDim,Maximize2,Minimize2} from 'lucide-vue-next'
import {toggle,adjustLight,status,type LightItem,type Adjustment} from './home'

const props=defineProps<{item:LightItem,name:string,large:boolean,editing:boolean}>()
const emit=defineEmits<{resize:[],edit:[]}>()
let hold:number|undefined
function cancelHold() {
  window.clearTimeout(hold)
}
function startHold(event:PointerEvent) {
  cancelHold()
  if(props.editing || event.button!==0 || (event.target as Element).closest('button')) return
  hold=window.setTimeout(()=>emit('edit'),550)
}
onBeforeUnmount(cancelHold)
const on=computed(()=>props.item.value==='on')
const disabled=computed(()=>!props.item.toggle || props.item.switching || status.value!=='已连接')
const icon=computed(()=>/台灯|桌灯/.test(props.name)?LampDesk:/吊灯|顶灯/.test(props.name)?LampCeiling:Lightbulb)
const preview=ref<{field:Adjustment,value:number}>()
const sliders=computed(()=>{
  const {dimmable,percent,temperature}=props.item.light
  const rows:{field:Adjustment,label:string,min:number,max:number,value:number|null,unit:string}[]=[]
  if(dimmable) rows.push({field:'brightness',label:'亮度',min:1,max:100,value:percent,unit:'%'})
  if(temperature) rows.push({field:'color_temp_kelvin',label:'色温',...temperature,unit:' K'})
  return rows.map(row=>{
    const value=preview.value?.field===row.field ? preview.value.value : row.value
    const position=value ?? row.min
    return {...row,position,fill:(position-row.min)*100/(row.max-row.min)+'%',
      text:on.value && value!==null ? value+row.unit : '—'}
  })
})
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
    preview.value={field,value}
    if(lastSent && now-lastSent<160) return
    lastSent=now
  }
  void adjustLight(props.item.id,field,value)
}
</script>

<template>
  <div class="lamp" :class="{large,on}">
    <div class="head" @pointerdown="startHold" @pointerup="cancelHold"
      @pointercancel="cancelHold" @pointerleave="cancelHold" @contextmenu.prevent>
      <component :is="icon" class="symbol" :size="30" :stroke-width="1.7"/>
      <div class="title">
        <b>{{name}}</b>
        <small>{{item.switching ? (on?'开启中':'关闭中') : item.display}}<template v-if="on && item.light.percent && item.light.dimmable"> · {{item.light.percent}}%</template></small>
      </div>
      <button v-if="editing" class="resize" @click="$emit('resize')" :aria-label="name+(large?'切换小卡':'切换大卡')">
        <component :is="large?Minimize2:Maximize2" :size="15"/>{{large?'缩小':'放大'}}
      </button>
      <button v-else class="power" :disabled="disabled || item.powerBusy" :aria-busy="item.switching" :aria-label="(on?'关闭':'开启')+name" :aria-pressed="on" @click="toggle(item.id)">
        <Power :size="19"/>
      </button>
    </div>
    <template v-if="large && !editing">
      <label v-for="row in sliders" :key="row.field" :class="{muted:!on}">
        <span><component :is="row.field==='brightness'?Sun:SunDim" :size="15"/>{{row.label}}<b>{{row.text}}</b></span>
        <input type="range" :class="{temp:row.field==='color_temp_kelvin'}" :style="{'--fill':row.fill}"
          :min="row.min" :max="row.max" :value="row.position" :disabled="disabled || !on"
          :aria-label="name+row.label" :aria-valuetext="row.text"
          @input="input($event,row.field)" @change="input($event,row.field,true)" @pointercancel="stopPreview" @blur="stopPreview"/>
      </label>
    </template>
  </div>
</template>

<style scoped>
.lamp{min-width:0;background:#f8fafa;border:1px solid #e8eeee;border-radius:22px;padding:14px;box-shadow:0 3px 12px #183b4005}
.on{background:white;border-color:#fff;box-shadow:0 5px 18px #163a440a}
.large{grid-column:span 2}
.head{user-select:none;-webkit-touch-callout:none;display:grid;grid-template-columns:1fr auto;align-items:center;gap:12px 5px}
.large .head{grid-template-columns:auto 1fr auto;gap:12px}
.symbol{color:#90a2a6}
.on .symbol{color:#e79b09;fill:#ffe298}
.title{grid-area:2/1/3/-1;overflow-wrap:anywhere}
.large .title{grid-area:auto;min-width:0}
small{display:block;margin-top:4px;font-size:13px}
button{padding:0;justify-content:center;background:#e6ecec;color:#526566}
.power{width:40px;height:40px}
.on .power{background:#00b887;color:white}
.resize{font-size:13px;gap:4px;padding:10px;color:#087965;background:#def5ed}
label{margin:13px 0 0;color:#4e6667;font-size:13px}
label span{display:flex;align-items:center;gap:5px}
label b{margin-left:auto;font-variant-numeric:tabular-nums}
input{display:block;appearance:none;cursor:pointer;margin:3px 0 0;width:100%;height:36px;border:5px solid transparent;border-width:6px 0;border-radius:22px;background:linear-gradient(90deg,#ffbd0b var(--fill),#eef1f1 var(--fill)) padding-box}
input.temp{background:linear-gradient(90deg,#ffaf53,#fff0c5,#cee9ff,#85bcff) padding-box}
input::-webkit-slider-thumb{appearance:none;background:white;border-radius:50%;width:20px;height:20px;box-shadow:0 1px 5px #54401144}
input::-moz-range-thumb{background:white;border-radius:50%;width:20px;height:20px;border:none;box-shadow:0 1px 5px #54401144}
.muted input{background:#e6ebeb padding-box;cursor:default}
@media(max-width:370px){.lamp{padding:10px}.resize{padding:9px 6px}}
</style>
