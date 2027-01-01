import {features, isRestrictedQuery} from './features'
import {fryerPhases,type FryerPhase,type FryerTrigger} from './fryerRules'
import {makeRoute, reminderSettings} from './reminders'
import {lightSensors, suggestLightWindow, presenceLight} from './automationLighting'
import {utilityBalanceSensors, electricityAccounts, lampDisplayName, type cards, type LightItem} from './home'
import {savedPlugLinks} from './preferences'
import {normalizePlugLinks} from './plugLinks'
import {buildAiCatalog, requestAiIntent, type AiAction} from './aiIntent'
import {cleanSpeechTranscript} from './nativeSpeech'
import type {AiRuleStep, AiRuleTrigger, AiRuleWindow} from '../server/llmIntent'
import {
  defaultConditionWindow,
  describeAction,
  describeTrigger,
  type SmartAction,
  type SmartAutomationDraft,
  type SmartConditionWindow,
  type SmartScriptDraft,
  type SmartTrigger
} from './automationApi'
import type {VoiceCard} from './voice'

export type PendingSmartDraft =
  | {
    kind: 'script'
    draft: SmartScriptDraft
    summary: string
    notes: string[]
    viaAi: boolean
  }
  | {
    kind: 'automation'
    draft: SmartAutomationDraft
    useDefaultMode: boolean
    pairMinutes?: number
    summary: string
    notes: string[]
    viaAi: boolean
  }

export interface SmartDraftParseResult {
  draft?: PendingSmartDraft
  error?: string
  viaAi?: boolean
}

type CardLike = (typeof cards.value)[number] & {roomKey: string}

const FORBIDDEN_RE = /(门锁|智能锁|开门|开锁|解锁|反锁|报警|复位|恢复出厂|童锁|物理锁)/

export const pairRequest = /(?:有人|人来|进门).{0,18}(?:(?:开|点亮).{0,8}灯|灯亮).{0,12}(?:无人|没人|人走|离开).{0,18}(?:(?:关|熄).{0,8}灯|灯灭)/

const utilityBalanceRequest = (text:string)=>/燃气|天然气|煤气|气费|中燃|水费|供排水/.test(text) && /余额|气费|水费/.test(text)
const utilityReminder = (text:string)=>utilityBalanceRequest(text) &&
  (/提醒|通知|推送/.test(text) || /(?:低于|小于|不足|少于).*告诉我/.test(text))

export function utilityBalanceDraft(id:string,value=30):PendingSmartDraft | null {
  if (!features.phonePush) return null
  const sensor=utilityBalanceSensors.value.find(s=>s.id===id)
  if (!sensor) return null
  const trigger:SmartTrigger={type:'numeric',entityId:id,label:sensor.label,direction:'below',value,unit:'元'}
  const name=sensor.label+'提醒'
  const action:SmartAction={type:'notify',title:name,body:sensor.label+'偏低，请及时查看'}
  return {kind:'automation',viaAi:false,useDefaultMode:true,notes:[],
    draft:{name,triggers:[trigger],actions:[action],window:defaultConditionWindow()},
    summary:describeTrigger(trigger)+' → '+describeAction(action)}
}

const printerReminder = /(?:打印|拓竹).*(?:提醒|通知|推送|告诉我)|(?:提醒|通知|推送|告诉我).*(?:打印|拓竹)/
const printerLightAuto = /(?:打印|拓竹).*(?:开始|启动|运行|工作中|完成|结束|打完|打印完|打印好).*(?:照明|腔灯|腔体灯|箱灯|开灯|关灯|打开灯|关闭灯)|(?:开始|启动|完成|结束|打完|打印完|打印好).*(?:打印|拓竹).*(?:照明|腔灯|腔体灯|箱灯|开灯|关灯|打开灯|关闭灯)/
const printerCoolOffAuto = /(?:打印|拓竹|喷嘴|热床|腔温|腔体温度).*(?:低于|小于|降到|降至|冷却|降温).*(?:断电|关电|关闭.*(?:电源|插座)|关.*(?:电源|插座))/
const fryerReminder = /炸锅.*(?:提醒|通知|推送|告诉我)|(?:提醒|通知|推送).*炸锅/
export function isSmartCreationRequest(raw: string): boolean {
  const text = cleanSpeechTranscript(raw)
  if (!text) return false
  if (utilityReminder(text) || pairRequest.test(text) || printerReminder.test(text) || printerLightAuto.test(text) || printerCoolOffAuto.test(text) || fryerReminder.test(text)) return true
  if (/(?:创建|新建|添加|建一个|建个|加一个|加个|设一个|设置一个|做个|做一个|新增).{0,18}(?:场景|自动化|联动|规则|定时|提醒|通知)/.test(text)) {
    return true
  }
  if (/(?:场景|自动化|联动|规则).{0,6}(?:创建|新建|添加)/.test(text)) {
    return true
  }
  if (/(?:每天|每晚|每早|工作日|周末|定时|日落|日出).{0,24}(?:自动|打开|开启|关闭|关掉|全关|全开|启动|扫地|清扫|切换|调到|调成|提醒|通知|发消息|发提醒|推送)/.test(text)) {
    return true
  }
  if (/(?:当|如果|只要|每次).{0,24}(?:有人|无人|低于|高于|超过|小于|大于|打开后|关闭后|启动|开始|清扫|扫地|完成|回充|异常).{0,18}(?:就|自动|给我|帮我)?(?:打开|开启|关闭|关掉|启动|调|提醒|通知|发消息|发提醒|推送)/.test(text)) {
    return true
  }
  if (/(?:有人|无人)(?:超过|持续)?\s*[零一二两三四五六七八九十\d]{0,3}\s*(?:分钟|分)?\s*(?:就|自动|便|给我|帮我)?(?:打开|开启|关闭|关掉|开|关|提醒|通知|发消息|发提醒|推送)/.test(text)) {
    return true
  }
  if (/(?:门口|玄关|客厅|主卧|卫生间|洗漱区|小科|扫地机|扫地机器人|电费|余额).{0,16}(?:有人|无人|启动|开始|清扫|扫地|完成|回充|异常|低于|高于|超过|小于|大于).{0,12}(?:提醒|通知|发消息|发提醒|推送)/.test(text)) {
    return true
  }
  return false
}

function shortRoom(name: string): string {
  const noBrand = name.replace(/\s*·\s*[^·]+$/, '').trim()
  return noBrand.replace(/^\S+\s+/, '').trim() || noBrand || name
}

function normalizeForMatch(s: string): string {
  return s.replace(/[\s·\-_]/g, '').toLowerCase()
}

function toSafeCards(viewCards: readonly CardLike[]) {
  return viewCards.filter(c => !c.isLock && !/门锁|智能锁|报警/.test(c.name))
}

function resolveLightStep(
  step: Extract<AiRuleStep, {type: 'light_power'}>,
  safeCards: readonly CardLike[],
  rooms: Map<string, string>
): SmartAction | null {
  const allLamps: {id: string, name: string, room: string, rawRoom: string}[] = []
  for (const c of safeCards) {
    if (!c.hasLamp) continue
    const r = shortRoom(rooms.get(c.roomKey) || c.room)
    const rawR = shortRoom(c.room)
    for (const item of c.items.filter((i): i is LightItem => !!i.light)) {
      allLamps.push({id: item.id, name: lampDisplayName(c, item), room: r, rawRoom: rawR})
    }
  }
  if (!allLamps.length) return null

  const roomQ = step.room ? normalizeForMatch(step.room) : ''
  const targetQ = step.target ? normalizeForMatch(step.target) : ''
  const matchRoom = (l: {room: string, rawRoom: string}) => {
    const rn = normalizeForMatch(l.room)
    const rrn = normalizeForMatch(l.rawRoom)
    return rn === roomQ || rn.includes(roomQ) || roomQ.includes(rn) ||
      rrn === roomQ || rrn.includes(roomQ) || roomQ.includes(rrn)
  }

  const fmtLampLabel = (l: {room: string, name: string}) =>
    l.name.startsWith(l.room) || /^(?:主卫|客卫|主卧|次卧|南卧|北卧|客厅|玄关|餐厅|厨房|洗漱区|干区|阳台)/.test(l.name)
      ? l.name
      : `${l.room} · ${l.name}`

  if (targetQ) {
    const inRoom = roomQ ? allLamps.filter(matchRoom) : allLamps
    const exact = inRoom.filter(l => normalizeForMatch(l.name) === targetQ || normalizeForMatch(l.room + l.name) === targetQ || normalizeForMatch(l.name) === roomQ + targetQ)
    if (exact.length) {
      return {
        type: 'light',
        entityIds: exact.map(l => l.id),
        label: exact.map(fmtLampLabel).join('、'),
        state: step.state,
        ...(step.brightnessPct !== undefined ? {brightnessPct: step.brightnessPct} : {})
      }
    }
    if (!(roomQ && targetQ === roomQ + '灯')) {
      const fuzzy = inRoom.filter(l => {
        const ln = normalizeForMatch(l.name)
        const full = normalizeForMatch(l.room + l.name)
        return ln === targetQ || full === targetQ || ln.includes(targetQ) || targetQ.includes(ln)
      })
      const pool = fuzzy.length ? fuzzy : allLamps.filter(l => {
        const ln = normalizeForMatch(l.name)
        const full = normalizeForMatch(l.room + l.name)
        return ln === targetQ || full === targetQ || ln.includes(targetQ) || targetQ.includes(ln)
      })
      if (pool.length) {
        return {
          type: 'light',
          entityIds: pool.map(l => l.id),
          label: pool.length === 1 ? fmtLampLabel(pool[0]!) : `${step.target}`,
          state: step.state,
          ...(step.brightnessPct !== undefined ? {brightnessPct: step.brightnessPct} : {})
        }
      }
    }
  }

  if (roomQ) {
    const byRoom = allLamps.filter(matchRoom)
    const byName = byRoom.length ? byRoom : allLamps.filter(l => normalizeForMatch(l.name).includes(roomQ))
    if (byName.length) {
      return {
        type: 'light',
        entityIds: byName.map(l => l.id),
        label: byName.length > 1 ? `${step.room}全部灯光` : fmtLampLabel(byName[0]!),
        state: step.state,
        ...(step.brightnessPct !== undefined ? {brightnessPct: step.brightnessPct} : {})
      }
    }
  }

  if (step.all) {
    return {
      type: 'light',
      entityIds: allLamps.map(l => l.id),
      label: '全屋灯光',
      state: step.state,
      ...(step.brightnessPct !== undefined ? {brightnessPct: step.brightnessPct} : {})
    }
  }
  return null
}

function resolvePlugOrSwitchStep(
  step: Extract<AiRuleStep, {type: 'plug_power' | 'switch_power'}>,
  safeCards: readonly CardLike[],
  rooms: Map<string, string>
): SmartAction | null {
  if (step.type === 'plug_power') {
    const plugs = safeCards
      .filter(c => c.isPlug && c.plug)
      .map(c => ({id: c.plug!.id, name: c.name, room: shortRoom(rooms.get(c.roomKey) || c.room)}))
    if (!plugs.length) return null
    if (step.all) {
      return {type: 'switch', entityIds: plugs.map(p => p.id), label: '全部智能插座', state: step.state}
    }
    const tq = step.target ? normalizeForMatch(step.target) : ''
    const rq = step.room ? normalizeForMatch(step.room) : ''
    const hits = plugs.filter(p =>
      (tq && (normalizeForMatch(p.name).includes(tq) || normalizeForMatch(p.room + p.name).includes(tq))) ||
      (!tq && rq && normalizeForMatch(p.room).includes(rq))
    )
    if (hits.length) {
      return {
        type: 'switch',
        entityIds: hits.map(p => p.id),
        label: hits.length === 1 ? `${hits[0]!.room} · ${hits[0]!.name}` : `${step.room || step.target}插座`,
        state: step.state
      }
    }
    return null
  }

  const rockers = safeCards.flatMap(c => {
    const rName = shortRoom(rooms.get(c.roomKey) || c.room)
    return c.rockers
      .filter(r => r.toggle && r.rocker?.mode !== '无线开关')
      .map(r => ({id: r.id, room: rName, label: r.rocker?.title || r.rocker?.label || c.name}))
  })
  if (!rockers.length) return null
  if (step.all) {
    return {type: 'switch', entityIds: rockers.map(r => r.id), label: '全屋墙壁开关', state: step.state}
  }
  const rq = step.room ? normalizeForMatch(step.room) : ''
  const hits = rq ? rockers.filter(r => normalizeForMatch(r.room).includes(rq)) : []
  if (hits.length) {
    return {type: 'switch', entityIds: hits.map(r => r.id), label: `${step.room}开关`, state: step.state}
  }
  return null
}

function resolveApplianceStep(
  step: Extract<AiRuleStep, {type: 'appliance'}>,
  safeCards: readonly CardLike[],
  rooms: Map<string, string>
): SmartAction | null {
  const tq = normalizeForMatch(step.target)
  const candidates = safeCards.filter(c => !c.isLamp && !c.isPlug && !c.isVacuum && !c.rockers.length && !c.presence)
  const match = candidates.find(c => {
    const r = shortRoom(rooms.get(c.roomKey) || c.room)
    const full = normalizeForMatch(r + c.name)
    const cn = normalizeForMatch(c.name)
    return cn === tq || full === tq || full.includes(tq) || tq.includes(cn)
  })
  if (!match) return null
  const label = `${shortRoom(rooms.get(match.roomKey) || match.room)} · ${match.name}`
  const cmd = step.command
  const val = step.value

  const cli = match.items.find(i => !!i.climate)
  if (cli?.climate) {
    if (cmd === 'off') return {type: 'appliance', domain: 'climate', entityId: cli.id, label, service: 'turn_off', summary: '关闭'}
    if (cmd === 'on') return {type: 'appliance', domain: 'climate', entityId: cli.id, label, service: 'turn_on', summary: '开启'}
    if (cmd === 'temp' && typeof val === 'number') {
      return {type: 'appliance', domain: 'climate', entityId: cli.id, label, service: 'set_temperature', data: {temperature: val}, summary: `调至 ${val}°C`}
    }
    if ((cmd === 'preset' || cmd === 'mode') && typeof val === 'string') {
      const hit = cli.climate.presetModes.find(p => p.includes(val) || val.includes(p))
      if (hit) return {type: 'appliance', domain: 'climate', entityId: cli.id, label, service: 'set_preset_mode', data: {preset_mode: hit}, summary: hit}
      const modeMap: Record<string, string> = {暖风: 'heat', 制热: 'heat', 制冷: 'cool', 换气: 'fan_only', 送风: 'fan_only', 干燥: 'dry', 除湿: 'dry', 自动: 'auto'}
      const hvac = modeMap[val] || val
      if (cli.climate.hvacModes.includes(hvac)) {
        return {type: 'appliance', domain: 'climate', entityId: cli.id, label, service: 'set_hvac_mode', data: {hvac_mode: hvac}, summary: val}
      }
    }
  }

  const hum = match.items.find(i => !!i.humidifier)
  if (hum?.humidifier) {
    if (cmd === 'off') return {type: 'appliance', domain: 'humidifier', entityId: hum.id, label, service: 'turn_off', summary: '关闭'}
    if (cmd === 'on') return {type: 'appliance', domain: 'humidifier', entityId: hum.id, label, service: 'turn_on', summary: '开启'}
    if (cmd === 'humidity' && typeof val === 'number') {
      return {type: 'appliance', domain: 'humidifier', entityId: hum.id, label, service: 'set_humidity', data: {humidity: val}, summary: `湿度 ${val}%`}
    }
    if ((cmd === 'mode' || cmd === 'preset') && typeof val === 'string') {
      const hit = hum.humidifier.modes.find(m => m.includes(val) || val.includes(m))
      if (hit) return {type: 'appliance', domain: 'humidifier', entityId: hum.id, label, service: 'set_mode', data: {mode: hit}, summary: hit}
    }
  }

  const fan = match.items.find(i => !!i.fan)
  if (fan?.fan) {
    if (cmd === 'off') return {type: 'appliance', domain: 'fan', entityId: fan.id, label, service: 'turn_off', summary: '关闭'}
    if (cmd === 'on') return {type: 'appliance', domain: 'fan', entityId: fan.id, label, service: 'turn_on', summary: '开启'}
    if ((cmd === 'mode' || cmd === 'preset') && typeof val === 'string') {
      const hit = fan.fan.presetModes.find(p => p.includes(val) || val.includes(p))
      if (hit) return {type: 'appliance', domain: 'fan', entityId: fan.id, label, service: 'set_preset_mode', data: {preset_mode: hit}, summary: hit}
    }
  }

  const wh = match.items.find(i => !!i.waterHeater)
  if (wh?.waterHeater) {
    if (cmd === 'off') return {type: 'appliance', domain: 'water_heater', entityId: wh.id, label, service: 'turn_off', summary: '关闭'}
    if (cmd === 'on') return {type: 'appliance', domain: 'water_heater', entityId: wh.id, label, service: 'turn_on', summary: '开启加热'}
    if (cmd === 'temp' && typeof val === 'number') {
      return {type: 'appliance', domain: 'water_heater', entityId: wh.id, label, service: 'set_temperature', data: {temperature: val}, summary: `水温 ${val}°C`}
    }
  }

  const cov = match.items.find(i => !!i.cover)
  if (cov?.cover) {
    if (cmd === 'on') return {type: 'appliance', domain: 'cover', entityId: cov.id, label, service: 'open_cover', summary: '打开'}
    if (cmd === 'off') return {type: 'appliance', domain: 'cover', entityId: cov.id, label, service: 'close_cover', summary: '关闭'}
    if (cmd === 'stop') return {type: 'appliance', domain: 'cover', entityId: cov.id, label, service: 'stop_cover', summary: '停止'}
  }

  const mp = match.items.find(i => !!i.media)
  if (mp?.media) {
    if (cmd === 'off') return {type: 'appliance', domain: 'media_player', entityId: mp.id, label, service: 'turn_off', summary: '关闭'}
    if (cmd === 'on') return {type: 'appliance', domain: 'media_player', entityId: mp.id, label, service: 'turn_on', summary: '开启'}
    if (cmd === 'pause') return {type: 'appliance', domain: 'media_player', entityId: mp.id, label, service: 'media_pause', summary: '暂停播放'}
  }

  const sw = match.items.find(i => i.id.startsWith('switch.') && i.toggle && (i.priority ?? 0) >= 5)
  if (sw && (cmd === 'on' || cmd === 'off')) {
    return {type: 'appliance', domain: 'switch', entityId: sw.id, label, service: cmd === 'on' ? 'turn_on' : 'turn_off', summary: cmd === 'on' ? '开启' : '关闭'}
  }

  return null
}

function resolveTrigger(
  trig: AiRuleTrigger,
  safeCards: readonly CardLike[],
  rooms: Map<string, string>
): SmartTrigger | null {
  if (trig.type === 'time') {
    return {type: 'time', at: trig.at}
  }
  if (trig.type === 'sun') {
    return {type: 'sun', event: trig.event, offsetMinutes: trig.offsetMinutes ?? 0}
  }
  if (trig.type === 'presence') {
    const rawRoom = trig.room.replace(/门口|门外|入户/, '玄关')
    const rq = normalizeForMatch(rawRoom)
    const presenceCards = safeCards.filter(c => !!c.presence)
    const sensors = presenceCards.flatMap(c => {
      const bin = c.items.find(i => i.presence)
        ?? c.items.find(i => i.id.startsWith('binary_sensor.') && /有人|无人|存在|presence|occupancy/i.test(i.id + ' ' + i.name))
        ?? c.items.find(i => i.id.startsWith('binary_sensor.'))
      const rName = shortRoom(rooms.get(c.roomKey) || c.room)
      const rawR = shortRoom(c.room)
      const shared = presenceCards.some(other => other !== c && other.roomKey === c.roomKey)
      const base = shared ? (c.name.replace(/人在传感器$/, '').trim() || c.name) : rName
      const label = base.endsWith('人在传感器') ? base : `${base}人在传感器`
      return bin ? [{id: bin.id, room: rName, rawRoom: rawR, name: c.name, label}] : []
    })
    const hit = sensors.find(s =>
      normalizeForMatch(s.name).includes(rq) ||
      normalizeForMatch(s.room) === rq || normalizeForMatch(s.room).includes(rq) || rq.includes(normalizeForMatch(s.room)) ||
      normalizeForMatch(s.rawRoom) === rq || normalizeForMatch(s.rawRoom).includes(rq)
    )
    if (!hit) return null
    return {
      type: 'presence',
      entityId: hit.id,
      label: hit.label,
      occupied: trig.occupied,
      forMinutes: trig.forMinutes ?? 0
    }
  }
  if (trig.type === 'numeric') {
    const sq = normalizeForMatch(trig.sensor)
    if (/燃气|天然气|煤气|气费|中燃|水费|供排水/.test(sq)) {
      const sensor=utilityBalanceSensors.value.find(s=>normalizeForMatch(s.label)===sq)
      return sensor ? {type:'numeric',entityId:sensor.id,label:sensor.label,unit:'元',direction:trig.direction,value:trig.value} : null
    }
    const pool: {id: string, label: string, unit: string}[] = []
    for (const acc of electricityAccounts.value) {
      const balId = acc.entityIds.find(id => id.endsWith('_balance'))
      if (balId) pool.push({id: balId, label: `${acc.shortName}电费余额`, unit: '元'})
    }
    for (const c of safeCards) {
      if (c.isLamp || c.isPlug || c.isVacuum || c.isPrinter || c.rockers.length) continue
      const rName = shortRoom(rooms.get(c.roomKey) || c.room)
      for (const item of c.items) {
        if (!item.id.startsWith('sensor.')) continue
        if ((item.deviceClass === 'humidity' || /湿度/.test(item.name)) && !/目标|设定/.test(item.name)) {
          pool.push({id: item.id, label: `${rName}湿度`, unit: '%'})
          break
        }
      }
      for (const item of c.items) {
        if (!item.id.startsWith('sensor.')) continue
        if (item.deviceClass === 'temperature' && !/目标|设定|冷藏|冷冻|水温|室外/.test(item.name)) {
          pool.push({id: item.id, label: `${rName}温度`, unit: '°C'})
          break
        }
      }
    }
    const hit = pool.find(p => {
      const pl = normalizeForMatch(p.label)
      return pl === sq || pl.includes(sq) || sq.includes(pl)
    }) ?? (sq.includes('电费') || sq.includes('余额')
      ? pool.find(p => p.unit === '元')
      : sq.includes('湿度')
        ? pool.find(p => p.unit === '%')
        : sq.includes('温度')
          ? pool.find(p => p.unit === '°C')
          : undefined)
    if (!hit) return null
    return {
      type: 'numeric',
      entityId: hit.id,
      label: hit.label,
      direction: trig.direction,
      value: trig.value,
      unit: hit.unit
    }
  }

  // device_state
  const tq = normalizeForMatch(trig.target)
  const presenceCards = safeCards.filter(c => !!c.presence)
  for (const c of safeCards) {
    if (c.presence && (trig.state === 'on' || trig.state === 'off')) {
      const rName = shortRoom(rooms.get(c.roomKey) || c.room)
      const shared = presenceCards.some(other => other !== c && other.roomKey === c.roomKey)
      const base = shared ? (c.name.replace(/人在传感器$/, '').trim() || c.name) : rName
      const label = base.endsWith('人在传感器') ? base : `${base}人在传感器`
      if (
        normalizeForMatch(label).includes(tq) || tq.includes(normalizeForMatch(base)) ||
        (tq.includes('人在') && (tq.includes(normalizeForMatch(rName)) || normalizeForMatch(c.name).includes(tq.replace(/人在传感器|传感器|人在/g, ''))))
      ) {
        const bin = c.items.find(i => i.presence)
          ?? c.items.find(i => i.id.startsWith('binary_sensor.') && /有人|无人|存在|presence|occupancy/i.test(i.id + ' ' + i.name))
          ?? c.items.find(i => i.id.startsWith('binary_sensor.'))
        if (bin) {
          return {type: 'presence', entityId: bin.id, label, occupied: trig.state === 'on', forMinutes: trig.forMinutes ?? 0}
        }
      }
    }
    if (c.isVacuum) {
      const vacEnt = c.items.find(i => !!i.vacuum)
      if (vacEnt && (normalizeForMatch(c.name).includes(tq) || tq.includes(normalizeForMatch(c.name)) || /扫地|机器人|小科/.test(trig.target))) {
        return {type: 'device_state', entityId: vacEnt.id, label: c.name, state: trig.state, forMinutes: trig.forMinutes ?? 0}
      }
    }
    if (c.hasLamp) {
      for (const item of c.items.filter((i): i is LightItem => !!i.light)) {
        const name = lampDisplayName(c, item)
        if (normalizeForMatch(name).includes(tq) || tq.includes(normalizeForMatch(name))) {
          return {type: 'device_state', entityId: item.id, label: name, state: trig.state, forMinutes: trig.forMinutes ?? 0}
        }
      }
    }
    if (c.isPlug && c.plug) {
      const rName = shortRoom(rooms.get(c.roomKey) || c.room)
      if (normalizeForMatch(rName + c.name).includes(tq)) {
        return {type: 'device_state', entityId: c.plug.id, label: `${rName} · ${c.name}`, state: trig.state, forMinutes: trig.forMinutes ?? 0}
      }
    }
  }
  return null
}

function resolveWindow(w?: AiRuleWindow): SmartConditionWindow {
  const base = defaultConditionWindow()
  if (!w) return base
  return {
    mode: w.mode,
    after: w.after || base.after,
    before: w.before || base.before,
    weekdays: w.weekdays ? [...w.weekdays] : []
  }
}

export function compileAiRuleDraft(
  action: Extract<AiAction, {type: 'create_scene' | 'create_automation'}>,
  viewCards: readonly CardLike[],
  rooms: Map<string, string>,
  viaAi = true,
  query?: string
): PendingSmartDraft | null {
  const safeCards = toSafeCards(viewCards)
  const notes: string[] = []
  const actions: SmartAction[] = []

  const vacCard = safeCards.find(c => c.isVacuum)
  const vacEnt = vacCard?.items.find(i => !!i.vacuum)

  for (const step of action.steps) {
    if (step.type === 'delay') {
      actions.push({type: 'delay', seconds: step.seconds})
    } else if (step.type === 'notify') {
      if (!features.phonePush) return null
      const route = /手机|推送/.test(query ?? '') ? undefined : makeRoute(reminderSettings.value)
      actions.push({type: 'notify', title: step.title, body: step.body, route})
    } else if (step.type === 'light_power') {
      const resolved = resolveLightStep(step, safeCards, rooms)
      if (resolved) actions.push(resolved)
      else notes.push(`未找到灯光「${step.target || step.room || '目标'}」`)
    } else if (step.type === 'switch_power' || step.type === 'plug_power') {
      const resolved = resolvePlugOrSwitchStep(step, safeCards, rooms)
      if (resolved) actions.push(resolved)
      else notes.push(`未找到开关或插座「${step.type === 'plug_power' ? (step.target || step.room || '目标') : (step.room || '目标')}」`)
    } else if (step.type === 'vacuum') {
      if (vacCard && vacEnt) {
        actions.push({type: 'vacuum', entityId: vacEnt.id, label: vacCard.name, command: step.command})
      } else {
        notes.push('未找到扫地机器人')
      }
    } else if (step.type === 'appliance') {
      const resolved = resolveApplianceStep(step, safeCards, rooms)
      if (resolved) actions.push(resolved)
      else notes.push(`未找到家电动作「${step.target}」`)
    }
  }

  if (!actions.length) return null

  if (action.type === 'create_scene') {
    const summary = `一键场景「${action.name}」：${actions.map(describeAction).join(' → ')}`
    return {
      kind: 'script',
      draft: {name: action.name, actions},
      summary,
      notes,
      viaAi
    }
  }

  const triggers: SmartTrigger[] = []
  for (const t of action.triggers) {
    const resolved = resolveTrigger(t, safeCards, rooms)
    if (resolved) triggers.push(resolved)
    else notes.push('有部分触发传感器未在当前家庭中找到')
  }
  if (!triggers.length) return null

  const window = resolveWindow(action.window)
  // 模型可能在未指定时段时补出 always，星期限制仍单独保留。
  const allDay = /全天|整天|不分昼夜|不分白天黑夜|任何时间|不限时段|24小时|二十四小时/.test(query ?? '')
  if (allDay && window.mode !== 'custom') window.mode = 'always'
  const inferredNight = window.mode === 'night' && query !== undefined && !/夜|晚|天黑|日落|日出|天亮|傍晚|黄昏/.test(query) &&
    triggers.length === 1 && triggers[0]?.type === 'presence' && triggers[0].occupied && actions.some(a => a.type === 'light' && a.state === 'on')
  const useDefaultMode = !allDay && (inferredNight || (window.mode === 'always' && (!action.window || query !== undefined)))
  if (useDefaultMode) suggestLightWindow(window, triggers, actions, lightSensors(safeCards))
  const luxLimit = query?.match(/(?:低于|小于|不足)\s*(\d+(?:\.\d+)?)\s*(?:lx|lux|勒克斯)/i)
  if (window.mode === 'lux' && window.lux && luxLimit && Number(luxLimit[1]) > 0) window.lux.below = Number(luxLimit[1])
  const winTag = window.mode === 'lux' ? `（夜间或暗于 ${window.lux?.below} lx）` : window.mode === 'night' ? '（仅夜间）' : window.mode === 'custom' ? `（${window.after}–${window.before}）` : ''
  const summary = `自动化「${action.name}」：${triggers.map(describeTrigger).join(' / ')}${winTag} → ${actions.map(describeAction).join('、')}`
  return {
    kind: 'automation',
    draft: {name: action.name, triggers, window, actions},
    useDefaultMode: useDefaultMode && !luxLimit,
    summary,
    notes,
    viaAi
  }
}

function parseZhSmallNum(s: string): number {
  if (/^\d+$/.test(s)) return Number(s)
  const map: Record<string, number> = {零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9}
  if (s === '十') return 10
  if (s.startsWith('十')) return 10 + (map[s.slice(1)] ?? 0)
  if (s.endsWith('十')) return (map[s[0]!] ?? 0) * 10
  if (s.includes('十')) {
    const [a, b] = s.split('十')
    return (map[a!] ?? 0) * 10 + (map[b!] ?? 0)
  }
  return map[s] ?? NaN
}

// ── Local Rule Fallback Parser (works even without AI key or before Worker redeploy) ──
function parseSpokenTime(text: string): string | null {
  const colon = text.match(/(\d{1,2})\s*[:：]\s*(\d{2})/)
  if (colon) {
    let hh = Number(colon[1])
    const mm = Number(colon[2])
    if (/(晚上|晚间|夜里|夜间|下午)/.test(text) && hh >= 1 && hh <= 11) hh += 12
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
    }
  }
  const zh = text.match(/(早上|早晨|上午|中午|下午|晚上|晚间|夜间|夜里|凌晨)?\s*([零一二两三四五六七八九十\d]{1,3})\s*(?:点|时)(半|一刻|三刻|[零一二两三四五六七八九十\d]{1,3}\s*分?)?/)
  if (!zh) return null
  const period = zh[1] || ''
  let hh = parseZhSmallNum(zh[2]!)
  if (!Number.isFinite(hh)) return null
  if (/(晚上|晚间|夜间|夜里|下午)/.test(period) && hh >= 1 && hh <= 11) hh += 12
  if (period === '凌晨' && hh === 12) hh = 0
  const mRaw = (zh[3] || '').replace(/分$/, '').trim()
  let mm = 0
  if (mRaw === '半') mm = 30
  else if (mRaw === '一刻') mm = 15
  else if (mRaw === '三刻') mm = 45
  else if (mRaw) {
    const parsedM = parseZhSmallNum(mRaw)
    if (Number.isFinite(parsedM)) mm = parsedM
  }
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function parseLocalRuleDraft(
  raw: string,
  viewCards: readonly CardLike[],
  rooms: Map<string, string>,
  diag?: string[]
): PendingSmartDraft | null {
  const text = cleanSpeechTranscript(raw)
  if (!text || FORBIDDEN_RE.test(text)) return null
  // 水费、燃气走专用解析，不能让通用“余额”回退到第一块电表。
  if (utilityBalanceRequest(text)) return null

  const roomSet = new Set<string>()
  for (const [k, name] of rooms.entries()) {
    if (k === '') continue
    const r = shortRoom(name)
    if (r && r !== '全屋' && r !== '未分区') roomSet.add(r)
  }
  for (const c of viewCards) {
    const r = shortRoom(c.room)
    if (r && r !== '全屋' && r !== '未分区') roomSet.add(r)
    if (c.presence) {
      const sub = c.name.replace(/人在传感器$/, '').trim()
      if (sub && !/^(?:小米|米家|人在|传感器)$/.test(sub)) roomSet.add(sub)
    }
  }
  const roomList = Array.from(roomSet).sort((a, b) => b.length - a.length)

  const triggers: AiRuleTrigger[] = []
  let window: AiRuleWindow | undefined

  // 1. Triggers
  const at = parseSpokenTime(text)
  if (at) {
    triggers.push({type: 'time', at})
  } else if (/日落|天黑/.test(text)) {
    triggers.push({type: 'sun', event: 'sunset', offsetMinutes: 0})
  } else if (/日出|天亮/.test(text)) {
    triggers.push({type: 'sun', event: 'sunrise', offsetMinutes: 0})
  }

  if (/(有人|无人)/.test(text)) {
    const occupied = !/无人/.test(text)
    const normalizedText = text.replace(/门口|门外|入户/g, '玄关')
    const pRoom = roomList.find(r => normalizedText.includes(r))
    const forM = text.match(/(?:持续|超过)?\s*([零一二两三四五六七八九十\d]{1,3})\s*分钟/)
    const parsedFor = forM ? parseZhSmallNum(forM[1]!) : 0
    if (pRoom) {
      triggers.push({type: 'presence', room: pRoom, occupied, forMinutes: Number.isFinite(parsedFor) && parsedFor > 0 ? parsedFor : 0})
    }
    if (/(晚上|夜间|夜里|天黑后|日落后)/.test(text)) {
      window = {mode: 'night'}
    }
  }

  const wantsNotify = /(提醒|通知|发消息|发提醒|发个提醒|发条消息|推送|告诉我)/.test(text)
  if (wantsNotify && /(小科|扫地机|扫地机器人)/.test(text)) {
    const vacState: Extract<AiRuleTrigger, {type: 'device_state'}>['state'] =
      /(异常|卡住|报错|故障)/.test(text) ? 'error'
        : /(完成|结束|停靠|回到基站)/.test(text) ? 'docked'
          : /(回充|返回)/.test(text) ? 'returning'
            : /暂停/.test(text) ? 'paused'
              : 'cleaning'
    triggers.push({type: 'device_state', target: '小科', state: vacState})
  }

  const numMatch = text.match(/(电费|余额|湿度|温度).{0,6}(低于|小于|高于|大于|超过)\s*(\d+(?:\.\d+)?)/)
  if (numMatch) {
    const kind = numMatch[1]!
    const dir = /低于|小于/.test(numMatch[2]!) ? 'below' : 'above'
    const value = Number(numMatch[3])
    const r = roomList.find(x => text.includes(x))
    const sensor = kind === '电费' || kind === '余额' ? '电费余额' : `${r || ''}${kind}`
    triggers.push({type: 'numeric', sensor, direction: dir, value})
  }

  // 2. Steps
  const steps: AiRuleStep[] = []
  if (wantsNotify) {
    const t0 = triggers[0]
    let title = '栖光提醒'
    let body = '智能自动化已触发'
    if (t0?.type === 'presence') {
      title = `${t0.room}有人提醒`
      body = `${t0.room}${t0.occupied ? '检测到有人活动' : '已变为无人'}`
    } else if (t0?.type === 'device_state' && /小科|扫地/.test(t0.target)) {
      title = '扫地机提醒'
      body = t0.state === 'cleaning' ? '小科已开始清扫'
        : t0.state === 'docked' ? '小科已清扫完成并回到基站'
          : t0.state === 'returning' ? '小科正在返回基站'
            : t0.state === 'error' ? '小科清扫异常，请及时查看'
              : '小科状态已更新'
    } else if (t0?.type === 'numeric') {
      title = `${t0.sensor}提醒`
      body = `${t0.sensor}已${t0.direction === 'below' ? '低于' : '高于'} ${t0.value}`
    } else if (t0?.type === 'time') {
      title = '定时提醒'
      body = `已到 ${t0.at}`
    }
    steps.push({type: 'notify', title, body})
  }

  const clauses = text.split(/[，,。；;]|(?:并且|并把|并|然后|同时|顺便|再)/).map(s => s.trim()).filter(Boolean)
  const triggerRoom = triggers.find((t): t is Extract<AiRuleTrigger, {type: 'presence'}> => t.type === 'presence')?.room
  for (const clause of clauses) {
    if (wantsNotify && /(提醒|通知|发消息|发提醒|推送|告诉我)/.test(clause) && !/(打开|开启|关闭|关掉|全关|全开|调到|调成)/.test(clause)) {
      continue
    }
    const afterCond = clause
      .replace(/^.*?(?:就|自动|场景|模式|规则)/, '')
      .replace(/^.*?(?:有人|无人)(?:(?:超过|持续)\s*[零一二两三四五六七八九十\d]{1,3}\s*(?:分钟|分))?/, '')
      .trim()
    const actPart = afterCond || clause
    const actForState = actPart.replace(/玄关|开关|开水|网关|离开/g, '')
    const state: 'on' | 'off' | null = /(关闭|关掉|关上|全关|熄灭|关一下)/.test(actForState)
      ? 'off'
      : /(打开|开启|全开|点亮|启动|开一下)/.test(actForState)
        ? 'on'
        : /关(?=[\u4e00-\u9fff]|$)/.test(actForState)
          ? 'off'
          : /开(?=[\u4e00-\u9fff]|$)/.test(actForState)
            ? 'on' : null

    if (!wantsNotify && /(扫地|小科|机器人|清扫|回充|充电)/.test(actPart)) {
      const cmd = /(回充|充电|回家|返回)/.test(actPart) ? 'return'
        : /暂停/.test(actPart) ? 'pause'
          : /停止/.test(actPart) ? 'stop' : 'start'
      steps.push({type: 'vacuum', command: cmd})
      continue
    }
    if (/(插座)/.test(actPart) && state) {
      const r = roomList.find(x => actPart.includes(x)) || triggerRoom
      steps.push({type: 'plug_power', ...(r ? {room: r} : {all: true}), state})
      continue
    }
    if (/灯/.test(actPart) && state) {
      const explicitRoom = roomList.find(x => actPart.includes(x))
      const wantsWholeHouse = /全屋.{0,3}灯/.test(actPart) || (!explicitRoom && !triggerRoom && /(全部|所有).{0,3}灯/.test(actPart))
      if (wantsWholeHouse) {
        steps.push({type: 'light_power', all: true, state})
        continue
      }
      const r = explicitRoom || triggerRoom
      const wantsRoomAll = /(?:全部|所有|全).{0,2}灯/.test(actPart) || (r ? actPart.includes(`${r}的灯`) : false)
      const lampKw = wantsRoomAll ? undefined : actPart.match(/(?:客厅|主卧|次卧|南卧|北卧|餐厅|厨房|玄关|主卫|客卫|卫生间|洗漱区)?(?:灯带|筒灯|射灯|吊灯|吸顶灯|主灯|氛围灯|夜灯|灯)/)?.[0]
      if (lampKw && lampKw !== '灯') {
        if (r && lampKw === `${r}灯`) {
          const targetNorm = normalizeForMatch(lampKw)
          const hasExactRoomLamp = viewCards.some(c =>
            c.hasLamp && !c.isLock && c.items.some(i => i.light && normalizeForMatch(lampDisplayName(c, i as LightItem)) === targetNorm)
          )
          if (hasExactRoomLamp) {
            steps.push({type: 'light_power', room: r, target: lampKw, state})
          } else {
            steps.push({type: 'light_power', room: r, state})
          }
        } else {
          steps.push({type: 'light_power', ...(r ? {room: r} : {}), target: lampKw, state})
        }
      } else if (r) {
        steps.push({type: 'light_power', room: r, state})
      } else {
        steps.push({type: 'light_power', all: true, state})
      }
      continue
    }
    const appKw = actPart.match(/(净化器|加湿器|浴霸|热水器|空调|油烟机|电视|风扇|窗帘)/)?.[1]
    if (appKw) {
      if (/睡眠/.test(actPart)) steps.push({type: 'appliance', target: appKw, command: 'preset', value: '睡眠'})
      else if (/暖风/.test(actPart)) steps.push({type: 'appliance', target: appKw, command: 'preset', value: '暖风'})
      else if (/换气/.test(actPart)) steps.push({type: 'appliance', target: appKw, command: 'preset', value: '换气'})
      else if (state) steps.push({type: 'appliance', target: appKw, command: state})
    }
  }

  if (!steps.length) {
    diag?.push('未识别到具体的执行动作')
    return null
  }

  const named = text.match(/(?:创建|新建|添加|叫|名为|一个)\s*[「“"]?([\u4e00-\u9fffA-Za-z0-9]{2,8}?)(?:场景|模式|自动化|联动|规则)[」”"]?/)?.[1]
  if (triggers.length) {
    const t0 = triggers[0]!
    const s0 = steps[0]!
    const autoName = named || (
      s0.type === 'notify'
        ? s0.title
        : t0.type === 'presence' && s0.type === 'light_power'
          ? `${t0.room}${t0.occupied ? '有人' : '无人'}${s0.state === 'on' ? '开灯' : '关灯'}`
          : t0.type === 'time'
            ? `定时${s0.type === 'light_power' && s0.state === 'off' ? '关灯' : '执行'}`
            : '智能联动'
    )
    const compiled = compileAiRuleDraft({type: 'create_automation', name: autoName, triggers, window, steps}, viewCards, rooms, false, text)
    if (!compiled) diag?.push(`未匹配到对应设备或传感器（触发:${t0.type}，动作:${s0.type}）`)
    return compiled
  }

  const sceneName = named || (steps[0]!.type === 'light_power' && steps[0]!.state === 'off' ? '一键关灯' : '快捷场景')
  const compiled = compileAiRuleDraft({type: 'create_scene', name: sceneName, steps}, viewCards, rooms, false)
  if (!compiled) diag?.push(`未匹配到场景里的设备（动作:${steps[0]!.type}）`)
  return compiled
}

function fryerReminderDraft(query:string, cards:readonly VoiceCard[]):SmartDraftParseResult {
  const candidates=toSafeCards(cards).filter(c=>c.fryerEntityId)
  const named=candidates.filter(c=>query.includes(shortRoom(c.room)) || query.includes(c.name) && c.name!=='空气炸锅')
  const matches=named.length ? named : candidates
  const card=matches[0]
  if(!card?.fryerEntityId) return {error:'未找到支持工作状态的空气炸锅。'}
  if(matches.length!==1) return {error:'请指定空气炸锅所在的房间。'}
  const label=shortRoom(card.room)+' · '+card.name
  const base={type:'fryer' as const,label,entityId:card.fryerEntityId}
  const time=query.match(/(?:剩余|还剩|剩下|剩|提前)(?:时间)?(?:降至|达到|到|为|只有|还有)?\s*([零一二两三四五六七八九十\d]+)\s*分/)
  let trigger:FryerTrigger
  let body:string
  if(time){
    const minutes=parseZhSmallNum(time[1]!)
    if(!Number.isSafeInteger(minutes*60+1)||minutes<1)return {error:'请说出有效的剩余分钟数。'}
    trigger={...base,phase:'remaining',minutes}
    body=card.name+'剩余时间已降至 '+minutes+' 分钟以内'
  }else{
    const phase:FryerPhase|undefined=/预热完成|剩|提前|分钟|秒/.test(query)?undefined:
      /完成|结束|做好|炸好|烤好/.test(query)?'finished':/待机/.test(query)?'standby':
      /暂停/.test(query)?'paused':/保温/.test(query)?'keep_warm':/预热/.test(query)?'preheat':
      /开始|烹饪中|工作中/.test(query)?'cooking':undefined
    if(!phase)return {error:'请指定工作状态或剩余时间，例如“空气炸锅还剩五分钟时提醒我”。'}
    trigger={...base,phase}
    body=card.name+' · '+fryerPhases[phase].label
  }
  const name=card.name+(trigger.phase==='remaining'?'剩余'+trigger.minutes+'分钟':fryerPhases[trigger.phase].label)+'提醒'
  const action:SmartAction={type:'notify',title:name,body,route:/手机|推送/.test(query)?undefined:makeRoute(reminderSettings.value)}
  return {viaAi:false,draft:{kind:'automation',viaAi:false,useDefaultMode:true,notes:[],
    draft:{name,triggers:[trigger],actions:[action],window:defaultConditionWindow()},
    summary:describeTrigger(trigger)+' → '+describeAction(action)}}
}

function findTargetPrinter(normalized: string, viewCards: readonly VoiceCard[]): {card?: CardLike, error?: string} {
  const printers = toSafeCards(viewCards).filter(c => c.isPrinter)
  const named = printers.filter(card =>
    normalized.includes(card.name) || (shortRoom(card.room) && normalized.includes(shortRoom(card.room)))
  )
  const matches = named.length ? named : printers
  if (!matches.length) return {error: '暂未找到 3D 打印机设备。'}
  if (matches.length !== 1) return {error: '请指定打印机所在房间。'}
  return {card: matches[0]}
}

function printerLightDraft(raw: string, viewCards: readonly VoiceCard[]): SmartDraftParseResult {
  const normalized = raw.replace(/打印[文玩晚丸]/g, '打印完')
  const {card, error} = findTargetPrinter(normalized, viewCards)
  if (!card) return {error}
  const job = card.items.find(i => i.printerPart === 'job')
  if (!job) return {error: '暂未找到打印状态实体。'}
  const lamp = card.items.find(i => i.printerPart === 'lamp' && i.id.startsWith('light.'))
  if (!lamp) return {error: `${card.name}未暴露可控的腔体照明实体。`}
  const isFinish = /完成|结束|打完|打印完|打印好/.test(normalized)
  const isStart = !isFinish && /开始|启动|运行|工作中/.test(normalized)
  if (!isStart && !isFinish) {
    return {error: '请说明是在开始打印还是打印完成后控制照明。'}
  }
  const actMatch = normalized.match(/(?:就|自动|便|时)?[^，。；]*?(?:打开|开启|开|关闭|关掉|熄灭|关)[^，。；]*?(?:照明|腔灯|腔体灯|箱灯|灯)/)
  const actSlice = actMatch?.[0] ?? normalized
  const turnOff = /关闭|关掉|熄灭|关灯|关照明|关腔灯/.test(actSlice)
  const turnOn = !turnOff && (/打开|开启|开灯|开照明|开腔灯/.test(actSlice) || isStart)
  const trigger: SmartTrigger = isStart
    ? {type: 'device_state', label: card.name, entityId: job.id, state: 'running', forMinutes: 0}
    : {type: 'device_state', label: card.name, entityId: job.id, from: 'running', state: 'finish', forMinutes: 0}
  const action: SmartAction = {
    type: 'appliance',
    domain: 'light',
    entityId: lamp.id,
    label: `${shortRoom(card.room)} · ${card.name} · 照明`,
    service: turnOn ? 'turn_on' : 'turn_off',
    summary: turnOn ? '开启' : '关闭'
  }
  const name = `${card.name}${isStart ? '开始打印' : '打印结束'}${turnOn ? '开照明' : '关照明'}`
  return {
    viaAi: false,
    draft: {
      kind: 'automation',
      viaAi: false,
      useDefaultMode: true,
      notes: [],
      draft: {name, triggers: [trigger], actions: [action], window: defaultConditionWindow()},
      summary: describeTrigger(trigger) + ' → ' + describeAction(action)
    }
  }
}

function printerCoolOffDraft(raw: string, viewCards: readonly VoiceCard[]): SmartDraftParseResult {
  const normalized = raw.replace(/打印[文玩晚丸]/g, '打印完')
  const {card, error} = findTargetPrinter(normalized, viewCards)
  if (!card) return {error}
  const temps = card.items.filter(i =>
    i.id.startsWith('sensor.') &&
    (i.deviceClass === 'temperature' || /喷嘴|热床|腔体|机箱|nozzle|bed_temp|chamber_temp/i.test(i.id + ' ' + i.name)) &&
    !/目标|target/i.test(i.id + ' ' + i.name)
  )
  const pickTemp = (re: RegExp) => temps.find(i => re.test(i.id + ' ' + i.name))
  let sensor = /右喷嘴/.test(normalized) ? pickTemp(/right_nozzle|右喷嘴/i)
    : /左喷嘴/.test(normalized) ? pickTemp(/left_nozzle|左喷嘴/i)
      : /热床/.test(normalized) ? pickTemp(/bed_temp|热床/i)
        : /腔温|腔体/.test(normalized) ? pickTemp(/chamber_temp|腔体|机箱/i)
          : (pickTemp(/left_nozzle|左喷嘴/i) ?? pickTemp(/nozzle|喷嘴|热端/i) ?? pickTemp(/bed_temp|热床/i))
  if (!sensor) sensor = temps[0]
  if (!sensor) return {error: `${card.name}未暴露可用于冷却触发的温度传感器。`}
  const part = /left_nozzle|左喷嘴/i.test(sensor.id + ' ' + sensor.name) ? '左喷嘴温度'
    : /right_nozzle|右喷嘴/i.test(sensor.id + ' ' + sensor.name) ? '右喷嘴温度'
      : /nozzle|喷嘴|热端/i.test(sensor.id + ' ' + sensor.name) ? '喷嘴温度'
        : /bed_temp|热床/i.test(sensor.id + ' ' + sensor.name) ? '热床温度'
          : /chamber_temp|腔体|机箱/i.test(sensor.id + ' ' + sensor.name) ? '腔体温度'
            : '温度'
  const valMatch = normalized.match(/(?:低于|小于|降到|降至|以下)\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十百]+)\s*(?:度|℃|°)?/)
  const rawVal = valMatch?.[1]
  const parsedVal = rawVal ? (/^\d/.test(rawVal) ? Number(rawVal) : parseZhSmallNum(rawVal)) : 45
  const value = Number.isFinite(parsedVal) && parsedVal > 0 && parsedVal <= 200 ? parsedVal : 45
  const forMatch = normalized.match(/(?:持续|保持|超过)\s*(\d+|[一二两三四五六七八九十]+)\s*分/)
  const forMin = forMatch?.[1] ? (/^\d/.test(forMatch[1]) ? Number(forMatch[1]) : parseZhSmallNum(forMatch[1])) : 0

  const links = typeof normalizePlugLinks === 'function'
    ? normalizePlugLinks(savedPlugLinks?.value ?? {}, viewCards)
    : {}
  const linkedPlugId = Object.entries(links).find(([, targetId]) => targetId === card.id)?.[0]
  const plugCard = (linkedPlugId ? viewCards.find(c => c.id === linkedPlugId) : undefined)
    ?? viewCards.find(c => c.isPlug && /打印|拓竹/i.test(c.name) && c.plug?.id)
  if (!plugCard?.plug?.id) {
    return {error: `请先将智能插座关联给「${card.name}」，或确认存在打印机插座。`}
  }
  const trigger: SmartTrigger = {
    type: 'numeric',
    entityId: sensor.id,
    label: `${card.name} · ${part}`,
    direction: 'below',
    value,
    ...(forMin > 0 && forMin <= 180 ? {forMinutes: forMin} : {}),
    unit: '°C'
  }
  const action: SmartAction = {
    type: 'switch',
    entityIds: [plugCard.plug.id],
    label: `${shortRoom(plugCard.room)} · ${plugCard.name}`,
    state: 'off'
  }
  const name = `${card.name}冷却自动断电`
  return {
    viaAi: false,
    draft: {
      kind: 'automation',
      viaAi: false,
      useDefaultMode: true,
      notes: [],
      draft: {name, triggers: [trigger], actions: [action], window: defaultConditionWindow()},
      summary: describeTrigger(trigger) + ' → ' + describeAction(action)
    }
  }
}

export async function parseSmartVoiceDraft(
  raw: string,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>,
  forceCreation = false
): Promise<SmartDraftParseResult> {
  const query = cleanSpeechTranscript(raw)
  if (isRestrictedQuery(query)) return {error:'当前版本未开放此项查询。'}
  if (!features.phonePush && /提醒|通知|推送|发消息|告诉我/.test(query)) return {error:'当前版本未开放手机推送。'}
  if (!query) return {error: '请说出你想创建的场景或自动化规则。'}
  if (FORBIDDEN_RE.test(query)) {
    return {error: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。'}
  }

  if (utilityReminder(query)) {
    const kind=/水费|供排水/.test(query)?'水费':'燃气'
    const sensors=utilityBalanceSensors.value.filter(s=>s.label.startsWith(kind))
    if (!sensors.length) return {error:'还没同步到'+kind+'余额。'}
    if (sensors.length!==1) return {error:'有多个账户，请在对应详情里设置提醒。'}
    const match=query.match(/(?:低于|小于|不足|少于)\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*(?:元|块)?/)
    const rawValue=match?.[1]
    const value=rawValue && (/^\d/.test(rawValue)?Number(rawValue):parseZhSmallNum(rawValue))
    if (!value || !Number.isFinite(value)) return {error:'请说出提醒金额，例如“余额低于30元提醒我”。'}
    const draft=utilityBalanceDraft(sensors[0]!.id,value)
    return draft ? {draft,viaAi:false} : {error:'还没同步到'+kind+'余额。'}
  }

  if (!viewCards.length) {
    return {error: '家庭设备列表仍在同步中，请稍候 2 秒再试。'}
  }

  if (printerLightAuto.test(query)) return printerLightDraft(query, viewCards)
  if (printerCoolOffAuto.test(query)) return printerCoolOffDraft(query, viewCards)
  if(printerReminder.test(query)){
    const normalized = query
      .replace(/打印[文玩晚丸]/g, '打印完')
      .replace(/耗电[筒同通铜]计/g, '耗电统计')
      .replace(/耗材[筒同通铜]计/g, '耗材统计')
    if(!/完成|结束|打完|打印完|打印好/.test(normalized) || /提前|剩余|失败|异常|暂停|取消/.test(normalized))
      return {error:'目前支持打印完成提醒。'}
    const printers=toSafeCards(viewCards).flatMap(card=>card.items.filter(i=>i.printerPart==='job').map(item=>({card,item})))
    const named=printers.filter(({card})=>normalized.includes(card.name) || (shortRoom(card.room) && normalized.includes(shortRoom(card.room))))
    const matches=named.length?named:printers
    if(!matches.length)return {error:'暂未找到打印状态实体。'}
    if(matches.length!==1)return {error:'请指定打印机所在房间。'}
    const {card,item}=matches[0]!
    const wantsCost = /耗电|用电|电量|电费|耗材|材料|克数|多少克|几克|多少度|几度|消耗|成本|费用|多少钱|统计/.test(normalized)
    const name = wantsCost ? card.name + '打印完成与消耗提醒' : card.name + '打印完成提醒'
    const trigger:SmartTrigger={type:'device_state',label:card.name,entityId:item.id,from:'running',state:'finish',forMinutes:0}
    const route = /手机|推送/.test(normalized) ? undefined : makeRoute(reminderSettings.value)
    const action:SmartAction={
      type:'notify',
      title: wantsCost ? card.name + ' · 打印完成' : name,
      body: card.name + '已完成打印',
      ...(route ? {route} : {}),
      ...(wantsCost && features.bambu && features.electricity ? {printerReport:{entityId:item.id}} : {})
    }
    return {viaAi:false,draft:{kind:'automation',viaAi:false,useDefaultMode:true,notes:[],
      draft:{name,triggers:[trigger],actions:[action],window:defaultConditionWindow()},
      summary:describeTrigger(trigger)+' → '+describeAction(action)}}
  }
  if(fryerReminder.test(query))return fryerReminderDraft(query,viewCards)

  // 同一句的两个方向绝不能折叠成一条先开再关的规则。
  if (pairRequest.test(query)) {
    const [first, rest] = query.split(/(?:无人|没人|人走|离开)/)
    const delay = rest?.match(/([零一二两三四五六七八九十\d]+)\s*分/)
    const minutes = delay ? parseZhSmallNum(delay[1]!) : /立即|马上/.test(rest ?? '') ? 0 : 3
    const parsed = parseLocalRuleDraft((first ?? '').replace(/人来|进门/, '有人').replace('灯亮', '开灯'), viewCards, rooms)
    if (parsed?.kind === 'automation' && presenceLight(parsed.draft.triggers, parsed.draft.actions)?.t.occupied &&
        Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440) {
      parsed.pairMinutes = minutes
      parsed.summary += `，并创建同一组灯无人${minutes ? minutes + ' 分钟后' : '立即'}关灯（全天）`
      return {draft: parsed, viaAi: false}
    }
    return {error: '请指定一个房间，例如“玄关有人开灯，无人三分钟关灯”。'}
  }

  const promptQuery = forceCreation && !/^(?:请帮我)?(?:创建|新建|添加|设置)/.test(query)
    ? `请帮我创建一个条件自动化或一键场景：${query}`
    : query

  let aiRuleUnmatched = false
  const aiActions = features.cloudAI ? await requestAiIntent(promptQuery, buildAiCatalog(viewCards, rooms)) : null
  if (aiActions?.length) {
    const clarify = aiActions.find((a): a is Extract<AiAction, {type: 'clarify'}> => a.type === 'clarify')
    const rule = aiActions.find(
      (a): a is Extract<AiAction, {type: 'create_scene' | 'create_automation'}> =>
        a.type === 'create_scene' || a.type === 'create_automation'
    )
    if (rule) {
      const compiled = compileAiRuleDraft(rule, viewCards, rooms, true, query)
      if (compiled) return {draft: compiled, viaAi: true}
      aiRuleUnmatched = true
    } else if (clarify) {
      return {error: clarify.message, viaAi: true}
    }
  }

  // Fallback to local rule parser
  const diag: string[] = []
  const local = parseLocalRuleDraft(query, viewCards, rooms, diag)
  if (local) return {draft: local, viaAi: false}

  if (aiRuleUnmatched) {
    return {error: '识别到了规则意图，但未匹配到对应的家庭设备，请换个说法再试。', viaAi: true}
  }
  return {
    error: diag.length
      ? `暂未能生成规则（${diag[0]}），请换个说法再试。`
      : '没太听明白这条规则，可以这样说：「每天晚上十一点半自动关全屋灯」或「客厅无人关闭客厅灯」。'
  }
}
