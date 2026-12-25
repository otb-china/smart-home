<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {ChevronLeft, Plus, Combine, Check, Trash2} from 'lucide-vue-next'
import type {Group,Source} from './rooms'

const props=defineProps<{groups:Group[], sources:Map<string,Source & {count:number}>}>()
const emit=defineEmits<{save:[groups:Group[]], back:[]}>()
const editing=ref<number|null>(null)
const name=ref('')
const selected=ref<string[]>([])
const confirming=ref('')
let confirmTimer:number|undefined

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
  if(changed.value) return '房间分组已更新，请返回后重新编辑'
  const label=name.value.trim()
  if (!label) return '请输入房间名称'
  if (label==='全屋' || others.value.some(g=>g.name===label)) return '名称已使用'
  if (selected.value.length<2) return '请至少选择 2 个来源'
  if (selected.value.some(key=>!options.value.some(s=>s.key===key && !s.owner))) return '来源已变化，请重选'
  return ''
})

// A remote change can reorder the array while the editor holds an index.
const changed=ref(false)
watch(()=>JSON.stringify(props.groups),()=>{
  if(editing.value!==null) changed.value=true
})

function totalCount(group:Group){
  return group.members.reduce((sum,m)=>sum+(props.sources.get(m.key)?.count ?? 0),0)
}

function edit(index:number) {
  confirming.value=''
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
  if (confirming.value!==group.name) {
    confirming.value=group.name
    window.clearTimeout(confirmTimer)
    confirmTimer=window.setTimeout(()=>{confirming.value=''},3000)
    return
  }
  window.clearTimeout(confirmTimer)
  confirming.value=''
  emit('save',props.groups.filter(g=>g!==group))
}

onBeforeUnmount(()=>window.clearTimeout(confirmTimer))
</script>

<template>
  <div class="manager">
    <!-- Compact 1-row header -->
    <div class="head-bar">
      <button type="button" class="back-icon" :aria-label="editing===null?'返回我的':'返回列表'" @click="editing===null ? emit('back') : editing=null">
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>{{editing===null ? '合并房间' : editing===groups.length ? '新建合并' : '编辑合并'}}</h2>
      <button v-if="editing===null" type="button" class="head-action" @click="edit(groups.length)">
        <Plus :size="15" :stroke-width="2.4"/>新建
      </button>
      <button v-else type="button" class="head-action" :disabled="!!problem" @click="submit">
        保存
      </button>
    </div>

    <template v-if="editing===null">
      <div v-if="!groups.length" class="empty-card">
        <span class="empty-icon"><Combine :size="22"/></span>
        <p>暂无合并房间</p>
        <button type="button" class="btn-primary compact-btn" @click="edit(groups.length)">
          <Plus :size="15"/>新建合并
        </button>
      </div>

      <div v-else class="list-card">
        <div
          v-for="(group,index) in groups"
          :key="group.name"
          class="group-item"
          role="button"
          tabindex="0"
          @click="edit(index)"
          @keydown.enter.prevent="edit(index)"
        >
          <div class="group-top">
            <div class="group-title">
              <b>{{group.name}}</b>
              <small v-if="totalCount(group)">{{totalCount(group)}} 台</small>
            </div>
            <div class="row-actions" @click.stop>
              <button
                type="button"
                class="split-btn"
                :class="{confirm:confirming===group.name}"
                :aria-label="confirming===group.name ? '确认解除'+group.name : '解除'+group.name+'合并'"
                @click="split(group)"
              >
                <template v-if="confirming===group.name">确认解除</template>
                <Trash2 v-else :size="15" :stroke-width="1.9"/>
              </button>
            </div>
          </div>

          <div class="source-tags">
            <span v-for="m in group.members" :key="m.key" class="source-tag" :class="{missing:!sources.has(m.key)}">
              <em>{{sources.get(m.key)?.brand ?? m.brand}}</em>
              <span>{{sources.get(m.key)?.name ?? m.name}}</span>
              <small v-if="sources.has(m.key)">{{sources.get(m.key)?.count}}</small>
            </span>
          </div>
        </div>
      </div>
    </template>

    <form v-else class="editor" @submit.prevent="submit">
      <div class="panel-card">
        <label class="field">
          <span class="field-title">房间名称</span>
          <input class="name-input" v-model="name" maxlength="30" placeholder="例如：厨房">
        </label>
      </div>

      <div class="panel-card">
        <div class="section-head">
          <span>选择来源房间</span>
          <small :class="{ready:selected.length>=2}">已选 {{selected.length}}</small>
        </div>
        <div class="option-list">
          <label
            v-for="s in options"
            :key="s.key"
            class="option-row"
            :class="{taken:!!s.owner, checked:selected.includes(s.key)}"
          >
            <input class="sr-check" type="checkbox" v-model="selected" :value="s.key" :disabled="!!s.owner">
            <span class="check-dot" aria-hidden="true">
              <Check v-if="selected.includes(s.key)" :size="12" :stroke-width="3"/>
            </span>
            <span class="option-brand">{{s.brand}}</span>
            <span class="option-name">{{s.name}}</span>
            <small class="option-meta">
              {{s.owner ? '已合并至 '+s.owner : sources.has(s.key) ? sources.get(s.key)?.count+' 台' : '未找到'}}
            </small>
          </label>
        </div>
      </div>

      <p v-if="problem" class="form-hint">{{problem}}</p>
    </form>
  </div>
</template>

<style scoped>
.manager {
  margin: 6px auto 0;
  max-width: 640px;
  overflow-wrap: anywhere;
}

.head-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.back-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ink-primary);
  flex: none;
}

.head-bar h2 {
  margin: 0;
  flex: 1;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.head-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 7px 14px;
  border-radius: var(--radius-pill);
  background: var(--teal-700);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  flex: none;
}

.head-action:disabled {
  background: #cdd8da;
  color: #ffffff;
  opacity: 0.75;
}

.empty-card {
  text-align: center;
  padding: 32px 20px;
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.76);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  box-shadow: var(--card-ring), 0 8px 24px rgba(15, 45, 58, 0.06);
}

.empty-icon {
  display: inline-grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: var(--teal-100);
  color: var(--teal-700);
  margin-bottom: 10px;
}

.empty-card p {
  margin: 0 auto 16px;
  font-size: 13px;
  color: var(--ink-secondary);
}

.compact-btn {
  padding: 9px 18px;
  font-size: 13.5px;
}

.list-card,
.panel-card {
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.76);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  box-shadow: var(--card-ring), 0 8px 24px rgba(15, 45, 58, 0.06);
  overflow: hidden;
  margin-bottom: 10px;
}

.group-item {
  position: relative;
  padding: 14px 16px;
  cursor: pointer;
  transition: background-color 140ms ease;
}

.group-item + .group-item::before {
  content: '';
  position: absolute;
  top: 0;
  left: 16px;
  right: 16px;
  height: 1px;
  background: rgba(20, 56, 60, 0.065);
}

.group-item:hover {
  background: rgba(18, 60, 64, 0.03);
}

.group-item:active {
  background: rgba(18, 60, 64, 0.055);
}

.group-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 9px;
}

.group-title {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.group-title b {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.group-title small {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

.row-actions {
  display: inline-flex;
  align-items: center;
  flex: none;
}

.split-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 30px;
  height: 28px;
  padding: 0 7px;
  border-radius: var(--radius-pill);
  color: var(--ink-muted);
  font-size: 12px;
  font-weight: 600;
  transition: background-color var(--t-fast) ease, color var(--t-fast) ease;
}

.split-btn:hover {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.split-btn.confirm {
  padding: 0 10px;
  background: var(--danger-bg);
  color: var(--danger-text);
}

.source-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.source-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 9px;
  background: rgba(235, 241, 242, 0.78);
  font-size: 12.5px;
  line-height: 1.3;
  color: var(--ink-primary);
}

.source-tag em {
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: var(--teal-700);
}

.source-tag small {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}

.source-tag.missing {
  opacity: 0.6;
}

.form-hint {
  margin: 8px 4px 0;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Editor */
.panel-card {
  padding: 14px 16px;
}

.field {
  display: block;
}

.field-title {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  margin-bottom: 8px;
}

.name-input {
  display: block;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: 12px;
  background: var(--surface-soft);
  font-size: 15px;
  color: var(--ink-primary);
}

.name-input:focus {
  outline: none;
  background: #ffffff;
  border-color: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(24, 134, 118, 0.12);
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.section-head small {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
}

.section-head small.ready {
  color: var(--teal-700);
}

.option-list {
  display: flex;
  flex-direction: column;
}

.option-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 2px;
  cursor: pointer;
}

.option-row + .option-row {
  border-top: 1px solid var(--border-subtle);
}

.option-row.taken {
  opacity: 0.45;
  cursor: default;
}

.sr-check {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.check-dot {
  display: grid;
  place-items: center;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 1.5px solid #c3d0d3;
  background: #ffffff;
  color: #ffffff;
  flex: none;
  transition: background-color var(--t-fast) ease, border-color var(--t-fast) ease;
}

.option-row.checked .check-dot {
  background: var(--teal-600);
  border-color: var(--teal-600);
}

.option-brand {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--teal-700);
  flex: none;
}

.option-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-meta {
  font-size: 12px;
  color: var(--ink-muted);
  flex: none;
}
</style>
