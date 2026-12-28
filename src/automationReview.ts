import {fryerPhase,fryerPhases} from './fryerRules'
import {allActions} from './automationOptions'
import {haAutomations, haSendWsMessage} from './home'
import {describeTrigger, loadHaAutomation, toHaConditions, type SmartAutomationDraft, type SmartTrigger, type SmartAction} from './automationApi'

function triggerKey(t: SmartTrigger) {
  if(t.type==='fryer')return [t.entityId,t.phase,t.phase==='remaining'?t.minutes:''].join(':')
  if (t.type === 'time') return 'time:' + t.at
  if (t.type === 'sun') return t.event + ':' + t.offsetMinutes
  if (t.type === 'numeric') return [t.entityId,t.attribute,t.direction,t.value,t.upper].join(':')
  return t.entityId + ':' + (t.type === 'presence' ? (t.occupied ? 'on' : 'off') : t.state)
}

function actionKeys(a: SmartAction): string[] {
  if (a.type === 'delay') return []
  if (a.type === 'notify') return ['notify:' + a.title + ':' + a.body]
  if (a.type === 'vacuum') return [a.entityId + ':' + a.command]
  if (a.type === 'appliance') return [a.entityId + ':' + a.service + ':' + JSON.stringify(a.data ?? {})]
  return a.entityIds.map(id => id + ':' + a.state)
}

function overlap(a: SmartAutomationDraft, b: SmartAutomationDraft) {
  const x = a.window, y = b.window
  if (x.weekdays.length && y.weekdays.length && !x.weekdays.some(d => y.weekdays.includes(d))) return false
  if (x.mode === 'custom' && y.mode === 'custom') {
    const spans = (w: typeof x) => w.after < w.before ? [[w.after, w.before]] : [['00:00', w.before], [w.after, '24:00']]
    if (!spans(x).some(([l,r]) => spans(y).some(([s,e]) => l! < e! && s! < r!))) return false
  }
  return a.triggers.some(t => b.triggers.some(u => triggerKey(t) === triggerKey(u)))
}

interface ExistingRule {
  draft: SmartAutomationDraft
  enabled: boolean
  exact: boolean
  source: string
}
export interface RuleDecision {
  index: number
  incoming: SmartAutomationDraft
  matches: ExistingRule[]
  choice: string
}

// 只允许对单个传感器的普通灯光规则提出覆盖，不把提醒、延时或其他动作一起抹掉。
function presenceSignature(d: SmartAutomationDraft, isLamp: (id: string) => boolean) {
  const t = d.triggers[0]
  if (d.cooldown || d.daily || d.slots?.length || d.pauseUntil && d.pauseUntil>Date.now()/1000 || d.triggers.length !== 1 || t?.type !== 'presence' || !d.actions.length) return
  const lamps: string[] = []
  for (const a of d.actions) {
    if ((a.type !== 'light' && a.type !== 'switch') || !a.entityIds.length || !a.entityIds.every(isLamp)) return
    const brightness = a.type === 'light' ? a.brightnessPct : undefined
    for (const id of a.entityIds) lamps.push([id, a.state, brightness].join(':'))
  }
  const w = d.window
  const days = w.weekdays.length === 7 ? [] : [...w.weekdays].sort()
  const window = w.mode === 'custom' ? [w.after, w.before] : w.mode === 'lux' ? [w.lux?.id, w.lux?.below] : []
  return JSON.stringify([triggerKey(t), t.forMinutes, w.mode, days, window, lamps.sort()])
}

export async function checkConflicts(drafts: SmartAutomationDraft[], isLamp: (id: string) => boolean) {
  const decisions: RuleDecision[] = drafts.map((incoming,index) => ({index, incoming, matches: [], choice: ''}))
  const warnings = new Set<string>()
  const queue = haAutomations.value.filter(r => !drafts.some(d => d.entityId === r.id || d.configId === r.configId))
  let skipped = 0
  async function scan() {
    while (queue.length) {
      const rule = queue.shift()!
      try {
        const {draft, unsupported, source} = await loadHaAutomation(rule.id, rule.configId, rule.name, id => id)
        if (unsupported) skipped++
        if(draft.daily && drafts.some(d=>d.daily?.id===draft.daily?.id)) throw new Error('counter_conflict')
        const keys = new Set(allActions(draft).flatMap(actionKeys))
        const existing = !unsupported && presenceSignature(draft, isLamp)
        for (const decision of decisions) {
          const d = decision.incoming
          if (!overlap(d, draft)) continue
          const signature = !d.configId && !d.entityId && presenceSignature(d, isLamp)
          if (signature && existing && rule.isQiguang && rule.configId === draft.configId && source) {
            decision.matches.push({draft, source, exact: signature === existing, enabled: rule.enabled})
            continue
          }
          for (const key of allActions(d).flatMap(actionKeys)) {
            const opposite = key.replace(/:(on|off)$/, (_, v) => v === 'on' ? ':off' : ':on')
            const tag = opposite !== key && keys.has(opposite) ? '开关方向相反' : keys.has(key) ? '动作可能重复' : ''
            if (tag) warnings.add('「' + d.name + '」与「' + rule.name + '」' + tag + (rule.enabled ? '' : '（已停用）'))
          }
        }
      } catch(e) { if(e instanceof Error && e.message==='counter_conflict')throw new Error('计数器已用于「'+rule.name+'」，请为本规则选择独立计数器'); skipped++ }
    }
  }
  await Promise.all([scan(), scan(), scan()])
  if (skipped) warnings.add(skipped + ' 条高级或不可读规则未能完整检查')
  const choices = decisions.filter(d => d.matches.length)
  for (const d of choices) {
    d.matches.sort((a,b) => Number(b.exact) - Number(a.exact) || a.draft.name.localeCompare(b.draft.name, 'zh-CN'))
    if (d.matches.some(m => m.exact)) d.choice = 'skip'
  }
  return {warnings: [...warnings], choices}
}

export async function resolveDecisions(drafts: SmartAutomationDraft[], decisions: RuleDecision[]) {
  const result = [...drafts]
  const skipped = new Set<number>()
  for (const {index, choice, matches} of decisions) {
    if (choice === 'new') continue
    if (choice === 'skip') {
      skipped.add(index)
      continue
    }
    const match = matches.find(m => m.draft.entityId === choice)
    const old = match?.draft
    const current = haAutomations.value.find(r => r.id === choice && r.configId === old?.configId && r.isQiguang)
    if (!current || !match || !old?.configId) throw new Error('请选择保留、另建或覆盖现有规则')
    const latest = await loadHaAutomation(current.id, current.configId, current.name, id => id)
    if (latest.unsupported || latest.source !== match.source) throw new Error('原规则已变化，请重新检查后保存')
    result[index] = {...drafts[index]!, configId: old.configId, entityId: current.id, description: old.description}
  }
  return result.filter((_,i) => !skipped.has(i))
}

type Trace = {
  run_id?: string
  timestamp?: {start?: string}
  trigger?: string
  state?: string
  script_execution?: string
  error?: string
  last_step?: string
}

export async function recentRuns(configId: string, lookup: (id: string) => string) {
  const rows = await haSendWsMessage<Trace[]>({type: 'trace/list', domain: 'automation', item_id: configId})
  return rows.sort((a,b) => (b.timestamp?.start ?? '').localeCompare(a.timestamp?.start ?? '')).slice(0,10).map(row => {
    const source = row.trigger || ''
    const entity = source.match(/\b[a-z_]+\.[a-z0-9_]+\b/i)?.[0]
    const reason = entity ? lookup(entity) + (source.includes('numeric') ? '数值变化' : '状态变化')
      : /sunset/.test(source) ? '日落' : /sunrise/.test(source) ? '日出' : /time/.test(source) ? '定时'
      : source || '服务调用或首次检查'
    const result = row.error || row.script_execution === 'error' ? '执行出错' : row.state === 'running' ? '运行中'
      : row.script_execution === 'finished' ? '流程完成'
      : row.script_execution === 'failed_conditions' || row.last_step?.startsWith('condition/') ? '条件未满足'
      : row.script_execution === 'not_triggered' ? '未触发' : row.script_execution === 'failed_single' ? '已在执行' : '已停止'
    return {id: row.run_id, time: row.timestamp?.start ? new Date(row.timestamp.start).toLocaleString('zh-CN', {hour12:false}) : '时间未知', reason, result}
  })
}

type TraceStep = {
  result?: {result?: boolean, params?: {domain?: string, service?: string}}
  changed_variables?: {trigger?: {platform?: string, entity_id?: string, to_state?: {state?: string,attributes?:Record<string,unknown>}}}
  error?: string
}

// 仅按需取一次详情，不展示原始服务参数或变量。
export async function runDetail(configId: string, runId: string, lookup: (id:string) => string) {
  const data = await haSendWsMessage<{trace?: Record<string, TraceStep[]>}>({
    type: 'trace/get', domain: 'automation', item_id: configId, run_id: runId
  })
  const notes: string[] = []
  let lights = 0, skipped = 0, failed = false
  for (const [path, steps] of Object.entries(data.trace ?? {})) {
    for (const step of steps) {
      const t = step.changed_variables?.trigger
      if (t?.entity_id && t.to_state && path.startsWith('trigger')) {
        const state = t.to_state.state
        const attrs=t.to_state.attributes
        const phase=attrs?.category==='air-fryer' && state==='on' ? fryerPhase(attrs.work_status) : undefined
        const value = phase ? fryerPhases[phase].label : attrs?.category==='air-fryer' ? (state==='off'?'离线':'未知') :
          t.entity_id.startsWith('binary_sensor.') ? state === 'on' ? '开启' : state === 'off' ? '关闭' : state : state
        notes.push(lookup(t.entity_id) + ' → ' + value)
      }
      if (step.error) failed = true
      if (/^condition\/\d+$/.test(path) && step.result?.result === false) notes.push('第 ' + (Number(path.split('/')[1]) + 1) + ' 项生效条件未满足')
      if (/^action\/\d+\/repeat\/sequence\/0\/if\/condition\/0$/.test(path) && step.result?.result === false) skipped++
      const params = step.result?.params
      if (params && (params.domain === 'light' || params.domain === 'switch') && ['turn_on','turn_off'].includes(params.service ?? '')) lights++
    }
  }
  if (lights) notes.push('灯光或开关服务调用 ' + lights + ' 次')
  if (skipped) notes.push('跳过 ' + skipped + ' 次操作')
  if (failed) notes.push('有步骤报错，请在 HA 查看详情')
  return notes.join(' · ') || '追踪中没有更多动作信息'
}

export async function windowStatus(w: SmartAutomationDraft['window']) {
  const checks = toHaConditions(w).filter(c => c.condition !== 'numeric_state')
  const messages: string[] = []
  for (const condition of checks) {
    const res = await haSendWsMessage<{result?: boolean}>({type: 'test_condition', condition})
    messages.push(res.result === true ? '时段满足' : res.result === false ?
      condition.alias === '栖光暗光' ? '当前为白天且光线充足' :
      condition.condition === 'or' ? '当前不是夜间' : '当前星期或时间不在生效范围' : '时段未知')
  }
  return messages
}

type Snapshot = {attributes?:Record<string,unknown>,state: string, last_changed: string, context: {user_id: string | null, parent_id: string | null}}
export function triggerStatus(t: SmartTrigger, read: (id: string) => Snapshot | undefined, now: number) {
  if (t.type === 'time' || t.type === 'sun') return '等待' + describeTrigger(t)
  const s = read(t.entityId)
  const title = describeTrigger(t)
  if (!s || ['unknown', 'unavailable', ''].includes(s.state)) return title + ' · 状态不可用'
  if(t.type==='fryer'){
    if(s.state!=='on') return title+' · 设备离线'
    const phase=fryerPhase(s.attributes?.work_status)
    const seconds=Number(s.attributes?.remain_work_time_sec)
    const current=t.phase==='remaining' && seconds>0 && Number.isFinite(seconds)
      ? '剩余 '+Math.ceil(seconds/60)+' 分钟' : phase ? fryerPhases[phase].label : '状态未知'
    return title+' · 当前'+current+'，等待实际变化'
  }
  if (t.type === 'numeric') {
    const raw=t.attribute?s.attributes?.[t.attribute]:s.state
    const n = Number(raw)
    if(raw==null||!Number.isFinite(n))return title+' · 数值未知'
    const ok = t.direction === 'above' ? n > t.value && (t.upper===undefined||n<t.upper) : n < t.value
    return title + ' · 当前 ' + n + (ok ? t.forMinutes?'，数值符合，持续时间以中枢为准':'，已满足' : '，未满足')
  }
  if(t.type==='device_state' && t.from)return title+' · 当前 '+s.state+'，等待实际转换'
  const target = t.type === 'presence' ? t.occupied ? 'on' : 'off' : t.state
  if (s.state !== target) return title + ' · 当前' + (t.type === 'presence' ? s.state === 'on' ? '有人' : '无人' : s.state)
  const left = Math.ceil((Date.parse(s.last_changed) + t.forMinutes * 60000 - now) / 1000)
  return title + (left > 0 ? ' · 还需持续 ' + left + ' 秒' : ' · 已满足')
}
