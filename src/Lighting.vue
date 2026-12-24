<script setup lang="ts">
import {computed,nextTick,ref,watch,onBeforeUnmount} from 'vue'
import {
  ArrowLeft,Check,ChevronsUpDown,Lightbulb,Move,MousePointerClick,
  CircleEllipsis,ArrowLeftRight,Hexagon,X,Power,Sun,Thermometer,Plus
} from 'lucide-vue-next'
import LightCard from './LightCard.vue'
import {home,notice,status,toggleRoomLights,adjustLight,type cards,type LightItem} from './home'
import {useLampLayout,type Size} from './lampLayout'
import {LIGHTING_CARD_ID} from './cardLayout'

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
  else open()
}
const {layout,warning,begin,finish}=useLampLayout()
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
    if(!card.isLamp) continue
    const items=card.items.filter((item):item is LightItem=>!!item.light)
    for(const item of items){
      const target=layout.value.rooms[item.id]
      const id=target && destinations.value.has(target)?target:card.roomKey
      const group=map.get(id) ?? {name:destinations.value.get(id) ?? card.room,lamps:[]}
      group.lamps.push({item,name:items.length===1?card.name:item.name})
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
  begin()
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
function open(){
  previousY=window.scrollY
  opened.value=true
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
  col:number,right:number,order:string[],el:HTMLElement}
let drag:Drag|undefined
const active=ref('')
const preview=ref<Size>()
let frame=0
let lastY=0
function startDrag(event:PointerEvent,resize:boolean,id:string,room:string,el:HTMLElement){
  if(drag || !editing.value) return
  const grid=el.closest<HTMLElement>('.lamps')
  if(!grid) return
  drag={id,room,resize,pointer:event.pointerId,x:event.clientX,y:event.clientY,rect:el.getBoundingClientRect(),
    col:(grid.clientWidth-GAP)/2,right:grid.getBoundingClientRect().right,order:layout.value.order,el}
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
    if(event.pointerType==='touch' && !d.resize && !selected.value.has(d.id)){cancelDrag();return}
    active.value=d.id
    selected.value.add(d.id)
    d.el.setPointerCapture(event.pointerId)
    if(!d.resize) frame=requestAnimationFrame(autoScroll)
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
  cancelAnimationFrame(frame)
  if(active.value && drag){
    drag.el.removeAttribute('style')
    window.addEventListener('click',swallow,{capture:true,once:true})
    window.setTimeout(()=>window.removeEventListener('click',swallow,true),100)
  }
  active.value=''
  preview.value=undefined
  drag=undefined
  window.removeEventListener('pointermove',move)
  window.removeEventListener('pointerup',release)
  window.removeEventListener('pointercancel',cancelDrag)
  window.removeEventListener('blur',cancelDrag)
}
onBeforeUnmount(()=>{cancelOverviewHold();cancelDrag();window.removeEventListener('keydown',escape)})
</script>

<template>
  <!-- Home Dashboard Overview Card -->
  <div
    v-if="!opened"
    class="overview"
    :class="[cardSize,{'lit-any':litRooms>0,editing:cardEditing,selected:cardSelected}]"
    :data-card="LIGHTING_CARD_ID"
    @pointerdown="startOverview"
    @pointermove="moveOverview"
    @pointercancel="cancelOverviewHold"
    @pointerup="cancelOverviewHold"
    @touchmove="overviewHeld && cardEditing && cardSelected && $event.cancelable && $event.preventDefault()"
    @contextmenu.prevent
    @click="activateOverview"
  >
    <span class="fixture-icon" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <path d="M20 5v5" stroke="#5b6166" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M9 26.5C9 18.5 13.8 11.5 20 11.5s11 7 11 15H9Z" :fill="litRooms>0 ? '#2c3135' : '#3a4045'"/>
        <ellipse cx="20" cy="27" rx="10.5" ry="2.6" :fill="litRooms>0 ? '#ffcf5c' : '#d8dce0'"/>
        <ellipse v-if="litRooms>0" cx="20" cy="29.5" rx="7.5" ry="2.2" fill="#ffe699" opacity="0.7"/>
      </svg>
    </span>

    <button class="entry-copy" @keydown.enter.shift.prevent.stop="emit('edit')" @click.stop="activateOverview">
      <b>灯光</b>
      <small :class="{lit:litRooms>0}">{{summary(all,true)}}</small>
    </button>

    <button
      v-if="cardEditing"
      class="overview-tick"
      :aria-label="'选择灯光卡片'"
      :aria-pressed="cardSelected"
      @click.stop="activateOverview"
    >
      <Check v-if="cardSelected" :size="13" :stroke-width="3"/>
    </button>
    <button
      v-else
      class="bulb master-bulb"
      :class="{lit:litRooms>0}"
      :disabled="blocked(all)"
      :aria-label="litRooms?'关闭全屋灯光':'开启全屋灯光'"
      @click.stop="power(all)"
    >
      <Lightbulb :size="cardSize==='mini'?15:18" :fill="litRooms>0?'currentColor':'none'" :stroke-width="2"/>
    </button>

    <div v-if="cardSize==='wide'" class="strip room-strip" @click.stop>
      <button
        v-for="[id,g] in groups"
        :key="id"
        class="room-chip"
        :class="{bright:lit(g.lamps)>0}"
        :disabled="cardEditing || blocked(g.lamps)"
        :aria-label="(lit(g.lamps)?'关闭':'开启')+g.name+'灯光'"
        :aria-pressed="!!lit(g.lamps)"
        @click.stop="power(g.lamps)"
      >
        <span class="bulb mini-bulb" :class="{lit:lit(g.lamps)>0}">
          <Lightbulb :size="14" :fill="lit(g.lamps)>0?'currentColor':'none'" :stroke-width="2.1"/>
        </span>
        <span class="room-chip-name">{{short(g.name)}}</span>
      </button>
    </div>

    <button
      v-if="cardEditing"
      class="handle"
      aria-label="调整灯光卡片大小"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>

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
        <p v-if="warning || notice || status!=='已连接'" role="status" class="panel-status">{{warning || notice || status}}</p>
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
              :editing="editing" :selected="selected.has(item.id)" @edit="edit(item.id)" @select="select([{item,name}])"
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
      <div class="sheet" role="dialog" aria-modal="true">
        <div v-if="sheet!=='move'" class="sheet-grabber" aria-hidden="true"></div>
        <div class="row sheet-head">
          <button class="sheet-back" aria-label="返回灯光" @click="sheet=''"><ArrowLeft :size="20" :stroke-width="1.8"/></button>
          <b>{{sheet==='detail'?detail?.name:sheet==='move'?'移动设备':sheet==='size'?'切换大小':sheet==='control'?'手动控制':'更多'}}</b>
        </div>

        <template v-if="sheet==='move'">
          <p class="sheet-tip">只调整栖光灯光分组，点右上角对勾后保存。</p>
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

            <fieldset class="sliders" :disabled="blocked([detail]) || detail.item.value!=='on'">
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
            </fieldset>

            <p v-if="notice" class="detail-notice">{{notice}}</p>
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

.overview,
.panel {
  color: #1a1a1a;
  font-size: 15px;
}

/* Home Dashboard Overview Card */
.overview {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
  cursor: pointer;
  transition: box-shadow 200ms ease, background-color 200ms ease;
}

.overview.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px #00c48c, 0 4px 16px rgba(0, 196, 140, 0.14);
}

.overview button:active:not(:disabled) {
  transform: none;
}

.fixture-icon {
  position: absolute;
  top: 14px;
  left: 14px;
  width: 38px;
  height: 38px;
  display: block;
}

.fixture-icon svg {
  width: 100%;
  height: 100%;
  display: block;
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

.overview.mini .fixture-icon {
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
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

.bulb {
  display: grid;
  place-items: center;
  border-radius: 50%;
  flex: none;
  background: #e6e7ea;
  color: #6b7280;
  transition: background-color 180ms ease, color 180ms ease, transform 140ms var(--ease-out);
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
  width: 26px;
  height: 26px;
}

.bulb.lit {
  background: #ffb900;
  color: #ffffff;
}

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

.strip {
  overflow-x: auto;
  scrollbar-width: none;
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
  gap: 6px;
  padding: 5px 12px 5px 5px;
  border-radius: 999px;
  background: #f2f4f5;
  font-size: 13px;
  font-weight: 500;
  color: #4b5563;
}

.room-chip.bright {
  background: #ffffff;
  color: #1a1a1a;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
}

.room-chip-name {
  white-space: nowrap;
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
  background: #f2f3f5;
  scrollbar-width: none;
}

.panel::-webkit-scrollbar {
  display: none;
}

.content {
  max-width: 720px;
  margin: auto;
  padding: 0 12px calc(44px + env(safe-area-inset-bottom));
}

.editing .content {
  padding-bottom: calc(104px + env(safe-area-inset-bottom));
}

.top,
.anchor {
  position: sticky;
  margin: 0 -12px;
  background: #f2f3f5;
}

.top {
  top: 0;
  z-index: 5;
  height: calc(48px + var(--safe));
  padding: var(--safe) 4px 0;
  justify-content: space-between;
}

.editing .top {
  background: #f7f8fa;
}

.top-title {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  font-weight: 500;
  font-size: 17px;
  color: #1a1a1a;
}

.nav-icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: #1f1f1f;
}

.done-icon {
  color: #00b884;
}

.title {
  padding: 6px 2px 16px;
  justify-content: space-between;
}

.title h1 {
  margin: 0;
  font-size: 30px;
  font-weight: 400;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: #1a1a1a;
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
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 400;
  background: #e5e6e8;
  color: #222222;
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
  font-size: 14px;
  font-weight: 400;
  color: #222222;
}

.anchor-pill::after {
  content: '';
  position: absolute;
  bottom: 6px;
  width: 12px;
  height: 3px;
  border-radius: 3px;
  background: #e2e3e6;
  transition: background-color 180ms ease;
}

.anchor-pill.bright::after {
  background: #00c48c;
}

.panel-status {
  margin: 8px 12px 0;
  padding: 8px 12px;
  border-radius: 12px;
  background: #ffffff;
  color: #8c6b26;
  font-size: 12.5px;
}

.anchor + .zone::before {
  content: '';
  display: block;
  height: 1px;
  margin: 2px 2px 0;
  background: #e3e4e7;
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
  font-weight: 500;
  color: #1a1a1a;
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
  background: rgba(250, 250, 251, 0.94);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-top: 1px solid #e6e7ea;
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
  color: #1a1a1a;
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
  max-height: 85dvh;
  background: #ffffff;
  padding: 10px 20px calc(22px + env(safe-area-inset-bottom));
  overflow: auto;
  border-radius: 24px 24px 0 0;
  animation: slide-up 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 12px;
}

.sheet-head {
  margin-bottom: 14px;
  gap: 12px;
}

.sheet-head b {
  font-size: 17px;
  font-weight: 600;
  color: #1a1a1a;
}

.sheet-back {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: #f2f3f5;
  color: #1f1f1f;
}

.sheet-tip {
  margin: 0 0 12px;
  font-size: 13px;
  color: #6b7280;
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
  background: #f5f6f8;
  text-align: left;
}

.sheet-item-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 500;
  color: #1a1a1a;
}

.current-tag {
  font-style: normal;
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  background: #e2f7f0;
  color: #009c6e;
}

.full {
  background: #f2f3f5;
  align-items: start;
}

.full .sheet {
  max-height: 100%;
  min-height: 100%;
  border-radius: 0;
  padding-top: calc(14px + var(--safe));
  animation: none;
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
  border: 1px solid #dfe2e6;
  border-radius: 14px;
  background: #f7f8fa;
  font-size: 15px;
}

.new-room-form input:focus {
  outline: none;
  background: #ffffff;
  border-color: #00c48c;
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
  background: #f2f3f5;
  color: #1a1a1a;
  font-size: 15px;
  font-weight: 600;
}

.detail-power.on {
  background: #00c48c;
  color: #ffffff;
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
  background: #f5f6f8;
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
  color: #55585e;
}

.slider-val {
  font-size: 14px;
  font-weight: 600;
  color: #1a1a1a;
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

.detail-notice {
  margin: 0;
  padding: 9px 12px;
  border-radius: 12px;
  background: #f5f6f8;
  color: #8c6b26;
  font-size: 13px;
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
