<script setup lang="ts">
import {allActions} from './automationOptions'
import {computed, ref, watch, onBeforeUnmount} from 'vue'
import {automationState, cards, haAutomations, status, statesLoaded} from './home'
import {controlSamples} from './controlFeedback'
import {loadHaAutomation} from './automationApi'
import {presenceLight} from './automationLighting'
import {recentRuns} from './automationReview'

const checking=ref(false)
const lines=ref<string[]>([])
const count=ref(0)
const ready=computed(()=>status.value==='已连接' && statesLoaded.value)
function average(field:'response'|'confirmed') {
  const values=controlSamples.value.flatMap(s=>s[field]===undefined?[]:[s[field]])
  return values.length ? Math.round(values.reduce((x,y)=>x+y,0)/values.length)+' ms · '+values.length+' 次' : '暂无样本'
}
const recent=computed(()=>controlSamples.value.slice(0,5))
const labels:Record<string,string>={light:'灯光',switch:'开关',vacuum:'扫地机',climate:'空调',fan:'风扇',humidifier:'加湿器',
  water_heater:'热水器',media_player:'影音',cover:'窗帘',select:'选项',number:'数值',button:'按钮',haier:'海尔'}
let revision=0
async function scan() {
  const key=++revision
  lines.value=[]
  checking.value=false
  if (!ready.value) return
  checking.value=true
  const queue=haAutomations.value.filter(a=>a.enabled && a.isQiguang)
  count.value=queue.length
  const notes:string[]=[]
  const names=new Map(cards.value.flatMap(c=>c.items.map(i=>[i.id,c.name] as const)))
  const lookup=(id:string)=>names.get(id) ?? '未识别设备'
  const lamps=new Set(cards.value.flatMap(c=>c.items.filter(i=>i.light).map(i=>i.id)))
  async function worker() {
    while(queue.length && key===revision) {
      const auto=queue.shift()!
      const problems=new Set<string>()
      try {
        const {draft:d,unsupported,recovery}=await loadHaAutomation(auto.id,auto.configId,auto.name,lookup)
        if(key!==revision) return
        if(unsupported) problems.add('含高级配置，检查不完整')
        const check=(id:string,kind:string)=>{
          const value=automationState(id)?.state
          if(!value || ['unknown','unavailable'].includes(value)) problems.add(kind+' '+lookup(id)+(value?' 状态不可用':' 已缺失或尚未同步'))
        }
        for(const t of d.triggers) if('entityId' in t) check(t.entityId,'触发设备')
        if(d.window.lux) check(d.window.lux.id,'照度传感器')
        for(const a of allActions(d)) {
          if('entityId' in a) check(a.entityId,'目标')
          if('entityIds' in a) for(const id of a.entityIds) {
            check(id,'目标')
            if(a.type==='light' && !lamps.has(id)) problems.add('请复核灯光绑定')
          }
        }
        const actions=d.actions.map(a=>a.type==='switch' && a.entityIds.every(id=>lamps.has(id)) ? {...a,type:'light' as const} : a)
        if(!unsupported && !recovery && !d.slots?.length && presenceLight(d.triggers,actions)) problems.add('可在「智能」中勾选恢复检查并保存')
      } catch { problems.add('配置读取失败') }
      if(key!==revision) return
      try {
        const runs=await recentRuns(auto.configId,lookup)
        const latest=runs.find(r=>r.result==='执行出错' || r.result==='流程完成')
        if(latest?.result==='执行出错') problems.add(latest.time+' 执行出错')
        if(!runs.length) problems.add('暂无执行记录')
      } catch { problems.add('执行记录不可读') }
      if(problems.size) notes.push(auto.name+' · '+[...problems].join('，'))
    }
  }
  await Promise.all([worker(),worker(),worker()])
  if(key!==revision) return
  lines.value=notes.sort()
  checking.value=false
}
watch(ready,scan,{immediate:true})
onBeforeUnmount(()=>{revision++})
</script>

<template>
  <section class="brands-panel diagnostics">
    <div><strong>自动化自检</strong><button :disabled="checking || !ready" @click="scan">重新检查</button></div>
    <p v-if="!ready">实时状态尚未同步，恢复后自动检查。</p>
    <p v-else-if="checking" role="status">正在核对设备和最近执行记录…</p>
    <template v-else>
      <p>已检查 {{count}} 条启用中的栖光规则{{count && !lines.length ? '，未发现异常' : ''}}</p>
      <p v-for="line in lines" :key="line">{{line}}</p>
    </template>
    <strong>控制耗时</strong>
    <div>服务平均响应<span>{{average('response')}}</span></div>
    <div>状态平均回报<span>{{average('confirmed')}}</span></div>
    <p>本页最近 50 次设备调用，均从发送时计时。状态以中枢回报为准，服务返回不代表设备已动作。</p>
    <div v-for="(s,i) in recent" :key="i">
      {{labels[s.domain] || '设备'}} · {{s.result}}
      <span>{{s.confirmed!==undefined ? '回报 '+s.confirmed+' ms' : s.response!==undefined ? '响应 '+s.response+' ms' : '—'}}</span>
    </div>
  </section>
</template>

<style scoped>
.diagnostics{font-size:13px;color:var(--ink-primary);line-height:1.6}
.diagnostics div{display:flex;justify-content:space-between;gap:6px;margin:4px 0}
.diagnostics p{margin:5px 0 10px;color:var(--ink-muted);overflow-wrap:anywhere}
.diagnostics button{color:var(--teal-700);font-weight:600}
.diagnostics button:disabled{opacity:.5}
</style>
