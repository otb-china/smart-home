import {voiceTicket} from './voiceTicket'
import {features, isRestrictedQuery} from './features'
import {electricityAccounts, haScenes, haScripts, lampDisplayName, resolveVacuumRooms, type LightItem, type VacuumItem} from './home'
import type {VoiceCard, VoiceContext} from './voice'
import {
  sanitizeAiActions,
  type AiAction,
  type AiApplianceInfo,
  type AiHomeCatalog,
  type AiIntentResponse
} from '../server/llmIntent'

export type {AiAction, AiHomeCatalog}

function shortRoom(name: string): string {
  const noBrand = name.replace(/\s*·\s*[^·]+$/, '').trim()
  return noBrand.replace(/^\S+\s+/, '').trim() || noBrand || name
}

const SINGLE_PHRASE_MASK = /(先扫后拖|边扫边拖|单双胆|开关机|开关状态|墙壁开关|面板开关|无线开关|冷暖|烧开水|打开看看)/g
const ACTION_VERB_RE = /(打开|开启|点亮|全开|通电|关闭|关掉|关上|熄灭|断电|全关|停掉|调到|调成|设为|设置|调亮|调暗|调暖|调冷|切换|暂停|停止|取消|打扫|清扫|回充|回家|执行)/g
const COMPOUND_CONNECTOR_RE = /(?:并且|并把|并开|并关|并打|并调|并切|并让|并启动|并停止|同时|顺便|顺手|顺带|然后|再把|再帮|再给|再打|再开|再关|再让|再调|再切|另外|还要|以及|并将)/

/**
 * Detect multi-action compound sentences that should bypass single-action local rules
 * and go straight to the LLM intent parser (e.g. "关闭客厅灯并打开客厅灯带").
 */
export function isCompoundCommand(text: string): boolean {
  const masked = text.replace(SINGLE_PHRASE_MASK, '')
  const verbs = masked.match(ACTION_VERB_RE) ?? []
  if (verbs.length >= 2) return true
  if (COMPOUND_CONNECTOR_RE.test(masked) && verbs.length >= 1) return true
  // Explicit opposing state words in one sentence (e.g. "客厅灯关了主卧灯开了")
  const hasOn = /(打开|开启|点亮|开了|开一下)/.test(masked)
  const hasOff = /(关闭|关掉|关上|关了|熄灭|停掉)/.test(masked)
  if (hasOn && hasOff) return true
  return false
}

/**
 * Build a minimal, privacy-safe home device catalog for the LLM prompt.
 * Strictly excludes locks, alarms, presence histories, tokens, and raw entity IDs.
 */
export function buildAiCatalog(viewCards: readonly VoiceCard[], rooms: Map<string, string>): AiHomeCatalog {
  const roomNames = Array.from(rooms.entries())
    .filter(([k]) => k !== '')
    .map(([, name]) => shortRoom(name))

  const lightMap = new Map<string, Set<string>>()
  const appliances: AiApplianceInfo[] = []
  const plugs: {name: string, room: string}[] = []
  const switchRoomSet = new Set<string>()
  const presenceRoomSet = new Set<string>()
  const numericSensorSet = new Set<string>()
  let vacuum: AiHomeCatalog['vacuum']

  for (const acc of electricityAccounts.value) {
    numericSensorSet.add(`${acc.shortName}电费余额`)
  }

  for (const card of viewCards) {
    // Hard privacy/safety exclusion: never expose locks or security sensors to LLM
    if (card.isLock || /门锁|智能锁|报警/.test(card.name)) continue
    const room = shortRoom(rooms.get(card.roomKey) || card.room)

    if (card.hasLamp) {
      const lamps = card.items.filter((i): i is LightItem => !!i.light)
      if (lamps.length) {
        const set = lightMap.get(room) ?? new Set<string>()
        for (const l of lamps) set.add(lampDisplayName(card, l))
        lightMap.set(room, set)
      }
    }

    if (card.isVacuum && !vacuum) {
      const vItem = card.items.find((i): i is VacuumItem => !!i.vacuum)
      if (vItem) {
        const activeMap = card.items.find(i => /活动地图/.test(i.name) && !['unknown', 'unavailable'].includes(i.value))
        const vacRooms = resolveVacuumRooms(card.id, vItem.id, vItem.vacuum.rooms, activeMap?.display)
        vacuum = {name: card.name, rooms: vacRooms.map(r => r.name)}
      }
    }

    if (card.isPlug) {
      plugs.push({name: card.name, room})
    }

    if (card.rockers.some(r => r.toggle)) {
      switchRoomSet.add(room)
    }

    if (card.presence) {
      const sub = card.name.replace(/人在传感器$/, '').trim()
      if (sub && !/^(?:小米|米家|人在|传感器)$/.test(sub)) presenceRoomSet.add(sub)
      else presenceRoomSet.add(room)
    }

    if (!card.isLamp && !card.isPlug && !card.isVacuum && !card.isPrinter && !card.rockers.length) {
      for (const item of card.items) {
        if (!item.id.startsWith('sensor.')) continue
        if ((item.deviceClass === 'humidity' || /湿度/.test(item.name)) && !/目标|设定/.test(item.name)) {
          numericSensorSet.add(`${room}湿度`)
        } else if (item.deviceClass === 'temperature' && !/目标|设定|冷藏|冷冻|水温|室外/.test(item.name)) {
          numericSensorSet.add(`${room}温度`)
        }
      }
    }

    if (card.isBathHeater || card.applianceType) {
      const cli = card.items.find(i => i.climate)
      const presets = card.isBathHeater && cli?.climate?.presetModes.length
        ? cli.climate.presetModes.slice(0, 8)
        : undefined
      appliances.push({
        name: card.name,
        room,
        type: card.isBathHeater ? 'bath_heater' : card.applianceType!,
        ...(presets ? {presets} : {})
      })
    }
  }

  return {
    rooms: Array.from(new Set(roomNames)).slice(0, 24),
    lights: Array.from(lightMap, ([room, names]) => ({room, names: Array.from(names)})),
    ...(vacuum ? {vacuum} : {}),
    appliances: appliances.slice(0, 24),
    plugs: plugs.slice(0, 16),
    switchRooms: Array.from(switchRoomSet).slice(0, 16),
    scenes: [...haScripts.value.map(s => s.name), ...haScenes.value.map(s => s.name)].slice(0, 20),
    ...(electricityAccounts.value.length ? {energyMeters: electricityAccounts.value.map(a => a.shortName).slice(0, 6)} : {}),
    ...(presenceRoomSet.size ? {presenceRooms: Array.from(presenceRoomSet).slice(0, 12)} : {}),
    ...(numericSensorSet.size ? {numericSensors: Array.from(numericSensorSet).slice(0, 16)} : {})
  }
}

function resolveAiEndpoint(): string | null {
  if (!features.cloudAI) return null
  const configured = (import.meta.env.VITE_AI_URL as string | undefined)?.trim()
  if (configured) {
    try {
      const u = new URL(configured)
      const securePage = typeof window !== 'undefined' && window.location.protocol === 'https:'
      if (securePage && u.protocol !== 'https:') return null
      if (!['http:', 'https:'].includes(u.protocol)) return null
      return u.toString()
    } catch {
      return null
    }
  }
  if (import.meta.env.DEV) return '/__smart_home/ai-intent'
  return null
}

export async function requestAiIntent(
  query: string,
  catalog: AiHomeCatalog,
  prevContext?: VoiceContext,
  signal?:AbortSignal
): Promise<AiAction[] | null> {
  if (isRestrictedQuery(query)) return null
  const endpoint = resolveAiEndpoint()
  if (!endpoint) return null

  try {
    const response = await fetch(endpoint, {
        redirect: 'error', credentials: 'omit',
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        ...await voiceTicket(endpoint, 'intent'),
        query,
        catalog,
        ...(prevContext ? {
          prevContext: {
            domain: prevContext.domain,
            room: prevContext.room?.label,
            subject: prevContext.subject,
            action: prevContext.action
          }
        } : {})
      }),
      signal: signal && typeof AbortSignal.any==='function' ? AbortSignal.any([signal,AbortSignal.timeout(8500)]) : AbortSignal.timeout(8500)
    })
    if (!response.ok) return null
    const data = await response.json() as AiIntentResponse
    if (!data || !data.ok || !Array.isArray(data.actions)) return null
    const safe = sanitizeAiActions(data.actions)
    return safe.length ? safe : null
  } catch {
    return null
  }
}
