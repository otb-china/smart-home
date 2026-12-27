<script setup lang="ts">
import {computed} from 'vue'
import type {RuleHealth} from './ruleHealth'
import {controlSamples} from './controlFeedback'
defineProps<{health: RuleHealth}>()
function average(field:'response'|'confirmed') {
  const values=controlSamples.value.flatMap(s=>s[field]===undefined?[]:[s[field]])
  return values.length ? Math.round(values.reduce((x,y)=>x+y,0)/values.length)+' ms · '+values.length+' 次' : '暂无样本'
}
const recent=computed(()=>controlSamples.value.slice(0,5))
const labels:Record<string,string>={light:'灯光',switch:'开关',vacuum:'扫地机',climate:'空调',fan:'风扇',humidifier:'加湿器',
  water_heater:'热水器',media_player:'影音',cover:'窗帘',select:'选项',number:'数值',button:'按钮',haier:'海尔'}
</script>

<template>
  <section class="brands-panel diagnostics">
    <div><strong>自动化自检</strong><button :disabled="health.checking || !health.ready" @click="health.refresh">重新检查</button></div>
    <p v-if="!health.ready">实时状态尚未同步，恢复后自动检查。</p>
    <p v-else-if="health.checking" role="status">正在核对设备和最近执行记录…</p>
    <template v-else>
      <p>已检查 {{health.count}} 条启用中的栖光规则{{health.count && !health.report.lines.length ? '，未发现异常' : ''}}</p>
      <p v-for="line in health.report.lines" :key="line">{{line}}</p>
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
