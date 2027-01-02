import {
  UNSAFE_CONTROL_RE,
  isEntityReadonlyQuirk,
  isValidEntity,
  shortEntityLabel
} from './entityQuirks'

/**
 * 栖光通用设备能力抽取引擎（v1）。
 * 根据设备实时暴露的 HA 实体动态装配标准能力对象，不依赖单一品牌或硬编码型号。
 */

export interface CapSpoolMeta {
  material: string
  name?: string
  color?: string
  colorName?: string
  transparent?: boolean
  remain?: number | null
  active?: boolean
  inExtruder?: boolean
  empty: boolean
  unknown?: boolean
}

export interface CapEntityItem {
  id: string
  name: string
  value: string
  display: string
  toggle: boolean
  choices: string[]
  range?: {min: number; max: number; step: number; unit: string} | null
  deviceClass: string
  unit: string
  plugPower?: boolean
  pressable?: boolean
  eventDetails?: string
  subDevice?: string
  subDeviceModel?: string
  spool?: CapSpoolMeta
}

export interface CapDeviceCard {
  id: string
  name: string
  room: string
  brand: string
  model?: string
  active: boolean
  isPlug?: boolean
  plug?: CapEntityItem
  plugOutlets?: readonly CapEntityItem[]
  items: readonly CapEntityItem[]
}

export interface TelemetryMetric {
  key: string
  label: string
  value: string
  highlight?: boolean
}

export interface AlertNotice {
  id: string
  tone: 'warn' | 'danger' | 'info'
  text: string
}

export type AuxIconKind = 'indicator' | 'light' | 'shield' | 'zap' | 'moon' | 'clock' | 'generic'

export interface AuxToggleCap {
  id: string
  label: string
  sub?: string
  on: boolean
  icon: AuxIconKind
  disabled: boolean
  run: () => void
}

export interface ModeOption {
  value: string
  label: string
}

export interface ModeSelectCap {
  id: string
  label: string
  value: string
  options: readonly ModeOption[]
  disabled: boolean
  choose: (val: string) => void
}

export interface RangeCap {
  id: string
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  presets?: readonly number[]
  disabled: boolean
  commit: (val: number) => void
}

export interface CountdownCap {
  label: string
  active: boolean
  configuredMinutes: number
  remainingMinutes: number
  minMinutes: number
  maxMinutes: number
  stepMinutes: number
  presets: readonly number[]
  standbyHint?: string
  disabled: boolean
  start: (minutes: number) => Promise<void>
  cancel: () => Promise<void>
}

export interface PlugCapabilities {
  metrics: TelemetryMetric[]
  runtimeHint: string
  tempHint: string
  alerts: AlertNotice[]
  outlets: AuxToggleCap[]
  countdown: CountdownCap | null
  auxToggles: AuxToggleCap[]
  modeSelects: ModeSelectCap[]
  ranges: RangeCap[]
  consumedIds: Set<string>
}

export interface CapActions {
  online: boolean
  locked: boolean
  toggleEntity: (id: string, choice?: string) => Promise<unknown>
  setNumber: (id: string, value: number) => Promise<unknown>
}

/**
 * 解析 MIoT 风格内嵌枚举标签，例如：
 * 「开关 默认上电状态，0:恢复断电前状态；1:上电打开；2:上电关闭」
 */
export function parseEnumNumberMeta(
  label: string,
  range: {min: number; max: number; step: number}
): {title: string; options: ModeOption[]} | null {
  if (range.step !== 1 || range.max - range.min > 8 || range.max <= range.min) return null
  const pairs: ModeOption[] = []
  const re = /(\d+)\s*[:：]\s*([^；;，,。]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(label)) !== null) {
    const num = Number(m[1])
    if (num >= range.min && num <= range.max) {
      const text = m[2]!.trim()
        .replace(/恢复断电前状态/, '恢复断电前')
        .replace(/保持断电前状态/, '恢复断电前')
      pairs.push({value: String(num), label: text})
    }
  }
  const expected = Math.round(range.max - range.min) + 1
  if (pairs.length < expected) return null
  const rawTitle = label.split(/[，,：:]/)[0]!.replace(/^(?:开关|设置|设备)\s+/, '').trim()
  const title = rawTitle.replace(/^默认上电状态$/, '断电后状态') || '模式选择'
  return {title, options: pairs}
}

function toMinutes(val: number, unit: string): number {
  const u = unit.toLowerCase().trim()
  if (u === 's' || u === 'sec' || u === '秒') return Math.max(0, Math.round(val / 60))
  if (u === 'h' || u === 'hr' || u === 'hour' || u === '小时') return Math.max(0, Math.round(val * 60))
  return Math.max(0, Math.round(val))
}

function fromMinutes(minutes: number, unit: string): number {
  const u = unit.toLowerCase().trim()
  if (u === 's' || u === 'sec' || u === '秒') return minutes * 60
  if (u === 'h' || u === 'hr' || u === 'hour' || u === '小时') return Number((minutes / 60).toFixed(2))
  return minutes
}

/**
 * 通用硬件倒计时关闭能力抽取：
 * 兼容「开关 + 时长 + 剩余时间」（如 cuco.plug.v3 / 涂鸦 / 绿米）与「单数值 0=关闭」两种模式。
 */
export function extractCountdownCap(
  card: CapDeviceCard,
  actions: CapActions,
  consumedIds: Set<string>
): CountdownCap | null {
  const short = (i: CapEntityItem) => shortEntityLabel(i.name, card.name, card.room)
  const model = card.model ?? ''

  const sw = card.items.find(i =>
    !consumedIds.has(i.id) &&
    i.id.startsWith('switch.') &&
    i.toggle &&
    !UNSAFE_CONTROL_RE.test(i.id + ' ' + i.name) &&
    !isEntityReadonlyQuirk(i.id, i.name, model) &&
    /(倒计时|延时关机?|延迟关|定时关|countdown|delay.?off|(?:^|\s)延时(?:\s+延时)?$)/i.test(i.id + ' ' + short(i)) &&
    !/(勿扰|循环|保护|报警|提醒|限制)/.test(short(i))
  )

  const durationNum = card.items.find(i =>
    !consumedIds.has(i.id) &&
    i.id.startsWith('number.') &&
    !!i.range &&
    isValidEntity(i) &&
    !UNSAFE_CONTROL_RE.test(i.id + ' ' + i.name) &&
    /(倒计时.*时长|延时.*(?:时长|时间)|定时.*时长|倒计时关闭|delay.?off|countdown|duration_p_8)/i.test(i.id + ' ' + short(i)) &&
    !/(剩余|left_time|remain|勿扰|保护|循环|预约)/.test(i.id + ' ' + short(i))
  )

  const remainItem = card.items.find(i =>
    !consumedIds.has(i.id) &&
    (i.id.startsWith('sensor.') || i.id.startsWith('number.')) &&
    i.id !== durationNum?.id &&
    isValidEntity(i) &&
    /(倒计时.*剩余|剩余.*时间|left_time|remain.*time|countdown.*remain)/i.test(i.id + ' ' + short(i)) &&
    !/(已工作|运行|预约|勿扰|保护|风干|干燥)/.test(short(i))
  )

  if (!durationNum && !sw) return null
  if (!durationNum?.range) return null

  const unit = durationNum.range.unit || durationNum.unit || 'min'
  const rawMin = toMinutes(durationNum.range.min, unit)
  const stepMinutes = Math.max(1, toMinutes(durationNum.range.step, unit) || 1)
  const minMinutes = Math.max(stepMinutes, rawMin)
  const maxMinutes = Math.max(minMinutes, toMinutes(durationNum.range.max, unit))
  const rawVal = Number.parseFloat(durationNum.value)
  const configuredMinutes = Number.isFinite(rawVal) ? toMinutes(rawVal, unit) : 0

  const remainRaw = remainItem ? Number.parseFloat(remainItem.value) : NaN
  const remainUnit = remainItem?.range?.unit || remainItem?.unit || unit
  const remainingMinutes = Number.isFinite(remainRaw) && remainRaw > 0
    ? toMinutes(remainRaw, remainUnit)
    : 0

  const active = actions.online && (sw ? sw.value === 'on' : configuredMinutes > 0)

  if (sw) consumedIds.add(sw.id)
  consumedIds.add(durationNum.id)
  if (remainItem) consumedIds.add(remainItem.id)

  const candidatePresets = stepMinutes >= 60 ? [60, 120, 240, 480] : [15, 30, 60, 120]
  const presets = candidatePresets.filter(m => m >= minMinutes && m <= maxMinutes && m % stepMinutes === 0)
  const defaultMins = presets[0] ?? minMinutes
  const standbyHint = sw && active && remainingMinutes === 0 && !card.active
    ? `通电后 ${configuredMinutes || defaultMins} 分钟自动关闭`
    : undefined

  return {
    label: '倒计时关闭',
    active,
    configuredMinutes: configuredMinutes > 0 ? configuredMinutes : defaultMins,
    remainingMinutes,
    minMinutes,
    maxMinutes: Math.min(maxMinutes, 720),
    stepMinutes,
    presets: presets.length ? presets : [minMinutes],
    standbyHint,
    disabled: actions.locked,
    start: async (minutes: number) => {
      const snapped = Math.round(minutes / stepMinutes) * stepMinutes
      const clamped = Math.max(minMinutes, Math.min(maxMinutes, snapped))
      const targetVal = fromMinutes(clamped, unit)
      await actions.setNumber(durationNum.id, targetVal)
      if (sw && sw.value !== 'on') {
        await actions.toggleEntity(sw.id)
      }
    },
    cancel: async () => {
      if (sw) {
        if (sw.value === 'on') await actions.toggleEntity(sw.id)
      } else if (durationNum.range && durationNum.range.min === 0) {
        await actions.setNumber(durationNum.id, 0)
      }
    }
  }
}

/** 清理插座辅助开关显示名与图标分类 */
function normalizePlugAuxSwitch(rawLabel: string): {label: string; icon: AuxIconKind; sub?: string} | null {
  const s = rawLabel.replace(/\s+/g, ' ').trim()
  // 隐藏依赖不可读底层编码参数的保护阈值/循环任务开关，避免误解
  if (/(循环任务|最大功率限制|自定义功率保护)/.test(s)) return null
  if (/指示灯勿扰/.test(s)) return {label: '指示灯勿扰', icon: 'moon', sub: '夜间自动熄灭指示灯'}
  if (/(指示灯|状态灯|indicator|led)/i.test(s)) return {label: '指示灯', icon: 'indicator'}
  if (/充满断电/.test(s)) return {label: '充满断电', icon: 'zap', sub: '低功率维持后自动断电'}
  if (/充电保护/.test(s)) return {label: '充电保护', icon: 'shield', sub: '充满后自动切断电源'}
  if (/过度用电提醒/.test(s)) return {label: '过度用电提醒', icon: 'shield'}
  const clean = s
    .replace(/\s+(?:开关|状态)$/, '')
    .replace(/^开关\s+/, '')
    .trim()
  return {label: clean || s, icon: 'generic'}
}

/**
 * 智能插座通用能力装配（跨品牌）：
 * 自动抽取遥测（功率/电量/运行时长/设备温度）、故障告警、倒计时关闭、安全辅助开关、枚举选择与安全数值。
 */
export function extractPlugCapabilities(card: CapDeviceCard, actions: CapActions): PlugCapabilities {
  const consumedIds = new Set<string>()
  if (card.plug) consumedIds.add(card.plug.id)
  const short = (i: CapEntityItem) => shortEntityLabel(i.name, card.name, card.room)
  const model = card.model ?? ''

  // 0. Multi-outlet power strip channels (multi_channel capability)
  const outlets: AuxToggleCap[] = []
  if ((card.plugOutlets?.length ?? 0) > 1) {
    card.plugOutlets!.forEach((item, idx) => {
      consumedIds.add(item.id)
      const raw = short(item)
        .replace(/\s*(?:开关状态|开关|状态)$/, '')
        .replace(/^开关\s*/, '')
        .trim()
      outlets.push({
        id: item.id,
        label: raw || `插孔 ${idx + 1}`,
        on: actions.online && item.value === 'on',
        icon: 'zap',
        disabled: actions.locked || !item.toggle || item.value === 'unavailable',
        run: () => { void actions.toggleEntity(item.id) }
      })
    })
  }

  // 1. Telemetry: Power (W) & Energy (kWh)
  const metrics: TelemetryMetric[] = []
  if (actions.online) {
    const isRealPower = (i: CapEntityItem) => {
      if (!i.id.startsWith('sensor.') || !isValidEntity(i)) return false
      const label = short(i)
      if (/(保护|充满|断电|阈值|上限|持续|报警|告警|限制)/.test(label)) return false
      return i.deviceClass === 'power' || (i.unit.toLowerCase() === 'w' && /(电功率|功率)/.test(label))
    }
    const powerItem = card.items.find(i => isRealPower(i) && /电功率|功耗参数/.test(i.name))
      ?? card.items.find(isRealPower)
    if (powerItem) {
      consumedIds.add(powerItem.id)
      metrics.push({key: 'power', label: '当前功率', value: powerItem.display, highlight: card.active})
    }

    const energyItem = card.items.find(i =>
      i.id.startsWith('sensor.') && isValidEntity(i) &&
      (i.deviceClass === 'energy' || /耗电量|用电量/.test(short(i))) &&
      !/(提醒|阈值|上限)/.test(short(i))
    )
    if (energyItem) {
      consumedIds.add(energyItem.id)
      metrics.push({key: 'energy', label: '累计耗电', value: energyItem.display})
    }
  }

  // Runtime duration & device temp
  let runtimeHint = ''
  if (actions.online && card.plug?.value === 'on') {
    const rt = card.items.find(i =>
      i.id.startsWith('sensor.') && isValidEntity(i) && /已工作时间|运行时长/.test(short(i))
    )
    if (rt) {
      const n = Number.parseFloat(rt.value)
      if (Number.isFinite(n) && n > 0) {
        consumedIds.add(rt.id)
        runtimeHint = `已通电 ${rt.display}`
      }
    }
  }

  let tempHint = ''
  if (actions.online) {
    const temp = card.items.find(i =>
      i.id.startsWith('sensor.') && isValidEntity(i) &&
      (i.deviceClass === 'temperature' || /设备温度/.test(short(i)))
    )
    if (temp) {
      const n = Number.parseFloat(temp.value)
      if (Number.isFinite(n)) {
        consumedIds.add(temp.id)
        tempHint = `机身 ${Math.round(n)}°C`
      }
    }
  }

  // 2. Fault / Safety Alerts
  const alerts: AlertNotice[] = []
  if (actions.online) {
    const fault = card.items.find(i =>
      i.id.startsWith('sensor.') && isValidEntity(i) && /故障|fault/i.test(i.id + ' ' + short(i))
    )
    if (fault) {
      const raw = fault.value.trim()
      if (raw && raw !== '0' && !/^(no\s*faults?|无故障|正常|none|ok)$/i.test(raw)) {
        alerts.push({id: fault.id, tone: 'danger', text: `设备异常：${fault.display}`})
      }
    }
  }

  // 3. Hardware Countdown Capability (auto-enabled on plugs that expose it!)
  const countdown = extractCountdownCap(card, actions, consumedIds)

  // 4. Safe Aux Switches & Indicator Lights
  const auxToggles: AuxToggleCap[] = []
  const priorityOrder: Record<AuxIconKind, number> = {
    indicator: 0,
    light: 1,
    zap: 2,
    shield: 3,
    moon: 4,
    clock: 5,
    generic: 6
  }
  for (const item of card.items) {
    if (consumedIds.has(item.id) || !item.toggle) continue
    if (!item.id.startsWith('switch.') && !item.id.startsWith('light.')) continue
    if (UNSAFE_CONTROL_RE.test(item.id + ' ' + item.name) || isEntityReadonlyQuirk(item.id, item.name, model)) continue
    const meta = normalizePlugAuxSwitch(short(item))
    if (!meta) continue
    consumedIds.add(item.id)
    auxToggles.push({
      id: item.id,
      label: meta.label,
      sub: meta.sub,
      on: actions.online && item.value === 'on',
      icon: meta.icon,
      disabled: actions.locked,
      run: () => { void actions.toggleEntity(item.id) }
    })
  }
  auxToggles.sort((a, b) => priorityOrder[a.icon] - priorityOrder[b.icon])

  // 5. Mode Selects (standard select.* + MIoT enum-encoded number.*)
  const modeSelects: ModeSelectCap[] = []
  for (const item of card.items) {
    if (consumedIds.has(item.id) || !isValidEntity(item)) continue
    if (UNSAFE_CONTROL_RE.test(item.id + ' ' + item.name) || isEntityReadonlyQuirk(item.id, item.name, model)) continue
    const label = short(item)
    if (item.id.startsWith('select.') && item.choices.length > 0) {
      if (/(功率上报|上报)/.test(label)) continue
      consumedIds.add(item.id)
      modeSelects.push({
        id: item.id,
        label: label.replace(/\s+\S+$/, m => label.endsWith(m + m.trim()) ? '' : m).trim() || label,
        value: item.value,
        options: item.choices.map(c => ({value: c, label: c})),
        disabled: actions.locked,
        choose: val => { void actions.toggleEntity(item.id, val) }
      })
    } else if (item.id.startsWith('number.') && item.range) {
      const parsed = parseEnumNumberMeta(label, item.range)
      if (!parsed) continue
      consumedIds.add(item.id)
      modeSelects.push({
        id: item.id,
        label: parsed.title,
        value: String(Math.round(Number(item.value))),
        options: parsed.options,
        disabled: actions.locked,
        choose: val => { void actions.setNumber(item.id, Number(val)) }
      })
    }
  }

  // 6. Remaining Safe Generic Numeric Controls (excluding protection/DND/threshold raw registers)
  const ranges: RangeCap[] = []
  for (const item of card.items) {
    if (consumedIds.has(item.id) || !item.id.startsWith('number.') || !item.range || !isValidEntity(item)) continue
    if (UNSAFE_CONTROL_RE.test(item.id + ' ' + item.name) || isEntityReadonlyQuirk(item.id, item.name, model)) continue
    const label = short(item)
    if (/(保护|阈值|上限|下限|勿扰|开启时间|结束时间|过度用电|限制|剩余|duration|left_time)/i.test(item.id + ' ' + label)) continue
    const num = Number(item.value)
    if (!Number.isFinite(num)) continue
    consumedIds.add(item.id)
    ranges.push({
      id: item.id,
      label,
      value: num,
      min: item.range.min,
      max: item.range.max,
      step: item.range.step,
      unit: item.range.unit || item.unit,
      disabled: actions.locked,
      commit: val => { void actions.setNumber(item.id, val) }
    })
  }

  return {
    metrics,
    runtimeHint,
    tempHint,
    alerts,
    outlets,
    countdown,
    auxToggles,
    modeSelects,
    ranges,
    consumedIds
  }
}

export interface ActionButtonCap {
  id: string
  label: string
  disabled: boolean
  run: () => void
}

export interface GenericExtras {
  countdown: CountdownCap | null
  buttons: ActionButtonCap[]
  auxToggles: AuxToggleCap[]
  modeSelects: ModeSelectCap[]
  ranges: RangeCap[]
  totalCount: number
}

export interface GenericExtraActions extends CapActions {
  pressButton: (id: string) => Promise<unknown>
}

const NOISE_SELECT_RE = /(云程序启动来源|手动检测结果|程序类别|衣物材质|功率上报|上报)/
const NOISE_NUMBER_RE = /(云程序编号|滤芯剩余寿命|空气洗喷雾时间|设定衣物重量|保护|阈值|上限|下限|勿扰|开启时间|结束时间|过度用电|限制|剩余|预约\d|记忆工作的模式|duration|left_time)/i
const NOISE_SWITCH_RE = /(循环任务|最大功率限制|自定义功率保护|标志位|洗涤剂B投放状态)/

function guessAuxIcon(label: string): AuxIconKind {
  if (/(指示灯|状态灯|照明|夜灯|灯光|屏显|显示屏|indicator|led)/i.test(label)) return 'indicator'
  if (/(睡眠|勿扰|夜间)/.test(label)) return 'moon'
  if (/(除菌|杀菌|uv|紫外|抑菌|负离子|保护|防护|防过敏|净螨|除臭)/i.test(label)) return 'shield'
  if (/(快烘|加速|速冷|速冻|增容|深冷|充满断电|强力)/.test(label)) return 'zap'
  if (/(定时|延时|预约)/.test(label)) return 'clock'
  return 'generic'
}

const GENERIC_OPTION_LABELS: Record<string, string> = {
  auto: '自动', smart: '智能', normal: '标准', standard: '标准',
  quiet: '静音', silent: '静音', sleep: '睡眠', eco: '节能',
  low: '低', medium: '中', high: '高', strong: '强劲', max: '强劲', turbo: '超强',
  off: '关闭', on: '开启', none: '无', once: '单次', twice: '两次'
}

function localizeOptionLabel(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
  return GENERIC_OPTION_LABELS[key] ?? raw
}

function cleanGenericLabel(raw: string): string {
  if (/^auto[-_\s]?empty$/i.test(raw.trim())) return '自动集尘'
  const s = raw
    .replace(/^(?:自定义功能|自定义服务|自定义|加湿器|空气净化器|净化器|热水壶|电饭煲|风扇|开关|智能音箱|电视|清洁|提示音|勿扰)\s+/, '')
    .replace(/(?:功能状态|程序状态|开关状态|状态|功能)$/, m => raw.length > m.length + 1 ? '' : m)
    .replace(/^(显示屏|指示灯)\s+(开关|亮度)$/, '$1$2')
    .trim()
  return s || raw
}

/**
 * 通用剩余安全能力抽取器：
 * 用于任意家电/设备面板，自动发现尚未被专属区消费的倒计时关闭、安全开关、模式选择、数值调节与安全动作按钮。
 */
export function extractGenericExtras(
  card: CapDeviceCard,
  actions: GenericExtraActions,
  consumedInput?: readonly string[] | ReadonlySet<string>
): GenericExtras {
  const consumed = new Set<string>(consumedInput ?? [])
  const short = (i: CapEntityItem) => shortEntityLabel(i.name, card.name, card.room)
  const model = card.model ?? ''

  const countdown = extractCountdownCap(card, actions, consumed)

  const auxToggles: AuxToggleCap[] = []
  const modeSelects: ModeSelectCap[] = []
  const ranges: RangeCap[] = []
  const buttons: ActionButtonCap[] = []

  for (const item of card.items) {
    if (consumed.has(item.id)) continue
    if (UNSAFE_CONTROL_RE.test(item.id + ' ' + item.name) || isEntityReadonlyQuirk(item.id, item.name, model)) continue
    const label = short(item)

    if ((item.id.startsWith('switch.') || item.id.startsWith('light.')) && item.toggle && isValidEntity(item)) {
      if (NOISE_SWITCH_RE.test(label)) continue
      consumed.add(item.id)
      const nice = cleanGenericLabel(label)
      auxToggles.push({
        id: item.id,
        label: nice,
        on: actions.online && item.value === 'on',
        icon: guessAuxIcon(label),
        disabled: actions.locked,
        run: () => { void actions.toggleEntity(item.id) }
      })
    } else if (item.id.startsWith('select.') && item.choices.length > 1 && isValidEntity(item)) {
      if (NOISE_SELECT_RE.test(label)) continue
      consumed.add(item.id)
      modeSelects.push({
        id: item.id,
        label: cleanGenericLabel(label),
        value: item.value,
        options: item.choices.map(c => ({value: c, label: localizeOptionLabel(c)})),
        disabled: actions.locked,
        choose: val => { void actions.toggleEntity(item.id, val) }
      })
    } else if (item.id.startsWith('number.') && item.range && isValidEntity(item)) {
      if (NOISE_NUMBER_RE.test(item.id + ' ' + label)) continue
      const parsed = parseEnumNumberMeta(label, item.range)
      if (parsed) {
        consumed.add(item.id)
        modeSelects.push({
          id: item.id,
          label: parsed.title,
          value: String(Math.round(Number(item.value))),
          options: parsed.options,
          disabled: actions.locked,
          choose: val => { void actions.setNumber(item.id, Number(val)) }
        })
        continue
      }
      const num = Number(item.value)
      if (!Number.isFinite(num)) continue
      consumed.add(item.id)
      ranges.push({
        id: item.id,
        label: cleanGenericLabel(label),
        value: num,
        min: item.range.min,
        max: item.range.max,
        step: item.range.step,
        unit: item.range.unit || item.unit,
        disabled: actions.locked,
        commit: val => { void actions.setNumber(item.id, val) }
      })
    } else if (item.id.startsWith('button.') && item.pressable) {
      if (/(开关状态切换|循环切换|向左转|向右转|滑动|按下|Home|Back|menu|系统设置|自检|诊断|测试)/i.test(label)) continue
      consumed.add(item.id)
      buttons.push({
        id: item.id,
        label: cleanGenericLabel(label),
        disabled: actions.locked,
        run: () => { void actions.pressButton(item.id) }
      })
    }
  }

  const totalCount = auxToggles.length + modeSelects.length + ranges.length + buttons.length
  return {countdown, buttons, auxToggles, modeSelects, ranges, totalCount}
}

export interface PrinterSpoolSlot {
  id: string
  label: string
  material: string
  color?: string
  colorName?: string
  transparent?: boolean
  remain?: number | null
  active: boolean
  empty: boolean
  unknown?: boolean
}

export interface PrinterAccessoryGroup {
  name: string
  envText: string
  tempText?: string
  humText?: string
  drying?: boolean
  connectedNozzle?: 'left' | 'right' | ''
  slots: PrinterSpoolSlot[]
}

export interface PrinterNozzleInfo {
  side: 'left' | 'right' | 'single'
  label: string
  current: string
  unit: string
  target?: string
  hot: boolean
  active: boolean
  loaded: boolean
  size?: string
}

export interface PrinterThermalInfo {
  label: string
  current: string
  unit: string
  target?: string
  hot: boolean
}

export interface PrinterJobInfo {
  stateText: string
  tone: 'running' | 'paused' | 'done' | 'warn' | 'idle' | 'unknown'
  printing: boolean
  progress: number | null
  subtitle: string
  remainText: string
  layerText: string
  layerShort: string
  alertText: string
  hintText: string
  metrics: {label: string; value: string; highlight?: boolean}[]
  nozzles: PrinterNozzleInfo[]
  bed: PrinterThermalInfo | null
  chamber: PrinterThermalInfo | null
  speedText: string
  fanText: string
  accessories: PrinterAccessoryGroup[]
  highlights: string[]
}

const PRINTER_STATE_MAP: Record<string, {text: string; tone: PrinterJobInfo['tone']}> = {
  running: {text: '打印中', tone: 'running'},
  printing: {text: '打印中', tone: 'running'},
  prepare: {text: '准备中', tone: 'running'},
  preparing: {text: '准备中', tone: 'running'},
  slicing: {text: '切片中', tone: 'running'},
  pause: {text: '已暂停', tone: 'paused'},
  paused: {text: '已暂停', tone: 'paused'},
  finish: {text: '已完成', tone: 'done'},
  finished: {text: '已完成', tone: 'done'},
  complete: {text: '已完成', tone: 'done'},
  idle: {text: '待机中', tone: 'idle'},
  standby: {text: '待机中', tone: 'idle'},
  failed: {text: '打印异常', tone: 'warn'},
  error: {text: '打印异常', tone: 'warn'},
  offline: {text: '未连接', tone: 'unknown'},
  unavailable: {text: '未连接', tone: 'unknown'},
  unknown: {text: '状态待确认', tone: 'unknown'}
}

const PRINTER_SPEED_MAP: Record<string, string> = {
  silent: '静音',
  standard: '标准',
  sport: '运动',
  ludicrous: '狂暴'
}

function parseThermalValue(item: CapEntityItem): {num: string; unit: string; numeric: number} {
  const n = Number.parseFloat(item.value)
  const unit = item.unit || '°C'
  if (Number.isFinite(n)) {
    return {num: String(Math.round(n)), unit, numeric: n}
  }
  return {num: item.display.replace(/°C|℃/g, '').trim(), unit, numeric: NaN}
}

/**
 * 3D 打印机（拓竹 / OctoPrint / Klipper 等）通用只读状态抽取器。
 * 严格只读，且遵循「连接超时/离线不直接认定为关机」原则。
 */
export function extractPrinterInfo(card: CapDeviceCard, online: boolean): PrinterJobInfo {
  if (!online) {
    return {
      stateText: '未连接中枢',
      tone: 'unknown',
      printing: false,
      progress: null,
      subtitle: '',
      remainText: '',
      layerText: '',
      layerShort: '',
      alertText: '',
      hintText: '当前未连接中枢，无法确认打印机状态',
      metrics: [],
      nozzles: [],
      bed: null,
      chamber: null,
      speedText: '',
      fanText: '',
      accessories: [],
      highlights: []
    }
  }

  const mainItems = card.items.filter(i => !i.subDevice)
  const validMain = (re: RegExp) =>
    mainItems.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && re.test(i.id + ' ' + i.name))
    ?? card.items.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && re.test(i.id + ' ' + i.name))

  const statusItem = validMain(/(print_status|打印状态)/i)
    ?? validMain(/(current_stage|当前阶段|工作状态|运行状态)/i)
  const rawState = statusItem?.value.trim().toLowerCase() ?? ''
  const mapped = rawState ? PRINTER_STATE_MAP[rawState] : undefined
  const anyAvail = card.items.some(i => isValidEntity(i))

  let stateText = mapped?.text ?? (statusItem ? statusItem.display : (anyAvail ? '待机中' : '未连接'))
  let tone: PrinterJobInfo['tone'] = mapped?.tone ?? (anyAvail ? 'idle' : 'unknown')
  if (/打印中|加热|校准|进料|调平|printing|running|heating/i.test(stateText) && tone === 'idle') {
    tone = 'running'
  } else if (/暂停|pause/i.test(stateText)) {
    tone = 'paused'
  } else if (/异常|错误|故障|断料|失败|fail|error/i.test(stateText)) {
    tone = 'warn'
  }

  const progItem = validMain(/(print_progress|打印进度|进度$)/i)
  const progNum = progItem ? Number.parseFloat(progItem.value) : NaN
  const progress = Number.isFinite(progNum) && progNum >= 0 && progNum <= 100 ? Math.round(progNum) : null
  const printing = tone === 'running' || (tone === 'paused' && (progress ?? 0) > 0)

  const remainItem = validMain(/(remaining_time|remain.*time|剩余时间|剩余时长)/i)
  let remainText = ''
  if (remainItem && (tone === 'running' || tone === 'paused')) {
    const r = Number.parseFloat(remainItem.value)
    if (Number.isFinite(r) && r > 0) {
      const mins = toMinutes(r, remainItem.unit || 'min')
      if (mins > 0) remainText = `剩余 ${mins >= 60 ? `${Math.floor(mins / 60)}小时${mins % 60 ? `${mins % 60}分` : ''}` : `${mins}分钟`}`
    }
  }

  const curLayer = validMain(/(current_layer|当前层数?)/i)
  const totLayer = validMain(/(total_layer|总层数)/i)
  const showLayers = !!(curLayer && totLayer && (tone === 'running' || tone === 'paused' || tone === 'done'))
  const curLayerNum = curLayer ? Math.round(Number.parseFloat(curLayer.value) || 0) : 0
  const totLayerNum = totLayer ? Math.round(Number.parseFloat(totLayer.value) || 0) : 0
  const layerText = showLayers && totLayerNum > 0 ? `${curLayerNum} / ${totLayerNum} 层` : ''
  const layerShort = showLayers && totLayerNum > 0 ? `${curLayerNum}/${totLayerNum}` : ''

  const fileItem = validMain(/(subtask_name|task_name|gcode_file|任务名称|文件名|当前任务)/i)
  const subtitle = fileItem && !/^(none|null|unknown|-)$/i.test(fileItem.value.trim()) ? fileItem.display : ''

  const errItem = card.items.find(i =>
    isValidEntity(i) &&
    /(hms_errors|print_error|故障|报错|断料)/i.test(i.id + ' ' + i.name) &&
    !['0', 'off', 'false', 'none', 'ok', '无', '正常'].includes(i.value.trim().toLowerCase())
  )
  const alertText = errItem ? `检测到异常：${errItem.display}` : ''
  const hintText = tone === 'unknown'
    ? '暂未收到打印机回传（连接超时或断网时无法确认是否已关机）'
    : ''

  const findMainSensor = (re: RegExp, exclude?: RegExp) =>
    mainItems.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && re.test(i.id + ' ' + i.name) && (!exclude || !exclude.test(i.id + ' ' + i.name)))
  const findMainBin = (re: RegExp) =>
    mainItems.find(i => i.id.startsWith('binary_sensor.') && isValidEntity(i) && re.test(i.id + ' ' + i.name))

  const metrics: {label: string; value: string; highlight?: boolean}[] = []
  const leftNozzle = findMainSensor(/(left_nozzle_temp|左喷嘴温度)/i, /target|目标/i)
  const leftNozzleTarget = findMainSensor(/(left_nozzle_target_temp|左喷嘴目标温度)/i)
  const rightNozzle = findMainSensor(/(right_nozzle_temp|右喷嘴温度)/i, /target|目标/i)
  const rightNozzleTarget = findMainSensor(/(right_nozzle_target_temp|右喷嘴目标温度)/i)
  const singleNozzle = !leftNozzle && !rightNozzle
    ? findMainSensor(/(nozzle_temp|喷嘴温度|热端温度)/i, /target|目标|left|right|左|右/i)
    : undefined
  const singleNozzleTarget = singleNozzle
    ? findMainSensor(/(nozzle_target_temp|喷嘴目标温度|热端目标温度)/i, /left|right|左|右/i)
    : undefined
  const bed = findMainSensor(/(bed_temp|热床温度)/i, /target|目标/i)
  const bedTarget = findMainSensor(/(bed_target_temp|热床目标温度)/i)
  const chamber = findMainSensor(/(chamber_temp|腔体温度|箱体温度|打印仓温度)/i, /target|目标/i)
  const chamberTarget = findMainSensor(/(chamber_target_temp|腔体目标温度|箱体目标温度|打印仓目标温度|室目标温度)/i)
  const speed = mainItems.find(i => (i.id.startsWith('select.') || i.id.startsWith('sensor.')) && isValidEntity(i) && /(printing_speed|speed_profile|打印速度|速度配置)/i.test(i.id + ' ' + i.name))
    ?? card.items.find(i => (i.id.startsWith('select.') || i.id.startsWith('sensor.')) && isValidEntity(i) && /(printing_speed|speed_profile|打印速度|速度配置)/i.test(i.id + ' ' + i.name))
  const activeNozzleItem = findMainSensor(/(active_nozzle|主动喷嘴)/i)
  const activeNozzleSide = activeNozzleItem?.value.trim().toLowerCase() ?? ''
  const leftExtBin = findMainBin(/(left_extruder_filament|左挤出机丝|左挤出机耗材)/i)
  const rightExtBin = findMainBin(/(right_extruder_filament|右挤出机丝|右挤出机耗材)/i)
  const anyExtBin = findMainBin(/(extruder_filament|挤出机耗材状态)/i)
  const leftSize = findMainSensor(/(left_nozzle_size|左喷嘴大小|左喷嘴直径)/i)
  const rightSize = findMainSensor(/(right_nozzle_size|右喷嘴大小|右喷嘴直径)/i)
  const singleSize = findMainSensor(/(nozzle_size|喷嘴直径|喷嘴大小)/i, /left|right|左|右/i)

  const formatNozzleSize = (item?: CapEntityItem) => {
    if (!item) return undefined
    const n = Number.parseFloat(item.value)
    return Number.isFinite(n) && n > 0 ? `${n}mm` : undefined
  }

  const nozzles: PrinterNozzleInfo[] = []
  if (leftNozzle) {
    const cur = parseThermalValue(leftNozzle)
    const tgt = leftNozzleTarget ? parseThermalValue(leftNozzleTarget).num : undefined
    nozzles.push({
      side: 'left',
      label: '左喷嘴',
      current: cur.num,
      unit: cur.unit,
      target: tgt,
      hot: cur.numeric >= 50 || (tgt !== undefined && Number.parseFloat(tgt) >= 50),
      active: activeNozzleSide === 'left' && printing,
      loaded: leftExtBin?.value === 'on',
      size: formatNozzleSize(leftSize)
    })
    metrics.push({label: '左喷嘴', value: leftNozzle.display, highlight: cur.numeric >= 50})
  }
  if (rightNozzle) {
    const cur = parseThermalValue(rightNozzle)
    const tgt = rightNozzleTarget ? parseThermalValue(rightNozzleTarget).num : undefined
    nozzles.push({
      side: 'right',
      label: '右喷嘴',
      current: cur.num,
      unit: cur.unit,
      target: tgt,
      hot: cur.numeric >= 50 || (tgt !== undefined && Number.parseFloat(tgt) >= 50),
      active: activeNozzleSide === 'right' && printing,
      loaded: rightExtBin?.value === 'on',
      size: formatNozzleSize(rightSize)
    })
    metrics.push({label: '右喷嘴', value: rightNozzle.display, highlight: cur.numeric >= 50})
  }
  if (singleNozzle) {
    const cur = parseThermalValue(singleNozzle)
    const tgt = singleNozzleTarget ? parseThermalValue(singleNozzleTarget).num : undefined
    nozzles.push({
      side: 'single',
      label: '喷嘴',
      current: cur.num,
      unit: cur.unit,
      target: tgt,
      hot: cur.numeric >= 50 || (tgt !== undefined && Number.parseFloat(tgt) >= 50),
      active: printing,
      loaded: anyExtBin?.value === 'on',
      size: formatNozzleSize(singleSize)
    })
    metrics.push({label: '喷嘴温度', value: singleNozzle.display, highlight: cur.numeric >= 50})
  }

  let bedInfo: PrinterThermalInfo | null = null
  if (bed) {
    const cur = parseThermalValue(bed)
    const tgt = bedTarget ? parseThermalValue(bedTarget).num : undefined
    bedInfo = {
      label: '热床',
      current: cur.num,
      unit: cur.unit,
      target: tgt,
      hot: cur.numeric >= 40 || (tgt !== undefined && Number.parseFloat(tgt) >= 40)
    }
    metrics.push({label: '热床温度', value: bed.display, highlight: cur.numeric >= 40})
  }

  let chamberInfo: PrinterThermalInfo | null = null
  if (chamber) {
    const cur = parseThermalValue(chamber)
    const tgt = chamberTarget ? parseThermalValue(chamberTarget).num : undefined
    chamberInfo = {
      label: '机箱',
      current: cur.num,
      unit: cur.unit,
      target: tgt,
      hot: cur.numeric >= 45
    }
    metrics.push({label: '腔体温度', value: chamber.display})
  }

  const rawSpeed = speed?.value.trim().toLowerCase() ?? ''
  const speedText = speed ? (PRINTER_SPEED_MAP[rawSpeed] ?? speed.display) : ''
  if (speed && printing) metrics.push({label: '速度档位', value: speedText})

  const fanDefs: {re: RegExp; label: string}[] = [
    {re: /(part_fan|零件风扇|部件风扇|冷却风扇)/i, label: '部件'},
    {re: /(left_aux_fan|左辅助风扇)/i, label: '左辅'},
    {re: /(right_aux_fan|右辅助风扇)/i, label: '右辅'},
    {re: /(aux_fan|辅助风扇)/i, label: '辅助'},
    {re: /(exhaust_fan|chamber_fan|排风扇|机箱风扇|腔体风扇)/i, label: '排风'}
  ]
  const seenFanIds = new Set<string>()
  const validFans: {label: string; pct: number}[] = []
  for (const def of fanDefs) {
    const item = mainItems.find(i => !seenFanIds.has(i.id) && i.id.startsWith('sensor.') && isValidEntity(i) && def.re.test(i.id + ' ' + i.name))
    if (!item) continue
    seenFanIds.add(item.id)
    const pct = Number.parseFloat(item.value)
    if (Number.isFinite(pct) && pct >= 0) validFans.push({label: def.label, pct: Math.round(pct)})
  }
  const runningFans = validFans.filter(f => f.pct > 0).sort((a, b) => b.pct - a.pct)
  const fanText = !validFans.length
    ? ''
    : runningFans.length === 0
      ? '关闭'
      : runningFans.slice(0, 2).map(f => `${f.label} ${f.pct}%`).join(' · ')

  // Extract merged AMS & External Spool accessory groups
  const subGroups = new Map<string, CapEntityItem[]>()
  for (const item of card.items) {
    if (!item.subDevice) continue
    const list = subGroups.get(item.subDevice) ?? []
    list.push(item)
    subGroups.set(item.subDevice, list)
  }

  const accessories: PrinterAccessoryGroup[] = []
  for (const [accName, accItems] of subGroups) {
    const temp = accItems.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && (i.deviceClass === 'temperature' || /温度/.test(i.name)) && !/干燥|drying/i.test(i.id + ' ' + i.name))
    const hum = accItems.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && (i.deviceClass === 'humidity' || /湿度/.test(i.name)) && !/等级|指数|index/i.test(i.id + ' ' + i.name))
    const humIdx = !hum ? accItems.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && /湿度等级|湿度指数|humidity_index/i.test(i.id + ' ' + i.name)) : undefined
    const tempText = temp?.display ?? ''
    const humText = hum?.display ?? (humIdx ? `湿度 ${humIdx.display}` : '')
    const envParts = [tempText, humText].filter(Boolean)
    const dryingBin = accItems.find(i => i.id.startsWith('binary_sensor.') && isValidEntity(i) && /(drying|干燥)/i.test(i.id + ' ' + i.name) && !/blocked|受阻/i.test(i.id + ' ' + i.name))
    const connNozzleItem = accItems.find(i => i.id.startsWith('sensor.') && isValidEntity(i) && /(connected_nozzle|连接喷嘴)/i.test(i.id + ' ' + i.name))
    const connRaw = connNozzleItem?.value.trim().toLowerCase() ?? ''
    const connectedNozzle: 'left' | 'right' | '' = connRaw === 'left' || connRaw === 'right' ? connRaw : ''

    const rawSlots: (PrinterSpoolSlot & {order: number; numbered: boolean})[] = []
    const activeBin = accItems.find(i =>
      i.id.startsWith('binary_sensor.') && isValidEntity(i) && /(active|使用|进料|加载|在用)/i.test(i.id + ' ' + i.name)
    )
    for (const item of accItems) {
      if (!item.id.startsWith('sensor.')) continue
      if (/(温度|湿度|序列号|固件|版本|信号|功率|电流|电压|temp|humidity|serial|firmware|version|rssi|power|connected_nozzle|连接喷嘴|干燥|drying)/i.test(item.id + ' ' + item.name)) continue
      if (/(active_tray|tray_now|当前耗材|当前托盘|当前料槽|ams_status|烘干状态)/i.test(item.id + ' ' + item.name)) continue
      const isSpoolEntity = !!item.spool || /(tray[_\s]*\d|external.?spool|托盘|料槽|料盘\s*\d|槽位|外置料盘|外挂料盘|耗材\s*\d|号槽|耗材类型|filament)/i.test(item.id + ' ' + item.name)
      if (!isSpoolEntity) continue
      const trayNum = (item.id + ' ' + item.name).match(/(?:tray[_\s]*|托盘|料槽|料盘\s*|槽位|耗材\s*)(\d+)|(\d+)\s*号槽/i)
      const numStr = trayNum?.[1] ?? trayNum?.[2]
      const slotLabel = numStr ? `${numStr} 槽` : accName
      const meta = item.spool
      const rawVal = item.value.trim()
      const empty = meta ? meta.empty : (!isValidEntity(item) || /^(empty|none|空)$/i.test(rawVal))
      // 外置料架没有挂盘传感器。预设材质可能长期保留，AMS 槽位则可独立检测有料。
      const external = /external[ _-]?spool|外置料盘/i.test([item.subDeviceModel, accName, item.id].join(' '))
      const spoolStatus = !external ? ''
        : !isValidEntity(item) ? '待确认'
        : empty ? '空'
        : meta?.inExtruder === false ? '未进料'
        : meta?.inExtruder !== true ? '待确认' : ''
      const material = meta ? (meta.material || (empty ? '空' : item.display)) : (empty ? '空' : item.display)
      rawSlots.push({
        id: item.id,
        label: slotLabel,
        material: spoolStatus || material,
        color: spoolStatus ? undefined : meta?.color,
        colorName: spoolStatus ? undefined : meta?.colorName,
        transparent: spoolStatus ? undefined : meta?.transparent,
        remain: spoolStatus ? null : meta?.remain ?? null,
        active: !spoolStatus && !empty && (!!meta?.active || (!numStr && activeBin?.value === 'on')),
        empty,
        unknown: !spoolStatus && !empty && (!!meta?.unknown || material === '?') ? true : undefined,
        order: numStr ? Number(numStr) : 99,
        numbered: !!numStr
      })
    }
    const hasNumbered = rawSlots.some(s => s.numbered)
    const slots: PrinterSpoolSlot[] = (hasNumbered ? rawSlots.filter(s => s.numbered) : rawSlots)
      .sort((a, b) => a.order - b.order)
      .map(({order: _o, numbered: _n, ...slot}) => slot)
    if (slots.length || envParts.length) {
      accessories.push({
        name: accName,
        envText: envParts.join(' · '),
        tempText: tempText || undefined,
        humText: humText || undefined,
        drying: dryingBin?.value === 'on',
        connectedNozzle: connectedNozzle || undefined,
        slots
      })
    }
  }

  const highlights: string[] = []
  if (tone === 'running' || tone === 'paused') {
    highlights.push(progress !== null ? `${stateText} ${progress}%` : stateText)
    if (remainText) highlights.push(remainText)
    else if (layerText) highlights.push(layerText)
  } else {
    highlights.push(stateText)
    const primaryNozzle = singleNozzle
      ?? (leftNozzle && rightNozzle
        ? (Number.parseFloat(leftNozzle.value) >= Number.parseFloat(rightNozzle.value) ? leftNozzle : rightNozzle)
        : (leftNozzle ?? rightNozzle))
    if (primaryNozzle) highlights.push(`喷嘴 ${primaryNozzle.display}`)
    else if (bed) highlights.push(`热床 ${bed.display}`)
  }

  return {
    stateText,
    tone,
    printing,
    progress: (tone === 'running' || tone === 'paused' || tone === 'done') ? progress : null,
    subtitle,
    remainText,
    layerText,
    layerShort,
    alertText,
    hintText,
    metrics,
    nozzles,
    bed: bedInfo,
    chamber: chamberInfo,
    speedText,
    fanText,
    accessories,
    highlights: highlights.slice(0, 2)
  }
}

export interface ConsumableItem {
  id: string
  label: string
  pct: number
  low: boolean
}

const CONSUMABLE_LABEL_MAP: Record<string, string> = {
  'Cleaning solution lifespan': '清洁液',
  '主刷寿命': '主刷',
  '边刷寿命': '边刷',
  '滤芯寿命': '滤芯',
  '滤网寿命': '滤网',
  '滤芯剩余寿命': '滤芯',
  '滤网剩余寿命': '滤网',
  '单元护理寿命': '组件护理'
}

/**
 * 通用耗材余量/寿命抽取器（适配扫地机、空气净化器、净水器、加湿器等任意品牌耗材传感器）。
 */
export function extractConsumables(card: CapDeviceCard, lowThreshold = 15): ConsumableItem[] {
  const out: ConsumableItem[] = []
  const seen = new Set<string>()
  for (const item of card.items) {
    if (!item.id.startsWith('sensor.') || !isValidEntity(item)) continue
    if (!/(寿命|lifespan|(?:滤芯|滤网|过滤).*(?:剩余|百分比|比例|life|left|remain))/i.test(item.id + ' ' + item.name)) continue
    if (/(时间|小时|天|hour|day|重置|复位|reset|hand.?filter|sewage.?box|手持过滤器|污水箱)/i.test(item.id + ' ' + item.name)) continue
    const num = Number.parseFloat(item.value)
    if (!Number.isFinite(num) || num < 0 || num > 100) continue
    const pct = Math.max(0, Math.min(100, Math.round(num)))
    const short = shortEntityLabel(item.name, card.name, card.room)
    const label = (CONSUMABLE_LABEL_MAP[short] ?? short
      .replace(/^(?:滤芯|滤网)\s+/, '')
      .replace(/(?:剩余寿命|寿命|剩余比例|剩余百分比|剩余)$/, m => short.length > m.length + 1 ? '' : m)
      .trim()) || '耗材'
    if (seen.has(label)) continue
    seen.add(label)
    out.push({id: item.id, label, pct, low: pct <= lowThreshold})
  }
  return out.sort((a, b) => a.pct - b.pct)
}
