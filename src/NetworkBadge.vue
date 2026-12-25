<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {usingLan} from './haRoute'
import {status,home,miotLink,statesLoaded,syncing,manualSync} from './home'
import {Cloud,Radio,WifiOff,RefreshCw,Check} from 'lucide-vue-next'

const fallback=ref('unknown')
const probing=ref(false)
const syncedHint=ref(false)
let hintTimer:number|undefined
const local=home==='http://homeassistant.local:8123'
const remote=computed(()=>!usingLan.value && home==='https://ha.otblab.cc')
const probe=computed(()=>import.meta.env.DEV && local && statesLoaded.value && !miotLink.value && status.value==='已连接')
const link=computed(()=>miotLink.value ?? fallback.value)
const online=computed(()=>status.value==='已连接')
const busy=computed(()=>syncing.value)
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

async function refreshLink() {
  request?.abort()
  const controller=request=new AbortController()
  probing.value=true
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
    if(request===controller) probing.value=false
  }
}

async function triggerSync() {
  if(!online.value || busy.value) return
  window.clearTimeout(hintTimer)
  syncedHint.value=false
  const [ok]=await Promise.all([manualSync(), ...(probe.value ? [refreshLink()] : [])])
  if(online.value && ok) {
    syncedHint.value=true
    hintTimer=window.setTimeout(()=>{syncedHint.value=false},1400)
  }
}

// Only probe once on connect; subsequent updates are triggered manually or by HA entity push.
watch(probe,(enabled,_,cleanup)=>{
  if(!enabled) return
  void refreshLink()
  cleanup(()=>{
    request?.abort()
    request=undefined
    probing.value=false
    fallback.value='unknown'
  })
},{immediate:true})

onBeforeUnmount(()=>window.clearTimeout(hintTimer))
</script>

<template>
  <button
    type="button"
    role="status"
    class="connection"
    :class="[tone,{interactive:online}]"
    :disabled="!online || busy"
    :aria-label="online ? label+'，点击手动同步信息' : label"
    :title="online ? '点击手动同步设备与链路信息' : label"
    @click="triggerSync"
  >
    <span class="dot" aria-hidden="true"></span>
    <WifiOff v-if="tone==='offline'" :size="14" :stroke-width="2.1"/>
    <Cloud v-else-if="remote || link==='cloud'" :size="14" :stroke-width="2.1"/>
    <Radio v-else :size="14" :stroke-width="2.1"/>
    <span class="text">{{busy ? '同步中…' : label}}</span>
    <span v-if="online" class="sync-action" :class="{done:syncedHint}" aria-hidden="true">
      <Check v-if="syncedHint && !busy" :size="12" :stroke-width="2.6"/>
      <RefreshCw v-else :size="12" :stroke-width="2.2" :class="{spinning:busy}"/>
    </span>
  </button>
</template>

<style scoped>
.connection {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  padding: 5px 6px 5px 9px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), inset 0 0 0 0.5px rgba(255, 255, 255, 0.6), 0 3px 10px rgba(15, 45, 58, 0.05);
  color: var(--ink-secondary);
  white-space: nowrap;
}

.connection:not(.interactive) {
  padding-right: 10px;
}

.connection:disabled {
  opacity: 1;
}

.connection.offline:disabled,
.connection.pending:disabled {
  opacity: 0.82;
}

.connection.interactive:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.72);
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
  background: rgba(255, 255, 255, 0.64);
}
.online .dot {
  box-shadow: 0 0 0 2px rgba(21, 118, 98, 0.14);
}

.gateway {
  color: var(--local-text);
  background: rgba(255, 255, 255, 0.66);
}
.gateway .dot {
  box-shadow: 0 0 0 2px rgba(46, 103, 168, 0.14);
}

.warn {
  color: var(--warn-text);
  background: rgba(251, 242, 225, 0.78);
}

.pending {
  color: var(--warn-text);
  background: rgba(253, 248, 235, 0.72);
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

.sync-action {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-left: 2px;
  border-radius: 50%;
  background: rgba(14, 59, 64, 0.07);
  color: currentColor;
  flex: none;
  transition: background-color 160ms ease;
}

.sync-action.done {
  background: rgba(13, 122, 100, 0.14);
}

.spinning {
  animation: spin 0.9s linear infinite;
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

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
