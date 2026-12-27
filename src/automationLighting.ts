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
export function guardedLight(a: Light, protect = false) {
  const on = a.state === 'on'
  const pct = on ? a.brightnessPct : undefined
  const changed = pct === undefined ? "false" :
    "(repeat.item.startswith('light.') and is_state(repeat.item, 'on') and (state_attr(repeat.item, 'brightness') | int(-1) - " + Math.round(pct * 255 / 100) + ") | abs > 1)"
  let allowed = on
    ? "(is_state(repeat.item, 'off') and not (s.context.user_id is not none and s.context.parent_id is none and as_timestamp(now()) - as_timestamp(s.last_changed) < 300)) or " + changed
    : "is_state(repeat.item, 'on')"
  if (protect) {
    // 恢复时不重设已亮灯的亮度。识别到用户直接操作后，双向保留五分钟。
    const manual = "(s.context.user_id is not none and s.context.parent_id is none and as_timestamp(now()) - as_timestamp(s.last_changed) < 300)"
    const restoring = "(trigger is defined and trigger.id | default('') in ['qg_restore','qg_restore_light','qg_recheck'])"
    allowed = "not " + manual + " and (" + (on
      ? "is_state(repeat.item, 'off') or (not " + restoring + " and " + changed + ")"
      : "is_state(repeat.item, 'on') and (not " + restoring + " or as_timestamp(now()) - as_timestamp(s.last_changed) >= 30)") + ")"
  }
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
  if (sameConfig(item, guardedLight(a)) || sameConfig(item, guardedLight(a,true))) return a
}

// 只给单个在场传感器和同方向的灯光生成恢复逻辑，不重放场景、通知或家电操作。
export function recoveryPlan(triggers: SmartTrigger[], actions: SmartAction[]) {
  const pair = presenceLight(triggers, actions)
  if (!pair) return
  const {t,a} = pair
  if (!/^binary_sensor\.[a-z0-9_]+$/.test(t.entityId) || !a.entityIds.length ||
      !a.entityIds.every(id => /^(light|switch)\.[a-z0-9_]+$/.test(id)) ||
      !Number.isInteger(t.forMinutes) || t.forMinutes < 0 || t.forMinutes > 1440) return
  const state = t.occupied ? 'on' : 'off'
  const opposite = t.occupied ? 'off' : 'on'
  const list = JSON.stringify(a.entityIds)
  const sources: Record<string,unknown>[] = [{trigger:'homeassistant',event:'start',id:'qg_restore'}]
  const presence = {condition:'state',entity_id:t.entityId,state,
    ...(t.forMinutes ? {for:{minutes:t.forMinutes}} : {})}
  const needsLight = "{% set ns = namespace(needed=false) %}{% for id in " + list + " %}" +
    "{% if is_state(id, '" + opposite + "') %}{% set ns.needed = true %}{% endif %}{% endfor %}"
  if (t.occupied) {
    sources.push({trigger:'state',entity_id:a.entityIds,from:['unavailable','unknown'],to:'off',id:'qg_restore_light'})
  } else {
    // 模板只在有遗漏时产生触发记录。每两分钟给仍未关闭的灯一次机会。
    const overdue = "{% set ns = namespace(needed=false) %}{% for id in " + list + " %}" +
      "{% if is_state(id, 'on') and as_timestamp(now()) - as_timestamp(states[id].last_changed) >= 30 %}" +
      "{% set ns.needed = true %}{% endif %}{% endfor %}"
    sources.push({trigger:'template',id:'qg_recheck',value_template:
      "{% set p = states['" + t.entityId + "'] %}" + overdue +
      "{{ now().minute % 2 == 0 and ns.needed and p is not none and p.state == 'off' and " +
      "as_timestamp(now()) - as_timestamp(p.last_changed) >= " + (t.forMinutes * 60 + 30) + " }}"})
  }
  const guard = {condition:'or',alias:'栖光恢复检查',conditions:[
    {condition:'template',value_template:"{{ trigger is not defined or trigger.id | default('') not in ['qg_restore','qg_restore_light','qg_recheck'] }}"},
    {condition:'and',conditions:[presence,{condition:'template',value_template:needsLight+"{{ ns.needed }}"}]}
  ]}
  // 只拦截尚未纠正的冲突值。主状态刚翻转时不依赖两个 HA 事件的到达顺序。
  const checkedGuard = t.entityId.endsWith('_occupancy_status_p_2_1078') ? {
    condition:'and', alias:guard.alias, conditions:[
      {condition:'template',value_template:
        "{% set conflicts = state_attr('sensor.qiguang_presence_guard', 'conflicts') or {} %}" +
        "{{ conflicts.get('" + t.entityId + "') != states('" + t.entityId + "') }}"},
      guard
    ]
  } : guard
  return {sources,guard:checkedGuard,legacyGuard:guard,presence,needsLight:needsLight+"{{ ns.needed }}"}
}
