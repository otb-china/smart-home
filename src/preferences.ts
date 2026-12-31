import {computed, ref, shallowRef, reactive} from 'vue'
import {getUser, type Connection} from 'home-assistant-js-websocket'
import {home} from './hub'
import type {Group,Source} from './rooms'

export type Size='wide'|'square'|'mini'
export type VacuumRoomMeta={x?:number,y?:number,name?:string,poly?:number[],ar?:number}
export type VacuumMaps=Record<string,Record<string,VacuumRoomMeta>>
type Layout={reminder?:import('./reminders').ReminderSettings,alerts?:import('./alertThresholds').AlertThresholds,sizes:Record<string,Size>,order:string[],homeSizes?:Record<string,Size>,homeOrder?:string[],hidden?:string[],pinned?:string[],theme?:'dark'|'light',voiceOrb?:boolean,ttsEnabled?:boolean,ttsVoice?:string,meterAliases?:Record<string,string>,plugLinks?:Record<string,string>}
type Lamps={sizes:Record<string,Size>,order:string[],rooms:Record<string,string>,custom:Record<string,string>}
type Values={cards:Layout,lamps:Lamps,rooms:Group[]|null,platforms:string[],vacuum:VacuumMaps}
type Section=keyof Values
const legacy:Partial<Record<Section,string>>={
  cards:'card-layout:v1', lamps:'lamp-layout:v2', rooms:'rooms:v1', platforms:'platforms:v1'
}
const sections:Section[]=['cards','lamps','rooms','platforms','vacuum']
const suffix=location.pathname+':'+home.replace(/\/$/,'')
const ownerKey='smart-home:migrated:v1:'+suffix
const lastUserKey='smart-home:last-user:v1:'+suffix
const remoteKey=(section:Section)=>'qiguang_v1_'+section
const defaults=():Values=>({cards:{sizes:{},order:[]},lamps:{sizes:{},order:[],rooms:{},custom:{}},rooms:null,platforms:[],vacuum:{}})
const values=ref<Values>(defaults())
export const savedRooms=computed(()=>values.value.rooms)
export const extras=computed(()=>values.value.platforms)
export const savedVacuumMaps=computed(()=>values.value.vacuum)
export const savedMeterAliases=computed<Record<string,string>>(()=>values.value.cards.meterAliases ?? {})
export const savedPlugLinks=computed<Record<string,string>>(()=>values.value.cards.plugLinks ?? {})
export const syncLabel=ref('等待连接')
export const vacuumPrefsReady=ref(false)
const syncWarning=ref('')
export const accountName=ref('')
export const timerOwner=ref('')
const cacheFailed=ref(false)
export const preferenceWarning=computed(()=>syncWarning.value || (cacheFailed.value?'无法使用浏览器缓存，未同步的修改可能丢失。':''))

function valid(k:Section,data:unknown):boolean{
  const record=(v:unknown)=>!!v && typeof v==='object' && !Array.isArray(v)
  if(k==='platforms') return Array.isArray(data) && data.every(id=>typeof id==='string')
  if(k==='rooms') return Array.isArray(data) && data.every(g=>typeof g?.name==='string' &&
    Array.isArray(g.members) && g.members.length>=2 && g.members.every((m:Source)=>
      typeof m?.key==='string' && typeof m.name==='string' && typeof m.brand==='string'))
  if(k==='vacuum') {
    if(!record(data)) return false
    const pct=(n:unknown)=>n===undefined || (typeof n==='number' && Number.isFinite(n) && n>=0 && n<=100)
    const validPoly=(p:unknown)=>p===undefined || (Array.isArray(p) && p.length>=6 && p.length<=80 && p.length%2===0 &&
      p.every(n=>typeof n==='number' && Number.isFinite(n) && n>=0 && n<=100))
    const validAr=(a:unknown)=>a===undefined || (typeof a==='number' && Number.isFinite(a) && a>=0.3 && a<=3)
    return Object.entries(data as Record<string,unknown>).every(([mapKey,rooms])=>
      !!mapKey && record(rooms) && Object.entries(rooms as Record<string,unknown>).every(([roomId,meta])=>{
        if(!roomId || !record(meta)) return false
        const m=meta as VacuumRoomMeta
        return pct(m.x) && pct(m.y) &&
          (m.name===undefined || (typeof m.name==='string' && m.name.length<=24)) &&
          validPoly(m.poly) && validAr(m.ar)
      }))
  }
  if(!record(data)) return false
  const d=data as Layout & Lamps
  const id=(s:unknown)=>typeof s==='string' && !!s && (k==='cards'||s.startsWith('light.')||s.startsWith('switch.'))
  const validSizes=(obj:unknown)=>record(obj) && Object.entries(obj as Record<string,unknown>).every(([key,v])=>id(key) && ['wide','square','mini'].includes(v as string))
  const validIds=(arr:unknown)=>Array.isArray(arr) && arr.every(id)
  const validAliases=(obj:unknown)=>record(obj) && Object.entries(obj as Record<string,unknown>).every(([key,v])=>typeof key==='string' && !!key && typeof v==='string' && v.length<=24)
  const validPlugLinks=(obj:unknown)=>record(obj) && Object.entries(obj as Record<string,unknown>).every(([key,v])=>typeof key==='string' && !!key && typeof v==='string' && !!v && key!==v)
  const validTtsVoice=(v:unknown)=>typeof v==='string' && ['claire','diana','anna','bella','charles','alex','david','benjamin','system'].includes(v)
  const validAlerts=(v:unknown)=>{
    if(!record(v)) return false
    const t=v as Record<string,unknown>
    const pct=(n:unknown,min=1)=>typeof n==='number' && Number.isInteger(n) && n>=min && n<=50
    return pct(t.lithium) && pct(t.dry) && pct(t.supply,0)
  }
  return validIds(d.order) && validSizes(d.sizes) &&
    (k==='cards'
      ? ((d.homeSizes===undefined || validSizes(d.homeSizes)) &&
         (d.homeOrder===undefined || validIds(d.homeOrder)) &&
         (d.hidden===undefined || validIds(d.hidden)) &&
         (d.pinned===undefined || validIds(d.pinned)) &&
         (d.theme===undefined || d.theme==='light' || d.theme==='dark') &&
         (d.voiceOrb===undefined || typeof d.voiceOrb==='boolean') &&
         (d.ttsEnabled===undefined || typeof d.ttsEnabled==='boolean') &&
         (d.ttsVoice===undefined || validTtsVoice(d.ttsVoice)) &&
         (d.alerts===undefined || validAlerts(d.alerts)) &&
         (d.meterAliases===undefined || validAliases(d.meterAliases)) &&
         (d.plugLinks===undefined || validPlugLinks(d.plugLinks)))
      : (record(d.rooms) && record(d.custom) &&
        Object.entries(d.rooms).every(([key,v])=>id(key) && typeof v==='string') &&
        Object.entries(d.custom).every(([key,v])=>key.startsWith('custom:') && typeof v==='string')))
}
function read(key:string){
  try {return JSON.parse(localStorage.getItem(key) ?? 'null')}
  catch {return null}
}
function oldValue(k:Section){
  const legacyKey=legacy[k]
  if(!legacyKey) return null
  const raw=read('smart-home:'+legacyKey+':'+suffix)
  if(raw!==null || k!=='lamps') return raw
  const old=read('smart-home:lamp-sizes:v1:'+suffix)
  if(!old) return null
  const layout=defaults().lamps
  for(const [id,v] of Object.entries(old))
    if(id.startsWith('light.') && typeof v==='boolean') layout.sizes[id]=v?'wide':'square'
  return layout
}

type Session={c:Connection,cache:string,dirty:Set<Section>,migrate:Set<Section>,
  ready:Set<Section>,writing:Set<Section>,failed:Set<Section>,version:Record<Section,number>}
let session:Session|undefined
let current:Connection|undefined
let authAttempts=0
let sectionRetries=0
let retry:number|undefined
let fallbackTimer:number|undefined
let inFlight:{c:Connection,socket:unknown,promise:Promise<boolean>}|undefined

function withTimeout<T>(promise:Promise<T>,ms:number):Promise<T>{
  let timer:number|undefined
  return Promise.race([
    promise,
    new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(new Error('pref_timeout')),ms)})
  ]).finally(()=>window.clearTimeout(timer))
}

function cache(s:Session,k:Section){
  try{
    localStorage.setItem(s.cache+k,JSON.stringify({value:values.value[k],pending:s.dirty.has(k)}))
  }catch{cacheFailed.value=true}
}
function report(s:Session){
  if(session!==s) return
  vacuumPrefsReady.value=s.ready.has('vacuum')
  if(!s.failed.size){
    sectionRetries=0
    window.clearTimeout(retry)
    retry=undefined
    syncLabel.value=s.ready.size<sections.length || s.dirty.size?'同步中':'已同步'
    syncWarning.value=''
    return
  }
  if(!s.c.connected){
    syncLabel.value='同步中'
    return
  }
  syncLabel.value='等待重试'
  syncWarning.value='个性化设置同步失败，将自动重试。'
  if(retry===undefined){
    const delays=[6000,12000,20000,30000]
    const delay=delays[Math.min(sectionRetries++,delays.length-1)]!
    retry=window.setTimeout(()=>{
      retry=undefined
      void refreshPreferences(s.c)
    },delay)
  }
}
async function flush(s:Session,k:Section){
  if(session!==s || !s.ready.has(k) || s.writing.has(k) || !s.dirty.has(k)) return
  s.writing.add(k)
  try{
    while(session===s && s.dirty.has(k)){
      const snapshot=JSON.stringify(values.value[k])
      await withTimeout(
        s.c.sendMessagePromise({type:'frontend/set_user_data',key:remoteKey(k),value:JSON.parse(snapshot)}),
        12000
      )
      if(session!==s) return
      s.failed.delete(k)
      if(snapshot===JSON.stringify(values.value[k])){
        s.version[k]++
        s.dirty.delete(k)
        cache(s,k)
      }
    }
  }catch{ s.failed.add(k) }
  finally{ s.writing.delete(k); report(s) }
}

export function savePreference<K extends Section>(k:K,value:Values[K]){
  const s=session
  if(!s || !valid(k,value)){
    syncWarning.value='个性化设置未保存，请等待账号同步后重试。'
    return
  }
  values.value[k]=value
  s.version[k]++
  s.migrate.delete(k)
  s.dirty.add(k)
  cache(s,k)
  report(s)
  void flush(s,k)
}

function receive(s:Session,k:Section,data:unknown){
  if(session!==s) return
  s.version[k]++
  if(data!==null && !valid(k,data)){
    s.ready.delete(k)
    s.failed.add(k)
    report(s)
    return
  }
  s.ready.add(k)
  s.failed.delete(k)
  if(!s.dirty.has(k)){
    if(data===null && s.migrate.has(k)){
      s.dirty.add(k)
    }else{
      const next=data ?? defaults()[k]
      if(JSON.stringify(values.value[k])!==JSON.stringify(next)) Object.assign(values.value,{[k]:next})
    }
    s.migrate.delete(k)
    cache(s,k)
  }
  report(s)
  void flush(s,k)
}

async function pull(s:Session,k:Section){
  const version=s.version[k]
  try{
    const result=await withTimeout(
      s.c.sendMessagePromise<{value:unknown}>({type:'frontend/get_user_data',key:remoteKey(k)}),
      12000
    )
    if(version===s.version[k] || !s.ready.has(k)) receive(s,k,result.value)
  }catch{if(version===s.version[k]){s.failed.add(k);report(s)}}
}

export async function refreshPreferences(c:Connection):Promise<boolean>{
  if(c!==current) return false
  window.clearTimeout(retry)
  retry=undefined
  if(!session) return connectPreferences(c)
  const s=session
  if(s.failed.size) syncWarning.value=''
  await Promise.all(sections.map(k=>pull(s,k)))
  return session===s && !s.failed.size
}
export function preloadCachedPreferences(){
  if(session) return
  const last=read(lastUserKey)
  if(!last || typeof last.id!=='string' || !last.id) return
  const prefix='smart-home:account:v1:'+home+':'+last.id+':'
  const next=defaults()
  let hit=false
  for(const k of sections){
    const cached=read(prefix+k)
    if(valid(k,cached?.value)){
      Object.assign(next,{[k]:cached.value})
      hit=true
    }
  }
  if(hit) values.value=next
  if(typeof last.name==='string' && last.name) accountName.value=last.name
}

export function clearPreferences(forgetUser=false){
  current=session=undefined
  authAttempts=0
  sectionRetries=0
  inFlight=undefined
  window.clearTimeout(retry)
  retry=undefined
  window.clearTimeout(fallbackTimer)
  fallbackTimer=undefined
  values.value=defaults()
  vacuumPrefsReady.value=false
  timerOwner.value=''
  accountName.value=syncWarning.value=''
  cacheFailed.value=false
  syncLabel.value='等待连接'
  if(forgetUser){
    try{ localStorage.removeItem(lastUserKey) }catch{}
  }
}

export function connectPreferences(c:Connection):Promise<boolean>{
  if(session?.c===c) return Promise.resolve(true)
  if(inFlight && inFlight.c===c && inFlight.socket===c.socket) return inFlight.promise
  current=c
  window.clearTimeout(retry)
  retry=undefined
  syncLabel.value='同步中'
  syncWarning.value=''
  const socket=c.socket
  const entry:{c:Connection,socket:unknown,promise:Promise<boolean>}={c,socket,promise:Promise.resolve(false)}
  entry.promise=(async()=>{
    try{
      const user=await withTimeout(getUser(c),10000)
      if(current!==c) return false
      if(!user?.id) throw new Error('missing_user_id')
      authAttempts=0
      window.clearTimeout(retry)
      retry=undefined
      syncWarning.value=''
      accountName.value=user.name || 'HA 用户'
      try{
        localStorage.setItem(lastUserKey,JSON.stringify({id:user.id,name:accountName.value}))
      }catch{}
      const s:Session={c,cache:'smart-home:account:v1:'+home+':'+user.id+':',
        dirty:new Set(),migrate:new Set(),writing:new Set(),ready:new Set(),failed:new Set(),
        version:{cards:0,lamps:0,rooms:0,platforms:0,vacuum:0}}
      session=s
      timerOwner.value=s.cache+'voiceTimer'
      let migrate=false
      try{
        if(!localStorage.getItem(ownerKey)) localStorage.setItem(ownerKey,user.id)
        migrate=localStorage.getItem(ownerKey)===user.id
      }catch{cacheFailed.value=true}
      for(const k of sections){
        const cached=read(s.cache+k)
        if(valid(k,cached?.value)){
          Object.assign(values.value,{[k]:cached.value})
          if(cached.pending===true) s.dirty.add(k)
        }else if(migrate && !cached){
          const old=oldValue(k)
          if(valid(k,old)){
            Object.assign(values.value,{[k]:old})
            s.migrate.add(k)
          }
        }
        // HA sends an initial value on subscription. Older versions can still use get/set.
        void c.subscribeMessage<{value:unknown}>(msg=>receive(s,k,msg.value),
          {type:'frontend/subscribe_user_data',key:remoteKey(k)}).catch(()=>{
            if(session===s) void pull(s,k)
          })
      }
      // Safety net: if any initial subscription stalls on a remote tunnel, fall back to direct pull.
      window.clearTimeout(fallbackTimer)
      fallbackTimer=window.setTimeout(()=>{
        fallbackTimer=undefined
        if(session!==s || !c.connected) return
        for(const k of sections){
          if(!s.ready.has(k) && !s.failed.has(k)) void pull(s,k)
        }
      },8000)
      return true
    }catch{
      if(current!==c) return false
      authAttempts++
      if(!c.connected){
        // Socket is reconnecting; `ready` will trigger refreshPreferences immediately.
        syncLabel.value='同步中'
        retry=window.setTimeout(()=>{retry=undefined;void refreshPreferences(c)},6000)
        return false
      }
      const delays=[2500,6000,12000,20000,30000]
      const delay=delays[Math.min(authAttempts-1,delays.length-1)]!
      if(authAttempts===1){
        syncLabel.value='同步中'
        syncWarning.value=''
      }else{
        syncLabel.value='等待重试'
        syncWarning.value='暂未获取到账号信息，将自动重试，也可点击右上角手动同步。'
      }
      retry=window.setTimeout(()=>{retry=undefined;void refreshPreferences(c)},delay)
      return false
    }finally{
      if(inFlight===entry) inFlight=undefined
    }
  })()
  inFlight=entry
  return entry.promise
}

// Edits stay private until the user taps Done. Cancel reveals the latest synced layout.
export function useLayout<K extends 'cards'|'lamps'>(k:K){
  const draft=shallowRef<Values[K]>()
  const layout=computed(()=>draft.value ?? values.value[k])
  let initial=''
  function begin(){
    if(!session) return false
    initial=JSON.stringify(values.value[k])
    draft.value=reactive(JSON.parse(initial))
    return true
  }
  function finish(save:boolean){
    if(save && draft.value && JSON.stringify(draft.value)!==initial) savePreference(k,draft.value)
    draft.value=undefined
  }
  function patch(updater:(next:Values[K])=>void){
    if(!session) return false
    const next=JSON.parse(JSON.stringify(values.value[k])) as Values[K]
    updater(next)
    if(JSON.stringify(next)!==JSON.stringify(values.value[k])) savePreference(k,next)
    return true
  }
  return {layout,begin,finish,patch}
}

export function saveVacuumMap(mapKey:string, rooms:Record<string,VacuumRoomMeta>){
  if(!mapKey) return false
  const next:VacuumMaps={...values.value.vacuum}
  if(Object.keys(rooms).length) next[mapKey]=rooms
  else delete next[mapKey]
  savePreference('vacuum',next)
  return true
}

export function saveMeterAlias(meterId:string, alias:string){
  if(!session || !meterId) return false
  const clean=alias.trim().slice(0,24)
  const next=JSON.parse(JSON.stringify(values.value.cards)) as Layout
  const aliases={...(next.meterAliases ?? {})}
  if(clean) aliases[meterId]=clean
  else delete aliases[meterId]
  if(Object.keys(aliases).length) next.meterAliases=aliases
  else delete next.meterAliases
  if(JSON.stringify(next)!==JSON.stringify(values.value.cards)) savePreference('cards',next)
  return true
}

export function savePlugLink(plugId:string, targetId:string){
  if(!session || !plugId || plugId===targetId) return false
  const next=JSON.parse(JSON.stringify(values.value.cards)) as Layout
  const links={...(next.plugLinks ?? {})}
  if(targetId){
    for(const [k,v] of Object.entries(links)) if(v===targetId) delete links[k]
    links[plugId]=targetId
    if(next.pinned?.includes(plugId)){
      const rest=next.pinned.filter(id=>id!==plugId)
      if(rest.length) next.pinned=rest
      else delete next.pinned
    }
  }else{
    delete links[plugId]
  }
  if(Object.keys(links).length) next.plugLinks=links
  else delete next.plugLinks
  if(JSON.stringify(next)!==JSON.stringify(values.value.cards)) savePreference('cards',next)
  return true
}
