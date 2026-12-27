<script setup lang="ts">
import {ref,shallowRef,onBeforeUnmount,watch} from 'vue'
import {notice,type HaAutomation} from './home'
import {loadHaAutomation,upgradePayload,upgradeRule,describeTrigger,describeAction} from './automationApi'

const props=defineProps<{rules:HaAutomation[],online:boolean,lookup:(id:string)=>string}>()
const emit=defineEmits<{updated:[]}>()
type Candidate={rule:HaAutomation,source:string,summary:string}
const choices=shallowRef<Candidate[]>([])
const ids=ref<string[]>([])
const phase=ref<'closed'|'loading'|'select'|'confirm'|'saving'>('closed')
const message=ref('')
let version=0
function close(){
  version++
  phase.value='closed'
  ids.value=[]
  choices.value=[]
}
watch(()=>props.online,close)
onBeforeUnmount(close)
async function scan(){
  close()
  const key=version
  phase.value='loading'
  const rows:Candidate[]=[]
  let skipped=0
  for(const rule of props.rules) {
    if(version!==key) return
    try {
      const res=await loadHaAutomation(rule.id,rule.configId,rule.name,props.lookup)
      if(res.recovery && !res.needsPresenceGuard) continue
      if(!res.source||!upgradePayload(rule,res)){skipped++;continue}
      rows.push({rule,source:res.source,summary:describeTrigger(res.draft.triggers[0]!)+' · '+describeAction(res.draft.actions[0]!)})
    } catch {skipped++}
  }
  if(version!==key) return
  if(!rows.length){
    close()
    emit('updated')
    if(skipped) notice.value='未能核对规则，正在刷新列表'
    return
  }
  choices.value=rows
  message.value='请选择要升级的规则。'+(skipped?'已跳过 '+skipped+' 条不适用或无法核对的规则。':'')
  phase.value='select'
}
async function apply(){
  if(phase.value!=='confirm'||!props.online) return
  phase.value='saving'
  const key=version
  let done=0
  const failed:string[]=[]
  for(const {rule,source} of choices.value.filter(c=>ids.value.includes(c.rule.id))){
    if(key!==version) return
    try {await upgradeRule(rule,source);done++} catch {failed.push(rule.name)}
  }
  if(key!==version) return
  notice.value='已升级 '+done+' 条。'+(failed.length?'以下规则未确认成功，请重新检查：'+failed.join('、'):'')
  close()
  emit('updated')
}
</script>
<template>
  <button v-if="phase==='closed' && rules.length" class="upgrade" :disabled="!online" @click="scan">升级旧规则（{{rules.length}}）</button>
  <div v-else-if="phase!=='closed'" class="panel">
    <strong>升级人在灯光规则</strong>
    <p v-if="phase==='loading'">正在读取原配置…</p>
    <p v-else-if="phase==='saving'">正在逐条核对并升级…</p>
    <template v-else>
      <p>{{phase==='confirm'?'请确认以下 '+ids.length+' 条规则':message}}</p>
      <template v-if="choices.length">
        <p>升级会开启恢复检查，感应复核组件报告冲突时暂停联动。中枢重启后复查，持续无人时每两分钟检查漏关的灯，识别到手动操作后保护 5 分钟。</p>
        <p>旧版未记录关闭原因。如果曾主动关闭恢复检查，请保留未选中状态。</p>
        <label v-for="c in choices.filter(c=>phase==='select'||ids.includes(c.rule.id))" :key="c.rule.id">
          <input v-model="ids" type="checkbox" :disabled="phase==='confirm'" :value="c.rule.id"/>
          <span>{{c.rule.name}}{{c.rule.enabled?'':'（已停用）'}}<small>{{c.summary}}</small></span>
        </label>
        <button v-if="phase==='select'" :disabled="!ids.length" @click="phase='confirm'">核对所选 {{ids.length}} 条</button>
        <template v-else><button @click="apply">确认升级</button><button @click="phase='select'">返回选择</button></template>
      </template>
    </template>
    <button v-if="phase!=='saving'" @click="close">关闭</button>
  </div>
</template>
<style scoped>
button{font-size:13px;color:var(--teal-700);padding:9px;font-weight:600}
button:disabled{opacity:.45}
.upgrade{margin-left:auto}
.panel{padding:14px;border-radius:16px;background:var(--surface-soft);font-size:14px}
p,small{display:block;color:var(--ink-muted);line-height:1.6;font-size:12px}
label{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--border-subtle)}
</style>
