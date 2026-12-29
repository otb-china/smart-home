import {computed} from 'vue'
import {cards} from './home'
import {useCardLayout} from './cardLayout'
import {sameConfig} from './automationLighting'

export type ReminderSettings = {mode:'smart'|'phone'|'speaker', speaker:string, speakers?:string[], start:string, end:string}
type Speaker = {notify:string, player:string, sleep:string, sensors:string[]}
export type ReminderRoute = ReminderSettings & {targets:Speaker[]}
const defaults: ReminderSettings = {mode:'smart', speaker:'', start:'22:00', end:'07:00'}
const clock = /^([01]\d|2[0-3]):[0-5]\d$/
const playback = /^notify\.[a-z0-9_]*play_text(?:_[a-z0-9_]+)?$/
export function selectedSpeakers(s: Pick<ReminderSettings, 'speaker' | 'speakers'>): string[] {
  const raw = Array.isArray(s.speakers) ? s.speakers : (s.speaker ? [s.speaker] : [])
  const out: string[] = []
  for (const id of raw) {
    if (playback.test(id) && !out.includes(id)) out.push(id)
  }
  return out
}
export function validReminder(s: ReminderSettings) {
  return s && ['smart','phone','speaker'].includes(s.mode) && clock.test(s.start) && clock.test(s.end) &&
    (s.speaker === '' || playback.test(s.speaker)) &&
    (s.speakers === undefined || (Array.isArray(s.speakers) && s.speakers.every(id => playback.test(id))))
}
const {layout,patch} = useCardLayout()
export const reminderSettings = computed(() => {
  const saved = layout.value.reminder
  return saved && validReminder(saved) ? saved : defaults
})
export function saveReminder(settings:ReminderSettings) {
  if (validReminder(settings)) patch(next => { next.reminder = settings })
}

// 只使用实体所属的 HA 分区，不根据房间名称或其他房间无人推断位置。
export const speakers = computed(() => cards.value.flatMap(card => {
  if (card.brandKey !== 'xiaomi_home' || card.applianceType !== 'media' || card.isLock) return []
  const notify = card.items.find(i => playback.test(i.id))?.id
  const player = card.items.find(i => i.id.startsWith('media_player.'))?.id
  if (!notify || !player) return []
  const sleep = card.items.find(i => /^switch\.[a-z0-9_]*sleep_mode/.test(i.id))?.id ?? ''
  const sensors = cards.value.filter(c => card.areaId && c.areaId === card.areaId && !c.isLock)
    .flatMap(c => c.items.filter(i => i.presence && /^binary_sensor\.[a-z0-9_]+$/.test(i.id)).map(i => i.id))
  return [{label:card.room+' · '+card.name, target:{notify,player,sleep,sensors}}]
}))

export function makeRoute(settings:ReminderSettings):ReminderRoute|undefined {
  if (settings.mode === 'phone') return
  const chosen = settings.mode === 'speaker' ? selectedSpeakers(settings) : []
  const chosenSet = new Set(chosen)
  const targets = speakers.value.map(s=>s.target).filter(t =>
    settings.mode === 'speaker' ? chosenSet.has(t.notify) : t.sensors.length > 0)
  const {mode,start,end}=settings
  const speaker = mode === 'speaker' ? (chosen[0] ?? '') : ''
  return mode === 'speaker' && chosen.length > 1
    ? {mode,speaker,speakers:chosen,start,end,targets}
    : {mode,speaker,start,end,targets}
}

export function routeLabel(route?:ReminderRoute) {
  if (!route) return '手机提醒'
  if (!route.targets.length) return '提醒（当前仅手机）'
  if (route.mode === 'smart') return '智能提醒'
  const chosen = selectedSpeakers(route)
  if (chosen.length > 1) return `手机＋${chosen.length} 台音箱`
  return '手机＋'+(speakers.value.find(s=>s.target.notify===chosen[0])?.label ?? '指定音箱')
}

function available(t:Speaker, smart:boolean) {
  const tests = [
    "states['"+t.notify+"'] is not none", "not is_state('"+t.notify+"', 'unavailable')",
    "states('"+t.player+"') in ['idle','on','paused']",
    "not state_attr('"+t.player+"', 'is_volume_muted')"
  ]
  if (t.sleep) tests.push("is_state('"+t.sleep+"', 'off')")
  if (smart) {
    tests.push("area_id('"+t.player+"') is not none")
    tests.push('('+t.sensors.map(id=>"is_state('"+id+"', 'on') and area_id('"+id+"') == area_id('"+t.player+"')").join(' or ')+')')
  }
  return tests.join(' and ')
}

export function reminderStep(route:ReminderRoute, body:string) {
  const {mode,start,end,targets,speaker} = route
  const chosen = mode === 'speaker' ? selectedSpeakers(route) : []
  const chosenSet = new Set(chosen)
  const canonical: ReminderRoute = {
    mode,
    speaker,
    ...(route.speakers !== undefined ? {speakers: [...route.speakers]} : {}),
    start,
    end,
    targets: targets.map(({notify,player,sleep,sensors})=>({notify,player,sleep,sensors}))
  }
  if (!validReminder(route) || mode==='phone' || !Array.isArray(targets) ||
    !sameConfig(route, canonical) ||
    targets.some(t=>!playback.test(t.notify) || !/^media_player\.[a-z0-9_]+$/.test(t.player) ||
      (t.sleep!=='' && !/^switch\.[a-z0-9_]+$/.test(t.sleep)) ||
      !Array.isArray(t.sensors) || t.sensors.some(id=>!/^binary_sensor\.[a-z0-9_]+$/.test(id)) ||
      (mode==='smart' ? !t.sensors.length : !chosenSet.has(t.notify)))) throw new Error('请重新选择提醒设备')
  if (/\{[{%#]/.test(body)) throw new Error('音箱提醒仅支持普通文本')
  const time = "now().strftime('%H:%M')"
  const quiet = start===end ? 'false' : '('+time+" >= '"+start+"' "+(start>end?'or':'and')+" "+time+" < '"+end+"')"
  const makeChoice = (t:Speaker) => ({
    conditions:[{condition:'template',value_template:'{{ not '+quiet+' and '+available(t,mode==='smart')+' }}'}],
    sequence:[{action:'notify.send_message',target:{entity_id:t.notify},data:{message:JSON.stringify([body])},continue_on_error:true}]
  })
  // 智能模式按顺序最多播报一个有人房间的音箱；固定音箱模式可多选，逐台独立判断是否播报。
  const steps = mode === 'speaker'
    ? targets.map(t => ({choose:[makeChoice(t)],continue_on_error:true}))
    : (targets.length ? [{choose:targets.map(makeChoice),continue_on_error:true}] : [])
  return {alias:'栖光智能提醒',sequence:[
    {variables:{qg_reminder:route}},
    ...steps
  ]}
}

export function readRoute(item:Record<string,unknown>,body:string) {
  try {
    const route = (item.sequence as {variables:{qg_reminder:ReminderRoute}}[])[0]!.variables.qg_reminder
    if (sameConfig(item,reminderStep(route,body))) return route
  } catch { /* 保留外部编辑的步骤为高级配置 */ }
}
