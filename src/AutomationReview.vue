<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue'
import {haAutomations, automationState, status} from './home'
import {recentRuns, runDetail, triggerStatus, windowStatus} from './automationReview'
import type {SmartAutomationDraft} from './automationApi'

const props = defineProps<{draft: SmartAutomationDraft, lookup: (id:string) => string, unsupported: boolean}>()
const rule = computed(() => haAutomations.value.find(r => r.id === props.draft.entityId))
const now = ref(Date.now())
const clock = window.setInterval(() => { now.value = Date.now() }, 5000)
onBeforeUnmount(() => window.clearInterval(clock))
const times = ref<string[]>([])
const runs = ref<Awaited<ReturnType<typeof recentRuns>>>([])
const hint = ref('')
const refresh = ref(0)
const details = ref<Record<string,string>>({})
async function showDetail(id: string) {
  const configId = props.draft.configId
  if (!configId || details.value[id]) return
  const current = details.value
  current[id] = '读取详情…'
  try {
    current[id] = await runDetail(configId, id, props.lookup)
  } catch {
    current[id] = '详情已过期或暂不可用'
  }
}
watch(() => [JSON.stringify(props.draft.window), status.value, Math.floor(now.value/60000), refresh.value], async (_,__,cleanup) => {
  let active = true
  cleanup(() => { active = false })
  times.value = []
  if (status.value !== '已连接' || props.unsupported) return
  try {
    const data = await windowStatus(props.draft.window)
    if (active) times.value = data
  } catch { if (active) times.value = ['时段暂无法核对'] }
}, {immediate:true})
watch(() => [props.draft.configId, rule.value?.lastTriggered, rule.value?.running, refresh.value, status.value], async (_,__,cleanup) => {
  let active = true
  cleanup(() => { active = false })
  runs.value = []
  details.value = {}
  const id = props.draft.configId
  if (!id || status.value !== '已连接') { hint.value = '暂无法获取记录'; return }
  hint.value = '读取中…'
  try {
    const rows = await recentRuns(id, props.lookup)
    if (!active) return
    runs.value = rows
    hint.value = rows.length ? '' : '中枢暂无记录'
  } catch { if (active) hint.value = '无法读取 HA 追踪，请检查权限或连接' }
}, {immediate:true})

const lines = computed(() => {
  if (status.value !== '已连接') return ['中枢离线，暂无法判断']
  if (props.unsupported) return ['高级规则请在 HA 中诊断']
  const d = props.draft
  const out = d.triggers.map(t => triggerStatus(t, automationState, now.value))
  if (rule.value && !rule.value.enabled) out.unshift('规则已停用')
  if(d.pauseUntil && d.pauseUntil>now.value/1000) out.unshift('暂停至 '+new Date(d.pauseUntil*1000).toLocaleString('zh-CN'))
  if(d.triggers.length>1) out.unshift(d.matchAll?'需要全部满足':'满足任一即可')
  out.push(...times.value)
  const lux = d.window.lux
  if (d.window.mode === 'lux' && lux) {
    const v = automationState(lux.id)?.state
    out.push(!v || !Number.isFinite(Number(v)) || Number(v) < 0 ? '光照不可用，暂停触发'
      : '当前 ' + v + ' lx，' + (Number(v) < lux.below ? '光照条件满足' : '未低于 ' + lux.below + ' lx'))
  }
  if(d.slots?.length) {out.push('分时动作请使用下方模拟核对');return out}
  for (const a of d.actions) {
    if (a.type !== 'light') continue
    let unchanged = 0, held = 0, missing = 0
    for (const id of a.entityIds) {
      const s = automationState(id)
      if (!s || !['on','off'].includes(s.state)) { missing++; continue }
      if (s.state === a.state && (a.brightnessPct == null || id.startsWith('switch.'))) unchanged++
      if (a.state === 'on' && s.state === 'off' && s.context.user_id && !s.context.parent_id &&
          now.value - Date.parse(s.last_changed) < 300000) held++
    }
    if (held) out.push(held + ' 盏灯刚手动关闭，处于 5 分钟保护期')
    if (unchanged) out.push(unchanged + ' 盏灯已是目标状态')
    if (missing) out.push(missing + ' 盏灯状态不可用')
  }
  return out
})
</script>

<template>
  <details class="review" open>
    <summary>当前条件诊断</summary>
    <p v-for="(line,i) in lines" :key="i">{{line}}</p>
    <small>按编辑中的条件核对，满足条件不代表已经执行。</small>
  </details>
  <details v-if="draft.configId" class="review">
    <summary>最近执行记录 · {{runs.length}}</summary>
    <button type="button" @click="refresh++">刷新记录</button>
    <p v-if="hint">{{hint}}</p>
    <p v-for="(run,i) in runs" :key="run.id ?? i">
      {{run.time}} · {{run.result}}<br>{{run.reason}}
      <button v-if="run.id && !details[run.id]" type="button" @click="showDetail(run.id)">查看详情</button>
      <small v-if="run.id && details[run.id]">{{details[run.id]}}</small>
    </p>
    <small>来自 HA 追踪。流程完成可能包含跳过的动作，设备状态以实际回报为准。</small>
  </details>
</template>

<style scoped>
.review {background:white;border-radius:18px;padding:14px;font-size:13px;line-height:1.6;overflow-wrap:anywhere}
summary {font-size:14px;font-weight:650;cursor:pointer}
p {margin:8px 0}
small {display:block;color:var(--ink-muted);font-size:12px}
button {border:0;padding:8px;background:none;color:#17635b}
</style>
