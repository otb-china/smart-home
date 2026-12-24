<script setup lang="ts">
import {computed} from 'vue'
import {ArrowLeft,Lightbulb,Power,ChevronRight,History,LayoutGrid,Clock,MoreVertical,Circle,Minus} from 'lucide-vue-next'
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
    <div class="bar">
      <button aria-label="返回" @click="$emit('back')"><ArrowLeft/></button>
      <div><b>{{card.name}}</b><small>{{card.room}} · {{status}}</small></div>
      <button aria-label="全部设备属性" @click="$emit('properties')"><MoreVertical/></button>
    </div>
    <div class="face">
      <button v-for="key in card.rockers" :key="key.id" :class="{on:key.value==='on'}"
        :aria-pressed="key.value==='on'" :disabled="locked || !key.toggle" @click="toggle(key.id)">
        <i/><span>{{key.rocker!.label}}</span><small>{{room(key)}}</small>
      </button>
    </div>
    <p v-if="notice" role="status">{{notice}}</p>
    <div class="list">
      <button class="heading" @click="$emit('properties')">按键<ChevronRight :size="19"/></button>
      <div v-for="key in card.rockers" :key="key.id" class="key">
        <span class="circle"><Lightbulb :size="26" :fill="key.value==='on'?'white':'none'"/></span>
        <div><b>{{key.rocker!.label}}</b><small>{{room(key)}} · <em :class="{wireless:key.rocker!.mode==='无线开关'}">{{description(key)}}</em></small></div>
        <button v-if="key.toggle" :class="{on:key.value==='on'}" :aria-label="key.rocker!.label+key.display" :aria-pressed="key.value==='on'"
          :disabled="locked" @click="toggle(key.id)"><Power :size="21"/></button>
      </div>
    </div>
    <div class="batch">
      <button v-for="target in (['on','off'] as const)" :key="target" :disabled="locked || !card.rockers.some(k=>k.toggle && k.value!==target)"
        @click="setWallPower(card.id,target)">
        <span class="circle"><Circle v-if="target==='on'"/><Minus v-else style="transform:rotate(90deg)" :stroke-width="5"/></span>
        {{target==='on'?'总开':'总关'}}
      </button>
    </div>
    <a v-for="link in links" :key="link.path" :href="home+link.path" target="_blank" rel="noopener noreferrer">
      <span class="circle"><component :is="link.icon"/></span>
      <div>{{link.name}}<small>在 Home Assistant 中查看</small></div><ChevronRight :size="19"/>
    </a>
  </div>
</template>
<style scoped>
.wall{position:fixed;inset:0;z-index:30;overflow:auto;overscroll-behavior:contain;background:#f5f5f5;color:#181818;padding:0 max(14px,calc((100% - 520px)/2)) calc(30px + env(safe-area-inset-bottom))}
.bar,.key,.heading,.batch,.batch button,a{display:flex;align-items:center;gap:16px}
.bar{position:sticky;top:0;z-index:1;justify-content:space-between;text-align:center;background:#f5f5f5;padding:calc(10px + env(safe-area-inset-top)) 0 10px;font-size:17px}
.bar button,.key button,.circle{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;flex:none}
small{display:block;font-size:13px;color:#777;font-weight:400}
.face{display:flex;width:83%;height:clamp(225px,78vw,355px);margin:34px auto 15px;background:#cdd1d5;border-radius:17px;gap:2px;padding:2px;overflow:hidden}
.face button{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding-bottom:36px;background:linear-gradient(#f2f2f2,#fff);border-bottom:7px solid #cdd1d5;opacity:1}
.face button.on{border:0;border-top:7px solid #cdd1d5;background:linear-gradient(#ededed,#fafafa);padding-bottom:43px}
.face i{width:24px;height:8px;background:#d6d6d6;border-radius:8px;margin:22px auto auto}
.face .on i,.circle,.key button.on{background:#4d8edc;color:white}
.face small{max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.list,.batch button,a{background:white;border-radius:20px;padding:16px}
.heading{width:100%;font-weight:600;padding:4px 0 8px}
.heading svg,a>svg{margin-left:auto;color:#aaa}
.key{min-height:86px}
.key button{margin-left:auto;background:#eee;color:#777}
em{font-style:normal}
.wireless{color:#458cea}
.batch{margin:12px 0;gap:10px}
.batch button{flex:1}
a{color:inherit;margin-bottom:12px}
p{position:sticky;top:80px;background:white;border-radius:14px;padding:12px}
</style>
