<script setup lang="ts">
import {computed} from 'vue'
import {ChevronRight, X} from 'lucide-vue-next'
import {vSheetDismiss} from './sheetDismiss'
import type {DeviceRow} from './homeTools'

const props=defineProps<{tool:'issues'|'offline', rows:DeviceRow[], ready:boolean}>()
const emit=defineEmits<{close:[], open:[id:string]}>()
const title=computed(()=>props.tool==='offline' ? '离线设备' : '异常设备')
const subtitle=computed(()=>props.tool==='offline' ? '中枢回报状态不可用的设备' : '电量 ≤ 20%、耗材余量 ≤ 15%、设备故障等')
const emptyText=computed(()=>({issues:'当前未发现异常',offline:'当前设备均在线'})[props.tool])
const groups=computed(()=>{
  const map=new Map<string,DeviceRow[]>()
  for(const r of props.rows){
    const list=map.get(r.group) ?? []
    list.push(r)
    map.set(r.group,list)
  }
  return [...map]
})
</script>
<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <section v-sheet-dismiss="() => emit('close')" class="sheet-box" role="dialog" aria-modal="true" :aria-label="title">
      <div class="tool-head">
        <div class="sheet-grabber"></div>
        <div class="title"><b>{{title}}</b><button aria-label="关闭" @click="emit('close')"><X :size="18"/></button></div>
        <small v-if="ready">{{subtitle}}</small>
      </div>
      <p v-if="!ready">暂时无法检查，等待中枢同步设备状态。</p>
      <p v-else-if="!rows.length">{{emptyText}}</p>
      <div v-for="[group,items] in groups" :key="group">
        <h3>{{group}} · {{items.length}}</h3>
        <button class="result" v-for="r in items" :key="r.id" @click="emit('open',r.id)">
          <span>{{r.name}}<small>{{r.room}} · {{r.message}}</small></span>
          <ChevronRight :size="16"/>
        </button>
      </div>
    </section>
  </div>
</template>
<style scoped>
.sheet-mask {position:fixed;inset:0;z-index:22;background:rgba(0,0,0,.38);display:flex;align-items:end;justify-content:center}
.sheet-box {width:min(100%,600px);max-height:86dvh;overflow-y:auto;overscroll-behavior:contain;padding:0 18px calc(20px + env(safe-area-inset-bottom));border-radius:24px 24px 0 0;background:var(--surface)}
.tool-head {position:sticky;top:0;background:var(--surface);padding:10px 0}
.sheet-grabber {width:38px;height:4px;border-radius:4px;background:var(--border-default);margin:auto}
.title,.result {display:flex;align-items:center;justify-content:space-between;gap:10px}
.title {font-size:17px}
.title button {width:38px;height:38px;color:var(--ink-secondary)}
h3 {font-size:13px;color:var(--ok-text);margin:14px 0 2px}
.result {width:100%;text-align:left;padding:12px 0;font-weight:550}
.result + .result {border-top:1px solid var(--border-subtle)}
.result span {overflow-wrap:anywhere;flex:1}
small,p {display:block;font-size:13px;font-weight:400;color:var(--ink-secondary);margin-top:3px}
p {text-align:center;padding:24px 0}
</style>
