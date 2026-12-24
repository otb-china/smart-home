<script setup lang="ts">
import {computed,ref} from 'vue'
import {ChevronLeft, Plus, Combine} from 'lucide-vue-next'
import type {Group,Source} from './rooms'

const props=defineProps<{groups:Group[], sources:Map<string,Source & {count:number}>}>()
const emit=defineEmits<{save:[groups:Group[]], back:[]}>()
const editing=ref<number|null>(null)
const name=ref('')
const selected=ref<string[]>([])
const others=computed(()=>props.groups.filter((_,i)=>i!==editing.value))
const options=computed(()=>{
  const list=new Map<string,Source>(props.sources)
  const current=props.groups[editing.value ?? -1]
  for (const member of current?.members ?? []) {
    if (!list.has(member.key)) list.set(member.key,member)
  }
  return [...list.values()].map(source=>({
    ...source, owner:others.value.find(g=>g.members.some(m=>m.key===source.key))?.name
  }))
})
const problem=computed(()=>{
  const label=name.value.trim()
  if (!label) return '请输入新房间名称'
  if (label==='全屋' || others.value.some(g=>g.name===label)) return '这个名称已使用，请换一个名称'
  if (selected.value.length<2) return '请至少选择两个来源房间'
  if (selected.value.some(key=>!options.value.some(s=>s.key===key && !s.owner))) return '来源房间已变化，请重新选择'
  return ''
})
function edit(index:number) {
  const group=props.groups[index]
  name.value=group?.name ?? ''
  selected.value=group?.members.map(m=>m.key) ?? []
  editing.value=index
}
function submit() {
  if (problem.value || editing.value===null) return
  const members=options.value.filter(s=>selected.value.includes(s.key)).map(({key,name,brand})=>({key,name,brand}))
  const next=props.groups.slice()
  next[editing.value]={name:name.value.trim(),members}
  emit('save',next)
  editing.value=null
}
function split(group:Group) {
  if (confirm('解除「'+group.name+'」的合并？设备将按原房间显示。')) {
    emit('save',props.groups.filter(g=>g!==group))
  }
}
</script>

<template>
  <div class="manager">
    <button @click="editing===null ? emit('back') : editing=null"><ChevronLeft :size="17"/>{{editing===null?'返回我的':'取消编辑'}}</button>
    <template v-if="editing===null">
      <div class="line">
        <h2>合并房间</h2>
        <button class="selected" @click="edit(groups.length)"><Plus :size="17"/>新建合并</button>
      </div>
      <p>将不同平台的同一空间放在一起。设置仅保存在此浏览器，不改变原平台分区。</p>
      <div v-if="!groups.length" class="panel">还没有合并房间，点击「新建合并」开始。</div>
      <div v-for="(group,index) in groups" :key="group.name" class="panel">
        <strong><Combine :size="19"/>{{group.name}}</strong>
        <div class="line member" v-for="m in group.members" :key="m.key">
          <span>{{sources.get(m.key)?.brand ?? m.brand}} · {{sources.get(m.key)?.name ?? m.name}}</span>
          <small>{{sources.has(m.key)?sources.get(m.key)?.count+' 台':'暂未找到'}}</small>
        </div>
        <div class="actions">
          <button class="selected" @click="edit(index)">编辑</button>
          <button class="split" @click="split(group)">解除合并</button>
        </div>
      </div>
    </template>
    <form v-else @submit.prevent="submit">
      <h2>{{editing===groups.length?'新建合并':'编辑合并'}}</h2>
      <div class="panel">
        <label>新房间名称<input class="name" v-model="name" maxlength="30" placeholder="例如：厨房"></label>
        <h3>来源房间 · 已选 {{selected.length}}</h3>
        <label class="member" v-for="s in options" :key="s.key" :class="{taken:s.owner}">
          <input type="checkbox" v-model="selected" :value="s.key" :disabled="!!s.owner">
          <span>{{s.brand}} · {{s.name}}</span>
          <small>{{s.owner?'已合并至 '+s.owner:sources.has(s.key)?sources.get(s.key)?.count+' 台':'暂未找到'}}</small>
        </label>
      </div>
      <div class="line footer">
        <span>{{problem || '已选 '+selected.length+' 个来源房间'}}</span>
        <button class="selected" :disabled="!!problem">保存合并</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.manager{margin:24px auto;max-width:680px;overflow-wrap:anywhere}
.panel{padding:20px;border-radius:22px;background:white;margin:14px 0}
.member{display:flex;align-items:center;gap:10px;margin:0;padding:14px 0;border-bottom:1px solid #edf1f2}
.member small{margin-left:auto;flex-shrink:0;max-width:45%}
.member input{width:18px;height:18px;accent-color:#14665a;flex-shrink:0}
.taken{color:#728589}
.name{display:block;width:100%;border:1px solid #ccdfdd;border-radius:12px;padding:12px;margin-top:9px;font:inherit;font-size:16px}
.actions{margin-top:16px}
.split{color:#a53f33}
.footer{position:sticky;bottom:8px;background:white;border-radius:20px;padding:12px;font-size:14px;box-shadow:0 3px 20px #163a4415}
</style>
