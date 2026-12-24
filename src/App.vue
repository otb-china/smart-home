<script setup lang="ts">
import {ref,computed,watch,nextTick,onMounted,onBeforeUnmount} from 'vue'
import NetworkBadge from './NetworkBadge.vue'
import RoomManager from "./RoomManager.vue"
import {useRooms} from "./rooms"
import Lighting from "./Lighting.vue"
import logo from './assets/qiguang.png'
import {
  Combine, LogOut, ChevronRight, Power, ChevronDown,
  Bot, CloudSun, Sunrise, Sunset, Layers, LampDesk, Refrigerator,
  WashingMachine, Wind, Flame, Fan, AlertTriangle, Info, ExternalLink, RefreshCw
} from 'lucide-vue-next'
import {securePage,hubAddress} from './hub'
import {home,cards,conditions,login,platforms,extras,showPlatform,logout,remember,hasSession,storageWarning,status,registryLoaded,syncOnReturn,syncError,subscriptionWarning,toggle,notice,busy} from './home'

const editing=ref(false)
const address=ref(home)
const addressError=ref('')
const brandsOpen=ref(false)
const tab=ref<'home'|'me'>('home')
let homeScroll=0
function switchTab(next:typeof tab.value){
  if(tab.value===next) return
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
const roomsStuck=ref(false)
function updateRoomsStuck(){
  const s=roomsSentinel.value, b=roomsBar.value
  if(!s || !b || tab.value!=='home' || inLights.value){ roomsStuck.value=false; return }
  roomsStuck.value=b.getBoundingClientRect().top > s.getBoundingClientRect().top + 1
}
function selectRoom(id:string){
  room.value=id
  if(roomsStuck.value && roomsSentinel.value){
    const safeTop=roomsBar.value ? roomsBar.value.getBoundingClientRect().top : 0
    window.scrollTo({top:Math.max(0,roomsSentinel.value.offsetTop - safeTop),behavior:'smooth'})
  }
}
onMounted(()=>window.addEventListener('scroll',updateRoomsStuck,{passive:true}))
onBeforeUnmount(()=>window.removeEventListener('scroll',updateRoomsStuck))
const managing=ref(false)
const haierProfiles = [
  { name:'洗衣机', room:'干区', icon:WashingMachine, fields:['运行状态','剩余时间'] },
  { name:'干衣机', room:'干区', icon:Wind, fields:['运行状态','干燥程序'] },
  { name:'电热水器', room:'客卫', icon:Flame, fields:['当前温度','目标温度'] },
  { name:'吸油烟机', room:'厨房', icon:Fan, fields:['开关机状态','照明状态','工作模式'] },
  { name:'冰箱', room:'厨房', icon:Refrigerator, fields:['冷藏室显示温度','冷冻室显示温度'] }
]
const rawCards=computed(()=>cards.value.map(card=>{
  if(card.brandKey==='ecovacs'){
    const vacuum=card.items.find(i=>i.id.startsWith('vacuum.'))
    const battery=card.items.find(i=>i.battery)
    const highlights=[vacuum?.display,battery && '电量 '+battery.display].filter((v):v is string=>Boolean(v))
    return {...card,icon:Bot,highlights}
  }
  const profile=card.brand==='海尔智家' && haierProfiles.find(p=>card.name.includes(p.name))
  if(!profile) return {...card,icon:card.active ? LampDesk : Layers, highlights:[] as string[]}
  const highlights=profile.fields.flatMap(field=>{
    const matches=card.items.filter(i=>i.name.includes(field))
    const item=matches.find(i=>!['unknown','unavailable'].includes(i.value)) ?? matches[0]
    return item ? [field.replace('室显示温度','')+' '+item.display] : []
  })
  return {...card, icon:profile.icon, highlights, room:card.room==='未分区'?profile.room:card.room}
}))
const {groups,warning,sources,save,assignments,sourceKey}=useRooms(rawCards)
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
const showLighting=computed(()=>!room.value && viewCards.value.some(c=>c.isLamp))
const inLights=ref(false)
watch(showLighting, visible=>{if(!visible) inLights.value=false})
const shown=computed(()=>viewCards.value.filter(c=>room.value ? room.value===c.roomKey : !c.isLamp))
watch(hasSession, active=>{
  editing.value=false
  if(active) return
  managing.value=brandsOpen.value=inLights.value=false
  tab.value='home'
  room.value=''
  homeScroll=0
})
const online=computed(()=>status.value==='已连接')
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
  warning.value && hasSession.value ? warning.value : '',
  storageWarning.value,
  subscriptionWarning.value,
  syncError.value
].filter(Boolean))
function splitChip(text:string){
  const idx=text.indexOf(' ')
  if(idx<0) return {label:'',value:text}
  return {label:text.slice(0,idx),value:text.slice(idx+1)}
}
function choose(event:Event,id:string,current:string) {
  const select=event.target as HTMLSelectElement
  const next=select.value
  select.value=current
  void toggle(id,next)
}
</script>

<template>
<main class="shell">
  <header v-if="!inLights" class="topbar">
    <div class="brand-mark">
      <img class="brand-logo" :src="logo" alt="" width="28" height="28">
      <strong>{{tab==='home'?'栖光':'我的'}}</strong>
    </div>
    <NetworkBadge/>
  </header>

  <div v-if="alerts.length || (notice && !inLights)" class="banners">
    <p v-for="msg in alerts" :key="msg" role="alert" class="banner banner-warn">
      <AlertTriangle :size="16" class="banner-icon"/>
      <span>{{msg}}</span>
    </p>
    <div v-if="notice && !inLights" role="status" class="banner banner-info">
      <Info :size="16" class="banner-icon"/>
      <div class="banner-body">
        <span>{{notice}}</span>
        <a v-if="home && status==='未连接'" class="banner-link" :href="home" target="_blank" rel="noopener noreferrer">
          检查中枢是否可访问 <ExternalLink :size="13"/>
        </a>
      </div>
    </div>
  </div>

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
    <div v-if="status==='未连接' && !inLights" class="reconnect-bar">
      <div class="reconnect-text">
        <b>与中枢连接已断开</b>
        <span>网络恢复后可重新建立实时连接</span>
      </div>
      <button class="btn-primary reconnect-btn" @click="login()"><RefreshCw :size="15"/>重新连接</button>
    </div>

    <!-- Profile / Me tab -->
    <div v-if="tab==='me'" class="me-view">
      <RoomManager v-if="managing" :groups="groups" :sources="sources" @save="save" @back="managing=false"/>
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
          <button class="setting-row" :disabled="!online" :aria-expanded="brandsOpen" @click="brandsOpen=!brandsOpen">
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
                <span v-if="p.builtin" class="status-chip" :class="{readonly:p.id==='ecovacs'}">
                  {{p.id==='ecovacs'?'已接入 · 只读':'已接入'}}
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

          <button class="setting-row" :disabled="!online" @click="managing=true">
            <span class="setting-icon"><Combine :size="19"/></span>
            <span class="setting-title">合并房间</span>
            <span class="setting-meta" v-if="groups.length">{{groups.length}} 组</span>
            <ChevronRight :size="18" class="chevron"/>
          </button>
        </div>

        <button class="signout-card" :disabled="status==='连接中' || status==='退出中'" @click="logout">
          <LogOut :size="18"/>退出登录
        </button>
      </template>
    </div>

    <!-- Home Dashboard tab -->
    <div v-show="tab==='home'" class="home-view">
      <template v-if="!inLights">
        <div ref="roomsSentinel" class="rooms-sentinel" aria-hidden="true"></div>
        <div ref="roomsBar" class="rooms-sticky" :class="{stuck:roomsStuck}">
          <nav class="rooms-nav" aria-label="房间">
            <button
              v-for="[id,name] in rooms"
              :key="id"
              class="room-tab"
              :class="{selected:id===room}"
              @click="selectRoom(id)"
            >{{name}}</button>
          </nav>
        </div>

        <article v-if="online && !room && conditions.length" class="conditions-card" aria-label="天气及下次日出日落">
          <div v-if="weatherView.temp || weatherView.sky" class="weather-main">
            <CloudSun :size="16" class="weather-icon" aria-hidden="true"/>
            <strong v-if="weatherView.temp" class="weather-temp">{{weatherView.temp}}</strong>
            <span v-if="weatherView.sky" class="weather-sky">{{weatherView.sky}}</span>
          </div>
          <div v-if="weatherView.sun.length" class="sun-pills">
            <span v-for="s in weatherView.sun" :key="s.label" class="sun-pill" :class="s.kind">
              <Sunrise v-if="s.kind==='rise'" :size="13" aria-hidden="true"/>
              <Sunset v-else :size="13" aria-hidden="true"/>
              <span>{{s.label}} {{s.time}}</span>
            </span>
          </div>
        </article>

        <article v-if="online && registryLoaded && !shown.length && !showLighting && !syncError" class="empty-state">
          <span class="empty-badge"><Layers :size="30"/></span>
          <h3>暂未找到设备</h3>
          <p>请前往品牌管理确认已勾选需要展示的设备集成。</p>
          <button class="btn-primary" @click="switchTab('me'); brandsOpen=true">前往品牌管理</button>
        </article>
      </template>

      <Lighting v-if="showLighting" v-model:opened="inLights" :cards="viewCards" :rooms="rooms"/>

      <div v-if="!inLights && shown.length" class="device-grid">
        <details v-for="c in shown" :key="c.id" class="device-card" :class="{active:c.active}">
          <summary class="device-summary">
            <div class="device-top">
              <span class="device-icon" :class="{active:c.active}">
                <component :is="c.icon" :size="21" :stroke-width="1.9"/>
              </span>
              <div class="device-meta">
                <h3>{{c.name}}</h3>
                <small>{{c.room}} · {{c.brand}}</small>
              </div>
              <span v-if="c.active" class="active-dot" aria-hidden="true"></span>
              <span class="expand-btn" aria-hidden="true"><ChevronDown :size="17"/></span>
            </div>

            <div v-if="c.highlights.length" class="highlight-chips">
              <span v-for="hl in c.highlights" :key="hl" class="hl-chip">
                <template v-if="splitChip(hl).label">
                  <em class="hl-k">{{splitChip(hl).label}}</em>
                  <b class="hl-v">{{splitChip(hl).value}}</b>
                </template>
                <b v-else class="hl-v">{{hl}}</b>
              </span>
            </div>
            <div v-else class="device-foot">
              <span class="state-pill" :class="{on:c.active}">
                {{c.items.find(i=>i.toggle)?.display || c.items[0]?.display || '—'}}
              </span>
              <span class="item-count">{{c.items.length}} 项</span>
            </div>
          </summary>

          <div class="entity-list">
            <div class="entity-row" v-for="i in c.items" :key="i.id">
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
      </div>
    </div>

    <!-- Floating Mi-Home style Tabbar -->
    <nav v-if="!managing && !inLights" class="tabbar" :data-tab="tab" aria-label="主导航">
      <span class="tab-slider" aria-hidden="true"></span>
      <button class="tab-btn" :aria-current="tab==='home'?'page':undefined" @click="switchTab('home')">
        <svg class="tab-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M10.7 3.5a2.2 2.2 0 0 1 2.6 0l6.4 5c.72.56 1.15 1.42 1.15 2.34V18a2.8 2.8 0 0 1-2.8 2.8H5.95A2.8 2.8 0 0 1 3.15 18v-7.16c0-.92.43-1.78 1.15-2.34l6.4-5Z" fill="currentColor"/>
          <circle cx="12" cy="14" r="2.7" :fill="tab==='home' ? '#f5a623' : '#ffffff'"/>
        </svg>
        <span>栖光</span>
      </button>
      <button class="tab-btn" :aria-current="tab==='me'?'page':undefined" @click="switchTab('me')">
        <svg class="tab-glyph" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.1" fill="currentColor"/>
          <path d="M8.6 13.5c.95 1.55 2.15 2.3 3.4 2.3s2.45-.75 3.4-2.3" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round"/>
        </svg>
        <span>我的</span>
      </button>
    </nav>
  </template>
</main>
</template>

<style scoped>
.shell {
  margin: 0 auto;
  max-width: 940px;
  padding: calc(12px + env(safe-area-inset-top)) 12px calc(94px + env(safe-area-inset-bottom));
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
  gap: 9px;
  min-width: 0;
}

.brand-logo {
  display: block;
  width: 28px;
  height: 28px;
  flex: none;
}

.brand-mark strong {
  font-size: 21px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink-primary);
}

/* Banners */
.banners {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 4px 0 10px;
}

.banner {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 0;
  padding: 11px 14px;
  border-radius: 16px;
  font-size: 13.5px;
  line-height: 1.5;
  box-shadow: var(--shadow-xs);
}

.banner-icon {
  flex: none;
  margin-top: 2px;
}

.banner-warn {
  background: var(--warn-bg);
  color: var(--warn-text);
  border: 1px solid rgba(217, 119, 6, 0.22);
}

.banner-info {
  background: var(--surface-glass-strong);
  color: var(--teal-800);
  border: 1px solid rgba(20, 110, 99, 0.16);
}

.banner-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-width: 0;
}

.banner-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
  color: var(--teal-700);
}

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
  border-radius: var(--radius-lg);
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.setting-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 16px 18px;
  text-align: left;
  color: var(--ink-primary);
  font-size: 15px;
  font-weight: 600;
}

.setting-row + .setting-row,
.brands-panel + .setting-row {
  border-top: 1px solid var(--border-subtle);
}

.setting-row:hover:not(:disabled) {
  background: var(--surface-soft);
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

.setting-title {
  flex: 1;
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

/* Modern toggle switch */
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

/* Rooms Sticky Bar & Horizontal Pills */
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
  background: rgba(242, 246, 245, 0.86);
  backdrop-filter: blur(20px) saturate(160%);
  -webkit-backdrop-filter: blur(20px) saturate(160%);
  box-shadow: 0 1px 0 rgba(14, 59, 64, 0.06), 0 6px 18px rgba(10, 44, 48, 0.05);
}

.rooms-sticky.stuck::before {
  background: rgba(242, 246, 245, 0.86);
  backdrop-filter: blur(20px) saturate(160%);
  -webkit-backdrop-filter: blur(20px) saturate(160%);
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

/* Weather & Sun Conditions Strip */
.conditions-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding: 9px 12px;
  margin-bottom: 10px;
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.weather-main {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.weather-icon {
  color: var(--teal-700);
  flex: none;
}

.weather-temp {
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.weather-sky {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-secondary);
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
  font-size: 12px;
  font-weight: 500;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  white-space: nowrap;
}

.sun-pill.rise {
  background: var(--amber-50);
  color: #b4690e;
}

.sun-pill.set {
  background: #fff2eb;
  color: #b8562b;
}

/* Empty state */
.empty-state {
  text-align: center;
  padding: 46px 24px;
  margin-bottom: 14px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  border: 1px solid var(--border-subtle);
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

/* Device Cards Grid */
.device-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 285px), 1fr));
  gap: 10px;
  align-items: start;
}

.device-card {
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  transition: box-shadow var(--t-base) var(--ease-out);
}

.device-card.active {
  box-shadow: 0 4px 18px rgba(17, 94, 89, 0.08);
}

.device-card[open] {
  box-shadow: var(--shadow-md);
}

.device-summary {
  list-style: none;
  cursor: pointer;
  padding: 13px 14px;
}

.device-summary::-webkit-details-marker {
  display: none;
}

.device-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.device-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 14px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
  transition: background-color var(--t-base) ease, color var(--t-base) ease, box-shadow var(--t-base) ease;
}

.device-icon.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-500));
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(24, 134, 118, 0.28);
}

.device-meta {
  flex: 1;
  min-width: 0;
}

.device-meta h3 {
  margin: 0;
  font-size: 15.5px;
  font-weight: 700;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.device-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.active-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--teal-500);
  box-shadow: 0 0 0 3px rgba(29, 161, 139, 0.18);
  flex: none;
}

.expand-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-muted);
  flex: none;
  transition: transform var(--t-base) var(--ease-out), background-color var(--t-fast) ease, color var(--t-fast) ease;
}

.device-card[open] .expand-btn {
  transform: rotate(180deg);
  background: var(--teal-100);
  color: var(--teal-700);
}

/* Highlights & Footer pills */
.highlight-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.hl-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 10px;
  background: var(--surface-soft);
  font-size: 12.5px;
  line-height: 1.3;
}

.hl-k {
  font-style: normal;
  color: var(--ink-muted);
}

.hl-v {
  font-weight: 600;
  color: var(--ink-primary);
}

.device-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
}

.state-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
  max-width: 72%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.state-pill.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.item-count {
  font-size: 12px;
  color: var(--ink-muted);
  white-space: nowrap;
}

/* Expanded Entities List */
.entity-list {
  margin: 0 10px 10px;
  padding: 4px 11px;
  border-radius: 14px;
  background: var(--surface-soft);
  border: 1px solid var(--border-subtle);
}

.entity-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 0;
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

/* Floating Mi-Home Style Bottom Tabbar */
.tabbar {
  position: fixed;
  z-index: 5;
  bottom: calc(14px + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  display: grid;
  grid-template-columns: 1fr 1fr;
  width: 196px;
  padding: 4px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.09), 0 1px 4px rgba(0, 0, 0, 0.04);
}

.tab-slider {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc(50% - 4px);
  border-radius: var(--radius-pill);
  background: #eff1f3;
  transition: transform 260ms cubic-bezier(0.32, 0.72, 0, 1);
  pointer-events: none;
}

.tabbar[data-tab="me"] .tab-slider {
  transform: translateX(100%);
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
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  color: #555960;
}

.tab-glyph {
  width: 22px;
  height: 22px;
  display: block;
}

.tab-btn[aria-current] {
  color: #16181a;
  font-weight: 600;
}

.tab-btn:active:not(:disabled) {
  transform: scale(0.95);
}
</style>
