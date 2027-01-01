import {coolingGuard, coolingTimer, verifyCooling} from './printerCooling'
import {savedPlugLinks} from './preferences'
import {features} from './features'
import {describeFryer, fryerGuard, fryerTrigger, readFryerTrigger, type FryerTrigger} from './fryerRules'
import {reminderStep, readRoute, routeLabel, type ReminderRoute} from './reminders'
import {limitBlocks,readLimits} from './ruleLimits'
import {areaIds,areaAction} from './applianceRules'
import {allCheck, pauseCheck, readOptions, readSlots, isEvent, slotCheck, validateSlots, type RuleOptions} from './automationOptions'
import {recoveryPlan, guardedLight, readGuardedLight, sameConfig} from './automationLighting'
import {automationState, cards, type HaAutomation, haAutomations, haCallHaService, haRequestConfig, haSendWsMessage, notice} from './home'

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

export const ALL_WEEKDAYS: {key: WeekdayKey, label: string}[] = [
  {key: 'mon', label: '周一'},
  {key: 'tue', label: '周二'},
  {key: 'wed', label: '周三'},
  {key: 'thu', label: '周四'},
  {key: 'fri', label: '周五'},
  {key: 'sat', label: '周六'},
  {key: 'sun', label: '周日'}
]

export type DeviceTriggerState = string

const ALLOWED_DEVICE_STATES = new Set<string>(['on', 'off', 'cleaning', 'docked', 'returning', 'paused', 'error'])

export const DEVICE_STATE_LABELS: Record<DeviceTriggerState, string> = {
  on: '开启',
  off: '关闭',
  running: '运行中',
  finish: '完成',
  cleaning: '开始清扫',
  docked: '回到基站（清扫完成）',
  returning: '正在回充',
  paused: '已暂停',
  error: '发生异常'
}

export type SmartTrigger =
  | FryerTrigger
  | {type: 'time', at: string}
  | {type: 'sun', event: 'sunrise' | 'sunset', offsetMinutes: number}
  | {type: 'presence', entityId: string, label: string, occupied: boolean, forMinutes: number}
  | {type: 'numeric', entityId: string, label: string, direction: 'above' | 'below', value: number, upper?:number, attribute?:string, forMinutes?:number, unit?: string}
  | {type: 'device_state', entityId: string, label: string, state: DeviceTriggerState, from?:string, forMinutes: number}

export interface SmartConditionWindow {
  mode: 'always' | 'night' | 'custom' | 'lux'
  lux?: {id: string, below: number}
  after: string
  before: string
  weekdays: WeekdayKey[]
}

export type SmartAction =
  | {type: 'light', entityIds: string[], label: string, state: 'on' | 'off', brightnessPct?: number}
  | {type: 'switch', entityIds: string[], label: string, state: 'on' | 'off', cooling?:boolean}
  | {type: 'vacuum', entityId: string, label: string, command: 'start' | 'return' | 'pause' | 'stop'}
  | {type: 'appliance', domain: string, entityId: string, label: string, service: string, data?: Record<string, unknown>, summary: string}
  | {type: 'notify', title: string, body: string, targetUrl?: string, route?:ReminderRoute, printerReport?: {entityId: string}}
  | {type: 'delay', seconds: number}

export interface SmartScriptDraft {
  slug?: string
  name: string
  description?: string
  actions: SmartAction[]
}

export interface SmartAutomationDraft extends RuleOptions {
  configId?: string
  entityId?: string
  name: string
  description?: string
  triggers: SmartTrigger[]
  window: SmartConditionWindow
  actions: SmartAction[]
}

export interface LoadedConfigResult<T> {
  recovery?: boolean
  needsPresenceGuard?: boolean
  legacyLux?: boolean
  source?: string
  draft: T
  unsupported: boolean
  notes: string[]
}

const UNSAFE_ENTITY_RE = /^(?:lock|alarm_control_panel)\.|门锁|智能锁|报警|童锁|物理锁|复位|出厂/i

function assertSafeEntityIds(ids: string[]) {
  for (const id of ids) {
    if (!id || UNSAFE_ENTITY_RE.test(id)) {
      throw new Error('出于安全考虑，自动化和场景不支持操作门锁或安防报警实体')
    }
  }
}

export function defaultConditionWindow(actions: readonly SmartAction[] = []): SmartConditionWindow {
  const firstLight = actions.find(action => action.type === 'light')
  return {
    mode: firstLight?.state === 'on' ? 'night' : 'always',
    after: '18:00',
    before: '23:30',
    weekdays: []
  }
}

function formatOffsetStr(minutes: number): string {
  const m = Math.round(minutes)
  if (!m) return '00:00:00'
  const sign = m < 0 ? '-' : '+'
  const abs = Math.abs(m)
  const hh = String(Math.floor(abs / 60)).padStart(2, '0')
  const mm = String(abs % 60).padStart(2, '0')
  return `${sign}${hh}:${mm}:00`
}

function parseOffsetMinutes(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw / 60)
  if (typeof raw !== 'string') return 0
  const m = raw.trim().match(/^([+-])?(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) return 0
  const sign = m[1] === '-' ? -1 : 1
  return sign * (Number(m[2]) * 60 + Number(m[3]))
}

function parseDurationSeconds(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw))
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})$/)
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>
    const h = Number(obj.hours ?? 0) || 0
    const m = Number(obj.minutes ?? 0) || 0
    const s = Number(obj.seconds ?? 0) || 0
    return Math.max(0, Math.round(h * 3600 + m * 60 + s))
  }
  return 0
}

function formatTimeHHMM(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!m) return fallback
  return `${m[1]!.padStart(2, '0')}:${m[2]}`
}

function toHaTrigger(t: SmartTrigger): Record<string, unknown> {
  if (t.type==='fryer') return fryerTrigger(t)
  if (t.type === 'time') {
    const hhmm = formatTimeHHMM(t.at, '08:00')
    return {trigger: 'time', at: `${hhmm}:00`}
  }
  if (t.type === 'sun') {
    const out: Record<string, unknown> = {trigger: 'sun', event: t.event}
    if (t.offsetMinutes) out.offset = formatOffsetStr(t.offsetMinutes)
    return out
  }
  if (t.type === 'presence') {
    const out: Record<string, unknown> = {
      trigger: 'state',
      entity_id: [t.entityId],
      to: t.occupied ? 'on' : 'off'
    }
    if (t.forMinutes > 0) out.for = {minutes: Math.round(t.forMinutes)}
    return out
  }
  if (t.type === 'numeric') {
    const out: Record<string, unknown> = {
      trigger: 'numeric_state',
      entity_id: [t.entityId]
    }
    if(t.attribute)out.attribute=t.attribute
    if(t.upper!==undefined){
      if(t.direction!=='above'||!Number.isFinite(t.upper)||t.upper<=t.value)throw new Error('上限应大于下限')
      out.below=t.upper
    }
    if(t.forMinutes)out.for={minutes:t.forMinutes}
    if (t.direction === 'above') out.above = t.value
    else out.below = t.value
    return out
  }
  const out: Record<string, unknown> = {
    trigger: 'state',
    entity_id: [t.entityId],
    to: t.state, id:'qg_device', ...(t.from?{from:t.from}:{})
  }
  if (t.forMinutes > 0) out.for = {minutes: Math.round(t.forMinutes)}
  return out
}

function legacyLuxCondition(lux: NonNullable<SmartConditionWindow['lux']>): Record<string, unknown> {
  return {condition: 'numeric_state', entity_id: lux.id, below: lux.below, above: -1, alias: '栖光光照'}
}

export function toHaConditions(w: SmartConditionWindow, legacyLux = false): Record<string, unknown>[] {
  const list: Record<string, unknown>[] = []
  if (w.mode === 'lux') {
    if (!w.lux || !/^sensor\.[a-z0-9_]+$/.test(w.lux.id) || !Number.isFinite(w.lux.below) || w.lux.below <= 0) {
      throw new Error('请选择光照传感器并填写大于 0 的照度')
    }
    if (legacyLux) {
      list.push(legacyLuxCondition(w.lux))
    } else {
      list.push({
        condition: 'or',
        alias: '栖光暗光',
        conditions: [
          {condition: 'sun', after: 'sunset'},
          {condition: 'sun', before: 'sunrise'},
          legacyLuxCondition(w.lux)
        ]
      })
    }
  } else if (w.mode === 'night') {
    list.push({
      condition: 'or',
      conditions: [
        {condition: 'sun', after: 'sunset'},
        {condition: 'sun', before: 'sunrise'}
      ]
    })
  } else if (w.mode === 'custom') {
    const cond: Record<string, unknown> = {
      condition: 'time',
      after: `${formatTimeHHMM(w.after, '18:00')}:00`,
      before: `${formatTimeHHMM(w.before, '23:30')}:00`
    }
    if (w.weekdays.length > 0 && w.weekdays.length < 7) cond.weekday = w.weekdays
    list.push(cond)
    return list
  }
  if (w.weekdays.length > 0 && w.weekdays.length < 7) {
    list.push({condition: 'time', weekday: w.weekdays})
  }
  return list
}

function toHaActions(actions: SmartAction[], automation = false, protect = false): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  for (const act of actions) {
    if (act.type === 'delay') {
      const secs = Math.max(1, Math.round(act.seconds))
      if (secs % 60 === 0 && secs >= 60) out.push({delay: {minutes: secs / 60}})
      else out.push({delay: {seconds: secs}})
      continue
    }
    if (act.type === 'light') {
      assertSafeEntityIds(act.entityIds)
      if (!act.entityIds.length) continue
      if (automation) {
        if (act.entityIds.some(id => !/^(light|switch)\.[a-z0-9_]+$/.test(id))) throw new Error('灯光实体无效')
        if (act.brightnessPct !== undefined && (!Number.isFinite(act.brightnessPct) || act.brightnessPct < 1 || act.brightnessPct > 100)) throw new Error('亮度应为 1 至 100')
        out.push(guardedLight(act, protect))
        continue
      }
      const lightIds = act.entityIds.filter(id => id.startsWith('light.'))
      const switchIds = act.entityIds.filter(id => id.startsWith('switch.'))
      if (lightIds.length) {
        const step: Record<string, unknown> = {
          alias: `${act.state === 'on' ? '打开' : '关闭'}${act.label}`,
          action: act.state === 'on' ? 'light.turn_on' : 'light.turn_off',
          target: {entity_id: lightIds.length === 1 ? lightIds[0] : lightIds}
        }
        if (act.state === 'on' && act.brightnessPct !== undefined) {
          step.data = {brightness_pct: Math.max(1, Math.min(100, Math.round(act.brightnessPct)))}
        }
        out.push(step)
      }
      if (switchIds.length) {
        out.push({
          alias: `${act.state === 'on' ? '打开' : '关闭'}${act.label}`,
          action: act.state === 'on' ? 'switch.turn_on' : 'switch.turn_off',
          target: {entity_id: switchIds.length === 1 ? switchIds[0] : switchIds}
        })
      }
      continue
    }
    if (act.type === 'switch') {
      assertSafeEntityIds(act.entityIds)
      if (!act.entityIds.length) continue
      out.push({
        alias: `${act.state === 'on' ? '打开' : '关闭'}${act.label}`,
        action: act.state === 'on' ? 'switch.turn_on' : 'switch.turn_off',
        target: {entity_id: act.entityIds.length === 1 ? act.entityIds[0] : act.entityIds}
      })
      continue
    }
    if (act.type === 'vacuum') {
      assertSafeEntityIds([act.entityId])
      if (act.command === 'return') {
        out.push({
          alias: `结束${act.label}任务`,
          action: 'vacuum.stop',
          target: {entity_id: act.entityId}
        })
        out.push({delay: {seconds: 1}})
        out.push({
          alias: `${act.label}返回基站`,
          action: 'vacuum.return_to_base',
          target: {entity_id: act.entityId}
        })
      } else {
        const svc = act.command === 'start' ? 'start' : act.command === 'pause' ? 'pause' : 'stop'
        out.push({
          alias: `${act.label} ${act.command === 'start' ? '开始清扫' : act.command === 'pause' ? '暂停' : '停止'}`,
          action: `vacuum.${svc}`,
          target: {entity_id: act.entityId}
        })
      }
      continue
    }
    if (act.type === 'notify') {
      if (!features.phonePush) throw new Error('当前版本未开放手机推送')
      const title = act.title.trim().slice(0, 40) || '栖光提醒'
      const body = act.body.trim().slice(0, 180) || title
      if (act.printerReport?.entityId) {
        assertSafeEntityIds([act.printerReport.entityId])
        if (!/^sensor\.[a-z0-9_]+$/.test(act.printerReport.entityId)) throw new Error('打印机状态实体无效')
        const data: Record<string, unknown> = {
          printer_entity_id: act.printerReport.entityId,
          title,
          body
        }
        if (act.targetUrl?.trim()) data.target_url = act.targetUrl.trim()
        if (act.route) {
          reminderStep(act.route, body)
          data.route = act.route
        }
        out.push({
          alias: `打印消耗提醒 · ${title}`,
          action: 'qiguang_energy.notify_printer_report',
          data
        })
        continue
      }
      const data: Record<string, unknown> = {title, body}
      if (act.targetUrl?.trim()) data.target_url = act.targetUrl.trim()
      out.push({
        alias: `手机提醒 · ${title}`,
        action: 'rest_command.qiguang_push',
        ...(act.route ? {continue_on_error:true} : {}),
        data
      })
      if (act.route) out.push(reminderStep(act.route,body))
      continue
    }
    if (act.type === 'appliance') {
      assertSafeEntityIds([act.entityId])
      const step: Record<string, unknown> = {
        alias: `${act.label} · ${act.summary}`,
        action: `${act.domain}.${act.service}`,
        target: {entity_id: act.entityId}
      }
      if (act.data && Object.keys(act.data).length) step.data = act.data
      out.push(step)
    }
  }
  return out
}

function asArray<T = unknown>(v: unknown): T[] {
  if (Array.isArray(v)) return v as T[]
  if (v !== undefined && v !== null) return [v as T]
  return []
}

function asStringArray(v: unknown): string[] {
  return asArray(v).filter((x): x is string => typeof x === 'string' && !!x.trim())
}

function parseHaActions(
  rawActions: unknown,
  entityNameLookup: (id: string) => string
): {actions: SmartAction[], unsupported: boolean, notes: string[]} {
  const list = asArray<Record<string, unknown>>(rawActions)
  const actions: SmartAction[] = []
  const notes: string[] = []
  let unsupported = false

  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    if (!item || typeof item !== 'object') continue

    const light = readGuardedLight(item)
    if (light) {
      actions.push(light)
      continue
    }
    if (item.delay !== undefined) {
      const secs = parseDurationSeconds(item.delay)
      if (secs > 0) actions.push({type: 'delay', seconds: secs})
      continue
    }

    const actionName = String(item.action ?? item.service ?? '').trim()
    if (!actionName.includes('.')) {
      unsupported = true
      notes.push('包含高级步骤（条件分支/模板等）')
      continue
    }
    const [domain, service] = actionName.split('.') as [string, string]
    const target = (item.target ?? {}) as Record<string, unknown>
    const data = (item.data ?? item.service_data ?? {}) as Record<string, unknown>

    if (actionName === 'qiguang_energy.notify_printer_report') {
      const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '拓竹打印机 · 打印完成'
      const body = typeof data.body === 'string' && data.body.trim() ? data.body.trim() : title
      const targetUrl = typeof data.target_url === 'string' && data.target_url.trim() ? data.target_url.trim() : undefined
      const printerEntityId = typeof data.printer_entity_id === 'string' && /^sensor\.[a-z0-9_]+$/.test(data.printer_entity_id.trim())
        ? data.printer_entity_id.trim()
        : ''
      if (!printerEntityId) {
        unsupported = true
        notes.push('打印消耗提醒缺少打印机实体')
        continue
      }
      let route: ReminderRoute | undefined
      if (data.route && typeof data.route === 'object') {
        try {
          reminderStep(data.route as ReminderRoute, body)
          route = data.route as ReminderRoute
        } catch {
          unsupported = true
          notes.push('打印消耗提醒的音箱配置已在 HA 中修改')
          continue
        }
      }
      actions.push({
        type: 'notify',
        title,
        body,
        printerReport: {entityId: printerEntityId},
        ...(route ? {route} : {}),
        ...(targetUrl ? {targetUrl} : {})
      })
      continue
    }

    if (actionName === 'rest_command.qiguang_push') {
      const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '栖光提醒'
      const body = typeof data.body === 'string' && data.body.trim() ? data.body.trim() : title
      const targetUrl = typeof data.target_url === 'string' && data.target_url.trim() ? data.target_url.trim() : undefined
      const follow = list[i+1]
      const route = follow?.alias==='栖光智能提醒' && item.continue_on_error===true ? readRoute(follow,body) : undefined
      if (route) i++
      actions.push({type: 'notify', title, body, ...(route ? {route} : {}), ...(targetUrl ? {targetUrl} : {})})
      continue
    }

    const entityIds = asStringArray(target.entity_id ?? item.entity_id ?? data.entity_id)

    if (!entityIds.length) {
      unsupported = true
      notes.push(`动作 ${actionName} 未指定实体`)
      continue
    }

    if (domain === 'light' && (service === 'turn_on' || service === 'turn_off') && entityIds.length===1 && data.brightness_pct===undefined && typeof item.alias==='string' && item.alias.includes(' · ') && !/^(打开|关闭)/.test(item.alias)) {
      const parts=item.alias.split(' · ')
      const summary=parts.pop()!
      actions.push({type:'appliance',domain,service,entityId:entityIds[0]!,label:parts.join(' · '),summary})
      continue
    }

    if (domain === 'light' && (service === 'turn_on' || service === 'turn_off')) {
      const pct = typeof data.brightness_pct === 'number' ? Math.round(data.brightness_pct) : undefined
      const label = typeof item.alias === 'string' && item.alias.trim()
        ? item.alias.trim().replace(/^(?:打开|关闭)/, '')
        : entityIds.map(entityNameLookup).slice(0, 2).join('、')
      actions.push({
        type: 'light',
        entityIds,
        label,
        state: service === 'turn_on' ? 'on' : 'off',
        ...(pct !== undefined ? {brightnessPct: pct} : {})
      })
      continue
    }

    if (domain === 'switch' && (service === 'turn_on' || service === 'turn_off') && entityIds.length===1 && typeof item.alias==='string' && item.alias.includes(' · ') && !/^(打开|关闭)/.test(item.alias)) {
      const parts=item.alias.split(' · ')
      const summary=parts.pop()!
      actions.push({type:'appliance',domain,service,entityId:entityIds[0]!,label:parts.join(' · '),summary})
      continue
    }
    if (domain === 'switch' && (service === 'turn_on' || service === 'turn_off')) {
      const label = typeof item.alias === 'string' && item.alias.trim()
        ? item.alias.trim().replace(/^(?:打开|关闭)/, '')
        : entityIds.map(entityNameLookup).slice(0, 2).join('、')
      actions.push({
        type: 'switch',
        entityIds,
        label,
        state: service === 'turn_on' ? 'on' : 'off'
      })
      continue
    }

    if (domain === 'vacuum' && ['start', 'pause', 'stop', 'return_to_base'].includes(service)) {
      // Collapse our stop + 1s delay + return_to_base pattern back into one 'return' action
      const next1 = list[i + 1]
      const next2 = list[i + 2]
      const next2Act = next2 ? String(next2.action ?? next2.service ?? '') : ''
      if (service === 'stop' && next1?.delay !== undefined && next2Act === 'vacuum.return_to_base') {
        actions.push({
          type: 'vacuum',
          entityId: entityIds[0]!,
          label: entityNameLookup(entityIds[0]!),
          command: 'return'
        })
        i += 2
        continue
      }
      actions.push({
        type: 'vacuum',
        entityId: entityIds[0]!,
        label: entityNameLookup(entityIds[0]!),
        command: service === 'return_to_base' ? 'return' : (service as 'start' | 'pause' | 'stop')
      })
      continue
    }

    if(domain==='vacuum' && service==='send_command' && entityIds.length===1){
      const ids=areaIds(data)
      const step=areaAction(entityIds[0]!,String(item.alias??'').replace(/ · 选区清扫$/,''),ids)
      if(ids.length && sameConfig(step.data,data)){actions.push(step);continue}
    }
    if ((domain==='vacuum' && service==='set_fan_speed' && typeof data.fan_speed==='string') || ['climate', 'water_heater', 'fan', 'humidifier', 'cover', 'media_player', 'select', 'number'].includes(domain)) {
      const cleanData = {...data}
      delete cleanData.entity_id
      const alias=typeof item.alias==='string'?item.alias:''
      const saved=alias.includes(' · ')?alias.split(' · ').pop():''
      const summary = saved || (service === 'turn_on' ? '开启'
        : service === 'turn_off' ? '关闭'
          : service === 'open_cover' ? '打开'
            : service === 'close_cover' ? '关闭'
              : service === 'set_temperature' && cleanData.temperature !== undefined ? `调至 ${cleanData.temperature}°C`
                : service === 'set_humidity' && cleanData.humidity !== undefined ? `湿度 ${cleanData.humidity}%`
                  : service === 'set_preset_mode' && cleanData.preset_mode ? `模式 ${cleanData.preset_mode}`
                    : service === 'set_hvac_mode' && cleanData.hvac_mode ? `模式 ${cleanData.hvac_mode}`
                      : service === 'select_option' && cleanData.option ? `${cleanData.option}`
                        : service)
      actions.push({
        type: 'appliance',
        domain,
        entityId: entityIds[0]!,
        label: saved?alias.slice(0,-saved.length-3):entityNameLookup(entityIds[0]!),
        service,
        ...(Object.keys(cleanData).length ? {data: cleanData} : {}),
        summary
      })
      continue
    }

    unsupported = true
    notes.push(`含暂不支持可视化编辑的动作：${actionName}`)
  }

  return {actions, unsupported, notes}
}

function parseHaTriggers(
  rawTriggers: unknown,
  entityNameLookup: (id: string) => string
): {triggers: SmartTrigger[], unsupported: boolean, notes: string[]} {
  const list = asArray<Record<string, unknown>>(rawTriggers)
  const triggers: SmartTrigger[] = []
  const notes: string[] = []
  let unsupported = false

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const kind = String(item.trigger ?? item.platform ?? '').trim()
    if(item.id==='qg_fryer'||item.attribute==='work_status'||item.attribute==='remain_work_time_sec'){
      const fryer=readFryerTrigger(item,entityNameLookup)
      if(fryer)triggers.push(fryer)
      else {unsupported=true;notes.push('炸锅条件已在 HA 中修改')}
      continue
    }
    if (kind === 'time' && typeof item.at === 'string') {
      triggers.push({type: 'time', at: formatTimeHHMM(item.at, '08:00')})
      continue
    }
    if (kind === 'sun' && (item.event === 'sunrise' || item.event === 'sunset')) {
      triggers.push({type: 'sun', event: item.event, offsetMinutes: parseOffsetMinutes(item.offset)})
      continue
    }
    if (kind === 'state') {
      const eids = asStringArray(item.entity_id)
      const toVal = typeof item.to === 'string' ? item.to : ''
      if (eids.length===1 && (ALLOWED_DEVICE_STATES.has(toVal)||((item.id==='qg_device'||item.id==='qg_event') && toVal)) && (item.from===undefined||typeof item.from==='string')) {
        const eid = eids[0]!
        const forMins = Math.round(parseDurationSeconds(item.for) / 60)
        if (item.id!=='qg_device' && item.id!=='qg_event' && !item.from && eid.startsWith('binary_sensor.') && (toVal === 'on' || toVal === 'off')) {
          triggers.push({type: 'presence', entityId: eid, label: entityNameLookup(eid), occupied: toVal === 'on', forMinutes: forMins})
        } else {
          triggers.push({type: 'device_state', entityId: eid, label: entityNameLookup(eid), state:toVal,from:typeof item.from==='string'?item.from:undefined, forMinutes: forMins})
        }
        continue
      }
    }
    if (kind === 'numeric_state') {
      const eids = asStringArray(item.entity_id)
      const above = typeof item.above === 'number' ? item.above : typeof item.above === 'string' ? Number(item.above) : NaN
      const below = typeof item.below === 'number' ? item.below : typeof item.below === 'string' ? Number(item.below) : NaN
      if (eids.length===1 && (item.attribute===undefined || (typeof item.attribute==='string' && ['current_temperature','current_humidity','percentage','volume_level'].includes(item.attribute))) && (Number.isFinite(above) || Number.isFinite(below))) {
        triggers.push({
          type: 'numeric',
          entityId: eids[0]!,
          label: entityNameLookup(eids[0]!)+(typeof item.attribute==='string'?' · '+({current_temperature:'当前温度',current_humidity:'当前湿度',percentage:'风速',volume_level:'音量比例'} as Record<string,string>)[item.attribute]:''),

          direction: Number.isFinite(above) ? 'above' : 'below',
          attribute:typeof item.attribute==='string'?item.attribute:undefined,
          upper:Number.isFinite(above)&&Number.isFinite(below)?below:undefined,
          forMinutes:parseDurationSeconds(item.for)/60,
          value: Number.isFinite(above) ? above : below
        })
        continue
      }
    }
    unsupported = true
    notes.push(`含高级触发方式（${kind || '未知'}）`)
  }

  return {triggers, unsupported, notes}
}

function isLegacyLuxItem(item: Record<string, unknown>): item is {condition: 'numeric_state', alias: '栖光光照', entity_id: string, below: number, above: -1} {
  return String(item.condition ?? '').trim() === 'numeric_state' &&
    item.alias === '栖光光照' &&
    typeof item.entity_id === 'string' &&
    typeof item.below === 'number' &&
    item.above === -1 &&
    Object.keys(item).length === 5
}

function parseHaConditions(rawConditions: unknown): {window: SmartConditionWindow, legacyLux: boolean, unsupported: boolean, notes: string[]} {
  const list = asArray<Record<string, unknown>>(rawConditions)
  const window = defaultConditionWindow()
  const notes: string[] = []
  let unsupported = false
  let legacyLux = false

  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const kind = String(item.condition ?? '').trim()
    if (isLegacyLuxItem(item)) {
      window.mode = 'lux'
      window.lux = {id: item.entity_id, below: item.below}
      legacyLux = true
      continue
    }
    if (kind === 'or') {
      const sub = asArray<Record<string, unknown>>(item.conditions)
      const hasSunset = sub.some(s => s.condition === 'sun' && s.after === 'sunset')
      const hasSunrise = sub.some(s => s.condition === 'sun' && s.before === 'sunrise')
      if (sub.length === 2 && hasSunset && hasSunrise) {
        window.mode = 'night'
        continue
      }
      const luxSub = sub.find(isLegacyLuxItem)
      if (sub.length === 3 && item.alias === '栖光暗光' && hasSunset && hasSunrise && luxSub) {
        window.mode = 'lux'
        window.lux = {id: luxSub.entity_id, below: luxSub.below}
        continue
      }
    }
    if (kind === 'time') {
      if (typeof item.after === 'string' || typeof item.before === 'string') {
        window.mode = 'custom'
        window.after = formatTimeHHMM(item.after, '18:00')
        window.before = formatTimeHHMM(item.before, '23:30')
      }
      const wds = asStringArray(item.weekday).filter((w): w is WeekdayKey =>
        ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(w)
      )
      if (wds.length) window.weekdays = wds
      continue
    }
    unsupported = true
    notes.push(`含高级生效条件（${kind || '未知'}）`)
  }

  return {window, legacyLux, unsupported, notes}
}

export async function toggleHaAutomation(entityId: string, enabled: boolean): Promise<void> {
  await haCallHaService('automation', enabled ? 'turn_on' : 'turn_off', {}, {entity_id: entityId})
}

function verifiedRecovery(draft: SmartAutomationDraft) {
  if (draft.slots?.length || draft.recover===false) return
  const t = draft.triggers[0]
  const a = draft.actions[0]
  if (t?.type !== 'presence' || a?.type !== 'light') return
  const safe = cards.value.filter(c => !c.isLock && !/门锁|报警/.test(c.name))
  if (!safe.some(c => c.items.some(i=>i.id===t.entityId && i.presence))) return
  if (!a.entityIds.every(id => safe.some(c=>c.items.some(i=>i.id===id && i.light)))) return
  return recoveryPlan(draft.triggers, draft.actions)
}

// 只补判栖光生成的单传感器灯光规则。旧版未加逐灯保护的动作需要先在编辑页升级。
export async function checkEnabledLights(auto: HaAutomation) {
  if (!auto.isQiguang || auto.enabled) return
  const {draft,unsupported,source} = await loadHaAutomation(auto.id,auto.configId,auto.name,id=>id)
  if (unsupported || !source) return
  const plan = verifiedRecovery(draft)
  const a = draft.actions[0]
  if (!plan || a?.type !== 'light') return
  const raw = JSON.parse(source)
  const steps=asArray(raw.actions).slice(draft.daily?1:0)
  if (!sameConfig(steps,[guardedLight(a)]) && !sameConfig(steps,[guardedLight(a,true)])) return
  const current = haAutomations.value.find(r=>r.id===auto.id && r.configId===auto.configId)
  if (!current || current.running || current.lastTriggered !== auto.lastTriggered) return
  const last = auto.lastTriggered ? Date.parse(auto.lastTriggered) / 1000 : 0
  if (!Number.isFinite(last) || !automationState(auto.id)) return
  await haSendWsMessage({
    type:'execute_script', variables:{rule_id:auto.id, previous:last},
    sequence:[
      plan.presence,
      {condition:'template',value_template:plan.needsLight},
      {condition:'template',value_template:"{{ is_state(rule_id, 'on') and (state_attr(rule_id, 'current') | int(0)) == 0 and (as_timestamp(state_attr(rule_id, 'last_triggered'), 0) - previous) | abs < 0.001 }}"},
      {action:'automation.trigger',target:{entity_id:auto.id},data:{skip_condition:false}}
    ]
  })
}

export async function triggerHaAutomation(entityId: string): Promise<void> {
  await haCallHaService('automation', 'trigger', {skip_condition: true}, {entity_id: entityId})
}

export async function runHaScript(entityId: string): Promise<void> {
  await haCallHaService('script', 'turn_on', {}, {entity_id: entityId})
}

export async function sendTestPhonePush(
  title = '栖光测试提醒',
  body = '随手开系统级推送通道已连通，点此可直达栖光。'
): Promise<void> {
  await haCallHaService('rest_command', 'qiguang_push', {
    title,
    body,
    target_url: 'https://home.otblab.cc/'
  })
}

const recoveryOffAlias = '栖光 · 恢复检查已关闭'

// 无行为变化的旧格式在读取时自动适配。保留原始 source 做并发核对，不触发 HA 重载。
function compatibleTriggers(value: unknown) {
  return asArray<Record<string, unknown>>(value).map(item => {
    if (!item || typeof item !== 'object') return item
    const trigger = {...item}
    if (!('trigger' in trigger) && typeof trigger.platform === 'string') {
      trigger.trigger = trigger.platform
      delete trigger.platform
    }
    if (trigger.trigger === 'state' && typeof trigger.entity_id === 'string') {
      trigger.entity_id = [trigger.entity_id]
    }
    return trigger
  })
}

export async function loadHaAutomation(
  entityId: string,
  configId: string,
  fallbackName: string,
  entityNameLookup: (id: string) => string
): Promise<LoadedConfigResult<SmartAutomationDraft>> {
  let raw: Record<string, unknown> | null = null
  try {
    const res = await haSendWsMessage<{config?: Record<string, unknown>}>({
      type: 'automation/config',
      entity_id: entityId
    })
    if (res?.config) raw = res.config
  } catch {
    // fallback to REST endpoint
  }
  if (!raw && configId) {
    raw = await haRequestConfig<Record<string, unknown>>(`/api/config/automation/config/${encodeURIComponent(configId)}`)
  }
  if (!raw) {
    throw new Error('无法读取该自动化配置（可能为 YAML 手写规则，仅支持在 HA 中编辑）')
  }

  const triggers = compatibleTriggers(raw.triggers ?? raw.trigger)
  const conditions = asArray<Record<string, unknown>>(raw.conditions ?? raw.condition)
  const extra = triggers.filter(t => t.id === 'qg_dark' || t.id === 'qg_sunset')
  const guard = conditions.find(c => c.alias === '栖光持续有人')
  const restore = triggers.filter(t => ['qg_restore','qg_restore_light','qg_recheck'].includes(String(t.id)))
  const restoreGuard = conditions.find(c => c.alias === '栖光恢复检查')
  const timers = triggers.filter(t=>t.alias==='栖光持续冷却')
  const primary = triggers.filter(t => !extra.includes(t) && !restore.includes(t) && !timers.includes(t))
  const trig = parseHaTriggers(primary, entityNameLookup)
  let rest = conditions.filter(c => c !== guard && c !== restoreGuard)
  if(trig.triggers.some(t=>t.type==='fryer')){
    const index=rest.findIndex(c=>sameConfig(c,fryerGuard))
    if(index>=0) rest.splice(index,1)
    else {trig.unsupported=true;trig.notes.push('炸锅在线校验已在 HA 中修改')}
  }
  let options:RuleOptions = {}
  let act = parseHaActions(raw.actions ?? raw.action, entityNameLookup)
  try {
    const limits=readLimits(rest,asArray(raw.actions??raw.action))
    const parsed = readOptions(trig.triggers,primary,limits.conditions)
    const guard = limits.actions[0]
    if (guard?.alias==='栖光打印冷却复核') {
      const timer=coolingTimer(trig.triggers)
      if (!parsed.options.matchAll || !sameConfig(guard,coolingGuard(trig.triggers)) ||
          !sameConfig(timers,timer?[timer]:[]) || primary.some(t=>(t.enabled===false)!==!!timer)) throw new Error()
      act=parseHaActions(limits.actions.slice(1),entityNameLookup)
      const off=act.actions[0]
      if (act.actions.length!==1 || off?.type!=='switch' || off.state!=='off') throw new Error()
      off.cooling=true
    } else if (timers.length) throw new Error()
    else act=parseHaActions(limits.actions,entityNameLookup)
    rest = parsed.rest
    options = {...parsed.options,...limits.options}
    const timed = readSlots(limits.actions,value=>parseHaActions(value,entityNameLookup),actions=>toHaActions(actions,true))
    if(timed) {
      options.slots = timed.slots
      act = {actions:timed.actions,unsupported:false,notes:[]}
    }
  } catch {
    trig.unsupported=true
    trig.notes.push('组合条件、暂停或分时动作已在 HA 中修改')
  }
  const cond = parseHaConditions(rest)
  const expected = darkTrigger(trig.triggers, cond.window)
  const extraMatches = !expected
    ? extra.length === 0
    : (sameConfig(extra, expected.triggers) || sameConfig(extra, [expected.legacyTrigger]))
  const mismatch = (extra.length > 0 || !!guard) && (!expected || !extraMatches || !sameConfig(guard, expected.condition))
  if (mismatch) {
    trig.unsupported = true
    trig.notes.push('光照联动已在 HA 中修改')
  }
  const plan = !options.slots && recoveryPlan(trig.triggers, act.actions)
  const needsPresenceGuard = !!(plan && plan.guard !== plan.legacyGuard && sameConfig(restoreGuard, plan.legacyGuard))
  const recovery = !!(plan && sameConfig(restore, plan.sources) && (needsPresenceGuard || sameConfig(restoreGuard, plan.guard))
    && sameConfig(asArray(raw.actions ?? raw.action).slice(options.daily?1:0), [guardedLight(act.actions[0] as Extract<SmartAction,{type:'light'}>,true)]))
  const optedOut = primary.some(t => t.alias === recoveryOffAlias)
  if (optedOut && recovery) {
    trig.unsupported = true
    trig.notes.push('恢复检查与已保存的关闭设置冲突，请在 HA 中核对')
  }
  if ((restore.length || restoreGuard) && !recovery) {
    trig.unsupported = true
    trig.notes.push('恢复检查已在 HA 中修改')
  }
  return {
    recovery, needsPresenceGuard, legacyLux: cond.legacyLux,
    source: JSON.stringify(raw),
    draft: {
      ...options, recover:recovery,
      configId: String(raw.id ?? configId),
      entityId,
      name: typeof raw.alias === 'string' && raw.alias.trim() ? raw.alias.trim() : fallbackName,
      description: typeof raw.description === 'string' ? raw.description : '',
      triggers: trig.triggers,
      window: cond.window,
      actions: act.actions
    },
    unsupported: trig.unsupported || cond.unsupported || act.unsupported,
    notes: [...trig.notes, ...cond.notes, ...act.notes]
  }
}

// 有人期间光线变暗或日落时也重新判断，必须同时满足原有的持续时间。
function darkTrigger(triggers: SmartTrigger[], w: SmartConditionWindow) {
  const t = triggers[0]
  if (w.mode !== 'lux' || !w.lux || triggers.length !== 1 || t?.type !== 'presence' || !t.occupied) return
  const state = toHaTrigger(t)
  const legacyTrigger = {trigger: 'numeric_state', id: 'qg_dark', entity_id: [w.lux.id], below: w.lux.below}
  const sunsetTrigger = {trigger: 'sun', id: 'qg_sunset', event: 'sunset'}
  return {
    legacyTrigger,
    triggers: [legacyTrigger, sunsetTrigger],
    condition: {condition: 'state', alias: '栖光持续有人', entity_id: t.entityId, state: 'on', ...(state.for ? {for: state.for} : {})}
  }
}

async function checkNewAutomation(id: string, triggers: Record<string, unknown>[]) {
  // 复用已保存的阈值和持续时间，定时和日出日落没有可补判的当前状态。
  const conditions = triggers.flatMap(({trigger, to, ...fields}): Record<string, unknown>[] => {
    if(fields.id==='qg_fryer' || fields.from || trigger==='numeric_state' && fields.for)return []
    delete fields.id
    if (trigger === 'state') return [{condition: 'state', state: to, ...fields}]
    if (trigger === 'numeric_state') return [{condition: 'numeric_state', ...fields}]
    return []
  })
  if (!conditions.length) return

  // 配置写入可能早于实体订阅更新。仅等待新实体，不重试执行。
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const rule = haAutomations.value.find(item => item.configId === id)
    if (!rule) {
      await new Promise(resolve => setTimeout(resolve, 100))
      continue
    }
    if (!rule.enabled || rule.running || rule.lastTriggered) return
    // 在 HA 端再次排除已自然触发的规则，并由自动化自身校验生效时段。
    await haSendWsMessage({
      type: 'execute_script',
      variables: {rule_id: rule.id},
      sequence: [
        {condition: 'or', conditions},
        {condition: 'template', value_template: "{{ is_state(rule_id, 'on') and state_attr(rule_id, 'last_triggered') is none }}"},
        {action: 'automation.trigger', target: {entity_id: rule.id}, data: {skip_condition: false}}
      ]
    })
    return
  }
  throw new Error('等待自动化实体超时')
}

export async function saveHaAutomation(draft: SmartAutomationDraft): Promise<string> {
  const name = draft.name.trim()
  if (!name) throw new Error('请填写自动化名称')
  if (!draft.triggers.length) throw new Error('请至少添加 1 个触发条件')
  if (!draft.actions.length && !draft.slots?.length) throw new Error('请至少添加 1 个执行动作')
  validateSlots(draft.slots??[])

  const id = draft.configId?.trim() || `qg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  const extra = darkTrigger(draft.triggers, draft.window)
  const all = draft.matchAll && draft.triggers.length>1
  const eventOnly = all && draft.triggers.some(isEvent)
  const triggers = draft.triggers.map(t => all && isEvent(t) ? {...toHaTrigger(t),id:'qg_event'} : toHaTrigger(t))
  const conditions = toHaConditions(draft.window)
  if (draft.pauseUntil && draft.pauseUntil > Date.now()/1000) conditions.push(pauseCheck(draft.pauseUntil))
  if (all) conditions.push(allCheck(draft.triggers))
  if (draft.triggers.some(t=>t.type==='fryer')) conditions.push(fryerGuard)
  if (extra) conditions.push(extra.condition)
  const plan = verifiedRecovery(draft)
  if (!plan && draft.recover!==false && !draft.slots?.length && recoveryPlan(draft.triggers, draft.actions)) throw new Error('传感器或灯光绑定已变化，请重新选择设备')
  // 用 HA 触发器的显示名称保留明确选择，不改变触发条件或用户描述。
  if (draft.recover === false && !draft.slots?.length && recoveryPlan(draft.triggers, draft.actions)) {
    triggers[0]!.alias = recoveryOffAlias
  }
  if (plan) conditions.push(plan.guard)
  const limits=limitBlocks(draft)
  conditions.push(...limits.conditions)
  const base = toHaActions(draft.actions,true,!!plan)
  const cooling = [...draft.actions,...(draft.slots??[]).flatMap(s=>s.actions)]
    .find(a=>a.type==='switch' && a.cooling)
  if (cooling?.type==='switch') {
    const plug=cards.value.find(c=>c.isPlug && c.plug?.id===cooling.entityIds[0])
    const printer=plug && cards.value.find(c=>c.isPrinter && c.id===savedPlugLinks.value[plug.id])
    if (!printer || !all || draft.slots?.length || draft.actions.length!==1 ||
        cooling.state!=='off' || cooling.entityIds.length!==1 || !verifyCooling(draft.triggers,printer.items)) {
      throw new Error('请核对关联插座，并保留打印完成、双喷嘴与热床冷却全部满足的条件')
    }
    const timer=coolingTimer(draft.triggers)
    if (timer) {
      // Keep the individual thresholds for lossless editing. Only the combined timer fires.
      for (const trigger of triggers) trigger.enabled=false
      triggers.push(timer)
    }
    base.unshift(coolingGuard(draft.triggers))
  }
  const actions = draft.slots?.length ? [{
    alias:'栖光分时动作',
    choose:draft.slots.map(slot=>({conditions:[slotCheck(slot)],sequence:toHaActions(slot.actions,true)})),
    ...(base.length?{default:base}:{})
  }] : base
  const payload = {
    id,
    alias: name,
    description: draft.description?.trim() ?? '',
    triggers: [...triggers, ...(extra ? extra.triggers : []), ...(plan?.sources ?? [])],
    conditions,
    actions:[...limits.actions,...actions],
    mode: 'single'
  }
  await haRequestConfig(`/api/config/automation/config/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
  if (!cooling && !eventOnly && !draft.configId?.trim() && !draft.entityId) {
    void checkNewAutomation(id, triggers).catch(() => {
      notice.value = '自动化已保存，未能确认首次执行结果，请查看触发记录'
    })
  }
  return id
}

// 单独调整暂停时，保留 HA 中的动作、触发、运行模式和所有其他字段。
export async function savePauseOnly(d:SmartAutomationDraft,source:string) {
  if(!d.entityId || !d.configId) throw new Error('无法定位原规则')
  const loaded=await loadHaAutomation(d.entityId,d.configId,d.name,id=>id)
  if(loaded.unsupported || loaded.source!==source || loaded.draft.configId!==d.configId) throw new Error('原规则已变化，请重新打开')
  const raw=JSON.parse(source)
  const field=raw.conditions!==undefined || raw.condition===undefined ? 'conditions':'condition'
  const conditions=asArray<Record<string,unknown>>(raw[field]).filter(c=>!String(c.alias).startsWith('栖光暂停至 '))
  if(d.pauseUntil) {
    if(d.pauseUntil<=Date.now()/1000) throw new Error('恢复时间已过，请重新选择')
    conditions.push(pauseCheck(d.pauseUntil))
  }
  await haRequestConfig('/api/config/automation/config/'+encodeURIComponent(d.configId),{
    method:'POST',body:JSON.stringify({...raw,[field]:conditions})
  })
}

export async function deleteHaAutomation(configId: string): Promise<void> {
  if (!configId) throw new Error('该自动化无法从网页删除，请前往 HA 管理')
  await haRequestConfig(`/api/config/automation/config/${encodeURIComponent(configId)}`, {
    method: 'DELETE'
  })
}

export async function loadHaScript(
  slug: string,
  fallbackName: string,
  entityNameLookup: (id: string) => string
): Promise<LoadedConfigResult<SmartScriptDraft>> {
  const raw = await haRequestConfig<Record<string, unknown>>(`/api/config/script/config/${encodeURIComponent(slug)}`)
  if (!raw) throw new Error('无法读取该场景配置')
  const act = parseHaActions(raw.sequence, entityNameLookup)
  return {
    draft: {
      slug,
      name: typeof raw.alias === 'string' && raw.alias.trim() ? raw.alias.trim() : fallbackName,
      description: typeof raw.description === 'string' ? raw.description : '',
      actions: act.actions
    },
    unsupported: act.unsupported,
    notes: act.notes
  }
}

export async function saveHaScript(draft: SmartScriptDraft): Promise<string> {
  const name = draft.name.trim()
  if (!name) throw new Error('请填写场景名称')
  if (!draft.actions.length) throw new Error('请至少添加 1 个执行动作')

  const slug = draft.slug?.trim() || `qg_${Date.now().toString(36)}`
  const payload = {
    alias: name,
    description: draft.description?.trim() ?? '',
    sequence: toHaActions(draft.actions),
    mode: 'single'
  }
  await haRequestConfig(`/api/config/script/config/${encodeURIComponent(slug)}`, {
    method: 'POST',
    body: JSON.stringify(payload)
  })
  return slug
}

export async function deleteHaScript(slug: string): Promise<void> {
  if (!slug) throw new Error('缺少场景标识')
  await haRequestConfig(`/api/config/script/config/${encodeURIComponent(slug)}`, {
    method: 'DELETE'
  })
}

export function describeTrigger(t: SmartTrigger): string {
  if(t.type==='fryer') return describeFryer(t)
  if (t.type === 'time') return `每天 ${t.at}`
  if (t.type === 'sun') {
    const base = t.event === 'sunrise' ? '日出' : '日落'
    if (!t.offsetMinutes) return `${base}时`
    return t.offsetMinutes > 0 ? `${base}后 ${t.offsetMinutes} 分钟` : `${base}前 ${Math.abs(t.offsetMinutes)} 分钟`
  }
  if (t.type === 'presence') {
    const st = t.occupied ? '检测到有人' : '无人'
    return `${t.label} ${st}${t.forMinutes > 0 ? `持续 ${t.forMinutes} 分钟` : ''}`
  }
  if (t.type === 'numeric') {
    const dir = t.direction === 'above' ? '高于' : '低于'
    return t.label+' '+dir+' '+t.value+(t.upper!==undefined?' 且低于 '+t.upper:'')+(t.unit??'')+(t.forMinutes?' 持续 '+t.forMinutes+' 分钟':'')
  }
  const st = DEVICE_STATE_LABELS[t.state] ?? t.state
  return `${t.label} ${t.from ? (DEVICE_STATE_LABELS[t.from]??t.from)+' → ' : ''}${st}${t.forMinutes > 0 ? `持续 ${t.forMinutes} 分钟` : ''}`
}

export function describeAction(a: SmartAction): string {
  if (a.type === 'delay') {
    return a.seconds >= 60 && a.seconds % 60 === 0
      ? `等待 ${a.seconds / 60} 分钟`
      : `等待 ${a.seconds} 秒`
  }
  if (a.type === 'notify') {
    const extra = a.printerReport ? '（含耗材与耗电统计）' : ''
    return `${routeLabel(a.route)} · ${a.title}：${a.body}${extra}`
  }
  if (a.type === 'light') {
    const verb = a.state === 'on' ? '打开' : '关闭'
    const bright = a.state === 'on' && a.brightnessPct !== undefined ? `（亮度 ${a.brightnessPct}%）` : ''
    return `${verb}${a.label}${bright}`
  }
  if (a.type === 'switch') {
    if (a.cooling) return `冷却复核后关闭${a.label}`
    return `${a.state === 'on' ? '打开' : '关闭'}${a.label}`
  }
  if (a.type === 'vacuum') {
    const map = {start: '开始清扫', return: '结束并返回基站', pause: '暂停清扫', stop: '停止清扫'} as const
    return `${a.label} · ${map[a.command]}`
  }
  return `${a.label} · ${a.summary}`
}

// 批量升级只改可核对的触发、条件和灯光动作，保留原配置其余字段。
export function upgradePayload(rule:HaAutomation, loaded:LoadedConfigResult<SmartAutomationDraft>) {
  const d=loaded.draft
  if (!rule.isQiguang || !loaded.source || (loaded.recovery && !loaded.needsPresenceGuard && !loaded.legacyLux) || loaded.unsupported ||
      d.configId!==rule.configId || d.slots?.length || d.actions.length!==1) return
  const a=d.actions[0]
  if (!a || (a.type!=='light' && a.type!=='switch')) return
  const light={...a,type:'light' as const}
  const plan=verifiedRecovery({...d,actions:[light],recover:true})
  if(!plan) return
  const raw=JSON.parse(loaded.source)
  if(raw.mode!=='single'||raw.trigger||raw.condition||raw.action||raw.id && raw.id!==rule.configId) return
  const dark=darkTrigger(d.triggers,d.window)
  const newWindowConds=toHaConditions(d.window)
  if (loaded.recovery) {
    let nextConditions=asArray<Record<string,unknown>>(raw.conditions)
    let nextTriggers=compatibleTriggers(raw.triggers)
    if (loaded.needsPresenceGuard) {
      if (nextConditions.filter(c=>sameConfig(c,plan.legacyGuard)).length!==1) return
      nextConditions=nextConditions.map(c=>sameConfig(c,plan.legacyGuard)?plan.guard:c)
    }
    if (loaded.legacyLux && d.window.lux) {
      const oldLux=legacyLuxCondition(d.window.lux)
      const newDark=newWindowConds[0]!
      if (nextConditions.filter(c=>sameConfig(c,oldLux)).length!==1) return
      nextConditions=nextConditions.map(c=>sameConfig(c,oldLux)?newDark:c)
      if (dark && !nextTriggers.some(t=>t.id==='qg_sunset')) {
        const idx=nextTriggers.findIndex(t=>t.id==='qg_dark')
        const sunset=dark.triggers.find(t=>t.id==='qg_sunset')
        if (idx>=0 && sunset) nextTriggers=[...nextTriggers.slice(0,idx+1),sunset,...nextTriggers.slice(idx+1)]
      }
    }
    return {...raw,triggers:nextTriggers,conditions:nextConditions}
  }
  const baseTriggers=d.triggers.map(toHaTrigger)
  const expectedTriggers=[...baseTriggers,...(dark ? [dark.legacyTrigger] : [])]
  const upgradedTriggers=[...baseTriggers,...(dark ? dark.triggers : [])]
  const expectedConds=[...toHaConditions(d.window, !!loaded.legacyLux),...(dark ? [dark.condition] : [])]
  const previous=asArray<Record<string,unknown>>(raw.conditions)
  // 增加触发或调整保护时间必须经用户确认。主动关闭的规则不进入候选列表。
  const original = compatibleTriggers(raw.triggers)
  if(original.some(t => t.alias === recoveryOffAlias)) return
  const triggerOk = sameConfig(original, expectedTriggers) || sameConfig(original, upgradedTriggers)
  if(!triggerOk||!sameConfig(previous.filter(c=>!String(c.alias).startsWith('栖光暂停至 ')),expectedConds)) return
  if(!sameConfig(raw.actions,toHaActions([a],true)) && !sameConfig(raw.actions,toHaActions([a]))) return
  const pauseConds=previous.filter(c=>String(c.alias).startsWith('栖光暂停至 '))
  const nextConds=[...newWindowConds,...pauseConds,...(dark ? [dark.condition] : []),plan.guard]
  return {...raw,triggers:[...upgradedTriggers,...plan.sources],conditions:nextConds,actions:toHaActions([light],true,true)}
}

export async function upgradeRule(rule:HaAutomation, source:string) {
  const current=haAutomations.value.find(r=>r.id===rule.id && r.configId===rule.configId)
  if(!current || current.running || current.enabled!==rule.enabled) throw new Error('规则状态变化或正在运行')
  const latest=await loadHaAutomation(rule.id,rule.configId,rule.name,id=>id)
  const payload=upgradePayload(current,latest)
  if(!payload || latest.source!==source) throw new Error('原配置已变化，请重新检查')
  await haRequestConfig('/api/config/automation/config/'+encodeURIComponent(rule.configId),{
    method:'POST',body:JSON.stringify(payload)
  })
}
