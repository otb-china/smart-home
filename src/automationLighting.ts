import type {SmartAction, SmartTrigger, SmartConditionWindow} from './automationApi'
import type {VoiceCard} from './voice'

export function lightSensors(cards: readonly Pick<VoiceCard, 'items' | 'presence' | 'name'>[]) {
  return cards.filter(c => c.presence).flatMap(c => {
    const occupancy = c.items.find(i => i.presence)?.id
    return c.items.filter(i => i.id.startsWith('sensor.') &&
      /^(lx|lux)$/i.test(i.unit.trim()) &&
      !/阈值|报警|设置|目标/.test(i.name)
    ).map(i => ({id: i.id, label: c.name, value: i.value, occupancy}))
  })
}

export function presenceLight(triggers: SmartTrigger[], actions: SmartAction[]) {
  const t = triggers[0]
  const a = actions[0]
  if (triggers.length === 1 && actions.length === 1 && t?.type === 'presence' &&
      a?.type === 'light' && (a.state === 'on') === t.occupied) return {t, a}
}

export function suggestLightWindow(w: SmartConditionWindow, triggers: SmartTrigger[], actions: SmartAction[],
  sensors: ReturnType<typeof lightSensors>) {
  delete w.lux
  w.mode = actions.find(a => a.type === 'light')?.state === 'on' ? 'night' : 'always'
  const t = triggers[0]
  if (w.mode !== 'night' || triggers.length !== 1 || t?.type !== 'presence' || !t.occupied) return
  const matches = sensors.filter(s => s.occupancy === t.entityId)
  const sensor = matches[0]
  if (matches.length === 1 && sensor && sensor.value.trim() && Number.isFinite(Number(sensor.value)) && Number(sensor.value) >= 0) {
    w.mode = 'lux'
    w.lux = {id: sensor.id, below: 50}
  }
}

// 条件与动作都由 HA 执行，页面关闭后仍有效。逐灯跳过已达目标、离线和刚手动关闭的灯。
type Light = Extract<SmartAction, {type: 'light'}>
export function guardedLight(a: Light) {
  const on = a.state === 'on'
  const pct = on ? a.brightnessPct : undefined
  const changed = pct === undefined ? "false" :
    "(repeat.item.startswith('light.') and is_state(repeat.item, 'on') and (state_attr(repeat.item, 'brightness') | int(-1) - " + Math.round(pct * 255 / 100) + ") | abs > 1)"
  const allowed = on
    ? "(is_state(repeat.item, 'off') and not (s.context.user_id is not none and s.context.parent_id is none and as_timestamp(now()) - as_timestamp(s.last_changed) < 300)) or " + changed
    : "is_state(repeat.item, 'on')"
  const service = (domain: string) => ({
    action: domain + '.turn_' + a.state, target: {entity_id: '{{ repeat.item }}'},
    ...(domain === 'light' && pct !== undefined ? {data: {brightness_pct: pct}} : {})
  })
  return {
    alias: '栖光灯光 · ' + (on ? '打开' : '关闭') + a.label,
    repeat: {for_each: a.entityIds, sequence: [{
      if: [{condition: 'template', value_template: '{% set s = states[repeat.item] %}{{ s is not none and (' + allowed + ') }}'}],
      then: [{if: [{condition: 'template', value_template: "{{ repeat.item.startswith('light.') }}"}],
        then: [service('light')], else: [service('switch')]}]
    }]}
  }
}

// 只还原自身生成的完整结构，避免把 HA 用户修改过的分支当成普通灯光保存。
export function sameConfig(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) =>
    sameConfig(v, (b as Record<string, unknown>)[k]))
}

export function readGuardedLight(item: Record<string, unknown>): Light | undefined {
  const match = String(item.alias).match(/^栖光灯光 · (打开|关闭)(.*)$/)
  if (!match) return
  const repeat = item.repeat as ReturnType<typeof guardedLight>['repeat'] | undefined
  const ids = repeat?.for_each
  if (!Array.isArray(ids) || !ids.length || !ids.every(id => /^(light|switch)\.[a-z0-9_]+$/.test(id))) return
  const pct = repeat?.sequence?.[0]?.then?.[0]?.then?.[0]?.data?.brightness_pct
  const a: Light = {type: 'light', entityIds: ids, state: match[1] === '打开' ? 'on' : 'off',
    label: match[2]!, brightnessPct: pct}
  if (sameConfig(item, guardedLight(a))) return a
}
