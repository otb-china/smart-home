<script setup lang="ts">
import {computed,onUnmounted,ref} from 'vue'
import {BatteryMedium,ChevronLeft,ChevronRight,Layers,RefreshCw,WifiOff,TriangleAlert} from 'lucide-vue-next'
import type {cards} from './home'
import type {RuleHealth} from './ruleHealth'
import {healthReadings,offlineDuration,type DeviceRow} from './homeTools'

const props=defineProps<{
  devices:readonly (typeof cards.value)[number][]
  ready:boolean
  health:RuleHealth
  issues:DeviceRow[]
  offline:DeviceRow[]
}>()
defineEmits<{open:[id:string]; back:[]; smart:[]}>()
const now=ref(Date.now())
const timer=window.setInterval(()=>now.value=Date.now(),60000)
onUnmounted(()=>window.clearInterval(timer))
const attention=computed(()=>[
  ...props.issues.map(row=>({...row,icon:TriangleAlert})),
  ...props.offline.map(row=>{
    const card=props.devices.find(c=>c.id===row.id)
    return {...row,icon:WifiOff,message:'离线或不可用',badge:card?offlineDuration(card,now.value):'时长未知'}
  })
])
const groups=computed(()=>{
  const readings=props.devices.flatMap(device=>healthReadings(device).map(item=>({...item,device})))
    .sort((a,b)=>Number(b.warn)-Number(a.warn)||a.value-b.value)
  return [
    {name:'电池',icon:BatteryMedium,items:readings.filter(i=>i.kind==='battery')},
    {name:'耗材',icon:Layers,items:readings.filter(i=>i.kind==='supply')}
  ]
})
const ruleStatus=computed(()=>{
  const h=props.health
  if(!h.ready)return '等待同步'
  if(h.checking)return '检查中'
  if(!h.count)return '暂无启用的栖光规则'
  return h.count+' 条已启用 · '+(h.report.issues.size?h.report.issues.size+' 条异常':h.report.lines.length?'查看检查结果':'未发现异常')
})
</script>

<template>
  <section class="health-view">
    <header><button @click="$emit('back')"><ChevronLeft :size="20"/>返回</button><b>健康</b>
      <button aria-label="重新检查自动化" :disabled="!health.ready || health.checking" @click="health.refresh()"><RefreshCw :size="17"/></button>
    </header>
    <div class="hero">
      <span>设备健康</span>
      <strong>{{!ready?'等待同步':attention.length?attention.length+' 台需关注':'未发现设备异常'}}</strong>
      <span v-if="ready">共 {{devices.length}} 台 · {{issues.length}} 台异常或余量低 · {{offline.length}} 台离线或不可用</span>
    </div>
    <div v-if="ready && attention.length" class="panel">
      <button v-for="row in attention" :key="row.id" @click="$emit('open',row.id)">
        <component :is="row.icon" class="icon warn"/>
        <span>{{row.name}}<small>{{[row.room,row.message].filter(Boolean).join(' · ')}}</small></span>
        <b class="warn">{{row.badge}}</b><ChevronRight :size="15"/>
      </button>
    </div>
    <h3>自动化</h3>
    <div class="panel">
      <button @click="$emit('smart')"><span>{{ruleStatus}}</span><ChevronRight :size="16"/></button>
      <details v-if="health.ready && !health.checking && health.report.lines.length" :open="health.report.issues.size>0">
        <summary>检查明细 · {{health.report.lines.length}}</summary>
        <p v-for="(line,index) in health.report.lines" :key="index">{{line}}</p>
      </details>
    </div>
    <template v-if="ready">
      <div v-for="group in groups" :key="group.name">
        <h3>{{group.name}} · {{group.items.length}}</h3>
        <div class="panel">
          <p v-if="!group.items.length">暂无可用读数</p>
          <button v-for="item in group.items" :key="item.id" @click="$emit('open',item.device.id)">
            <component :is="group.icon" class="icon" :class="{warn:item.warn}"/>
            <span>{{item.device.name}}<small>{{[item.device.room,item.label].filter(Boolean).join(' · ')}}</small></span>
            <b :class="{warn:item.warn}">{{item.display||'低电量'}}</b><ChevronRight :size="15"/>
          </button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.health-view{color:var(--ink-primary);padding-bottom:calc(28px + env(safe-area-inset-bottom))}
header,button{display:flex;align-items:center}
header{position:sticky;top:0;z-index:2;background:var(--bg-top);height:calc(56px + env(safe-area-inset-top));padding-top:env(safe-area-inset-top);justify-content:space-between;margin-bottom:10px}
header b{position:absolute;left:50%;transform:translateX(-50%);font-size:17px}
button{background:none;border:0;font:inherit;color:var(--teal-800);padding:0;min-height:44px}
header button:last-child{width:44px;justify-content:center}
button:disabled{opacity:.5}
.hero,.panel{border-radius:20px;box-shadow:var(--shadow-sm)}
.hero{background:linear-gradient(115deg,#164d49,#21665e);padding:22px;color:#e0f5ef;font-size:13px;margin-bottom:14px}
strong{display:block;font-size:26px;color:white;margin:7px 0 12px}
h3,small,p,summary{font-size:13px;color:var(--ink-secondary);font-weight:400}
h3{margin:22px 5px 9px}
.panel{background:var(--surface-solid);padding:0 15px}
.panel button{width:100%;text-align:left;gap:10px;padding:13px 0;font-size:15px;color:inherit}
.panel button:active{opacity:.7}
.panel button+button,details,p+p{border-top:1px solid var(--border-subtle)}
.panel span{flex:1;min-width:0;overflow-wrap:anywhere}
small{display:block;margin-top:4px;font-size:12px}
.panel b{font-size:13px;color:var(--teal-800)}
.icon{box-sizing:border-box;width:34px;height:34px;padding:8px;border-radius:12px;background:var(--teal-50);color:var(--teal-800)}
.panel .warn{color:var(--warn-text)}
.icon.warn{background:var(--warn-bg)}
summary,p{padding:13px 0;line-height:1.5;margin:0;overflow-wrap:anywhere}
summary{cursor:pointer;color:var(--teal-800)}
</style>
