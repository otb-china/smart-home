<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronLeft, Plus, Combine, Pencil, Unlink} from 'lucide-vue-next'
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
  if(changed.value) return '房间分组已更新，请返回后重新编辑。'
  const label=name.value.trim()
  if (!label) return '请输入新房间名称'
  if (label==='全屋' || others.value.some(g=>g.name===label)) return '这个名称已使用，请换一个名称'
  if (selected.value.length<2) return '请至少选择两个来源房间'
  if (selected.value.some(key=>!options.value.some(s=>s.key===key && !s.owner))) return '来源房间已变化，请重新选择'
  return ''
})
// A remote change can reorder the array while the editor holds an index.
const changed=ref(false)
watch(()=>JSON.stringify(props.groups),()=>{
  if(editing.value!==null) changed.value=true
})
function edit(index:number) {
  changed.value=false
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
    <div class="nav-row">
      <button class="back-btn" @click="editing===null ? emit('back') : editing=null">
        <ChevronLeft :size="18"/>{{editing===null?'返回我的':'取消编辑'}}
      </button>
    </div>

    <template v-if="editing===null">
      <div class="title-row">
        <h2>合并房间</h2>
        <button class="btn-primary add-btn" @click="edit(groups.length)"><Plus :size="17"/>新建合并</button>
      </div>
      <p class="subtitle">将不同平台的同一空间放在一起。设置随 HA 账号同步，不改变原平台分区。</p>

      <div v-if="!groups.length" class="empty-card">
        <div class="empty-icon"><Combine :size="26"/></div>
        <h3>还没有合并房间</h3>
        <p>可以把米家与海尔智家的同一个房间（如厨房、干区）合并显示。</p>
        <button class="btn-primary" @click="edit(groups.length)"><Plus :size="16"/>新建合并</button>
      </div>

      <div v-for="(group,index) in groups" :key="group.name" class="group-card">
        <div class="group-head">
          <span class="group-icon"><Combine :size="18"/></span>
          <h3>{{group.name}}</h3>
          <span class="count-pill">{{group.members.length}} 个来源</span>
        </div>
        <div class="member-list">
          <div class="member-row" v-for="m in group.members" :key="m.key">
            <span class="member-name">
              <span class="brand-tag">{{sources.get(m.key)?.brand ?? m.brand}}</span>
              <span>{{sources.get(m.key)?.name ?? m.name}}</span>
            </span>
            <span class="member-count" :class="{missing:!sources.has(m.key)}">
              {{sources.has(m.key)?sources.get(m.key)?.count+' 台':'暂未找到'}}
            </span>
          </div>
        </div>
        <div class="card-actions">
          <button class="btn-secondary action-btn" @click="edit(index)"><Pencil :size="14"/>编辑</button>
          <button class="btn-danger-ghost action-btn" @click="split(group)"><Unlink :size="14"/>解除合并</button>
        </div>
      </div>
    </template>

    <form v-else class="editor" @submit.prevent="submit">
      <div class="title-row">
        <h2>{{editing===groups.length?'新建合并':'编辑合并'}}</h2>
      </div>
      <div class="form-card">
        <label class="field-label">
          <span>新房间名称</span>
          <input class="name-input" v-model="name" maxlength="30" placeholder="例如：厨房">
        </label>

        <div class="section-head">
          <h3>选择来源房间</h3>
          <span class="count-pill" :class="{ready:selected.length>=2}">已选 {{selected.length}}</span>
        </div>

        <div class="option-list">
          <label class="option-row" v-for="s in options" :key="s.key" :class="{taken:!!s.owner, checked:selected.includes(s.key)}">
            <input type="checkbox" v-model="selected" :value="s.key" :disabled="!!s.owner">
            <span class="option-main">
              <span class="brand-tag">{{s.brand}}</span>
              <span class="option-name">{{s.name}}</span>
            </span>
            <small class="option-meta">
              {{s.owner?'已合并至 '+s.owner:sources.has(s.key)?sources.get(s.key)?.count+' 台':'暂未找到'}}
            </small>
          </label>
        </div>
      </div>

      <div class="sticky-footer">
        <span class="status-hint" :class="{valid:!problem}">{{problem || '已选 '+selected.length+' 个来源房间'}}</span>
        <button class="btn-primary" :disabled="!!problem">保存合并</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.manager {
  margin: 12px auto 0;
  max-width: 680px;
  overflow-wrap: anywhere;
}

.nav-row {
  margin-bottom: 14px;
}

.back-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 8px 14px 8px 10px;
  border-radius: var(--radius-pill);
  background: var(--surface-glass);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-xs);
  color: var(--ink-primary);
  font-size: 14px;
  font-weight: 600;
}

.title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 8px;
}

h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.subtitle {
  margin: 0 0 16px;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.add-btn {
  flex-shrink: 0;
}

.empty-card {
  text-align: center;
  padding: 40px 22px;
  border-radius: var(--radius-lg);
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm);
}

.empty-icon {
  display: inline-grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 18px;
  background: var(--teal-100);
  color: var(--teal-700);
  margin-bottom: 12px;
}

.empty-card h3 {
  margin: 0 0 6px;
  font-size: 17px;
  color: var(--ink-primary);
}

.empty-card p {
  margin: 0 auto 20px;
  max-width: 300px;
  font-size: 13.5px;
  color: var(--ink-secondary);
}

.group-card,
.form-card {
  padding: 14px 15px;
  border-radius: 18px;
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm);
  margin-bottom: 10px;
}

.group-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.group-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: var(--teal-100);
  color: var(--teal-700);
  flex: none;
}

.group-head h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
  color: var(--ink-primary);
  flex: 1;
}

.count-pill {
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.count-pill.ready {
  background: var(--teal-100);
  color: var(--teal-700);
}

.member-list {
  background: var(--surface-soft);
  border-radius: var(--radius-md);
  padding: 4px 12px;
}

.member-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 0;
  font-size: 14px;
}

.member-row + .member-row {
  border-top: 1px solid var(--border-subtle);
}

.member-name {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.brand-tag {
  flex: none;
  font-size: 11.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 7px;
  background: var(--surface);
  color: var(--teal-700);
  border: 1px solid var(--border-subtle);
}

.member-count {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.member-count.missing {
  color: var(--ink-muted);
  font-weight: 500;
}

.card-actions {
  display: flex;
  gap: 10px;
  margin-top: 14px;
}

.action-btn {
  padding: 8px 15px;
  font-size: 13.5px;
}

.field-label {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  margin-bottom: 18px;
}

.name-input {
  display: block;
  width: 100%;
  margin-top: 8px;
  padding: 12px 14px;
  border: 1.5px solid var(--border-default);
  border-radius: 14px;
  background: var(--surface-soft);
  font-size: 16px;
  color: var(--ink-primary);
  transition: border-color var(--t-fast) ease, background-color var(--t-fast) ease, box-shadow var(--t-fast) ease;
}

.name-input:focus {
  outline: none;
  background: var(--surface);
  border-color: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(24, 134, 118, 0.14);
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.section-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--ink-primary);
}

.option-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.option-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 13px;
  border-radius: 14px;
  background: var(--surface-soft);
  border: 1.5px solid transparent;
  cursor: pointer;
  transition: background-color var(--t-fast) ease, border-color var(--t-fast) ease;
}

.option-row.checked {
  background: var(--teal-50);
  border-color: rgba(20, 110, 99, 0.32);
}

.option-row.taken {
  opacity: 0.56;
  cursor: default;
}

.option-row input {
  width: 19px;
  height: 19px;
  accent-color: var(--teal-700);
  flex-shrink: 0;
  margin: 0;
}

.option-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.option-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-meta {
  font-size: 12.5px;
  color: var(--ink-muted);
  flex-shrink: 0;
  max-width: 44%;
  text-align: right;
}

.sticky-footer {
  position: sticky;
  bottom: calc(14px + env(safe-area-inset-bottom));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px 12px 18px;
  border-radius: 22px;
  background: var(--surface-glass-strong);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-md);
}

.status-hint {
  font-size: 13.5px;
  color: var(--ink-secondary);
}

.status-hint.valid {
  color: var(--teal-700);
  font-weight: 600;
}
</style>
