<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import {ArrowLeft,ChevronRight,Lightbulb,LayoutGrid,Check} from 'lucide-vue-next'
import LightCard from './LightCard.vue'
import {home,notice,status,toggleRoomLights,type cards,type LightItem} from './home'

type Card=(typeof cards.value)[number] & {roomKey:string}
type Room={name:string, on:number, lamps:{item:LightItem,name:string}[]}
const props=defineProps<{cards:Card[],rooms:Map<string,string>}>()
const opened=defineModel<boolean>('opened',{required:true})
const groups=computed(()=>{
  const map=new Map<string,Room>()
  for(const card of props.cards) {
    if(!card.isLamp) continue
    const group=map.get(card.roomKey) ?? {name:props.rooms.get(card.roomKey) ?? card.room,on:0,lamps:[]}
    const items=card.items.filter((item):item is LightItem=>!!item.light)
    for(const item of items) {
      const name=items.length===1 ? card.name : item.name
      group.lamps.push({item,name})
      if(item.value==='on') group.on++
    }
    map.set(card.roomKey,group)
  }
  return map
})
const summary=computed(()=>{
  const list=[...groups.value.values()]
  return {total:list.reduce((sum,g)=>sum+g.lamps.length,0),lit:list.filter(g=>g.on).length,on:list.reduce((sum,g)=>sum+g.on,0),
    unknown:list.flatMap(g=>g.lamps).filter(l=>!l.item.toggle).length}
})
const editing=ref(false)
const warning=ref('')
const key=`smart-home:lamp-sizes:v1:${location.pathname}:${home.replace(/\/$/,'')}`
function loadSizes():Record<string,boolean> {
  try {
    const data=JSON.parse(localStorage.getItem(key) || '{}')
    return Object.fromEntries(Object.entries(data).filter((entry):entry is [string,boolean]=>
      entry[0].startsWith('light.') && typeof entry[1]==='boolean'))
  } catch {return {}}
}
const sizes=ref(loadSizes())
function large(item:LightItem) {
  return sizes.value[item.id] ?? (item.light.dimmable || !!item.light.temperature)
}
function resize(item:LightItem) {
  sizes.value[item.id]=!large(item)
  try {
    localStorage.setItem(key,JSON.stringify(sizes.value))
    warning.value=''
  } catch {warning.value='卡片大小仅本次有效，浏览器无法保存设置。'}
}
const sections=new Map<string,Element>()
function setSection(id:string,el:unknown) {
  if(el instanceof Element) sections.set(id,el)
  else sections.delete(id)
}
let previousY=0
async function openRoom(id?:string) {
  if(!opened.value) {
    previousY=window.scrollY
    opened.value=true
    await nextTick()
    window.scrollTo(0,0)
  }
  if(id) sections.get(id)?.scrollIntoView({block:'start'})
}
async function back() {
  editing.value=false
  opened.value=false
  await nextTick()
  window.scrollTo(0,previousY)
}
</script>

<template>
  <div v-if="!opened" class="overview">
    <button class="entry" @click="openRoom()">
      <span class="bulb" :class="{lit:summary.on}"><Lightbulb :size="25"/></span>
      <span><strong>全屋灯光</strong><small>{{summary.lit}} 个房间亮灯 · {{summary.on}} / {{summary.total}} 盏亮起<span v-if="summary.unknown"> · {{summary.unknown}} 盏未知</span></small></span>
      <ChevronRight :size="20"/>
    </button>
    <div class="strip">
      <button v-for="[id,g] in groups" :key="id"
        :disabled="g.lamps.some(l=>l.item.powerBusy) || status!=='已连接' || !g.lamps.some(l=>l.item.toggle)"
        :aria-busy="g.lamps.some(l=>l.item.switching)"
        :aria-label="(g.on?'关闭':'开启')+g.name+'灯光'" :aria-pressed="!!g.on"
        @click="toggleRoomLights(g.lamps.map(l=>l.item.id))">
        <Lightbulb :size="17" :class="{lit:g.on}"/>{{g.name}}
      </button>
    </div>
  </div>
  <div v-else class="panel">
    <div class="sticky">
      <div class="toolbar">
        <button aria-label="返回首页" @click="back"><ArrowLeft :size="20"/></button>
        <strong>灯光</strong>
        <button @click="editing=!editing"><component :is="editing?Check:LayoutGrid" :size="16"/>{{editing?'完成':'卡片大小'}}</button>
      </div>
      <div class="strip">
        <button v-for="[id,g] in groups" :key="id" :class="{active:g.on}" @click="openRoom(id)">{{g.name}}</button>
      </div>
      <p v-if="warning || notice" role="status">{{warning || notice}}</p>
    </div>
    <div class="zone" v-for="[id,g] in groups" :key="id" :ref="el=>setSection(id,el)">
      <div class="heading">
        <h3>{{g.name}}</h3>
        <small>{{g.on}} / {{g.lamps.length}} 盏亮起</small>
      </div>
      <div class="lamps">
        <LightCard v-for="lamp in g.lamps" :key="lamp.item.id" :item="lamp.item" :name="lamp.name"
          :large="large(lamp.item)" :editing="editing" @edit="editing=true" @resize="resize(lamp.item)"/>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overview{background:#ffffffc9;padding:16px;border-radius:22px;margin-bottom:14px;box-shadow:0 5px 18px #163a4406}
.entry{width:100%;padding:0;text-align:left;background:none;color:inherit;gap:12px;white-space:normal}
.entry strong{font-size:17px;margin-bottom:3px}
.entry>svg{margin-left:auto;flex:none}
.bulb{display:grid;place-items:center;width:46px;height:46px;flex:none;background:#e8eeee;border-radius:16px;color:#738384}
.lit{background:#ffbb0b;color:white}
.strip{display:flex;gap:9px;overflow-x:auto;scrollbar-width:none;padding-top:14px}
.strip::-webkit-scrollbar{display:none}
.strip button{background:#edf2f2;color:#344c50;font-size:14px;padding:9px 15px}
.strip svg{box-sizing:content-box;border-radius:50%;padding:4px;color:#839393}
.strip svg.lit{color:white}
.sticky{position:sticky;top:0;z-index:2;background:#eaf3f2f5;backdrop-filter:blur(15px);margin:12px -10px 0;padding:12px 10px;border-radius:18px}
.sticky p{margin:6px 0 0}
.toolbar,.heading{display:flex;align-items:center;gap:12px}
.toolbar button{padding:10px;font-size:14px}
.toolbar button:last-child{margin-left:auto;padding-inline:14px}
.sticky .strip button{position:relative;border-radius:13px;background:white;padding:11px 18px}
.active:after{content:'';position:absolute;width:16px;height:3px;background:#00ba86;bottom:4px;left:calc(50% - 8px);border-radius:3px}
.zone{scroll-margin-top:138px}
.heading{padding:23px 4px 10px;justify-content:space-between}
.heading h3{margin:0;font-size:17px;overflow-wrap:anywhere}
.heading small{flex:none}
.lamps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;grid-auto-flow:dense;align-items:start}
@media(min-width:760px){.lamps{grid-template-columns:repeat(4,minmax(0,1fr))}}
</style>
