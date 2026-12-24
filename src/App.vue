<script setup lang="ts">
import {ref,computed,watch} from 'vue'
import NetworkBadge from './NetworkBadge.vue'
import RoomManager from "./RoomManager.vue"
import {useRooms} from "./rooms"
import Lighting from "./Lighting.vue"
import logo from './assets/qiguang.png'
import {Combine, RefreshCw, Power, ChevronDown, Radio, Layers, LampDesk, Refrigerator, WashingMachine, Wind, Flame, Fan} from 'lucide-vue-next'
import {home,cards,login,logout,remember,hasSession,storageWarning,status,sync,syncError,subscriptionWarning,toggle,notice,busy} from './home'
const localPreview=import.meta.env.DEV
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
watch(hasSession, active=>{if(!active) managing.value=false})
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
  <header><strong><img :src="logo" alt="" width="36" height="36">栖光</strong><span><Radio :size="16"/> {{status}}</span></header>
  <NetworkBadge v-if="localPreview"/>
  <p role="alert" v-if="warning && hasSession">{{warning}}</p>
  <RoomManager v-if="managing" :groups="groups" :sources="sources" @save="save" @back="managing=false"/>
  <template v-else>
  <template v-if="!inLights">
  <section>
    <div class="art"><img :src="logo" alt="" width="108" height="108"></div>
    <small>HOME ASSISTANT</small>
    <h1>我的家</h1>
    <p>米家 {{cards.filter(c=>c.brand==='米家').length}} 台　·　海尔智家 {{cards.filter(c=>c.brand==='海尔智家').length}} 台</p>
    <label v-if="home && !hasSession && status==='未连接'"><input v-model="remember" type="checkbox"> 记住此设备（仅限个人设备）</label>
    <div class="actions">
    <button v-if="!online" :disabled="!home||status!=='未连接'" @click="login">{{status==='未连接' ? (hasSession?'重新连接':'连接 Home Assistant') : status}}</button>
    <button v-else @click="sync"><RefreshCw :size="16"/> 刷新设备</button>
    <button v-if="online" @click="managing=true"><Combine :size="16"/> 合并房间</button>
    <button v-if="hasSession && status!=='连接中'" @click="room=''; logout()">退出登录</button>
    </div>
  </section>
  <p v-if="storageWarning" role="alert">{{storageWarning}}</p>
  <p v-if="subscriptionWarning" role="alert">{{subscriptionWarning}}</p>
  <p v-if="syncError" role="alert">{{syncError}}</p>
  <p role="status" v-if="notice">{{notice}}</p>
  <nav><button v-for="[id,name] in rooms" :key="id" :class="{selected:id===room}" @click="room=id">{{name}}</button></nav>
  <article v-if="!shown.length && !showLighting">
    <Layers :size="34"/>
    <h3>{{online?'暂未找到设备':'连接你的家庭中枢'}}</h3>
    <p v-if="!home">请先为此站点配置中枢地址。</p>
    <p v-else-if="!online">使用 Home Assistant 账号授权，查看米家和海尔智家的设备。刷新会自动重连，勾选“记住此设备”后关闭再打开也能恢复登录。</p>
    <p v-else>在 Home Assistant 添加 Xiaomi Home 和 Haier 后，点击刷新设备。</p>
    <a v-if="home" :href="home+'/config/integrations'" target="_blank" rel="noopener noreferrer">管理集成 ↗</a>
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
main{margin:auto;max-width:920px;padding:24px 17px 80px}
header,.line,strong,header span,button,nav{display:flex;align-items:center;gap:8px}
header,.line{justify-content:space-between}
strong{font-size:21px}header span,small,p{color:#597075;font-size:14px}
section{position:relative;isolation:isolate;overflow:hidden;margin:24px 0;border-radius:28px;padding:25px;background:linear-gradient(120deg,#12474e,#238578);color:white}
section small{letter-spacing:2px;font-size:11px}section p,section small{color:#dbfaf2}
.art{position:absolute;right:-8px;top:25px;padding:27px;border-radius:50%;background:#ffffff16;box-shadow:0 0 0 32px #ffffff0a,0 0 0 64px #ffffff08;z-index:-1;color:#ffffff50}
.art img{display:block;filter:brightness(0) invert(1);opacity:.32}
h1{margin:10px 0 0}h3{margin:14px 0 6px}p{line-height:1.65}
button{font:inherit;cursor:pointer;border:0;padding:11px 17px;background:white;color:#14665a;border-radius:24px;white-space:nowrap}
.actions{display:flex;gap:10px;flex-wrap:wrap}
label{display:block;margin-bottom:14px;font-size:14px}
button:disabled{opacity:.55;cursor:default}
.selected{background:#14665a;color:white}
nav{overflow:auto;padding-bottom:18px}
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
