<script setup lang="ts">
import {features} from './features'
import {provide,ref,computed,watch,nextTick,onMounted,onBeforeUnmount} from 'vue'
import {accountName,preferenceWarning,savedPlugLinks,savePlugLink} from './preferences'
import {normalizePlugLinks,extractPlugPowerReadout,plugOffConfirmReason,isEligiblePlugTarget,PLUG_LINKS_KEY,type PlugLinksApi} from './plugLinks'
import {syncPrinterPlugDeviceId} from './printerCost'
import HomeToolsSheet from './HomeToolsSheet.vue'
import {homeIssues, homeOfflineDevices, lockState} from './homeTools'
import {alertThresholds} from './alertThresholds'
import ReminderView, {type ReminderSection} from './ReminderView.vue'
import {reminderSettings,saveReminder,selectedSpeakers as reminderSelectedSpeakers,speakers as reminderSpeakers} from './reminders'
import NetworkBadge from './NetworkBadge.vue'
import RoomManager from "./RoomManager.vue"
import HomeDisplayManager, {type AggregateOption} from './HomeDisplayManager.vue'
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
import PresencePanel from './PresencePanel.vue'
import GatewayPanel from './GatewayPanel.vue'
import PlugPanel from './PlugPanel.vue'
import ThermometerPanel from './ThermometerPanel.vue'
import WirelessSwitchPanel from './WirelessSwitchPanel.vue'
import GasGuardPanel from './GasGuardPanel.vue'
import BathHeaterPanel from './BathHeaterPanel.vue'
import CookerPanel from './CookerPanel.vue'
import FryerPanel from './FryerPanel.vue'
import KettlePanel from './KettlePanel.vue'
import WaterHeaterPanel from './WaterHeaterPanel.vue'
import FridgePanel from './FridgePanel.vue'
import HoodPanel from './HoodPanel.vue'
import DryerPanel from './DryerPanel.vue'
import WasherPanel from './WasherPanel.vue'
import SpeakerPanel from './SpeakerPanel.vue'
import AppliancePanel from './AppliancePanel.vue'
import PrinterPanel from './PrinterPanel.vue'
import CapLightControl from './cap/CapLightControl.vue'
import CapExtrasSection from './cap/CapExtrasSection.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'
import {extractPrinterInfo} from './capabilities'
import {resolveCountdownHighlight, resolveFallbackHighlights} from './cardHighlights'
import {timerFinished, dismissTimer, snoozeTimer, timerSpeechText} from './voiceTimer'
import VoiceAssistant from './VoiceAssistant.vue'
import SiriOrb from './SiriOrb.vue'
import HomeStatusStrip from './HomeStatusStrip.vue'
import WeatherCard from './WeatherCard.vue'
import EnergyCard from './EnergyCard.vue'
import DeveloperView from './DeveloperView.vue'
import {developerMode, setDeveloperMode} from './devMode'
import {useRuleHealth} from './ruleHealth'
import DeviceRules from './DeviceRules.vue'
import type {HaAutomation} from './home'
import SmartTab from './SmartTab.vue'
import type {PendingSmartDraft} from './smartDraft'
import {vSheetDismiss} from './sheetDismiss'
import {useBackLayer} from './backStack'
import {useCardLayout,ISSUES_CARD_ID,OFFLINE_CARD_ID,PLUGS_CARD_ID,PRESENCE_CARD_ID,SWITCHES_CARD_ID,LIGHTING_CARD_ID,ENV_CARD_ID,WEATHER_CARD_ID,ENERGY_CARD_ID,type Size} from './cardLayout'
import logo from './assets/qiguang.png?inline'
import {
  Moon, Monitor, Bell, PlugZap, Radar, Radio, LayoutGrid, AudioLines, Volume2, LogOut, ChevronRight, Power, ChevronDown,
  Bot, Layers, LampDesk, Refrigerator,
  WashingMachine, Wind, Flame, Fan, AlertTriangle, Info, ExternalLink,
  RefreshCw, X, Check, CheckSquare,
  Sun, Thermometer, SlidersHorizontal, EyeOff, Lock, Tv, Router, Droplets, Sparkles, Home,
  CookingPot, Coffee, AirVent, Blinds, Speaker, Wrench
} from 'lucide-vue-next'
import {securePage,hubAddress} from './hub'
import {visibleReleases} from './changelog'
import {
  TTS_VOICES, getSavedTtsEnabled, setSavedTtsEnabled, getSavedTtsVoice, setSavedTtsVoice,
  hasCloudTtsEndpoint, primeAudioPlayback, speakText, stopSpeaking, type TtsVoiceId
} from './nativeSpeech'
import {home,cards,outdoorWeather,electricityAccounts,utilityAccounts,haScenes,haScripts,haAutomations,activateScene,login,reconnectNow,switchAccount as switchHaAccount,switchingAccount,platforms,extras,showPlatform,logout,remember,hasSession,storageWarning,status,registryLoaded,statesLoaded,statesVisible,syncOnReturn,syncError,recoveryWarning,subscriptionWarning,syncing,manualSync,setPlugPower,toggle,lampDisplayName,notice,busy,exportDevDeviceSnapshot,type LightItem} from './home'

const runningSceneId=ref('')
let scenePulseTimer:number|undefined
async function triggerScene(id:string){
  if(cardEditing.value || !online.value) return
  const ok=await activateScene(id)
  if(!ok) return
  runningSceneId.value=id
  window.clearTimeout(scenePulseTimer)
  scenePulseTimer=window.setTimeout(()=>{ if(runningSceneId.value===id) runningSceneId.value='' }, 900)
}

const appVersion=__APP_VERSION__
const isDev=import.meta.env.DEV
const exportingSnapshot=ref(false)
async function syncDevSnapshot(){
  if(!isDev || !online.value || exportingSnapshot.value) return
  exportingSnapshot.value=true
  notice.value=''
  try{
    const payload=exportDevDeviceSnapshot()
    const res=await fetch('/__smart_home/dev-snapshot',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    })
    if(!res.ok) throw new Error('export_failed')
    notice.value=`已导出 ${payload.deviceCount} 台设备结构到本机开发文件`
  }catch{
    notice.value='导出设备结构失败，请确认使用本机 pnpm dev 访问'
  }finally{
    exportingSnapshot.value=false
  }
}

const address=ref(home)
const addressError=ref('')
const developerUnlocked=ref(isDev)
const managingDeveloper=ref(false)
const changelogOpen=ref(false)
const releases=computed(()=>visibleReleases())
let taps=0
let lastTap=0
function openChangelog(){
  taps=0
  changelogOpen.value=true
}
function openDeveloperPage(){
  themeOpen.value=false
  if(voiceOpen.value){ voiceOpen.value=false; stopSpeaking() }
  managingDeveloper.value=true
}
function tapVersion(){
  const now=Date.now()
  taps=now-lastTap<1000 ? taps+1 : 1
  lastTap=now
  if(taps<5) return
  taps=0
  changelogOpen.value=false
  developerUnlocked.value=true
  setDeveloperMode(true)
  openDeveloperPage()
}
function exitDeveloperMode(){
  taps=0
  setDeveloperMode(false)
  managingDeveloper.value=false
  developerUnlocked.value=false
}
const brandsOpen=ref(false)
const tab=ref<'home'|'me'>('home')
const tool=ref<'issues'|'offline'|null>(null)
let homeScroll=0
function switchTab(next:typeof tab.value){
  if(tab.value===next) return
  managingDeveloper.value=false
  if(cardEditing.value) exitCardEdit()
  closeDetail()
  tool.value=null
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
  const counts=new Map<string,{id:string,name:string,count:number}>()
  for(const p of platforms.value){
    const id=p.name==='美的' ? 'midea' : p.id
    counts.set(id,{id,name:p.name,count:0})
  }
  for(const card of cards.value){
    const metric=counts.get(card.brand==='美的' ? 'midea' : card.brandKey)
    if(metric) metric.count++
  }
  return [...counts.values()].filter(p=>p.count)
})
const totalDevices=computed(()=>brandCounts.value.reduce((sum,p)=>sum+p.count,0))
const extraPlatforms=computed(()=>platforms.value.filter(p=>!p.builtin))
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
const roomsScrollLeft=ref(false)
const roomsScrollRight=ref(false)
function updateRoomsScroll(){
  const el=roomsNav.value
  if(!el){ roomsScrollLeft.value=roomsScrollRight.value=false; return }
  roomsScrollLeft.value=el.scrollLeft > 4
  roomsScrollRight.value=el.scrollLeft + el.clientWidth < el.scrollWidth - 4
}
function updateRoomsStuck(){
  const s=roomsSentinel.value, b=roomsBar.value
  if(!s || !b || tab.value!=='home' || inLights.value || cardEditing.value){ roomsStuck.value=false; return }
  roomsStuck.value=b.getBoundingClientRect().top > s.getBoundingClientRect().top + 1
}
const roomStageEl=ref<HTMLElement>()
let roomAnim:Animation|null=null
let roomSwipe:{
  startX:number
  startY:number
  lastDx:number
  lastOffset:number
  lastOpacity:number
  width:number
  canLeft:boolean
  canRight:boolean
  lock:''|'x'|'y'
  samples:{x:number,t:number}[]
}|null=null

function swallowSwipeClick(e:MouseEvent){
  e.preventDefault()
  e.stopImmediatePropagation()
}

function animateRoomStage(keyframes:Keyframe[], duration:number){
  const el=roomStageEl.value
  if(!el) return
  roomAnim?.cancel()
  roomAnim=null
  el.style.transform=''
  el.style.opacity=''
  el.style.willChange=''
  if(typeof el.animate!=='function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const anim=el.animate(keyframes,{duration,easing:'cubic-bezier(0.22, 1, 0.36, 1)'})
  roomAnim=anim
  anim.onfinish=()=>{ if(roomAnim===anim) roomAnim=null }
  anim.oncancel=()=>{ if(roomAnim===anim) roomAnim=null }
}

function selectRoom(id:string, fromSwipe=false){
  const keys=[...rooms.value.keys()]
  const prevIdx=keys.indexOf(room.value)
  const nextIdx=keys.indexOf(id)
  const dir=prevIdx>=0 && nextIdx>=0 && nextIdx!==prevIdx ? (nextIdx>prevIdx ? 1 : -1) : 0
  room.value=id
  nextTick(()=>{
    if(dir && room.value===id){
      const dist=fromSwipe ? 56 : 34
      animateRoomStage(
        [{transform:`translate3d(${dir*dist}px, 0, 0)`, opacity:fromSwipe ? 0.48 : 0.68}, {transform:'translate3d(0, 0, 0)', opacity:1}],
        fromSwipe ? 210 : 190
      )
    }
    if(roomsStuck.value && room.value===id && roomsSentinel.value && roomsBar.value){
      const delta=roomsSentinel.value.getBoundingClientRect().top-roomsBar.value.getBoundingClientRect().top
      if(delta < -1)window.scrollTo(0,Math.max(0,window.scrollY+delta))
    }
  })
}

/* Horizontal swipe gesture to switch rooms on home tab (direct GPU transform, zero Vue re-render during drag) */
function canSwipeRoom(){
  return tab.value==='home' && !tool.value && !inLights.value && !inSwitches.value && !inPresence.value &&
    !inPlugs.value && !inVoice.value && !detailCard.value && !cardEditing.value &&
    !draggingCardId.value && rooms.value.size>1
}

function hasHorizontalScroller(target:EventTarget|null, boundary:HTMLElement|null){
  if(!(target instanceof Element)) return false
  if(target.closest('input,select,textarea,.slider-box,.rooms-nav,[data-no-room-swipe]')) return true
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

function swipeReleaseVelocity(samples:{x:number,t:number}[]){
  if(samples.length<2) return 0
  const end=samples[samples.length-1]!
  let ref=samples[0]!
  for(let i=samples.length-2; i>=0; i--){
    ref=samples[i]!
    if(end.t-ref.t>=45) break
  }
  const dt=end.t-ref.t
  return dt<4 ? 0 : (end.x-ref.x)/dt
}

function onHomeTouchStart(e:TouchEvent){
  if(e.touches.length!==1 || !canSwipeRoom()){ roomSwipe=null; return }
  const touch=e.touches[0]!
  // Leave edge zones free for HarmonyOS / iOS system back swipe
  if(touch.clientX<20 || touch.clientX>window.innerWidth-20){ roomSwipe=null; return }
  if(hasHorizontalScroller(e.target, e.currentTarget as HTMLElement|null)){ roomSwipe=null; return }
  const keys=[...rooms.value.keys()]
  const idx=keys.indexOf(room.value)
  roomSwipe={
    startX:touch.clientX,
    startY:touch.clientY,
    lastDx:0,
    lastOffset:0,
    lastOpacity:1,
    width:roomStageEl.value?.offsetWidth || window.innerWidth || 360,
    canLeft:idx>0,
    canRight:idx>=0 && idx<keys.length-1,
    lock:'',
    samples:[{x:touch.clientX, t:performance.now()}]
  }
}

function onHomeTouchMove(e:TouchEvent){
  if(!roomSwipe || e.touches.length!==1){ onHomeTouchEnd(true); return }
  if(!canSwipeRoom()){ onHomeTouchEnd(true); return }
  const touch=e.touches[0]!
  const dx=touch.clientX-roomSwipe.startX
  const dy=touch.clientY-roomSwipe.startY
  if(!roomSwipe.lock){
    if(Math.hypot(dx,dy)<7) return
    if(Math.abs(dx)>Math.abs(dy)*1.15){
      roomSwipe.lock='x'
      roomAnim?.cancel()
      roomAnim=null
      if(roomStageEl.value) roomStageEl.value.style.willChange='transform, opacity'
    }else{
      roomSwipe.lock='y'
      return
    }
  }
  if(roomSwipe.lock!=='x') return
  roomSwipe.lastDx=dx
  const now=performance.now()
  roomSwipe.samples.push({x:touch.clientX, t:now})
  while(roomSwipe.samples.length>6 && now-roomSwipe.samples[0]!.t>80) roomSwipe.samples.shift()

  const atBoundary=(dx>0 && !roomSwipe.canLeft) || (dx<0 && !roomSwipe.canRight)
  const abs=Math.abs(dx)
  const offset=atBoundary
    ? Math.sign(dx)*(1-1/(1+abs/110))*42
    : Math.sign(dx)*Math.min(roomSwipe.width*0.56, abs<=150 ? abs*0.84 : 126+(abs-150)*0.42)
  const opacity=atBoundary ? 1 : Math.max(0.68, 1-Math.abs(offset)/(roomSwipe.width*1.15))
  roomSwipe.lastOffset=offset
  roomSwipe.lastOpacity=opacity
  const el=roomStageEl.value
  if(el){
    el.style.transform=`translate3d(${offset.toFixed(1)}px, 0, 0)`
    el.style.opacity=opacity.toFixed(3)
  }
  if(e.cancelable) e.preventDefault()
}

function onHomeTouchEnd(cancelled=false){
  const s=roomSwipe
  roomSwipe=null
  if(!s || s.lock!=='x') return

  if(Math.abs(s.lastDx)>10){
    window.addEventListener('click', swallowSwipeClick, {capture:true, once:true})
    window.setTimeout(()=>window.removeEventListener('click', swallowSwipeClick, true), 110)
  }

  if(!cancelled && canSwipeRoom()){
    const vx=swipeReleaseVelocity(s.samples)
    const flickBack=(s.lastDx>0 && vx<-0.25) || (s.lastDx<0 && vx>0.25)
    const threshold=Math.min(54, Math.max(38, s.width*0.13))
    if(!flickBack && (Math.abs(s.lastDx)>=threshold || (Math.abs(s.lastDx)>=16 && Math.abs(vx)>=0.26))){
      const dir=s.lastDx<0 ? 1 : -1
      const keys=[...rooms.value.keys()]
      const idx=keys.indexOf(room.value)
      const next=keys[idx+dir]
      if(next!==undefined){
        selectRoom(next, true)
        return
      }
    }
  }

  animateRoomStage(
    [{transform:`translate3d(${s.lastOffset.toFixed(1)}px, 0, 0)`, opacity:s.lastOpacity}, {transform:'translate3d(0, 0, 0)', opacity:1}],
    200
  )
}
const managing=ref(false)
const managingDisplay=ref(false)
const managingSmart=ref(false)
const managingReminder=ref(false)
const reminderSection=ref<ReminderSection | null>(null)
const inSubpage=computed(()=>inLights.value || (tab.value==='me' && (managing.value || managingDisplay.value || managingSmart.value || managingReminder.value || managingDeveloper.value)))
const inVoice=ref(false)
const deviceRule=ref<{cardId:string,rule?:HaAutomation}>()
provide('deviceRules',(cardId:string,rule?:HaAutomation)=>{
  deviceRule.value={cardId,rule}
})
useBackLayer(computed(()=>!!deviceRule.value),()=>{ deviceRule.value=undefined })
const pendingSmartDraft=ref<PendingSmartDraft | null>(null)
const pendingDraftChoices=ref<PendingSmartDraft[]>()
function openSmartDraft(draft: PendingSmartDraft, choices?: PendingSmartDraft[]){
  pendingDraftChoices.value=choices
  inVoice.value=false
  managing.value=false
  managingDisplay.value=false
  managingReminder.value=false
  managingDeveloper.value=false
  pendingSmartDraft.value=draft
  managingSmart.value=true
  switchTab('me')
}
/* Home & Room Cards Layout (wide / square / mini + hidden home cards + drag reorder & corner resize) */
const {layout:cardLayout,patch:patchCardLayout}=useCardLayout()
const darkMedia=window.matchMedia('(prefers-color-scheme: dark)')
const systemDark=ref(darkMedia.matches)
const followTheme=()=>{systemDark.value=darkMedia.matches}
darkMedia.addEventListener('change',followTheme)
onBeforeUnmount(()=>darkMedia.removeEventListener('change',followTheme))
const appearance=computed({
  get:()=>cardLayout.value.theme ?? 'system',
  set:(value:'light'|'dark'|'system')=>patchCardLayout(next=>{
    if(value==='system') delete next.theme
    else next.theme=value
  })
})
const appearanceOptions = [
  {id: 'system' as const, label: '跟随系统'},
  {id: 'light' as const, label: '浅色'},
  {id: 'dark' as const, label: '深色'}
]
const appearanceLabel=computed(()=>appearanceOptions.find(o=>o.id===appearance.value)?.label ?? '跟随系统')
const themeOpen=ref(false)
const accountSheetOpen=ref(false)
function switchAccount(){
  accountSheetOpen.value=false
  void switchHaAccount()
}
async function doLogout(){
  accountSheetOpen.value=false
  await logout()
}
const reminderLabel=computed(()=>{
  if (!features.phonePush) return '预警阈值'
  const s=reminderSettings.value
  if(s.mode==='phone') return '仅手机'
  if(s.mode==='smart') return '智能提醒'
  const chosen=reminderSelectedSpeakers(s)
  if(chosen.length>1) return `${chosen.length} 台音箱`
  const match=reminderSpeakers.value.find(item=>item.target.notify===chosen[0])
  return match ? match.label : '固定音箱'
})
function toggleThemePanel(){
  themeOpen.value=!themeOpen.value
  if(themeOpen.value){ voiceOpen.value=false }
}
function toggleVoicePanel(){
  voiceOpen.value=!voiceOpen.value
  if(voiceOpen.value){ themeOpen.value=false }
}
function openReminderPage(section: ReminderSection | null = null){
  themeOpen.value=false
  if(voiceOpen.value){ voiceOpen.value=false; stopSpeaking() }
  reminderSection.value=section
  managingReminder.value=true
}
function pickAppearance(mode:'system'|'light'|'dark'){
  appearance.value=mode
}
watch(()=>appearance.value==='system' ? systemDark.value : appearance.value==='dark',dark=>{
  document.documentElement.dataset.theme=dark?'dark':'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#10191b':'#edf2f2')
},{immediate:true})
const hiddenHomeIds=computed(()=>new Set(cardLayout.value.hidden ?? []))
const pinnedHomeIds=computed(()=>new Set(cardLayout.value.pinned ?? []))
const showVoiceOrb=computed(()=>cardLayout.value.voiceOrb!==false)
function setVoiceOrb(visible:boolean){
  if(!visible) inVoice.value=false
  patchCardLayout(next=>{
    if(visible) delete next.voiceOrb
    else next.voiceOrb=false
  })
  if(!visible) notice.value='已隐藏光环，可在「我的 → 偏好设置」重新开启'
}
function openVoiceAssistant(){
  if(!online.value) return
  primeAudioPlayback()
  inVoice.value=true
}
const haierProfiles = [
  { name:'洗衣机', model:'C1 D10LX7ELU1', room:'干区', icon:WashingMachine, fields:['运行状态','剩余时间'] },
  { name:'干衣机', model:'CGS 10FLX7EU1', room:'干区', icon:Wind, fields:['运行状态','干燥程序'] },
  { name:'电热水器', model:'CES60HD-PROH3KCEK03U1', room:'客卫', icon:Flame, fields:['当前温度','保温/加热功能状态'] },
  { name:'吸油烟机', model:'CXW-358-C5K90BGUD', room:'厨房', icon:Fan, fields:['开关机状态','照明状态','工作模式'] },
  { name:'冰箱', model:'BCD-512WGHMD1BWWU1', room:'厨房', icon:Refrigerator, fields:['冷藏室显示温度','冷冻室显示温度'] }
]
const online=computed(()=>status.value==='已连接')
const syncingStates=computed(()=>!statesLoaded.value && (status.value==='连接中' || status.value==='重连中' || status.value==='已连接'))
const rawCards=computed(()=>cards.value.map(card=>{
  const glyph=resolveDeviceGlyph(card)
  if(card.fryer) return {...card,icon:CookingPot,glyph:'air_fryer' as const,highlights:card.fryer.highlights}
  if(card.brand==='美的' && /炸锅|air[ _-]?fryer/i.test(card.name+' '+card.model)){
    const link=card.items.find(i=>i.id.startsWith('binary_sensor.') && i.deviceClass==='connectivity')
    const highlights=online.value && link ? [link.display] : []
    return {...card,icon:CookingPot,glyph,highlights}
  }
  if(card.isPlug){
    const cd=resolveCountdownHighlight(card,online.value)
    const outlets=card.plugOutlets ?? []
    const plugStatus=!online.value
      ? '未知'
      : outlets.length>1
        ? (outlets.filter(o=>o.value==='on').length ? `${outlets.filter(o=>o.value==='on').length}/${outlets.length} 孔开启` : '已关闭')
        : (card.plug?.display ?? '电源未知')
    return {...card,icon:PlugZap,glyph,highlights:cd ? [cd] : ([] as string[]),plugStatus}
  }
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
    const bats=card.items.filter(i=>
      (i.battery || /(电池电量|锂电池|干电池|猫眼电量)$/.test(i.name)) &&
      !/(低电量|电量低|报警|告警)/.test(i.name) &&
      !['unknown','unavailable'].includes(i.value)
    )
    const stateLabel=lockState(card).text
    const batHighlights=bats.slice(0,2).map(b=>{
      const tag=/猫眼|锂/.test(b.name) ? '锂电池' : bats.length>1 ? '干电池' : '电量'
      return `${tag} ${b.display}`
    })
    const highlights=online.value
      ? [stateLabel, ...batHighlights].filter((v):v is string=>Boolean(v))
      : []
    return {...card,icon:Lock,glyph,highlights}
  }
  if(card.isGasGuard){
    if(syncingStates.value) return {...card,icon:Flame,glyph,highlights:['同步中…']}
    const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
      card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
    const st=validItem(i=>i.id.startsWith('sensor.') && /(工作状态|监测状态|运行状态|状态$)/.test(i.name) && !/(电池|自检|故障)/.test(i.name))
    const conc=validItem(i=>i.id.startsWith('sensor.') && /(天然气浓度|燃气浓度|浓度|%LEL|烟雾浓度)/i.test(i.name))
    const concText=conc ? (/lel/i.test(conc.display) ? conc.display : (/lel/i.test(conc.name) ? `${conc.display} LEL` : conc.display)) : ''
    const highlights=online.value ? [st?.display, concText && `浓度 ${concText}`].filter((v):v is string=>Boolean(v)) : []
    return {...card,icon:Flame,glyph,highlights}
  }
  if(card.isBathHeater){
    if(syncingStates.value) return {...card,icon:Flame,glyph,highlights:['同步中…']}
    const cli=card.items.find(i=>!!i.climate && !['unknown','unavailable'].includes(i.value))
    const lamp=card.items.find(i=>!!i.light && !['unknown','unavailable'].includes(i.value))
    const night=card.items.find(i=>i.toggle && /小夜灯|夜灯/.test(i.name) && i.value==='on')
    const modeMap:Record<string,string>={heat:'暖风',dry:'干燥',fan_only:'换气',auto:'恒温暖',heat_cool:'恒温暖',cool:'吹风'}
    const parts:string[]=[]
    if(online.value){
      if(cli?.climate && cli.climate.hvacMode!=='off'){
        const preset=cli.climate.presetMode && !/^(none|off|待机|空闲|idle|standby)$/i.test(cli.climate.presetMode) ? cli.climate.presetMode : ''
        parts.push(preset || modeMap[cli.climate.hvacMode] || cli.display)
      }
      if(lamp?.value==='on') parts.push('照明开')
      else if(night) parts.push('夜灯开')
      if(!parts.length) parts.push('已关闭')
    }
    return {...card,icon:Flame,glyph,highlights:parts}
  }
  if(card.isThermometer){
    if(syncingStates.value) return {...card,icon:Thermometer,glyph,highlights:['同步中…']}
    const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
      card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
    const t=validItem(i=>i.id.startsWith('sensor.') && (i.deviceClass==='temperature' || ((i.unit==='°C' || i.unit==='℃') && /温度/.test(i.name))))
    const h=validItem(i=>i.id.startsWith('sensor.') && (i.deviceClass==='humidity' || (i.unit==='%' && /湿度/.test(i.name))))
    const highlights=online.value
      ? (t && h ? [`${t.display} · ${h.display}`] : [t?.display, h?.display].filter((v):v is string=>Boolean(v)))
      : []
    return {...card,icon:Thermometer,glyph,highlights}
  }
  if(card.isGateway){
    if(syncingStates.value) return {...card,icon:Router,glyph,highlights:['同步中…']}
    const anyAvail=card.items.some(i=>i.value!=='unavailable')
    const ind=card.items.find(i=>(i.id.startsWith('switch.') || i.id.startsWith('light.')) && /(指示灯|状态灯|夜灯|灯光|indicator|led)/i.test(i.name+' '+i.id) && !['unknown','unavailable'].includes(i.value))
    const highlights=online.value
      ? [anyAvail ? '在线' : '离线', ind ? '指示灯 '+ind.display : ''].filter(Boolean)
      : []
    return {...card,icon:Router,glyph,highlights}
  }
  if(card.isPrinter){
    if(syncingStates.value) return {...card,icon:Layers,glyph,highlights:['同步中…']}
    return {...card,icon:Layers,glyph,highlights:extractPrinterInfo(card,online.value).highlights}
  }
  if(card.isVacuum){
    if(syncingStates.value) return {...card,icon:Bot,glyph,highlights:['同步状态中…']}
    const vacuum=card.items.find(i=>i.id.startsWith('vacuum.'))
    const battery=card.items.find(i=>i.battery)
    const highlights=[vacuum?.display,battery && '电量 '+battery.display].filter((v):v is string=>Boolean(v))
    return {...card,icon:Bot,glyph,highlights}
  }
  const profile=card.brandKey==='haier' && (haierProfiles.find(p=>p.model===card.model)
    ?? haierProfiles.find(p=>card.name.includes(p.name)))
  if(profile){
    const room=!card.areaId && card.room==='未分区'?profile.room:card.room
    if(card.applianceType==='dryer' || card.applianceType==='washer'){
      if(syncingStates.value) return {...card, icon:profile.icon, glyph, highlights:['同步中…'], room}
      const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
        card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
      const pwr=card.items.find(i=>i.id.startsWith('switch.') && /(onoffstatus|开关机状态)/.test(i.id+' '+i.name))
      const isOn=online.value && pwr?.value==='on'
      const msg=validItem(i=>i.id.startsWith('sensor.') && /(^|_)message$|提示信息/.test(i.id+' '+i.name))
      const alert=msg && !/^(无提示信息|无|正常|none)$/i.test(msg.display.trim()) ? msg.display.trim() : ''
      const prog=card.applianceType==='dryer'
        ? (validItem(i=>i.id.startsWith('select.') && /(drycycle_sel|干燥程序)/.test(i.id+' '+i.name))
            ?? validItem(i=>i.id.startsWith('sensor.') && /(drycycle$|干燥程序)/.test(i.id+' '+i.name)))
        : validItem(i=>i.id.startsWith('sensor.') && /(laundrycycle$|洗衣程序)/.test(i.id+' '+i.name))
      const fmtDur=(mins:number)=>{
        const h=Math.floor(mins/60), m=mins%60
        if(h && m) return `${h}小时${m}分`
        return h ? `${h}小时` : `${m}分钟`
      }
      let highlights:string[]=[]
      if(online.value){
        if(!isOn){
          highlights=['已关机', alert || prog?.display || ''].filter(Boolean)
        } else {
          const runSel=validItem(i=>i.id.startsWith('select.') && /(runningmode_sel|运行状态)/.test(i.id+' '+i.name))
          const isRunning=runSel?.value==='启动'
          const phase=validItem(i=>i.id.startsWith('sensor.') && /(cyclephase|程序运行节点|洗涤阶段)/.test(i.id+' '+i.name))
          const phaseLabel=phase && !/待机|未启动/.test(phase.display)
            ? phase.display
            : (isRunning ? (card.applianceType==='dryer' ? '烘干中' : '洗涤中') : '待机中')
          let remain=''
          if(card.applianceType==='dryer'){
            const resn=validItem(i=>i.id.startsWith('sensor.') && /(remainingresntime|剩余预约时间)/.test(i.id+' '+i.name))
            const dry=validItem(i=>i.id.startsWith('sensor.') && /(remainingdrytime|剩余定时时间)/.test(i.id+' '+i.name))
            const rm=resn ? Number.parseFloat(resn.value) : 0
            const dm=dry ? Number.parseFloat(dry.value) : 0
            if(Number.isFinite(rm) && rm>0) remain=`预约余 ${fmtDur(Math.round(rm))}`
            else if(Number.isFinite(dm) && dm>0) remain=`${isRunning ? '剩余' : '预计'} ${fmtDur(Math.round(dm))}`
          } else {
            const hh=validItem(i=>i.id.startsWith('sensor.') && /(remainingtimehh|时间小时)/.test(i.id+' '+i.name))
            const mm=validItem(i=>i.id.startsWith('sensor.') && /(remainingtimemm|时间分钟)/.test(i.id+' '+i.name))
            const total=(hh ? Math.max(0, Math.round(Number.parseFloat(hh.value) || 0)) : 0)*60
              + (mm ? Math.max(0, Math.round(Number.parseFloat(mm.value) || 0)) : 0)
            if(total>0) remain=`${isRunning ? '剩余' : '预计'} ${fmtDur(total)}`
          }
          highlights=[phaseLabel, remain || prog?.display || ''].filter(Boolean)
        }
      }
      return {...card, icon:profile.icon, glyph, highlights, room}
    }
    const highlights=profile.fields.flatMap(field=>{
      const matches=card.items.filter(i=>i.name.includes(field))
      const item=matches.find(i=>!['unknown','unavailable'].includes(i.value)) ?? matches[0]
      return item ? [field.replace('室显示温度','').replace('保温/加热功能状态','状态')+' '+item.display] : []
    })
    return {...card, icon:profile.icon, glyph, highlights, room}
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
        const pmItem=validItem(i=>i.id.startsWith('sensor.') && (i.deviceClass==='pm25' || /pm\s*2\.?5/i.test(i.name)))
        const aqiItem=validItem(i=>i.id.startsWith('sensor.') && (i.deviceClass==='aqi' || /空气质量|空气等级|aqi/i.test(i.name)) && !/(开关|报警|告警|模式|亮度|提示)/.test(i.name))
        let airLabel=''
        if(pmItem){
          const pm=Number.parseFloat(pmItem.value)
          if(Number.isFinite(pm)) airLabel=pm<=35?'优':pm<=75?'良':pm<=115?'轻度':pm<=150?'中度':'重度'
        } else if(aqiItem){
          const num=Number.parseFloat(aqiItem.value)
          airLabel=Number.isFinite(num) ? (num<=35?'优':num<=75?'良':num<=115?'轻度':num<=150?'中度':'重度') : aqiItem.display
        }
        const modeZh=(v:string)=>({
          auto:'自动', silent:'静音', quiet:'静音', sleep:'睡眠', favorite:'最爱',
          strong:'强力', turbo:'超强', normal:'标准', smart:'智能', constant:'恒湿',
          constant_humidity:'恒湿', low:'低档', medium:'中档', high:'高档'
        }[v.toLowerCase().replace(/[\s-]+/g,'_')] ?? v)
        if(airLabel) hl.push(airLabel)
        if(f.fan.on){
          if(f.fan.presetMode) hl.push(modeZh(f.fan.presetMode))
          else if(f.fan.percentage!==null) hl.push('风速 '+f.fan.percentage+'%')
          else if(!airLabel) hl.push('运行中')
        } else if(!airLabel){
          hl.push('已关闭')
        }
      } else if(hum?.humidifier){
        const modeZh=(v:string)=>({
          auto:'恒湿', constant:'恒湿', constant_humidity:'恒湿', silent:'静音',
          quiet:'静音', sleep:'睡眠', strong:'强力', high:'高档', medium:'中档', low:'低档', normal:'标准'
        }[v.toLowerCase().replace(/[\s-]+/g,'_')] ?? v)
        const humSensor=validItem(i=>i.id.startsWith('sensor.') && (i.deviceClass==='humidity' || (i.unit==='%' && /湿度/.test(i.name) && !/目标|设定|范围|上限|下限/.test(i.name))))
        const curHum=hum.humidifier.currentHumidity ?? (humSensor && Number.isFinite(Number.parseFloat(humSensor.value)) ? Math.round(Number.parseFloat(humSensor.value)) : null)
        const dryTimer=validItem(i=>i.id.startsWith('sensor.') && /(风干.*剩余|风干.*时间)/.test(i.name) && Number.parseFloat(i.value)>0)
        const modeText=dryTimer ? '风干中' : (hum.humidifier.on && hum.humidifier.mode ? modeZh(hum.humidifier.mode) : '')
        if(curHum!==null) hl.push(modeText ? `${curHum}% ${modeText}` : `${curHum}%`)
        else if(dryTimer) hl.push('风干中')
        if(hum.humidifier.on) hl.push(hum.humidifier.targetHumidity!==null ? '目标 '+hum.humidifier.targetHumidity+'%' : '加湿中')
        else if(curHum===null && !dryTimer) hl.push('已关闭')
      } else if(cv?.cover){
        hl.push(cv.display)
        if(cv.cover.position!==null) hl.push(cv.cover.position+'%')
      } else if(mp?.media){
        if(glyph==='speaker'){
          const sleepOn=!!validItem(i=>/睡眠模式/.test(i.name) && i.value==='on')
          const stateLabel=mp.value==='playing' ? '播放中' : mp.value==='paused' ? '已暂停' : sleepOn ? '睡眠中' : '待机中'
          hl.push(stateLabel)
          if(mp.media.muted) hl.push('已静音')
          else if(mp.media.volume!==null) hl.push('音量 '+mp.media.volume+'%')
        } else {
          const speakerStandby=!!validItem(i=>/(是否为音箱模式|音箱模式$)/.test(i.name) && i.value==='on')
          const sleepStandby=!!validItem(i=>/睡眠模式/.test(i.name) && i.value==='on')
          hl.push(speakerStandby ? '音箱待机' : sleepStandby ? '睡眠待机' : mp.display)
          if(mp.media.volume!==null) hl.push('音量 '+mp.media.volume+'%')
        }
      } else if(card.applianceType==='kettle'){
        const temp=validItem(i=>i.id.startsWith('sensor.') && (i.deviceClass==='temperature' || /(当前温度|当前水温|实时温度|水温|温度$)/.test(i.name)))
        const st=validItem(i=>i.id.startsWith('sensor.') && /(工作状态|运行状态|保温|状态$)/.test(i.name))
        const lifted=validItem(i=>i.id.startsWith('binary_sensor.') && /lifting|提起/.test(i.id+' '+i.name))?.value==='on'
        if(temp) hl.push('水温 '+temp.display)
        if(lifted) hl.push('已提起')
        else if(st) hl.push(st.display)
      } else if(card.applianceType==='cooker'){
        const st=validItem(i=>i.id.startsWith('sensor.') && /(工作状态|运行状态|烹饪状态|状态$)/.test(i.name))
        const rem=validItem(i=>i.id.startsWith('sensor.') && /(剩余时间|剩余时长)/.test(i.name) && !/预约/.test(i.name))
        const remVal=rem ? Number.parseFloat(rem.value) : 0
        const kw=validItem(i=>i.id.startsWith('sensor.') && /保温计时/.test(i.name))
        const kwVal=kw ? Number.parseFloat(kw.value) : 0
        const pan=validItem(i=>/no_pan|有锅|无锅/.test(i.id+' '+i.name))
        if(st) hl.push(st.display)
        if(rem && Number.isFinite(remVal) && remVal>0){
          const mins=rem.unit==='s' ? Math.max(1, Math.ceil(remVal/60)) : Math.round(remVal)
          hl.push(`剩余 ${mins}分钟`)
        } else if(st?.display==='保温中' && kw && Number.isFinite(kwVal) && kwVal>0){
          hl.push(`已保温 ${Math.round(kwVal)}分钟`)
        } else if(pan && /NoPan|无锅|^1$/i.test(pan.value)){
          hl.push('未放内胆')
        } else if(pan && /HavePan|有锅|^0$/i.test(pan.value)){
          hl.push('已放内胆')
        }
      } else {
        const st=validItem(i=>!i.id.startsWith('event.') && /(运行状态|工作状态|开关机状态)/.test(i.name))
        const temp=validItem(i=>!i.id.startsWith('event.') && /(当前温度|温度)/.test(i.name))
        if(st) hl.push(st.display)
        if(temp) hl.push(temp.display)
      }
      if(hl.length<2){
        const cd=resolveCountdownHighlight(card,true)
        if(cd && !hl.includes(cd)) hl.push(cd)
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
  return {...card,icon:fallbackIcon, glyph, highlights:online.value ? resolveFallbackHighlights(card) : ([] as string[])}
}))
const {groups,sources,save,assignments,sourceKey}=useRooms(rawCards)
const baseViewCards=computed(()=>rawCards.value.map(card=>{
  const source=sourceKey(card)
  const group=assignments.value.get(source)
  return {...card, room:group || card.room, roomKey:group ? 'group:'+group : source}
}))
const activePlugLinks=computed(()=>normalizePlugLinks(savedPlugLinks.value, baseViewCards.value))
const boundPlugIds=computed(()=>new Set(Object.keys(activePlugLinks.value)))
const targetToPlugId=computed(()=>{
  const map=new Map<string,string>()
  for(const [plugId,targetId] of Object.entries(activePlugLinks.value)) map.set(targetId,plugId)
  return map
})
const baseCardById=computed(()=>new Map(baseViewCards.value.map(c=>[c.id,c])))

const plugConfirm=ref<{plugId:string,title:string,message:string} | null>(null)
useBackLayer(computed(()=>!!plugConfirm.value),()=>{ plugConfirm.value=null })

function toggleLinkedPlugByTarget(targetId:string){
  const plugId=targetToPlugId.value.get(targetId)
  if(!plugId) return
  const plugCard=baseCardById.value.get(plugId)
  const targetCard=baseCardById.value.get(targetId)
  if(!plugCard || !targetCard || !online.value || !!busy.value) return
  const readout=extractPlugPowerReadout(plugCard, online.value)
  if(!readout.canToggle) return
  if(!readout.on){
    void setPlugPower([plugCard.id], 'on')
    return
  }
  const warn=plugOffConfirmReason(targetCard, online.value)
  if(warn){
    plugConfirm.value={plugId:plugCard.id, ...warn}
    return
  }
  void setPlugPower([plugCard.id], 'off')
}

function confirmPlugOff(){
  const item=plugConfirm.value
  plugConfirm.value=null
  if(item) void setPlugPower([item.plugId], 'off')
}

const poweredOffDeviceIds=computed(()=>{
  const ids=new Set<string>()
  if(!online.value) return ids
  for(const [plugId,targetId] of Object.entries(activePlugLinks.value)){
    const plugCard=baseCardById.value.get(plugId)
    if(plugCard && extractPlugPowerReadout(plugCard, true).off) ids.add(targetId)
  }
  return ids
})

const viewCards=computed(()=>baseViewCards.value.map(card=>{
  const plugId=targetToPlugId.value.get(card.id)
  if(!plugId) return card
  const plugCard=baseCardById.value.get(plugId)
  if(!plugCard) return card
  const readout=extractPlugPowerReadout(plugCard, online.value)
  const linkedPlug={
    on:readout.on,
    off:readout.off,
    disabled:!readout.canToggle,
    label:(readout.on?'关闭':'开启')+card.name+'电源',
    run:()=>{ toggleLinkedPlugByTarget(card.id) }
  }
  if(readout.off){
    return {...card, active:false, highlights:['已断电'], linkedPlug}
  }
  return {...card, linkedPlug}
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
const showLighting=computed(()=>!room.value && viewCards.value.some(c=>c.hasLamp) && !hiddenHomeIds.value.has(LIGHTING_CARD_ID))
const inLights=ref(false)
watch(showLighting, visible=>{if(!visible) inLights.value=false})
const wallCards=computed(()=>viewCards.value.filter(c=>c.rockers.length))
const eventClock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const wirelessSwitches=computed<WirelessSwitch[]>(()=>viewCards.value.filter(c=>c.isWirelessSwitch).map(card=>{
  const validItem=(match:(i:(typeof card.items)[number])=>boolean)=>
    card.items.find(i=>match(i) && !['unknown','unavailable'].includes(i.value))
  const batteryItem=statesVisible.value ? validItem(i=>i.battery || i.name.endsWith('电池电量')) : undefined
  const batteryNum=batteryItem ? Number.parseFloat(batteryItem.value) : NaN
  const lowItem=statesVisible.value ? validItem(i=>i.name.endsWith('电量低')) : undefined
  const lowBattery=(Number.isFinite(batteryNum) && batteryNum<=20) || lowItem?.value==='on'
  const mode=statesVisible.value ? validItem(i=>i.name.endsWith('模式'))?.display : undefined
  let latest:{label:string,time:number}|undefined
  if(statesVisible.value){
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
    const details=statesVisible.value ? [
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
  if(syncingStates.value) return '同步状态中…'
  const activeLabels=sensors.value.filter(s=>s.active).map(s=>s.label)
  const unknown=sensors.value.filter(s=>!s.active && s.state!=='无人').length
  if(!statesVisible.value) return '连接中断，状态未知'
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
const plugs=computed(()=>viewCards.value.filter(c=>c.isPlug && !boundPlugIds.value.has(c.id)))
const boundPlugs=computed(()=>
  Object.entries(activePlugLinks.value).flatMap(([plugId,targetId])=>{
    const plug=viewCards.value.find(c=>c.id===plugId)
    const target=viewCards.value.find(c=>c.id===targetId)
    return plug && target ? [{plug,target}] : []
  })
)
const showPlugs=computed(()=>!room.value && plugs.value.length>0 && !hiddenHomeIds.value.has(PLUGS_CARD_ID))
watch(showPlugs,visible=>{if(!visible) inPlugs.value=false})
function plugGroup(id:string,name:string,list:typeof plugs.value){
  if(syncingStates.value) return {id,name,label:name,list,summary:'同步状态中…',active:false,disabled:true}
  const on=list.filter(c=>c.active).length
  const available=statesVisible.value?list.filter(c=>c.plug?.toggle).length:0
  const unknown=list.length-available
  const summary=[on?on+' 台开启':!unknown?'全部关闭':available?available+' 台关闭':'',unknown?unknown+' 台状态未知':''].filter(Boolean).join(' · ')
  return {id,name,label:name,list,summary,active:on>0,disabled:!online.value || !available || !!busy.value}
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
const defaultHomeDeviceIds=computed(()=>new Set(homeDeviceCards.value.map(c=>c.id)))
const shown=computed(()=>room.value ? viewCards.value.filter(c=>room.value===c.roomKey && !boundPlugIds.value.has(c.id)) : homeDeviceCards.value)

const checksReady=computed(()=>online.value && registryLoaded.value && statesLoaded.value && viewCards.value.length>0)
const offlineNow=ref(Date.now())
let offlineTimer:number|undefined
watch(tool, next => {
  window.clearInterval(offlineTimer)
  offlineTimer=undefined
  if(next==='offline'){
    offlineNow.value=Date.now()
    offlineTimer=window.setInterval(()=>{ offlineNow.value=Date.now() }, 60000)
  }
})
onBeforeUnmount(()=>window.clearInterval(offlineTimer))
const issues=computed(()=>homeIssues(checksReady.value ? viewCards.value : [], alertThresholds.value))
const offlineDevices=computed(()=>homeOfflineDevices(checksReady.value ? viewCards.value : [], offlineNow.value, poweredOffDeviceIds.value))
const issueSummary=computed(()=>{
  if(!checksReady.value) return '等待同步'
  if(!issues.value.length) return '状态良好'
  const first=issues.value[0]!
  return issues.value.length===1 ? `1 台 · ${first.room}` : `${issues.value.length} 台需关注`
})
const offlineSummary=computed(()=>{
  if(!checksReady.value) return '等待同步'
  if(!offlineDevices.value.length) return '全部在线'
  const first=offlineDevices.value[0]!
  return offlineDevices.value.length===1 ? `1 台 · ${first.room}` : `${offlineDevices.value.length} 台离线`
})
const AGGREGATE_IDS=[ISSUES_CARD_ID,OFFLINE_CARD_ID,WEATHER_CARD_ID,ENV_CARD_ID,LIGHTING_CARD_ID,SWITCHES_CARD_ID,PRESENCE_CARD_ID,PLUGS_CARD_ID,ENERGY_CARD_ID] as const
const showEnvStrip=computed(()=>!hiddenHomeIds.value.has(ENV_CARD_ID))
const envHasRunning=ref(false)
const showEnvCard=computed(()=>!room.value && statesVisible.value && registryLoaded.value && viewCards.value.length>0 && showEnvStrip.value)
const showWeather=computed(()=>!room.value && !!weatherView.value && !hiddenHomeIds.value.has(WEATHER_CARD_ID))
const meterCount=computed(()=>electricityAccounts.value.length+utilityAccounts.value.length)
const showEnergy=computed(()=>!room.value && meterCount.value>0 && !hiddenHomeIds.value.has(ENERGY_CARD_ID))
const lampCount=computed(()=>viewCards.value.reduce((total,c)=>total+c.items.filter(i=>i.light).length,0))
const aggregateOptions=computed<AggregateOption[]>(()=>[
  {id:ENV_CARD_ID,name:'环境',kind:'env',count:1,unit:'',subtitle:'室内温湿度 · 空气 · 运行中家电',visible:!hiddenHomeIds.value.has(ENV_CARD_ID)},
  ...(weatherView.value ? [{
    id:WEATHER_CARD_ID,
    name:'天气',
    kind:'weather' as const,
    count:1,
    unit:'',
    subtitle:`${weatherView.value.source ? weatherView.value.source+' · ' : ''}温度 · AQI · 日出日落`,
    visible:!hiddenHomeIds.value.has(WEATHER_CARD_ID)
  }] : []),
  ...(meterCount.value ? [{
    id:ENERGY_CARD_ID,
    name:utilityAccounts.value.length?'能耗':'用电',
    kind:'energy' as const,
    count:meterCount.value,
    unit:'个表',
    subtitle:[...electricityAccounts.value.map(a=>a.shortName), ...utilityAccounts.value.map(a=>a.label)].join(' / '),
    visible:!hiddenHomeIds.value.has(ENERGY_CARD_ID)
  }] : []),
  {id:LIGHTING_CARD_ID,name:'灯光',kind:'lighting',count:lampCount.value,unit:'盏',visible:!hiddenHomeIds.value.has(LIGHTING_CARD_ID)},
  {
    id:SWITCHES_CARD_ID,
    name:'开关',
    kind:'switches',
    count:wallCards.value.length+wirelessSwitches.value.length,
    unit:wirelessSwitches.value.length ? `个（含 ${wirelessSwitches.value.length} 个无线）` : '个',
    visible:!hiddenHomeIds.value.has(SWITCHES_CARD_ID)
  },
  {id:PLUGS_CARD_ID,name:'插座',kind:'plugs',count:plugs.value.length,unit:'台',visible:!hiddenHomeIds.value.has(PLUGS_CARD_ID)},
  {id:PRESENCE_CARD_ID,name:'人感',kind:'presence',count:sensors.value.length,unit:'台',visible:!hiddenHomeIds.value.has(PRESENCE_CARD_ID)},
  {id:ISSUES_CARD_ID,name:'异常',kind:'issues',count:1,unit:'',subtitle:'仅在有低电量、耗材不足或故障时展示',visible:!hiddenHomeIds.value.has(ISSUES_CARD_ID)},
  {id:OFFLINE_CARD_ID,name:'离线',kind:'offline',count:1,unit:'',subtitle:'仅在有设备离线或不可用时展示',visible:!hiddenHomeIds.value.has(OFFLINE_CARD_ID)}
])
const hiddenAggregateCount=computed(()=>aggregateOptions.value.filter(a=>!a.visible).length)

function setHomeCardVisible(id:string,visible:boolean){
  patchCardLayout(next=>{
    const set=new Set(next.hidden ?? [])
    if(visible) set.delete(id)
    else set.add(id)
    if(set.size) next.hidden=[...set]
    else delete next.hidden
  })
}
function restoreAllAggregates(){
  patchCardLayout(next=>{
    const set=new Set(next.hidden ?? [])
    for(const id of AGGREGATE_IDS) set.delete(id)
    if(set.size) next.hidden=[...set]
    else delete next.hidden
  })
}
function restoreAllHomeCards(){
  patchCardLayout(next=>{delete next.hidden})
}

function isEntryOnHome(id:string){
  if((AGGREGATE_IDS as readonly string[]).includes(id) || defaultHomeDeviceIds.value.has(id)){
    return !hiddenHomeIds.value.has(id)
  }
  return pinnedHomeIds.value.has(id) && !hiddenHomeIds.value.has(id)
}

type GridEntry =
  | {kind:'env', id:string}
  | {kind:'issues', id:string}
  | {kind:'offline', id:string}
  | {kind:'weather', id:string}
  | {kind:'plugs', id:string}
  | {kind:'presence', id:string}
  | {kind:'switches', id:string}
  | {kind:'lighting', id:string}
  | {kind:'energy', id:string}
  | {kind:'lamp', id:string, name:string, item:LightItem, card:(typeof viewCards.value)[number]}
  | {kind:'device', id:string, card:(typeof viewCards.value)[number]}

const homeEntries=computed<GridEntry[]>(()=>{
  const list:GridEntry[]=[]
  const added=new Set<string>()
  const push=(entry:GridEntry)=>{
    if(added.has(entry.id)) return
    added.add(entry.id)
    list.push(entry)
  }
  if(showEnvCard.value) push({kind:'env',id:ENV_CARD_ID})
  if(showWeather.value) push({kind:'weather',id:WEATHER_CARD_ID})
  if(showLighting.value) push({kind:'lighting',id:LIGHTING_CARD_ID})
  if(showSwitches.value) push({kind:'switches',id:SWITCHES_CARD_ID})
  if(showPresence.value) push({kind:'presence',id:PRESENCE_CARD_ID})
  if(showPlugs.value) push({kind:'plugs',id:PLUGS_CARD_ID})
  if(showEnergy.value) push({kind:'energy',id:ENERGY_CARD_ID})
  if(!room.value && viewCards.value.length && checksReady.value){
    if(!hiddenHomeIds.value.has(ISSUES_CARD_ID) && issues.value.length) push({kind:'issues',id:ISSUES_CARD_ID})
    if(!hiddenHomeIds.value.has(OFFLINE_CARD_ID) && offlineDevices.value.length) push({kind:'offline',id:OFFLINE_CARD_ID})
  }
  for(const card of shown.value){
    if(!room.value && hiddenHomeIds.value.has(card.id)) continue
    if(card.isLamp && !card.isBathHeater){
      const lightItems=card.items.filter((i):i is LightItem=>!!i.light)
      for(const item of lightItems){
        push({kind:'lamp',id:item.id,name:lightItems.length===1?card.name:item.name,item,card})
      }
    } else {
      push({kind:'device',id:card.id,card})
    }
  }
  // Include room devices/lamps explicitly pinned to the home dashboard
  if(!room.value && pinnedHomeIds.value.size){
    for(const card of viewCards.value){
      if(card.hasLamp && !card.isBathHeater){
        const lightItems=card.items.filter((i):i is LightItem=>!!i.light)
        for(const item of lightItems){
          if(pinnedHomeIds.value.has(item.id) && !hiddenHomeIds.value.has(item.id)){
            push({kind:'lamp',id:item.id,name:lampDisplayName(card,item),item,card})
          }
        }
      }
      if((!card.isLamp || card.isBathHeater) && !boundPlugIds.value.has(card.id) && pinnedHomeIds.value.has(card.id) && !hiddenHomeIds.value.has(card.id)){
        push({kind:'device',id:card.id,card})
      }
    }
  }
  const activeOrder=liveDragOrder.value ?? (!room.value ? (cardLayout.value.homeOrder ?? cardLayout.value.order) : cardLayout.value.order)
  const rank=new Map(activeOrder.map((id,idx)=>[id,idx]))
  const switchRank=rank.get(SWITCHES_CARD_ID) ?? (rank.get(LIGHTING_CARD_ID) ?? -1)+0.5
  const presenceRank=rank.get(PRESENCE_CARD_ID) ?? switchRank+0.25
  const priority=(entry:GridEntry)=>rank.get(entry.id) ?? (
    entry.kind==='env' ? -3 :
    entry.kind==='weather' ? -2 :
    entry.kind==='lighting' ? -1 :
    entry.kind==='switches' ? switchRank : entry.kind==='presence' ? presenceRank :
    entry.kind==='plugs' ? presenceRank+0.125 : Infinity
  )
  return list.sort((a,b)=>priority(a)-priority(b))
})

function cardSizeOf(entry:GridEntry):Size{
  const saved=!room.value
    ? (cardLayout.value.homeSizes !== undefined ? cardLayout.value.homeSizes[entry.id] : cardLayout.value.sizes[entry.id])
    : cardLayout.value.sizes[entry.id]
  if(saved) return saved
  if(entry.kind==='issues' || entry.kind==='offline') return 'square'
  if(entry.kind!=='device' && entry.kind!=='lamp') return 'wide'
  if(entry.kind==='lamp') return entry.item.light.dimmable || entry.item.light.temperature ? 'wide' : 'square'
  if(entry.card.isWirelessSwitch) return 'square'
  return entry.card.rockers.length || entry.card.isBathHeater || entry.card.highlights.length>0 ? 'wide' : 'square'
}

const cardEditing=ref(false)
const cardSelected=ref(new Set<string>())
const cardSizeSheet=ref(false)
const resizeTargets=ref<string[]>([])
const liveDragOrder=ref<string[]|null>(null)
const detailCardId=ref('')
const detailLampId=ref('')
const detailReturnId=ref('')
const detailCard=computed(()=>viewCards.value.find(c=>c.id===detailCardId.value))
const detailLamp=computed(()=>{
  if(!detailLampId.value || !detailCard.value) return undefined
  return detailCard.value.items.find((i):i is LightItem=>i.id===detailLampId.value && !!i.light)
})
watch(detailCard, found=>{if(!found){ detailCardId.value=''; detailLampId.value=''; detailReturnId.value='' }})

function openDeviceDetail(cardId:string,lampId=''){
  detailReturnId.value=''
  detailCardId.value=cardId
  detailLampId.value=lampId
}
function backFromDetail(){
  closeDetail()
}
function closeDetail(){
  if(detailReturnId.value && viewCards.value.some(c=>c.id===detailReturnId.value)){
    const target=detailReturnId.value
    detailReturnId.value=''
    detailCardId.value=target
    detailLampId.value=''
    return
  }
  detailReturnId.value=''
  detailCardId.value=''
  detailLampId.value=''
}

provide<PlugLinksApi>(PLUG_LINKS_KEY, {
  linkedPlugFor: (targetId: string) => {
    const plugId = targetToPlugId.value.get(targetId)
    return plugId ? baseCardById.value.get(plugId) : undefined
  },
  linkedPlugReadoutFor: (targetId: string) => {
    const plugId = targetToPlugId.value.get(targetId)
    const plugCard = plugId ? baseCardById.value.get(plugId) : undefined
    return plugCard ? extractPlugPowerReadout(plugCard, online.value) : null
  },
  linkedTargetFor: (plugId: string) => {
    const targetId = activePlugLinks.value[plugId]
    return targetId ? baseCardById.value.get(targetId) : undefined
  },
  targetCandidates: () => baseViewCards.value.filter(isEligiblePlugTarget),
  boundPlugForTarget: (targetId: string) => targetToPlugId.value.get(targetId),
  assignPlug: (plugId: string, targetId: string) => {
    const prevTargetId = activePlugLinks.value[plugId]
    const ok = savePlugLink(plugId, targetId)
    if (!ok) return
    const target = targetId ? baseCardById.value.get(targetId) : undefined
    const prevTarget = prevTargetId ? baseCardById.value.get(prevTargetId) : undefined
    if (target?.isPrinter) {
      void syncPrinterPlugDeviceId(plugId)
    } else if (prevTarget?.isPrinter) {
      void syncPrinterPlugDeviceId('')
    }
    if (targetId) {
      notice.value = target ? `已关联至「${target.name}」` : '已关联设备'
    } else {
      notice.value = '已解除关联，恢复独立展示'
    }
  },
  toggleLinkedPlug: toggleLinkedPlugByTarget,
  openPlugDetail: (plugId: string, returnToId?: string) => {
    detailReturnId.value = returnToId || ''
    detailCardId.value = plugId
    detailLampId.value = ''
  }
})

const visibleIds=computed(()=>homeEntries.value.map(e=>e.id))
const chosenCardIds=computed(()=>visibleIds.value.filter(id=>cardSelected.value.has(id)))
const allChosenOnHome=computed(()=>chosenCardIds.value.length>0 && chosenCardIds.value.every(id=>isEntryOnHome(id)))

// Detach home sizes/order from room sizes/order on first edit so home and rooms never overwrite each other.
function detachHomeLayout(next:typeof cardLayout.value){
  if(next.homeSizes===undefined) next.homeSizes={...next.sizes}
  if(next.homeOrder===undefined) next.homeOrder=[...next.order]
}

function enterCardEdit(id:string){
  if(cardEditing.value || !accountName.value) return
  closeDetail()
  cardSelected.value=new Set([id])
  cardEditing.value=true
  roomsStuck.value=false
}

function exitCardEdit(){
  cancelCardDrag()
  cardSelected.value.clear()
  resizeTargets.value=[]
  cardSizeSheet.value=false
  cardEditing.value=false
  nextTick(updateRoomsStuck)
}

function onHomeBackgroundClick(event:MouseEvent){
  if(!cardEditing.value || draggingCardId.value || cardSizeSheet.value) return
  const target=event.target as Element|null
  if(target?.closest('[data-card],.rooms-sticky,.edit-dock,.sheet-box,.empty-state')) return
  exitCardEdit()
}

function openResizeSheet(id:string){
  resizeTargets.value=cardSelected.value.has(id) && chosenCardIds.value.length ? [...chosenCardIds.value] : [id]
  cardSizeSheet.value=true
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

function applyCardSize(value?:Size){
  const targets=resizeTargets.value.length ? resizeTargets.value : chosenCardIds.value
  if(!targets.length){ cardSizeSheet.value=false; return }
  patchCardLayout(next=>{
    detachHomeLayout(next)
    const map=!room.value ? next.homeSizes! : next.sizes
    for(const id of targets){
      if(value) map[id]=value
      else delete map[id]
    }
  })
  resizeTargets.value=[]
  cardSizeSheet.value=false
}

function removeSelectedFromHome(){
  if(room.value || !chosenCardIds.value.length) return
  const ids=[...chosenCardIds.value]
  patchCardLayout(next=>{
    const hidden=new Set(next.hidden ?? [])
    const pinned=new Set(next.pinned ?? [])
    for(const id of ids){
      if(pinned.has(id)) pinned.delete(id)
      else hidden.add(id)
    }
    if(hidden.size) next.hidden=[...hidden]
    else delete next.hidden
    if(pinned.size) next.pinned=[...pinned]
    else delete next.pinned
  })
  cardSelected.value.clear()
  if(!homeEntries.value.length) exitCardEdit()
  notice.value='已移出首页'
}

function toggleSelectedOnHome(){
  if(!room.value || !chosenCardIds.value.length) return
  const ids=[...chosenCardIds.value]
  const removing=allChosenOnHome.value
  patchCardLayout(next=>{
    const hidden=new Set(next.hidden ?? [])
    const pinned=new Set(next.pinned ?? [])
    for(const id of ids){
      const isDefault=defaultHomeDeviceIds.value.has(id)
      if(removing){
        pinned.delete(id)
        if(isDefault) hidden.add(id)
      } else {
        hidden.delete(id)
        if(!isDefault) pinned.add(id)
      }
    }
    if(hidden.size) next.hidden=[...hidden]
    else delete next.hidden
    if(pinned.size) next.pinned=[...pinned]
    else delete next.pinned
  })
  exitCardEdit()
  notice.value=removing ? '已移出首页' : '已添加到首页'
}

function cardGridMetrics(grid?: HTMLElement | null) {
  const narrow = window.innerWidth <= 385
  const parsedGap = grid ? Number.parseFloat(getComputedStyle(grid).columnGap || getComputedStyle(grid).gap) : NaN
  const gap = Number.isFinite(parsedGap) && parsedGap > 0 ? parsedGap : (narrow ? 9 : 10)
  const rowH = narrow ? 58 : 62
  return {gap, rowH, fullH: rowH * 2 + gap}
}
type CardDrag={
  id:string,pointer:number,resize:boolean,x:number,y:number,rect:DOMRect,
  col:number,gap:number,rowH:number,fullH:number,right:number,order:string[],el:HTMLElement,armed:boolean,holdTimer?:number
}
let cardDrag:CardDrag|undefined
const draggingCardId=ref('')
const previewCardSize=ref<Size>()
let cardDragFrame=0
let cardLastX=0
let cardLastY=0

function preventDragScroll(e:TouchEvent){
  if(cardDrag?.armed && e.cancelable) e.preventDefault()
}

function activateCardDrag(d:CardDrag){
  if(draggingCardId.value || cardDrag!==d || !d.el.isConnected) return
  window.clearTimeout(d.holdTimer)
  d.holdTimer=undefined
  d.armed=true
  draggingCardId.value=d.id
  cardLastX=d.x
  cardLastY=d.y
  try{ d.el.setPointerCapture(d.pointer) }catch{}
  Object.assign(d.el.style,{
    position:'fixed',left:d.rect.left+'px',top:d.rect.top+'px',
    width:d.rect.width+'px',height:d.rect.height+'px',zIndex:'12',pointerEvents:'none',
    boxShadow:'0 12px 30px rgba(0,0,0,0.14)'
  })
  if(!d.resize) cardDragFrame=requestAnimationFrame(autoScrollCards)
}

function startCardDrag(event:PointerEvent,resize:boolean,id:string,el:HTMLElement){
  if(cardDrag || !cardEditing.value) return
  const grid=el.closest<HTMLElement>('.home-grid')
  if(!grid) return
  const {gap, rowH, fullH}=cardGridMetrics(grid)
  const cols=Math.max(2,getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length)
  const col=(grid.clientWidth - gap*(cols-1))/cols
  const currentOrder=!room.value ? (cardLayout.value.homeOrder ?? cardLayout.value.order) : cardLayout.value.order
  const scrollable=document.documentElement.scrollHeight>window.innerHeight+6
  const armed=event.pointerType!=='touch' || resize || cardSelected.value.has(id) || !scrollable
  const d:CardDrag={
    id,resize,pointer:event.pointerId,x:event.clientX,y:event.clientY,rect:el.getBoundingClientRect(),
    col,gap,rowH,fullH,right:grid.getBoundingClientRect().right,order:[...currentOrder],el,armed
  }
  if(!armed){
    d.holdTimer=window.setTimeout(()=>{
      if(cardDrag===d) activateCardDrag(d)
    },180)
  }
  cardDrag=d
  window.addEventListener('touchmove',preventDragScroll,{passive:false})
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
  liveDragOrder.value=[...ids,...d.order.filter(id=>!ids.includes(id))]
}

function moveCardDrag(event:PointerEvent){
  const d=cardDrag
  if(!d || event.pointerId!==d.pointer) return
  const dx=event.clientX-d.x, dy=event.clientY-d.y
  if(!d.el.isConnected){ cancelCardDrag(); return }
  if(!draggingCardId.value){
    if(Math.hypot(dx,dy)<7) return
    if(!d.armed){
      if(Math.abs(dx)>Math.abs(dy)*1.25) d.armed=true
      else { cancelCardDrag(); return }
    }
    activateCardDrag(d)
  }
  cardLastX=event.clientX
  cardLastY=event.clientY
  const width=d.resize ? Math.max(d.col,Math.min(d.col*2+d.gap,d.rect.width+dx)) : d.rect.width
  const left=d.resize ? Math.min(d.rect.left,d.right-width) : d.rect.left+dx
  const wideHeight=(d.id===PRESENCE_CARD_ID || d.id===WEATHER_CARD_ID || d.id===ISSUES_CARD_ID || d.id===OFFLINE_CARD_ID || (d.id===ENV_CARD_ID && !envHasRunning.value)) ? d.rowH : (d.id===ENV_CARD_ID && window.innerWidth<720 ? 105 : d.fullH)
  const height=d.resize
    ? (width>d.col*1.5 ? wideHeight : Math.max(d.rowH,Math.min(d.fullH,d.rect.height+dy)))
    : d.rect.height
  if(d.resize) previewCardSize.value=width>d.col*1.5 ? 'wide' : height<(d.rowH+d.fullH)/2 ? 'mini' : 'square'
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
  const dragId=cardDrag.id
  const nextSize=draggingCardId.value ? previewCardSize.value : undefined
  const nextOrder=draggingCardId.value ? liveDragOrder.value : null
  stopCardDrag()
  if(nextSize){
    patchCardLayout(next=>{
      detachHomeLayout(next)
      if(!room.value) next.homeSizes![dragId]=nextSize
      else next.sizes[dragId]=nextSize
    })
  } else if(nextOrder){
    patchCardLayout(next=>{
      detachHomeLayout(next)
      if(!room.value) next.homeOrder=nextOrder
      else next.order=nextOrder
    })
  }
}

function cancelCardDrag(){
  liveDragOrder.value=null
  stopCardDrag()
}

function stopCardDrag(){
  window.clearTimeout(cardDrag?.holdTimer)
  cancelAnimationFrame(cardDragFrame)
  if(draggingCardId.value && cardDrag){
    cardDrag.el.removeAttribute('style')
    window.addEventListener('click',swallowClick,{capture:true,once:true})
    window.setTimeout(()=>window.removeEventListener('click',swallowClick,true),100)
  }
  draggingCardId.value=''
  previewCardSize.value=undefined
  liveDragOrder.value=null
  cardDrag=undefined
  window.removeEventListener('touchmove',preventDragScroll)
  window.removeEventListener('pointermove',moveCardDrag)
  window.removeEventListener('pointerup',releaseCardDrag)
  window.removeEventListener('pointercancel',cancelCardDrag)
  window.removeEventListener('blur',cancelCardDrag)
}

function onEscape(event:KeyboardEvent){
  if(event.key!=='Escape' || event.defaultPrevented || inLights.value) return
  if(draggingCardId.value){ cancelCardDrag(); return }
  if(cardSizeSheet.value){ cardSizeSheet.value=false; return }
  if(deviceRule.value){ deviceRule.value=undefined; return }
  if(detailCardId.value){ backFromDetail(); return }
  if(tool.value){ tool.value=null; return }
  if(inVoice.value){ inVoice.value=false; return }
  if(inPlugs.value){ inPlugs.value=false; return }
  if(inPresence.value){ inPresence.value=false; return }
  if(inSwitches.value){ inSwitches.value=false; return }
  if(managingSmart.value){ managingSmart.value=false; return }
  if(managingReminder.value){ managingReminder.value=false; return }
  if(managingDeveloper.value){ managingDeveloper.value=false; return }
  if(managingDisplay.value){ managingDisplay.value=false; return }
  if(cardEditing.value){ exitCardEdit() }
}

onMounted(()=>{
  window.addEventListener('scroll',updateRoomsStuck,{passive:true})
  window.addEventListener('resize',updateRoomsScroll,{passive:true})
  window.addEventListener('keydown',onEscape)
  nextTick(updateRoomsScroll)
})
useBackLayer(inSwitches, () => { inSwitches.value = false })
useBackLayer(managing, () => { managing.value = false })
useBackLayer(managingDisplay, () => { managingDisplay.value = false })
useBackLayer(managingSmart, () => { managingSmart.value = false })
useBackLayer(managingReminder, () => { managingReminder.value = false })
useBackLayer(managingDeveloper, () => { managingDeveloper.value = false })
useBackLayer(cardEditing, () => { exitCardEdit() })
onBeforeUnmount(()=>{
  roomAnim?.cancel()
  roomAnim=null
  cancelCardDrag()
  window.removeEventListener('scroll',updateRoomsStuck)
  window.removeEventListener('resize',updateRoomsScroll)
  window.removeEventListener('keydown',onEscape)
})

watch([rooms, tab, inLights], ()=>{
  nextTick(updateRoomsScroll)
})

watch(room,()=>{
  tool.value=null
  inPlugs.value=inPresence.value=inSwitches.value=false
  if(cardEditing.value) exitCardEdit()
  closeDetail()
  nextTick(()=>{
    roomsNav.value?.querySelector<HTMLElement>('.room-tab.selected')
      ?.scrollIntoView({behavior:'smooth', inline:'center', block:'nearest'})
    window.setTimeout(updateRoomsScroll, 260)
  })
})

watch(hasSession, active=>{
  if(active) return
  accountSheetOpen.value=false
  changelogOpen.value=false
  managingDeveloper.value=false
  setDeveloperMode(false)
  if(!isDev) developerUnlocked.value=false
  if(cardEditing.value) exitCardEdit()
  closeDetail()
  tool.value=null
  managing.value=managingDisplay.value=managingSmart.value=managingReminder.value=brandsOpen.value=themeOpen.value=voiceOpen.value=inVoice.value=inPlugs.value=inPresence.value=inSwitches.value=inLights.value=false
  tab.value='home'
  room.value=''
  homeScroll=0
})
const quickScenes=computed(()=>[
  ...haScripts.value.map(s=>({id:s.id,name:s.name})),
  ...haScenes.value
])
const health=useRuleHealth(()=>tab.value==='me')
const smartSummary=computed(()=>{
  if(health.report.issues.size) return health.report.issues.size+' 条异常'
  const sc=quickScenes.value.length
  const au=haAutomations.value.length
  if(!sc && !au) return '未配置'
  return [sc ? `${sc} 个场景` : '', au ? `${au} 条自动化` : ''].filter(Boolean).join(' · ')
})
const voiceOpen=ref(false)
const localTtsVoice=ref<TtsVoiceId>(getSavedTtsVoice())
const localTtsEnabled=ref(getSavedTtsEnabled())
const validTtsVoiceIds=new Set<string>(TTS_VOICES.map(v=>v.id))
const ttsVoice=computed<TtsVoiceId>(()=>{
  const synced=cardLayout.value.ttsVoice
  return synced && validTtsVoiceIds.has(synced) ? synced as TtsVoiceId : localTtsVoice.value
})
const ttsEnabled=computed<boolean>(()=>cardLayout.value.ttsEnabled ?? localTtsEnabled.value)
watch(()=>cardLayout.value.ttsVoice, v=>{
  if(v && validTtsVoiceIds.has(v)){
    localTtsVoice.value=v as TtsVoiceId
    setSavedTtsVoice(v as TtsVoiceId)
  }
})
watch(()=>cardLayout.value.ttsEnabled, v=>{
  if(typeof v==='boolean'){
    localTtsEnabled.value=v
    setSavedTtsEnabled(v)
  }
})
const ttsVoiceOptions=computed(()=> hasCloudTtsEndpoint() ? TTS_VOICES : TTS_VOICES.filter(v=>!v.cloud))
const ttsVoiceLabel=computed(()=> TTS_VOICES.find(v=>v.id===ttsVoice.value)?.label ?? '系统语音')
function pickTtsVoice(id:TtsVoiceId){
  primeAudioPlayback()
  localTtsVoice.value=id
  setSavedTtsVoice(id)
  if(accountName.value){
    patchCardLayout(next=>{ next.ttsVoice=id })
  }
  const label=TTS_VOICES.find(v=>v.id===id)?.label ?? '当前音色'
  speakText(`你好，我是栖光，已切换为${label}`, id)
}
function setTtsEnabled(enabled:boolean){
  localTtsEnabled.value=enabled
  setSavedTtsEnabled(enabled)
  if(accountName.value){
    patchCardLayout(next=>{ next.ttsEnabled=enabled })
  }
}
watch(tab, next=>{
  if(next!=='me'){
    themeOpen.value=false
    managingReminder.value=false
    managingDeveloper.value=false
    accountSheetOpen.value=false
    if(voiceOpen.value){
      voiceOpen.value=false
      stopSpeaking()
    }
  }
})
const weatherView=computed(()=>outdoorWeather.value)
const loadingPhase=computed<'连接中'|'重连中'|'同步中'|'退出中'|''>(()=>{
  if(!hasSession.value) return ''
  if(status.value==='退出中') return '退出中'
  if(status.value==='连接中') return '连接中'
  if(status.value==='重连中') return '重连中'
  if(status.value==='已连接' && !syncError.value && !subscriptionWarning.value && (!registryLoaded.value || !statesLoaded.value)) return '同步中'
  return ''
})
const showPageLoading=ref(false)
const loadingSlow=ref(false)
const loadingDismissed=ref(false)
let loadingShowTimer:number|undefined
let loadingSlowTimer:number|undefined
function clearLoadingTimers(){
  window.clearTimeout(loadingShowTimer)
  window.clearTimeout(loadingSlowTimer)
  loadingShowTimer=loadingSlowTimer=undefined
}
function startSlowTimer(){
  window.clearTimeout(loadingSlowTimer)
  loadingSlowTimer=window.setTimeout(()=>{
    loadingSlowTimer=undefined
    if(loadingPhase.value && loadingPhase.value!=='退出中') loadingSlow.value=true
  },10000)
}
watch(loadingPhase,(phase,prev)=>{
  if(!phase){
    clearLoadingTimers()
    showPageLoading.value=false
    loadingSlow.value=false
    loadingDismissed.value=false
    return
  }
  if(!prev){
    loadingSlow.value=false
    loadingDismissed.value=false
    if(phase==='退出中' || !statesLoaded.value){
      showPageLoading.value=true
      if(phase!=='退出中') startSlowTimer()
    }else{
      window.clearTimeout(loadingShowTimer)
      loadingShowTimer=window.setTimeout(()=>{
        loadingShowTimer=undefined
        if(loadingPhase.value) showPageLoading.value=true
      },200)
      startSlowTimer()
    }
  }else if(phase==='退出中'){
    clearLoadingTimers()
    showPageLoading.value=true
    loadingSlow.value=false
    loadingDismissed.value=false
  }
},{immediate:true})
const pageLoadingVisible=computed(()=>showPageLoading.value && !!loadingPhase.value && !loadingDismissed.value)
const pageLoadingTitle=computed(()=>{
  if(loadingPhase.value==='退出中') return '正在退出…'
  if(loadingPhase.value==='连接中') return '正在连接中枢…'
  if(loadingPhase.value==='同步中') return registryLoaded.value ? '正在连接中枢…' : '正在同步设备…'
  return '正在重新连接…'
})
const pageLoadingSub=computed(()=>{
  if(loadingPhase.value==='退出中') return ''
  if(recoveryWarning.value) return recoveryWarning.value
  if(loadingSlow.value) return '网络波动或中枢响应较慢'
  return ''
})
function retryPageConnect(){
  loadingSlow.value=false
  startSlowTimer()
  if(loadingPhase.value==='同步中' && !registryLoaded.value) void manualSync()
  else reconnectNow()
}
function dismissPageLoading(){
  loadingDismissed.value=true
}
onBeforeUnmount(clearLoadingTimers)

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

watch(timerFinished,()=>{
  const text=timerSpeechText()
  if(text && ttsEnabled.value && document.visibilityState==='visible')speakText(text,ttsVoice.value)
})
async function postpone(){
  const reply=await snoozeTimer()
  if(reply)notice.value=reply.text
}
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
</script>

<template>
<main class="shell" :inert="inSwitches && !detailCard" :class="{'is-logged-out':!hasSession,'card-editing':cardEditing,'card-dragging':!!draggingCardId,'card-resizing':!!previewCardSize,'in-subpage':inSubpage}">
  <header v-if="hasSession && !inSubpage" class="topbar" :class="{'edit-dim':cardEditing}">
    <div class="brand-mark">
      <img class="brand-logo" :src="logo" alt="" width="28" height="28">
      <span class="brand-title">
        <strong>{{tab==='home'?'栖光':'我的'}}</strong>
        <span v-if="tab==='home'" class="brand-pinyin" aria-hidden="true">Qīguāng</span>
        <button v-else type="button" class="brand-version" aria-label="查看更新日志" @click="openChangelog">v{{appVersion}}</button>
      </span>
    </div>
    <NetworkBadge/>
  </header>

  <Teleport to="body">
    <Transition name="page-load">
      <div v-if="pageLoadingVisible" class="page-loading-mask" role="status" aria-live="polite" :aria-label="pageLoadingTitle">
        <div class="page-loading-card">
          <span class="page-loading-ring" aria-hidden="true"></span>
          <b class="page-loading-title">{{pageLoadingTitle}}</b>
          <p v-if="pageLoadingSub" class="page-loading-sub">{{pageLoadingSub}}</p>
          <div v-if="(loadingSlow || recoveryWarning) && loadingPhase!=='退出中'" class="page-loading-actions">
            <button type="button" class="page-loading-retry" @click="retryPageConnect">立即重试</button>
            <button type="button" class="page-loading-ghost" @click="dismissPageLoading">先看看</button>
          </div>
        </div>
      </div>
    </Transition>
    <section v-if="timerFinished" class="timer-alert" role="alert">
      <strong>{{timerFinished}}</strong>
      <div>
        <button @click="stopSpeaking();postpone()">5 分钟后再提醒</button>
        <button @click="stopSpeaking();dismissTimer()">知道了</button>
      </div>
    </section>
    <div v-if="activeAlerts.length || notice" class="toast-stack" aria-live="polite">
      <div v-for="msg in activeAlerts" :key="msg" role="alert" class="toast toast-warn">
        <AlertTriangle :size="16" class="toast-icon"/>
        <span class="toast-text">{{msg}}</span>
        <button class="toast-close" aria-label="关闭提示" @click="dismissAlert(msg)"><X :size="14"/></button>
      </div>
      <div
        v-if="notice"
        role="status"
        class="toast toast-info"
        :class="{'toast-error':/失败|失效|未能|未找到/.test(notice)}"
        @click="!/失败|失效|未能|未找到/.test(notice) && !(home && status==='未连接') && dismissNotice()"
      >
        <AlertTriangle v-if="/失败|失效|未能|未找到/.test(notice)" :size="16" class="toast-icon"/>
        <Info v-else :size="16" class="toast-icon"/>
        <div class="toast-body">
          <span class="toast-text">{{notice}}</span>
          <a v-if="home && status==='未连接'" class="toast-link" :href="home" target="_blank" rel="noopener noreferrer">
            检查中枢 <ExternalLink :size="12"/>
          </a>
        </div>
        <button
          v-if="/失败|失效|未能|未找到/.test(notice) || (home && status==='未连接')"
          class="toast-close"
          aria-label="关闭提示"
          @click.stop="dismissNotice"
        ><X :size="14"/></button>
      </div>
    </div>
  </Teleport>

  <!-- Login / Hub setup -->
  <section v-if="!hasSession" class="login-stage" aria-label="连接家庭中枢">
    <div class="login-main">
      <div class="login-brand">
        <div class="login-emblem" aria-hidden="true">
          <img :src="logo" alt="" width="40" height="40">
        </div>
        <div class="login-title">
          <h1>栖光</h1>
          <span class="login-pinyin" aria-hidden="true">Qīguāng</span>
        </div>
        <p class="login-sub">连接家庭中枢，一处掌控家中设备</p>
      </div>

      <div v-if="switchingAccount" class="login-card login-switching" role="status">
        <RefreshCw :size="18" class="spinning"/>
        <span>正在切换账号…</span>
      </div>

      <div v-else-if="home" class="login-card">
        <div class="login-hub">
          <span class="login-hub-ico" aria-hidden="true"><Home :size="17" :stroke-width="2"/></span>
          <div class="login-hub-copy">
            <b>家庭中枢</b>
            <small>{{home}}</small>
          </div>
        </div>

        <label class="login-remember">
          <span class="login-remember-copy">
            <b>记住此设备</b>
            <small>仅限个人设备</small>
          </span>
          <input
            v-model="remember"
            class="switch-input"
            type="checkbox"
            role="switch"
            :disabled="status!=='未连接'"
          >
        </label>

        <button class="login-cta" :disabled="status!=='未连接'" @click="login()">
          <RefreshCw v-if="status!=='未连接'" :size="16" class="spinning"/>
          <span>{{status==='未连接' ? '连接 Home Assistant' : status + '…'}}</span>
        </button>
      </div>

      <form v-else class="login-card" @submit.prevent="submitAddress">
        <label class="login-field-label" for="hub">Home Assistant 中枢地址</label>
        <input
          id="hub"
          class="login-input"
          v-model="address"
          inputmode="url"
          autocapitalize="none"
          autocomplete="off"
          spellcheck="false"
          :placeholder="securePage?'https://ha.example.com':'http://homeassistant.local:8123'"
          @input="addressError=''"
        >
        <p class="login-tip">只填写自己信任的 HA 地址。{{securePage?'需使用支持 HTTPS 与 WSS 的地址，并允许本站跨域访问。':'请先确认手机能直接打开该地址。'}}</p>
        <p v-if="addressError" role="alert" class="login-error">{{addressError}}</p>

        <label class="login-remember">
          <span class="login-remember-copy">
            <b>记住此设备</b>
            <small>仅限个人设备</small>
          </span>
          <input
            v-model="remember"
            class="switch-input"
            type="checkbox"
            role="switch"
            :disabled="status!=='未连接'"
          >
        </label>

        <button class="login-cta" :disabled="status!=='未连接'">
          <RefreshCw v-if="status!=='未连接'" :size="16" class="spinning"/>
          <span>{{status==='未连接' ? '前往授权' : status + '…'}}</span>
        </button>
      </form>
    </div>

    <footer class="login-foot">v{{appVersion}}</footer>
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
        :disabled="!online || !accountName"
        @toggle="setHomeCardVisible"
        @restore-all="restoreAllAggregates"
        @back="managingDisplay=false"
      />
      <ReminderView
        v-else-if="managingReminder"
        :model-value="reminderSettings"
        :initial-section="reminderSection"
        :cards="viewCards"
        :rooms="rooms"
        @update:model-value="saveReminder"
        @back="managingReminder=false"
      />
      <DeveloperView
        v-else-if="managingDeveloper"
        :app-version="appVersion"
        :online="online"
        :health="health"
        :is-dev="isDev"
        :exporting-snapshot="exportingSnapshot"
        @back="managingDeveloper=false"
        @export-snapshot="syncDevSnapshot"
        @exit-dev="exitDeveloperMode"
      />
      <SmartTab
        v-else-if="managingSmart"
        :health="health"
        :cards="viewCards"
        :rooms="rooms"
        :online="online"
        :incoming-draft="pendingSmartDraft"
        :incoming-choices="pendingDraftChoices"
        @back="managingSmart=false"
        @draft-consumed="pendingSmartDraft = null; pendingDraftChoices = undefined"
      />
      <template v-else>
        <section
          class="house-hero"
          role="button"
          tabindex="0"
          aria-label="我的家，点击管理账号或退出登录"
          @click="accountSheetOpen=true"
          @keydown.enter.prevent="accountSheetOpen=true"
          @keydown.space.prevent="accountSheetOpen=true"
        >
          <div class="house-head">
            <span class="house-badge" aria-hidden="true">
              <Home :size="20" :stroke-width="2"/>
            </span>
            <div class="house-copy">
              <h1>我的家<ChevronRight :size="15" :stroke-width="2.2" class="house-chevron" aria-hidden="true"/></h1>
              <p class="house-meta">
                <span>{{accountName || 'Home Assistant'}}</span>
              </p>
            </div>
          </div>

          <div v-if="brandCounts.length" class="house-brand-strip">
            <div class="brand-metric">
              <b>{{totalDevices}}</b>
              <small>设备</small>
            </div>
            <div class="brand-metric">
              <b>{{Math.max(0, rooms.size - 1)}}</b>
              <small>房间</small>
            </div>
            <div class="brand-metric">
              <b>{{brandCounts.length}}</b>
              <small>品牌</small>
            </div>
          </div>
          <p v-else class="house-status">{{registryLoaded?'暂无设备':status}}</p>
        </section>

        <!-- Primary Featured Entry: Smart Scenes & Automations -->
        <button class="smart-feature-card" :disabled="!online" @click="managingSmart=true">
          <span class="smart-feature-icon" aria-hidden="true">
            <Sparkles :size="19" :stroke-width="2"/>
          </span>
          <span class="smart-feature-copy">
            <b>智能</b>
            <small>{{features.phonePush?'场景、自动化与提醒':'场景与自动化'}}</small>
          </span>
          <span class="smart-feature-pill" :class="{'has-issues':health.report.issues.size}" aria-live="polite">{{smartSummary}}</span>
          <ChevronRight :size="16" class="chevron"/>
        </button>

        <!-- Group 1: Home Management -->
        <p class="profile-sec-title">家庭管理</p>
        <div class="settings-card">
          <button class="setting-row" :disabled="!online || !accountName" @click="managingDisplay=true">
            <span class="setting-icon tone-sky"><SlidersHorizontal :size="17" :stroke-width="1.9"/></span>
            <span class="setting-title">首页</span>
            <span class="setting-meta">{{hiddenAggregateCount ? '已隐藏 '+hiddenAggregateCount+' 项' : '全部开启'}}</span>
            <ChevronRight :size="16" class="chevron"/>
          </button>

          <button class="setting-row" :disabled="!online || !accountName" @click="managing=true">
            <span class="setting-icon tone-teal"><LayoutGrid :size="17" :stroke-width="1.9"/></span>
            <span class="setting-title">房间</span>
            <span class="setting-meta" v-if="rooms.size > 1">{{rooms.size - 1}} 个</span>
            <ChevronRight :size="16" class="chevron"/>
          </button>

          <template v-if="extraPlatforms.length">
            <button class="setting-row" :disabled="!online || !accountName" :aria-expanded="brandsOpen" @click="brandsOpen=!brandsOpen">
              <span class="setting-icon tone-violet"><Layers :size="17" :stroke-width="1.9"/></span>
              <span class="setting-title">品牌</span>
              <span class="setting-meta">{{extraPlatforms.length}} 个新集成</span>
              <ChevronDown :size="16" class="chevron" :class="{expanded:brandsOpen}"/>
            </button>

            <div class="panel-collapse" :class="{open: online && brandsOpen}" :inert="!(online && brandsOpen)">
              <div class="panel-collapse-inner">
                <div class="brands-panel">
                  <div class="platform-list">
                    <div class="platform-row" v-for="p in extraPlatforms" :key="p.id">
                      <span class="platform-info">
                        <b>{{p.name}}</b>
                        <small>{{p.count}} 台设备</small>
                      </span>
                      <span class="switch-wrap">
                        <input
                          class="switch-input"
                          type="checkbox"
                          role="switch"
                          :aria-label="p.name"
                          :checked="extras.includes(p.id)"
                          @change="showPlatform(p.id, !extras.includes(p.id))"
                        >
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </div>

        <!-- Group 2: App Preferences -->
        <p class="profile-sec-title">偏好设置</p>
        <div class="settings-card">
          <button class="setting-row" :disabled="!online || !accountName" :aria-expanded="themeOpen" @click="toggleThemePanel">
            <span class="setting-icon tone-indigo"><Moon :size="17" :stroke-width="1.9"/></span>
            <span class="setting-title">外观</span>
            <span class="setting-meta">{{appearanceLabel}}</span>
            <ChevronDown :size="16" class="chevron" :class="{expanded:themeOpen}"/>
          </button>

          <div class="panel-collapse" :class="{open: themeOpen}" :inert="!themeOpen">
            <div class="panel-collapse-inner">
              <div class="voice-panel" role="radiogroup" aria-label="外观模式">
                <div class="theme-grid">
                  <button
                    v-for="opt in appearanceOptions"
                    :key="opt.id"
                    type="button"
                    role="radio"
                    class="voice-option theme-option"
                    :class="{on:appearance===opt.id}"
                    :aria-checked="appearance===opt.id"
                    @click="pickAppearance(opt.id)"
                  >
                    <Monitor v-if="opt.id==='system'" :size="15" :stroke-width="1.9"/>
                    <Sun v-else-if="opt.id==='light'" :size="15" :stroke-width="1.9"/>
                    <Moon v-else :size="15" :stroke-width="1.9"/>
                    <span>{{opt.label}}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <template v-if="ttsVoiceOptions.length > 1">
            <button class="setting-row" :aria-expanded="voiceOpen" @click="toggleVoicePanel">
              <span class="setting-icon tone-cyan"><Volume2 :size="17" :stroke-width="1.9"/></span>
              <span class="setting-title">音色</span>
              <span class="setting-meta">{{ttsVoiceLabel}}</span>
              <ChevronDown :size="16" class="chevron" :class="{expanded:voiceOpen}"/>
            </button>

            <div class="panel-collapse" :class="{open: voiceOpen}" :inert="!voiceOpen">
              <div class="panel-collapse-inner">
                <div class="voice-panel" role="radiogroup" aria-label="播报音色">
                  <div class="voice-grid">
                    <button
                      v-for="v in ttsVoiceOptions"
                      :key="v.id"
                      type="button"
                      role="radio"
                      class="voice-option"
                      :class="{on:ttsVoice===v.id}"
                      :aria-checked="ttsVoice===v.id"
                      @click="pickTtsVoice(v.id)"
                    >
                      <span>{{v.label}}</span>
                      <Check v-if="ttsVoice===v.id" :size="14" :stroke-width="2.4"/>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </template>

          <button class="setting-row" :disabled="!online || !accountName" @click="openReminderPage()">
            <span class="setting-icon tone-amber"><Bell :size="17" :stroke-width="1.9"/></span>
            <span class="setting-title">提醒</span>
            <span class="setting-meta">{{reminderLabel}}</span>
            <ChevronRight :size="16" class="chevron"/>
          </button>

          <div v-if="!showVoiceOrb" class="setting-row setting-toggle" :class="{disabled:!online || !accountName}">
            <span class="setting-icon tone-sand"><AudioLines :size="17" :stroke-width="1.9"/></span>
            <span class="setting-title">光环</span>
            <span class="switch-wrap">
              <input
                class="switch-input"
                type="checkbox"
                role="switch"
                aria-label="语音对话光环"
                :checked="showVoiceOrb"
                :disabled="!online || !accountName"
                @change="setVoiceOrb(!showVoiceOrb)"
              >
            </span>
          </div>

          <button v-if="developerUnlocked" class="setting-row" @click="openDeveloperPage()">
            <span class="setting-icon tone-indigo"><Wrench :size="16" :stroke-width="1.95"/></span>
            <span class="setting-title">开发</span>
            <span class="setting-meta" :class="{'has-issues':health.report.issues.size}">
              {{health.report.issues.size ? `${health.report.issues.size} 项异常` : (developerMode ? '已开启' : '未开启')}}
            </span>
            <ChevronRight :size="16" class="chevron"/>
          </button>
        </div>
      </template>
    </div>

    <!-- Home Dashboard tab -->
    <div
      v-show="tab==='home'"
      class="home-view"
      @click="onHomeBackgroundClick"
      @touchstart.passive="onHomeTouchStart"
      @touchmove="onHomeTouchMove"
      @touchend="onHomeTouchEnd(false)"
      @touchcancel="onHomeTouchEnd(true)"
    >
      <template v-if="!inLights">
        <div ref="roomsSentinel" class="rooms-sentinel" aria-hidden="true"></div>
        <div ref="roomsBar" class="rooms-sticky" :class="{stuck:roomsStuck,'edit-dim':cardEditing,'can-left':roomsScrollLeft,'can-right':roomsScrollRight}">
          <nav ref="roomsNav" class="rooms-nav" aria-label="房间" @scroll.passive="updateRoomsScroll">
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

      <div ref="roomStageEl" class="room-stage">
      <template v-if="!inLights">
        <div v-if="statesVisible && !room && quickScenes.length" class="scenes-strip" :class="{'edit-dim':cardEditing}" role="group" aria-label="一键场景">
          <button
            v-for="sc in quickScenes"
            :key="sc.id"
            type="button"
            class="scene-pill"
            :class="{running: runningSceneId === sc.id}"
            :disabled="!online || !!busy || cardEditing"
            @click="triggerScene(sc.id)"
          >
            <Sparkles :size="13" :stroke-width="2" class="scene-ico"/>
            <span>{{sc.name}}</span>
          </button>
        </div>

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
            <h3>首页卡片已全部隐藏</h3>
            <p>可重新开启聚合卡片或切换房间查看设备。</p>
            <div class="empty-actions">
              <button class="btn-primary" :disabled="!accountName" @click="switchTab('me'); managingDisplay=true">设置首页展示</button>
              <button class="btn-secondary" :disabled="!accountName" @click="restoreAllHomeCards">恢复全部展示</button>
            </div>
          </template>
          <template v-else>
            <span class="empty-badge"><Layers :size="30"/></span>
            <h3>暂未找到设备</h3>
            <p>{{extraPlatforms.length ? '可在「我的 → 扩展品牌」勾选需要展示的新设备集成。' : '请前往 Home Assistant 确认已接入设备集成。'}}</p>
            <button v-if="extraPlatforms.length" class="btn-primary" @click="switchTab('me'); brandsOpen=true">前往勾选品牌</button>
            <a v-else-if="home" class="btn-primary" :href="home+'/config/integrations'" target="_blank" rel="noopener noreferrer">前往 HA 添加集成</a>
          </template>
        </article>
      </template>

      <!-- Unified Resizable Cards Grid -->
      <div v-if="homeEntries.length" class="home-grid">
        <template v-for="entry in homeEntries" :key="entry.id">
          <div
            v-if="entry.kind==='env' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{'compact-wide':cardSizeOf(entry)==='wide' && !envHasRunning, 'auto-wide':cardSizeOf(entry)==='wide' && envHasRunning, moving:draggingCardId===entry.id}]"
          >
            <HomeStatusStrip
              :cards="viewCards"
              :online="statesVisible"
              :weather="null"
              :show-indoor="true"
              card-mode
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @open-device="openDeviceDetail($event)"
              @running-change="envHasRunning=$event"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='weather' && !inLights && weatherView"
            class="home-slot"
            :class="[cardSizeOf(entry),{'compact-wide':cardSizeOf(entry)==='wide', moving:draggingCardId===entry.id}]"
          >
            <WeatherCard
              :weather="weatherView"
              :online="statesVisible"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='lighting'"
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
              @resize="openResizeSheet(entry.id)"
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
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div v-else-if="entry.kind==='issues' && !inLights"
            class="home-slot" :class="[cardSizeOf(entry),{'compact-wide':cardSizeOf(entry)==='wide',moving:draggingCardId===entry.id}]">
            <OverviewCard issues :id="entry.id" title="异常"
              :summary="issueSummary"
              :active="!!issues.length" :disabled="false" :groups="[]"
              @open="tool='issues'"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing" :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)" @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div v-else-if="entry.kind==='offline' && !inLights"
            class="home-slot" :class="[cardSizeOf(entry),{'compact-wide':cardSizeOf(entry)==='wide',moving:draggingCardId===entry.id}]">
            <OverviewCard offline :id="entry.id" title="离线"
              :summary="offlineSummary"
              :active="!!offlineDevices.length" :disabled="false" :groups="[]"
              @open="tool='offline'"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing" :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)" @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='presence' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{'compact-wide':cardSizeOf(entry)==='wide', moving:draggingCardId===entry.id}]"
          >
            <OverviewCard presence :id="entry.id" title="人感"
              :summary="presenceSummary" :active="!!occupied" :disabled="false" :groups="sensors"
              @open="inPresence=true"
              @detail="openDeviceDetail($event)"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='plugs' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <OverviewCard plugs :id="entry.id" title="插座"
              :summary="allPlugs.summary" :active="allPlugs.active" :disabled="allPlugs.disabled" :groups="plugRooms"
              @open="openPlugs" @power="powerPlugs"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
          <div
            v-else-if="entry.kind==='energy' && !inLights"
            class="home-slot"
            :class="[cardSizeOf(entry),{moving:draggingCardId===entry.id}]"
          >
            <EnergyCard
              :accounts="electricityAccounts"
              :online="statesVisible"
              :syncing="syncingStates"
              :card-size="draggingCardId===entry.id && previewCardSize ? previewCardSize : cardSizeOf(entry)"
              :card-editing="cardEditing"
              :card-selected="cardSelected.has(entry.id)"
              @edit="enterCardEdit(entry.id)"
              @select="toggleSelectCard(entry.id)"
              @resize="openResizeSheet(entry.id)"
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
              @resize="openResizeSheet(entry.id)"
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
              @resize="openResizeSheet(entry.id)"
              @drag="(event,resize,el)=>startCardDrag(event,resize,entry.id,el)"
            />
          </div>
        </template>
      </div>
      </div>
    </div>

    <!-- Floating Instant-Save Edit Pill -->
    <div v-if="cardEditing && !inLights" class="edit-dock" role="toolbar" aria-label="卡片编辑">
      <button type="button" class="edit-pill-btn" @click="toggleSelectAllCards">
        <CheckSquare :size="16" :stroke-width="2"/>
        <span>{{chosenCardIds.length===visibleIds.length && visibleIds.length ? '取消全选' : '全选'}}</span>
      </button>
      <button
        v-if="!room"
        type="button"
        class="edit-pill-btn danger"
        :disabled="!chosenCardIds.length"
        @click="removeSelectedFromHome"
      >
        <EyeOff :size="16" :stroke-width="2"/>
        <span>移出首页<template v-if="chosenCardIds.length>1"> ({{chosenCardIds.length}})</template></span>
      </button>
      <button
        v-else
        type="button"
        class="edit-pill-btn"
        :class="allChosenOnHome ? 'danger' : 'accent'"
        :disabled="!chosenCardIds.length"
        @click="toggleSelectedOnHome"
      >
        <EyeOff v-if="allChosenOnHome" :size="16" :stroke-width="2"/>
        <Home v-else :size="16" :stroke-width="2"/>
        <span>{{allChosenOnHome ? '移出首页' : '加到首页'}}<template v-if="chosenCardIds.length>1"> ({{chosenCardIds.length}})</template></span>
      </button>
      <button type="button" class="edit-pill-done" @click="exitCardEdit">
        <Check :size="16" :stroke-width="2.5"/>
        <span>完成</span>
      </button>
    </div>

    <!-- Floating Centered Symmetric Dock: 栖光 · 居中语音光环 · 我的 -->
    <div v-else-if="!managing && !managingDisplay && !managingSmart && !managingReminder && !managingDeveloper && !inLights" class="bottom-dock">
      <nav class="tabbar" :class="{'no-orb': !showVoiceOrb}" :data-tab="tab" aria-label="主导航">
        <span class="tab-slider" aria-hidden="true"></span>
        <button class="tab-btn" :aria-current="tab==='home'?'page':undefined" @click="switchTab('home')">
          <svg class="tab-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M10.75 3.6a2.1 2.1 0 0 1 2.5 0l6.25 4.85c.68.53 1.08 1.34 1.08 2.2v7.25a2.7 2.7 0 0 1-2.7 2.7H6.12a2.7 2.7 0 0 1-2.7-2.7v-7.25c0-.86.4-1.67 1.08-2.2l6.25-4.85Z"
              :fill="tab==='home' ? 'currentColor' : 'none'"
              :stroke="tab==='home' ? 'none' : 'currentColor'"
              stroke-width="1.85"
              stroke-linejoin="round"
            />
            <circle cx="12" cy="14" r="2.5" :fill="tab==='home' ? '#df8e22' : 'none'" :stroke="tab==='home' ? 'none' : 'currentColor'" stroke-width="1.75"/>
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
            @click="openVoiceAssistant"
          >
            <SiriOrb :size="48" :active="inVoice" :disabled="!online"/>
          </button>
        </div>
        <button class="tab-btn" :aria-current="tab==='me'?'page':undefined" @click="switchTab('me')">
          <svg class="tab-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle
              cx="12" cy="12" r="8.6"
              :fill="tab==='me' ? 'currentColor' : 'none'"
              :stroke="tab==='me' ? 'none' : 'currentColor'"
              stroke-width="1.85"
            />
            <path
              d="M8.7 13.4c.9 1.45 2.08 2.2 3.3 2.2s2.4-.75 3.3-2.2"
              :stroke="tab==='me' ? '#ffffff' : 'currentColor'"
              stroke-width="1.85"
              stroke-linecap="round"
            />
          </svg>
          <span>我的</span>
        </button>
      </nav>
    </div>

    <Teleport to="body">
      <div v-if="accountSheetOpen" class="acc-mask device-sheet-mask" @click.self="accountSheetOpen=false">
        <section
          v-sheet-dismiss="() => { accountSheetOpen = false }"
          class="acc-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="账号与中枢"
        >
          <div class="sheet-sticky-top">
            <div class="sheet-grabber" aria-hidden="true"></div>
          </div>

          <div class="acc-info-card">
            <span class="acc-avatar" aria-hidden="true">
              <Home :size="19" :stroke-width="2"/>
            </span>
            <div class="acc-info-copy">
              <div class="acc-info-top">
                <b>{{accountName || 'Home Assistant'}}</b>
                <a
                  v-if="home"
                  class="acc-ha-pill"
                  :href="home+'/config/integrations'"
                  target="_blank"
                  rel="noopener noreferrer"
                  @click="accountSheetOpen=false"
                >
                  <span>管理 HA</span>
                  <ExternalLink :size="11"/>
                </a>
              </div>
              <small v-if="home">{{home}}</small>
            </div>
          </div>

          <div v-if="brandCounts.length" class="acc-brands-card">
            <div class="acc-brands-head">
              <b>已接入品牌</b>
              <small>{{totalDevices}} 设备<template v-if="rooms.size > 1"> · {{rooms.size - 1}} 房间</template> · {{brandCounts.length}} 品牌</small>
            </div>
            <div class="acc-brand-chips">
              <span v-for="p in brandCounts" :key="p.id" class="acc-brand-chip">
                <span>{{p.name}}</span>
                <b>{{p.count}}</b>
              </span>
            </div>
          </div>

          <div class="acc-actions-card">
            <button
              type="button"
              class="acc-row"
              :disabled="status==='退出中' || switchingAccount"
              @click="switchAccount"
            >
              <span class="setting-icon tone-teal"><RefreshCw :size="16" :stroke-width="2" :class="{spinning:switchingAccount}"/></span>
              <span class="acc-row-copy">
                <b>切换账号</b>
                <small>授权新账号后再切换，取消不退出</small>
              </span>
              <ChevronRight :size="16" class="chevron"/>
            </button>

            <button
              type="button"
              class="acc-row danger"
              :disabled="status==='连接中' || status==='退出中'"
              @click="doLogout"
            >
              <span class="setting-icon tone-danger"><LogOut :size="16" :stroke-width="2"/></span>
              <span class="acc-row-copy">
                <b>退出登录</b>
                <small>清除当前设备的授权会话</small>
              </span>
              <ChevronRight :size="16" class="chevron"/>
            </button>
          </div>
        </section>
      </div>
    </Teleport>

    <Teleport to="body">
      <div v-if="changelogOpen" class="cl-mask device-sheet-mask" @click.self="changelogOpen=false">
        <section
          v-sheet-dismiss="() => { changelogOpen = false }"
          class="cl-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="更新日志"
        >
          <div class="sheet-sticky-top">
            <div class="sheet-grabber" aria-hidden="true"></div>
            <div class="sheet-head">
              <b>更新日志</b>
              <button type="button" class="cl-ver-pill" aria-label="当前版本" @click="tapVersion">当前 v{{appVersion}}</button>
            </div>
          </div>

          <article v-for="(rel, idx) in releases" :key="rel.version" class="cl-card">
            <header class="cl-head">
              <div class="cl-head-left">
                <b>v{{rel.version}}</b>
                <span v-if="idx === 0" class="cl-latest">最新</span>
              </div>
              <small>{{rel.date}}</small>
            </header>
            <ul class="cl-list">
              <li v-for="(item, i) in rel.items" :key="i" class="cl-item">
                <span class="cl-tag" :class="item.tag === '新增' ? 'new' : item.tag === '修复' ? 'fix' : 'opt'">{{item.tag}}</span>
                <span class="cl-text">{{item.text}}</span>
              </li>
            </ul>
          </article>
        </section>
      </div>
    </Teleport>

    <VoiceAssistant
      v-if="inVoice && !inLights"
      :cards="viewCards"
      :rooms="rooms"
      :online="online"
      :auto-listen="true"
      :tts-enabled="ttsEnabled"
      :tts-voice="ttsVoice"
      @close="inVoice=false"
      @hide-orb="setVoiceOrb(false)"
      @open-draft="openSmartDraft"
      @toggle-tts="setTtsEnabled"
    />

    <!-- Card Size Picker Sheet (triggered by tapping card corner handle) -->
    <div v-if="cardSizeSheet && cardEditing" class="sheet-mask" @click.self="cardSizeSheet=false">
      <div v-sheet-dismiss="() => { cardSizeSheet = false }" class="sheet-box" role="dialog" aria-modal="true" aria-label="切换卡片大小">
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>切换大小<template v-if="resizeTargets.length>1">（已选 {{resizeTargets.length}}）</template></b>
          </div>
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
          <button class="size-option" @click="applyCardSize()">
            <b>恢复默认</b>
            <small>按设备类型自动恢复默认尺寸</small>
          </button>
        </div>
      </div>
    </div>

    <HomeToolsSheet
      v-if="tool && !detailCard"
      :tool="tool"
      :rows="tool==='offline'?offlineDevices:issues"
      :ready="checksReady"
      :thresholds="alertThresholds"
      @open="openDeviceDetail"
      @thresholds="tool=null; openReminderPage('thresholds'); switchTab('me')"
      @close="tool=null"
    />

    <div v-if="inPresence && !detailCard" class="sheet-mask device-sheet-mask" @click.self="inPresence=false">
      <section v-sheet-dismiss="() => { inPresence = false }" class="sheet-box" role="dialog" aria-modal="true" aria-label="人感">
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <div class="sheet-title-group">
              <b>人感</b>
              <small>{{presenceSummary}} · 共 {{sensors.length}} 台</small>
            </div>
          </div>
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
      <section v-sheet-dismiss="() => { inPlugs = false }" class="sheet-box" role="dialog" aria-modal="true" aria-label="插座">
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <div class="sheet-title-group">
              <b>插座</b>
              <small>{{allPlugs.summary}} · 共 {{plugs.length}} 台</small>
            </div>
          </div>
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

          <section v-if="boundPlugs.length" class="plug-group bound-plug-group">
            <div class="plug-group-head">
              <h4>已关联至设备</h4>
              <small>{{boundPlugs.length}} 台 · 不参与总控</small>
            </div>
            <div class="plug-card">
              <div v-for="pair in boundPlugs" :key="pair.plug.id" class="plug-row">
                <button class="plug-name" @click="openDeviceDetail(pair.plug.id)">
                  <span class="plug-icon" :class="{on:pair.plug.active}" aria-hidden="true"><DeviceGlyph kind="plug" :active="pair.plug.active"/></span>
                  <span class="plug-copy">
                    <b>{{pair.plug.name}}</b>
                    <small>已并入「{{pair.target.name}}」· {{online ? (pair.plug.plug?.display ?? '电源未知') : '未知'}}</small>
                  </span>
                  <ChevronRight :size="15" class="plug-arrow"/>
                </button>
              </div>
            </div>
          </section>
        </div>
      </section>
    </div>

    <!-- Device Detail Drawer -->
    <WallSwitch v-if="detailCard?.rockers.length && !inLights && !detailLamp" :card="detailCard"
      @back="closeDetail"/>
    <VacuumPanel v-else-if="detailCard?.isVacuum && !inLights" :card="detailCard" @close="closeDetail"/>
    <LockPanel v-else-if="detailCard?.isLock && !inLights" :card="detailCard" @close="closeDetail"/>
    <PresencePanel v-else-if="detailCard?.presence && !inLights" :card="detailCard" @close="closeDetail"/>
    <GatewayPanel v-else-if="detailCard?.isGateway && !inLights" :card="detailCard" @close="closeDetail"/>
    <PlugPanel v-else-if="detailCard?.isPlug && !inLights" :card="detailCard" @close="closeDetail"/>
    <ThermometerPanel v-else-if="detailCard?.isThermometer && !inLights" :card="detailCard" @close="closeDetail"/>
    <WirelessSwitchPanel v-else-if="detailCard?.isWirelessSwitch && !inLights" :card="detailCard" @close="closeDetail"/>
    <GasGuardPanel v-else-if="detailCard?.isGasGuard && !inLights" :card="detailCard" @close="closeDetail"/>
    <BathHeaterPanel v-else-if="detailCard?.isBathHeater && !inLights && !detailLamp" :card="detailCard" @close="closeDetail"/>
    <CookerPanel v-else-if="detailCard?.applianceType==='cooker' && !inLights" :card="detailCard" @close="closeDetail"/>
    <FryerPanel v-else-if="detailCard?.fryerEntityId && !inLights" :card="detailCard" @close="closeDetail"/>
    <KettlePanel v-else-if="detailCard?.applianceType==='kettle' && !inLights" :card="detailCard" @close="closeDetail"/>
    <WaterHeaterPanel v-else-if="detailCard?.applianceType==='water_heater' && !inLights" :card="detailCard" @close="closeDetail"/>
    <FridgePanel v-else-if="detailCard?.applianceType==='fridge' && !inLights" :card="detailCard" @close="closeDetail"/>
    <HoodPanel v-else-if="detailCard?.applianceType==='hood' && !inLights" :card="detailCard" @close="closeDetail"/>
    <DryerPanel v-else-if="detailCard?.applianceType==='dryer' && !inLights" :card="detailCard" @close="closeDetail"/>
    <WasherPanel v-else-if="detailCard?.applianceType==='washer' && !inLights" :card="detailCard" @close="closeDetail"/>
    <SpeakerPanel v-else-if="detailCard?.applianceType==='media' && detailCard.glyph==='speaker' && !inLights" :card="detailCard" @close="closeDetail"/>
    <AppliancePanel v-else-if="detailCard?.isAppliance && !inLights" :card="detailCard" @close="closeDetail"/>
    <PrinterPanel v-else-if="detailCard?.isPrinter && !inLights" :card="detailCard" @close="closeDetail"/>
    <div v-else-if="detailCard && !inLights" class="sheet-mask device-sheet-mask" @click.self="backFromDetail">
      <div v-sheet-dismiss="backFromDetail" class="sheet-box detail-sheet" role="dialog" aria-modal="true" :aria-label="detailCard.name">
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="detail-head">
            <span class="detail-icon" :class="{active:detailCard.active && !!detailLamp, glyph:!detailLamp}">
              <DeviceGlyph v-if="!detailLamp" :kind="detailCard.glyph" :active="detailCard.active"/>
              <component v-else :is="detailCard.icon" :size="20" :stroke-width="1.9"/>
            </span>
            <div class="detail-meta">
              <h3>{{detailLamp ? lampDisplayName(detailCard, detailLamp) : detailCard.name}}</h3>
              <small>{{detailCard.room}} · {{detailCard.brand}} · {{detailCard.items.length + (detailCard.fryer?.rows.length ?? 0)}} 项</small>
            </div>
            <DeviceRules :card="detailCard"/>
          </div>
        </div>

        <!-- Lamp quick controls when opened from a LightCard -->
        <div v-if="detailLamp" class="lamp-detail-wrap">
          <CapLightControl
            :item="detailLamp"
            :disabled="!online || !detailLamp.toggle || detailLamp.powerBusy"
            @power="toggle(detailLamp.id)"
          />
        </div>

        <AllEntitiesDrawer
          v-if="detailLamp"
          :items="detailCard.items"
          :card-name="detailCard.name"
          :card-room="detailCard.room"
        />

        <template v-else>
          <CapExtrasSection
            :card="detailCard"
            :online="online"
            :locked="!online || !!busy"
            :collapsible="false"
          />
          <AllEntitiesDrawer
            :items="detailCard.items"
            :card-name="detailCard.name"
            :card-room="detailCard.room"
          />
        </template>
      </div>
    </div>

    <SmartTab
      v-if="deviceRule"
      :health="health"
      :cards="viewCards"
      :rooms="rooms"
      :online="online"
      :device-rule="deviceRule"
      :editor-only="true"
      @editor-closed="deviceRule = undefined"
    />

    <!-- Safety Confirmation Dialog before cutting power to active/hot linked device -->
    <div v-if="plugConfirm" class="plug-confirm-mask" @click.self="plugConfirm = null">
      <div class="plug-confirm-card" role="alertdialog" aria-modal="true" :aria-label="plugConfirm.title">
        <div class="plug-confirm-head">
          <span class="plug-confirm-ico" aria-hidden="true"><AlertTriangle :size="18" :stroke-width="2"/></span>
          <b>{{plugConfirm.title}}</b>
        </div>
        <p class="plug-confirm-msg">{{plugConfirm.message}}</p>
        <div class="plug-confirm-actions">
          <button type="button" class="btn-secondary" @click="plugConfirm = null">取消</button>
          <button type="button" class="btn-danger-ghost" @click="confirmPlugOff">仍要断电</button>
        </div>
      </div>
    </div>
  </template>
</main>
</template>

<style scoped>
.timer-alert {
  position: fixed;
  z-index: 120;
  top: calc(env(safe-area-inset-top, 0px) + 14px);
  left: 50%;
  transform: translateX(-50%);
  width: min(360px, 92vw);
  padding: 16px;
  border-radius: 20px;
  background: var(--surface-soft);
  color: var(--ink-primary);
  box-shadow: 0 8px 36px #0003;
  overflow-wrap: anywhere;
  font-size: 15px;
}
.timer-alert div { display: flex; gap: 8px; margin-top: 12px; }
.timer-alert button { padding: 10px; flex: 1; border-radius: 14px; font-size: 13px; color: var(--teal-700); }
.timer-alert button:last-child { background: var(--teal-700); color: white; }

/* Whole-page frosted loading overlay (connect / reconnect / initial sync) */
.page-loading-mask {
  position: fixed;
  inset: 0;
  z-index: 45;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(237, 242, 242, 0.54);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  touch-action: none;
}

.plug-confirm-mask {
  position: fixed;
  inset: 0;
  z-index: 52;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(14, 28, 30, 0.42);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

.plug-confirm-card {
  width: min(340px, 100%);
  padding: 18px 18px 16px;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-lg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.plug-confirm-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.plug-confirm-ico {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  background: var(--warn-bg);
  color: var(--warn-text);
  flex: none;
}

.plug-confirm-head b {
  font-size: 16px;
  font-weight: 600;
  color: var(--ink-primary);
}

.plug-confirm-msg {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.plug-confirm-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 4px;
}

.page-loading-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 11px;
  min-width: 172px;
  max-width: min(292px, calc(100vw - 48px));
  padding: 22px 26px 20px;
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: var(--card-ring), 0 14px 36px rgba(17, 68, 66, 0.1);
  text-align: center;
}

.page-loading-ring {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 2.5px solid rgba(25, 94, 90, 0.14);
  border-top-color: var(--teal-600);
  animation: sync-spin 0.8s linear infinite;
}

.page-loading-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.01em;
  color: var(--ink-primary);
}

.page-loading-sub {
  margin: -4px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--ink-muted);
}

.page-loading-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.page-loading-retry {
  height: 34px;
  padding: 0 16px;
  border-radius: var(--radius-pill);
  background: var(--teal-700);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 600;
}

.page-loading-ghost {
  height: 34px;
  padding: 0 13px;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
}

.page-load-enter-active {
  transition: opacity 180ms ease;
}

.page-load-leave-active {
  transition: opacity 150ms ease;
}

.page-load-enter-from,
.page-load-leave-to {
  opacity: 0;
}

:global(body:has(.device-sheet-mask)) {
  overflow: hidden;
}

.shell {
  margin: 0 auto;
  max-width: 940px;
  padding: calc(12px + env(safe-area-inset-top)) var(--shell-x) calc(108px + env(safe-area-inset-bottom));
}

.shell.card-editing {
  padding-bottom: calc(96px + env(safe-area-inset-bottom));
}

.shell.in-subpage {
  padding-top: 0;
  padding-bottom: calc(28px + env(safe-area-inset-bottom));
}

.shell.is-logged-out {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  padding: calc(16px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom));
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

.brand-version {
  padding: 4px 2px;
  margin: -4px -2px;
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.02em;
  line-height: 1;
  color: var(--ink-muted);
  opacity: 0.78;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  touch-action: manipulation;
}

.brand-version:active {
  transform: none;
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

/* Login Stage (Centered Minimalist Welcome) */
.login-stage {
  flex: 1;
  width: 100%;
  max-width: 392px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

.login-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-bottom: 6vh;
}

.login-brand {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  margin-bottom: 26px;
}

.login-brand::before {
  content: '';
  position: absolute;
  top: -22px;
  width: 172px;
  height: 172px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(24, 108, 102, 0.14) 0%, rgba(223, 142, 34, 0.08) 48%, transparent 72%);
  pointer-events: none;
  z-index: 0;
}

.login-emblem {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 68px;
  height: 68px;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 12px 28px rgba(17, 68, 66, 0.1);
  margin-bottom: 16px;
}

.login-emblem img {
  display: block;
}

.login-title {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
}

.login-title h1 {
  margin: 0;
  font-size: 27px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.15;
  color: var(--ink-primary);
}

.login-pinyin {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--teal-800);
  opacity: 0.82;
}

.login-sub {
  position: relative;
  z-index: 1;
  margin: 8px 0 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.login-card {
  display: flex;
  flex-direction: column;
  border-radius: 24px;
  padding: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 10px 30px rgba(17, 68, 66, 0.07);
}

.login-switching {
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 26px 20px;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.login-hub {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 2px 2px 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.login-hub-ico {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--ok-bg);
  color: var(--ok-text);
}

.login-hub-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.login-hub-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.25;
}

.login-hub-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.login-remember {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 2px 18px;
  cursor: pointer;
}

.login-remember-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.login-remember-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.25;
}

.login-remember-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.login-field-label {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.login-input {
  width: 100%;
  border: 1px solid var(--border-default);
  border-radius: 14px;
  padding: 12px 14px;
  font-size: 15px;
  color: var(--ink-primary);
  background: var(--surface-soft);
  transition: border-color var(--t-fast) ease, box-shadow var(--t-fast) ease;
}

.login-input:focus {
  outline: none;
  border-color: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(24, 108, 102, 0.14);
}

.login-tip {
  margin: 8px 0 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.login-error {
  margin: 6px 0 4px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 12.5px;
  line-height: 1.45;
}

.login-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 48px;
  border-radius: var(--radius-pill);
  background: linear-gradient(142deg, #185855 0%, #1e6e68 52%, #134546 100%);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 8px 20px rgba(17, 68, 66, 0.22);
  transition: transform 140ms var(--ease-out), opacity 140ms ease;
}

.login-cta:active:not(:disabled) {
  transform: scale(0.985);
}

.login-cta:disabled {
  opacity: 0.65;
}

.login-foot {
  text-align: center;
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: var(--ink-muted);
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

/* My Home Card — Qīguāng Signature Celadon Hero */
.house-hero {
  position: relative;
  margin: 6px 0 12px;
  padding: 15px 15px 13px;
  border-radius: 22px;
  background: linear-gradient(142deg, #185855 0%, #1e6e68 52%, #134546 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 10px 24px rgba(17, 68, 66, 0.18);
  color: #ffffff;
  overflow: hidden;
  cursor: pointer;
  transition: transform 140ms var(--ease-out);
}

.house-hero:active {
  transform: scale(0.992);
}

.house-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 1px;
}

.house-badge {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.16);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
  color: #ffffff;
  flex: none;
}

.house-copy {
  flex: 1;
  min-width: 0;
}

.house-copy h1 {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin: 0;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: #ffffff;
}

.house-chevron {
  opacity: 0.65;
  flex: none;
}

.house-meta {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 4px;
  margin: 4px 0 0;
  font-size: 12px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.78);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-dot {
  opacity: 0.55;
}

.house-brand-strip {
  display: flex;
  align-items: center;
  margin-top: 13px;
  padding: 9px 4px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.11);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
}

.brand-metric {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 2px 6px;
}

.brand-metric + .brand-metric::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.18);
}

.brand-metric b {
  font-size: 17.5px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: -0.015em;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}

.brand-metric small {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.76);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.house-status {
  margin: 12px 2px 0;
  font-size: 12.5px;
  color: rgba(255, 255, 255, 0.78);
}

/* Primary Featured Entry: Smart Automation Hub */
.smart-feature-card {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 14px 15px;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  text-align: left;
  transition: transform 130ms var(--ease-out), box-shadow 180ms ease;
}

.smart-feature-card:active:not(:disabled) {
  transform: scale(0.99);
}

.smart-feature-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(145deg, #fdf0d5 0%, #f6dca6 100%);
  color: #9e5d10;
  flex: none;
}

.smart-feature-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.smart-feature-copy b {
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--ink-primary);
}

.smart-feature-copy small {
  font-size: 12px;
  line-height: 1.25;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.smart-feature-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: #eef5f4;
  color: var(--teal-700);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  flex: none;
}

.smart-feature-pill.has-issues {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.profile-sec-title {
  margin: 16px 0 8px 6px;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--ink-muted);
}

/* Settings & Profile — Restrained Architectural Gallery Card */
.settings-card {
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.setting-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 54px;
  padding: 12px 16px;
  text-align: left;
  color: var(--ink-primary);
  font-size: 14.5px;
  font-weight: 500;
  transition: background-color 140ms ease;
}

.setting-row + .setting-row::before,
.panel-collapse + .setting-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 60px;
  right: 16px;
  height: 1px;
  background: rgba(18, 42, 46, 0.06);
}

.panel-collapse.open + .setting-row::before {
  left: 0;
  right: 0;
}

.panel-collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 210ms var(--ease-out), opacity 170ms ease;
}

.panel-collapse.open {
  grid-template-rows: 1fr;
  opacity: 1;
}

.panel-collapse-inner {
  min-height: 0;
  overflow: hidden;
}

button.setting-row:active:not(:disabled) {
  transform: none;
}

.setting-toggle.disabled {
  opacity: 0.48;
}

.setting-toggle.disabled .switch-input {
  cursor: default;
}

/* Restrained semantic icon wells */
.setting-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: #edf4f3;
  color: var(--teal-700);
  flex: none;
}

.setting-icon.tone-sky {
  background: #edf4fb;
  color: #2b6496;
}

.setting-icon.tone-teal {
  background: #eaf5f2;
  color: #19665e;
}

.setting-icon.tone-violet {
  background: #f1effa;
  color: #5c509c;
}

.setting-icon.tone-indigo {
  background: #eef1f9;
  color: #4a578f;
}

.setting-icon.tone-cyan {
  background: #ebf5f6;
  color: #1b727a;
}

.setting-icon.tone-amber {
  background: #fdf2e6;
  color: #b4651c;
}

.setting-icon.tone-sand {
  background: #f7f1e6;
  color: #996926;
}

.setting-icon.tone-danger {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.spinning {
  animation: sync-spin 1.1s linear infinite;
}

.setting-title {
  flex: 1;
}

@keyframes sync-spin {
  to { transform: rotate(360deg); }
}

.setting-meta {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.chevron {
  color: var(--ink-muted);
  opacity: 0.58;
  transition: transform var(--t-base) var(--ease-out);
}

.chevron.expanded {
  transform: rotate(180deg);
}

.brands-panel,
.voice-panel {
  padding: 14px 16px 16px;
  background: var(--surface-soft);
  border-top: 1px solid var(--border-subtle);
}

.voice-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.theme-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.voice-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 40px;
  padding: 0 13px;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.06);
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.theme-option {
  justify-content: center;
  gap: 6px;
  padding: 0 8px;
  font-size: 13px;
}

.voice-option.on {
  background: #eaf4f2;
  color: var(--teal-700);
  font-weight: 600;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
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
  width: 42px;
  height: 24px;
  margin: 0;
  border-radius: var(--radius-pill);
  background: #d5e0e0;
  cursor: pointer;
  transition: background-color var(--t-fast) ease;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3.5px rgba(0, 0, 0, 0.16);
  transition: transform var(--t-base) var(--ease-out);
}

.switch-input:checked {
  background: var(--teal-700);
}

.switch-input:checked::after {
  transform: translateX(18px);
}

/* Account & Hub Action Sheet */
.acc-mask {
  position: fixed;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: acc-fade 160ms ease;
}

.acc-sheet {
  width: min(100%, 600px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: acc-rise 220ms var(--ease-out);
}

.acc-sheet .sheet-sticky-top {
  padding: 10px 16px 4px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.acc-sheet .sheet-grabber {
  margin: 0 auto;
}

.acc-info-card {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 14px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.acc-avatar {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(142deg, #185855, #1e6e68);
  color: #ffffff;
  flex: none;
}

.acc-info-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.acc-info-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.acc-info-copy b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acc-ha-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;
}

.acc-ha-pill:hover {
  text-decoration: none;
  opacity: 0.88;
}

.acc-info-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acc-actions-card {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.acc-brands-card {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  padding: 13px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.acc-brands-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.acc-brands-head b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.acc-brands-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.acc-brand-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.acc-brand-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 999px;
  background: #f3f6f6;
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.acc-brand-chip b {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--teal-700);
  font-variant-numeric: tabular-nums;
}

.acc-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 13px 14px;
  text-align: left;
  text-decoration: none;
  color: inherit;
  transition: background-color 140ms ease;
}

.acc-row:hover {
  text-decoration: none;
}

.acc-row + .acc-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 58px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.acc-row:active:not(:disabled) {
  transform: none;
}

.acc-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.acc-row-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.acc-row.danger .acc-row-copy b {
  color: var(--danger-text);
}

.acc-row-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

@keyframes acc-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes acc-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}

/* Changelog Bottom Sheet */
.cl-mask {
  position: fixed;
  inset: 0;
  z-index: 26;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: acc-fade 160ms ease;
}

.cl-sheet {
  width: min(100%, 600px);
  max-height: 82dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 14px calc(22px + env(safe-area-inset-bottom));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: acc-rise 220ms var(--ease-out);
}

.cl-sheet .sheet-sticky-top {
  margin: 0 -14px;
  padding: 10px 14px 10px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cl-ver-pill {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.cl-card {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 15px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.cl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cl-head-left {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.cl-head-left b {
  font-size: 15.5px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.cl-latest {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 10.5px;
  font-weight: 600;
}

.cl-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.cl-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.cl-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.cl-tag {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 19px;
  margin-top: 1.5px;
  padding: 0 6.5px;
  border-radius: 6px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
}

.cl-tag.new {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.cl-tag.opt {
  background: var(--local-bg);
  color: var(--local-text);
}

.cl-tag.fix {
  background: var(--warn-bg);
  color: var(--warn-text);
}

.cl-text {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink-secondary);
}

.setting-meta.has-issues { color: var(--danger-text); }

/* Home Swipe Area & Directional Transition */
.home-view {
  min-height: calc(100dvh - 170px);
  margin: 0 calc(-1 * var(--shell-x));
  padding: 0 var(--shell-x) 18px;
  overflow-x: clip;
}

.room-stage {
  min-height: 1px;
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
  margin: 0 calc(-1 * var(--shell-x)) 10px;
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
  background: rgba(237, 242, 242, 0.88);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 1px 0 rgba(18, 42, 46, 0.06);
}

.rooms-sticky.stuck::before {
  background: rgba(237, 242, 242, 0.88);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
}

@media (min-width: 964px) {
  .rooms-sticky.stuck {
    border-radius: 0 0 18px 18px;
  }
}

.rooms-nav {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 2px var(--shell-x) 4px;
}

.rooms-sticky.can-left .rooms-nav {
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 22px, #000 100%);
  mask-image: linear-gradient(90deg, transparent 0, #000 22px, #000 100%);
}

.rooms-sticky.can-right .rooms-nav {
  -webkit-mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 22px), transparent 100%);
  mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 22px), transparent 100%);
}

.rooms-sticky.can-left.can-right .rooms-nav {
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0, #000 22px, #000 calc(100% - 22px), transparent 100%);
}

.rooms-nav::-webkit-scrollbar {
  display: none;
}

.room-tab {
  position: relative;
  flex: none;
  padding: 6px 12px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-secondary);
  white-space: nowrap;
  transition: background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.room-tab.selected {
  background: #ffffff;
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.045), 0 2px 8px rgba(18, 42, 46, 0.045);
}

.room-tab:active:not(:disabled) {
  transform: none;
  opacity: 0.7;
}

.scenes-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  padding: 0 2px 12px;
  scrollbar-width: none;
}

.scenes-strip::-webkit-scrollbar {
  display: none;
}

.scene-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.84);
  color: var(--ink-primary);
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(15, 36, 38, 0.05), inset 0 0 0 1px rgba(20, 56, 60, 0.06);
  transition: background-color 180ms ease, color 180ms ease, transform 110ms ease;
}

.scene-pill:active:not(:disabled) {
  transform: scale(0.96);
}

.scene-pill .scene-ico {
  color: var(--teal-600);
  flex: none;
}

.scene-pill.running {
  background: var(--teal-700);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 108, 99, 0.24);
}

.scene-pill.running .scene-ico {
  color: #ffffff;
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
  grid-auto-rows: minmax(62px, auto);
  gap: 10px;
  grid-auto-flow: row;
}

.home-slot {
  min-width: 0;
  grid-row: span 2;
}

.home-slot.wide {
  grid-column: span 2;
}

.home-slot.mini,
.home-slot.compact-wide,
.home-slot.auto-wide {
  grid-row: span 1;
}

@media (min-width: 720px) {
  .home-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    grid-auto-rows: 62px;
  }

  .home-slot.auto-wide {
    grid-row: span 2;
  }
}

.home-slot > :deep(.overview),
.home-slot > :deep(.dcard),
.home-slot > :deep(.lamp),
.home-slot > :deep(.energy-card),
.home-slot > :deep(.weather-card),
.home-slot > :deep(.env-card) {
  width: 100%;
  height: 100%;
}

.home-slot.moving {
  border-radius: 20px;
  outline: 1.5px dashed rgba(0, 0, 0, 0.16);
  outline-offset: -2px;
}

.card-resizing .home-slot:not(.moving) {
  opacity: 0.25;
}

/* Floating Instant-Save Edit Pill */
.edit-dock {
  position: fixed;
  z-index: 9;
  bottom: calc(20px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 24px);
  padding: 6px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 10px 30px rgba(12, 42, 46, 0.12), 0 1px 4px rgba(0, 0, 0, 0.05);
}

.edit-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 42px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
}

.edit-pill-btn:hover:not(:disabled) {
  background: var(--surface-soft);
}

.edit-pill-btn.accent {
  color: var(--teal-700);
  background: var(--teal-50);
}

.edit-pill-btn.danger {
  color: var(--danger-text);
  background: var(--danger-bg);
}

.edit-pill-done {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 42px;
  padding: 0 16px;
  border-radius: var(--radius-pill);
  background: var(--teal-700);
  color: #ffffff;
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
}

/* Floating Centered Symmetric Dock: 栖光 · 居中语音光环 · 我的 */
.bottom-dock {
  position: fixed;
  z-index: 5;
  bottom: calc(20px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
}

.tabbar {
  --side-w: 84px;
  --orb-slot: 58px;
  --pill-w: 14px;
  --pad-x: 8px;
  position: relative;
  display: grid;
  grid-template-columns: var(--side-w) var(--orb-slot) var(--side-w);
  align-items: center;
  padding: 4px var(--pad-x);
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(22px);
  -webkit-backdrop-filter: blur(22px);
  box-shadow:
    inset 0 0 0 1px rgba(18, 42, 46, 0.055),
    0 8px 26px rgba(18, 42, 46, 0.085);
}

.tabbar.no-orb {
  --side-w: 76px;
  --orb-slot: 0px;
  --pad-x: 10px;
  grid-template-columns: var(--side-w) var(--side-w);
}

.tab-slider {
  position: absolute;
  bottom: 5px;
  left: calc(var(--pad-x) + (var(--side-w) - var(--pill-w)) / 2);
  width: var(--pill-w);
  height: 2.5px;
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
  width: 48px;
  height: 48px;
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
  gap: 2.5px;
  height: 48px;
  padding-bottom: 4px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1;
  color: var(--ink-muted);
}

.tab-glyph {
  width: 21px;
  height: 21px;
  display: block;
}

.tab-btn[aria-current] {
  color: var(--teal-800);
  font-weight: 600;
}

.tab-btn:active:not(:disabled) {
  transform: scale(0.95);
}

/* Narrow logical viewports (e.g. HarmonyOS 360–375px scaling): airy gallery framing */
@media (max-width: 385px) {
  .shell {
    padding: calc(6px + env(safe-area-inset-top)) var(--shell-x) calc(96px + env(safe-area-inset-bottom));
  }

  .topbar {
    padding: 2px 2px 9px;
  }

  .brand-logo {
    width: 26px;
    height: 26px;
  }

  .brand-mark strong {
    font-size: 19.5px;
  }

  .brand-pinyin,
  .brand-version {
    font-size: 11px;
  }

  .house-hero {
    margin: 4px 0 10px;
    padding: 13px 14px 11px;
    border-radius: 20px;
  }

  .house-head {
    gap: 11px;
  }

  .house-badge {
    width: 38px;
    height: 38px;
    border-radius: 11px;
  }

  .house-copy h1 {
    font-size: 16.5px;
  }

  .house-meta {
    margin-top: 3px;
    font-size: 11.5px;
  }

  .house-brand-strip {
    margin-top: 10px;
    padding: 7px 4px;
    border-radius: 12px;
  }

  .brand-metric b {
    font-size: 16px;
  }

  .brand-metric small {
    font-size: 10.5px;
  }

  .smart-feature-card {
    gap: 11px;
    padding: 11px 13px;
    border-radius: 18px;
  }

  .smart-feature-icon {
    width: 36px;
    height: 36px;
    border-radius: 11px;
  }

  .smart-feature-copy b {
    font-size: 14.5px;
  }

  .smart-feature-copy small {
    font-size: 11.5px;
  }

  .smart-feature-pill {
    padding: 3.5px 9px;
    font-size: 11.5px;
  }

  .profile-sec-title {
    margin: 13px 0 6px 5px;
    font-size: 12px;
  }

  .settings-card {
    border-radius: 18px;
  }

  .setting-row {
    gap: 11px;
    min-height: 48px;
    padding: 10px 14px;
    font-size: 14px;
  }

  .setting-row + .setting-row::before,
  .panel-collapse + .setting-row::before {
    left: 55px;
    right: 14px;
  }

  .panel-collapse.open + .setting-row::before {
    left: 0;
    right: 0;
  }

  .setting-icon {
    width: 30px;
    height: 30px;
    border-radius: 9px;
  }

  .setting-meta {
    font-size: 12px;
  }

  .rooms-sticky {
    margin-bottom: 8px;
  }

  .rooms-nav {
    gap: 3px;
  }

  .room-tab {
    padding: 5.5px 11px;
    font-size: 13.5px;
  }

  .home-grid {
    grid-auto-rows: minmax(58px, auto);
    gap: 9px;
  }

  .bottom-dock {
    bottom: calc(16px + env(safe-area-inset-bottom));
  }

  .tabbar {
    --side-w: 76px;
    --orb-slot: 54px;
    --pad-x: 6px;
  }

  .tabbar.no-orb {
    --side-w: 70px;
    --pad-x: 8px;
  }

  .tab-btn {
    font-size: 10px;
  }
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
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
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
  margin: 0 auto 10px;
  flex: none;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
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

.lamp-detail-wrap {
  margin-bottom: 12px;
}

.more-entities summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  opacity: 0.78;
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
  justify-content: space-between;
  padding: 2px 4px 6px;
  opacity: 1;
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
