<script setup lang="ts">
import {computed,nextTick,ref,watch,onBeforeUnmount} from 'vue'
import {ArrowLeft,Check,Lightbulb,Move,MousePointerClick,CircleEllipsis,ArrowLeftRight,Hexagon,X} from 'lucide-vue-next'
import LightCard from './LightCard.vue'
import {home,notice,status,toggleRoomLights,adjustLight,type cards,type LightItem} from './home'
import {useLampLayout,type Size} from './lampLayout'

type Card=(typeof cards.value)[number] & {roomKey:string}
type Lamp={item:LightItem,name:string}
type Room={name:string,lamps:Lamp[]}
const props=defineProps<{cards:Card[],rooms:Map<string,string>}>()
const opened=defineModel<boolean>('opened',{required:true})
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
function change(event:Event,field:'brightness'|'color_temp_kelvin'){
  if(detail.value) void adjustLight(detail.value.item.id,field,(event.target as HTMLInputElement).valueAsNumber)
}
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
    col:(grid.clientWidth-8)/2,right:grid.getBoundingClientRect().right,order:layout.value.order,el}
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
  const width=d.resize?Math.max(d.col,Math.min(d.col*2+8,d.rect.width+dx)):d.rect.width
  const left=d.resize?Math.min(d.rect.left,d.right-width):d.rect.left+dx
  const height=d.resize?(width>d.col*1.5?128:Math.max(60,Math.min(128,d.rect.height+dy))):d.rect.height
  if(d.resize) preview.value=width>d.col*1.5?'wide':height<94?'mini':'square'
  else reorder(d)
  Object.assign(d.el.style,{position:'fixed',left:left+'px',top:d.rect.top+(d.resize?0:dy)+'px',
    width:width+'px',height:height+'px',zIndex:'8',pointerEvents:'none',boxShadow:'0 5px 22px #0002'})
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
onBeforeUnmount(()=>{cancelDrag();window.removeEventListener('keydown',escape)})
</script>
<template>
  <div v-if="!opened" class="overview">
    <div class="row">
      <button class="entry" @click="open">
        <span class="pendant" aria-hidden="true"></span>
        <span><b>灯光</b><small>{{summary(all,true)}}</small></span>
      </button>
      <button class="bulb" :class="{lit:litRooms}" :disabled="blocked(all)" :aria-label="litRooms?'关闭全屋灯光':'开启全屋灯光'" @click="power(all)"><Lightbulb :size="19" fill="currentColor"/></button>
    </div>
    <div class="strip">
      <button v-for="[id,g] in groups" :key="id" :class="{bright:lit(g.lamps)}" :disabled="blocked(g.lamps)"
        :aria-label="(lit(g.lamps)?'关闭':'开启')+g.name+'灯光'" :aria-pressed="!!lit(g.lamps)" @click="power(g.lamps)">
        <span class="bulb" :class="{lit:lit(g.lamps)}"><Lightbulb :size="18" fill="currentColor"/></span>{{short(g.name)}}
      </button>
    </div>
  </div>
  <div v-else class="panel lighting-screen" ref="panel" :class="{editing,dragging:active,resizing:preview}" @scroll="compact=!!panel && panel.scrollTop>46">
    <div class="content" :inert="!!sheet">
      <div class="top">
        <button :aria-label="editing?'取消编辑':'返回首页'" @click="back"><component :is="editing && active?X:ArrowLeft" :size="21"/></button>
        <b v-if="editing">已选择{{chosen.length}}</b><b v-else-if="compact">灯光</b>
        <button v-if="editing" aria-label="完成" @click="done(true)"><Check :size="24"/></button>
      </div>
      <div class="row title">
        <h1>灯光</h1>
        <button v-for="t in (['on','off'] as const)" :key="t" :disabled="editing || blocked(all)" @click="power(all,t)">{{t==='on'?'全开':'全关'}}</button>
      </div>
      <div class="anchor">
        <div class="strip">
          <button v-for="[id,g] in groups" :key="id" :class="{bright:lit(g.lamps)}" @click="jump(id)">{{short(g.name)}}</button>
        </div>
        <p v-if="warning || notice || status!=='已连接'" role="status">{{warning || notice || status}}</p>
      </div>
      <div v-for="[id,g] in groups" :key="id" class="zone" :ref="el=>setSection(id,el)">
        <div class="row heading">
          <div><b>{{short(g.name)}}</b><small>{{summary(g.lamps)}}</small></div>
          <button v-if="editing" class="select" @click="select(g.lamps)">{{g.lamps.every(l=>selected.has(l.item.id))?'取消全选':'全选'}}</button>
          <template v-else>
            <button v-for="t in (['on','off'] as const)" :key="t" :disabled="blocked(g.lamps)" :aria-label="g.name+(t==='on'?'全开':'全关')" @click="power(g.lamps,t)">{{t==='on'?'全开':'全关'}}</button>
          </template>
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
    <div v-if="editing" class="tools" :inert="!!sheet">
      <a :href="home+'/config/automation/dashboard'" target="_blank" rel="noopener noreferrer"><Hexagon/>自动化</a>
      <button :disabled="!chosen.length" @click="sheet='control'"><MousePointerClick/>手动控制</button>
      <button :disabled="!chosen.length" @click="sheet='size'"><ArrowLeftRight/>切换大小</button>
      <button :disabled="!chosen.length" @click="sheet='move'"><Move/>移动设备</button>
      <button @click="sheet='more'"><CircleEllipsis/>更多</button>
    </div>
    <div v-if="sheet" class="mask" :class="{full:sheet==='move'}" @click.self="sheet=''">
      <div class="sheet" role="dialog" aria-modal="true">
        <div class="row">
          <button aria-label="返回灯光" @click="sheet=''"><ArrowLeft :size="20"/></button>
          <b>{{sheet==='detail'?detail?.name:sheet==='move'?'移动设备':sheet==='size'?'切换大小':sheet==='control'?'手动控制':'更多'}}</b>
        </div>
        <template v-if="sheet==='move'">
          <small>只调整栖光灯光分组，点右上角对勾后保存。</small>
          <button v-for="[id,name] in destinations" :key="id" :disabled="currentRoom(id)" @click="moveRoom(id)">
            <span>{{short(name)}}{{currentRoom(id)?'（当前）':''}}
              <small>{{groups.get(id)?.lamps.length ?? 0}} 盏灯</small></span>
          </button>
          <form class="row" @submit.prevent="moveRoom('')"><input v-model="newRoom" placeholder="新房间名称" maxlength="30" aria-label="新房间名称"/><button :disabled="!newRoom.trim()">＋ 移动到新房间</button></form>
        </template>
        <template v-else-if="sheet==='size'">
          <button @click="applySize('wide')">通栏大卡</button>
          <button @click="applySize('square')">半宽中卡</button>
          <button @click="applySize('mini')">半宽小卡</button>
        </template>
        <template v-else-if="sheet==='control'">
          <button :disabled="blocked(chosen)" @click="power(chosen,'on');sheet=''">开启所选灯光</button>
          <button :disabled="blocked(chosen)" @click="power(chosen,'off');sheet=''">关闭所选灯光</button>
        </template>
        <template v-else-if="sheet==='more'">
          <button @click="select(all)">{{chosen.length===all.length?'取消全选':'全选灯光'}}</button>
          <button :disabled="!chosen.length" @click="applySize()">恢复所选卡片默认大小</button>
          <button :disabled="!chosen.length" @click="resetRooms">恢复所选灯光原房间</button>
          <button @click="layout.order=[];sheet=''">恢复默认排序</button>
        </template>
        <template v-else-if="detail">
          <button :disabled="blocked([detail])" @click="power([detail])">{{detail.item.value==='on'?'关闭':'开启'}}</button>
          <fieldset :disabled="blocked([detail]) || detail.item.value!=='on'">
            <label v-if="detail.item.light.dimmable">亮度 {{detail.item.light.percent??'—'}}%
              <input type="range" min="1" max="100" :value="detail.item.light.percent??100" @change="change($event,'brightness')"/>
            </label>
            <label v-if="detail.item.light.temperature">色温 {{detail.item.light.temperature.value??'—'}} K
              <input type="range" :min="detail.item.light.temperature.min" :max="detail.item.light.temperature.max" :value="detail.item.light.temperature.value" @change="change($event,'color_temp_kelvin')"/>
            </label>
          </fieldset>
          <small v-if="notice">{{notice}}</small>
        </template>
      </div>
    </div>
  </div>
</template>
<style scoped>
.row,.entry,.strip,.top,.tools{display:flex;align-items:center;gap:8px}
.overview,.panel{color:#171717;font-size:15px}
.overview{background:#ffffffcf;border-radius:21px;margin-bottom:14px;padding:12px}
.overview button,.panel button{padding:0;background:transparent;color:inherit}
.entry{flex:1;text-align:left}
small{display:block;font-size:13px;color:#757575;margin-top:2px}
.pendant{width:36px;height:36px;background:linear-gradient(#111,#333 60%,#141414 84%,#ffda8f 90%,#fff2d5);clip-path:polygon(47% 2%,53% 2%,57% 24%,82% 54%,90% 85%,88% 91%,50% 96%,12% 91%,10% 85%,18% 54%,43% 24%)}
.overview .bulb{display:grid;place-items:center;width:36px;height:36px;background:#dce5e6;color:#7d8e91;border-radius:50%;flex:none}
.overview .lit{background:#ffb900;color:white}
.strip{overflow-x:auto;scrollbar-width:none}
.strip::-webkit-scrollbar{display:none}
.overview .strip{gap:12px;margin:18px -12px 0;padding-inline:12px;mask-image:linear-gradient(90deg,#000 94%,transparent)}
.overview .strip button{flex:none;min-width:42%;gap:8px;padding:6px 14px 6px 6px;background:#e6eeee;font-size:14px;font-weight:600}
.overview .strip .bright{background:white}
:global(body:has(.panel.lighting-screen)){overflow:hidden}
.panel{--safe:env(safe-area-inset-top,0px);position:fixed;inset:0;z-index:10;overflow-y:auto;overscroll-behavior:contain;background:#e8e8e8;scrollbar-width:none}
.content{max-width:700px;margin:auto;padding:0 12px calc(42px + env(safe-area-inset-bottom))}
.editing .content{padding-bottom:calc(106px + env(safe-area-inset-bottom))}
.top,.anchor{position:sticky;z-index:4;background:#e8e8e8;margin:0 -12px}
.top{top:0;height:calc(48px + var(--safe));padding:var(--safe) 10px 0;justify-content:space-between;z-index:5}
.top b{position:absolute;left:50%;transform:translateX(-50%);font-weight:500;font-size:17px}
.top button{justify-content:center;width:44px;height:44px}
.editing .top,.tools{background:#f7f7f7}
.title{height:52px;padding-left:13px}
.title h1{font-size:29px;font-weight:400;margin:0 auto 0 0}
.content>.row button,.heading button{background:#dcdcdc;min-width:49px;height:28px;font-size:12px;padding:0 12px;justify-content:center}
.panel .row button:disabled{opacity:.32}
.anchor{top:calc(48px + var(--safe));padding:6px 0}
.anchor .strip{padding:0 12px;gap:8px}
.anchor button{flex:none;min-width:calc((100% - 20px)/4);position:relative;background:#fff;justify-content:center;font-size:14px;border-radius:12px;padding:8px 14px 13px}
.anchor button:after{content:'';position:absolute;bottom:6px;width:12px;height:3px;background:#e4e4e4;border-radius:3px}
.anchor button.bright:after{background:#00c795}
.anchor p{margin:6px 16px 0}
.anchor+.zone{border-top:1px solid #ddd;margin-top:13px}
.zone{scroll-margin-top:calc(102px + var(--safe))}
.heading{padding:30px 0 12px 16px}
.heading div{margin-right:auto}
.heading b{font-size:16px;font-weight:500}
.panel .heading button.select{width:82px}
.lamps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:60px;gap:8px;grid-auto-flow:row}
.slot{min-width:0;grid-row:span 2}
.slot.wide{grid-column:span 2}
.slot.mini{grid-row:span 1}
.slot>.lamp{width:100%;height:100%}
.slot.moving{border-radius:20px;outline:1px solid #0001;outline-offset:-1px}
.resizing .slot:not(.moving),.resizing .heading{opacity:.25}
.dragging{user-select:none}
.tools{position:fixed;bottom:0;left:0;right:0;z-index:9;justify-content:center;padding:9px 0 calc(12px + env(safe-area-inset-bottom));gap:0;border-top:1px solid #ddd}
.tools button,.tools a{display:flex;flex-direction:column;align-items:center;gap:5px;width:20%;max-width:114px;padding:4px 0;color:#171717;text-decoration:none;font-size:11px}
.tools :deep(svg){width:21px;height:21px}
.mask{position:fixed;inset:0;background:#0005;z-index:15;display:flex;align-items:end;justify-content:center}
.sheet{width:min(100%,600px);max-height:85dvh;background:white;padding:15px 22px calc(22px + env(safe-area-inset-bottom));overflow:auto;border-radius:24px 24px 0 0}
.sheet>.row:first-child{margin-bottom:14px;gap:16px}
.sheet>button{width:100%;border-bottom:1px solid #eee;border-radius:0;padding:15px 0;text-align:left}
.sheet input{min-width:0;padding:10px;font:inherit;border:1px solid #ddd;border-radius:12px}
.sheet fieldset{padding:10px 0;border:0}
.sheet input[type=range]{display:block;width:100%;accent-color:#ffb800}
.full{background:#f4f4f4;align-items:start}
.full .sheet{max-height:100%;border-radius:0;padding-top:calc(14px + var(--safe))}
.full form{padding-top:16px}
</style>
