<script setup lang="ts">
import {computed} from 'vue'
import {
  ChevronLeft, Radio, ShieldCheck, AlertTriangle, RefreshCw, Activity, Download
} from 'lucide-vue-next'
import type {RuleHealth} from './ruleHealth'
import {controlSamples} from './controlFeedback'

const props = defineProps<{
  appVersion: string
  online: boolean
  usingLan: boolean
  hubUrl: string
  hubRouteText: string
  health: RuleHealth
  isDev: boolean
  exportingSnapshot: boolean
}>()

const emit = defineEmits<{
  back: []
  exportSnapshot: []
  exitDev: []
}>()

const DOMAIN_LABELS: Record<string, string> = {
  light: '灯光',
  switch: '开关',
  vacuum: '扫地机',
  climate: '空调',
  fan: '风扇',
  humidifier: '加湿器',
  water_heater: '热水器',
  media_player: '影音',
  cover: '窗帘',
  select: '选项',
  number: '数值',
  button: '按钮',
  haier: '海尔'
}

function metricOf(field: 'response' | 'confirmed') {
  const values = controlSamples.value.flatMap(s => s[field] === undefined ? [] : [s[field]])
  if (!values.length) return {value: '暂无样本', count: ''}
  const avg = Math.round(values.reduce((x, y) => x + y, 0) / values.length)
  return {value: `${avg} ms`, count: `${values.length} 次`}
}

const responseStat = computed(() => metricOf('response'))
const confirmedStat = computed(() => metricOf('confirmed'))
const recentSamples = computed(() => controlSamples.value.slice(0, 5))

const routeParts = computed(() => {
  const raw = props.hubRouteText || ''
  const [primary, ...rest] = raw.split(' · ')
  return {
    badge: primary || (props.online ? '在线' : '未连接'),
    detail: rest.join(' · ')
  }
})

const hasIssues = computed(() => props.health.report.lines.length > 0)
const healthSummary = computed(() => {
  if (!props.health.ready) return '实时状态尚未同步，恢复后自动检查'
  if (props.health.checking) return '正在核对设备与最近执行记录…'
  if (!props.health.count) return '暂无启用中的栖光规则'
  if (hasIssues.value) return `检查 ${props.health.count} 条规则，发现 ${props.health.report.lines.length} 项异常`
  return `已检查 ${props.health.count} 条启用中规则，未发现异常`
})
</script>

<template>
  <div class="dev-page">
    <div class="head-bar">
      <button type="button" class="back-icon" aria-label="返回我的" @click="emit('back')">
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>开发者</h2>
      <span class="head-ver">v{{appVersion}}</span>
    </div>

    <!-- 1. 连接链路 -->
    <p class="dev-sec-title">连接状态</p>
    <section class="dev-card">
      <div class="dev-row">
        <span class="dev-ico" :class="online ? 'tone-teal' : 'tone-muted'" aria-hidden="true">
          <Radio :size="16" :stroke-width="1.95"/>
        </span>
        <div class="dev-copy">
          <b>当前链路</b>
          <small>{{routeParts.detail || hubUrl || '未配置中枢地址'}}</small>
        </div>
        <span class="dev-pill" :class="{ok: online && usingLan, neutral: !online || !usingLan}">
          {{routeParts.badge}}
        </span>
      </div>
      <div v-if="routeParts.detail && hubUrl" class="dev-sub-row">
        <span>中枢地址</span>
        <small>{{hubUrl}}</small>
      </div>
    </section>

    <!-- 2. 自动化自检 -->
    <p class="dev-sec-title">规则诊断</p>
    <section class="dev-card">
      <div class="dev-row">
        <span class="dev-ico" :class="hasIssues ? 'tone-amber' : 'tone-teal'" aria-hidden="true">
          <AlertTriangle v-if="hasIssues" :size="16" :stroke-width="1.95"/>
          <ShieldCheck v-else :size="16" :stroke-width="1.95"/>
        </span>
        <div class="dev-copy">
          <b>自动化自检</b>
          <small :class="{warn: hasIssues}">{{healthSummary}}</small>
        </div>
        <button
          type="button"
          class="dev-action-pill"
          :disabled="health.checking || !health.ready"
          @click="health.refresh"
        >
          <RefreshCw :size="12.5" :stroke-width="2.1" :class="{spinning: health.checking}"/>
          <span>{{health.checking ? '检查中' : '重新检查'}}</span>
        </button>
      </div>

      <ul v-if="health.ready && !health.checking && hasIssues" class="dev-issue-list">
        <li v-for="line in health.report.lines" :key="line">{{line}}</li>
      </ul>
    </section>

    <!-- 3. 控制耗时 -->
    <p class="dev-sec-title">调用监控</p>
    <section class="dev-card dev-stats-card">
      <div class="dev-card-head">
        <span class="dev-ico tone-sky" aria-hidden="true">
          <Activity :size="16" :stroke-width="1.95"/>
        </span>
        <div class="dev-copy">
          <b>控制耗时</b>
          <small>本页最近 50 次调用，状态以中枢回报为准</small>
        </div>
      </div>

      <div class="dev-metric-grid">
        <div class="dev-metric">
          <span>服务平均响应</span>
          <b>{{responseStat.value}}</b>
          <small v-if="responseStat.count">{{responseStat.count}}</small>
        </div>
        <div class="dev-metric">
          <span>状态平均回报</span>
          <b>{{confirmedStat.value}}</b>
          <small v-if="confirmedStat.count">{{confirmedStat.count}}</small>
        </div>
      </div>

      <div v-if="recentSamples.length" class="dev-sample-list">
        <div v-for="(s, idx) in recentSamples" :key="idx" class="dev-sample-row">
          <span class="sample-name">{{DOMAIN_LABELS[s.domain] || '设备'}} · {{s.result}}</span>
          <b class="sample-val">
            {{s.confirmed !== undefined ? `回报 ${s.confirmed} ms` : s.response !== undefined ? `响应 ${s.response} ms` : '—'}}
          </b>
        </div>
      </div>
    </section>

    <!-- 4. 本地开发工具（仅本地 pnpm dev 可见） -->
    <template v-if="isDev">
      <p class="dev-sec-title">本地开发</p>
      <section class="dev-card">
        <button
          type="button"
          class="dev-row dev-row-btn"
          :disabled="!online || exportingSnapshot"
          @click="emit('exportSnapshot')"
        >
          <span class="dev-ico tone-indigo" aria-hidden="true">
            <Download :size="16" :stroke-width="1.95"/>
          </span>
          <span class="dev-copy">
            <b>导出设备结构</b>
            <small>保存当前 HA 全量设备快照到本机开发文件</small>
          </span>
          <span class="dev-action-pill">
            {{exportingSnapshot ? '导出中…' : '导出'}}
          </span>
        </button>
      </section>
    </template>

    <div class="dev-foot">
      <button type="button" class="dev-exit-btn" @click="emit('exitDev')">
        隐藏开发者入口
      </button>
    </div>
  </div>
</template>

<style scoped>
.dev-page {
  margin: 0 auto;
  max-width: 640px;
  display: flex;
  flex-direction: column;
  padding-bottom: calc(32px + env(safe-area-inset-bottom));
}

.head-bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 calc(-1 * var(--shell-x)) 4px;
  padding: calc(14px + env(safe-area-inset-top)) var(--shell-x) 10px;
  background: rgba(237, 242, 242, 0.88);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.back-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 50%;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: var(--card-ring), var(--shadow-xs);
}

.head-bar h2 {
  flex: 1;
  margin: 0;
  font-size: 19px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.head-ver {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.dev-sec-title {
  margin: 14px 4px 7px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
}

.dev-card {
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.dev-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 15px;
  width: 100%;
  text-align: left;
}

.dev-row-btn {
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.dev-row-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.dev-ico {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  flex: none;
}

.dev-ico.tone-teal {
  background: #e6f4f0;
  color: var(--teal-700);
}

.dev-ico.tone-sky {
  background: #e9f2fb;
  color: #2f6ea8;
}

.dev-ico.tone-amber {
  background: #fcf1e1;
  color: #b56c16;
}

.dev-ico.tone-indigo {
  background: #eef0fb;
  color: #4d5ba6;
}

.dev-ico.tone-muted {
  background: #eef2f3;
  color: var(--ink-muted);
}

.dev-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dev-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.dev-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.dev-copy small.warn {
  color: #b56c16;
}

.dev-pill {
  flex: none;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
}

.dev-pill.ok {
  background: #e6f4f0;
  color: var(--teal-700);
}

.dev-pill.neutral {
  background: #eff3f4;
  color: var(--ink-secondary);
}

.dev-sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 15px 12px;
  border-top: 1px solid var(--border-subtle);
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.dev-sub-row small {
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-action-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-radius: 999px;
  background: #eef5f4;
  color: var(--teal-700);
  font-size: 12px;
  font-weight: 600;
}

.dev-action-pill:disabled {
  opacity: 0.45;
  cursor: default;
}

.dev-issue-list {
  margin: 0;
  padding: 2px 15px 14px 61px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.dev-issue-list li {
  font-size: 12.5px;
  line-height: 1.45;
  color: #9c5b10;
  overflow-wrap: anywhere;
}

.dev-stats-card {
  padding: 14px 15px 15px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dev-card-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dev-metric-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.dev-metric {
  border-radius: 14px;
  background: #f5f7f8;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.dev-metric span {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.dev-metric b {
  font-size: 18px;
  font-weight: 650;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.dev-metric small {
  font-size: 11px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.dev-sample-list {
  border-top: 1px solid var(--border-subtle);
  padding-top: 6px;
  display: flex;
  flex-direction: column;
}

.dev-sample-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 2px;
  font-size: 12.5px;
}

.dev-sample-row + .dev-sample-row {
  border-top: 1px solid var(--border-subtle);
}

.sample-name {
  color: var(--ink-secondary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sample-val {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-primary);
  font-variant-numeric: tabular-nums;
}

.dev-foot {
  display: flex;
  justify-content: center;
  margin-top: 22px;
}

.dev-exit-btn {
  padding: 8px 18px;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 12.5px;
  font-weight: 500;
}

.spinning {
  animation: dev-spin 0.9s linear infinite;
}

@keyframes dev-spin {
  to { transform: rotate(360deg); }
}
</style>
