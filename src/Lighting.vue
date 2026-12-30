<script setup lang="ts">
import {computed,nextTick,ref,watch,onBeforeUnmount} from 'vue'
import {
  ArrowLeft,Check,Move,MousePointerClick,
  CircleEllipsis,ArrowLeftRight,Hexagon,X,Power,Sun,Thermometer,Plus
} from 'lucide-vue-next'
import OverviewCard from './OverviewCard.vue'
import LightCard from './LightCard.vue'
import CapColorControl from './cap/CapColorControl.vue'
import {home,status,statesLoaded,toggleRoomLights,adjustLight,setLightColor,setLightEffect,lampDisplayName,type cards,type LightItem} from './home'
import {useLampLayout,type Size} from './lampLayout'
import {LIGHTING_CARD_ID} from './cardLayout'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'

type Card=(typeof cards.value)[number] & {roomKey:string}
type Lamp={item:LightItem,name:string}
type Room={name:string,lamps:Lamp[]}
const props=withDefaults(defineProps<{
  cards:Card[]
  rooms:Map<string,string>
  cardSize?:Size
  cardEditing?:boolean
  cardSelected?:boolean
}>(),{
  cardSize:'wide',
  cardEditing:false,
  cardSelected:false
})
const emit=defineEmits<{
  edit:[]
  select:[]
  resize:[]
  drag:[event:PointerEvent,resize:boolean,el:HTMLElement]
}>()
const opened=defineModel<boolean>('opened',{required:true})

const {layout,begin,finish}=useLampLayout()
const destinations=computed(()=>{
  const rooms=new Map(props.rooms)
  rooms.delete('')
  for(const [key,name] of Object.entries(layout.value.custom)) rooms.set(key,name)
  return rooms
})
const groups=computed(()=>{
  const map=new Map<string,Room>()
  const rank=new Map(layout.value.order.map((id,index)=>[id,index]))
  for(const card of props.cards){
    if(!card.hasLamp) continue
    const items=card.items.filter((item):item is LightItem=>!!item.light)
    for(const item of items){
      const target=layout.value.rooms[item.id]
      const id=target && destinations.value.has(target)?target:card.roomKey
      const group=map.get(id) ?? {name:destinations.value.get(id) ?? card.room,lamps:[]}
      group.lamps.push({item,name:lampDisplayName(card,item)})
      map.set(id,group)
    }
  }
  for(const g of map.values()) g.lamps.sort((a,b)=>(rank.get(a.item.id)??Infinity)-(rank.get(b.item.id)??Infinity))
  return map
})
const all=computed(()=>Array.from(groups.value.values()).flatMap(g=>g.lamps))
const lit=(list:Lamp[])=>list.filter(l=>l.item.value==='on').length
const litRooms=computed(()=>Array.from(groups.value.values()).filter(g=>lit(g.lamps)).length)
function summary(list:Lamp[],whole=false){
  if(!statesLoaded.value && (status.value==='连接中' || status.value==='重连中' || status.value==='已连接')) return '同步状态中…'
  const count=whole?litRooms.value:lit(list)
  const unknown=list.filter(l=>!l.item.toggle).length
  if(!count) return unknown ? (unknown===list.length?'灯光状态未知':unknown+'盏状态未知') : '灯全关着'
  return count+(whole?'个房间亮灯':'个灯亮着')+(unknown?' · '+unknown+'盏未知':'')
}
function blocked(list:Lamp[]){
  return status.value!=='已连接' || list.some(l=>l.item.powerBusy) || !list.some(l=>l.item.toggle)
}
function power(list:Lamp[],target?:'on'|'off'){
  if(!blocked(list)) void toggleRoomLights(list.map(l=>l.item.id),target)
}
// Shorten repeated home prefixes without making two rooms indistinguishable.
const labels=computed(()=>{
  const names=[...destinations.value.values()]
  const result=new Map<string,string>()
  for(const name of names){
    const match=name.match(/^(\S+\s+)(.+)$/)
    if(!match) continue
    const [,prefix,label]=match
    if(prefix && label && names.some(n=>n!==name && n.startsWith(prefix)) &&
      !names.some(n=>n!==name && (n===label || n.endsWith(' '+label)))) result.set(name,label)
  }
  return result
})
function short(name:string){return labels.value.get(name) ?? name}
const overviewGroups=computed(()=>Array.from(groups.value,([id,g])=>({
  id,name:g.name,label:short(g.name),active:lit(g.lamps)>0,disabled:blocked(g.lamps)
})).sort((a,b)=>Number(b.active)-Number(a.active)))
function size(item:LightItem):Size{
  return layout.value.sizes[item.id] ?? (item.light.dimmable || item.light.temperature?'wide':'square')
}
const editing=ref(false)
const selected=ref(new Set<string>())
const chosen=computed(()=>all.value.filter(l=>selected.value.has(l.item.id)))
const sheet=ref<'size'|'control'|'more'|'move'|'detail'|''>('')
const detailId=ref('')
const detail=computed(()=>all.value.find(l=>l.item.id===detailId.value))
const detailBrightness=ref<number>()
const detailKelvin=ref<number>()
function clearDetailPreview(){detailBrightness.value=undefined;detailKelvin.value=undefined}
watch([sheet,detailId,()=>detail.value?.item.value],clearDetailPreview)
const detailBrightPercent=computed(()=>detailBrightness.value ?? detail.value?.item.light.percent ?? 100)
const detailBrightRatio=computed(()=>Math.max(0,Math.min(1,(detailBrightPercent.value-1)/99)))
const detailTempRatio=computed(()=>{
  const temp=detail.value?.item.light.temperature
  if(!temp || temp.max<=temp.min) return 0.5
  const current=detailKelvin.value ?? temp.value ?? Math.round((temp.min+temp.max)/2)
  return Math.max(0,Math.min(1,(current-temp.min)/(temp.max-temp.min)))
})
function showDetail(id:string){detailId.value=id;sheet.value='detail'}
function edit(id:string){
  if(editing.value) return
  if(!begin()) return
  selected.value=new Set([id])
  editing.value=true
}
function select(list:Lamp[]){
  const remove=list.every(l=>selected.value.has(l.item.id))
  for(const {item} of list) remove?selected.value.delete(item.id):selected.value.add(item.id)
}
function done(save:boolean){
  cancelDrag()
  finish(save)
  selected.value.clear()
  sheet.value=''
  editing.value=false
}
function applySize(value?:Size){
  for(const {item} of chosen.value){
    if(value) layout.value.sizes[item.id]=value
    else delete layout.value.sizes[item.id]
  }
  sheet.value=''
}
const newRoom=ref('')
function currentRoom(id:string){
  const lamps=groups.value.get(id)?.lamps
  return chosen.value.length>0 && chosen.value.every(l=>lamps?.includes(l))
}
function moveRoom(id:string){
  if(!chosen.value.length) return
  if(!id){
    const name=newRoom.value.trim()
    if(!name) return
    id='custom:'+name
    layout.value.custom[id]=name
    newRoom.value=''
  }
  for(const {item} of chosen.value) layout.value.rooms[item.id]=id
  sheet.value=''
  nextTick(()=>jump(id))
}
function resetRooms(){
  for(const {item} of chosen.value) delete layout.value.rooms[item.id]
  sheet.value=''
}
const panel=ref<HTMLElement>()
const compact=ref(false)
const sections=new Map<string,Element>()
function setSection(id:string,el:unknown){
  if(el instanceof Element) sections.set(id,el)
  else sections.delete(id)
}
function jump(id:string){sections.get(id)?.scrollIntoView({block:'start',behavior:'smooth'})}
let previousY=0
function open(roomId?:string){
  previousY=window.scrollY
  opened.value=true
  if(roomId) nextTick(()=>sections.get(roomId)?.scrollIntoView({block:'start'}))
}
function back(){
  if(active.value){cancelDrag();return}
  if(sheet.value){sheet.value='';return}
  if(editing.value){done(false);return}
  opened.value=false
  nextTick(()=>window.scrollTo(0,previousY))
}
function escape(event:KeyboardEvent){if(event.key==='Escape') back()}
watch(opened,active=>{
  compact.value=false
  if(active) window.addEventListener('keydown',escape)
  else window.removeEventListener('keydown',escape)
})
useBackLayer(opened, () => {
  opened.value = false
  nextTick(() => window.scrollTo(0, previousY))
})
useBackLayer(editing, () => { done(false) })
useBackLayer(computed(() => sheet.value === 'move'), () => { sheet.value = '' })
function previewDetail(event:Event,field:'brightness'|'color_temp_kelvin'){
  const value=(event.target as HTMLInputElement).valueAsNumber
  if(field==='brightness') detailBrightness.value=value
  else detailKelvin.value=value
}
function change(event:Event,field:'brightness'|'color_temp_kelvin'){
  if(field==='brightness') detailBrightness.value=undefined
  else detailKelvin.value=undefined
  if(detail.value) void adjustLight(detail.value.item.id,field,(event.target as HTMLInputElement).valueAsNumber)
}
const GAP=10
const ROW_H=62
const FULL_H=ROW_H*2+GAP
type Drag={id:string,room:string,pointer:number,resize:boolean,x:number,y:number,rect:DOMRect,
  col:number,right:number,order:string[],el:HTMLElement,armed:boolean,holdTimer?:number}
let drag:Drag|undefined
const active=ref('')
const preview=ref<Size>()
let frame=0
let lastY=0
function preventLampScroll(e:TouchEvent){
  if(drag?.armed && e.cancelable) e.preventDefault()
}
function activateDrag(d:Drag){
  if(active.value || drag!==d || !d.el.isConnected) return
  window.clearTimeout(d.holdTimer)
  d.holdTimer=undefined
  d.armed=true
  active.value=d.id
  lastX=d.x
  lastY=d.y
  try{ d.el.setPointerCapture(d.pointer) }catch{}
  Object.assign(d.el.style,{position:'fixed',left:d.rect.left+'px',top:d.rect.top+'px',
    width:d.rect.width+'px',height:d.rect.height+'px',zIndex:'8',pointerEvents:'none',boxShadow:'0 10px 28px rgba(0,0,0,0.12)'})
  if(!d.resize) frame=requestAnimationFrame(autoScroll)
}
function startDrag(event:PointerEvent,resize:boolean,id:string,room:string,el:HTMLElement){
  if(drag || !editing.value) return
  const grid=el.closest<HTMLElement>('.lamps')
  if(!grid) return
  const scrollable=!!panel.value && panel.value.scrollHeight>panel.value.clientHeight+6
  const armed=event.pointerType!=='touch' || resize || selected.value.has(id) || !scrollable
  const d:Drag={id,room,resize,pointer:event.pointerId,x:event.clientX,y:event.clientY,rect:el.getBoundingClientRect(),
    col:(grid.clientWidth-GAP)/2,right:grid.getBoundingClientRect().right,order:layout.value.order,el,armed}
  if(!armed){
    d.holdTimer=window.setTimeout(()=>{
      if(drag===d) activateDrag(d)
    },180)
  }
  drag=d
  window.addEventListener('touchmove',preventLampScroll,{passive:false})
  window.addEventListener('pointermove',move)
  window.addEventListener('pointerup',release)
  window.addEventListener('pointercancel',cancelDrag)
  window.addEventListener('blur',cancelDrag)
}
function autoScroll(){
  const view=panel.value
  if(!view || !drag || drag.resize) return
  const step=lastY<128?-7:lastY>view.clientHeight-110?7:0
  if(step){
    view.scrollTop+=step
    reorder(drag)
  }
  frame=requestAnimationFrame(autoScroll)
}
function reorder(d:Drag){
  const group=groups.value.get(d.room)
  if(!group) return
  const ids=group.lamps.map(l=>l.item.id)
  const index=ids.indexOf(d.id)
  const hit=document.elementFromPoint(lastX,lastY)?.closest<HTMLElement>('[data-lamp]')?.dataset.lamp
  if(!hit || index<0) return
  const to=ids.indexOf(hit)
  if(to<0 || to===index) return
  ids.splice(index,1)
  ids.splice(to,0,d.id)
  layout.value.order=[...ids,...d.order.filter(id=>!ids.includes(id))]
}
let lastX=0
function move(event:PointerEvent){
  const d=drag
  if(!d || event.pointerId!==d.pointer) return
  const dx=event.clientX-d.x,dy=event.clientY-d.y
  if(!d.el.isConnected){cancelDrag();return}
  if(!active.value){
    if(Math.hypot(dx,dy)<7) return
    if(!d.armed){
      if(Math.abs(dx)>Math.abs(dy)*1.25) d.armed=true
      else {cancelDrag();return}
    }
    activateDrag(d)
  }
  lastX=event.clientX
  lastY=event.clientY
  const width=d.resize?Math.max(d.col,Math.min(d.col*2+GAP,d.rect.width+dx)):d.rect.width
  const left=d.resize?Math.min(d.rect.left,d.right-width):d.rect.left+dx
  const height=d.resize?(width>d.col*1.5?FULL_H:Math.max(ROW_H,Math.min(FULL_H,d.rect.height+dy))):d.rect.height
  if(d.resize) preview.value=width>d.col*1.5?'wide':height<(ROW_H+FULL_H)/2?'mini':'square'
  else reorder(d)
  Object.assign(d.el.style,{position:'fixed',left:left+'px',top:d.rect.top+(d.resize?0:dy)+'px',
    width:width+'px',height:height+'px',zIndex:'8',pointerEvents:'none',boxShadow:'0 10px 28px rgba(0,0,0,0.12)'})
}
function swallow(event:MouseEvent){event.preventDefault();event.stopImmediatePropagation()}
function release(event:PointerEvent){
  if(event.pointerId!==drag?.pointer) return
  if(active.value && preview.value) layout.value.sizes[drag.id]=preview.value
  stopDrag()
}
function cancelDrag(){
  if(drag && active.value) layout.value.order=drag.order
  stopDrag()
}
function stopDrag(){
  window.clearTimeout(drag?.holdTimer)
  cancelAnimationFrame(frame)
  if(active.value && drag){
    drag.el.removeAttribute('style')
    window.addEventListener('click',swallow,{capture:true,once:true})
    window.setTimeout(()=>window.removeEventListener('click',swallow,true),100)
  }
  active.value=''
  preview.value=undefined
  drag=undefined
  window.removeEventListener('touchmove',preventLampScroll)
  window.removeEventListener('pointermove',move)
  window.removeEventListener('pointerup',release)
  window.removeEventListener('pointercancel',cancelDrag)
  window.removeEventListener('blur',cancelDrag)
}
onBeforeUnmount(()=>{cancelDrag();window.removeEventListener('keydown',escape)})
</script>

<template>
  <OverviewCard v-if="!opened" :id="LIGHTING_CARD_ID" title="灯光"
    :active="litRooms>0" :summary="summary(all,true)" :disabled="blocked(all)" :groups="overviewGroups"
    :card-size="cardSize" :card-editing="cardEditing" :card-selected="cardSelected"
    @open="open" @power="id=>power(id ? groups.get(id)?.lamps ?? [] : all)"
    @edit="emit('edit')" @select="emit('select')" @resize="emit('resize')"
    @drag="(event,resize,el)=>emit('drag',event,resize,el)"/>

  <!-- Full-screen Lighting Screen (Clean Mi Home proportions) -->
  <div v-else class="panel lighting-screen" ref="panel" :class="{editing,dragging:active,resizing:preview}" @scroll="compact=!!panel && panel.scrollTop>46">
    <div class="content" :inert="!!sheet">
      <div class="top">
        <button class="nav-icon" :aria-label="editing?'取消编辑':'返回首页'" @click="back">
          <component :is="editing && active?X:ArrowLeft" :size="22" :stroke-width="1.8"/>
        </button>
        <b v-if="editing" class="top-title">已选择 {{chosen.length}}</b>
        <b v-else-if="compact" class="top-title">灯光</b>
        <button v-if="editing" class="nav-icon done-icon" aria-label="完成" @click="done(true)">
          <Check :size="23" :stroke-width="2.2"/>
        </button>
      </div>

      <div class="row title">
        <h1>灯光</h1>
        <div class="batch-group">
          <button
            v-for="t in (['on','off'] as const)"
            :key="t"
            class="batch-btn"
            :disabled="editing || blocked(all)"
            @click="power(all,t)"
          >{{t==='on'?'全开':'全关'}}</button>
        </div>
      </div>

      <div class="anchor">
        <div class="strip">
          <button v-for="[id,g] in groups" :key="id" class="anchor-pill" :class="{bright:lit(g.lamps)>0}" @click="jump(id)">
            {{short(g.name)}}
          </button>
        </div>
      </div>

      <div v-for="[id,g] in groups" :key="id" class="zone" :ref="el=>setSection(id,el)">
        <div class="row heading">
          <div class="zone-title">
            <b>{{short(g.name)}}</b>
            <small :class="{lit:lit(g.lamps)>0}">{{summary(g.lamps)}}</small>
          </div>
          <button v-if="editing" class="batch-btn select-btn" @click="select(g.lamps)">
            {{g.lamps.every(l=>selected.has(l.item.id))?'取消全选':'全选'}}
          </button>
          <div v-else class="batch-group">
            <button
              v-for="t in (['on','off'] as const)"
              :key="t"
              class="batch-btn"
              :disabled="blocked(g.lamps)"
              :aria-label="g.name+(t==='on'?'全开':'全关')"
              @click="power(g.lamps,t)"
            >{{t==='on'?'全开':'全关'}}</button>
          </div>
        </div>
        <div class="lamps">
          <div v-for="{item,name} in g.lamps" :key="item.id" class="slot" :class="[size(item),{moving:active===item.id}]">
            <LightCard :item="item" :name="name" :room="short(g.name)" :size="active===item.id && preview?preview:size(item)"
              :editing="editing" :selected="selected.has(item.id)" in-group @edit="edit(item.id)" @select="select([{item,name}])"
              @detail="showDetail(item.id)" @resize="selected.add(item.id);sheet='size'" @drag="(event,resize,el)=>startDrag(event,resize,item.id,id,el)"/>
          </div>
        </div>
      </div>
    </div>

    <!-- Editing Bottom Toolbar -->
    <div v-if="editing" class="tools" :inert="!!sheet">
      <a :href="home+'/config/automation/dashboard'" target="_blank" rel="noopener noreferrer"><Hexagon :size="20" :stroke-width="1.8"/><span>自动化</span></a>
      <button :disabled="!chosen.length" @click="sheet='control'"><MousePointerClick :size="20" :stroke-width="1.8"/><span>手动控制</span></button>
      <button :disabled="!chosen.length" @click="sheet='size'"><ArrowLeftRight :size="20" :stroke-width="1.8"/><span>切换大小</span></button>
      <button :disabled="!chosen.length" @click="sheet='move'"><Move :size="20" :stroke-width="1.8"/><span>移动设备</span></button>
      <button @click="sheet='more'"><CircleEllipsis :size="20" :stroke-width="1.8"/><span>更多</span></button>
    </div>

    <!-- Modal Sheet -->
    <div v-if="sheet" class="mask" :class="{full:sheet==='move'}" @click.self="sheet=''">
      <div v-sheet-dismiss="sheet==='move' ? false : () => { sheet = '' }" class="sheet" role="dialog" aria-modal="true">
        <div class="sheet-sticky-top">
          <div v-if="sheet!=='move'" class="sheet-grabber" aria-hidden="true"></div>
          <div class="row sheet-head">
            <button class="sheet-back" aria-label="返回灯光" @click="sheet=''"><ArrowLeft :size="20" :stroke-width="1.8"/></button>
            <b>{{sheet==='detail'?detail?.name:sheet==='move'?'移动设备':sheet==='size'?'切换大小':sheet==='control'?'手动控制':'更多'}}</b>
          </div>
        </div>

        <template v-if="sheet==='move'">
          <div class="sheet-list">
            <button v-for="[id,name] in destinations" :key="id" class="sheet-item" :disabled="currentRoom(id)" @click="moveRoom(id)">
              <span class="sheet-item-title">{{short(name)}}<em v-if="currentRoom(id)" class="current-tag">当前</em></span>
              <small>{{groups.get(id)?.lamps.length ?? 0}} 盏灯</small>
            </button>
          </div>
          <form class="new-room-form" @submit.prevent="moveRoom('')">
            <input v-model="newRoom" placeholder="输入新房间名称" maxlength="30" aria-label="新房间名称"/>
            <button class="btn-primary new-room-btn" :disabled="!newRoom.trim()"><Plus :size="16"/>移动到新房间</button>
          </form>
        </template>

        <template v-else-if="sheet==='size'">
          <div class="sheet-list">
            <button class="sheet-item" @click="applySize('wide')">
              <span class="sheet-item-title">通栏大卡</span>
              <small>横跨两列，支持卡片内直接调光</small>
            </button>
            <button class="sheet-item" @click="applySize('square')">
              <span class="sheet-item-title">半宽中卡</span>
              <small>标准方形灯卡，带独立开关按钮</small>
            </button>
            <button class="sheet-item" @click="applySize('mini')">
              <span class="sheet-item-title">半宽小卡</span>
              <small>紧凑高度，轻点整卡即可开关</small>
            </button>
          </div>
        </template>

        <template v-else-if="sheet==='control'">
          <div class="sheet-list">
            <button class="sheet-item" :disabled="blocked(chosen)" @click="power(chosen,'on');sheet=''">
              <span class="sheet-item-title">开启所选灯光</span>
              <small>共 {{chosen.length}} 盏</small>
            </button>
            <button class="sheet-item" :disabled="blocked(chosen)" @click="power(chosen,'off');sheet=''">
              <span class="sheet-item-title">关闭所选灯光</span>
              <small>共 {{chosen.length}} 盏</small>
            </button>
          </div>
        </template>

        <template v-else-if="sheet==='more'">
          <div class="sheet-list">
            <button class="sheet-item" @click="select(all)">
              <span class="sheet-item-title">{{chosen.length===all.length?'取消全选':'全选灯光'}}</span>
            </button>
            <button class="sheet-item" :disabled="!chosen.length" @click="applySize()">
              <span class="sheet-item-title">恢复所选卡片默认大小</span>
            </button>
            <button class="sheet-item" :disabled="!chosen.length" @click="resetRooms">
              <span class="sheet-item-title">恢复所选灯光原房间</span>
            </button>
            <button class="sheet-item" @click="layout.order=[];sheet=''">
              <span class="sheet-item-title">恢复默认排序</span>
            </button>
          </div>
        </template>

        <template v-else-if="detail">
          <div class="detail-panel">
            <button
              class="detail-power"
              :class="{on:detail.item.value==='on'}"
              :disabled="blocked([detail])"
              @click="power([detail])"
            >
              <Power :size="18" :stroke-width="2.1"/>
              <span>{{detail.item.value==='on'?'灯光已开启 · 点击关闭':'灯光已关闭 · 点击开启'}}</span>
            </button>

            <fieldset v-if="detail.item.light.dimmable || detail.item.light.temperature || detail.item.light.color || detail.item.light.effects.length" class="sliders" :disabled="blocked([detail]) || detail.item.value!=='on'">
              <div v-if="detail.item.light.dimmable" class="slider-group">
                <div class="slider-head">
                  <span class="slider-label"><Sun :size="15"/>亮度</span>
                  <b class="slider-val">{{detailBrightness ?? detail.item.light.percent ?? '—'}}%</b>
                </div>
                <div class="detail-slider">
                  <div class="detail-track" :style="{'--ratio':String(detailBrightRatio)}">
                    <div class="detail-fill"></div>
                    <div class="detail-thumb"></div>
                  </div>
                  <input
                    class="detail-native"
                    type="range"
                    min="1"
                    max="100"
                    :value="detailBrightPercent"
                    aria-label="亮度"
                    @input="previewDetail($event,'brightness')"
                    @change="change($event,'brightness')"
                    @pointercancel="clearDetailPreview"
                    @blur="clearDetailPreview"
                  />
                </div>
              </div>

              <div v-if="detail.item.light.temperature" class="slider-group">
                <div class="slider-head">
                  <span class="slider-label"><Thermometer :size="15"/>色温</span>
                  <b class="slider-val">{{detailKelvin ?? detail.item.light.temperature.value ?? '—'}} K</b>
                </div>
                <div class="detail-slider">
                  <div class="detail-track temp-track" :style="{'--ratio':String(detailTempRatio)}">
                    <div class="detail-thumb"></div>
                  </div>
                  <input
                    class="detail-native"
                    type="range"
                    :min="detail.item.light.temperature.min"
                    :max="detail.item.light.temperature.max"
                    :value="detailKelvin ?? detail.item.light.temperature.value"
                    aria-label="色温"
                    @input="previewDetail($event,'color_temp_kelvin')"
                    @change="change($event,'color_temp_kelvin')"
                    @pointercancel="clearDetailPreview"
                    @blur="clearDetailPreview"
                  />
                </div>
                <span class="temp-scale"><span>暖光</span><span>自然</span><span>冷白</span></span>
              </div>

              <CapColorControl
                v-if="detail.item.light.color || detail.item.light.effects.length"
                :light="detail.item.light"
                :disabled="blocked([detail]) || detail.item.value!=='on'"
                @color="hs => setLightColor(detail!.item.id, hs)"
                @effect="name => setLightEffect(detail!.item.id, name)"
              />
            </fieldset>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.row,
.entry,
.strip,
.top,
.tools {
  display: flex;
  align-items: center;
  gap: 8px;
}

.panel {
  color: var(--ink-primary);
  font-size: 15px;
}

small {
  display: block;
  font-size: 12px;
  color: var(--ink-muted);
  margin-top: 2px;
}

small.lit {
  color: #c28012;
  font-weight: 500;
}

.strip {
  overflow-x: auto;
  scrollbar-width: none;
}

.strip::-webkit-scrollbar {
  display: none;
}

/* Fullscreen Lighting Panel — Mi Home clean neutral surface */
:global(body:has(.panel.lighting-screen)) {
  overflow: hidden;
}

.panel {
  --safe: env(safe-area-inset-top, 0px);
  position: fixed;
  inset: 0;
  z-index: 10;
  overflow-y: auto;
  overscroll-behavior: contain;
  background-color: var(--bg-top);
  background-image: var(--apple-wallpaper);
  background-attachment: fixed;
  scrollbar-width: none;
}

.panel::-webkit-scrollbar {
  display: none;
}

.content {
  max-width: 720px;
  margin: auto;
  padding: 0 var(--shell-x) calc(44px + env(safe-area-inset-bottom));
}

.editing .content {
  padding-bottom: calc(104px + env(safe-area-inset-bottom));
}

.top,
.anchor {
  position: sticky;
  margin: 0 calc(-1 * var(--shell-x));
  background: rgba(237, 242, 242, 0.88);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}

.top {
  top: 0;
  z-index: 5;
  height: calc(48px + var(--safe));
  padding: var(--safe) 4px 0;
  justify-content: space-between;
}

.editing .top {
  background: #edf2f2;
}

.top-title {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font-weight: 600;
  font-size: 17px;
  color: var(--ink-primary);
}

.nav-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: var(--ink-primary);
}

.done-icon {
  color: var(--teal-600);
}

.title {
  padding: 6px 2px 14px;
  justify-content: space-between;
}

.title h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.2;
  color: var(--ink-primary);
}

.batch-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.batch-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  height: 31px;
  padding: 0 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: var(--card-ring), 0 1px 4px rgba(18, 42, 46, 0.03);
}

.batch-btn.select-btn {
  min-width: 78px;
}

.panel .row button:disabled {
  opacity: 0.35;
}

.anchor {
  top: calc(48px + var(--safe));
  z-index: 4;
  padding: 4px 0 12px;
}

.anchor .strip {
  padding: 0 12px;
  gap: 8px;
}

.anchor-pill {
  flex: none;
  min-width: calc((100% - 24px) / 4);
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 10px 12px 15px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 1px 4px rgba(18, 42, 46, 0.03);
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  transition: background-color 180ms ease, box-shadow 180ms ease;
}

.anchor-pill.bright {
  background: #ffffff;
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(223, 142, 34, 0.18), 0 2px 8px rgba(223, 142, 34, 0.06);
}

.anchor-pill::after {
  content: '';
  position: absolute;
  bottom: 6px;
  width: 12px;
  height: 3px;
  border-radius: 3px;
  background: rgba(18, 42, 46, 0.12);
  transition: background-color 180ms ease;
}

.anchor-pill.bright::after {
  background: var(--amber-500);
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

.heading {
  padding: 20px 2px 12px;
  justify-content: space-between;
}

.zone-title {
  margin-right: auto;
}

.zone-title b {
  font-size: 16px;
  font-weight: 600;
  color: var(--ink-primary);
}

/* 2-col 62px-row 10px-gap grid synced with drag & resize constants */
.lamps {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 62px;
  gap: 10px;
  grid-auto-flow: row;
}

.slot {
  min-width: 0;
  grid-row: span 2;
}

.slot.wide {
  grid-column: span 2;
}

.slot.mini {
  grid-row: span 1;
}

.slot > .lamp {
  width: 100%;
  height: 100%;
}

.slot.moving {
  border-radius: 20px;
  outline: 1.5px dashed rgba(0, 0, 0, 0.16);
  outline-offset: -2px;
}

.resizing .slot:not(.moving),
.resizing .heading {
  opacity: 0.25;
}

.dragging {
  user-select: none;
}

/* Editing Bottom Tools */
.tools {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 9;
  justify-content: center;
  padding: 9px 6px calc(12px + env(safe-area-inset-bottom));
  gap: 0;
  background: rgba(246, 250, 250, 0.94);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-top: 1px solid rgba(20, 56, 60, 0.08);
}

.tools button,
.tools a {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 20%;
  max-width: 112px;
  padding: 4px 0;
  color: var(--ink-primary);
  text-decoration: none;
  font-size: 11px;
  font-weight: 500;
}

/* Modal Sheet */
.mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.36);
  z-index: 15;
  display: flex;
  align-items: end;
  justify-content: center;
  animation: fade-in 160ms ease;
}

.sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  background: #ffffff;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 24px 24px 0 0;
  animation: slide-up 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(20, 56, 60, 0.14);
  margin: 0 auto 10px;
}

.sheet-head {
  gap: 12px;
}

.sheet-head b {
  font-size: 17px;
  font-weight: 600;
  color: var(--ink-primary);
}

.sheet-back {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: #eef3f3;
  color: var(--ink-primary);
}

.sheet-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sheet-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  padding: 13px 15px;
  border-radius: 14px;
  background: #f3f6f6;
  text-align: left;
}

.sheet-item-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 500;
  color: var(--ink-primary);
}

.current-tag {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--teal-100);
  color: var(--teal-700);
}

.full {
  background: var(--bg-mid);
  align-items: start;
}

.full .sheet {
  max-height: 100%;
  min-height: 100%;
  border-radius: 0;
  padding-top: 0;
  animation: none;
}

.full .sheet .sheet-sticky-top {
  padding-top: calc(14px + var(--safe));
}

.new-room-form {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
}

.new-room-form input {
  flex: 1;
  min-width: 0;
  padding: 11px 14px;
  border: 1px solid var(--border-default);
  border-radius: 14px;
  background: #f3f6f6;
  font-size: 15px;
  color: var(--ink-primary);
}

.new-room-form input:focus {
  outline: none;
  background: #ffffff;
  border-color: var(--teal-600);
}

.new-room-btn {
  padding: 11px 15px;
  flex: none;
}

/* Light Detail Sheet with Inset Pill Sliders */
.detail-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.detail-power {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 14px 18px;
  border-radius: 16px;
  background: #eef3f3;
  color: var(--ink-primary);
  font-size: 15px;
  font-weight: 600;
}

.detail-power.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.sliders {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0;
  margin: 0;
  border: 0;
}

.sliders:disabled {
  opacity: 0.45;
}

.slider-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 15px;
  border-radius: 18px;
  background: #f3f6f6;
}

.slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.slider-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.slider-val {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.detail-slider {
  position: relative;
  height: 36px;
  display: flex;
  align-items: center;
}

.detail-track {
  position: relative;
  width: 100%;
  height: 28px;
  border-radius: 999px;
  background: #e6e7ea;
  overflow: hidden;
  pointer-events: none;
}

.detail-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(28px + (100% - 28px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, #ffbd2e, #ffca4d);
}

.temp-track {
  background: linear-gradient(90deg, #ffb157 0%, #ffe8bf 40%, #fffdf8 68%, #cbe4ff 100%);
}

.detail-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 28px) * var(--ratio));
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
}

.detail-native {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.temp-scale {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: #8c8e94;
}

@keyframes fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes slide-up {
  from { transform: translateY(20px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
