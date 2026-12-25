<script setup lang="ts">
import {ref,computed,watch,nextTick,onMounted,onBeforeUnmount} from 'vue'
import {accountName,preferenceWarning,syncLabel} from './preferences'
import NetworkBadge from './NetworkBadge.vue'
import RoomManager from "./RoomManager.vue"
import HomeDisplayManager, {type AggregateOption, type DeviceDisplayOption} from './HomeDisplayManager.vue'
import {useRooms} from "./rooms"
import Lighting from "./Lighting.vue"
import LightCard from './LightCard.vue'
import DeviceCard from './DeviceCard.vue'
import DeviceGlyph from './DeviceGlyph.vue'
import {resolveDeviceGlyph} from './deviceGlyph'
import OverviewCard from './OverviewCard.vue'
import Switches, {type WirelessSwitch} from './Switches.vue'
import WallSwitch from './WallSwitch.vue'
import VacuumPanel from './VacuumPanel.vue'
import LockPanel from './LockPanel.vue'
import AppliancePanel from './AppliancePanel.vue'
import VoiceAssistant from './VoiceAssistant.vue'
import SiriOrb from './SiriOrb.vue'
import {vSheetDismiss} from './sheetDismiss'
import {useCardLayout,PLUGS_CARD_ID,PRESENCE_CARD_ID,SWITCHES_CARD_ID,LIGHTING_CARD_ID,type Size} from './cardLayout'
import logo from './assets/qiguang.png'
import {
  PlugZap, Radar, Radio, Combine, LogOut, ChevronRight, Power, ChevronDown,
  Bot, CloudSun, Sunrise, Sunset, Layers, LampDesk, Refrigerator,
  WashingMachine, Wind, Flame, Fan, AlertTriangle, Info, ExternalLink,
  RefreshCw, X, Check, ArrowLeftRight, CheckSquare, RotateCcw, ListRestart,
  Sun, Thermometer, SlidersHorizontal, EyeOff, Lock, Tv, Router, Droplets, Sparkles,
  CookingPot, Coffee, AirVent, Blinds, Speaker
} from 'lucide-vue-next'
import {securePage,hubAddress} from './hub'
import {home,cards,conditions,login,platforms,extras,showPlatform,logout,remember,hasSession,storageWarning,status,registryLoaded,syncOnReturn,syncError,subscriptionWarning,syncing,manualSync,setPlugPower,toggle,adjustLight,notice,busy,type LightItem} from './home'

const editing=ref(false)
const address=ref(home)
const addressError=ref('')
const brandsOpen=ref(false)
const tab=ref<'home'|'me'>('home')
let homeScroll=0
function switchTab(next:typeof tab.value){
  if(tab.value===next) return
  if(cardEditing.value) finishCardEdit(false)
  closeDetail()
  inVoice.value=inPlugs.value=inPresence.value=inSwitches.value=false
  if(next==='me') homeScroll=window.scrollY
  else syncOnReturn()
  tab.value=next
  nextTick(()=>{
    window.scrollTo(0,next==='home'?homeScroll:0)
    updateRoomsStuck()
  })
}
const brandCounts=computed(()=>{
  const counts=new Map<string,number>()
  for(const card of cards.value) counts.set(card.brandKey,(counts.get(card.brandKey) ?? 0)+1)
  return platforms.value.filter(p=>counts.has(p.id)).map(p=>({...p,count:counts.get(p.id)}))
})
function submitAddress(){
  if (!hubAddress(address.value)) {
    addressError.value=securePage && /^http:/i.test(address.value.trim())
      ? '当前网页使用 HTTPS，无法连接 HTTP 中枢。请使用支持 HTTPS 和 WSS 的中枢地址。'
      : '请填写完整的中枢根地址，包含协议和所需端口，不含账号、路径或参数。'
    return
  }
  addressError.value=''
  void login(address.value)
}
const room=ref('')
const roomsSentinel=ref<HTMLElement>()
const roomsBar=ref<HTMLElement>()
const roomsNav=ref<HTMLElement>()
const roomsStuck=ref(false)
function updateRoomsStuck(){
  const s=roomsSentinel.value, b=roomsBar.value
  if(!s || !b || tab.value!=='home' || inLights.value || cardEditing.value){ roomsStuck.value=false; return }
  roomsStuck.value=b.getBoundingClientRect().top > s.getBoundingClientRect().top + 1
}
function selectRoom(id:string){
  room.value=id
  if(roomsStuck.value && roomsSentinel.value){
    const safeTop=roomsBar.value ? roomsBar.value.getBoundingClientRect().top : 0
    window.scrollTo({top:Math.max(0,roomsSentinel.value.offsetTop - safeTop),behavior:'smooth'})
  }
}

/* Horizontal swipe gesture to switch rooms on home tab */
const swipeOffset=ref(0)
const swipingRoom=ref(false)
const roomSlideAnim=ref<''|'from-right'|'from-left'>('')
let roomSlideTimer:number|undefined
let roomSwipe:{startX:number,startY:number,startTime:number,lastDx:number,lock:''|'x'|'y'}|null=null

function triggerRoomSlide(dir:'from-right'|'from-left'){
  window.clearTimeout(roomSlideTimer)
  roomSlideAnim.value=''
  requestAnimationFrame(()=>{
    roomSlideAnim.value=dir
    roomSlideTimer=window.setTimeout(()=>{roomSlideAnim.value=''},220)
  })
}

function canSwipeRoom(){
  return tab.value==='home' && !inLights.value && !inSwitches.value && !inPresence.value &&
    !inPlugs.value && !inVoice.value && !detailCard.value && !cardEditing.value &&
    !draggingCardId.value && rooms.value.size>1
}

function hasHorizontalScroller(target:EventTarget|null, boundary:HTMLElement|null){
  if(!(target instanceof Element)) return false
  if(target.closest('input,select,textarea,.slider-box,.rooms-nav,.room-strip,.chips,[data-no-room-swipe]')) return true
  let el:Element|null=target
  while(el && el!==boundary){
    if(el instanceof HTMLElement && el.scrollWidth>el.clientWidth+2){
      const ox=window.getComputedStyle(el).overflowX
      if(ox==='auto' || ox==='scroll') return true
    }
    el=el.parentElement
  }
  return false
}

function onHomeTouchStart(e:TouchEvent){
  if(e.touches.length!==1 || !canSwipeRoom()){ roomSwipe=null; return }
  const touch=e.touches[0]!
  // Leave edge zones free for HarmonyOS / iOS system back swipe
  if(touch.clientX<22 || touch.clientX>window.innerWidth-22){ roomSwipe=null; return }
  if(hasHorizontalScroller(e.target, e.currentTarget as HTMLElement|null)){ roomSwipe=null; return }
  roomSwipe={startX:touch.clientX, startY:touch.clientY, startTime:performance.now(), lastDx:0, lock:''}
}

function onHomeTouchMove(e:TouchEvent){
  if(!roomSwipe || e.touches.length!==1){ onHomeTouchEnd(true); return }
  if(!canSwipeRoom()){ onHomeTouchEnd(true); return }
  const touch=e.touches[0]!
  const dx=touch.clientX-roomSwipe.startX
  const dy=touch.clientY-roomSwipe.startY
  if(!roomSwipe.lock){
    if(Math.hypot(dx,dy)<10) return
    if(Math.abs(dx)>Math.abs(dy)*1.35){
      roomSwipe.lock='x'
      swipingRoom.value=true
    }else{
      roomSwipe.lock='y'
      return
    }
  }
  if(roomSwipe.lock!=='x') return
  roomSwipe.lastDx=dx
  const keys=[...rooms.value.keys()]
  const idx=keys.indexOf(room.value)
  const atBoundary=(idx<=0 && dx>0) || (idx>=keys.length-1 && dx<0)
  swipeOffset.value=atBoundary
    ? Math.max(-26, Math.min(26, dx*0.16))
    : Math.max(-88, Math.min(88, dx*0.4))
  if(e.cancelable) e.preventDefault()
}

function onHomeTouchEnd(cancelled=false){
  const s=roomSwipe
  roomSwipe=null
  swipingRoom.value=false
  if(s && s.lock==='x' && !cancelled && canSwipeRoom()){
    const elapsed=Math.max(1, performance.now()-s.startTime)
    const velocity=Math.abs(s.lastDx)/elapsed
    if(Math.abs(s.lastDx)>=52 || (Math.abs(s.lastDx)>=28 && velocity>=0.35)){
      const dir=s.lastDx<0 ? 1 : -1
      const keys=[...rooms.value.keys()]
      const idx=keys.indexOf(room.value)
      const next=keys[idx+dir]
      if(next!==undefined){
        swipeOffset.value=0
        triggerRoomSlide(dir>0 ? 'from-right' : 'from-left')
        selectRoom(next)
        return
      }
    }
  }
  swipeOffset.value=0
}

const roomStageStyle=computed(()=>{
  if(!swipeOffset.value || inLights.value) return undefined
  return {
    transform:`translate3d(${swipeOffset.value.toFixed(1)}px, 0, 0)`,
    opacity:String(Math.max(0.76, 1-Math.abs(swipeOffset.value)/360))
  }
})
const managing=ref(false)
const managingDisplay=ref(false)
const inVoice=ref(false)
/* Home & Room Cards Layout (wide / square / mini + hidden home cards + drag reorder & corner resize) */
const {layout:cardLayout,begin:beginCardLayout,finish:finishCardLayout,patch:patchCardLayout}=useCardLayout()
const hiddenHomeIds=computed(()=>new Set(cardLayout.value.hidden ?? []))
const showVoiceOrb=computed(()=>cardLayout.value.voiceOrb!==false)
function setVoiceOrb(visible:boolean){
  if(!visible) inVoice.value=false
  patchCardLayout(next=>{
    if(visible) delete next.voiceOrb
    else next.voiceOrb=false
  })
}
const haierProfiles = [
  { name:'洗衣机', room:'干区', icon:WashingMachine, fields:['运行状态','剩余时间'] },
  { name:'干衣机', room:'干区', icon:Wind, fields:['运行状态','干燥程序'] },
  { name:'电热水器', room:'客卫', icon:Flame, fields:['当前温度','目标温度'] },
  { name:'吸油烟机', room:'厨房', icon:Fan, fields:['开关机状态','照明状态','工作模式'] },
  { name:'冰箱', room:'厨房', icon:Refrigerator, fields:['冷藏室显示温度','冷冻室显示温度'] }
]
const online=computed(()=>status.value==='已连接')
const rawCards=computed(()=>cards.value.map(card=>{
  const glyph=resolveDeviceGlyph(card)
  if(card.isPlug) return {...card,icon:PlugZap,glyph,highlights:[] as string[],
    plugStatus:online.value ? card.plug?.display ?? '电源未知' : '未知'}
  if(card.presence) return {...card,icon:Radar,glyph,active:card.presence==='有人',highlights:[] as string[]}
  if(card.isWirelessSwitch){
    const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
      card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
    const battery=validItem(i=>i.battery || i.name.endsWith('电池电量'))
    const mode=validItem(i=>i.name.endsWith('模式'))
    const highlights=online.value ? [battery && '电量 '+battery.display,mode?.display].filter((v):v is string=>Boolean(v)) : []
    return {...card,icon:Radio,glyph,highlights}
  }
  if(card.isLock){
    const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
      card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
    const lockEnt=validItem(i=>i.id.startsWith('lock.'))
    const doorState=validItem(i=>!i.id.startsWith('event.') && /(门状态|门开关|门磁|门未关|虚掩|锁舌|门锁状态)/.test(i.name))
    const bats=card.items.filter(i=>
      (i.battery || /(电池电量|锂电池|干电池|猫眼电量)$/.test(i.name)) &&
      !/(低电量|电量低|报警|告警)/.test(i.name) &&
      !['unknown','unavailable'].includes(i.value)
    )
    const stateLabel=lockEnt?.display
      || (doorState ? (/未关|打开|开启|虚掩/.test(doorState.display) ? doorState.display : '已上锁') : '')
    const batHighlights=bats.slice(0,2).map(b=>{
      const tag=/猫眼|锂/.test(b.name) ? '锂电池' : bats.length>1 ? '干电池' : '电量'
      return `${tag} ${b.display}`
    })
    const highlights=online.value
      ? [stateLabel, ...batHighlights].filter((v):v is string=>Boolean(v))
      : []
    return {...card,icon:Lock,glyph,highlights}
  }
  if(card.brandKey==='ecovacs'){
    const vacuum=card.items.find(i=>i.id.startsWith('vacuum.'))
    const battery=card.items.find(i=>i.battery)
    const highlights=[vacuum?.display,battery && '电量 '+battery.display].filter((v):v is string=>Boolean(v))
    return {...card,icon:Bot,glyph,highlights}
  }
  const profile=card.brand==='海尔智家' && haierProfiles.find(p=>card.name.includes(p.name))
  if(profile){
    const highlights=profile.fields.flatMap(field=>{
      const matches=card.items.filter(i=>i.name.includes(field))
      const item=matches.find(i=>!['unknown','unavailable'].includes(i.value)) ?? matches[0]
      return item ? [field.replace('室显示温度','')+' '+item.display] : []
    })
    return {...card, icon:profile.icon, glyph, highlights, room:card.room==='未分区'?profile.room:card.room}
  }
  if(card.isAppliance){
    const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
      card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
    const typeIcons={
      kettle:Coffee, cooker:CookingPot, fridge:Refrigerator, water_heater:Flame,
      washer:WashingMachine, dryer:Wind, hood:Fan, climate:AirVent, fan:Fan,
      humidifier:Droplets, cover:Blinds, media:/音箱|小爱/.test(card.name) ? Speaker : Tv
    } as const
    const icon=card.applianceType ? typeIcons[card.applianceType] : Layers
    const hl:string[]=[]
    if(online.value){
      const cli=validItem(i=>!!i.climate)
      const wh=validItem(i=>!!i.waterHeater)
      const f=validItem(i=>!!i.fan)
      const hum=validItem(i=>!!i.humidifier)
      const cv=validItem(i=>!!i.cover)
      const mp=validItem(i=>!!i.media)
      if(cli?.climate){
        hl.push(cli.display)
        if(cli.climate.currentTemp!==null) hl.push('当前 '+cli.climate.currentTemp+'°C')
        else if(cli.climate.targetTemp!==null) hl.push('目标 '+cli.climate.targetTemp+'°C')
      } else if(wh?.waterHeater){
        if(wh.waterHeater.currentTemp!==null) hl.push('水温 '+wh.waterHeater.currentTemp+'°C')
        if(wh.waterHeater.targetTemp!==null) hl.push('目标 '+wh.waterHeater.targetTemp+'°C')
        if(!hl.length) hl.push(wh.display)
      } else if(f?.fan){
        hl.push(f.fan.on ? '运行中' : '已关闭')
        if(f.fan.percentage!==null && f.fan.on) hl.push('风速 '+f.fan.percentage+'%')
        else if(f.fan.presetMode) hl.push(f.fan.presetMode)
      } else if(hum?.humidifier){
        hl.push(hum.humidifier.on ? '加湿中' : '已关闭')
        if(hum.humidifier.currentHumidity!==null) hl.push('湿度 '+hum.humidifier.currentHumidity+'%')
      } else if(cv?.cover){
        hl.push(cv.display)
        if(cv.cover.position!==null) hl.push(cv.cover.position+'%')
      } else if(mp?.media){
        hl.push(mp.display)
        if(mp.media.volume!==null) hl.push('音量 '+mp.media.volume+'%')
      } else if(card.applianceType==='kettle'){
        const temp=validItem(i=>!i.id.startsWith('event.') && /(当前温度|当前水温|实时温度|水温)/.test(i.name))
        const st=validItem(i=>!i.id.startsWith('event.') && /(工作状态|运行状态|保温|状态$)/.test(i.name))
        if(temp) hl.push('水温 '+temp.display)
        if(st) hl.push(st.display)
      } else if(card.applianceType==='cooker'){
        const st=validItem(i=>!i.id.startsWith('event.') && /(工作状态|运行状态|烹饪状态|状态$)/.test(i.name))
        const rem=validItem(i=>!i.id.startsWith('event.') && /(剩余时间|剩余时长)/.test(i.name))
        if(st) hl.push(st.display)
        if(rem) hl.push('剩余 '+rem.display)
      } else {
        const st=validItem(i=>!i.id.startsWith('event.') && /(运行状态|工作状态|开关机状态)/.test(i.name))
        const temp=validItem(i=>!i.id.startsWith('event.') && /(当前温度|温度)/.test(i.name))
        if(st) hl.push(st.display)
        if(temp) hl.push(temp.display)
      }
    }
    return {...card, icon, glyph, highlights:hl.slice(0,2)}
  }
  const fallbackIcon=/门锁|智能锁|锁/.test(card.name) ? Lock
    : /电视/.test(card.name) ? Tv
    : /网关/.test(card.name) ? Router
    : /加湿/.test(card.name) ? Droplets
    : /风扇|落地扇|循环扇/.test(card.name) ? Fan
    : /净化|新风|空调/.test(card.name) ? Wind
    : card.active ? LampDesk : Layers
  return {...card,icon:fallbackIcon, glyph, highlights:[] as string[]}
}))
const {groups,sources,save,assignments,sourceKey}=useRooms(rawCards)
const viewCards=computed(()=>rawCards.value.map(card=>{
  const source=sourceKey(card)
  const group=assignments.value.get(source)
  return {...card, room:group || card.room, roomKey:group ? 'group:'+group : source}
}))
const rooms=computed(()=>{
  const result=new Map([['','全屋']])
  const labels=new Map(viewCards.value.map(c=>[c.roomKey,c.room]))
  const counts=new Map<string,number>()
  for (const label of labels.values()) counts.set(label,(counts.get(label) ?? 0)+1)
  for (const card of viewCards.value) {
    const duplicate=(counts.get(card.room) ?? 0)>1
    result.set(card.roomKey,duplicate && !card.roomKey.startsWith('group:') ? card.room+' · '+card.brand : card.room)
  }
  return result
})
watch(rooms, available => {
  if (!available.has(room.value)) room.value = ''
})
const showLighting=computed(()=>!room.value && viewCards.value.some(c=>c.isLamp) && !hiddenHomeIds.value.has(LIGHTING_CARD_ID))
const inLights=ref(false)
watch(showLighting, visible=>{if(!visible) inLights.value=false})
const wallCards=computed(()=>viewCards.value.filter(c=>c.rockers.length))
const eventClock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const wirelessSwitches=computed<WirelessSwitch[]>(()=>viewCards.value.filter(c=>c.isWirelessSwitch).map(card=>{
  const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
    card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
  const batteryItem=online.value ? validItem(i=>i.battery || i.name.endsWith('电池电量')) : undefined
  const batteryNum=batteryItem ? Number.parseFloat(batteryItem.value) : NaN
  const lowItem=online.value ? validItem(i=>i.name.endsWith('电量低')) : undefined
  const lowBattery=(Number.isFinite(batteryNum) && batteryNum<=20) || lowItem?.value==='on'
  const mode=online.value ? validItem(i=>i.name.endsWith('模式'))?.display : undefined
  let latest:{label:string,time:number}|undefined
  if(online.value){
    for(const item of card.items){
      if(!item.id.startsWith('event.') || ['unknown','unavailable'].includes(item.value)) continue
      const action=item.name.match(/(单击|双击|长按|三击)$/)?.[1]
      const ts=Date.parse(item.value)
      if(action && Number.isFinite(ts) && (!latest || ts>latest.time)) latest={label:action,time:ts}
    }
  }
  const roomLabel=rooms.value.get(card.roomKey) || card.room
  const details=[
    roomLabel,
    mode,
    latest ? '最近 '+latest.label+' '+eventClock.format(latest.time) : ''
  ].filter(Boolean).join(' · ')
  return {
    id:card.id,
    name:card.name,
    room:roomLabel,
    battery:batteryItem?.display,
    lowBattery,
    details:details || card.brand
  }
}))
const showSwitches=computed(()=>!room.value && (wallCards.value.length>0 || wirelessSwitches.value.length>0) && !hiddenHomeIds.value.has(SWITCHES_CARD_ID))
const inSwitches=ref(false)
watch(showSwitches, visible=>{if(!visible) inSwitches.value=false})
const inPresence=ref(false)
const sensors=computed(()=>{
  const list=viewCards.value.filter(c=>c.presence)
  const rank=(s:{active:boolean,state:string})=>s.active ? 2 : s.state==='无人' ? 1 : 0
  return list.map(card=>{
    const field=(suffix:string)=>card.items.find(i=>i.name.endsWith(suffix) && !['unknown','unavailable'].includes(i.value))?.display
    const state=card.presence!
    const active=state==='有人'
    const shared=list.some(c=>c!==card && c.roomKey===card.roomKey)
    const label=shared ? card.name.replace(/人在传感器$/, '') || card.name : rooms.value.get(card.roomKey) || card.room
    const battery=field('电池电量')
    const details=online.value ? [
      field('光照度'),battery && '电量 '+battery,
      active?field('有人持续时长'):state==='无人'?field('无人持续时长'):undefined
    ].filter(Boolean).join(' · ') : ''
    return {id:card.id,name:card.name,label,state,active,disabled:false,details}
  }).sort((a,b)=>rank(b)-rank(a))
})
const showPresence=computed(()=>!room.value && sensors.value.length>0 && !hiddenHomeIds.value.has(PRESENCE_CARD_ID))
watch(showPresence,visible=>{if(!visible) inPresence.value=false})
const occupied=computed(()=>sensors.value.filter(s=>s.active).length)
const presenceSummary=computed(()=>{
  const activeLabels=sensors.value.filter(s=>s.active).map(s=>s.label)
  const unknown=sensors.value.filter(s=>!s.active && s.state!=='无人').length
  if(!online.value) return '连接中断，状态未知'
  if(!unknown && !activeLabels.length) return '未检测到有人'
  return [
    activeLabels.length ? activeLabels.join('、')+' 有人' : '',
    unknown ? unknown+' 处状态未知' : ''
  ].filter(Boolean).join(' · ')
})
const inPlugs=ref(false)
const plugSections=new Map<string,Element>()
function setPlugSection(id:string,el:unknown){
  if(el instanceof Element) plugSections.set(id,el)
  else plugSections.delete(id)
}
function openPlugs(roomId?:string){
  inPlugs.value=true
  if(roomId) nextTick(()=>plugSections.get(roomId)?.scrollIntoView({block:'start'}))
}
const plugs=computed(()=>viewCards.value.filter(c=>c.isPlug))
const showPlugs=computed(()=>!room.value && plugs.value.length>0 && !hiddenHomeIds.value.has(PLUGS_CARD_ID))
watch(showPlugs,visible=>{if(!visible) inPlugs.value=false})
function plugGroup(id:string,name:string,list:typeof plugs.value){
  const on=list.filter(c=>c.active).length
  const available=online.value?list.filter(c=>c.plug?.toggle).length:0
  const unknown=list.length-available
  const summary=[on?on+' 台开启':!unknown?'全部关闭':available?available+' 台关闭':'',unknown?unknown+' 台状态未知':''].filter(Boolean).join(' · ')
  return {id,name,label:name,list,summary,active:on>0,disabled:!available || !!busy.value}
}
const allPlugs=computed(()=>plugGroup('','全屋',plugs.value))
const plugRooms=computed(()=>Array.from(rooms.value).flatMap(([id,name])=>{
  const list=plugs.value.filter(c=>c.roomKey===id)
  return list.length?[plugGroup(id,name,list)]:[]
}))
function powerPlugs(id:string){
  const group=id?plugRooms.value.find(g=>g.id===id):allPlugs.value
  if(group && !group.disabled && !cardEditing.value)
    void setPlugPower(group.list.map(c=>c.id),group.active?'off':'on')
}
const homeDeviceCards=computed(()=>viewCards.value.filter(c=>!c.isLamp && !c.rockers.length && !c.isWirelessSwitch && !c.presence && !c.isPlug))
const shown=computed(()=>room.value ? viewCards.value.filter(c=>room.value===c.roomKey) : homeDeviceCards.value)

const lampCount=computed(()=>viewCards.value.reduce((total,c)=>total+c.items.filter(i=>i.light).length,0))
const aggregateOptions=computed<AggregateOption[]>(()=>[
  {id:LIGHTING_CARD_ID,name:'灯光聚合',kind:'lighting',count:lampCount.value,unit:'盏灯',visible:!hiddenHomeIds.value.has(LIGHTING_CARD_ID)},
  {
    id:SWITCHES_CARD_ID,
    name:'开关聚合',
    kind:'switches',
    count:wallCards.value.length+wirelessSwitches.value.length,
    unit:wirelessSwitches.value.length ? `个开关（含 ${wirelessSwitches.value.length} 个无线）` : '个面板',
    visible:!hiddenHomeIds.value.has(SWITCHES_CARD_ID)
  },
  {id:PRESENCE_CARD_ID,name:'人在传感器',kind:'presence',count:sensors.value.length,unit:'台',visible:!hiddenHomeIds.value.has(PRESENCE_CARD_ID)},
  {id:PLUGS_CARD_ID,name:'智能插座',kind:'plugs',count:plugs.value.length,unit:'台',visible:!hiddenHomeIds.value.has(PLUGS_CARD_ID)}
])
const homeDeviceOptions=computed<DeviceDisplayOption[]>(()=>homeDeviceCards.value.map(c=>({
  id:c.id,name:c.name,room:c.room,brand:c.brand,icon:c.icon,glyph:c.glyph,visible:!hiddenHomeIds.value.has(c.id)
})))
const hiddenHomeCount=computed(()=>
  aggregateOptions.value.filter(a=>!a.visible).length + homeDeviceOptions.value.filter(d=>!d.visible).length
)
function setHomeCardVisible(id:string,visible:boolean){
  patchCardLayout(next=>{
    const set=new Set(next.hidden ?? [])
    if(visible) set.delete(id)
    else set.add(id)
    if(set.size) next.hidden=[...set]
    else delete next.hidden
  })
}
function restoreAllHomeCards(){
  patchCardLayout(next=>{delete next.hidden})
}

type GridEntry =
  | {kind:'plugs', id:string}
  | {kind:'presence', id:string}
  | {kind:'switches', id:string}
  | {kind:'lighting', id:string}
  | {kind:'lamp', id:string, name:string, item:LightItem, card:(typeof viewCards.value)[number]}
  | {kind:'device', id:string, card:(typeof viewCards.value)[number]}

const homeEntries=computed<GridEntry[]>(()=>{
  const list:GridEntry[]=[]
  if(showLighting.value) list.push({kind:'lighting',id:LIGHTING_CARD_ID})
  if(showSwitches.value) list.push({kind:'switches',id:SWITCHES_CARD_ID})
  if(showPresence.value) list.push({kind:'presence',id:PRESENCE_CARD_ID})
  if(showPlugs.value) list.push({kind:'plugs',id:PLUGS_CARD_ID})
  for(const card of shown.value){
    if(!room.value && hiddenHomeIds.value.has(card.id)) continue
    if(card.isLamp){
      const lightItems=card.items.filter((i):i is LightItem=>!!i.light)
      for(const item of lightItems){
        list.push({kind:'lamp',id:item.id,name:lightItems.length===1?card.name:item.name,item,card})
      }
    } else {
      list.push({kind:'device',id:card.id,card})
    }
  }
  const rank=new Map(cardLayout.value.order.map((id,idx)=>[id,idx]))
  const switchRank=rank.get(SWITCHES_CARD_ID) ?? (rank.get(LIGHTING_CARD_ID) ?? -1)+0.5
  const presenceRank=rank.get(PRESENCE_CARD_ID) ?? switchRank+0.25
  const priority=(entry:GridEntry)=>rank.get(entry.id) ?? (
    entry.kind==='lighting' ? -1 :
    entry.kind==='switches' ? switchRank : entry.kind==='presence' ? presenceRank :
    entry.kind==='plugs' ? presenceRank+0.125 : Infinity
  )
  return list.sort((a,b)=>priority(a)-priority(b))
})

function cardSizeOf(entry:GridEntry):Size{
  const saved=cardLayout.value.sizes[entry.id]
  if(saved) return saved
  if(entry.kind!=='device' && entry.kind!=='lamp') return 'wide'
  if(entry.kind==='lamp') return entry.item.light.dimmable || entry.item.light.temperature ? 'wide' : 'square'
  if(entry.card.isWirelessSwitch) return 'square'
  return entry.card.rockers.length || entry.card.highlights.length>0 ? 'wide' : 'square'
}

const cardEditing=ref(false)
const cardSelected=ref(new Set<string>())
const cardSizeSheet=ref(false)
const wallProperties=ref(false)
const detailCardId=ref('')
const detailLampId=ref('')
const detailCard=computed(()=>viewCards.value.find(c=>c.id===detailCardId.value))
const detailLamp=computed(()=>{
  if(!detailLampId.value || !detailCard.value) return undefined
  return detailCard.value.items.find((i):i is LightItem=>i.id===detailLampId.value && !!i.light)
})
watch(detailCard, found=>{if(!found){ detailCardId.value=''; detailLampId.value='' }})

const detailBright=ref<number>()
const detailTemp=ref<number>()
function clearLampPreview(){ detailBright.value=undefined; detailTemp.value=undefined }
watch([detailLampId,()=>detailLamp.value?.value],clearLampPreview)
const detailBrightPercent=computed(()=>detailBright.value ?? detailLamp.value?.light.percent ?? 100)
const detailBrightRatio=computed(()=>Math.max(0,Math.min(1,(detailBrightPercent.value-1)/99)))
const detailTempRatio=computed(()=>{
  const temp=detailLamp.value?.light.temperature
  if(!temp || temp.max<=temp.min) return 0.5
  const current=detailTemp.value ?? temp.value ?? Math.round((temp.min+temp.max)/2)
  return Math.max(0,Math.min(1,(current-temp.min)/(temp.max-temp.min)))
})
function previewLampDetail(event:Event,field:'brightness'|'color_temp_kelvin'){
  const value=(event.target as HTMLInputElement).valueAsNumber
  if(field==='brightness') detailBright.value=value
  else detailTemp.value=value
}
function commitLampDetail(event:Event,field:'brightness'|'color_temp_kelvin'){
  clearLampPreview()
  if(detailLamp.value) void adjustLight(detailLamp.value.id,field,(event.target as HTMLInputElement).valueAsNumber)
}
function openDeviceDetail(cardId:string,lampId=''){
  wallProperties.value=false
  detailCardId.value=cardId
  detailLampId.value=lampId
}
function backFromDetail(){
  if(wallProperties.value) wallProperties.value=false
  else closeDetail()
}
function closeDetail(){
  wallProperties.value=false
  detailCardId.value=''
  detailLampId.value=''
}

const visibleIds=computed(()=>homeEntries.value.map(e=>e.id))
const chosenCardIds=computed(()=>visibleIds.value.filter(id=>cardSelected.value.has(id)))

function enterCardEdit(id:string){
  if(cardEditing.value) return
  closeDetail()
  if(!beginCardLayout()) return
  cardSelected.value=new Set([id])
  cardEditing.value=true
  roomsStuck.value=false
}

function toggleSelectCard(id:string){
  if(cardSelected.value.has(id)) cardSelected.value.delete(id)
  else cardSelected.value.add(id)
}

function toggleSelectAllCards(){
  const ids=visibleIds.value
  const allPicked=ids.length>0 && ids.every(id=>cardSelected.value.has(id))
  if(allPicked) cardSelected.value.clear()
  else cardSelected.value=new Set(ids)
}

function finishCardEdit(saveChanges:boolean){
  cancelCardDrag()
  finishCardLayout(saveChanges)
  cardSelected.value.clear()
  cardSizeSheet.value=false
  cardEditing.value=false
  nextTick(updateRoomsStuck)
}

function applyCardSize(value?:Size){
  for(const id of chosenCardIds.value){
    if(value) cardLayout.value.sizes[id]=value
    else delete cardLayout.value.sizes[id]
  }
  cardSizeSheet.value=false
}

function removeSelectedFromHome(){
  if(room.value || !chosenCardIds.value.length) return
  const next=new Set(cardLayout.value.hidden ?? [])
  for(const id of chosenCardIds.value) next.add(id)
  cardLayout.value.hidden=[...next]
  cardSelected.value.clear()
}

function resetCardOrder(){
  cardLayout.value.order=[]
}

const CARD_GAP=10
const CARD_ROW_H=62
const CARD_FULL_H=CARD_ROW_H*2+CARD_GAP
type CardDrag={
  id:string,pointer:number,resize:boolean,x:number,y:number,rect:DOMRect,
  col:number,right:number,order:string[],el:HTMLElement
}
let cardDrag:CardDrag|undefined
const draggingCardId=ref('')
const previewCardSize=ref<Size>()
let cardDragFrame=0
let cardLastX=0
let cardLastY=0

function startCardDrag(event:PointerEvent,resize:boolean,id:string,el:HTMLElement){
  if(cardDrag || !cardEditing.value) return
  const grid=el.closest<HTMLElement>('.home-grid')
  if(!grid) return
  const cols=Math.max(2,getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length)
  const col=(grid.clientWidth - CARD_GAP*(cols-1))/cols
  cardDrag={
    id,resize,pointer:event.pointerId,x:event.clientX,y:event.clientY,rect:el.getBoundingClientRect(),
    col,right:grid.getBoundingClientRect().right,order:cardLayout.value.order,el
  }
  window.addEventListener('pointermove',moveCardDrag)
  window.addEventListener('pointerup',releaseCardDrag)
  window.addEventListener('pointercancel',cancelCardDrag)
  window.addEventListener('blur',cancelCardDrag)
}

function autoScrollCards(){
  if(!cardDrag || cardDrag.resize) return
  const step=cardLastY<110?-7:cardLastY>window.innerHeight-110?7:0
  if(step){
    window.scrollBy(0,step)
    reorderCards(cardDrag)
  }
  cardDragFrame=requestAnimationFrame(autoScrollCards)
}

function reorderCards(d:CardDrag){
  const ids=visibleIds.value.slice()
  const index=ids.indexOf(d.id)
  const hit=document.elementFromPoint(cardLastX,cardLastY)?.closest<HTMLElement>('[data-card]')?.dataset.card
  if(!hit || index<0) return
  const to=ids.indexOf(hit)
  if(to<0 || to===index) return
  ids.splice(index,1)
  ids.splice(to,0,d.id)
  cardLayout.value.order=[...ids,...d.order.filter(id=>!ids.includes(id))]
}

function moveCardDrag(event:PointerEvent){
  const d=cardDrag
  if(!d || event.pointerId!==d.pointer) return
  const dx=event.clientX-d.x, dy=event.clientY-d.y
  if(!d.el.isConnected){ cancelCardDrag(); return }
  if(!draggingCardId.value){
    if(Math.hypot(dx,dy)<7) return
    if(event.pointerType==='touch' && !d.resize && !cardSelected.value.has(d.id)){ cancelCardDrag(); return }
    draggingCardId.value=d.id
    cardSelected.value.add(d.id)
    d.el.setPointerCapture(event.pointerId)
    if(!d.resize) cardDragFrame=requestAnimationFrame(autoScrollCards)
  }
  cardLastX=event.clientX
  cardLastY=event.clientY
  const width=d.resize ? Math.max(d.col,Math.min(d.col*2+CARD_GAP,d.rect.width+dx)) : d.rect.width
  const left=d.resize ? Math.min(d.rect.left,d.right-width) : d.rect.left+dx
  const wideHeight=d.id===PRESENCE_CARD_ID ? CARD_ROW_H : CARD_FULL_H
  const height=d.resize
    ? (width>d.col*1.5 ? wideHeight : Math.max(CARD_ROW_H,Math.min(CARD_FULL_H,d.rect.height+dy)))
    : d.rect.height
  if(d.resize) previewCardSize.value=width>d.col*1.5 ? 'wide' : height<(CARD_ROW_H+CARD_FULL_H)/2 ? 'mini' : 'square'
  else reorderCards(d)
  Object.assign(d.el.style,{
    position:'fixed',left:left+'px',top:d.rect.top+(d.resize?0:dy)+'px',
    width:width+'px',height:height+'px',zIndex:'12',pointerEvents:'none',
    boxShadow:'0 12px 30px rgba(0,0,0,0.14)'
  })
}

function swallowClick(event:MouseEvent){event.preventDefault();event.stopImmediatePropagation()}

function releaseCardDrag(event:PointerEvent){
  if(event.pointerId!==cardDrag?.pointer) return
  if(draggingCardId.value && previewCardSize.value) cardLayout.value.sizes[cardDrag.id]=previewCardSize.value
  stopCardDrag()
}

function cancelCardDrag(){
  if(cardDrag && draggingCardId.value) cardLayout.value.order=cardDrag.order
  stopCardDrag()
}

function stopCardDrag(){
  cancelAnimationFrame(cardDragFrame)
  if(draggingCardId.value && cardDrag){
    cardDrag.el.removeAttribute('style')
    window.addEventListener('click',swallowClick,{capture:true,once:true})
    window.setTimeout(()=>window.removeEventListener('click',swallowClick,true),100)
  }
  draggingCardId.value=''
  previewCardSize.value=undefined
  cardDrag=undefined
  window.removeEventListener('pointermove',moveCardDrag)
  window.removeEventListener('pointerup',releaseCardDrag)
  window.removeEventListener('pointercancel',cancelCardDrag)
  window.removeEventListener('blur',cancelCardDrag)
}

function onEscape(event:KeyboardEvent){
  if(event.key!=='Escape' || inLights.value) return
  if(draggingCardId.value){ cancelCardDrag(); return }
  if(cardSizeSheet.value){ cardSizeSheet.value=false; return }
  if(detailCardId.value){ backFromDetail(); return }
  if(inVoice.value){ inVoice.value=false; return }
  if(inPlugs.value){ inPlugs.value=false; return }
  if(inPresence.value){ inPresence.value=false; return }
  if(inSwitches.value){ inSwitches.value=false; return }
  if(managingDisplay.value){ managingDisplay.value=false; return }
  if(cardEditing.value){ finishCardEdit(false) }
}

onMounted(()=>{
  window.addEventListener('scroll',updateRoomsStuck,{passive:true})
  window.addEventListener('keydown',onEscape)
})
onBeforeUnmount(()=>{
  window.clearTimeout(roomSlideTimer)
  cancelCardDrag()
  window.removeEventListener('scroll',updateRoomsStuck)
  window.removeEventListener('keydown',onEscape)
})

watch(room,()=>{
  inPlugs.value=inPresence.value=inSwitches.value=false
  if(cardEditing.value) cancelCardDrag()
  closeDetail()
  nextTick(()=>{
    roomsNav.value?.querySelector<HTMLElement>('.room-tab.selected')
      ?.scrollIntoView({behavior:'smooth', inline:'center', block:'nearest'})
  })
})

watch(hasSession, active=>{
  editing.value=false
  if(active) return
  if(cardEditing.value) finishCardEdit(false)
  closeDetail()
  managing.value=managingDisplay.value=brandsOpen.value=inVoice.value=inPlugs.value=inPresence.value=inSwitches.value=inLights.value=false
  tab.value='home'
  room.value=''
  homeScroll=0
})
const weatherView=computed(()=>{
  const sky:string[]=[]
  let temp=''
  const sun:{kind:'rise'|'set',label:string,time:string}[]=[]
  for(const part of conditions.value){
    if(part.startsWith('日出 ')) sun.push({kind:'rise',label:'日出',time:part.slice(3)})
    else if(part.startsWith('日落 ')) sun.push({kind:'set',label:'日落',time:part.slice(3)})
    else if(/°|℃|℉/.test(part)) temp=part
    else sky.push(part)
  }
  return {sky:sky.join(' · '),temp,sun}
})
const alerts=computed(()=>[
  preferenceWarning.value,
  storageWarning.value,
  subscriptionWarning.value,
  syncError.value
].filter(Boolean))

const dismissedAlerts=ref(new Set<string>())
watch(alerts, list=>{
  for(const msg of [...dismissedAlerts.value]){
    if(!list.includes(msg)) dismissedAlerts.value.delete(msg)
  }
})
const activeAlerts=computed(()=>alerts.value.filter(m=>!dismissedAlerts.value.has(m)))
function dismissAlert(msg:string){dismissedAlerts.value.add(msg)}

let noticeTimer:number|undefined
function dismissNotice(){
  window.clearTimeout(noticeTimer)
  noticeTimer=undefined
  notice.value=''
}
watch(notice, msg=>{
  window.clearTimeout(noticeTimer)
  noticeTimer=undefined
  if(!msg) return
  const urgent=/失败|失效|未能|未找到/.test(msg) || (status.value==='未连接' && !!home)
  noticeTimer=window.setTimeout(()=>{notice.value=''}, urgent ? 5000 : 2600)
},{immediate:true})
onBeforeUnmount(()=>window.clearTimeout(noticeTimer))
function choose(event:Event,id:string,current:string) {
  const select=event.target as HTMLSelectElement
  const next=select.value
  select.value=current
  void toggle(id,next)
}
</script>

<template>
<main class="shell" :inert="inSwitches && !detailCard" :class="{'card-editing':cardEditing,'card-dragging':!!draggingCardId,'card-resizing':!!previewCardSize}">
  <!-- Card Editing Fixed Header (prevents layout jump on long-press) -->
  <header v-if="cardEditing && !inLights" class="edit-topbar">
    <button class="edit-nav-btn" aria-label="取消编辑" @click="finishCardEdit(false)">
      <X :size="21" :stroke-width="2"/>
    </button>
    <b class="edit-title">已选择 {{chosenCardIds.length}}</b>
    <button class="edit-nav-btn edit-done" aria-label="完成" @click="finishCardEdit(true)">
      <Check :size="22" :stroke-width="2.4"/>
    </button>
  </header>

  <header v-if="!inLights" class="topbar" :class="{'edit-dim':cardEditing}">
    <div class="brand-mark">
      <img class="brand-logo" :src="logo" alt="" width="28" height="28">
      <span class="brand-title">
        <strong>{{tab==='home'?'栖光':'我的'}}</strong>
        <span v-if="tab==='home'" class="brand-pinyin" aria-hidden="true">Qīguāng</span>
      </span>
    </div>
    <NetworkBadge/>
  </header>

  <Teleport to="body">
    <div v-if="activeAlerts.length || notice" class="toast-stack" aria-live="polite">
      <div v-for="msg in activeAlerts" :key="msg" role="alert" class="toast toast-warn">
        <AlertTriangle :size="16" class="toast-icon"/>
        <span class="toast-text">{{msg}}</span>
        <button class="toast-close" aria-label="关闭提示" @click="dismissAlert(msg)"><X :size="14"/></button>
      </div>
      <div v-if="notice" role="status" class="toast toast-info" :class="{'toast-error':/失败|失效|未能|未找到/.test(notice)}">
        <AlertTriangle v-if="/失败|失效|未能|未找到/.test(notice)" :size="16" class="toast-icon"/>
        <Info v-else :size="16" class="toast-icon"/>
        <div class="toast-body">
          <span class="toast-text">{{notice}}</span>
          <a v-if="home && status==='未连接'" class="toast-link" :href="home" target="_blank" rel="noopener noreferrer">
            检查中枢 <ExternalLink :size="12"/>
          </a>
        </div>
        <button class="toast-close" aria-label="关闭提示" @click="dismissNotice"><X :size="14"/></button>
      </div>
    </div>
  </Teleport>

  <!-- Login / Hub setup -->
  <section v-if="!hasSession" class="hero-card login-hero">
    <div class="hero-glow" aria-hidden="true"></div>
    <div class="hero-art" aria-hidden="true"><img :src="logo" alt="" width="112" height="112"></div>
    <span class="hero-eyebrow">HOME ASSISTANT</span>
    <h1>连接家庭中枢</h1>
    <p class="hero-desc">{{home || '登录 Home Assistant，在同一界面查看和控制家里的设备'}}</p>

    <label v-if="home && !editing && status==='未连接'" class="remember-row">
      <input v-model="remember" type="checkbox">
      <span>记住此设备（仅限个人设备）</span>
    </label>

    <form v-if="editing" class="hub-form" @submit.prevent="submitAddress">
      <label class="hub-label" for="hub">Home Assistant 中枢地址</label>
      <input
        id="hub"
        class="hub-input"
        v-model="address"
        inputmode="url"
        autocapitalize="none"
        autocomplete="off"
        spellcheck="false"
        :placeholder="securePage?'https://ha.example.com':'http://homeassistant.local:8123'"
        @input="addressError=''"
      >
      <p class="hub-tip">只填写自己信任的 HA 地址。{{securePage?'本站需要手机可访问的 HTTPS 地址，支持 WSS，并允许本站跨域访问。':'请先确认手机能直接打开该地址。'}}</p>
      <p v-if="addressError" role="alert" class="hub-error">{{addressError}}</p>
      <label class="remember-row">
        <input v-model="remember" type="checkbox">
        <span>记住此设备（仅限个人设备）</span>
      </label>
      <div class="hero-actions">
        <button class="hero-btn-main" :disabled="status!=='未连接'">{{status==='未连接'?'前往授权':status}}</button>
        <button type="button" class="hero-btn-ghost" :disabled="status!=='未连接'" @click="editing=false">取消</button>
      </div>
    </form>

    <div v-else class="hero-actions">
      <button class="hero-btn-main" :disabled="status!=='未连接'" @click="home ? login() : editing=true">
        {{status==='未连接' ? '连接 Home Assistant' : status}}
      </button>
      <button v-if="home && status==='未连接'" class="hero-btn-ghost" @click="editing=true">修改地址</button>
    </div>
  </section>

  <!-- Authenticated workspace -->
  <template v-else>
    <div v-if="status==='未连接' && !inLights && !cardEditing" class="reconnect-bar">
      <div class="reconnect-text">
        <b>与中枢连接已断开</b>
        <span>网络恢复后可重新建立实时连接</span>
      </div>
      <button class="btn-primary reconnect-btn" @click="login()"><RefreshCw :size="15"/>重新连接</button>
    </div>

    <!-- Profile / Me tab -->
    <div v-if="tab==='me'" class="me-view">
      <RoomManager v-if="managing" :groups="groups" :sources="sources" @save="save" @back="managing=false"/>
      <HomeDisplayManager
        v-else-if="managingDisplay"
        :aggregates="aggregateOptions"
        :devices="homeDeviceOptions"
        :disabled="!online || !accountName"
        @toggle="setHomeCardVisible"
        @restore-all="restoreAllHomeCards"
        @back="managingDisplay=false"
      />
      <template v-else>
        <section class="hero-card house-hero">
          <div class="hero-glow" aria-hidden="true"></div>
          <div class="hero-art" aria-hidden="true"><img :src="logo" alt="" width="100" height="100"></div>
          <span class="hero-eyebrow">HOME ASSISTANT</span>
          <h1>我的家</h1>
          <div class="brand-pills">
            <span v-for="p in brandCounts" :key="p.id" class="brand-pill">
              {{p.name}} <b>{{p.count}}</b> 台
            </span>
            <span v-if="!brandCounts.length" class="brand-pill muted">
              {{registryLoaded?'暂无设备':status}}
            </span>
          </div>
        </section>

        <div class="settings-card">
          <button
            type="button"
            class="setting-row"
            role="status"
            :disabled="!online || syncing"
            :aria-label="online ? '个性化同步：'+syncLabel+'，点击立即同步' : '个性化同步：等待连接'"
            @click="manualSync()"
          >
            <span class="setting-icon"><RefreshCw :size="18" :class="{spinning:online && (syncLabel==='同步中' || syncing)}"/></span>
            <div class="setting-copy">
              <span class="setting-title">个性化同步</span>
              <small v-if="accountName" class="setting-sub">{{accountName}}</small>
              <small v-else-if="online && syncLabel==='等待重试'" class="setting-sub">点击立即重新同步</small>
            </div>
            <span
              class="sync-pill"
              :class="{
                ok:online && syncLabel==='已同步',
                busy:online && syncLabel==='同步中',
                warn:online && syncLabel==='等待重试'
              }"
            >
              <i class="sync-dot" aria-hidden="true"/>
              {{online ? syncLabel : '等待连接'}}
            </span>
          </button>
          <button class="setting-row" :disabled="!online || !accountName" :aria-expanded="brandsOpen" @click="brandsOpen=!brandsOpen">
            <span class="setting-icon"><Layers :size="19"/></span>
            <span class="setting-title">品牌管理</span>
            <span class="setting-meta">{{platforms.length ? platforms.length+' 个集成' : ''}}</span>
            <ChevronDown :size="18" class="chevron" :class="{expanded:brandsOpen}"/>
          </button>

          <div v-if="online && brandsOpen" class="brands-panel">
            <div class="brands-intro">
              <p>在 HA 添加设备后，返回这里会自动刷新。勾选新品牌即可在首页只读查看。</p>
              <a class="ha-link" :href="home+'/config/integrations'" target="_blank" rel="noopener noreferrer">
                在 HA 添加集成 <ExternalLink :size="14"/>
              </a>
            </div>
            <div class="platform-list">
              <label class="platform-row" v-for="p in platforms" :key="p.id" :class="{interactive:!p.builtin}">
                <span class="platform-info">
                  <b>{{p.name}}</b>
                  <small>{{p.count}} 台设备</small>
                </span>
                <span v-if="p.builtin" class="status-chip">
                  已接入
                </span>
                <span v-else class="switch-wrap">
                  <input
                    class="switch-input"
                    type="checkbox"
                    :checked="extras.includes(p.id)"
                    @change="showPlatform(p.id, !extras.includes(p.id))"
                  >
                </span>
              </label>
            </div>
          </div>

          <button class="setting-row" :disabled="!online || !accountName" @click="managingDisplay=true">
            <span class="setting-icon"><SlidersHorizontal :size="19"/></span>
            <span class="setting-title">首页展示</span>
            <span class="setting-meta">{{hiddenHomeCount ? '已隐藏 '+hiddenHomeCount+' 项' : '全部展示'}}</span>
            <ChevronRight :size="18" class="chevron"/>
          </button>

          <button class="setting-row" :disabled="!online || !accountName" @click="managing=true">
            <span class="setting-icon"><Combine :size="19"/></span>
            <span class="setting-title">合并房间</span>
            <span class="setting-meta" v-if="groups.length">{{groups.length}} 组</span>
            <ChevronRight :size="18" class="chevron"/>
          </button>

          <label class="setting-row setting-toggle" :class="{disabled:!online || !accountName}">
            <span class="setting-icon"><Sparkles :size="19"/></span>
            <div class="setting-copy">
              <span class="setting-title">AI 对话光环</span>
              <small class="setting-sub">底部导航中间显示语音对话入口</small>
            </div>
            <span class="switch-wrap">
              <input
                class="switch-input"
                type="checkbox"
                :checked="showVoiceOrb"
                :disabled="!online || !accountName"
                @change="setVoiceOrb(!showVoiceOrb)"
              >
            </span>
          </label>
        </div>

        <button class="signout-card" :disabled="status==='连接中' || status==='退出中'" @click="logout">
          <LogOut :size="18"/>退出登录
        </button>
      </template>
    </div>

    <!-- Home Dashboard tab -->
    <div
      v-show="tab==='home'"
      class="home-view"
      @touchstart.passive="onHomeTouchStart"
      @touchmove="onHomeTouchMove"
      @touchend="onHomeTouchEnd(false)"
      @touchcancel="onHomeTouchEnd(true)"
    >
      <template v-if="!inLights">
        <div ref="roomsSentinel" class="rooms-sentinel" aria-hidden="true"></div>
        <div ref="roomsBar" class="rooms-sticky" :class="{stuck:roomsStuck,'edit-dim':cardEditing}">
          <nav ref="roomsNav" class="rooms-nav" aria-label="房间">
            <button
              v-for="[id,name] in rooms"
              :key="id"
              class="room-tab"
              :class="{selected:id===room}"
              :disabled="cardEditing"
              @click="selectRoom(id)"
            >{{name}}</button>
          </nav>
        </div>
      </template>

      <div class="room-stage" :class="[roomSlideAnim,{swiping:swipingRoom}]" :style="roomStageStyle">
      <template v-if="!inLights">
        <article v-if="online && !room && conditions.length" class="conditions-card" :class="{'edit-dim':cardEditing}" aria-label="天气及下次日出日落">
          <div v-if="weatherView.temp || weatherView.sky" class="weather-main">
            <span class="weather-badge" aria-hidden="true"><CloudSun :size="15" class="weather-icon"/></span>
            <strong v-if="weatherView.temp" class="weather-temp">{{weatherView.temp}}</strong>
            <span v-if="weatherView.sky" class="weather-sky">{{weatherView.sky}}</span>
          </div>
          <div v-if="weatherView.sun.length" class="sun-pills">
            <span v-for="s in weatherView.sun" :key="s.label" class="sun-pill" :class="s.kind">
              <Sunrise v-if="s.kind==='rise'" :size="12.5" aria-hidden="true"/>
              <Sunset v-else :size="12.5" aria-hidden="true"/>
              <span>{{s.label}} {{s.time}}</span>
            </span>
          </div>
        </article>

        <article v-if="online && !registryLoaded && !syncError" class="empty-state">
          <span class="empty-badge"><RefreshCw :size="26" class="spinning"/></span>
          <h3>正在同步家庭设备…</h3>
          <p>正在拉取设备清单，请稍候片刻。</p>
        </article>

        <article v-else-if="online && !registryLoaded && syncError" class="empty-state">
          <span class="empty-badge warn"><AlertTriangle :size="26"/></span>
          <h3>设备同步失败</h3>
          <p>{{syncError}}</p>
          <button class="btn-primary" :disabled="syncing" @click="manualSync()">
            <RefreshCw :size="15" :class="{spinning:syncing}"/>{{syncing ? '正在重试…' : '立即重试'}}
          </button>
        </article>

        <article v-else-if="status==='重连中' && !registryLoaded" class="empty-state">
          <span class="empty-badge"><RefreshCw :size="26" class="spinning"/></span>
          <h3>正在重新连接中枢…</h3>
          <p>网络波动后会自动恢复连接并同步设备。</p>
        </article>

        <article v-else-if="online && registryLoaded && !homeEntries.length && !syncError" class="empty-state">
          <template v-if="!room && viewCards.length">
            <span class="empty-badge"><EyeOff :size="28"/></span>
            <h3>{{cardEditing ? '已移出所有首页卡片' : '首页卡片已全部隐藏'}}</h3>
            <p v-if="cardEditing">点击右上角对勾保存更改，或点击左上角取消还原。</p>
            <template v-else>
              <p>所有设备仍完整保留在各自房间中，可随时重新开启聚合卡片或设备展示。</p>
              <div class="empty-actions">
                <button class="btn-primary" :disabled="!accountName" @click="switchTab('me'); managingDisplay=true">设置首页展示</button>
                <button class="btn-secondary" :disabled="!accountName" @click="restoreAllHomeCards">恢复全部展示</button>
              </div>
            </template>
          </template>
          <template v-else>
            <span class="empty-badge"><Layers :size="30"/></span>
            <h3>暂未找到设备</h3>
            <p>请前往品牌管理确认已勾选需要展示的设备集成。</p>
            <button class="btn-primary" @click="switchTab('me'); brandsOpen=true">前往品牌管理</button>
          </template>
        </article>
      </template>

      <!-- Unified Resizable Cards Grid -->
      <div v-if="homeEntries.length" class="home-grid">
        <template v-for="entry in homeEntries" :key="entry.id">
          <div
            v-if="entry.kind==='lighting'"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <Lighting
              v-model:opened="inLights"
              :cards="viewCards"
              :rooms="rooms"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="cardSelected.add(entry.id); cardSizeSheet=true"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='switches' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <Switches
              v-model:opened="inSwitches"
              @detail="openDeviceDetail($event)"
              :cards="wallCards"
              :wireless="wirelessSwitches"
              :detail-open="!!detailCard"
              :rooms="rooms"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="cardSelected.add(entry.id); cardSizeSheet=true"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='presence' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{'compact-wide':cardSizeOf(entry)==='wide', moving:draggingCardId===entry.id}]"
          >
            <OverviewCard presence :id="entry.id" title="人在传感器"
              :summary="presenceSummary" :active="!!occupied" :disabled="false" :groups="sensors"
              @open="inPresence=true"
              @detail="openDeviceDetail($event)"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="cardSelected.add(entry.id); cardSizeSheet=true"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='plugs' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <OverviewCard plugs :id="entry.id" title="智能插座"
              :summary="allPlugs.summary" :active="allPlugs.active" :disabled="allPlugs.disabled" :groups="plugRooms"
              @open="openPlugs" @power="powerPlugs"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="cardSelected.add(entry.id); cardSizeSheet=true"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='lamp' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <LightCard
              :item="entry.item"
              :name="entry.name"
              :room="entry.card.room"
              :size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :editing="cardEditing"
              :selected="cardSelected.has(entry.id)"
              elevated
              @detail="openDeviceDetail(entry.card.id,entry.item.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="cardSelected.add(entry.id); cardSizeSheet=true"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='device' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <DeviceCard
              :card="entry.card"
              :size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :editing="cardEditing"
              :selected="cardSelected.has(entry.id)"
              @open="openDeviceDetail(entry.card.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="cardSelected.add(entry.id); cardSizeSheet=true"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
        </template>
      </div>
      </div>
    </div>

    <!-- Editing Bottom Toolbar -->
    <div v-if="cardEditing && !inLights" class="card-tools">
      <button :disabled="!chosenCardIds.length" @click="cardSizeSheet=true">
        <ArrowLeftRight :size="20" :stroke-width="1.8"/><span>切换大小</span>
      </button>
      <button v-if="!room" class="tool-danger" :disabled="!chosenCardIds.length" @click="removeSelectedFromHome">
        <EyeOff :size="20" :stroke-width="1.8"/><span>移出首页</span>
      </button>
      <button @click="toggleSelectAllCards">
        <CheckSquare :size="20" :stroke-width="1.8"/><span>{{chosenCardIds.length===visibleIds.length && visibleIds.length ? '取消全选' : '全选'}}</span>
      </button>
      <button :disabled="!chosenCardIds.length" @click="applyCardSize()">
        <RotateCcw :size="20" :stroke-width="1.8"/><span>默认大小</span>
      </button>
      <button @click="resetCardOrder">
        <ListRestart :size="20" :stroke-width="1.8"/><span>默认排序</span>
      </button>
    </div>

    <!-- Floating Dock with Optional Centered AI Voice Ring -->
    <div v-else-if="!managing && !managingDisplay && !inLights" class="bottom-dock">
      <nav class="tabbar" :class="{'no-orb':!showVoiceOrb}" :data-tab="tab" aria-label="主导航">
        <span class="tab-slider" aria-hidden="true"></span>
        <button class="tab-btn" :aria-current="tab==='home'?'page':undefined" @click="switchTab('home')">
          <svg class="tab-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M10.7 3.5a2.2 2.2 0 0 1 2.6 0l6.4 5c.72.56 1.15 1.42 1.15 2.34V18a2.8 2.8 0 0 1-2.8 2.8H5.95A2.8 2.8 0 0 1 3.15 18v-7.16c0-.92.43-1.78 1.15-2.34l6.4-5Z" fill="currentColor"/>
            <circle cx="12" cy="14" r="2.7" :fill="tab==='home' ? '#f5a623' : '#ffffff'"/>
          </svg>
          <span>栖光</span>
        </button>
        <div v-if="showVoiceOrb" class="orb-slot">
          <button
            type="button"
            class="siri-btn"
            :class="{active: inVoice}"
            :disabled="!online"
            aria-label="语音控制"
            title="语音控制"
            @click="inVoice=true"
          >
            <SiriOrb :size="46" :active="inVoice" :disabled="!online"/>
          </button>
        </div>
        <button class="tab-btn" :aria-current="tab==='me'?'page':undefined" @click="switchTab('me')">
          <svg class="tab-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9.1" fill="currentColor"/>
            <path d="M8.6 13.5c.95 1.55 2.15 2.3 3.4 2.3s2.45-.75 3.4-2.3" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>
          </svg>
          <span>我的</span>
        </button>
      </nav>
    </div>

    <VoiceAssistant
      v-if="inVoice && !inLights"
      :cards="viewCards"
      :rooms="rooms"
      :online="online"
      @close="inVoice=false"
    />

    <!-- Card Size Picker Sheet -->
    <div v-if="cardSizeSheet && cardEditing" class="sheet-mask" @click.self="cardSizeSheet=false">
      <div v-sheet-dismiss="() => { cardSizeSheet = false }" class="sheet-box" role="dialog" aria-modal="true" aria-label="切换卡片大小">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="sheet-head">
          <b>切换大小（已选 {{chosenCardIds.length}}）</b>
          <button class="sheet-close" aria-label="关闭" @click="cardSizeSheet=false"><X :size="18"/></button>
        </div>
        <div class="size-options">
          <button class="size-option" @click="applyCardSize('wide')">
            <b>通栏大卡</b>
            <small>横跨两列，展示更多状态摘要或房间快捷栏</small>
          </button>
          <button class="size-option" @click="applyCardSize('square')">
            <b>半宽中卡</b>
            <small>双列并排标准卡片，兼顾清晰度与屏效</small>
          </button>
          <button class="size-option" @click="applyCardSize('mini')">
            <b>半宽小卡</b>
            <small>紧凑单行高度，适合传感器等精简展示</small>
          </button>
        </div>
      </div>
    </div>

    <div v-if="inPresence && !detailCard" class="sheet-mask device-sheet-mask" @click.self="inPresence=false">
      <section v-sheet-dismiss="() => { inPresence = false }" class="sheet-box" role="dialog" aria-modal="true" aria-label="人在传感器">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="sheet-head">
          <div class="sheet-title-group">
            <b>人在传感器</b>
            <small>{{presenceSummary}} · 共 {{sensors.length}} 台</small>
          </div>
          <button class="sheet-close" aria-label="关闭人在传感器" @click="inPresence=false"><X :size="18"/></button>
        </div>
        <div class="sensor-list">
          <button
            v-for="s in sensors"
            :key="s.id"
            class="sensor-row"
            :class="{occupied:s.active, unknown:!s.active && s.state!=='无人'}"
            @click="openDeviceDetail(s.id)"
          >
            <span class="sensor-icon" aria-hidden="true"><DeviceGlyph kind="presence" :active="s.active"/></span>
            <span class="sensor-copy">
              <b>{{s.label}}</b>
              <small>{{s.details || s.name}}</small>
            </span>
            <span class="sensor-pill">{{s.state}}</span>
            <ChevronRight :size="16" class="sensor-arrow"/>
          </button>
        </div>
      </section>
    </div>

    <div v-if="inPlugs && !detailCard" class="sheet-mask device-sheet-mask" @click.self="inPlugs=false">
      <section v-sheet-dismiss="() => { inPlugs = false }" class="sheet-box" role="dialog" aria-modal="true" aria-label="智能插座">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="sheet-head">
          <div class="sheet-title-group">
            <b>智能插座</b>
            <small>{{allPlugs.summary}} · 共 {{plugs.length}} 台</small>
          </div>
          <button class="sheet-close" aria-label="关闭插座列表" @click="inPlugs=false"><X :size="18"/></button>
        </div>
        <div class="plug-groups">
          <section v-for="g in plugRooms" :key="g.id" class="plug-group" :ref="el=>setPlugSection(g.id,el)">
            <div class="plug-group-head">
              <h4>{{g.name}}</h4>
              <small :class="{lit:g.active}">{{g.summary}}</small>
            </div>
            <div class="plug-card">
              <div v-for="c in g.list" :key="c.id" class="plug-row">
                <button class="plug-name" @click="openDeviceDetail(c.id)">
                  <span class="plug-icon" :class="{on:c.active}" aria-hidden="true"><DeviceGlyph kind="plug" :active="c.active"/></span>
                  <span class="plug-copy">
                    <b>{{c.name}}</b>
                    <small :class="{on:c.active}">{{online ? c.plug?.display ?? '电源未知' : '未知'}}</small>
                  </span>
                  <ChevronRight :size="15" class="plug-arrow"/>
                </button>
                <button
                  class="plug-power"
                  :class="{on:c.active}"
                  :disabled="!online || !!busy || !c.plug?.toggle"
                  :aria-label="g.name+c.name+'电源'"
                  :aria-pressed="c.active"
                  @click="setPlugPower([c.id],c.active?'off':'on')"
                >
                  <Power :size="18" :stroke-width="2.1"/>
                </button>
              </div>
            </div>
          </section>
        </div>
      </section>
    </div>

    <!-- Device Detail Drawer -->
    <WallSwitch v-if="detailCard?.rockers.length && !inLights && !wallProperties" :card="detailCard"
      @back="closeDetail" @properties="wallProperties=true"/>
    <VacuumPanel v-else-if="detailCard?.isVacuum && !inLights" :card="detailCard" @close="closeDetail"/>
    <LockPanel v-else-if="detailCard?.isLock && !inLights" :card="detailCard" @close="closeDetail"/>
    <AppliancePanel v-else-if="detailCard?.isAppliance && !inLights" :card="detailCard" @close="closeDetail"/>
    <div v-else-if="detailCard && !inLights" class="sheet-mask device-sheet-mask" @click.self="backFromDetail">
      <div v-sheet-dismiss="backFromDetail" class="sheet-box detail-sheet" role="dialog" aria-modal="true" :aria-label="detailCard.name">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="detail-head">
          <span class="detail-icon" :class="{active:detailCard.active && !!detailLamp, glyph:!detailLamp}">
            <DeviceGlyph v-if="!detailLamp" :kind="detailCard.glyph" :active="detailCard.active"/>
            <component v-else :is="detailCard.icon" :size="20" :stroke-width="1.9"/>
          </span>
          <div class="detail-meta">
            <h3>{{detailCard.name}}</h3>
            <small>{{detailCard.room}} · {{detailCard.brand}} · {{detailCard.items.length}} 项</small>
          </div>
          <button class="sheet-close" aria-label="关闭设备详情" @click="backFromDetail"><X :size="18"/></button>
        </div>

        <!-- Lamp quick controls when opened from a LightCard -->
        <div v-if="detailLamp" class="lamp-detail-controls">
          <button
            class="lamp-power-btn"
            :class="{on:detailLamp.value==='on'}"
            :disabled="!online || !detailLamp.toggle || detailLamp.powerBusy"
            @click="toggle(detailLamp.id)"
          >
            <Power :size="18" :stroke-width="2.1"/>
            <span>{{detailLamp.value==='on'?'灯光已开启 · 点击关闭':'灯光已关闭 · 点击开启'}}</span>
          </button>

          <fieldset
            v-if="detailLamp.light.dimmable || detailLamp.light.temperature"
            class="lamp-sliders"
            :disabled="!online || !detailLamp.toggle || detailLamp.powerBusy || detailLamp.value!=='on'"
          >
            <div v-if="detailLamp.light.dimmable" class="lamp-slider-group">
              <div class="lamp-slider-head">
                <span class="lamp-slider-label"><Sun :size="15"/>亮度</span>
                <b class="lamp-slider-val">{{detailBright ?? detailLamp.light.percent ?? '—'}}%</b>
              </div>
              <div class="lamp-slider">
                <div class="lamp-track" :style="{'--ratio':String(detailBrightRatio)}">
                  <div class="lamp-fill"></div>
                  <div class="lamp-thumb"></div>
                </div>
                <input
                  class="lamp-native"
                  type="range"
                  min="1"
                  max="100"
                  :value="detailBrightPercent"
                  aria-label="亮度"
                  @input="previewLampDetail($event,'brightness')"
                  @change="commitLampDetail($event,'brightness')"
                  @pointercancel="clearLampPreview"
                  @blur="clearLampPreview"
                />
              </div>
            </div>

            <div v-if="detailLamp.light.temperature" class="lamp-slider-group">
              <div class="lamp-slider-head">
                <span class="lamp-slider-label"><Thermometer :size="15"/>色温</span>
                <b class="lamp-slider-val">{{detailTemp ?? detailLamp.light.temperature.value ?? '—'}} K</b>
              </div>
              <div class="lamp-slider">
                <div class="lamp-track temp-track" :style="{'--ratio':String(detailTempRatio)}">
                  <div class="lamp-thumb"></div>
                </div>
                <input
                  class="lamp-native"
                  type="range"
                  :min="detailLamp.light.temperature.min"
                  :max="detailLamp.light.temperature.max"
                  :value="detailTemp ?? detailLamp.light.temperature.value"
                  aria-label="色温"
                  @input="previewLampDetail($event,'color_temp_kelvin')"
                  @change="commitLampDetail($event,'color_temp_kelvin')"
                  @pointercancel="clearLampPreview"
                  @blur="clearLampPreview"
                />
              </div>
              <span class="temp-scale"><span>暖光</span><span>自然</span><span>冷白</span></span>
            </div>
          </fieldset>
        </div>

        <details v-if="detailLamp" class="more-entities">
          <summary>全部设备属性（{{detailCard.items.length}} 项）<ChevronDown :size="16"/></summary>
          <div class="entity-list">
            <div class="entity-row" v-for="i in detailCard.items" :key="i.id">
              <div class="entity-label">
                <span class="entity-name">{{i.name}}</span>
                <span v-if="i.toggle" class="entity-sub" :class="{on:i.value==='on'}">{{i.display}}</span>
              </div>
              <button
                v-if="i.toggle"
                class="entity-toggle"
                :class="{on:i.value==='on', busy:i.id.startsWith('light.') ? i.powerBusy : busy===i.id}"
                :disabled="!online || (i.id.startsWith('light.') ? i.powerBusy : !!busy)"
                @click="toggle(i.id)"
              >
                <Power :size="14" :stroke-width="2.3"/>
                <span>{{i.value==='on'?'关闭':'开启'}}</span>
              </button>
              <select
                v-else-if="i.choices.length"
                class="entity-select"
                :aria-label="i.name"
                :disabled="!!busy||!online"
                :value="i.value"
                @change="choose($event,i.id,i.value)"
              >
                <option v-if="!i.choices.includes(i.value)" disabled :value="i.value">{{i.display}}</option>
                <option v-for="choice in i.choices" :key="choice" :value="choice">{{choice}}</option>
              </select>
              <b v-else class="entity-val">{{i.display}}</b>
            </div>
          </div>
        </details>

        <div v-else class="entity-list">
          <div class="entity-row" v-for="i in detailCard.items" :key="i.id">
            <div class="entity-label">
              <span class="entity-name">{{i.name}}</span>
              <span v-if="i.toggle" class="entity-sub" :class="{on:i.value==='on'}">{{i.display}}</span>
            </div>
            <button
              v-if="i.toggle"
              class="entity-toggle"
              :class="{on:i.value==='on', busy:i.id.startsWith('light.') ? i.powerBusy : busy===i.id}"
              :disabled="!online || (i.id.startsWith('light.') ? i.powerBusy : !!busy)"
              @click="toggle(i.id)"
            >
              <Power :size="14" :stroke-width="2.3"/>
              <span>{{i.value==='on'?'关闭':'开启'}}</span>
            </button>
            <select
              v-else-if="i.choices.length"
              class="entity-select"
              :aria-label="i.name"
              :disabled="!!busy||!online"
              :value="i.value"
              @change="choose($event,i.id,i.value)"
            >
              <option v-if="!i.choices.includes(i.value)" disabled :value="i.value">{{i.display}}</option>
              <option v-for="choice in i.choices" :key="choice" :value="choice">{{choice}}</option>
            </select>
            <b v-else class="entity-val">{{i.display}}</b>
          </div>
        </div>
      </div>
    </div>
  </template>
</main>
</template>

<style scoped>
:global(body:has(.device-sheet-mask)) {
  overflow: hidden;
}

.shell {
  margin: 0 auto;
  max-width: 940px;
  padding: calc(12px + env(safe-area-inset-top)) 12px calc(108px + env(safe-area-inset-bottom));
}

.shell.card-editing {
  padding-bottom: calc(96px + env(safe-area-inset-bottom));
}

.edit-dim {
  opacity: 0.35;
  pointer-events: none;
  transition: opacity 180ms ease;
}

.shell.card-dragging {
  user-select: none;
  -webkit-user-select: none;
}

/* Header */
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 4px 12px;
}

.brand-mark {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.brand-logo {
  display: block;
  width: 28px;
  height: 28px;
  flex: none;
}

.brand-title {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.brand-mark strong {
  font-size: 21px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.1;
  color: var(--ink-primary);
  white-space: nowrap;
}

.brand-pinyin {
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  line-height: 1;
  color: var(--teal-800);
  opacity: 0.82;
  white-space: nowrap;
}

/* Card Editing Fixed Topbar */
.edit-topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(8px + env(safe-area-inset-top)) 10px 8px;
  background: rgba(246, 249, 249, 0.94);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-bottom: 1px solid var(--border-subtle);
}

.edit-title {
  font-size: 16.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.edit-nav-btn {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  color: var(--ink-primary);
}

.edit-done {
  color: #00b884;
}

/* Global floating toast styles live in theme.css */

/* Reconnect bar */
.reconnect-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 13px;
  margin-bottom: 10px;
  border-radius: 18px;
  background: var(--surface);
  border: 1px solid rgba(190, 63, 57, 0.16);
  box-shadow: var(--shadow-sm);
}

.reconnect-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.reconnect-text b {
  font-size: 14.5px;
  color: var(--ink-primary);
}

.reconnect-text span {
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.reconnect-btn {
  padding: 9px 15px;
  font-size: 13.5px;
  flex: none;
}

/* Hero Cards (Login & My Home) */
.hero-card {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  margin: 10px 0 12px;
  border-radius: var(--radius-lg);
  padding: 22px 20px;
  background: linear-gradient(135deg, #0c3d41 0%, #13615c 58%, #1a7c70 100%);
  color: #ffffff;
  box-shadow: var(--shadow-lg);
}

.login-hero {
  margin-top: 24px;
  padding: 30px 24px 28px;
}

.hero-glow {
  position: absolute;
  right: -36px;
  top: -42px;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(251, 191, 36, 0.36) 0%, rgba(251, 191, 36, 0.08) 46%, transparent 72%);
  z-index: -1;
  pointer-events: none;
}

.hero-art {
  position: absolute;
  right: -10px;
  top: 22px;
  padding: 26px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 0 0 28px rgba(255, 255, 255, 0.045), 0 0 0 58px rgba(255, 255, 255, 0.025);
  z-index: -1;
  pointer-events: none;
}

.hero-art img {
  display: block;
  filter: brightness(0) invert(1);
  opacity: 0.24;
}

.hero-eyebrow {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: rgba(226, 251, 245, 0.8);
}

.hero-card h1 {
  margin: 8px 0 0;
  font-size: 27px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.hero-desc {
  margin: 10px 0 18px;
  max-width: 440px;
  font-size: 14.5px;
  line-height: 1.6;
  color: rgba(232, 252, 247, 0.88);
  overflow-wrap: anywhere;
}

.remember-row {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  margin-bottom: 18px;
  font-size: 13.5px;
  color: rgba(236, 253, 249, 0.92);
  cursor: pointer;
}

.remember-row input {
  width: 18px;
  height: 18px;
  margin: 0;
  accent-color: var(--amber-400);
}

.hub-form {
  margin-top: 4px;
}

.hub-label {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: rgba(232, 252, 247, 0.9);
}

.hub-input {
  width: 100%;
  border: 1.5px solid rgba(255, 255, 255, 0.24);
  border-radius: 14px;
  padding: 13px 15px;
  font-size: 16px;
  color: var(--ink-primary);
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 4px 14px rgba(8, 35, 38, 0.14);
}

.hub-input:focus {
  outline: none;
  border-color: var(--amber-400);
  box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.3);
}

.hub-tip {
  margin: 10px 0 14px;
  font-size: 13px;
  line-height: 1.55;
  color: rgba(226, 251, 245, 0.82);
}

.hub-error {
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(254, 226, 226, 0.18);
  border: 1px solid rgba(252, 165, 165, 0.45);
  color: #fff2f2;
  font-size: 13px;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.hero-btn-main {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 12px 22px;
  border-radius: var(--radius-pill);
  background: #ffffff;
  color: var(--teal-800);
  font-size: 14.5px;
  font-weight: 700;
  box-shadow: 0 6px 20px rgba(7, 36, 38, 0.2);
}

.hero-btn-ghost {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 12px 20px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 600;
  border: 1px solid rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(8px);
}

/* My Home brand stats */
.house-hero {
  margin-top: 10px;
}

.brand-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
}

.brand-pill {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 6px 12px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(8px);
  font-size: 13px;
  color: rgba(242, 253, 250, 0.95);
  white-space: nowrap;
}

.brand-pill b {
  font-size: 15px;
  font-weight: 700;
  color: #ffffff;
}

.brand-pill.muted {
  color: rgba(226, 251, 245, 0.78);
}

/* Settings & Profile */
.settings-card {
  border-radius: 20px;
  background: var(--surface);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 15px 16px;
  text-align: left;
  color: var(--ink-primary);
  font-size: 15px;
  font-weight: 600;
}

.setting-row + .setting-row,
.brands-panel + .setting-row {
  border-top: 1px solid var(--border-subtle);
}

button.setting-row:hover:not(:disabled),
.setting-toggle:not(.disabled):hover {
  background: var(--surface-soft);
}

.setting-toggle {
  cursor: pointer;
}

.setting-toggle.disabled {
  opacity: 0.48;
  cursor: default;
}

.setting-toggle.disabled .switch-input {
  cursor: default;
}

.setting-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: var(--teal-100);
  color: var(--teal-700);
  flex: none;
}

.spinning {
  animation: sync-spin 1.1s linear infinite;
}

.setting-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.setting-title {
  flex: 1;
}

.setting-sub {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sync-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: #f2f4f5;
  color: var(--ink-muted);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}

.sync-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.sync-pill.ok {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.sync-pill.busy {
  background: var(--amber-50);
  color: var(--warn-text);
}

.sync-pill.warn {
  background: var(--danger-bg);
  color: var(--danger-text);
}

@keyframes sync-spin {
  to { transform: rotate(360deg); }
}

.setting-meta {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-muted);
}

.chevron {
  color: var(--ink-muted);
  transition: transform var(--t-base) var(--ease-out);
}

.chevron.expanded {
  transform: rotate(180deg);
}

.brands-panel {
  padding: 4px 18px 18px;
  background: var(--surface-soft);
  border-top: 1px solid var(--border-subtle);
}

.brands-intro {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 0 14px;
}

.brands-intro p {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.ha-link {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  padding: 7px 12px;
  border-radius: var(--radius-pill);
  background: var(--teal-100);
  color: var(--teal-700);
  font-size: 13px;
  font-weight: 600;
}

.platform-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.platform-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 15px;
  background: var(--surface);
  border: 1px solid var(--border-subtle);
}

.platform-row.interactive {
  cursor: pointer;
}

.platform-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.platform-info b {
  font-size: 14.5px;
  color: var(--ink-primary);
}

.platform-info small {
  font-size: 12.5px;
  color: var(--ink-muted);
}

.status-chip {
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--ok-bg);
  color: var(--ok-text);
  white-space: nowrap;
}

.status-chip.readonly {
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.switch-wrap {
  display: inline-flex;
  align-items: center;
}

.switch-input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 44px;
  height: 26px;
  margin: 0;
  border-radius: var(--radius-pill);
  background: #d5e0e0;
  cursor: pointer;
  transition: background-color var(--t-fast) ease;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
  transition: transform var(--t-base) var(--ease-out);
}

.switch-input:checked {
  background: var(--teal-600);
}

.switch-input:checked::after {
  transform: translateX(18px);
}

.signout-card {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 100%;
  margin-top: 14px;
  padding: 15px 18px;
  border-radius: 20px;
  background: var(--surface);
  border: 1px solid rgba(190, 63, 57, 0.14);
  box-shadow: var(--shadow-xs);
  color: var(--danger-text);
  font-size: 15px;
  font-weight: 600;
}

.signout-card:hover:not(:disabled) {
  background: var(--danger-bg);
}

/* Home Swipe Area & Directional Transition */
.home-view {
  min-height: calc(100dvh - 170px);
  overflow-x: clip;
}

.room-stage {
  transition: transform 200ms var(--ease-out), opacity 180ms ease;
}

.room-stage.swiping {
  transition: none;
  will-change: transform, opacity;
}

.room-stage.from-right {
  animation: room-in-right 210ms var(--ease-out);
}

.room-stage.from-left {
  animation: room-in-left 210ms var(--ease-out);
}

@keyframes room-in-right {
  from { opacity: 0.6; transform: translate3d(28px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}

@keyframes room-in-left {
  from { opacity: 0.6; transform: translate3d(-28px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}

/* Rooms Sticky Bar & Underline Tabs */
.rooms-sentinel {
  height: 1px;
  margin-bottom: -1px;
  pointer-events: none;
}

.rooms-sticky {
  position: sticky;
  top: env(safe-area-inset-top, 0px);
  z-index: 4;
  margin: 0 -12px 10px;
  padding: 4px 0 2px;
  transition: background-color 180ms ease, box-shadow 180ms ease;
}

.rooms-sticky::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 100%;
  height: env(safe-area-inset-top, 0px);
  background: transparent;
  transition: background-color 180ms ease;
  pointer-events: none;
}

.rooms-sticky.stuck {
  background: rgba(220, 232, 231, 0.84);
  backdrop-filter: blur(20px) saturate(150%);
  -webkit-backdrop-filter: blur(20px) saturate(150%);
  box-shadow: 0 1px 0 rgba(20, 56, 60, 0.06), 0 6px 18px rgba(14, 42, 46, 0.045);
}

.rooms-sticky.stuck::before {
  background: rgba(220, 232, 231, 0.84);
  backdrop-filter: blur(20px) saturate(150%);
  -webkit-backdrop-filter: blur(20px) saturate(150%);
}

@media (min-width: 964px) {
  .rooms-sticky.stuck {
    border-radius: 0 0 18px 18px;
  }
}

.rooms-nav {
  display: flex;
  align-items: center;
  gap: 20px;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 2px 16px 0;
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 20px), transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 20px), transparent 100%);
}

.rooms-nav::-webkit-scrollbar {
  display: none;
}

.room-tab {
  position: relative;
  flex: none;
  padding: 6px 0 10px;
  font-size: 15px;
  font-weight: 500;
  color: #667e82;
  white-space: nowrap;
  transition: color 180ms ease;
}

.room-tab::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 2px;
  width: 20px;
  height: 2.8px;
  border-radius: 999px;
  background: var(--teal-700);
  transform: translateX(-50%) scaleX(0.35);
  opacity: 0;
  transition: transform 220ms var(--ease-out), opacity 180ms ease;
}

.room-tab.selected {
  color: var(--ink-primary);
  font-weight: 600;
}

.room-tab.selected::after {
  transform: translateX(-50%) scaleX(1);
  opacity: 1;
}

.room-tab:active:not(:disabled) {
  transform: none;
  opacity: 0.7;
}

/* Weather & Sun Conditions Strip — sunlit frosted ambient pill */
.conditions-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding: 7px 10px 7px 9px;
  margin-bottom: 10px;
  border-radius: 16px;
  background: linear-gradient(110deg, rgba(255, 255, 255, 0.74) 0%, rgba(255, 251, 241, 0.64) 100%);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 3px 12px rgba(18, 52, 56, 0.04);
}

.weather-main {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}

.weather-badge {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: linear-gradient(135deg, #fef3d3, #fae0a2);
  color: #bd7814;
  flex: none;
}

.weather-icon {
  display: block;
}

.weather-temp {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
}

.weather-sky {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--teal-800);
  opacity: 0.85;
}

.sun-pills {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.sun-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}

.sun-pill.rise {
  background: rgba(251, 236, 198, 0.62);
  color: #9e6714;
}

.sun-pill.set {
  background: rgba(246, 224, 208, 0.58);
  color: #9b5534;
}

.sun-pill.rise svg {
  color: #c78118;
}

.sun-pill.set svg {
  color: #bf643c;
}

/* Empty state */
.empty-state {
  text-align: center;
  padding: 46px 24px;
  margin-bottom: 14px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.empty-badge {
  display: inline-grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 20px;
  background: var(--teal-100);
  color: var(--teal-700);
  margin-bottom: 12px;
}

.empty-badge.warn {
  background: var(--amber-50);
  color: var(--warn-text);
}

.empty-state h3 {
  margin: 0 0 6px;
  font-size: 18px;
  color: var(--ink-primary);
}

.empty-state p {
  margin: 0 auto 22px;
  max-width: 300px;
  font-size: 13.5px;
  color: var(--ink-secondary);
}

.empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

/* Unified 2-col (4-col wide) Free-size Cards Grid */
.home-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 62px;
  gap: 10px;
  grid-auto-flow: row;
}

@media (min-width: 720px) {
  .home-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.home-slot {
  min-width: 0;
  grid-row: span 2;
}

.home-slot.wide {
  grid-column: span 2;
}

.home-slot.mini,
.home-slot.compact-wide {
  grid-row: span 1;
}

.home-slot > :deep(.overview),
.home-slot > :deep(.dcard),
.home-slot > :deep(.lamp) {
  width: 100%;
  height: 100%;
}

.home-slot.moving {
  border-radius: 18px;
  outline: 1.5px dashed rgba(0, 0, 0, 0.16);
  outline-offset: -2px;
}

.card-resizing .home-slot:not(.moving) {
  opacity: 0.25;
}

/* Card Editing Bottom Toolbar */
.card-tools {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 9;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 9px 6px calc(12px + env(safe-area-inset-bottom));
  background: rgba(250, 251, 251, 0.94);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-top: 1px solid #e6e7ea;
}

.card-tools button {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  max-width: 112px;
  padding: 4px 0;
  color: #1a1a1a;
  font-size: 11px;
  font-weight: 500;
}

.card-tools .tool-danger {
  color: var(--danger-text);
}

/* Floating Dock with Centered Siri-style Voice Orb */
.bottom-dock {
  position: fixed;
  z-index: 5;
  bottom: calc(28px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
}

.tabbar {
  --side-w: 84px;
  --orb-slot: 56px;
  --pill-w: 16px;
  --pad-x: 8px;
  position: relative;
  display: grid;
  grid-template-columns: var(--side-w) var(--orb-slot) var(--side-w);
  align-items: center;
  padding: 4px var(--pad-x);
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.09), 0 1px 4px rgba(0, 0, 0, 0.04);
}

.tabbar.no-orb {
  --side-w: 70px;
  --orb-slot: 0px;
  --pad-x: 10px;
  grid-template-columns: var(--side-w) var(--side-w);
}

.tab-slider {
  position: absolute;
  bottom: 5px;
  left: calc(var(--pad-x) + (var(--side-w) - var(--pill-w)) / 2);
  width: var(--pill-w);
  height: 2.6px;
  border-radius: var(--radius-pill);
  background: var(--teal-700);
  transition: transform 280ms cubic-bezier(0.32, 0.72, 0, 1);
  pointer-events: none;
}

.tabbar[data-tab="me"] .tab-slider {
  transform: translateX(calc(var(--side-w) + var(--orb-slot)));
}

.orb-slot {
  position: relative;
  z-index: 2;
  display: grid;
  place-items: center;
  height: 48px;
}

.siri-btn {
  position: relative;
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
}

.siri-btn:hover:not(:disabled) {
  transform: scale(1.05);
}

.siri-btn:active:not(:disabled) {
  transform: scale(0.92);
}

.siri-btn:disabled {
  opacity: 1;
}

.tab-btn {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 48px;
  padding-bottom: 4px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  color: #8c9da1;
}

.tab-glyph {
  width: 21px;
  height: 21px;
  display: block;
}

.tab-btn[aria-current] {
  color: var(--ink-primary);
  font-weight: 600;
}

.tab-btn:active:not(:disabled) {
  transform: scale(0.95);
}

/* Bottom Sheets (Size Picker & Device Detail Drawer) */
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.sheet-box {
  width: min(100%, 600px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 10px 18px calc(20px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sheet-rise 220ms var(--ease-out);
}

/* Presence & Smart Plug Drawers */
.sheet-title-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.sheet-title-group small {
  font-size: 12.5px;
  color: var(--ink-muted);
}

.sensor-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sensor-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 12px;
  border-radius: 16px;
  background: #f5f7f8;
  text-align: left;
  transition: background-color 160ms ease, transform 140ms var(--ease-out);
}

.sensor-row.occupied {
  background: #eff9f6;
}

.sensor-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  flex: none;
}

.sensor-copy {
  flex: 1;
  min-width: 0;
}

.sensor-copy b {
  display: block;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.sensor-copy small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sensor-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: #e6ebed;
  color: #55646b;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex: none;
}

.sensor-row.occupied .sensor-pill {
  background: #0d9478;
  color: #ffffff;
}

.sensor-row.unknown .sensor-pill {
  background: #fef3dc;
  color: #9e6312;
}

.sensor-arrow {
  color: #a0aab0;
  flex: none;
}

.plug-groups {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.plug-group {
  flex: none;
}

.plug-group-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 0 4px 6px;
}

.plug-group-head h4 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.plug-group-head small {
  font-size: 12px;
  color: var(--ink-muted);
}

.plug-group-head small.lit {
  color: #0b846d;
  font-weight: 500;
}

.plug-card {
  padding: 2px 12px;
  border-radius: 16px;
  background: #f5f7f8;
}

.plug-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
}

.plug-row + .plug-row {
  border-top: 1px solid rgba(14, 59, 64, 0.06);
}

.plug-name {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 11px;
  text-align: left;
  min-height: 44px;
}

.plug-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  flex: none;
}

.plug-copy {
  flex: 1;
  min-width: 0;
}

.plug-copy b {
  display: block;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plug-copy small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

.plug-copy small.on {
  color: #0b846d;
  font-weight: 500;
}

.plug-arrow {
  color: #a0aab0;
  flex: none;
}

.plug-power {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: #e5eaec;
  color: #2c353d;
  flex: none;
  transition: transform 140ms var(--ease-out), background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.plug-power:active:not(:disabled) {
  transform: scale(0.92);
}

.plug-power.on {
  background: #0d9478;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(13, 148, 120, 0.28);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 12px;
  flex: none;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
}

.sheet-head b {
  font-size: 16.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.sheet-close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f3f5;
  color: var(--ink-secondary);
  flex: none;
}

.size-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.size-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  padding: 13px 15px;
  border-radius: 14px;
  background: #f5f6f8;
  text-align: left;
}

.size-option b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
}

.size-option small {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
}

/* Device Detail Drawer */
.detail-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.detail-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.detail-icon.glyph {
  background: transparent;
  width: 42px;
  height: 42px;
}

.detail-icon.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-500));
  color: #ffffff;
}

.detail-meta {
  flex: 1;
  min-width: 0;
}

.detail-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.lamp-detail-controls {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 12px;
}

.lamp-power-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 13px 16px;
  border-radius: 15px;
  background: #f2f3f5;
  color: #1a1a1a;
  font-size: 15px;
  font-weight: 600;
}

.lamp-power-btn.on {
  background: #00c48c;
  color: #ffffff;
}

.lamp-sliders {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0;
  margin: 0;
  border: 0;
}

.lamp-sliders:disabled {
  opacity: 0.45;
}

.lamp-slider-group {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 13px 14px;
  border-radius: 16px;
  background: #f5f6f8;
}

.lamp-slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.lamp-slider-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 500;
  color: #55585e;
}

.lamp-slider-val {
  font-size: 14px;
  font-weight: 600;
  color: #1a1a1a;
}

.lamp-slider {
  position: relative;
  height: 36px;
  display: flex;
  align-items: center;
}

.lamp-track {
  position: relative;
  width: 100%;
  height: 28px;
  border-radius: 999px;
  background: #e6e7ea;
  overflow: hidden;
  pointer-events: none;
}

.lamp-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(28px + (100% - 28px) * var(--ratio));
  border-radius: 999px;
  background: linear-gradient(90deg, #ffbd2e, #ffca4d);
}

.temp-track {
  background: linear-gradient(90deg, #ffb157 0%, #ffe8bf 40%, #fffdf8 68%, #cbe4ff 100%);
}

.lamp-thumb {
  position: absolute;
  top: 3px;
  left: calc(3px + (100% - 28px) * var(--ratio));
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.16);
}

.lamp-native {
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

.more-entities summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 14px;
  border-radius: 14px;
  background: var(--surface-soft);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  list-style: none;
  cursor: pointer;
}

.more-entities summary::-webkit-details-marker {
  display: none;
}

.more-entities summary svg {
  transition: transform 200ms var(--ease-out);
}

.more-entities[open] summary {
  margin-bottom: 8px;
}

.more-entities[open] summary svg {
  transform: rotate(180deg);
}

.entity-list {
  padding: 4px 12px;
  border-radius: 16px;
  background: var(--surface-soft);
}

.entity-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 0;
  font-size: 13.5px;
}

.entity-row + .entity-row {
  border-top: 1px solid var(--border-subtle);
}

.entity-label {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.entity-name {
  color: var(--ink-primary);
  font-weight: 500;
  overflow-wrap: anywhere;
}

.entity-sub {
  font-size: 12px;
  color: var(--ink-muted);
}

.entity-sub.on {
  color: var(--teal-700);
  font-weight: 600;
}

.entity-val {
  max-width: 48%;
  text-align: right;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  overflow-wrap: anywhere;
  flex-shrink: 0;
}

.entity-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 13px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--border-default);
  color: var(--ink-primary);
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
  box-shadow: var(--shadow-xs);
}

.entity-toggle.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  border-color: transparent;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(20, 110, 99, 0.24);
}

.entity-toggle.busy {
  opacity: 0.7;
}

.entity-select {
  max-width: 54%;
  padding: 7px 26px 7px 11px;
  border-radius: 11px;
  border: 1px solid rgba(20, 110, 99, 0.24);
  background:
    var(--surface)
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23146e63' stroke-width='2.3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")
    no-repeat right 8px center;
  appearance: none;
  -webkit-appearance: none;
  color: var(--teal-800);
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { transform: translateY(24px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
