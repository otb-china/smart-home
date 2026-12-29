export interface AiLightGroup {
  room: string
  names: string[]
}

export interface AiApplianceInfo {
  name: string
  room: string
  type: string
  presets?: string[]
}

export interface AiHomeCatalog {
  rooms: string[]
  lights: AiLightGroup[]
  vacuum?: {name: string, rooms: string[]}
  appliances: AiApplianceInfo[]
  plugs: {name: string, room: string}[]
  switchRooms: string[]
  scenes: string[]
  energyMeters?: string[]
  presenceRooms?: string[]
  numericSensors?: string[]
}

export type AiRuleTrigger =
  | {type: 'time', at: string}
  | {type: 'sun', event: 'sunrise' | 'sunset', offsetMinutes?: number}
  | {type: 'presence', room: string, occupied: boolean, forMinutes?: number}
  | {type: 'numeric', sensor: string, direction: 'above' | 'below', value: number}
  | {type: 'device_state', target: string, state: 'on' | 'off' | 'cleaning' | 'docked' | 'returning' | 'paused' | 'error', forMinutes?: number}

export type AiRuleStep =
  | {type: 'light_power', room?: string, target?: string, all?: boolean, state: 'on' | 'off', brightnessPct?: number}
  | {type: 'switch_power', room?: string, all?: boolean, state: 'on' | 'off'}
  | {type: 'plug_power', room?: string, target?: string, all?: boolean, state: 'on' | 'off'}
  | {type: 'vacuum', command: 'start' | 'return' | 'pause' | 'stop'}
  | {type: 'appliance', target: string, command: string, value?: string | number}
  | {type: 'notify', title: string, body: string}
  | {type: 'delay', seconds: number}

export interface AiRuleWindow {
  mode: 'always' | 'night' | 'custom'
  after?: string
  before?: string
  weekdays?: ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun')[]
}

export interface AiPrevContext {
  domain?: string
  room?: string
  subject?: string
  action?: string
}

export interface AiIntentRequest {
  query: string
  catalog: AiHomeCatalog
  prevContext?: AiPrevContext
}

export type AiAction =
  | {type: 'light_power', room?: string, target?: string, all?: boolean, state: 'on' | 'off'}
  | {type: 'light_brightness', room?: string, target?: string, all?: boolean, percent?: number, delta?: 'up' | 'down' | 'max' | 'min'}
  | {type: 'light_temp', room?: string, target?: string, all?: boolean, mode: 'warm' | 'cool' | 'neutral' | 'warmer' | 'cooler'}
  | {type: 'switch_power', room?: string, all?: boolean, state: 'on' | 'off'}
  | {type: 'plug_power', room?: string, target?: string, all?: boolean, state: 'on' | 'off'}
  | {type: 'vacuum', command: 'start' | 'clean_rooms' | 'pause' | 'stop' | 'return' | 'locate' | 'set_fan_speed' | 'set_mode' | 'set_water', rooms?: string[], passes?: 1 | 2, value?: string}
  | {type: 'appliance', target: string, command: string, value?: string | number}
  | {type: 'scene', name: string}
  | {type: 'create_scene', name: string, steps: AiRuleStep[]}
  | {type: 'create_automation', name: string, triggers: AiRuleTrigger[], window?: AiRuleWindow, steps: AiRuleStep[]}
  | {type: 'query', topic: 'lights' | 'presence' | 'weather' | 'energy' | 'gas' | 'climate' | 'vacuum' | 'plugs' | 'switches' | 'appliance', target?: string, room?: string, day?: 'today' | 'tomorrow' | 'day_after' | 'week'}
  | {type: 'clarify', message: string}

export type AiIntentResponse =
  | {ok: true, actions: AiAction[], model: string}
  | {ok: false, fallback: true, reason: string}

export interface LlmEnv {
  LLM_BASE_URL?: string
  LLM_API_KEY?: string
  LLM_MODEL?: string
}

export const DEFAULT_LLM_BASE_URL = 'https://open.bigmodel.cn/api/paas/v4'
export const DEFAULT_LLM_MODEL = 'glm-4.7-flash'

const FORBIDDEN_RE = /(门锁|智能锁|开门|开锁|解锁|反锁|报警|复位|恢复出厂|童锁|物理锁)/
const ALLOWED_DEVICE_STATES = new Set(['on', 'off', 'cleaning', 'docked', 'returning', 'paused', 'error'])
const MAX_ACTIONS = 6

const SYSTEM_PROMPT = `你是智能家居「栖光」的意图解析器。将用户的中文语音口语（含同音错字、省略、复合多动作句）严格解析为 JSON：{"actions":[...]}。
规则：
1. 仅输出合法 JSON 对象，不要输出任何额外解释或代码块。
2. 房间名、灯具名、设备名、扫地机分区名、场景名必须严格取自输入 catalog，不得编造不存在的设备。
3. 复合句拆成按顺序排列的多条 actions（最多 6 条）。例如“关闭客厅灯并打开客厅灯带”拆为两条 light_power，分别指定 target:"客厅灯" 与 target:"客厅灯带"；若用户点名具体灯具（包括 catalog.lights 中精确存在的“餐厅灯/客厅灯/主卧灯”等单灯），必须填写 target（如 room:"餐厅", target:"餐厅灯"）；只有用户说“某房间所有灯/全部灯”或仅说“开灯/关灯”未指明具体灯名时，才仅填 room 不填 target。
4. 禁止控制门锁、报警、童锁、复位，遇到此类请求返回 [{"type":"clarify","message":"出于安全考虑，暂不支持语音控制门锁或安防报警。"}]。
5. 若句子只是查询状态而非控制，必须返回 query，绝不误生成控制动作；遇到否定词（如“别开/不要关”）不生成执行动作。
6. 结合 prevContext 补全口语省略。
7. 如果用户询问超出 catalog 已有设备/传感器能力的问题（如未接入的设备或确认是否具备某功能），严禁硬凑不相关的 query（例如绝不把“用电统计”硬转成查插座开关），必须返回 clarify 用简短自然的中文如实回答；若 catalog 中包含 energyMeters，询问电费余额、日/月用电量、阶梯电价时可返回 topic:"energy" 的 query。
8. 当用户要求“创建/新建/添加/设置”一个**一键场景**或**条件自动化/手机提醒**（含固定钟点如“每天23点半自动关灯”、感应联动如“晚上玄关有人自动开玄关灯”、手机通知如“门口/玄关有人给我发提醒”“小科开始扫地时通知我”“电费低于30元给我发消息”）时，**不要立即执行设备控制**，而是返回 create_scene 或 create_automation 让用户确认后保存；名称简洁自然（2-12字），设备/房间/传感器名称必须取自 catalog（“门口”对应玄关人在传感器）。注意：create_automation 的 time 触发器仅用于明确的每日钟点，严禁把“五分钟后叫我/半小时后提醒/一次性定时/倒计时”等相对时间一次性提醒转为 create_automation 或编造 00:00，遇到此类请求请返回 clarify 提示用户直接说“5分钟后叫我”或“计时5分钟”。

允许的 action 格式：
- light_power: {"type":"light_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off"}
- light_brightness: {"type":"light_brightness","room"?:string,"target"?:string,"all"?:true,"percent"?:1-100,"delta"?:"up"|"down"|"max"|"min"}
- light_temp: {"type":"light_temp","room"?:string,"target"?:string,"all"?:true,"mode":"warm"|"cool"|"neutral"|"warmer"|"cooler"}
- switch_power: {"type":"switch_power","room"?:string,"all"?:true,"state":"on"|"off"}
- plug_power: {"type":"plug_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off"}
- vacuum: {"type":"vacuum","command":"start"|"clean_rooms"|"pause"|"stop"|"return"|"locate"|"set_fan_speed"|"set_mode"|"set_water","rooms"?:string[],"passes"?:1|2,"value"?:string}
- appliance: {"type":"appliance","target":string,"command":"on"|"off"|"temp"|"humidity"|"speed"|"mode"|"preset"|"start"|"pause"|"stop"|"light_on"|"light_off"|"purify_on"|"purify_off"|"night_on"|"night_off"|"boil"|"heat"|"cook","value"?:string|number}
- scene: {"type":"scene","name":string}
- create_scene: {"type":"create_scene","name":string,"steps":[RuleStep,...]}
- create_automation: {"type":"create_automation","name":string,"triggers":[RuleTrigger,...],"window"?:{"mode":"always"|"night"|"custom","after"?:"HH:MM","before"?:"HH:MM","weekdays"?:["mon".."sun"]},"steps":[RuleStep,...]}
  - RuleTrigger: {"type":"time","at":"HH:MM"} | {"type":"sun","event":"sunrise"|"sunset","offsetMinutes"?:-60..60} | {"type":"presence","room":string,"occupied":true|false,"forMinutes"?:0..120} | {"type":"numeric","sensor":string,"direction":"above"|"below","value":number} | {"type":"device_state","target":string,"state":"on"|"off"|"cleaning"|"docked"|"returning"|"paused"|"error","forMinutes"?:0..120}
  - RuleStep: {"type":"light_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off","brightnessPct"?:1-100} | {"type":"switch_power","room"?:string,"all"?:true,"state":"on"|"off"} | {"type":"plug_power","room"?:string,"target"?:string,"all"?:true,"state":"on"|"off"} | {"type":"vacuum","command":"start"|"return"|"pause"|"stop"} | {"type":"appliance","target":string,"command":"on"|"off"|"temp"|"humidity"|"mode"|"preset"|"start"|"pause"|"stop","value"?:string|number} | {"type":"notify","title":string,"body":string} | {"type":"delay","seconds":1..3600}
- query: {"type":"query","topic":"lights"|"presence"|"weather"|"energy"|"gas"|"climate"|"vacuum"|"plugs"|"switches"|"appliance","target"?:string,"room"?:string,"day"?:"today"|"tomorrow"|"day_after"|"week"}
- clarify: {"type":"clarify","message":string}`

function cleanStr(value: unknown, maxLen = 40): string | undefined {
  if (typeof value !== 'string') return undefined
  const s = value.trim().slice(0, maxLen)
  return s || undefined
}

function cleanQuery(value: unknown, maxLen = 200): string | undefined {
  const s = cleanStr(value, maxLen)
  if (!s) return undefined
  return s
    .normalize('NFKC')
    .replace(/([\u3400-\u9fff\uf900-\ufaff])[\s\u200b]+(?=[\u3400-\u9fff\uf900-\ufaff\d])/g, '$1')
    .replace(/(\d)[\s\u200b]+(?=[\u3400-\u9fff\uf900-\ufaff%℃°])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim() || undefined
}

function cleanNum(value: unknown, min: number, max: number): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  if (!Number.isFinite(n) || n < min || n > max) return undefined
  return Math.round(n)
}

function isAllowedBaseUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol === 'https:') return true
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true
    return false
  } catch {
    return false
  }
}

function cleanTimeHHMM(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const m = value.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (!m) return undefined
  const hh = Number(m[1]), mm = Number(m[2])
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

function sanitizeRuleTriggers(raw: unknown): {triggers: AiRuleTrigger[], forbidden: boolean} {
  if (!Array.isArray(raw)) return {triggers: [], forbidden: false}
  const out: AiRuleTrigger[] = []
  for (const entry of raw) {
    if (out.length >= 4) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const type = cleanStr(obj.type, 20)
    if (type === 'time') {
      const at = cleanTimeHHMM(obj.at)
      if (at) out.push({type, at})
    } else if (type === 'sun') {
      const event = obj.event === 'sunrise' || obj.event === 'sunset' ? obj.event : null
      if (!event) continue
      const offsetMinutes = cleanNum(obj.offsetMinutes, -120, 120)
      out.push({type, event, ...(offsetMinutes !== undefined ? {offsetMinutes} : {})})
    } else if (type === 'presence') {
      const room = cleanStr(obj.room, 24)
      if (!room) continue
      if (FORBIDDEN_RE.test(room)) return {triggers: [], forbidden: true}
      const occRaw = obj.occupied ?? obj.state ?? obj.status ?? obj.value
      const occupied = typeof occRaw === 'boolean'
        ? occRaw
        : typeof occRaw === 'string'
          ? !/^(?:false|0|off|unoccupied|empty|clear|none|no|无人|没人|离开)$/i.test(occRaw.trim())
          : occRaw !== 0
      const forMinutes = cleanNum(obj.forMinutes, 0, 240)
      out.push({type, room, occupied, ...(forMinutes !== undefined ? {forMinutes} : {})})
    } else if (type === 'numeric') {
      const sensor = cleanStr(obj.sensor, 32)
      const direction = obj.direction === 'above' || obj.direction === 'below' ? obj.direction : null
      const val = typeof obj.value === 'number' ? obj.value : typeof obj.value === 'string' && obj.value.trim() ? Number(obj.value) : NaN
      if (!sensor || !direction || !Number.isFinite(val) || val < -100 || val > 100000) continue
      if (FORBIDDEN_RE.test(sensor)) return {triggers: [], forbidden: true}
      out.push({type, sensor, direction, value: Number(val.toFixed(2))})
    } else if (type === 'device_state') {
      const target = cleanStr(obj.target, 40)
      const state = typeof obj.state === 'string' && ALLOWED_DEVICE_STATES.has(obj.state)
        ? (obj.state as Extract<AiRuleTrigger, {type: 'device_state'}>['state'])
        : null
      if (!target || !state) continue
      if (FORBIDDEN_RE.test(target)) return {triggers: [], forbidden: true}
      const forMinutes = cleanNum(obj.forMinutes, 0, 240)
      out.push({type, target, state, ...(forMinutes !== undefined ? {forMinutes} : {})})
    }
  }
  return {triggers: out, forbidden: false}
}

function sanitizeRuleSteps(raw: unknown): {steps: AiRuleStep[], forbidden: boolean} {
  if (!Array.isArray(raw)) return {steps: [], forbidden: false}
  const out: AiRuleStep[] = []
  const allowedAppCmds = new Set(['on', 'off', 'temp', 'humidity', 'mode', 'preset', 'start', 'pause', 'stop'])
  for (const entry of raw) {
    if (out.length >= MAX_ACTIONS) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const type = cleanStr(obj.type, 24)
    const room = cleanStr(obj.room, 24)
    const target = cleanStr(obj.target, 40)
    if ((room && FORBIDDEN_RE.test(room)) || (target && FORBIDDEN_RE.test(target))) {
      return {steps: [], forbidden: true}
    }
    if (type === 'light_power') {
      const state = obj.state === 'on' || obj.state === 'off' ? obj.state : null
      const all = obj.all === true && !room && !target ? true : undefined
      if (!state || (!room && !target && !all)) continue
      const brightnessPct = state === 'on' ? cleanNum(obj.brightnessPct, 1, 100) : undefined
      out.push({type, room, target, all, state, ...(brightnessPct !== undefined ? {brightnessPct} : {})})
    } else if (type === 'switch_power') {
      const state = obj.state === 'on' || obj.state === 'off' ? obj.state : null
      const all = obj.all === true ? true : undefined
      if (!state || (!room && !all)) continue
      out.push({type, room, all, state})
    } else if (type === 'plug_power') {
      const state = obj.state === 'on' || obj.state === 'off' ? obj.state : null
      const all = obj.all === true ? true : undefined
      if (!state || (!room && !target && !all)) continue
      out.push({type, room, target, all, state})
    } else if (type === 'vacuum') {
      const command = obj.command === 'start' || obj.command === 'return' || obj.command === 'pause' || obj.command === 'stop'
        ? obj.command : null
      if (command) out.push({type, command})
    } else if (type === 'appliance') {
      const command = cleanStr(obj.command, 20)
      if (!target || !command || !allowedAppCmds.has(command)) continue
      let value: string | number | undefined
      if (typeof obj.value === 'number' && Number.isFinite(obj.value)) value = Math.round(obj.value)
      else {
        const s = cleanStr(obj.value, 24)
        if (s && FORBIDDEN_RE.test(s)) return {steps: [], forbidden: true}
        value = s
      }
      out.push({type, target, command, ...(value !== undefined ? {value} : {})})
    } else if (type === 'notify') {
      const title = cleanStr(obj.title, 40) || '栖光提醒'
      const body = cleanStr(obj.body, 140)
      if (body) out.push({type, title, body})
    } else if (type === 'delay') {
      const seconds = cleanNum(obj.seconds, 1, 3600)
      if (seconds !== undefined) out.push({type, seconds})
    }
  }
  return {steps: out, forbidden: false}
}

function sanitizeRuleWindow(raw: unknown): AiRuleWindow | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const obj = raw as Record<string, unknown>
  const mode = obj.mode === 'always' || obj.mode === 'night' || obj.mode === 'custom' ? obj.mode : 'always'
  const after = cleanTimeHHMM(obj.after)
  const before = cleanTimeHHMM(obj.before)
  const validDays = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])
  const weekdays = Array.isArray(obj.weekdays)
    ? obj.weekdays.filter((d): d is 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun' => typeof d === 'string' && validDays.has(d))
    : undefined
  return {
    mode: mode === 'custom' && (!after || !before) ? 'always' : mode,
    ...(after ? {after} : {}),
    ...(before ? {before} : {}),
    ...(weekdays?.length ? {weekdays} : {})
  }
}

export function sanitizeAiActions(raw: unknown): AiAction[] {
  if (!Array.isArray(raw)) return []
  const out: AiAction[] = []

  for (const entry of raw) {
    if (out.length >= MAX_ACTIONS) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const obj = entry as Record<string, unknown>
    const type = cleanStr(obj.type, 24)
    if (!type) continue

    const target = cleanStr(obj.target, 40)
    const room = cleanStr(obj.room, 24)
    if ((target && FORBIDDEN_RE.test(target)) || (room && FORBIDDEN_RE.test(room))) {
      return [{type: 'clarify', message: '出于安全考虑，暂不支持通过语音控制门锁或安防报警。'}]
    }

    if (type === 'light_power') {
      const state = obj.state === 'on' || obj.state === 'off' ? obj.state : null
      if (!state) continue
      const all = obj.all === true ? true : undefined
      if (!room && !target && !all) continue
      out.push({type, room, target, all, state})
    } else if (type === 'light_brightness') {
      const percent = cleanNum(obj.percent, 1, 100)
      const delta = obj.delta === 'up' || obj.delta === 'down' || obj.delta === 'max' || obj.delta === 'min' ? obj.delta : undefined
      if (percent === undefined && !delta) continue
      const all = obj.all === true ? true : undefined
      if (!room && !target && !all) continue
      out.push({type, room, target, all, percent, delta})
    } else if (type === 'light_temp') {
      const mode = obj.mode === 'warm' || obj.mode === 'cool' || obj.mode === 'neutral' || obj.mode === 'warmer' || obj.mode === 'cooler'
        ? obj.mode : null
      if (!mode) continue
      const all = obj.all === true ? true : undefined
      if (!room && !target && !all) continue
      out.push({type, room, target, all, mode})
    } else if (type === 'switch_power') {
      const state = obj.state === 'on' || obj.state === 'off' ? obj.state : null
      if (!state) continue
      const all = obj.all === true ? true : undefined
      if (!room && !all) continue
      out.push({type, room, all, state})
    } else if (type === 'plug_power') {
      const state = obj.state === 'on' || obj.state === 'off' ? obj.state : null
      if (!state) continue
      const all = obj.all === true ? true : undefined
      if (!room && !target && !all) continue
      out.push({type, room, target, all, state})
    } else if (type === 'vacuum') {
      const cmd = cleanStr(obj.command, 20)
      const allowedCmds = new Set(['start', 'clean_rooms', 'pause', 'stop', 'return', 'locate', 'set_fan_speed', 'set_mode', 'set_water'])
      if (!cmd || !allowedCmds.has(cmd)) continue
      const rooms = Array.isArray(obj.rooms)
        ? obj.rooms.map(r => cleanStr(r, 20)).filter((r): r is string => !!r).slice(0, 8)
        : undefined
      const passes = obj.passes === 2 ? 2 : obj.passes === 1 ? 1 : undefined
      const value = cleanStr(obj.value, 24)
      out.push({
        type,
        command: cmd as Extract<AiAction, {type: 'vacuum'}>['command'],
        rooms: rooms?.length ? rooms : undefined,
        passes,
        value
      })
    } else if (type === 'appliance') {
      const cmd = cleanStr(obj.command, 24)
      const allowedCmds = new Set([
        'on', 'off', 'temp', 'humidity', 'speed', 'mode', 'preset',
        'start', 'pause', 'stop', 'light_on', 'light_off',
        'purify_on', 'purify_off', 'night_on', 'night_off', 'boil', 'heat', 'cook'
      ])
      if (!target || !cmd || !allowedCmds.has(cmd)) continue
      let value: string | number | undefined
      if (typeof obj.value === 'number' && Number.isFinite(obj.value)) {
        value = Math.round(obj.value)
      } else {
        const strVal = cleanStr(obj.value, 32)
        if (strVal && FORBIDDEN_RE.test(strVal)) continue
        value = strVal
      }
      out.push({type, target, command: cmd, value})
    } else if (type === 'scene') {
      const name = cleanStr(obj.name, 40)
      if (!name || FORBIDDEN_RE.test(name)) continue
      out.push({type, name})
    } else if (type === 'create_scene') {
      const name = cleanStr(obj.name, 32)
      if (!name) continue
      if (FORBIDDEN_RE.test(name)) {
        return [{type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。'}]
      }
      const {steps, forbidden} = sanitizeRuleSteps(obj.steps ?? obj.actions)
      if (forbidden) {
        return [{type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。'}]
      }
      if (steps.length) out.push({type, name, steps})
    } else if (type === 'create_automation') {
      const name = cleanStr(obj.name, 32)
      if (!name) continue
      if (FORBIDDEN_RE.test(name)) {
        return [{type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。'}]
      }
      const rawTrigs = obj.triggers ?? (obj.trigger ? [obj.trigger] : undefined)
      const trig = sanitizeRuleTriggers(rawTrigs)
      const stp = sanitizeRuleSteps(obj.steps ?? obj.actions)
      if (trig.forbidden || stp.forbidden) {
        return [{type: 'clarify', message: '出于安全考虑，自动化和场景不支持操作门锁或安防报警。'}]
      }
      const window = sanitizeRuleWindow(obj.window)
      if (trig.triggers.length && stp.steps.length) {
        out.push({type, name, triggers: trig.triggers, ...(window ? {window} : {}), steps: stp.steps})
      }
    } else if (type === 'query') {
      const topic = cleanStr(obj.topic, 20)
      const allowedTopics = new Set(['lights', 'presence', 'weather', 'energy', 'gas', 'climate', 'vacuum', 'plugs', 'switches', 'appliance'])
      if (!topic || !allowedTopics.has(topic)) continue
      const day = obj.day === 'today' || obj.day === 'tomorrow' || obj.day === 'day_after' || obj.day === 'week'
        ? obj.day : undefined
      out.push({
        type,
        topic: topic as Extract<AiAction, {type: 'query'}>['topic'],
        target,
        room,
        day
      })
    } else if (type === 'clarify') {
      const message = cleanStr(obj.message, 120)
      if (!message) continue
      out.push({type, message})
    }
  }

  return out
}

function extractJsonObject(content: string): Record<string, unknown> | null {
  const trimmed = content.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1] ?? trimmed
  try {
    const parsed = JSON.parse(fenced)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    const start = fenced.indexOf('{')
    const end = fenced.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(fenced.slice(start, end + 1))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>
        }
      } catch {
        return null
      }
    }
  }
  return null
}

export async function parseIntentWithLlm(req: AiIntentRequest, env: LlmEnv): Promise<AiIntentResponse> {
  const apiKey = env.LLM_API_KEY?.trim() || ''
  if (!apiKey) {
    return {ok: false, fallback: true, reason: 'missing_api_key'}
  }

  const baseUrl = (env.LLM_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL).replace(/\/+$/, '')
  if (!isAllowedBaseUrl(baseUrl)) {
    return {ok: false, fallback: true, reason: 'invalid_base_url'}
  }

  const query = cleanQuery(req.query, 200)
  if (!query) {
    return {ok: false, fallback: true, reason: 'empty_query'}
  }
  if (FORBIDDEN_RE.test(query)) {
    return {
      ok: true,
      model: env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL,
      actions: [{type: 'clarify', message: '出于安全考虑，暂不支持通过语音控制门锁或安防报警。'}]
    }
  }

  const model = env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL
  const userPayload = {
    query,
    ...(req.prevContext ? {prevContext: req.prevContext} : {}),
    catalog: req.catalog
  }

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        thinking: {type: 'disabled'},
        temperature: 0.1,
        response_format: {type: 'json_object'},
        max_tokens: 512,
        messages: [
          {role: 'system', content: SYSTEM_PROMPT},
          {role: 'user', content: JSON.stringify(userPayload)}
        ]
      }),
      signal: AbortSignal.timeout(8000)
    })

    if (!response.ok) {
      return {ok: false, fallback: true, reason: `upstream_http_${response.status}`}
    }

    const data = await response.json() as {
      choices?: Array<{message?: {content?: string | null}}>
    }
    const content = data.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      return {ok: false, fallback: true, reason: 'empty_completion'}
    }

    const parsed = extractJsonObject(content)
    if (!parsed) {
      return {ok: false, fallback: true, reason: 'invalid_json'}
    }

    const rawActions = Array.isArray(parsed.actions) ? parsed.actions : parsed.type ? [parsed] : []
    const actions = sanitizeAiActions(rawActions)
    if (!actions.length) {
      return {ok: false, fallback: true, reason: 'no_valid_actions'}
    }

    return {ok: true, actions, model}
  } catch {
    return {ok: false, fallback: true, reason: 'request_failed'}
  }
}
