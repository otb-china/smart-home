<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue'
import {
  Sparkles, Plus, Play, Pencil, Trash2, Clock, Sun, Radar,
  Thermometer, Lightbulb, PlugZap, Bot, Layers, Timer, ExternalLink,
  AlertTriangle, Check, Mic, X, ChevronLeft, Bell
} from 'lucide-vue-next'
import {
  home, haScenes, haScripts, haAutomations, electricityAccounts,
  activateScene, lampDisplayName, notice,
  type LightItem, type HaAutomation
} from './home'
import {
  ALL_WEEKDAYS, defaultConditionWindow,
  toggleHaAutomation, checkEnabledLights, triggerHaAutomation, runHaScript,
  loadHaAutomation, saveHaAutomation, savePauseOnly, deleteHaAutomation,
  loadHaScript, saveHaScript, deleteHaScript,
  describeTrigger, describeAction,
  type SmartAutomationDraft, type SmartTrigger, type SmartAction, type SmartConditionWindow, type WeekdayKey, type DeviceTriggerState
} from './automationApi'
import {parseSmartVoiceDraft, type PendingSmartDraft} from './smartDraft'
import {getSpeechEngineInfo, hasNativeSpeech, hasWebSpeech, startSpeechSession, type SpeechSession} from './nativeSpeech'
import VoiceWave from './VoiceWave.vue'
import type {VoiceCard, VoiceReply} from './voice'
import {voiceHomeRequest} from './voiceHome'
import RuleUpgrades from './RuleUpgrades.vue'
import RuleSimulation from './RuleSimulation.vue'
import {allActions, scheduled, validateSlots, type Slot, type RuleOptions} from './automationOptions'
import AutomationReview from './AutomationReview.vue'
import {groupViews, useAutomationGroups} from './automationGroups'
import {checkConflicts, resolveDecisions, type RuleDecision} from './automationReview'
import {lightSensors, presenceLight, suggestLightWindow} from './automationLighting'
import {vSheetDismiss} from './sheetDismiss'

const props = defineProps<{
  cards: readonly VoiceCard[]
  rooms: Map<string, string>
  online: boolean
  incomingDraft?: PendingSmartDraft | null
  incomingChoices?: PendingSmartDraft[]
}>()

const emit = defineEmits<{
  back: []
  draftConsumed: []
}>()

// ── Live Lists ──
const runningId = ref('')
let runPulseTimer: number | undefined
const togglingAuto = ref(new Set<string>())

interface SceneTile {
  id: string
  kind: 'script' | 'scene'
  slug?: string
  name: string
  running: boolean
  lastTriggered?: string
  editable: boolean
}

const sceneTiles = computed<SceneTile[]>(() => {
  const scripts: SceneTile[] = haScripts.value.map(s => ({
    id: s.id,
    kind: 'script',
    slug: s.slug,
    name: s.name,
    running: s.running || runningId.value === s.id,
    lastTriggered: s.lastTriggered,
    editable: true
  }))
  const scenes: SceneTile[] = haScenes.value.map(s => ({
    id: s.id,
    kind: 'scene',
    name: s.name,
    running: runningId.value === s.id,
    editable: false
  }))
  return [...scripts, ...scenes]
})

function fmtRelativeTime(iso?: string): string {
  if (!iso) return '尚未触发'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return '尚未触发'
  const diffMin = Math.floor((Date.now() - ts) / 60000)
  if (diffMin < 1) return '刚刚执行'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const d = new Date(ts)
  const now = new Date()
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return `今天 ${hhmm}`
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (d.toDateString() === yest.toDateString()) return `昨天 ${hhmm}`
  return `${d.getMonth() + 1}/${d.getDate()} ${hhmm}`
}

async function runSceneTile(tile: SceneTile) {
  if (!props.online || runningId.value) return
  runningId.value = tile.id
  window.clearTimeout(runPulseTimer)
  try {
    if (tile.kind === 'script') await runHaScript(tile.id)
    else await activateScene(tile.id)
  } catch (err) {
    notice.value = err instanceof Error ? err.message : '执行失败，请检查中枢连接'
  } finally {
    runPulseTimer = window.setTimeout(() => {
      if (runningId.value === tile.id) runningId.value = ''
    }, 850)
  }
}

async function onToggleAutomation(auto: HaAutomation, enabled: boolean) {
  if (!props.online || togglingAuto.value.has(auto.id)) return
  const next = new Set(togglingAuto.value)
  next.add(auto.id)
  togglingAuto.value = next
  try {
    await toggleHaAutomation(auto.id, enabled)
    if (enabled) {
      try { await checkEnabledLights(auto) }
      catch { notice.value='已发送启用指令，未能确认灯光补检查结果' }
    }
  } catch (err) {
    notice.value = err instanceof Error ? err.message : '切换失败，请检查连接'
  } finally {
    const after = new Set(togglingAuto.value)
    after.delete(auto.id)
    togglingAuto.value = after
  }
}

// ── Entity Catalogs (strictly safe: zero locks/alarms) ──
const safeCards = computed(() =>
  props.cards.filter(c => !c.isLock && !/门锁|智能锁|报警/.test(c.name))
)

function shortRoom(raw: string): string {
  const noBrand = raw.replace(/\s*·\s*[^·]+$/, '').trim()
  return noBrand.replace(/^\S+\s+/, '').trim() || noBrand || raw
}

function roomLabelOf(c: VoiceCard): string {
  return shortRoom(props.rooms.get(c.roomKey) || c.room)
}

const {view: groupView, groups: autoGroups, saved: updateGroup, pauseTime, reload, loading: grouping, presenceRule} =
  useAutomationGroups(() => props.online, () => safeCards.value, roomLabelOf)

const collapsed = ref(new Set<string>())
function toggleGroup(key: string) {
  if (collapsed.value.has(key)) collapsed.value.delete(key)
  else collapsed.value.add(key)
}

function qualifiedLampName(c: VoiceCard, item: LightItem): string {
  const room = roomLabelOf(c)
  const raw = lampDisplayName(c, item)
  if (raw.startsWith(room) || /^(?:主卫|客卫|主卧|次卧|南卧|北卧|客厅|玄关|餐厅|厨房|洗漱区|干区|阳台)/.test(raw)) {
    return raw
  }
  return `${room} · ${raw}`
}

function groupByRoom<T extends {room: string}>(items: T[]): {group: string, options: T[]}[] {
  const byGroup = new Map<string, T[]>()
  for (const [, name] of props.rooms) {
    const label = shortRoom(name)
    if (label && label !== '全屋' && !byGroup.has(label)) byGroup.set(label, [])
  }
  for (const item of items) {
    const g = item.room || '其他区域'
    if (!byGroup.has(g)) byGroup.set(g, [])
    byGroup.get(g)!.push(item)
  }
  const out: {group: string, options: T[]}[] = []
  for (const [group, options] of byGroup) {
    if (options.length) out.push({group, options})
  }
  return out
}

const entityNameMap = computed(() => {
  const map = new Map<string, string>()
  for (const c of safeCards.value) {
    const room = roomLabelOf(c)
    for (const item of c.items) {
      if (item.light) map.set(item.id, qualifiedLampName(c, item as LightItem))
      else map.set(item.id, c.name.startsWith(room) ? c.name : `${room} · ${c.name}`)
    }
  }
  for (const acc of electricityAccounts.value) {
    const balId = acc.entityIds.find(id => id.endsWith('_balance'))
    if (balId) map.set(balId, `${acc.shortName}电费余额`)
  }
  return map
})

function lookupEntityName(id: string): string {
  return entityNameMap.value.get(id) ?? id.split('.').slice(1).join('.')
}

interface LightTargetOption {
  key: string
  room: string
  label: string
  entityIds: string[]
  dimmable: boolean
}

const lightTargetGroups = computed<{group: string, options: LightTargetOption[]}[]>(() => {
  const allIds: string[] = []
  let anyDim = false
  const byRoom = new Map<string, {roomKey: string, room: string, ids: string[], dimmable: boolean, items: LightTargetOption[]}>()

  for (const c of safeCards.value) {
    if (!c.hasLamp) continue
    const lamps = c.items.filter((i): i is LightItem => !!i.light)
    if (!lamps.length) continue
    const room = roomLabelOf(c)
    let rg = byRoom.get(room)
    if (!rg) {
      rg = {roomKey: c.roomKey, room, ids: [], dimmable: false, items: []}
      byRoom.set(room, rg)
    }
    for (const l of lamps) {
      allIds.push(l.id)
      rg.ids.push(l.id)
      if (l.light.dimmable) { anyDim = true; rg.dimmable = true }
      rg.items.push({
        key: `one:${l.id}`,
        room,
        label: qualifiedLampName(c, l),
        entityIds: [l.id],
        dimmable: l.light.dimmable
      })
    }
  }

  const groups: {group: string, options: LightTargetOption[]}[] = []
  if (allIds.length) {
    groups.push({
      group: '全屋',
      options: [{key: 'all', room: '全屋', label: '全屋灯光', entityIds: allIds, dimmable: anyDim}]
    })
  }
  const orderedRooms: string[] = []
  for (const [, name] of props.rooms) {
    const r = shortRoom(name)
    if (r && r !== '全屋' && byRoom.has(r) && !orderedRooms.includes(r)) orderedRooms.push(r)
  }
  for (const r of byRoom.keys()) {
    if (!orderedRooms.includes(r)) orderedRooms.push(r)
  }
  for (const room of orderedRooms) {
    const rg = byRoom.get(room)!
    const options: LightTargetOption[] = []
    if (rg.ids.length > 1) {
      options.push({
        key: `room:${rg.roomKey}`,
        room,
        label: `${room}全部灯光`,
        entityIds: rg.ids,
        dimmable: rg.dimmable
      })
    }
    options.push(...rg.items)
    groups.push({group: room, options})
  }
  return groups
})

const lightTargetOptions = computed<LightTargetOption[]>(() =>
  lightTargetGroups.value.flatMap(g => g.options)
)

interface SwitchTargetOption {
  key: string
  room: string
  label: string
  entityIds: string[]
}

const switchTargetGroups = computed<{group: string, options: SwitchTargetOption[]}[]>(() => {
  const singles: SwitchTargetOption[] = []
  const plugIds: string[] = []
  for (const c of safeCards.value) {
    const room = roomLabelOf(c)
    if (c.isPlug && c.plug) {
      plugIds.push(c.plug.id)
      singles.push({key: c.plug.id, room, label: `${room} · ${c.name}`, entityIds: [c.plug.id]})
    }
    for (const r of c.rockers) {
      if (r.toggle && r.rocker?.mode !== '无线开关') {
        const title = r.rocker?.title || r.rocker?.label || r.name
        singles.push({key: r.id, room, label: `${room} · ${title}`, entityIds: [r.id]})
      }
    }
  }
  const groups: {group: string, options: SwitchTargetOption[]}[] = []
  if (plugIds.length > 1) {
    groups.push({
      group: '全屋',
      options: [{key: 'all_plugs', room: '全屋', label: '全部智能插座', entityIds: plugIds}]
    })
  }
  groups.push(...groupByRoom(singles))
  return groups
})

const switchTargetOptions = computed<SwitchTargetOption[]>(() =>
  switchTargetGroups.value.flatMap(g => g.options)
)

const vacuumOptions = computed(() =>
  safeCards.value
    .filter(c => c.isVacuum)
    .flatMap(c => {
      const v = c.items.find(i => !!i.vacuum)
      return v ? [{id: v.id, label: c.name}] : []
    })
)

interface ApplianceActionOption {
  key: string
  room: string
  label: string
  domain: string
  entityId: string
  actions: {service: string, data?: Record<string, unknown>, summary: string}[]
}

const applianceOptions = computed<ApplianceActionOption[]>(() => {
  const out: ApplianceActionOption[] = []
  for (const c of safeCards.value) {
    if (c.isLamp || c.isPlug || c.isVacuum || c.rockers.length || c.isWirelessSwitch || c.presence) continue
    const room = roomLabelOf(c)
    const label = `${room} · ${c.name}`
    const cli = c.items.find(i => !!i.climate)
    if (cli?.climate) {
      const acts: ApplianceActionOption['actions'] = [
        {service: 'turn_off', summary: '关闭'}
      ]
      for (const p of cli.climate.presetModes.slice(0, 6)) {
        acts.unshift({service: 'set_preset_mode', data: {preset_mode: p}, summary: p})
      }
      if (!cli.climate.presetModes.length) {
        if (cli.climate.canTurnOn) acts.unshift({service: 'turn_on', summary: '开启'})
        for (const m of cli.climate.hvacModes.filter(x => x !== 'off').slice(0, 4)) {
          const zh: Record<string, string> = {heat: '暖风/制热', cool: '制冷', fan_only: '换气/送风', dry: '除湿', auto: '自动'}
          acts.push({service: 'set_hvac_mode', data: {hvac_mode: m}, summary: zh[m] || m})
        }
      }
      out.push({key: cli.id, room, label, domain: 'climate', entityId: cli.id, actions: acts})
      continue
    }
    const hum = c.items.find(i => !!i.humidifier)
    if (hum?.humidifier) {
      out.push({
        key: hum.id, room, label, domain: 'humidifier', entityId: hum.id,
        actions: [
          {service: 'turn_on', summary: '开启'},
          {service: 'turn_off', summary: '关闭'},
          {service: 'set_humidity', data: {humidity: 50}, summary: '目标湿度 50%'},
          {service: 'set_humidity', data: {humidity: 55}, summary: '目标湿度 55%'}
        ]
      })
      continue
    }
    const fan = c.items.find(i => !!i.fan)
    if (fan?.fan) {
      const acts: ApplianceActionOption['actions'] = [
        {service: 'turn_on', summary: '开启'},
        {service: 'turn_off', summary: '关闭'}
      ]
      for (const p of fan.fan.presetModes.slice(0, 4)) {
        acts.push({service: 'set_preset_mode', data: {preset_mode: p}, summary: p})
      }
      out.push({key: fan.id, room, label, domain: 'fan', entityId: fan.id, actions: acts})
      continue
    }
    const wh = c.items.find(i => !!i.waterHeater)
    if (wh?.waterHeater) {
      out.push({
        key: wh.id, room, label, domain: 'water_heater', entityId: wh.id,
        actions: [
          {service: 'turn_on', summary: '开启加热'},
          {service: 'turn_off', summary: '关闭'},
          {service: 'set_temperature', data: {temperature: 55}, summary: '水温 55°C'},
          {service: 'set_temperature', data: {temperature: 65}, summary: '水温 65°C'}
        ]
      })
      continue
    }
    const cov = c.items.find(i => !!i.cover)
    if (cov?.cover) {
      out.push({
        key: cov.id, room, label, domain: 'cover', entityId: cov.id,
        actions: [
          {service: 'open_cover', summary: '打开'},
          {service: 'close_cover', summary: '关闭'},
          {service: 'stop_cover', summary: '停止'}
        ]
      })
      continue
    }
    const mp = c.items.find(i => !!i.media)
    if (mp?.media) {
      out.push({
        key: mp.id, room, label, domain: 'media_player', entityId: mp.id,
        actions: [
          {service: 'turn_on', summary: '开启'},
          {service: 'turn_off', summary: '关闭'},
          {service: 'media_pause', summary: '暂停播放'}
        ]
      })
      continue
    }
    const sw = c.items.find(i => i.id.startsWith('switch.') && i.toggle && (i.priority ?? 0) >= 5)
    if (sw) {
      out.push({
        key: sw.id, room, label, domain: 'switch', entityId: sw.id,
        actions: [{service: 'turn_on', summary: '开启'}, {service: 'turn_off', summary: '关闭'}]
      })
    }
  }
  return out
})

const applianceGroups = computed(() => groupByRoom(applianceOptions.value))

const presenceSensorOptions = computed(() => {
  const list = safeCards.value.filter(c => !!c.presence)
  return list.flatMap(c => {
    const bin = c.items.find(i => i.presence) ?? c.items.find(i => i.id.startsWith('binary_sensor.') && /有人|无人|存在|presence|occupancy/i.test(i.id + ' ' + i.name))
      ?? c.items.find(i => i.id.startsWith('binary_sensor.'))
    if (!bin) return []
    const shared = list.some(other => other !== c && other.roomKey === c.roomKey)
    const room = roomLabelOf(c)
    const base = shared ? (c.name.replace(/人在传感器$/, '').trim() || c.name) : room
    return [{id: bin.id, room, label: base.endsWith('人在传感器') ? base : `${base}人在传感器`}]
  })
})

// 用实际灯光实体集合判断作用范围，避免把「餐厅全部灯」显示成全屋。
const lampTargets = computed(() => {
  const names = new Map<string, string>()
  for (const option of lightTargetOptions.value) {
    const key = sortedIdKey(option.entityIds)
    if (option.key === 'all') names.set(key, '全屋所有灯')
    else if (option.key.startsWith('room:')) names.set(key, option.room + '全部灯')
    else names.set(key, option.label)
  }
  return names
})

function presenceSummary(rule: SmartAutomationDraft) {
  const t = rule.triggers[0]
  if (t?.type !== 'presence') return rule.name
  if(rule.slots?.length) return (t.occupied?'有人':'无人')+' · 分时动作（'+rule.slots.length+' 段）'
  const when = (t.occupied ? '有人' : '无人') + (t.forMinutes ? t.forMinutes + ' 分钟后' : '')
  // 旧配置会将同一组灯拆为 light 和 switch 两个服务。
  const first = rule.actions[0]
  const combined = first && (first.type === 'light' || first.type === 'switch') && rule.actions.length > 1 &&
    rule.actions.every(a => (a.type === 'light' || a.type === 'switch') && a.state === first.state &&
      (a.type === 'switch' || a.brightnessPct === undefined) && a.entityIds.every(id => lampTargets.value.has(id)))
  const steps: SmartAction[] = combined
    ? [{type: 'light', label: '', state: first.state, entityIds: rule.actions.flatMap(a => 'entityIds' in a ? a.entityIds : [])}]
    : rule.actions
  const actions = steps.map(a => {
    if (a.type === 'light' || a.type === 'switch') {
      const targets = lampTargets.value
      const lamps = targets.get(sortedIdKey(a.entityIds))
      if (lamps || a.type === 'light') {
        const name = lamps ?? a.entityIds.map(id => targets.get(id) ?? lookupEntityName(id)).join('、')
        const brightness = a.type === 'light' && a.brightnessPct ? '（' + a.brightnessPct + '%）' : ''
        return (a.state === 'on' ? '开' : '关') + name + brightness
      }
      return (a.state === 'on' ? '打开' : '关闭') + a.entityIds.map(lookupEntityName).join('、')
    }
    return a.type === 'notify' ? '发送手机提醒' : describeAction(a)
  })
  return actions.length ? when + ' · ' + actions.join('，') : rule.name
}

function ruleWindowLabel(w: SmartConditionWindow) {
  const time = w.mode === 'lux' ? '低于 ' + w.lux?.below + ' lx' : w.mode === 'night' ? '仅夜间'
    : w.mode === 'custom' ? w.after + '–' + w.before : '全天'
  const weekdays = ALL_WEEKDAYS.filter(day => w.weekdays.includes(day.key))
  return time + (weekdays.length && weekdays.length < 7 ? ' · ' + weekdays.map(d => d.label).join('、') : '')
}

const displayGroups = computed(() => autoGroups.value.map(group => {
  type Row = {auto: HaAutomation, summary?: string, window?: string, occupied?: boolean}
  const sections = new Map<string, {title: string, rows: Row[]}>()
  for (const auto of group.items) {
    const rule = presenceRule(auto)
    const t = rule?.triggers[0]
    const sensor = t?.type === 'presence' ? presenceSensorOptions.value.find(s => s.id === t.entityId) : undefined
    const key = sensor?.id ?? ''
    const section = sections.get(key) ?? {title: sensor?.label ?? '', rows: [] as Row[]}
    section.rows.push(rule && sensor && t?.type === 'presence'
      ? {auto, summary: presenceSummary(rule), window: ruleWindowLabel(rule.window), occupied: t.occupied}
      : {auto})
    sections.set(key, section)
  }
  for (const section of sections.values()) {
    if (section.title) section.rows.sort((a,b) => Number(b.occupied) - Number(a.occupied))
    else if (sections.size > 1) section.title = '其他规则'
  }
  return {...group, sections: [...sections].map(([id, section]) => ({id, ...section}))}
}))

interface NumericSensorOption {
  id: string
  label: string
  unit: string
  defaultDir: 'above' | 'below'
  defaultVal: number
}

const numericSensorOptions = computed<NumericSensorOption[]>(() => {
  const out: NumericSensorOption[] = []
  for (const acc of electricityAccounts.value) {
    const balId = acc.entityIds.find(id => id.endsWith('_balance'))
    if (balId) {
      out.push({id: balId, label: `${acc.shortName}电费余额`, unit: '元', defaultDir: 'below', defaultVal: 30})
    }
  }
  for (const c of safeCards.value) {
    if (c.isLamp || c.isPlug || c.isVacuum || c.rockers.length) continue
    for (const item of c.items) {
      if (!item.id.startsWith('sensor.')) continue
      if (item.deviceClass === 'humidity' || /湿度/.test(item.name)) {
        if (/目标|设定/.test(item.name)) continue
        out.push({id: item.id, label: `${c.room}湿度`, unit: '%', defaultDir: 'below', defaultVal: 35})
        break
      }
    }
    for (const item of c.items) {
      if (!item.id.startsWith('sensor.')) continue
      if (item.deviceClass === 'temperature' && !/目标|设定|冷藏|冷冻|水温|室外/.test(item.name)) {
        out.push({id: item.id, label: `${c.room}温度`, unit: '°C', defaultDir: 'above', defaultVal: 26})
        break
      }
    }
  }
  for(const s of sensors.value) out.push({id:s.id,label:lookupEntityName(s.id)+'照度',unit:'lx',defaultDir:'below',defaultVal:50})
  return out
})

interface StateDeviceOption {
  id: string
  room: string
  label: string
  kind: 'vacuum' | 'switch'
}

const stateDeviceGroups = computed<{group: string, options: StateDeviceOption[]}[]>(() => {
  const groups: {group: string, options: StateDeviceOption[]}[] = []
  if (vacuumOptions.value.length) {
    groups.push({
      group: '扫地机器人',
      options: vacuumOptions.value.map(v => ({id: v.id, room: '扫地机器人', label: `${v.label}（扫地机）`, kind: 'vacuum'}))
    })
  }
  const byRoomItems: StateDeviceOption[] = []
  for (const l of lightTargetOptions.value) {
    if (l.entityIds.length === 1) {
      byRoomItems.push({id: l.entityIds[0]!, room: l.room, label: l.label, kind: 'switch'})
    }
  }
  for (const s of switchTargetOptions.value) {
    if (s.entityIds.length === 1) {
      byRoomItems.push({id: s.entityIds[0]!, room: s.room, label: s.label, kind: 'switch'})
    }
  }
  groups.push(...groupByRoom(byRoomItems))
  return groups
})

const stateDeviceOptions = computed<StateDeviceOption[]>(() =>
  stateDeviceGroups.value.flatMap(g => g.options)
)

const selectedTrigDevice = computed(() => stateDeviceOptions.value.find(d => d.id === trigDevId.value))

// ── Visual Editor Sheet State ──
const editorOpen = ref(false)
const editorKind = ref<'script' | 'automation'>('script')
const editorLoading = ref(false)
const editorSaving = ref(false)
const editorError = ref('')
const editorUnsupported = ref(false)
const editorNotes = ref<string[]>([])
const confirmDelete = ref(false)

const editSlug = ref<string | undefined>()
const editConfigId = ref<string | undefined>()
const editEntityId = ref<string | undefined>()
const editName = ref('')
const editTriggers = ref<SmartTrigger[]>([])
const editWindow = ref<SmartConditionWindow>(defaultConditionWindow())
const editActions = ref<SmartAction[]>([])
const matchAll = ref(false)
const recover = ref(true)
const slots = ref<Slot[]>([])
const selectedSlot = ref(-1)
const activeActions = computed(()=>slots.value[selectedSlot.value]?.actions ?? editActions.value)
const pauseUntil = ref<number>()
const pauseMinutes = ref<number>(60)
const savedPause=ref<number>()
let originalSource=''
let initialSettings=''
function withoutPause(d:SmartAutomationDraft) {
  return JSON.stringify({...d,pauseUntil:undefined})
}
const resumeAt = ref('')
const nowSeconds = ref(Math.floor(Date.now()/1000))
const tick = window.setInterval(()=>{nowSeconds.value=Math.floor(Date.now()/1000)},10000)
onBeforeUnmount(()=>window.clearInterval(tick))
const fmtPause=(until?:number)=>until && until>nowSeconds.value?'暂停至 '+new Date(until*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):''
function applyPause(absolute:boolean){
  const until=absolute?Math.floor(Date.parse(resumeAt.value)/1000):Math.ceil(Date.now()/1000)+pauseMinutes.value*60
  if(!Number.isSafeInteger(until)||until<=Date.now()/1000 || (!absolute && !Number.isInteger(pauseMinutes.value))){
    editorError.value='请填写正整数分钟或未来的恢复时间'
    return
  }
  editorError.value=''
  pauseUntil.value=until
}
function selectSlot(index:number) {
  if(addingAction.value) {editorError.value='请先确认或收起当前动作';return}
  selectedSlot.value=index
}
function addSlot(){
  useDefaultMode=false
  slots.value.push({after:'',before:'',actions:[]})
  selectedSlot.value=slots.value.length-1
}
function removeSlot(){
  if(selectedSlot.value<0) return
  slots.value.splice(selectedSlot.value,1)
  selectedSlot.value=-1
}
function loadOptions(d:RuleOptions){
  matchAll.value=!!d.matchAll
  recover.value=d.recover??true
  pauseUntil.value=d.pauseUntil
  slots.value=d.slots??[]
  selectedSlot.value=-1
}

let useDefaultMode = false
const sensors = computed(() => lightSensors(safeCards.value))
const luxSource = computed(() => sensors.value.find(s => s.id === editWindow.value.lux?.id))
const copying = ref(false)
const paired = ref(false)
const pairMinutes = ref(3)
const warnings = ref<string[]>([])
const decisions = ref<RuleDecision[]>([])
const checkedDraft = ref('')
const editDescription = ref('')
const draft = computed<SmartAutomationDraft>(() => ({
  configId: editConfigId.value, entityId: editEntityId.value, description: editDescription.value,
  matchAll: matchAll.value && editTriggers.value.length>1, recover:recover.value,
  slots:slots.value, pauseUntil:pauseUntil.value,
  name: editName.value, triggers: editTriggers.value, actions: editActions.value, window: editWindow.value
}))
const pairing = computed(() => !slots.value.length && !editEntityId.value && editorKind.value === 'automation'
  ? presenceLight(editTriggers.value, editActions.value) : undefined)
const companion = computed<SmartAutomationDraft | undefined>(() => {
  const pair = pairing.value
  if (!paired.value || !pair) return
  const {t, a} = pair
  const occupied = !t.occupied
  const triggers = [{...t, occupied, forMinutes: occupied ? 0 : pairMinutes.value}]
  const actions: SmartAction[] = [{...a, state: occupied ? 'on' : 'off', brightnessPct: undefined}]
  const window = defaultConditionWindow()
  window.weekdays = [...editWindow.value.weekdays]
  suggestLightWindow(window, triggers, actions, sensors.value)
  return {recover:recover.value, pauseUntil:pauseUntil.value,name: t.label.replace(/人在传感器$/, '') + (occupied ? '有人开灯' : '无人关灯'), triggers, actions, window}
})
const draftKey = computed(() => JSON.stringify([draft.value, companion.value]))
watch(draftKey, () => { checkedDraft.value = '' })
const confirmConflict = computed(() => (warnings.value.length > 0 || decisions.value.length > 0) && checkedDraft.value === draftKey.value)
const saveLabel = computed(() => {
  if (editorSaving.value) return '处理中…'
  if (!confirmConflict.value) return companion.value ? '保存两条' : '保存'
  if (decisions.value.some(d => !d.choice)) return '请先选择'
  if (decisions.value.some(d => d.choice.startsWith('automation.'))) return '确认覆盖'
  if (decisions.value.filter(d => d.choice === 'skip').length === (companion.value ? 2 : 1)) return '保留原规则'
  return decisions.value.length ? '确认保存' : '仍然保存'
})

function copyRule() {
  const copy = JSON.parse(JSON.stringify(draft.value)) as SmartAutomationDraft
  openNewAutomation({...copy, pauseUntil:undefined, name: (copy.name.slice(0, 27) + ' · 副本'), useDefaultMode: false})
  copying.value = true
  editDescription.value = copy.description ?? ''
}

function changeCopyRoom(event: Event) {
  const select = event.target as HTMLSelectElement
  const sensor = presenceSensorOptions.value.find(s => s.id === select.value)
  const target = lightTargetGroups.value.find(g => g.group === sensor?.room && g.group !== '全屋')?.options[0]
  const pair = pairing.value
  select.value = ''
  if (!sensor || !pair || !target) return
  closeActionAdder()
  closeTriggerAdder()
  editTriggers.value = [{...pair.t, entityId: sensor.id, label: sensor.label}]
  editActions.value = [{...pair.a, label: target.label, entityIds: target.entityIds,
    brightnessPct: target.dimmable ? pair.a.brightnessPct : undefined}]
  editName.value = sensor.label.replace(/人在传感器$/, '') + (pair.t.occupied ? '有人开灯' : '无人关灯')
  if (editWindow.value.mode === 'lux') syncLuxSource()
}

function syncLuxSource() {
  const t = editTriggers.value[0]
  const options = t?.type === 'presence' ? sensors.value.filter(s => s.occupancy === t.entityId) : []
  const sensor = options.length === 1 ? options[0] : undefined
  editWindow.value.lux = {id: sensor?.id ?? '', below: editWindow.value.lux?.below ?? 50}
}


function selectWindowMode(mode: SmartConditionWindow['mode']) {
  useDefaultMode = false
  if (mode === 'lux' && !editWindow.value.lux) syncLuxSource()
  editWindow.value.mode = mode
}

function updateDefaultMode() {
  if (useDefaultMode && editorKind.value === 'automation' && !editEntityId.value && !editConfigId.value) {
    suggestLightWindow(editWindow.value, editTriggers.value, editActions.value, sensors.value)
  }
}

// Inline Trigger Adder / Editor State
const addingTrigger = ref(false)
const editingTriggerIdx = ref<number | null>(null)
const trigTab = ref<'time' | 'sun' | 'presence' | 'numeric' | 'device'>('time')
const trigTime = ref('22:30')
const trigSunEvent = ref<'sunrise' | 'sunset'>('sunset')
const trigSunOffset = ref(0)
const trigPresenceId = ref('')
const trigPresenceOccupied = ref(true)
const trigPresenceFor = ref(0)
const trigNumId = ref('')
const trigNumDir = ref<'above' | 'below'>('below')
const trigNumVal = ref(35)
const trigDevId = ref('')
const trigDevState = ref<DeviceTriggerState>('on')
const trigDevFor = ref(0)

// Inline Action Adder / Editor State
const addingAction = ref(false)
const editingActionIdx = ref<number | null>(null)
const actTab = ref<'light' | 'switch' | 'vacuum' | 'appliance' | 'notify' | 'delay'>('light')
const actLightKey = ref('')
const actLightState = ref<'on' | 'off'>('off')
const actLightUseBright = ref(false)
const actLightBright = ref(60)
const actSwitchKey = ref('')
const actSwitchState = ref<'on' | 'off'>('off')
const actVacuumId = ref('')
const actVacuumCmd = ref<'start' | 'return' | 'pause' | 'stop'>('start')
const actAppKey = ref('')
const actAppIdx = ref(0)
const actNotifyTitle = ref('栖光提醒')
const actNotifyBody = ref('')
const actDelaySec = ref(60)

const notifyQuickTemplates = [
  {label: '门口有人', title: '玄关提醒', body: '玄关检测到有人活动'},
  {label: '小科启动扫地', title: '扫地机提醒', body: '小科已开始清扫'},
  {label: '电费余额低', title: '电费提醒', body: '家庭电费余额偏低，请及时充值'}
]

const isEditingExisting = computed(() =>
  editorKind.value === 'script' ? !!editSlug.value : !!editConfigId.value
)

function resetEditorState() {
  originalSource=''
  initialSettings=''
  savedPause.value=undefined
  loadOptions({})
  resumeAt.value=''
  pauseMinutes.value=60
  editDescription.value = ''
  useDefaultMode = false
  copying.value = false
  paired.value = false
  pairMinutes.value = 3
  warnings.value = []
  decisions.value = []
  checkedDraft.value = ''
  editorError.value = ''
  editorUnsupported.value = false
  editorNotes.value = []
  confirmDelete.value = false
  addingTrigger.value = false
  editingTriggerIdx.value = null
  addingAction.value = false
  editingActionIdx.value = null
}

function openNewScript(preset?: {name: string, actions: SmartAction[]}) {
  resetEditorState()
  editorKind.value = 'script'
  editSlug.value = undefined
  editConfigId.value = undefined
  editEntityId.value = undefined
  editName.value = preset?.name ?? ''
  editTriggers.value = []
  editWindow.value = defaultConditionWindow()
  editActions.value = preset ? [...preset.actions] : []
  editorOpen.value = true
}

function openNewAutomation(preset?: RuleOptions & {name: string, triggers: SmartTrigger[], window?: SmartConditionWindow, actions: SmartAction[], useDefaultMode: boolean}) {
  resetEditorState()
  editorKind.value = 'automation'
  editSlug.value = undefined
  editConfigId.value = undefined
  editEntityId.value = undefined
  editName.value = preset?.name ?? ''
  loadOptions(preset??{})
  editTriggers.value = preset ? [...preset.triggers] : []
  useDefaultMode = preset?.useDefaultMode ?? true
  editWindow.value = preset?.window ? {...preset.window} : defaultConditionWindow(preset?.actions)
  editActions.value = preset ? [...preset.actions] : []
  editorOpen.value = true
}

function openPendingDraft(pending: PendingSmartDraft) {
  if (pending.kind === 'script') {
    openNewScript({name: pending.draft.name, actions: pending.draft.actions})
  } else {
    openNewAutomation({
      ...JSON.parse(JSON.stringify(pending.draft)),
      useDefaultMode: pending.useDefaultMode
    })
  }
  if (pending.kind === 'automation' && pending.pairMinutes !== undefined) {
    pairMinutes.value = pending.pairMinutes
    paired.value = true
  }
  if (pending.notes.length) {
    editorError.value = `部分内容未自动匹配：${pending.notes.join('；')}，可在下方补选。`
  }
}

const homeReply = ref<VoiceReply>()
watch(() => props.incomingDraft, pending => {
  if (!pending) return
  const drafts = props.incomingChoices
  homeReply.value = drafts && drafts.length > 1
    ? {text:'已生成多条草稿，请逐条核对后保存。', tone:'info', drafts}
    : undefined
  openPendingDraft(pending)
  emit('draftConsumed')
}, {immediate: true})

// ── Inline AI Voice Rule Creator ──
const aiParsing = ref(false)
const aiListening = ref(false)
const aiHolding = ref(false)
const aiCancelling = ref(false)
const aiStopping = ref(false)
const aiTranscript = ref('')
const aiError = ref('')
const aiVoiceLevel = ref(0)
const aiVoiceBars = ref<number[]>([0, 0, 0, 0, 0])
let aiSession: SpeechSession | null = null
let aiTailTimer: number | undefined
let aiAborted = false
let aiPointerId: number | null = null
let aiPressStart = 0
let aiPressY = 0
let aiTapStopping = false

const aiVoiceExamples = [
  '玄关有人开灯，无人三分钟关灯',
  '门口有人时给我发手机提醒',
  '小科开始扫地时通知我',
  '每天晚上十一点半自动关全屋灯',
  '电费余额低于30元给我发提醒'
]

const canUseAiVoice = computed(() => hasNativeSpeech() || hasWebSpeech())

const aiBarLabel = computed(() => {
  if (!props.online) return '中枢未连接'
  if (aiParsing.value) return 'AI 正在生成规则…'
  if (aiStopping.value) return '识别中…'
  if (aiCancelling.value) return '松开取消'
  if (aiHolding.value && aiListening.value) return '松开生成 · 上滑取消'
  if (aiListening.value) return '正在聆听 · 轻点生成'
  return '按住或轻点说出规则'
})

function clearAiTail() {
  if (aiTailTimer !== undefined) {
    window.clearTimeout(aiTailTimer)
    aiTailTimer = undefined
  }
}

function cancelAiVoice() {
  clearAiTail()
  aiHolding.value = false
  aiCancelling.value = false
  aiStopping.value = false
  aiPointerId = null
  aiTapStopping = false
  if (aiSession) {
    aiAborted = true
    const cur = aiSession
    aiSession = null
    cur.cancel()
  }
  aiListening.value = false
  aiTranscript.value = ''
  aiVoiceLevel.value = 0
  aiVoiceBars.value = [0, 0, 0, 0, 0]
}

function finishAiVoice(withTail = false) {
  aiHolding.value = false
  aiCancelling.value = false
  clearAiTail()
  if (!aiSession) return
  aiStopping.value = true
  const target = aiSession
  if (withTail) {
    aiTailTimer = window.setTimeout(() => {
      aiTailTimer = undefined
      if (aiSession === target) target.stop()
    }, 220)
  } else {
    target.stop()
  }
}

async function submitAiVoiceText(raw: string) {
  const spoken = raw.trim()
  if (!spoken || aiParsing.value) return
  cancelAiVoice()
  aiError.value = ''
  aiTranscript.value = spoken
  aiParsing.value = true
  try {
    const reply = await voiceHomeRequest(spoken, props.cards, props.rooms, homeReply.value?.context?.pendingPair)
    homeReply.value = reply
    if (reply) {
      if (reply.smartDraft) openPendingDraft(reply.smartDraft)
      return
    }
    const res = await parseSmartVoiceDraft(spoken, props.cards, props.rooms, true)
    if (res.draft) {
      aiTranscript.value = ''
      openPendingDraft(res.draft)
    } else {
      aiError.value = res.error || '未能解析出规则，请换个说法再试。'
    }
  } finally {
    aiParsing.value = false
  }
}

function startAiVoice(): boolean {
  if (!hasNativeSpeech() && !hasWebSpeech()) {
    aiError.value = '当前环境暂不支持语音识别，可轻点下方示例体验，或在「随手开」中使用语音。'
    return false
  }
  aiError.value = ''
  aiTranscript.value = ''
  aiAborted = false
  let finalTxt = ''
  let latestTxt = ''
  try {
    const active = startSpeechSession({
      onVolume(level, bars) {
        aiVoiceLevel.value = level
        aiVoiceBars.value = bars
      },
      onPartial(text) {
        latestTxt = text.trim()
        aiTranscript.value = latestTxt
      },
      onFinal(text) {
        const c = text.trim()
        if (!c) return
        finalTxt = c
        latestTxt = c
        aiTranscript.value = c
      },
      onError(code, msg) {
        aiStopping.value = false
        if (aiAborted || code === 'aborted') {
          aiListening.value = false
          aiHolding.value = false
          aiCancelling.value = false
          if (aiSession === active) aiSession = null
          return
        }
        aiError.value = code === 'no-speech' ? '未检测到语音，请再试一次。'
          : (code === 'not-allowed' || code === 'service-not-allowed') ? '未获得麦克风权限，请先允许使用麦克风。'
            : code === 'network' ? (msg || getSpeechEngineInfo().networkHint)
              : (msg || '语音识别暂不可用，请重试或在随手开中使用。')
        aiListening.value = false
        aiHolding.value = false
        aiCancelling.value = false
        if (aiSession === active) aiSession = null
      },
      onEnd() {
        const aborted = aiAborted || aiCancelling.value
        const spoken = (finalTxt || latestTxt).trim()
        aiAborted = false
        aiStopping.value = false
        aiListening.value = false
        aiHolding.value = false
        aiCancelling.value = false
        if (aiSession === active) aiSession = null
        if (!aborted && spoken) void submitAiVoiceText(spoken)
      }
    }, 'zh-CN')
    aiSession = active
    aiListening.value = true
    return true
  } catch {
    aiError.value = '无法启动语音识别，请确认麦克风权限。'
    return false
  }
}

function onAiBarDown(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !props.online || aiParsing.value) return
  event.preventDefault()
  const el = event.currentTarget as HTMLElement | null
  try { el?.setPointerCapture(event.pointerId) } catch {}
  aiPointerId = event.pointerId
  aiPressStart = Date.now()
  aiPressY = event.clientY
  aiCancelling.value = false
  if (aiListening.value) {
    aiTapStopping = true
    return
  }
  aiTapStopping = false
  aiHolding.value = true
  if (!startAiVoice()) {
    aiHolding.value = false
    aiPointerId = null
  }
}

function onAiBarMove(event: PointerEvent) {
  if (aiPointerId !== event.pointerId || !aiHolding.value || !aiListening.value) return
  if (Date.now() - aiPressStart < 180) return
  aiCancelling.value = aiPressY - event.clientY > 48
}

function onAiBarUp(event: PointerEvent) {
  if (aiPointerId !== event.pointerId) return
  aiPointerId = null
  if (aiTapStopping) {
    aiTapStopping = false
    finishAiVoice()
    return
  }
  if (!aiHolding.value) return
  const elapsed = Date.now() - aiPressStart
  const shouldCancel = aiCancelling.value
  aiHolding.value = false
  aiCancelling.value = false
  if (shouldCancel) cancelAiVoice()
  else if (elapsed >= 420) finishAiVoice(true)
}

function onAiBarCancel(event: PointerEvent) {
  if (aiPointerId !== event.pointerId) return
  aiPointerId = null
  aiTapStopping = false
  if (aiCancelling.value) cancelAiVoice()
  aiHolding.value = false
  aiCancelling.value = false
}

onBeforeUnmount(cancelAiVoice)

async function openEditScript(tile: SceneTile) {
  if (!tile.slug) return
  resetEditorState()
  editorKind.value = 'script'
  editSlug.value = tile.slug
  editEntityId.value = tile.id
  editName.value = tile.name
  editActions.value = []
  editorLoading.value = true
  editorOpen.value = true
  try {
    const res = await loadHaScript(tile.slug, tile.name, lookupEntityName)
    editName.value = res.draft.name
    editActions.value = res.draft.actions
    editorUnsupported.value = res.unsupported
    editorNotes.value = res.notes
  } catch (err) {
    editorError.value = err instanceof Error ? err.message : '读取场景配置失败'
  } finally {
    editorLoading.value = false
  }
}

async function openEditAutomation(auto: HaAutomation) {
  resetEditorState()
  editorKind.value = 'automation'
  editConfigId.value = auto.configId || undefined
  editEntityId.value = auto.id
  editName.value = auto.name
  editTriggers.value = []
  editWindow.value = defaultConditionWindow()
  editActions.value = []
  editorLoading.value = true
  editorOpen.value = true
  try {
    const res = await loadHaAutomation(auto.id, auto.configId, auto.name, lookupEntityName)
    if (editEntityId.value !== auto.id) return
    editDescription.value = res.draft.description ?? ''
    editConfigId.value = res.draft.configId || auto.configId
    editName.value = res.draft.name
    originalSource=res.source??''
    savedPause.value=res.draft.pauseUntil
    loadOptions(res.draft)
    editTriggers.value = res.draft.triggers
    editWindow.value = res.draft.window
    editActions.value = res.draft.actions.map(a => {
      if (a.type !== 'switch' || !a.entityIds.every(id => safeCards.value.some(c => c.items.some(i => i.id === id && i.light)))) return a
      return {...a, type: 'light' as const}
    })
    initialSettings=withoutPause(draft.value)
    editorUnsupported.value = res.unsupported
    editorNotes.value = res.notes
  } catch (err) {
    editorUnsupported.value = true
    editorError.value = err instanceof Error ? err.message : '读取自动化配置失败'
  } finally {
    editorLoading.value = false
  }
}

function initTriggerDefaults() {
  if (!trigPresenceId.value && presenceSensorOptions.value.length) trigPresenceId.value = presenceSensorOptions.value[0]!.id
  if (!trigNumId.value && numericSensorOptions.value.length) {
    const first = numericSensorOptions.value[0]!
    trigNumId.value = first.id
    trigNumDir.value = first.defaultDir
    trigNumVal.value = first.defaultVal
  }
  if (!trigDevId.value && stateDeviceOptions.value.length) {
    trigDevId.value = stateDeviceOptions.value[0]!.id
    trigDevState.value = stateDeviceOptions.value[0]!.kind === 'vacuum' ? 'cleaning' : 'on'
  }
}

function openTriggerAdder() {
  editingTriggerIdx.value = null
  addingTrigger.value = true
  addingAction.value = false
  editingActionIdx.value = null
  initTriggerDefaults()
}

function closeTriggerAdder() {
  addingTrigger.value = false
  editingTriggerIdx.value = null
}

function openEditTrigger(idx: number) {
  if (editorUnsupported.value) return
  if (addingTrigger.value && editingTriggerIdx.value === idx) {
    closeTriggerAdder()
    return
  }
  const t = editTriggers.value[idx]
  if (!t) return
  initTriggerDefaults()
  editingTriggerIdx.value = idx
  addingTrigger.value = true
  addingAction.value = false
  editingActionIdx.value = null
  if (t.type === 'time') {
    trigTab.value = 'time'
    trigTime.value = t.at
  } else if (t.type === 'sun') {
    trigTab.value = 'sun'
    trigSunEvent.value = t.event
    trigSunOffset.value = t.offsetMinutes
  } else if (t.type === 'presence') {
    trigTab.value = 'presence'
    if (presenceSensorOptions.value.some(p => p.id === t.entityId)) trigPresenceId.value = t.entityId
    trigPresenceOccupied.value = t.occupied
    trigPresenceFor.value = t.forMinutes
  } else if (t.type === 'numeric') {
    trigTab.value = 'numeric'
    if (numericSensorOptions.value.some(n => n.id === t.entityId)) trigNumId.value = t.entityId
    trigNumDir.value = t.direction
    trigNumVal.value = t.value
  } else {
    trigTab.value = 'device'
    if (stateDeviceOptions.value.some(d => d.id === t.entityId)) trigDevId.value = t.entityId
    trigDevState.value = t.state
    trigDevFor.value = t.forMinutes
  }
}

function removeTrigger(idx: number) {
  editTriggers.value.splice(idx, 1)
  updateDefaultMode()
  if (editingTriggerIdx.value === idx) closeTriggerAdder()
  else if (editingTriggerIdx.value !== null && editingTriggerIdx.value > idx) editingTriggerIdx.value -= 1
}

function onSelectTrigDevice() {
  const dev = stateDeviceOptions.value.find(d => d.id === trigDevId.value)
  if (!dev) return
  if (dev.kind === 'vacuum') {
    if (!['cleaning', 'docked', 'returning', 'paused', 'error'].includes(trigDevState.value)) {
      trigDevState.value = 'cleaning'
    }
  } else if (trigDevState.value !== 'on' && trigDevState.value !== 'off') {
    trigDevState.value = 'on'
  }
}

function onSelectNumericSensor() {
  const s = numericSensorOptions.value.find(x => x.id === trigNumId.value)
  if (!s) return
  trigNumDir.value = s.defaultDir
  trigNumVal.value = s.defaultVal
}

function commitTrigger() {
  let next: SmartTrigger | null = null
  if (trigTab.value === 'time') {
    next = {type: 'time', at: trigTime.value || '22:30'}
  } else if (trigTab.value === 'sun') {
    next = {type: 'sun', event: trigSunEvent.value, offsetMinutes: Number(trigSunOffset.value) || 0}
  } else if (trigTab.value === 'presence') {
    const opt = presenceSensorOptions.value.find(x => x.id === trigPresenceId.value)
    if (!opt) return
    next = {
      type: 'presence',
      entityId: opt.id,
      label: opt.label,
      occupied: trigPresenceOccupied.value,
      forMinutes: Math.max(0, Math.round(Number(trigPresenceFor.value) || 0))
    }
  } else if (trigTab.value === 'numeric') {
    const opt = numericSensorOptions.value.find(x => x.id === trigNumId.value)
    if (!opt || !Number.isFinite(trigNumVal.value)) {editorError.value='请填写有效的数值';return}
    next = {
      type: 'numeric',
      entityId: opt.id,
      label: opt.label,
      direction: trigNumDir.value,
      value: Number(trigNumVal.value),
      unit: opt.unit
    }
  } else {
    const opt = stateDeviceOptions.value.find(x => x.id === trigDevId.value)
    if (!opt) return
    next = {
      type: 'device_state',
      entityId: opt.id,
      label: opt.label,
      state: trigDevState.value,
      forMinutes: Math.max(0, Math.round(Number(trigDevFor.value) || 0))
    }
  }
  if (!next) return
  const previous = editTriggers.value[0]
  if (editingTriggerIdx.value !== null) {
    editTriggers.value[editingTriggerIdx.value] = next
  } else {
    editTriggers.value.push(next)
  }
  updateDefaultMode()
  if (!useDefaultMode && editWindow.value.mode === 'lux' && next.type === 'presence' &&
      previous?.type === 'presence' && previous.entityId !== next.entityId && editTriggers.value.length === 1) syncLuxSource()
  closeTriggerAdder()
}

function initActionDefaults() {
  if (!actLightKey.value && lightTargetOptions.value.length) actLightKey.value = lightTargetOptions.value.find(o => o.key.startsWith('one:'))?.key ?? ''
  if (!actSwitchKey.value && switchTargetOptions.value.length) actSwitchKey.value = switchTargetOptions.value[0]!.key
  if (!actVacuumId.value && vacuumOptions.value.length) actVacuumId.value = vacuumOptions.value[0]!.id
  if (!actAppKey.value && applianceOptions.value.length) {
    actAppKey.value = applianceOptions.value[0]!.key
    actAppIdx.value = 0
  }
}

function openActionAdder() {
  editingActionIdx.value = null
  addingAction.value = true
  addingTrigger.value = false
  editingTriggerIdx.value = null
  initActionDefaults()
  const t = editTriggers.value[0]
  if (editorKind.value === 'automation' && t?.type === 'presence' && !activeActions.value.length) {
    const room = presenceSensorOptions.value.find(s => s.id === t.entityId)?.room
    const light = lightTargetGroups.value.find(g => g.group === room && room !== '全屋')?.options[0]
    if (light) {
      actTab.value = 'light'
      actLightKey.value = light.key
      actLightState.value = t.occupied ? 'on' : 'off'
      actLightUseBright.value = false
    }
  }
}

function closeActionAdder() {
  addingAction.value = false
  editingActionIdx.value = null
}

function sortedIdKey(ids: readonly string[]): string {
  return [...ids].sort().join(',')
}

function openEditAction(idx: number) {
  if (editorUnsupported.value) return
  if (addingAction.value && editingActionIdx.value === idx) {
    closeActionAdder()
    return
  }
  const a = activeActions.value[idx]
  if (!a) return
  initActionDefaults()
  editingActionIdx.value = idx
  addingAction.value = true
  addingTrigger.value = false
  editingTriggerIdx.value = null
  if (a.type === 'light') {
    actTab.value = 'light'
    actLightState.value = a.state
    actLightUseBright.value = a.brightnessPct !== undefined
    actLightBright.value = a.brightnessPct ?? 60
    const targetKey = sortedIdKey(a.entityIds)
    const matched = lightTargetOptions.value.find(o => sortedIdKey(o.entityIds) === targetKey)
      ?? lightTargetOptions.value.find(o => o.entityIds.length === 1 && a.entityIds.includes(o.entityIds[0]!))
    if (matched) actLightKey.value = matched.key
  } else if (a.type === 'switch') {
    actTab.value = 'switch'
    actSwitchState.value = a.state
    const targetKey = sortedIdKey(a.entityIds)
    const matched = switchTargetOptions.value.find(o => sortedIdKey(o.entityIds) === targetKey)
      ?? switchTargetOptions.value.find(o => o.entityIds.length === 1 && a.entityIds.includes(o.entityIds[0]!))
    if (matched) actSwitchKey.value = matched.key
  } else if (a.type === 'vacuum') {
    actTab.value = 'vacuum'
    if (vacuumOptions.value.some(v => v.id === a.entityId)) actVacuumId.value = a.entityId
    actVacuumCmd.value = a.command
  } else if (a.type === 'appliance') {
    actTab.value = 'appliance'
    const appOpt = applianceOptions.value.find(o => o.entityId === a.entityId)
    if (appOpt) {
      actAppKey.value = appOpt.key
      const dataStr = JSON.stringify(a.data ?? null)
      const hitIdx = appOpt.actions.findIndex(act => act.service === a.service && JSON.stringify(act.data ?? null) === dataStr)
      actAppIdx.value = hitIdx >= 0 ? hitIdx : 0
    }
  } else if (a.type === 'notify') {
    actTab.value = 'notify'
    actNotifyTitle.value = a.title
    actNotifyBody.value = a.body
  } else {
    actTab.value = 'delay'
    actDelaySec.value = a.seconds
  }
}

function removeAction(idx: number) {
  activeActions.value.splice(idx, 1)
  if(selectedSlot.value<0) updateDefaultMode()
  if (editingActionIdx.value === idx) closeActionAdder()
  else if (editingActionIdx.value !== null && editingActionIdx.value > idx) editingActionIdx.value -= 1
}

const selectedLightOpt = computed(() => lightTargetOptions.value.find(x => x.key === actLightKey.value))
const selectedAppOpt = computed(() => applianceOptions.value.find(x => x.key === actAppKey.value))

function commitAction() {
  let next: SmartAction | null = null
  if (actTab.value === 'light') {
    const opt = selectedLightOpt.value
    if (!opt) return
    next = {
      type: 'light',
      entityIds: opt.entityIds,
      label: opt.label,
      state: actLightState.value,
      ...(actLightState.value === 'on' && opt.dimmable && actLightUseBright.value ? {brightnessPct: actLightBright.value} : {})
    }
  } else if (actTab.value === 'switch') {
    const opt = switchTargetOptions.value.find(x => x.key === actSwitchKey.value)
    if (!opt) return
    next = {type: 'switch', entityIds: opt.entityIds, label: opt.label, state: actSwitchState.value}
  } else if (actTab.value === 'vacuum') {
    const opt = vacuumOptions.value.find(x => x.id === actVacuumId.value)
    if (!opt) return
    next = {type: 'vacuum', entityId: opt.id, label: opt.label, command: actVacuumCmd.value}
  } else if (actTab.value === 'appliance') {
    const opt = selectedAppOpt.value
    const act = opt?.actions[actAppIdx.value]
    if (!opt || !act) return
    next = {
      type: 'appliance',
      domain: opt.domain,
      entityId: opt.entityId,
      label: opt.label,
      service: act.service,
      data: act.data,
      summary: act.summary
    }
  } else if (actTab.value === 'notify') {
    const title = actNotifyTitle.value.trim() || '栖光提醒'
    const body = actNotifyBody.value.trim() || title
    next = {type: 'notify', title, body}
    actNotifyBody.value = ''
  } else {
    next = {type: 'delay', seconds: Math.max(1, Number(actDelaySec.value) || 60)}
  }
  if (!next) return
  if (editingActionIdx.value !== null) {
    activeActions.value[editingActionIdx.value] = next
  } else {
    activeActions.value.push(next)
  }
  if(selectedSlot.value<0) updateDefaultMode()
  closeActionAdder()
}

function toggleWeekday(k: WeekdayKey) {
  const list = editWindow.value.weekdays
  const idx = list.indexOf(k)
  if (idx >= 0) list.splice(idx, 1)
  else list.push(k)
}

async function submitEditor() {
  if (editorSaving.value || editorUnsupported.value) return
  if (editorKind.value==='automation' && pauseUntil.value && pauseUntil.value!==savedPause.value && pauseUntil.value<=Date.now()/1000) {
    editorError.value='选择的暂停已到期，请重新选择或取消暂停'
    return
  }
  if (editorKind.value === 'automation' && (addingAction.value || addingTrigger.value)) {
    editorError.value = '请先确认正在编辑的触发或动作，或收起后再保存'
    return
  }
  editorError.value = ''
  editorSaving.value = true
  try {
    if (editorKind.value === 'script') {
      await saveHaScript({
        slug: editSlug.value,
        name: editName.value,
        actions: editActions.value
      })
    } else {
      const primary = JSON.parse(JSON.stringify(draft.value)) as SmartAutomationDraft
      if(originalSource && primary.pauseUntil!==savedPause.value && initialSettings===withoutPause(primary)){
        await savePauseOnly(primary,originalSource)
        updateGroup(primary)
        editorOpen.value=false
        return
      }
      const second = companion.value ? JSON.parse(JSON.stringify(companion.value)) as SmartAutomationDraft : undefined
      if (!primary.name.trim() || !primary.triggers.length || !allActions(primary).length) throw new Error('请填写名称并添加触发条件和执行动作')
      validateSlots(primary.slots??[])
      if(primary.pauseUntil && primary.pauseUntil<=Date.now()/1000) primary.pauseUntil=undefined
      if(primary.matchAll && primary.triggers.filter(scheduled).length>1) throw new Error('全部满足时只能有一个定时或日出日落触发')
      for (const a of allActions(primary)) {
        if (a.type === 'light' && a.entityIds.some(id => !safeCards.value.some(c => c.items.some(i => i.id === id && i.light)))) {
          throw new Error('灯光列表已变更，请重新选择可控的灯光')
        }
      }
      if (paired.value && !second) throw new Error('成对创建需要一个人在触发和一个对应的灯光动作，请重新核对')
      if (second && pairing.value?.t.occupied && (!Number.isInteger(pairMinutes.value) || pairMinutes.value < 0 || pairMinutes.value > 1440)) {
        throw new Error('无人持续时间应为 0 至 1440 分钟的整数')
      }
      if (primary.window.mode === 'lux' && !luxSource.value) throw new Error('请重新选择有效的照度传感器')
      const key = draftKey.value
      const drafts = second ? [primary, second] : [primary]
      if (!confirmConflict.value) {
        const report = await checkConflicts(drafts, id => lampTargets.value.has(id))
        if (draftKey.value !== key || !editorOpen.value) return
        warnings.value = report.warnings
        decisions.value = report.choices
        checkedDraft.value = key
        if (confirmConflict.value) return
      }
      let pending: SmartAutomationDraft[]
      try {
        pending = await resolveDecisions(drafts, decisions.value)
      } catch (error) {
        checkedDraft.value = ''
        throw error
      }
      if (draftKey.value !== key || !editorOpen.value) return
      for (const [index, item] of pending.entries()) {
        try {
          await saveHaAutomation(item)
          updateGroup(item)
        } catch (error) {
          checkedDraft.value = ''
          if (index === 0) throw error
          openNewAutomation({...item, useDefaultMode: false})
          editorError.value = '第一条已保存，第二条未确认保存成功。请核对列表后再保存当前草稿。'
          return
        }
      }
    }
    editorOpen.value = false
  } catch (err) {
    editorError.value = err instanceof Error ? err.message : '保存失败，请检查中枢连接'
  } finally {
    editorSaving.value = false
  }
}

async function testRunInEditor() {
  if (!editEntityId.value || editorSaving.value) return
  if(savedPause.value && savedPause.value>Date.now()/1000) {editorError.value='当前已暂停，请先取消暂停并保存';return}
  editorSaving.value=true
  try {
    if (editorKind.value === 'script') await runHaScript(editEntityId.value)
    else await triggerHaAutomation(editEntityId.value)
    notice.value = '已触发执行'
  } catch (err) {
    editorError.value = err instanceof Error ? err.message : '试运行失败'
  } finally {editorSaving.value=false}
}

async function removeInEditor() {
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  editorSaving.value = true
  editorError.value = ''
  try {
    if (editorKind.value === 'script' && editSlug.value) {
      await deleteHaScript(editSlug.value)
    } else if (editorKind.value === 'automation' && editConfigId.value) {
      await deleteHaAutomation(editConfigId.value)
    }
    editorOpen.value = false
  } catch (err) {
    editorError.value = err instanceof Error ? err.message : '删除失败，请前往 HA 管理'
  } finally {
    editorSaving.value = false
    confirmDelete.value = false
  }
}
</script>

<template>
  <div class="smart-view">
    <div class="head-bar">
      <button type="button" class="back-icon" aria-label="返回我的" @click="emit('back')">
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>智能</h2>
    </div>

    <!-- AI Voice Rule Creator Card -->
    <div class="ai-composer-card">
      <div class="ai-composer-head">
        <span class="ai-create-ico" aria-hidden="true">
          <Sparkles :size="17" :stroke-width="2"/>
        </span>
        <span class="ai-create-copy">
          <b>AI 语音创建智能</b>
          <small>可查询状态、诊断规则，也可创建或复制草稿</small>
        </span>
      </div>

      <div v-if="aiTranscript" class="ai-spoken">“{{aiTranscript}}”</div>

      <div v-if="homeReply && !aiParsing && !aiListening" class="ai-spoken" role="status">
        {{homeReply.text}}
        <div v-if="homeReply.suggestions?.length || homeReply.drafts?.length" class="empty-chips">
          <button v-for="s in homeReply.suggestions" :key="s.command" class="empty-chip" type="button"
            @click="submitAiVoiceText(s.command)">{{s.label}}</button>
          <button v-for="(item,i) in homeReply.drafts" :key="i" class="empty-chip" type="button"
            @click="openPendingDraft(item)">查看草稿「{{item.draft.name}}」</button>
        </div>
      </div>
      <div v-if="aiError" class="sheet-alert warn">
        <AlertTriangle :size="14"/>
        <span>{{aiError}}</span>
      </div>

      <button
        v-if="canUseAiVoice"
        type="button"
        class="ai-voice-bar"
        :class="{active: aiListening && !aiCancelling, cancel: aiCancelling}"
        :style="aiListening && !aiCancelling ? {'--vl': aiVoiceLevel.toFixed(3)} : undefined"
        :disabled="!online || aiParsing || aiStopping"
        @pointerdown="onAiBarDown"
        @pointermove="onAiBarMove"
        @pointerup="onAiBarUp"
        @pointercancel="onAiBarCancel"
        @contextmenu.prevent
      >
        <span v-if="aiListening && !aiCancelling" class="ai-voice-glow" aria-hidden="true"></span>
        <X v-if="aiCancelling" :size="17" :stroke-width="2.2"/>
        <VoiceWave v-else-if="aiListening" :bars="aiVoiceBars" :height="20"/>
        <Mic v-else :size="17" :stroke-width="2.1"/>
        <span class="ai-voice-text">{{aiBarLabel}}</span>
      </button>
      <p v-else class="ai-unsupported">当前浏览器暂不支持语音识别，请在随手开或 Safari 中使用</p>
    </div>

    <!-- Empty State when no scenes & no automations exist yet -->
    <div v-if="!sceneTiles.length && !haAutomations.length" class="smart-empty">
      <p>还没有智能规则，试试点一句让 AI 生成</p>
      <div class="empty-chips">
        <button
          v-for="ex in aiVoiceExamples"
          :key="ex"
          type="button"
          class="empty-chip"
          :disabled="!online || aiParsing"
          @click="submitAiVoiceText(ex)"
        >{{ex}}</button>
      </div>
    </div>

    <!-- Section 1: One-Tap Scenes (shown only when non-empty) -->
    <section v-if="sceneTiles.length" class="smart-section">
      <div class="sec-head">
        <h2>一键场景</h2>
      </div>

      <div class="scene-grid">
        <div
          v-for="tile in sceneTiles"
          :key="tile.id"
          class="scene-card"
          :class="{running: tile.running}"
          role="button"
          tabindex="0"
          :aria-label="'执行' + tile.name"
          @click="runSceneTile(tile)"
          @keydown.enter.prevent="runSceneTile(tile)"
          @keydown.space.prevent="runSceneTile(tile)"
        >
          <span class="scene-ico-well" :class="{running: tile.running}" aria-hidden="true">
            <Check v-if="tile.running" :size="16" :stroke-width="2.6"/>
            <Play v-else :size="15" :stroke-width="2.2" fill="currentColor"/>
          </span>
          <button
            v-if="tile.editable"
            type="button"
            class="tile-edit-btn"
            :aria-label="'编辑' + tile.name"
            @click.stop="openEditScript(tile)"
          >
            <Pencil :size="13" :stroke-width="2"/>
          </button>
          <div class="scene-copy">
            <b>{{tile.name}}</b>
            <small>{{tile.running ? '正在执行…' : (tile.lastTriggered ? fmtRelativeTime(tile.lastTriggered) : (tile.kind === 'scene' ? 'HA 场景' : '点击执行'))}}</small>
          </div>
        </div>
      </div>
    </section>

    <!-- 条件自动化 -->
    <section class="smart-section">
      <div class="sec-head automation-heading">
        <h2>条件自动化</h2>
        <RuleUpgrades v-if="haAutomations.some(r=>r.isQiguang)" :lookup="lookupEntityName" :online="online" @updated="reload"/>
        <button type="button" class="ed-add-btn" :disabled="!online" @click="openNewAutomation()"><Plus :size="14"/>新建</button>
      </div>

      <div v-if="haAutomations.length" class="seg-triple group-views" role="group" aria-label="自动化分类">
        <button v-for="mode in groupViews" :key="mode" type="button" :class="{on: groupView === mode}"
          :aria-pressed="groupView === mode" @click="groupView = mode">{{mode}}</button>
      </div>
      <small v-if="grouping && groupView !== '全部'" class="group-note" role="status">正在读取规则分类…</small>
      <div v-for="group in displayGroups" :key="groupView + group.name" class="auto-card">
        <button v-if="group.name" type="button" class="group-heading"
          :aria-expanded="!collapsed.has(groupView + group.name)"
          @click="toggleGroup(groupView + group.name)">
          <span>{{group.name}}</span>
          <small>{{group.items.length}} 条</small>
          <ChevronLeft :size="16" aria-hidden="true"/>
        </button>
        <div v-show="!collapsed.has(groupView + group.name)">
          <div v-for="section in group.sections" :key="section.id" class="auto-section">
            <h3 v-if="section.title" class="sensor-heading"><Radar :size="15"/>{{section.title}}</h3>
            <div
              v-for="{auto, summary, window: windowLabel} in section.rows"
              :key="auto.id"
              class="auto-row"
              :class="{off: !auto.enabled, compact: summary}"
            >
              <button
                type="button"
                class="auto-main"
                @click="openEditAutomation(auto)"
              >
                <span class="auto-copy">
                  <b>{{summary || auto.name}}</b>
                  <small>{{windowLabel ? windowLabel + ' · ' : ''}}{{auto.enabled ? fmtPause(pauseTime(auto)) || fmtRelativeTime(auto.lastTriggered) : '已停用'}}</small>
                </span>
              </button>
              <input
                type="checkbox"
                role="switch"
                class="switch-input"
                :checked="auto.enabled"
                :disabled="!online || togglingAuto.has(auto.id)"
                :aria-label="(auto.enabled ? '停用' : '启用') + auto.name"
                @change="onToggleAutomation(auto, ($event.target as HTMLInputElement).checked)"
              />
            </div>
          </div>
        </div>
      </div>
    </section>

    <div v-if="home" class="smart-foot">
      <a :href="home + '/config/automation/dashboard'" target="_blank" rel="noopener noreferrer">
        <span>在 Home Assistant 中管理高级规则</span>
        <ExternalLink :size="12" :stroke-width="2"/>
      </a>
    </div>
  </div>

  <!-- Visual Automation / Scene Confirmation & Editor Bottom Sheet -->
  <Teleport to="body">
    <div v-if="editorOpen" class="smart-mask device-sheet-mask" @click.self="!editorSaving && (editorOpen = false)">
      <section
        v-sheet-dismiss="() => { if (!editorSaving) editorOpen = false }"
        class="smart-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="editorKind === 'script' ? '场景编辑' : '自动化编辑'"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <div class="sheet-head">
            <b>
              {{editorKind === 'script' ? (isEditingExisting ? '编辑场景' : '新建一键场景') : (isEditingExisting ? '编辑自动化' : '新建条件自动化')}}
            </b>
            <button
              v-if="!editorUnsupported"
              type="button"
              class="save-btn"
              :disabled="editorSaving || editorLoading || !online || (confirmConflict && decisions.some(d => !d.choice))"
              @click="submitEditor"
            >
              {{saveLabel}}
            </button>
          </div>
          <div v-if="confirmConflict" class="conflict-note" role="region" aria-label="已有规则检查">
            <div v-for="decision in decisions" :key="decision.index" class="rule-decision">
              <b>{{decision.matches.some(m => m.exact) ? '已存在相同规则' : '同一传感器已有相似规则'}}</b>
              <p>新建 · {{presenceSummary(decision.incoming)}} · {{ruleWindowLabel(decision.incoming.window)}}</p>
              <p v-for="(m,i) in decision.matches" :key="m.draft.entityId">
                原有 {{i+1}} · {{m.draft.name}}{{m.enabled ? '' : '（已停用）'}}{{m.exact ? '（相同）' : ''}} · {{presenceSummary(m.draft)}} · {{ruleWindowLabel(m.draft.window)}}
              </p>
              <select v-model="decision.choice" class="ed-select" :disabled="editorSaving" :aria-label="decision.incoming.name + '的处理方式'">
                <option disabled value="">请选择处理方式</option>
                <option value="skip">保留原规则，跳过这条</option>
                <option value="new">保留原规则，另建一条</option>
                <option v-for="(m,i) in decision.matches" :key="m.draft.entityId" :value="m.draft.entityId">
                  覆盖第 {{i+1}} 条 · {{m.draft.name}}
                </option>
              </select>
            </div>
            <p v-for="message in warnings" :key="message">{{message}}</p>
            <button type="button" class="ed-add-btn" :disabled="editorSaving" @click="checkedDraft = ''">返回修改</button>
          </div>
          <div v-if="editorError" class="sheet-alert warn"><AlertTriangle :size="15"/>{{editorError}}</div>
        </div>

        <p v-if="editorLoading" class="sheet-hint">正在从 HA 读取配置…</p>

        <template v-else>
          <template v-if="editorKind === 'automation'">
            <button v-if="editEntityId && !editorUnsupported" class="ed-add-btn" type="button" :disabled="editorSaving" @click="copyRule">复制为新规则</button>
            <AutomationReview v-if="editTriggers.length || editEntityId" :draft="draft" :lookup="lookupEntityName" :unsupported="editorUnsupported"/>
          </template>

          <div v-if="editorUnsupported" class="sheet-alert info">
            <AlertTriangle :size="15"/>
            <span>
              该规则包含 HA 高级配置{{editorNotes.length ? `（${editorNotes[0]}）` : ''}}，为避免覆盖原配置，请在 HA 后台修改，此处可试运行或删除。
            </span>
          </div>

          <!-- Name Card -->
          <div class="ed-card">
            <label class="ed-label" for="smart-name-input">名称</label>
            <input
              id="smart-name-input"
              v-model="editName"
              type="text"
              maxlength="32"
              class="ed-input"
              :disabled="editorUnsupported"
              :placeholder="editorKind === 'script' ? '如：晚安关灯、出门模式' : '如：夜间玄关有人开灯'"
            />
          </div>

          <div v-if="copying && pairing" class="ed-card">
            <label class="ed-label" for="copy-room">快速更换人在传感器和同房间全部灯光</label>
            <select id="copy-room" class="ed-select" @change="changeCopyRoom">
              <option value="">选择目标房间</option>
              <option v-for="s in presenceSensorOptions" :key="s.id" :value="s.id"
                :disabled="s.room === '全屋' || !lightTargetGroups.some(g => g.group === s.room)">
                {{s.label}} · {{s.room}}
              </option>
            </select>
            <small class="ed-label">保存前请核对下方灯光，尤其是合并过的房间。</small>
          </div>

          <!-- Triggers Card (Automation only) -->
          <div v-if="editorKind === 'automation'" class="ed-card">
            <div class="ed-head">
              <b>{{draft.matchAll?'当全部条件满足':'当满足任一触发'}}</b>
              <button
                v-if="!editorUnsupported"
                type="button"
                class="ed-add-btn"
                @click="addingTrigger ? closeTriggerAdder() : openTriggerAdder()"
              >
                <Plus :size="13" :stroke-width="2.4"/>
                <span>{{addingTrigger ? '收起' : '添加触发'}}</span>
              </button>
            </div>

            <template v-if="!editorUnsupported && editTriggers.length>1">
              <div class="seg-triple two-options">
                <button type="button" :class="{on:!matchAll}" @click="matchAll=false">任一满足</button>
                <button type="button" :class="{on:matchAll}" @click="matchAll=true">全部满足</button>
              </div>
              <small v-if="matchAll" class="ed-label">{{editTriggers.some(scheduled)?'仅在定时或日出日落时核对其他条件，最多选择一个时间事件。':'任一条件变为满足时，检查所有状态及各自持续时间。'}}</small>
            </template>
            <p v-if="!editConfigId && !editEntityId && !(draft.matchAll && editTriggers.some(scheduled)) && editTriggers.some(t => t.type !== 'time' && t.type !== 'sun')" class="sheet-hint">
              创建时会按当前组合和生效时段核对已有状态，满足时执行一次。
            </p>
            <div v-if="editTriggers.length" class="rule-list">
              <div
                v-for="(t, idx) in editTriggers"
                :key="idx"
                class="rule-item"
                :class="{editing: editingTriggerIdx === idx}"
              >
                <button
                  type="button"
                  class="rule-main"
                  :disabled="editorUnsupported"
                  @click="openEditTrigger(idx)"
                >
                  <span class="rule-ico">
                    <Clock v-if="t.type === 'time'" :size="14"/>
                    <Sun v-else-if="t.type === 'sun'" :size="14"/>
                    <Radar v-else-if="t.type === 'presence'" :size="14"/>
                    <Thermometer v-else-if="t.type === 'numeric'" :size="14"/>
                    <Bot v-else-if="t.type === 'device_state' && t.entityId.startsWith('vacuum.')" :size="14"/>
                    <Layers v-else :size="14"/>
                  </span>
                  <span class="rule-text">{{describeTrigger(t)}}</span>
                  <Pencil v-if="!editorUnsupported" :size="12" class="rule-edit-cue"/>
                </button>
                <button
                  v-if="!editorUnsupported"
                  type="button"
                  class="rule-del"
                  aria-label="删除触发"
                  @click.stop="removeTrigger(idx)"
                >
                  <Trash2 :size="14"/>
                </button>
              </div>
            </div>
            <p v-else-if="!addingTrigger" class="ed-empty">点右上角添加时间、日出日落、人在传感器或阈值触发</p>

            <!-- Inline Trigger Builder -->
            <div v-if="addingTrigger" class="inline-adder">
              <div class="adder-tabs">
                <button type="button" :class="{on: trigTab === 'time'}" @click="trigTab = 'time'">定时</button>
                <button type="button" :class="{on: trigTab === 'sun'}" @click="trigTab = 'sun'">日出日落</button>
                <button v-if="presenceSensorOptions.length" type="button" :class="{on: trigTab === 'presence'}" @click="trigTab = 'presence'">人在</button>
                <button v-if="numericSensorOptions.length" type="button" :class="{on: trigTab === 'numeric'}" @click="trigTab = 'numeric'">数值</button>
                <button v-if="stateDeviceOptions.length" type="button" :class="{on: trigTab === 'device'}" @click="trigTab = 'device'">设备</button>
              </div>

              <div v-if="trigTab === 'time'" class="adder-fields">
                <label>每天时间</label>
                <input v-model="trigTime" type="time" class="ed-select"/>
              </div>

              <div v-else-if="trigTab === 'sun'" class="adder-fields">
                <div class="seg-pair">
                  <button type="button" :class="{on: trigSunEvent === 'sunset'}" @click="trigSunEvent = 'sunset'">日落时</button>
                  <button type="button" :class="{on: trigSunEvent === 'sunrise'}" @click="trigSunEvent = 'sunrise'">日出时</button>
                </div>
                <label>偏移（分钟，负数为提前）</label>
                <select v-model.number="trigSunOffset" class="ed-select">
                  <option :value="-30">提前 30 分钟</option>
                  <option :value="-15">提前 15 分钟</option>
                  <option :value="0">准点</option>
                  <option :value="15">延后 15 分钟</option>
                  <option :value="30">延后 30 分钟</option>
                </select>
              </div>

              <div v-else-if="trigTab === 'presence'" class="adder-fields">
                <select v-model="trigPresenceId" class="ed-select">
                  <option v-for="p in presenceSensorOptions" :key="p.id" :value="p.id">{{p.label}}</option>
                </select>
                <div class="seg-pair">
                  <button type="button" :class="{on: trigPresenceOccupied}" @click="trigPresenceOccupied = true">检测到有人</button>
                  <button type="button" :class="{on: !trigPresenceOccupied}" @click="trigPresenceOccupied = false">变为无人</button>
                </div>
                <select v-model.number="trigPresenceFor" class="ed-select">
                  <option v-if="![0, 2, 3, 5, 15, 30].includes(trigPresenceFor)" :value="trigPresenceFor">持续 {{trigPresenceFor}} 分钟</option>
                  <option :value="0">立即触发</option>
                  <option :value="2">持续 2 分钟</option>
                  <option :value="3">持续 3 分钟</option>
                  <option :value="5">持续 5 分钟</option>
                  <option :value="15">持续 15 分钟</option>
                  <option :value="30">持续 30 分钟</option>
                </select>
              </div>

              <div v-else-if="trigTab === 'numeric'" class="adder-fields">
                <select v-model="trigNumId" class="ed-select" @change="onSelectNumericSensor">
                  <option v-for="n in numericSensorOptions" :key="n.id" :value="n.id">{{n.label}}</option>
                </select>
                <div class="inline-row">
                  <select v-model="trigNumDir" class="ed-select">
                    <option value="below">低于</option>
                    <option value="above">高于</option>
                  </select>
                  <input v-model.number="trigNumVal" type="number" step="any" class="ed-select"/>
                </div>
              </div>

              <div v-else class="adder-fields">
                <select v-model="trigDevId" class="ed-select" @change="onSelectTrigDevice">
                  <optgroup v-for="g in stateDeviceGroups" :key="g.group" :label="g.group">
                    <option v-for="d in g.options" :key="d.id" :value="d.id">{{d.label}}</option>
                  </optgroup>
                </select>
                <select v-if="selectedTrigDevice?.kind === 'vacuum'" v-model="trigDevState" class="ed-select">
                  <option value="cleaning">开始清扫</option>
                  <option value="docked">回到基站（清扫完成）</option>
                  <option value="returning">正在回充</option>
                  <option value="paused">已暂停</option>
                  <option value="error">发生异常</option>
                </select>
                <div v-else class="seg-pair">
                  <button type="button" :class="{on: trigDevState === 'on'}" @click="trigDevState = 'on'">变为开启</button>
                  <button type="button" :class="{on: trigDevState === 'off'}" @click="trigDevState = 'off'">变为关闭</button>
                </div>
                <select v-model.number="trigDevFor" class="ed-select">
                  <option v-if="![0, 2, 3, 5, 15, 30].includes(trigDevFor)" :value="trigDevFor">持续 {{trigDevFor}} 分钟</option>
                  <option :value="0">立即触发</option>
                  <option :value="2">持续 2 分钟</option>
                  <option :value="3">持续 3 分钟</option>
                  <option :value="5">持续 5 分钟</option>
                  <option :value="15">持续 15 分钟</option>
                  <option :value="30">持续 30 分钟</option>
                </select>
              </div>

              <button type="button" class="adder-commit" @click="commitTrigger">{{editingTriggerIdx !== null ? '保存触发修改' : '确认添加触发'}}</button>
            </div>
          </div>

          <!-- Effective Time Window (Automation only) -->
          <div v-if="editorKind === 'automation' && !editorUnsupported" class="ed-card">
            <div class="ed-head">
              <b>生效时段</b>
              <small>{{editWindow.mode === 'always' ? '全天' : editWindow.mode === 'night' ? '日落至日出' : editWindow.mode === 'lux' ? '低于 ' + editWindow.lux?.below + ' lx' : `${editWindow.after}–${editWindow.before}`}}</small>
            </div>
            <div class="seg-triple" :class="{'has-lux': sensors.length || editWindow.mode === 'lux'}">
              <button type="button" :class="{on: editWindow.mode === 'always'}" @click="selectWindowMode('always')">全天</button>
              <button type="button" :class="{on: editWindow.mode === 'night'}" @click="selectWindowMode('night')">仅夜间</button>
              <button v-if="sensors.length || editWindow.mode === 'lux'" type="button" :class="{on: editWindow.mode === 'lux'}" @click="selectWindowMode('lux')">按光照</button>
              <button type="button" :class="{on: editWindow.mode === 'custom'}" @click="selectWindowMode('custom')">自定义</button>
            </div>
            <small v-if="editWindow.mode === 'night' && pairing?.t.occupied && !sensors.some(s => s.occupancy === pairing?.t.entityId && s.value.trim() && Number.isFinite(Number(s.value)))" class="ed-label">
              该人在传感器暂无可用照度读数，当前按日落至日出生效。
            </small>
            <template v-if="editWindow.mode === 'lux' && editWindow.lux">
              <select v-model="editWindow.lux.id" class="ed-select" aria-label="照度传感器">
                <option v-if="!luxSource" :value="editWindow.lux.id">请选择照度传感器</option>
                <option v-for="s in sensors" :key="s.id" :value="s.id">{{s.label}} · {{s.value}} lx</option>
              </select>
              <label class="inline-row"><span class="time-sep">光照低于</span>
                <input v-model.number="editWindow.lux.below" class="ed-input" type="number" min="1" inputmode="decimal"/>
                <span class="time-sep">lx 时生效</span>
              </label>
              <small class="ed-label">读数不可用时不执行。单个有人触发还会在光线变暗时重新检查。</small>
            </template>
            <div v-if="editWindow.mode === 'custom'" class="inline-row">
              <input v-model="editWindow.after" type="time" class="ed-select" aria-label="开始时间"/>
              <span class="time-sep">至</span>
              <input v-model="editWindow.before" type="time" class="ed-select" aria-label="结束时间"/>
            </div>
            <div class="weekday-row">
              <button
                v-for="w in ALL_WEEKDAYS"
                :key="w.key"
                type="button"
                class="wd-chip"
                :class="{on: editWindow.weekdays.includes(w.key)}"
                @click="toggleWeekday(w.key)"
              >{{w.label.slice(1)}}</button>
            </div>
          </div>

          <div v-if="editorKind==='automation' && !editorUnsupported" class="ed-card">
            <div class="ed-head"><b>分时动作</b>
              <button type="button" class="ed-add-btn" :disabled="addingAction || paired" @click="addSlot">＋ 添加时段</button>
            </div>
            <template v-if="slots.length">
              <small class="ed-label">分时规则不启用单灯恢复检查。命中时段时只执行该段动作。其他时间执行默认动作，可留空。时间按中枢当地时间，可跨午夜。</small>
              <div class="adder-tabs">
                <button type="button" :class="{on:selectedSlot===-1}" @click="selectSlot(-1)">默认 · {{editActions.length}}</button>
                <button v-for="(slot,i) in slots" :key="i" type="button" :class="{on:selectedSlot===i}" @click="selectSlot(i)">{{slot.after||'开始'}}–{{slot.before||'结束'}} · {{slot.actions.length}}</button>
              </div>
              <template v-for="(slot,i) in slots" :key="i">
                <div v-if="selectedSlot===i" class="inline-row">
                  <input v-model="slot.after" class="ed-select" type="time" aria-label="动作开始时间"/>至
                  <input v-model="slot.before" class="ed-select" type="time" aria-label="动作结束时间"/>
                  <button class="rule-del" type="button" aria-label="删除本时段和其中的动作" :disabled="addingAction" @click="removeSlot"><Trash2 :size="14"/></button>
                </div>
              </template>
            </template>
            <small v-else class="ed-label">{{paired?'成对创建时使用同一组灯。取消成对后可分别设置分时动作。':'可按时段分别设置设备、动作和参数。'}}</small>
          </div>
          <!-- Actions Card (Both Scene & Automation) -->
          <div class="ed-card">
            <div class="ed-head">
              <b>{{slots.length ? selectedSlot<0?'默认动作':'时段 '+(selectedSlot+1)+' 的动作':'执行动作'}}</b>
              <button
                v-if="!editorUnsupported"
                type="button"
                class="ed-add-btn"
                @click="addingAction ? closeActionAdder() : openActionAdder()"
              >
                <Plus :size="13" :stroke-width="2.4"/>
                <span>{{addingAction ? '收起' : '添加动作'}}</span>
              </button>
            </div>

            <div v-if="activeActions.length" class="rule-list">
              <div
                v-for="(a, idx) in activeActions"
                :key="idx"
                class="rule-item"
                :class="{editing: editingActionIdx === idx}"
              >
                <button
                  type="button"
                  class="rule-main"
                  :disabled="editorUnsupported"
                  @click="openEditAction(idx)"
                >
                  <span class="rule-ico">
                    <Lightbulb v-if="a.type === 'light'" :size="14"/>
                    <PlugZap v-else-if="a.type === 'switch'" :size="14"/>
                    <Bot v-else-if="a.type === 'vacuum'" :size="14"/>
                    <Bell v-else-if="a.type === 'notify'" :size="14"/>
                    <Timer v-else-if="a.type === 'delay'" :size="14"/>
                    <Layers v-else :size="14"/>
                  </span>
                  <span class="rule-text">{{describeAction(a)}}</span>
                  <Pencil v-if="!editorUnsupported" :size="12" class="rule-edit-cue"/>
                </button>
                <button
                  v-if="!editorUnsupported"
                  type="button"
                  class="rule-del"
                  aria-label="删除动作"
                  @click.stop="removeAction(idx)"
                >
                  <Trash2 :size="14"/>
                </button>
              </div>
            </div>
            <p v-else-if="!addingAction" class="ed-empty">点右上角添加手机提醒、灯光、开关插座、扫地机、家电或延时动作</p>

            <!-- Inline Action Builder -->
            <div v-if="addingAction" class="inline-adder">
              <div class="adder-tabs">
                <button type="button" :class="{on: actTab === 'notify'}" @click="actTab = 'notify'">手机提醒</button>
                <button v-if="lightTargetOptions.length" type="button" :class="{on: actTab === 'light'}" @click="actTab = 'light'">灯光</button>
                <button v-if="switchTargetOptions.length" type="button" :class="{on: actTab === 'switch'}" @click="actTab = 'switch'">开关插座</button>
                <button v-if="vacuumOptions.length" type="button" :class="{on: actTab === 'vacuum'}" @click="actTab = 'vacuum'">扫地机</button>
                <button v-if="applianceOptions.length" type="button" :class="{on: actTab === 'appliance'}" @click="actTab = 'appliance'">家电</button>
                <button type="button" :class="{on: actTab === 'delay'}" @click="actTab = 'delay'">延时</button>
              </div>

              <div v-if="actTab === 'light'" class="adder-fields">
                <select v-model="actLightKey" class="ed-select">
                  <optgroup v-for="g in lightTargetGroups" :key="g.group" :label="g.group">
                    <option v-for="o in g.options" :key="o.key" :value="o.key">{{o.label}}</option>
                  </optgroup>
                </select>
                <div class="seg-pair">
                  <button type="button" :class="{on: actLightState === 'on'}" @click="actLightState = 'on'">打开</button>
                  <button type="button" :class="{on: actLightState === 'off'}" @click="actLightState = 'off'">关闭</button>
                </div>
                <label v-if="actLightState === 'on' && selectedLightOpt?.dimmable" class="bright-check">
                  <input v-model="actLightUseBright" type="checkbox"/>
                  <span>同时设定亮度：{{actLightBright}}%</span>
                </label>
                <input
                  v-if="actLightState === 'on' && selectedLightOpt?.dimmable && actLightUseBright"
                  v-model.number="actLightBright"
                  type="range"
                  min="5"
                  max="100"
                  step="5"
                  class="bright-range"
                />
              </div>

              <div v-else-if="actTab === 'switch'" class="adder-fields">
                <select v-model="actSwitchKey" class="ed-select">
                  <optgroup v-for="g in switchTargetGroups" :key="g.group" :label="g.group">
                    <option v-for="o in g.options" :key="o.key" :value="o.key">{{o.label}}</option>
                  </optgroup>
                </select>
                <div class="seg-pair">
                  <button type="button" :class="{on: actSwitchState === 'on'}" @click="actSwitchState = 'on'">开启</button>
                  <button type="button" :class="{on: actSwitchState === 'off'}" @click="actSwitchState = 'off'">关闭</button>
                </div>
              </div>

              <div v-else-if="actTab === 'vacuum'" class="adder-fields">
                <select v-model="actVacuumId" class="ed-select">
                  <option v-for="v in vacuumOptions" :key="v.id" :value="v.id">{{v.label}}</option>
                </select>
                <select v-model="actVacuumCmd" class="ed-select">
                  <option value="start">开始全屋清扫</option>
                  <option value="return">结束并返回基站</option>
                  <option value="pause">暂停清扫</option>
                  <option value="stop">停止清扫</option>
                </select>
              </div>

              <div v-else-if="actTab === 'appliance'" class="adder-fields">
                <select v-model="actAppKey" class="ed-select" @change="actAppIdx = 0">
                  <optgroup v-for="g in applianceGroups" :key="g.group" :label="g.group">
                    <option v-for="a in g.options" :key="a.key" :value="a.key">{{a.label}}</option>
                  </optgroup>
                </select>
                <select v-if="selectedAppOpt" v-model.number="actAppIdx" class="ed-select">
                  <option v-for="(act, idx) in selectedAppOpt.actions" :key="idx" :value="idx">{{act.summary}}</option>
                </select>
              </div>

              <div v-else-if="actTab === 'notify'" class="adder-fields">
                <input
                  v-model="actNotifyTitle"
                  type="text"
                  maxlength="40"
                  class="ed-select"
                  placeholder="提醒标题（如：玄关提醒）"
                />
                <input
                  v-model="actNotifyBody"
                  type="text"
                  maxlength="160"
                  class="ed-select"
                  placeholder="提醒内容（如：玄关检测到有人活动）"
                />
                <div class="notify-presets">
                  <button
                    v-for="tpl in notifyQuickTemplates"
                    :key="tpl.label"
                    type="button"
                    class="notify-tpl-chip"
                    @click="actNotifyTitle = tpl.title; actNotifyBody = tpl.body"
                  >{{tpl.label}}</button>
                </div>
              </div>

              <div v-else class="adder-fields">
                <select v-model.number="actDelaySec" class="ed-select">
                  <option v-if="![5, 30, 60, 300, 900, 1800].includes(actDelaySec)" :value="actDelaySec">等待 {{actDelaySec}} 秒</option>
                  <option :value="5">等待 5 秒</option>
                  <option :value="30">等待 30 秒</option>
                  <option :value="60">等待 1 分钟</option>
                  <option :value="300">等待 5 分钟</option>
                  <option :value="900">等待 15 分钟</option>
                  <option :value="1800">等待 30 分钟</option>
                </select>
              </div>

              <button type="button" class="adder-commit" @click="commitAction">{{editingActionIdx !== null ? '保存动作修改' : '确认添加动作'}}</button>
            </div>
          </div>

          <div v-if="editorKind === 'automation' && !editorUnsupported && !slots.length && (paired || editActions.some(a => a.type === 'light'))" class="ed-card">
            <label v-if="presenceLight(editTriggers, editActions)" class="inline-row">
              <input v-model="recover" type="checkbox"/>启用恢复检查
            </label>
            <small v-if="presenceLight(editTriggers, editActions) && recover" class="ed-label">中枢重启或设备恢复时复查。无人关灯每两分钟检查遗漏，识别到手动操作后保留 5 分钟。</small>
            <small v-else class="ed-label">保存后逐灯跳过已达目标的操作。HA 能识别的手动关灯会暂停自动开灯 5 分钟。</small>
            <label v-if="pairing || paired" class="inline-row">
              <input v-model="paired" type="checkbox"/>
              同时创建{{pairing?.t.occupied ? '无人关灯' : '有人开灯'}}规则
            </label>
            <template v-if="companion">
              <label v-if="pairing?.t.occupied" class="inline-row">
                <span class="time-sep">无人持续</span>
                <input v-model.number="pairMinutes" class="ed-input" type="number" inputmode="numeric" min="0" max="1440"/>
                <span class="time-sep">分钟后关灯</span>
              </label>
              <small class="ed-label">{{companion.name}} · {{companion.window.mode === 'lux' ? '低于 50 lx' : companion.window.mode === 'night' ? '仅夜间' : '全天'}} · 同一组灯和星期</small>
            </template>
          </div>

          <template v-if="editorKind==='automation' && !editorUnsupported">
            <details class="ed-card" :open="!!fmtPause(pauseUntil)">
              <summary>临时暂停{{fmtPause(pauseUntil)?' · '+fmtPause(pauseUntil):''}}</summary>
              <p class="sheet-hint">选择后点顶部保存。暂停期间阻止新动作，到期后自动接受后续触发，不中断已开始的动作。</p>
              <div class="inline-row">
                <input v-model.number="pauseMinutes" type="number" min="1" class="ed-input" aria-label="暂停分钟数"/>
                <button type="button" class="ed-add-btn" @click="applyPause(false)">按分钟暂停</button>
              </div>
              <div class="inline-row">
                <input v-model="resumeAt" class="ed-select" type="datetime-local" aria-label="恢复时间"/>
                <button type="button" class="ed-add-btn" @click="applyPause(true)">暂停至此</button>
              </div>
              <button v-if="pauseUntil" type="button" class="ed-add-btn" @click="pauseUntil=undefined">取消暂停</button>
            </details>
            <RuleSimulation :draft="draft" :second="companion" :lookup="lookupEntityName" :disabled="!online || addingAction || addingTrigger || editorSaving"/>
          </template>
          <!-- Existing Item Footer Actions -->
          <div v-if="isEditingExisting" class="ed-footer-actions">
            <button
              v-if="editEntityId"
              type="button"
              class="ed-foot-btn"
              :disabled="!online || editorSaving"
              @click="testRunInEditor"
            >
              <Play :size="14" :stroke-width="2.2"/>
              <span>实际执行已保存动作</span>
            </button>
            <button
              type="button"
              class="ed-foot-btn danger"
              :disabled="!online || editorSaving"
              @click="removeInEditor"
            >
              <Trash2 :size="14" :stroke-width="2.1"/>
              <span>{{confirmDelete ? '再点一次确认删除' : '删除'}}</span>
            </button>
          </div>
        </template>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.smart-view {
  margin: 6px auto 0;
  max-width: 640px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.head-bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.back-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  box-shadow: var(--card-ring), var(--shadow-xs);
  color: var(--ink-primary);
  flex: none;
}

.head-bar h2 {
  margin: 0;
  flex: 1;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.ai-composer-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 13px;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.ai-composer-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.ai-create-ico {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: #ecf4f2;
  color: var(--teal-700);
  flex: none;
}

.ai-create-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ai-create-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.ai-create-copy small {
  font-size: 11.5px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-unsupported {
  margin: 0;
  font-size: 12px;
  color: var(--ink-muted);
}

.smart-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 24px 12px 14px;
  text-align: center;
}

.smart-empty p {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.empty-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
}

.empty-chip {
  padding: 7px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  box-shadow: var(--card-ring), var(--shadow-xs);
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.ai-spoken {
  padding: 10px 12px;
  border-radius: 12px;
  background: #f5f7f7;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
}

.notify-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.notify-tpl-chip {
  padding: 5px 10px;
  border-radius: 999px;
  background: #ecf4f2;
  color: var(--teal-700);
  font-size: 12px;
  font-weight: 500;
}

.ai-voice-bar {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 100%;
  height: 48px;
  border-radius: 999px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 600;
  touch-action: none;
  box-shadow: 0 6px 18px rgba(25, 94, 90, 0.22);
  transition: background-color 180ms ease, box-shadow 90ms linear, transform 140ms var(--ease-out);
}

.ai-voice-bar > * {
  position: relative;
  z-index: 1;
}

.ai-voice-bar.active {
  background: linear-gradient(135deg, #134a48, var(--teal-700));
  box-shadow:
    0 0 0 calc(3px + var(--vl, 0) * 10px) rgba(38, 174, 155, calc(0.14 + var(--vl, 0) * 0.22)),
    0 6px 20px rgba(19, 74, 72, 0.26);
}

.ai-voice-glow {
  position: absolute !important;
  inset: 0;
  z-index: 0 !important;
  border-radius: inherit;
  pointer-events: none;
  background: radial-gradient(
    ellipse 68% 120% at 50% 50%,
    rgba(96, 224, 202, calc(0.08 + var(--vl, 0) * 0.34)),
    rgba(96, 224, 202, 0) 74%
  );
  transition: opacity 70ms linear;
}

.ai-voice-text {
  letter-spacing: 0.01em;
}

.ai-voice-bar.cancel {
  background: var(--danger-text);
  box-shadow: 0 0 0 5px rgba(190, 58, 50, 0.16);
}

.smart-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px;
}

.sec-head h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--ink-primary);
}

.scene-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.scene-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 98px;
  padding: 13px 14px;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  cursor: pointer;
  transition: transform 140ms var(--ease-out), box-shadow 180ms ease;
}

.scene-card:active {
  transform: scale(0.98);
}

.scene-card.running {
  box-shadow: inset 0 0 0 1px rgba(25, 94, 90, 0.22), var(--shadow-sm);
}

.scene-ico-well {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: #eef5f4;
  color: var(--teal-700);
  transition: background-color 180ms ease, color 180ms ease;
}

.scene-ico-well.running {
  background: var(--teal-700);
  color: #ffffff;
}

.tile-edit-btn {
  position: absolute;
  top: 11px;
  right: 11px;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #f4f6f6;
  color: var(--ink-muted);
}

.scene-copy {
  margin-top: 10px;
  min-width: 0;
}

.scene-copy b {
  display: block;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scene-copy small {
  display: block;
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.group-views button { min-height: 36px; }
.group-heading {
  display: flex;
  width: 100%;
  min-height: 44px;
  align-items: center;
  gap: 8px;
  padding: 0 15px;
  background: rgba(20, 99, 89, 0.045);
  color: #17635b;
  font-size: 14px;
  font-weight: 650;
  text-align: left;
}
.group-heading span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.group-heading small, .group-note { color: var(--ink-muted); font-size: 12px; font-weight: 500; }
.group-heading svg { transform: rotate(-90deg); transition: transform 160ms ease; }
.group-heading[aria-expanded="false"] svg { transform: rotate(180deg); }

.auto-card {
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.auto-section + .auto-section { border-top: 1px solid rgba(18, 42, 46, .08); }
.sensor-heading {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  padding: 14px 15px 4px;
  font-size: 14px;
  font-weight: 650;
  color: #17635b;
}
.compact .auto-main { padding: 9px 4px 10px 36px; }
.compact .auto-copy b { font-size: 14px; white-space: normal; overflow-wrap: anywhere; }
.auto-row.compact::before { left: 36px; }

.auto-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 15px 0 0;
  transition: opacity 160ms ease;
}

.auto-row + .auto-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 15px;
  right: 15px;
  height: 1px;
  background: rgba(18, 42, 46, 0.055);
}

.auto-row.off {
  opacity: 0.68;
}

.auto-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  padding: 14px 4px 14px 15px;
  text-align: left;
}

.auto-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.auto-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.auto-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.switch-input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 44px;
  height: 26px;
  border-radius: 999px;
  background: #dfe5e6;
  flex: none;
  cursor: pointer;
  transition: background-color 180ms ease;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  transition: transform 180ms var(--ease-out);
}

.switch-input:checked {
  background: var(--teal-700);
}

.switch-input:checked::after {
  transform: translateX(18px);
}

.smart-foot {
  display: flex;
  justify-content: center;
  padding-top: 2px;
}

.smart-foot a {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--ink-muted);
}

/* Editor Bottom Sheet */
.smart-mask {
  position: fixed;
  inset: 0;
  z-index: 24;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: sm-fade 160ms ease;
}

.smart-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 14px calc(24px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: sm-rise 220ms var(--ease-out);
}

.sheet-sticky-top {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0 -14px;
  padding: 10px 14px 10px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: rgba(18, 42, 46, 0.14);
  margin: 0 auto;
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 2px;
}

.sheet-head b {
  font-size: 17px;
  font-weight: 700;
  color: var(--ink-primary);
}

.save-btn {
  height: 32px;
  padding: 0 16px;
  border-radius: 999px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
}

.sheet-hint {
  margin: 24px 0;
  text-align: center;
  font-size: 13px;
  color: var(--ink-muted);
}

.sheet-alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 11px 13px;
  border-radius: 14px;
  font-size: 12.5px;
  line-height: 1.45;
}

.sheet-alert.warn {
  background: #faeeed;
  color: var(--danger-text);
}

.sheet-alert.info {
  background: #fcf4e6;
  color: var(--amber-600);
}

.sheet-alert svg {
  flex: none;
  margin-top: 2px;
}

.ed-card {
  padding: 14px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 2px 8px rgba(18, 42, 46, 0.03);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ed-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-muted);
}

.ed-input {
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: #f5f7f7;
  font-size: 14.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.ed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ed-head b {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.ed-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.ed-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 27px;
  padding: 0 10px;
  border-radius: 999px;
  background: #eef5f4;
  color: var(--teal-700);
  font-size: 12px;
  font-weight: 600;
}

.ed-empty {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.rule-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.rule-item {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px 4px 4px;
  border-radius: 12px;
  background: #f6f8f8;
  transition: background-color 140ms ease, box-shadow 140ms ease;
}

.rule-item.editing {
  background: #ecf4f2;
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.34);
}

.rule-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 6px 6px 7px;
  border-radius: 9px;
  text-align: left;
  transition: background-color 140ms ease;
}

.rule-main:active:not(:disabled) {
  background: rgba(18, 42, 46, 0.045);
}

.rule-ico {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: #ffffff;
  color: var(--teal-700);
  flex: none;
}

.rule-text {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
}

.rule-edit-cue {
  color: var(--ink-muted);
  opacity: 0.55;
  flex: none;
}

.rule-item.editing .rule-edit-cue {
  color: var(--teal-700);
  opacity: 1;
}

.rule-del {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  color: var(--ink-muted);
  flex: none;
}

.inline-adder {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 14px;
  background: #f5f7f7;
}

.adder-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.adder-tabs button {
  height: 29px;
  padding: 0 11px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
}

.adder-tabs button.on {
  background: var(--teal-700);
  color: #ffffff;
  font-weight: 600;
}

.adder-fields {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.adder-fields label {
  font-size: 12px;
  color: var(--ink-muted);
}

.ed-select {
  width: 100%;
  height: 38px;
  padding: 0 10px;
  border: 0;
  border-radius: 11px;
  background: #ffffff;
  font-size: 13.5px;
  color: var(--ink-primary);
  box-shadow: inset 0 0 0 1px rgba(18, 42, 46, 0.06);
}

.inline-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.time-sep {
  font-size: 12px;
  color: var(--ink-muted);
  flex: none;
}

.seg-pair,
.seg-triple {
  display: grid;
  gap: 6px;
  padding: 3px;
  border-radius: 11px;
  background: rgba(18, 42, 46, 0.055);
}

.seg-pair { grid-template-columns: repeat(2, 1fr); }
.seg-triple.has-lux { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.seg-triple.has-lux button { padding: 0; font-size: 13px; }
.conflict-note {
  max-height: 42dvh;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 12px;
  border-radius: 14px;
  background: #fff6e6;
  color: #79521a;
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.conflict-note p { margin: 4px 0; }
.rule-decision { margin-bottom: 10px; }
.rule-decision select { margin-top: 4px; }
.seg-triple { grid-template-columns: repeat(3, 1fr); }

.seg-pair button,
.seg-triple button {
  height: 32px;
  border-radius: 9px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-secondary);
}

.seg-pair button.on,
.seg-triple button.on {
  background: #ffffff;
  color: var(--ink-primary);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(18, 42, 46, 0.07);
}

.weekday-row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 5px;
}

.wd-chip {
  height: 30px;
  border-radius: 9px;
  background: #f4f6f6;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
}

.wd-chip.on {
  background: var(--teal-700);
  color: #ffffff;
  font-weight: 600;
}

.bright-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.bright-range {
  width: 100%;
  accent-color: var(--teal-700);
}

.adder-commit {
  height: 36px;
  border-radius: 11px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
}

.ed-footer-actions {
  display: flex;
  gap: 10px;
}

.ed-foot-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 44px;
  border-radius: 16px;
  background: #ffffff;
  color: var(--teal-700);
  font-size: 13.5px;
  font-weight: 600;
  box-shadow: var(--card-ring), var(--shadow-xs);
}

.ed-foot-btn.danger {
  color: var(--danger-text);
}

@keyframes sm-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sm-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>

<style scoped>
.automation-heading{flex-wrap:wrap;row-gap:10px}
.automation-heading :deep(.panel){order:3;width:100%;box-sizing:border-box}
.seg-triple.two-options{grid-template-columns:repeat(2,1fr)}
.ed-card summary{font-size:14px;font-weight:600;cursor:pointer}
.ed-card .inline-row input{min-width:0}
</style>
