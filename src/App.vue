<script setup lang="ts">
import {ref,computed,watch,nextTick} from 'vue'
import NetworkBadge from './NetworkBadge.vue'
import RoomManager from "./RoomManager.vue"
import {useRooms} from "./rooms"
import Lighting from "./Lighting.vue"
import logo from './assets/qiguang.png'
import {Combine, House, UserRound, LogOut, ChevronRight, Power, ChevronDown, Bot, CloudSun, Layers, LampDesk, Refrigerator, WashingMachine, Wind, Flame, Fan} from 'lucide-vue-next'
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
  nextTick(()=>window.scrollTo(0,next==='home'?homeScroll:0))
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
    const highlights=[vacuum?.display,battery && '电量 '+battery.display].filter(Boolean)
    return {...card,icon:Bot,highlights}
  }
  const profile=card.brand==='海尔智家' && haierProfiles.find(p=>card.name.includes(p.name))
  if(!profile) return {...card,icon:card.active ? LampDesk : Layers, highlights:[]}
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
function choose(event:Event,id:string,current:string) {
  const select=event.target as HTMLSelectElement
  const next=select.value
  select.value=current
  void toggle(id,next)
}
</script>
<template>
<main>
  <header v-if="!inLights"><strong><img :src="logo" alt="" width="36" height="36">{{tab==='home'?'栖光':'我的'}}</strong><NetworkBadge/></header>
  <p role="alert" v-if="warning && hasSession">{{warning}}</p>
  <p v-if="storageWarning" role="alert">{{storageWarning}}</p>
  <p v-if="subscriptionWarning" role="alert">{{subscriptionWarning}}</p>
  <p v-if="syncError" role="alert">{{syncError}}</p>
  <p role="status" v-if="notice && !inLights">{{notice}}</p>
  <p v-if="home && status==='未连接' && notice"><a :href="home" target="_blank" rel="noopener noreferrer">检查中枢是否可访问 ↗</a></p>
  <section v-if="!hasSession">
    <div class="art"><img :src="logo" alt="" width="108" height="108"></div>
    <small>HOME ASSISTANT</small>
    <h1>连接家庭中枢</h1>
    <p>{{home || '登录 Home Assistant，查看和控制家里的设备'}}</p>
    <label v-if="home && !editing && status==='未连接'"><input v-model="remember" type="checkbox"> 记住此设备（仅限个人设备）</label>
    <form v-if="editing" @submit.prevent="submitAddress">
      <label for="hub">Home Assistant 中枢地址</label>
      <input id="hub" v-model="address" inputmode="url" autocapitalize="none" autocomplete="off" spellcheck="false"
        :placeholder="securePage?'https://ha.example.com':'http://homeassistant.local:8123'" @input="addressError=''">
      <p>只填写自己信任的 HA 地址。{{securePage?'本站需要手机可访问的 HTTPS 地址，支持 WSS，并允许本站跨域访问。':'请先确认手机能直接打开该地址。'}}</p>
      <p v-if="addressError" role="alert">{{addressError}}</p>
      <label><input v-model="remember" type="checkbox"> 记住此设备（仅限个人设备）</label>
      <div class="actions">
        <button :disabled="status!=='未连接'">{{status==='未连接'?'前往授权':status}}</button>
        <button type="button" :disabled="status!=='未连接'" @click="editing=false">取消</button>
      </div>
    </form>
    <div v-else class="actions">
      <button :disabled="status!=='未连接'" @click="home ? login() : editing=true">{{status==='未连接' ? '连接 Home Assistant' : status}}</button>
      <button v-if="home && status==='未连接'" @click="editing=true">修改地址</button>
    </div>
  </section>
  <template v-else>
    <button v-if="status==='未连接'" class="selected" @click="login()">重新连接</button>
    <div v-if="tab==='me'">
      <RoomManager v-if="managing" :groups="groups" :sources="sources" @save="save" @back="managing=false"/>
      <template v-else>
        <section class="house">
          <div class="art"><img :src="logo" alt="" width="96" height="96"></div>
          <small>HOME ASSISTANT</small>
          <h1>我的家</h1>
          <p class="counts">
            <span v-for="p in brandCounts" :key="p.id">{{p.name}} {{p.count}} 台</span>
            <span v-if="!brandCounts.length">{{registryLoaded?'暂无设备':status}}</span>
          </p>
        </section>
        <div class="settings">
          <button :disabled="!online" :aria-expanded="brandsOpen" @click="brandsOpen=!brandsOpen">
            <Layers :size="20"/>品牌管理<ChevronDown :size="18" :class="{expanded:brandsOpen}"/>
          </button>
          <article v-if="online && brandsOpen" class="brands">
            <a :href="home+'/config/integrations'" target="_blank" rel="noopener noreferrer">在 HA 添加集成 ↗</a>
            <p>在 HA 添加设备后，返回这里会自动刷新。勾选新品牌即可在首页只读查看。</p>
            <label class="line item" v-for="p in platforms" :key="p.id">
              <span>{{p.name}} · {{p.count}} 台</span>
              <span v-if="p.builtin">{{p.id==='ecovacs'?'已接入 · 只读':'已接入'}}</span>
              <input v-else type="checkbox" :checked="extras.includes(p.id)" @change="showPlatform(p.id, !extras.includes(p.id))">
            </label>
          </article>
          <button :disabled="!online" @click="managing=true"><Combine :size="20"/>合并房间<ChevronRight :size="18"/></button>
        </div>
        <button class="signout" :disabled="status==='连接中' || status==='退出中'" @click="logout"><LogOut :size="18"/>退出登录</button>
      </template>
    </div>
    <div v-show="tab==='home'">
      <template v-if="!inLights">
        <nav class="rooms" aria-label="房间"><button v-for="[id,name] in rooms" :key="id" :class="{selected:id===room}" @click="room=id">{{name}}</button></nav>
        <article v-if="online && !room && conditions.length" class="conditions" aria-label="天气及下次日出日落">
          <CloudSun :size="19" aria-hidden="true"/>
          <span v-for="part in conditions" :key="part">{{part}}</span>
        </article>
        <article v-if="online && registryLoaded && !shown.length && !showLighting && !syncError">
          <Layers :size="34"/>
          <h3>暂未找到设备</h3>
          <button class="selected" @click="switchTab('me'); brandsOpen=true">前往品牌管理</button>
        </article>
      </template>
      <Lighting v-if="showLighting" v-model:opened="inLights" :cards="viewCards" :rooms="rooms"/>
      <div v-if="!inLights" class="grid">
        <details v-for="c in shown" :key="c.id">
          <summary>
            <div class="line"><component :is="c.icon" :color="c.active ? '#00876b' : undefined"/><ChevronDown :size="18"/></div>
            <h3>{{c.name}}</h3>
            <small>{{c.room}} · {{c.brand}}</small>
            <p v-if="c.highlights.length">{{c.highlights.join(' · ')}}</p>
            <p v-else>{{c.items.find(i=>i.toggle)?.display || c.items[0]?.display}} · {{c.items.length}} 项</p>
          </summary>
          <div class="line item" v-for="i in c.items" :key="i.id">
            <span>{{i.name}}</span>
            <b v-if="i.toggle">{{i.display}}</b>
            <button v-if="i.toggle" :class="{selected:i.value==='on'}" :disabled="!online || (i.id.startsWith('light.') ? i.powerBusy : !!busy)" @click="toggle(i.id)"><Power :size="15"/>{{i.value==='on'?'关闭':'开启'}}</button>
            <select v-else-if="i.choices.length" :aria-label="i.name" :disabled="!!busy||!online"
              :value="i.value" @change="choose($event,i.id,i.value)">
              <option v-if="!i.choices.includes(i.value)" disabled :value="i.value">{{i.display}}</option>
              <option v-for="choice in i.choices" :key="choice" :value="choice">{{choice}}</option>
            </select>
            <b v-else>{{i.display}}</b>
          </div>
        </details>
      </div>
    </div>
    <nav v-if="!managing && !inLights" class="tabbar" aria-label="主导航">
      <button :aria-current="tab==='home'?'page':undefined" @click="switchTab('home')"><House :size="22"/>栖光</button>
      <button :aria-current="tab==='me'?'page':undefined" @click="switchTab('me')"><UserRound :size="22"/>我的</button>
    </nav>
  </template>
</main>
</template>
<style>
*{box-sizing:border-box}
html,body,nav{scrollbar-width:none}
html::-webkit-scrollbar,body::-webkit-scrollbar,nav::-webkit-scrollbar{display:none;width:0;height:0}
html{-webkit-tap-highlight-color:transparent}
summary,button{-webkit-user-select:none;user-select:none}
body{background:linear-gradient(#dfefee, #f5f7f7 460px);min-height:100vh;font:15px system-ui;color:#193b40}
main{margin:auto;max-width:920px;padding:24px 17px calc(104px + env(safe-area-inset-bottom))}
header,.line,strong,header span,button,nav{display:flex;align-items:center;gap:8px}
header,.line{justify-content:space-between}
strong{font-size:21px}header span,small,p{color:#597075;font-size:14px}
section{position:relative;isolation:isolate;overflow:hidden;margin:24px 0;border-radius:28px;padding:25px;background:linear-gradient(120deg,#12474e,#238578);color:white}
#hub{width:100%;border:0;border-radius:12px;padding:13px;font:16px system-ui;color:#193b40}
section p{overflow-wrap:anywhere}
.conditions{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;padding:14px 16px;margin-bottom:14px;font-size:13px}
.conditions svg{color:#08765c}
.counts{display:flex;flex-wrap:wrap;gap:2px 12px}
.counts span{white-space:nowrap}
.settings .brands{text-align:left;padding:0 20px 8px;box-shadow:none}
.brands p{max-width:none}
.brands label{margin:0}
.brands input{width:21px;height:21px;accent-color:#14665a}
section small{letter-spacing:2px;font-size:11px}section p,section small{color:#dbfaf2}
.art{position:absolute;right:-8px;top:25px;padding:27px;border-radius:50%;background:#ffffff16;box-shadow:0 0 0 32px #ffffff0a,0 0 0 64px #ffffff08;z-index:-1;color:#ffffff50}
.art img{display:block;filter:brightness(0) invert(1);opacity:.32}
h1{margin:10px 0 0}h3{margin:14px 0 6px}p{line-height:1.65}
button{font:inherit;cursor:pointer;border:0;padding:11px 17px;background:white;color:#14665a;border-radius:24px;white-space:nowrap}
.actions{display:flex;gap:10px;flex-wrap:wrap}
label{display:block;margin-bottom:14px;font-size:14px}
button:disabled{opacity:.55;cursor:default}
.selected{background:#14665a;color:white}
.rooms{overflow:auto;padding:20px 0 16px}
.house{margin-bottom:16px}
.house .counts{margin-bottom:0}
.settings{border-radius:22px;background:white;overflow:hidden}
.settings>button,.signout{width:100%;gap:12px;padding:19px 20px;color:#193b40;font-weight:600}
.settings>button{border-radius:0}
.settings>button+button,.settings article+button{border-top:1px solid #edf1f2}
.settings>button svg:first-child{color:#08765c}
.settings>button svg:last-child{margin-left:auto;color:#597075}
.expanded{transform:rotate(180deg)}
.signout{margin-top:16px;justify-content:center;color:#ab463f}
.tabbar{position:fixed;z-index:5;bottom:calc(14px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(360px,calc(100% - 44px));padding:5px;border-radius:40px;background:white;box-shadow:0 6px 28px #123e4226,0 0 0 1px #123e4208}
.tabbar button{flex:1;flex-direction:column;gap:3px;padding:7px;border-radius:32px;font-size:12px;font-weight:600;color:#597075}
.tabbar button[aria-current]{background:#e4f3ef;color:#086451}
.tabbar button[aria-current] svg{stroke-width:2.5}
html{scroll-padding-bottom:calc(100px + env(safe-area-inset-bottom))}
article,details{background:white;padding:20px;border-radius:22px;box-shadow:0 5px 18px #163a4406;overflow-wrap:anywhere}
article{text-align:center;padding:46px 20px;color:#26625c}
article p{max-width:360px;margin:15px auto 24px}a{color:#087960}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:14px;align-items:start}
summary{cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}
.item{border-top:1px solid #edf1f2;padding:12px 0;font-size:14px}
.item button{padding:8px 10px;border:1px solid #ccdfdd}
.item b{max-width:50%;text-align:right}
.item select{max-width:55%;font:inherit;color:#14665a;background:#edf8f5;border:1px solid #ccdfdd;border-radius:12px;padding:9px 5px}
.item button,.item b{flex-shrink:0}
</style>
