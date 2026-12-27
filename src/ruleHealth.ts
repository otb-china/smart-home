import {computed, reactive, ref, shallowRef, watch} from 'vue'
import {automationState, cards, haAutomations, registryLoaded, statesLoaded, status, type HaAutomation} from './home'
import {loadHaAutomation} from './automationApi'
import {allActions} from './automationOptions'
import {recentRuns} from './automationReview'

type Config = Awaited<ReturnType<typeof loadHaAutomation>>
type Sample = {run: string, config?: Config, trace?: string, failure?: string}
const runKey = (a: HaAutomation) => JSON.stringify([a.lastTriggered, a.running])
const key = (a: HaAutomation) => JSON.stringify([a.id, a.configId, a.name])

// 仅在「我的」期间共享列表和自检读取。编辑、覆盖和升级仍直接核对 HA 原配置。
export function useRuleHealth(active: () => boolean) {
  const ready = computed(() => active() && status.value === '已连接' && statesLoaded.value && registryLoaded.value)
  const rules = computed(() => ready.value ? haAutomations.value.filter(a => a.enabled && a.isQiguang) : [])
  const configs = new Map<string, Promise<Config>>()
  const samples = shallowRef(new Map<string, Sample>())
  const checking = ref(false)
  const revision = ref(0)
  function read(a: HaAutomation) {
    const id = key(a)
    const cached = configs.get(id)
    if (cached) return cached
    const request = loadHaAutomation(a.id, a.configId, a.name, id => id)
    if (ready.value && a.enabled && a.isQiguang) {
      configs.set(id, request)
      request.catch(() => { if (configs.get(id) === request) configs.delete(id) })
    }
    return request
  }
  function refresh() {
    configs.clear()
    samples.value = new Map()
    revision.value++
  }
  const signature = computed(() => JSON.stringify(rules.value.map(a => [key(a), a.lastTriggered, a.running])))
  watch([ready, signature, revision], ([online], _, cleanup) => {
    let cancelled = false
    const queue = [...rules.value]
    const current = new Set(queue.map(key))
    for (const id of configs.keys()) if (!current.has(id)) configs.delete(id)
    checking.value = online && queue.length > 0
    if (!checking.value) {
      samples.value = new Map()
      return
    }
    const next = new Map<string, Sample>()
    async function worker() {
      while (!cancelled && queue.length) {
        const a = queue.shift()!
        const previous = samples.value.get(key(a))
        if (previous && previous.run === runKey(a)) {
          next.set(key(a), previous)
          continue
        }
        const sample: Sample = {run: runKey(a)}
        try { sample.config = await read(a) } catch { /* 读取权限不足仅在开发者工具提示 */ }
        if (cancelled) return
        try {
          const runs = await recentRuns(a.configId, id => id)
          const last = runs.find(r => r.result === '执行出错' || r.result === '流程完成')
          if (last?.result === '执行出错') sample.failure = last.time + ' 执行出错，请查看执行记录'
          if (!runs.length) sample.trace = '暂无执行记录'
        } catch { sample.trace = '执行记录不可读' }
        next.set(key(a), sample)
      }
    }
    const timer = window.setTimeout(async () => {
      await Promise.all([worker(), worker(), worker()])
      if (!cancelled) {
        samples.value = next
        checking.value = false
      }
    }, 400)
    cleanup(() => { cancelled = true; window.clearTimeout(timer) })
  }, {immediate: true})

  // 设备状态变化只在本地重算，不重复读取配置和追踪。
  const report = computed(() => {
    const issues = new Map<string, string>()
    const lines: string[] = []
    if (!rules.value.length) return {issues, lines}
    const devices = new Map(cards.value.flatMap(c => c.items.map(i => [i.id, c.name] as const)))
    const lamps = new Set(cards.value.flatMap(c => c.items.filter(i => i.light).map(i => i.id)))
    for (const a of rules.value) {
      const sample = samples.value.get(key(a))
      if (!sample) continue
      const problems = new Set<string>()
      const notes: string[] = []
      const check = (id: string, role: string) => {
        const state = automationState(id)?.state
        const name = devices.get(id) || role
        if (!state) problems.add(name + ' 未同步，请核对设备绑定')
        else if (state === 'unavailable' || (state === 'unknown' && !/^(button|event)\./.test(id)))
          problems.add(name + ' 状态不可用，请检查设备连接')
        return state
      }
      if (!sample.config) notes.push('配置读取失败')
      else {
        const {draft, unsupported} = sample.config
        if (unsupported) notes.push('含高级配置，检查不完整')
        for (const t of draft.triggers) if ('entityId' in t) check(t.entityId, '触发设备')
        if (draft.window.lux) check(draft.window.lux.id, '照度传感器')
        for (const action of allActions(draft)) {
          if ('entityId' in action) check(action.entityId, '目标设备')
          if ('entityIds' in action) for (const id of action.entityIds) {
            if (check(id, '目标设备') && action.type === 'light' && devices.has(id) && !lamps.has(id))
              problems.add('请核对灯光绑定')
          }
        }
      }
      if (sample.failure) problems.add(sample.failure)
      if (sample.trace) notes.push(sample.trace)
      if (problems.size) issues.set(a.id, [...problems].join('，'))
      if (problems.size || notes.length) lines.push(a.name + ' · ' + [...problems, ...notes].join('，'))
    }
    return {issues, lines}
  })
  return reactive({ready, checking, read, refresh, report, count: computed(() => rules.value.length)})
}
export type RuleHealth = ReturnType<typeof useRuleHealth>
