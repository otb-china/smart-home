<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref} from 'vue'
import {status,home} from './home'
import {Building2,House,Wifi,ChevronDown,Cloud,Radio} from 'lucide-vue-next'

const key='smart-home:networks:v1'
const link=ref('unknown')
const mode=computed(()=>status.value==='已连接' && home.replace(/\/$/,'')==='http://homeassistant.local:8123' ? link.value : 'unknown')
const fingerprint=ref('')
const officeMatch=ref(false)
const checking=ref(true)
const expanded=ref(false)
const warning=ref('')
type Place='家庭'|'公司'|'未知'
const overrides=ref<Record<string,Place>>({})
const place=computed(()=>overrides.value[fingerprint.value] ?? (officeMatch.value?'公司':'未知'))
const label=computed(()=>checking.value?'识别中':place.value==='未知'?'网络未知':place.value+'网络')
let timer:number|undefined
let request:AbortController|undefined

async function refresh() {
  request?.abort()
  const controller=request=new AbortController()
  const timeout=window.setTimeout(()=>controller.abort(),10000)
  try {
    const response=await fetch('/__smart_home/network',{cache:'no-store',signal:controller.signal})
    if(!response.ok) throw Error()
    const data=await response.json()
    if(request!==controller) return
    link.value=data.link ?? 'unknown'
    fingerprint.value=typeof data.id==='string' && /^[a-f0-9]{64}$/.test(data.id)?data.id:''
    officeMatch.value=!!fingerprint.value && data.office===true
  } catch {
    if(request===controller) {
      link.value='unknown'
      fingerprint.value=''
      officeMatch.value=false
    }
  } finally {
    window.clearTimeout(timeout)
    if(request===controller) checking.value=false
  }
}
function mark(value:Place) {
  if(!fingerprint.value) return
  const next={...overrides.value,[fingerprint.value]:value}
  try {
    localStorage.setItem(key,JSON.stringify(next))
    warning.value=''
  } catch { warning.value='浏览器无法保存设置，仅本次有效。' }
  overrides.value=next
}
function visible() {
  link.value='unknown'
  if(!document.hidden) void refresh()
}
onMounted(()=>{
  try {
    const saved=JSON.parse(localStorage.getItem(key) || '{}')
    for(const [id,value] of Object.entries(saved)) {
      if(value==='家庭'||value==='公司'||value==='未知') overrides.value[id]=value
    }
  } catch { /* Use the development server's default. */ }
  visible()
  timer=window.setInterval(()=>{if(!document.hidden) void refresh()},30000)
  document.addEventListener('visibilitychange',visible)
  window.addEventListener('online',visible)
  window.addEventListener('offline',visible)
})
onBeforeUnmount(()=>{
  window.clearInterval(timer)
  request?.abort()
  document.removeEventListener('visibilitychange',visible)
  window.removeEventListener('online',visible)
  window.removeEventListener('offline',visible)
})
</script>

<template>
  <div class="network" :class="{office:place==='公司',home:place==='家庭'}">
    <button class="badge" :aria-expanded="expanded" @click="expanded=!expanded">
      <component :is="place==='公司'?Building2:place==='家庭'?House:Wifi" :size="15"/>
      {{label}}<ChevronDown :size="13"/>
    </button>
    <span v-if="mode==='gateway'" class="link gateway"><Radio :size="15"/>网关连接</span>
    <span v-else-if="mode==='cloud'" class="link cloud"><Cloud :size="15"/>远程连接</span>
    <span v-else class="link">{{status!=='已连接'?'中枢未连接':mode==='offline'?'米家通道未连接':'米家链路待确认'}}</span>
    <div v-if="expanded" class="info">
      <p>右上角是页面与中枢的连接。蓝色表示中枢已连上小米网关，绿色表示已连上小米云端。单个设备可能使用不同路径，海尔设备独立连接。</p>
      <p v-if="place==='公司'">桥接虚拟机的登录页可能在公司局域网内可见。不使用时建议关闭虚拟机。</p>
      <p v-if="!fingerprint">暂时无法识别默认网关，请检查网络或 VPN。</p>
      <div class="actions">
        <button v-if="fingerprint && place!=='家庭'" @click="mark('家庭')">标为家庭</button>
        <button v-if="fingerprint && place!=='公司'" @click="mark('公司')">标为公司</button>
        <button v-if="place!=='未知'" @click="mark('未知')">取消标记</button>
        <button @click="refresh">重新识别</button>
      </div>
      <p v-if="warning">{{warning}}</p>
    </div>
  </div>
</template>

<style scoped>
.network{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px;font-size:13px;color:#597075}
.badge,.actions button{font-size:13px;padding:8px 11px;gap:5px}
.badge,.link{background:#ffffffad;color:#50696e}
.link{display:inline-flex;align-items:center;gap:6px;padding:8px 12px;border-radius:22px}
.gateway{background:#1464c7;color:white}
.cloud{background:#08765c;color:white}
.info{width:100%;background:#ffffffad;padding:12px;border-radius:16px}
.info p{margin:0 0 10px;font-size:13px}
</style>
