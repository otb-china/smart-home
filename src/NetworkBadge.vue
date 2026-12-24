<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {usingLan} from './haRoute'
import {status,home,miotLink} from './home'
import {Cloud,Radio,WifiOff} from 'lucide-vue-next'

const fallback=ref('unknown')
const local=home==='http://homeassistant.local:8123'
const remote=computed(()=>!usingLan.value && home==='https://ha.otblab.cc')
const probe=computed(()=>import.meta.env.DEV && local && !miotLink.value && status.value==='已连接')
const link=computed(()=>miotLink.value ?? fallback.value)
const label=computed(()=>{
  if(status.value!=='已连接') return status.value
  const route=remote.value?'远程':local || usingLan.value?'本地':'已连接'
  if(link.value==='gateway') return route+' · 米家网关'
  if(link.value==='cloud') return route+' · 米家云端'
  if(link.value==='offline') return route+' · 米家离线'
  if(miotLink.value || probe.value) return route+' · 米家待确认'
  return route==='已连接'?route:route+'已连接'
})
const tone=computed(()=>{
  if(status.value==='连接中' || status.value==='重连中' || status.value==='退出中') return 'pending'
  if(status.value!=='已连接') return 'offline'
  if(link.value==='gateway') return 'gateway'
  if(link.value==='offline') return 'warn'
  return 'online'
})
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
    fallback.value=data.link ?? 'unknown'
  } catch {
    if(request===controller) fallback.value='unknown'
  } finally {
    window.clearTimeout(timeout)
  }
}
watch(probe,(enabled,_,cleanup)=>{
  if(!enabled) return
  function visible(){
    if(!document.hidden) void refresh()
  }
  visible()
  const timer=window.setInterval(visible,30000)
  document.addEventListener('visibilitychange',visible)
  cleanup(()=>{
    request?.abort()
    request=undefined
    fallback.value='unknown'
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange',visible)
  })
},{immediate:true})
</script>

<template>
  <span role="status" class="connection" :class="tone">
    <span class="dot" aria-hidden="true"></span>
    <WifiOff v-if="tone==='offline'" :size="14" :stroke-width="2.1"/>
    <Cloud v-else-if="remote || link==='cloud'" :size="14" :stroke-width="2.1"/>
    <Radio v-else :size="14" :stroke-width="2.1"/>
    <span class="text">{{label}}</span>
  </span>
</template>

<style scoped>
.connection {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  padding: 6px 10px 6px 8px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: var(--ink-secondary);
  white-space: nowrap;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex: none;
  background: currentColor;
}

.online {
  color: var(--ok-text);
  background: rgba(255, 255, 255, 0.68);
}
.online .dot {
  box-shadow: 0 0 0 2.5px rgba(13, 122, 100, 0.16);
}

.gateway {
  color: var(--local-text);
  background: rgba(255, 255, 255, 0.72);
}
.gateway .dot {
  box-shadow: 0 0 0 2.5px rgba(21, 98, 201, 0.16);
}

.warn {
  color: var(--warn-text);
  background: var(--warn-bg);
}

.pending {
  color: var(--warn-text);
  background: rgba(255, 251, 235, 0.85);
}
.pending .dot {
  animation: pulse 1.3s ease-in-out infinite;
}

.offline {
  color: var(--ink-muted);
  background: rgba(255, 255, 255, 0.72);
}

.text {
  letter-spacing: 0.01em;
}

@keyframes pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.4;
    transform: scale(0.75);
  }
}
</style>
