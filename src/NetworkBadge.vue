<script setup lang="ts">
import {computed,onBeforeUnmount,ref} from 'vue'
import {usingLan} from './haRoute'
import {status,syncing,manualSync,reconnectNow} from './home'
import {WifiOff,RefreshCw,Check} from 'lucide-vue-next'

const syncedHint=ref(false)
const retrying=ref(false)
let hintTimer:number|undefined
let retryTimer:number|undefined
const online=computed(()=>status.value==='已连接')
const retryable=computed(()=>status.value==='重连中' || status.value==='未连接')
const interactive=computed(()=>online.value || retryable.value)
const busy=computed(()=>syncing.value || retrying.value)
const label=computed(()=>{
  if(status.value!=='已连接') return status.value
  return usingLan.value ? '本地' : '远程'
})
const tone=computed(()=>{
  if(status.value==='连接中' || status.value==='重连中' || status.value==='退出中') return 'pending'
  if(status.value!=='已连接') return 'offline'
  if(usingLan.value) return 'gateway'
  return 'online'
})

async function handleAction() {
  if(busy.value) return
  if(online.value) {
    window.clearTimeout(hintTimer)
    syncedHint.value=false
    const ok=await manualSync()
    if(online.value && ok) {
      syncedHint.value=true
      hintTimer=window.setTimeout(()=>{syncedHint.value=false},1400)
    }
    return
  }
  if(retryable.value) {
    retrying.value=true
    reconnectNow()
    window.clearTimeout(retryTimer)
    retryTimer=window.setTimeout(()=>{retrying.value=false},1200)
  }
}

onBeforeUnmount(()=>{
  window.clearTimeout(hintTimer)
  window.clearTimeout(retryTimer)
})
</script>

<template>
  <button
    type="button"
    role="status"
    class="connection"
    :class="[tone,{interactive}]"
    :disabled="!interactive || busy"
    :aria-label="online ? label+'，点击手动同步设备信息' : retryable ? label+'，点击立即重试连接' : label"
    :title="online ? '点击手动同步设备信息' : retryable ? '点击立即重试连接' : label"
    @click="handleAction"
  >
    <span class="dot" aria-hidden="true"></span>
    <WifiOff v-if="tone==='offline'" :size="13.5" :stroke-width="2.1"/>
    <span class="text">{{syncing ? '同步中…' : label}}</span>
    <span v-if="interactive" class="sync-action" :class="{done:syncedHint}" aria-hidden="true">
      <Check v-if="online && syncedHint && !busy" :size="12" :stroke-width="2.6"/>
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
  padding: 5px 6px 5px 10px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.88);
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.05), 0 1px 4px rgba(18, 42, 46, 0.03);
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

.connection.pending.interactive:hover:not(:disabled) {
  background: rgba(253, 248, 235, 0.92);
}

.connection.pending .sync-action {
  background: rgba(181, 111, 20, 0.12);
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
  background: rgba(255, 255, 255, 0.88);
}
.online .dot {
  box-shadow: 0 0 0 2px rgba(25, 94, 90, 0.14);
}

.gateway {
  color: var(--local-text);
  background: rgba(255, 255, 255, 0.88);
}
.gateway .dot {
  box-shadow: 0 0 0 2px rgba(44, 98, 150, 0.15);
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

@media (max-width: 385px) {
  .connection {
    padding: 4px 5px 4px 9px;
    font-size: 11.5px;
  }

  .connection:not(.interactive) {
    padding-right: 9px;
  }

  .sync-action {
    width: 19px;
    height: 19px;
  }
}
</style>
