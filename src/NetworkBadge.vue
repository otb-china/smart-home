<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {status,home} from './home'
import {Cloud,Radio} from 'lucide-vue-next'

const link=ref('unknown')
const local=home==='http://homeassistant.local:8123'
const remote=home==='https://ha.otblab.cc'
const probe=computed(()=>import.meta.env.DEV && local && status.value==='已连接')
const label=computed(()=>{
  if(status.value!=='已连接') return status.value
  if(remote) return '远程已连接'
  if(!local) return status.value
  if(link.value==='gateway') return '已连接 · 米家网关'
  if(link.value==='cloud') return '已连接 · 米家云端'
  if(link.value==='offline') return '已连接 · 米家离线'
  return probe.value ? '已连接 · 米家待确认' : '本地已连接'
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
    link.value=data.link ?? 'unknown'
  } catch {
    if(request===controller) link.value='unknown'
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
    link.value='unknown'
    window.clearInterval(timer)
    document.removeEventListener('visibilitychange',visible)
  })
},{immediate:true})
</script>

<template>
  <span role="status" class="connection" :class="status==='已连接' ? link : ''">
    <Cloud v-if="remote || link==='cloud'" :size="15"/><Radio v-else :size="15"/>
    {{label}}
  </span>
</template>

<style scoped>
.connection{gap:5px;font-size:13px;padding:7px 10px;border-radius:22px;background:#ffffffad}
.gateway{color:#1464c7}
.cloud,.unknown{color:#08765c}
</style>
