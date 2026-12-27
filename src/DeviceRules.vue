<script setup lang="ts">
import {computed,inject,ref,watch,onBeforeUnmount} from 'vue'
import {haAutomations,status,type HaAutomation,type cards} from './home'
import {loadHaAutomation} from './automationApi'
import {allActions} from './automationOptions'
const props=defineProps<{card:(typeof cards.value)[number]}>()
const navigate=inject<(cardId:string,rule?:HaAutomation)=>void>('deviceRules')
const expanded=ref(false)
const loading=ref(false)
const ids=ref<string[]>([])
const partial=ref(false)
const linked=computed(()=>haAutomations.value.filter(r=>ids.value.includes(r.id)))
const online=computed(()=>status.value==='已连接')
let version=0
onBeforeUnmount(()=>version++)
watch([expanded,online,()=>props.card.id],async()=>{
  const key=++version
  ids.value=[]
  if(!expanded.value||!online.value)return
  loading.value=true
  partial.value=false
  const entities=new Set(props.card.items.map(i=>i.id))
  const queue=[...haAutomations.value]
  async function read(){
    while(key===version && queue.length){
      const r=queue.shift()!
      try {
        const {draft:d,unsupported}=await loadHaAutomation(r.id,r.configId,r.name,id=>id)
        if(key!==version)return
        if(unsupported)partial.value=true
        if(d.triggers.some(t=>'entityId' in t && entities.has(t.entityId)) ||
          (d.window.lux && entities.has(d.window.lux.id)) ||
          allActions(d).some(a=>'entityId' in a?entities.has(a.entityId):'entityIds' in a && a.entityIds.some(id=>entities.has(id))))ids.value.push(r.id)
      } catch {if(key===version)partial.value=true}
    }
  }
  await Promise.all([read(),read(),read()])
  if(key===version)loading.value=false
})
</script>
<template>
  <details v-if="navigate && !card.isLock" class="linked-rules" @toggle="expanded=($event.target as HTMLDetailsElement).open">
    <summary>关联自动化</summary>
    <small v-if="!online">中枢未连接</small>
    <template v-else>
      <button v-for="r in linked" :key="r.id" @click="navigate(card.id,r)">{{r.name}}<small>{{r.enabled?'已启用':'已停用'}} 〉</small></button>
      <small v-if="loading">正在核对关联设备…</small>
      <small v-else-if="partial">部分高级规则无法完整核对</small>
      <small v-else-if="!linked.length">暂无关联规则</small>
      <button @click="navigate(card.id)">＋ 创建关联自动化</button>
    </template>
  </details>
</template>
<style scoped>
.linked-rules{padding:12px 4px;color:var(--ink-primary);font-size:14px;border-top:1px solid var(--border-subtle)}
summary{cursor:pointer;font-weight:600}
button{display:flex;width:100%;justify-content:space-between;text-align:left;align-items:center;min-height:40px;color:var(--teal-700)}
small{display:block;padding:7px 0;color:var(--ink-muted);flex:none}
</style>
