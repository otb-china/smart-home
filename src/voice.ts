import {features, isRestrictedQuery} from './features'
import {gasAnswer,waterAnswer} from './utilityAccounts'
import {todayCN} from './energyAnalysis'
import {timerCommand} from './voiceTimer'
import {parseDurationSeconds} from './timerSpeech'
import {voiceHomeRequest} from './voiceHome'
import {
  extractCountdownCap,
  extractGenericExtras,
  extractPlugCapabilities,
  extractPrinterInfo
} from './capabilities'
import {formatDurationMinutes} from './entityQuirks'
import {savedPlugLinks} from './preferences'
import {normalizePlugLinks, plugOffConfirmReason} from './plugLinks'
import {
  status, conditions, outdoorWeather, electricityAccounts, utilityAccounts, fetchWeatherForecast, haScenes, haScripts, activateScene, toggleRoomLights, adjustLight, setLightColor, setLightEffect, lampDisplayName,
  setWallGroupPower, setPlugPower, runVacuum, cleanVacuumRooms, resolveVacuumRooms,
  pressButton, toggle, haCallHaService,
  setNumberValue, controlClimate,
  controlWaterHeater, controlFan,
  controlHumidifier, controlCover,
  controlMedia, startRiceCooker,
  startKettleMode, hasHaService, setHaierWaterHeaterTemp,
  type cards, type LightItem, type VacuumItem, type ApplianceType, type WeatherForecastDay
} from './home'
import {buildAiCatalog, isCompoundCommand, requestAiIntent, type AiAction} from './aiIntent'
import {compileAiRuleDraft, isSmartCreationRequest, parseSmartVoiceDraft, type PendingSmartDraft} from './smartDraft'

export type VoiceCard = (typeof cards.value)[number] & {
  roomKey: string
  highlights: string[]
}

export interface VoiceSuggestion {
  label: string
  command: string
}

export interface VoiceContext {
  recent?: Target[]
  pendingPair?: string
  pendingLightRoom?: 'on' | 'off'
  domain?: 'light' | 'vacuum' | 'appliance' | 'plug' | 'switch' | 'presence'
  room?: {key: string, label: string}
  subject?: string
  action?: 'on' | 'off'
}

export interface VoiceReply {
  text: string
  tone: 'ok' | 'info' | 'warn'
  suggestions?: VoiceSuggestion[]
  context?: VoiceContext
  viaAi?: boolean
  smartDraft?: PendingSmartDraft
  drafts?: PendingSmartDraft[]
}

function parseZhSmallInt(raw: string): number | null {
  const digits: Record<string, number> = {零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9}
  if (raw === '一百' || raw === '百') return 100
  if (raw === '十') return 10
  if (raw.includes('十')) {
    const [tens, ones] = raw.split('十')
    const t = tens ? digits[tens] : 1
    const o = ones ? digits[ones] : 0
    if (t === undefined || o === undefined) return null
    return t * 10 + o
  }
  if (raw.length === 1 && digits[raw] !== undefined) return digits[raw]
  return null
}

function normalizeSpokenNumbers(text: string): string {
  return text
    .replace(/百分之([一二两三四五六七八九十零〇百]{1,3})/g, (m, num: string) => {
      const n = parseZhSmallInt(num)
      return n !== null ? `${n}%` : m
    })
    .replace(/([一二两三四五六七八九十零〇百]{1,3})(?=(?:度|℃|°|%|次|遍|档))/g, (m, num: string) => {
      const n = parseZhSmallInt(num)
      return n !== null ? String(n) : m
    })
}

function resolvePlugLinkMaps(viewCards: readonly VoiceCard[]) {
  const links = typeof normalizePlugLinks === 'function'
    ? normalizePlugLinks(savedPlugLinks?.value ?? {}, viewCards)
    : {}
  const boundPlugIds = new Set(Object.keys(links))
  const targetToPlugId = new Map<string, string>()
  for (const [plugId, targetId] of Object.entries(links)) targetToPlugId.set(targetId, plugId)
  return {links, boundPlugIds, targetToPlugId}
}

// 等到 HA 服务返回才确认请求。语音等待截止后不取消、不重发原指令。
class ControlError extends Error {}
async function waitForControl<T>(request:Promise<T> | T) {
  let timer:number|undefined
  const deadline=new Promise<never>((_,reject)=>{
    timer=window.setTimeout(()=>reject(new ControlError('中枢还没回复，请先核对设备状态。')),4000)
  })
  try{
    return await Promise.race([request,deadline])
  }catch(error){
    if(error instanceof ControlError)throw error
    throw new ControlError('请求失败，请检查中枢连接。')
  }finally{
    window.clearTimeout(timer)
  }
}

async function confirmRequest(request:Promise<boolean | undefined | (boolean | undefined)[]> | undefined) {
  const result=await waitForControl(request)
  if(Array.isArray(result)){
    if(!result.length || !result.every(value=>value===true))
      throw new ControlError('灯光调节未全部确认，请核对设备状态。')
  }else if(result!==true)throw new ControlError('操作未确认，请检查设备状态。')
}

function controlWarning(error:unknown):LocalVoiceReply {
  if(!(error instanceof ControlError))throw error
  return {tone:'warn',text:error.message}
}

function normalizeHomophones(text: string): string {
  return text
    .replace(/小(?:柯|磕|刻|壳)(?![以能])/g, '小科')
    .replace(/小可(?![以能爱])/g, '小科')
    .replace(/(?:玉|预|育|雨|遇|御|郁)霸|浴(?:把|爸|罢|吧)/g, '浴霸')
    .replace(/(?:干一|乾衣|甘衣|感衣)机/g, '干衣机')
    .replace(/(?:洗一|细衣|喜衣)机/g, '洗衣机')
    .replace(/(?:热水气|热水起|热睡器)/g, '热水器')
    .replace(/(?:水湖|水胡|水护)/g, '水壶')
    .replace(/电(?:反|范|犯)(锅|煲)/g, '电饭$1')
    .replace(/(?:油眼|有烟|油严)机/g, '油烟机')
    .replace(/(?:家|佳|假|加)(?:湿|师|失|诗)器/g, '加湿器')
    .replace(/(?:静|镜|劲|进)化器/g, '净化器')
    .replace(/(?:少|烧|骚|扫)(?:地|第)机/g, '扫地机')
    .replace(/(?:洗树|洗数|细数|喜树|洗属)区/g, '洗漱区')
    .replace(/(?:主|竹|煮|助)卫/g, '主卫')
    .replace(/(?:客|刻|克|课)卫/g, '客卫')
    .replace(/(?:主|竹|煮)卧/g, '主卧')
    .replace(/(?:南|男|难)卧/g, '南卧')
    .replace(/(?:北|被|背|倍)卧/g, '北卧')
    .replace(/(?:选|悬|旋|宣)关/g, '玄关')
    .replace(/(?:可|克|刻)厅/g, '客厅')
    .replace(/(?:参|残|蚕)厅/g, '餐厅')
    .replace(/(?:除|出|初)房/g, '厨房')
    .replace(/(?:灯|等)(?:带|代|待|袋|戴)/g, '灯带')
    .replace(/(?:同|通|痛|童)灯/g, '筒灯')
    .replace(/(?:设|社|涉)灯/g, '射灯')
    .replace(/(?:掉|调|钓)灯/g, '吊灯')
    .replace(/(?:定|订|钉)灯/g, '顶灯')
    .replace(/(?:分|纷|粉)围灯/g, '氛围灯')
    .replace(/(客厅|主卧|次卧|南卧|北卧|餐厅|厨房|玄关|主卫|客卫|卫生间|洗漱区)等(?=$|[\s和与及跟并再])/g, '$1灯')
    .replace(/(?:横|衡|很)温暖/g, '恒温暖')
    .replace(/(?:报|抱|暴|保)炒/g, '爆炒')
    .replace(/(?:顿|盾|钝)煮/g, '炖煮')
}

function normalize(raw: string) {
  const cleaned = raw
    .normalize('NFKC')
    .trim()
    .replace(/(?<=\p{Script=Han})[\s\u200b]+(?=\p{Script=Han})/gu, '')
    .replace(/[，。！？、,.!?；;：:“”"'`~～]/g, ' ')
    .replace(/^(?:请问?|帮我|麻烦|能不能|可以|小栖|栖光)+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return normalizeSpokenNumbers(normalizeHomophones(cleaned))
}

const explicitTargetRe = /(门锁|智能锁|开门|开锁|解锁|报警|天气|日出|日落|室外温度|电费|用电|电表|阶梯电价|几度电|有人|无人|人在|天然气|燃气|煤气|温湿度|扫地|机器人|地宝|小科|3d打印|打印机|拓竹|浴霸|热水器|水壶|烧水|电饭锅|电饭煲|煮饭|煮粥|洗衣机|干衣机|油烟机|烟机|冰箱|空调|净化器|空气质量|风扇|加湿器|窗帘|晾衣架|音箱|小爱|电视|插座|墙壁开关|面板开关|开关|场景|全屋|全部|所有)/

const VOICE_LIGHT_COLORS: readonly {re: RegExp; label: string; hs: [number, number]}[] = [
  {re: /(绯红|红色|红光|红一点|正红)/, label: '绯红', hs: [350, 78]},
  {re: /(夕阳橙|橙色|橘色|橘红|橙光)/, label: '夕阳橙', hs: [20, 86]},
  {re: /(暖琥珀|琥珀色?|暖黄色?|金黄色?|黄色|黄光)/, label: '暖琥珀', hs: [36, 78]},
  {re: /(森绿|绿色|绿光|青绿)/, label: '森绿', hs: [136, 64]},
  {re: /(青岚|青色|青光|薄荷|水蓝)/, label: '青岚', hs: [174, 68]},
  {re: /(雾海蓝|蓝色|蓝光|海蓝|天蓝|冰蓝)/, label: '雾海蓝', hs: [212, 76]},
  {re: /(熏衣紫|薰衣草|紫色|紫光|浅紫)/, label: '熏衣紫', hs: [268, 64]},
  {re: /(柔粉|粉色|粉红|桃粉|樱花粉|粉光)/, label: '柔粉', hs: [328, 54]}
]
const COLOR_CUE_RE = /(绯红|红色|红光|夕阳橙|橙色|橘色|橙光|暖琥珀|琥珀|暖黄|金黄|黄色|黄光|森绿|绿色|绿光|青岚|青色|薄荷|雾海蓝|蓝色|蓝光|海蓝|天蓝|熏衣紫|薰衣草|紫色|紫光|柔粉|粉色|粉红|桃粉|彩光|灯效)/

function expandWithContext(
  text: string,
  rooms: Map<string, string>,
  prev?: VoiceContext
): string {
  if (!prev || !text || explicitTargetRe.test(text)) return text
  if (/(取消|算了|不要|别)/.test(text)) return text

  const roomsInText = findMatchingRooms(text, rooms)
  if(prev.pendingLightRoom && roomsInText.length===1){
    const room=roomsInText[0]!
    if(text===room.label || text===room.label+'的' || text===room.label+'吧'){
      return (prev.pendingLightRoom==='on'?'打开':'关闭')+room.label+'灯'
    }
  }
  const hasLightWord = /(灯|亮|暗|色温|暖光|冷白|自然光)/.test(text) || COLOR_CUE_RE.test(text)

  // Case 1: User mentioned a new room without repeating device/domain (e.g. "主卧也打开", "厨房呢")
  if (roomsInText.length && !hasLightWord) {
    const roomStr = roomsInText.map(r => r.label).join('')
    const asking = isQuery(text)
    const act = asking ? null : parseAction(text) ?? (/也|顺便|还有|再来|再/.test(text) ? prev.action : null)
    if (prev.domain === 'light') {
      if (asking && !act) return `${roomStr}亮着灯吗`
      if (act) return `${act === 'on' ? '打开' : '关闭'}${roomStr}灯`
    } else if (prev.domain === 'presence') {
      return `${roomStr}有人吗`
    } else if (prev.domain === 'plug' && act) {
      return `${act === 'on' ? '打开' : '关闭'}${roomStr}插座`
    } else if (prev.domain === 'switch' && act) {
      return `${act === 'on' ? '打开' : '关闭'}${roomStr}开关`
    } else if (prev.domain === 'vacuum' && !asking && /打扫|清扫|也扫|再扫|顺便扫/.test(text)) {
      return `让${prev.subject || '小科'}打扫${roomStr}`
    }
    return text
  }

  // Case 2: User omitted both room and device (e.g. "调亮一点", "关掉", "调到55度", "换气", "吸力调到超强")
  if (!roomsInText.length) {
    if (prev.domain === 'light') {
      if(text.includes('灯') && !/^(?:把|将)?(?:这盏|这个|那个|那盏)?灯(?:关掉|打开|关闭|调亮|调暗)/.test(text))return text
      const prefix=prev.room && !prev.subject?.includes(prev.room.label)?prev.room.label:''
      const target = prev.subject ? prefix+prev.subject : (prev.room ? prev.room.label+'灯' : '')
      if(target && /^(?:那|再)?(?:调到|调成|设为|设置为)\s*\d{1,3}%?$/.test(text))return target+'亮度'+text
      if(target && /^(?:它|现在|那它)?(?:还亮着吗|开着吗|亮着吗|什么状态|状态呢)$/.test(text))return target+'亮着吗'
      if (target && (hasLightWord || parseAction(text) || /亮|暗|暖|冷|\d+\s*%/.test(text))) {
        return text.includes('灯') ? `${target}${text}` : `${target} ${text}`
      }
    } else if (prev.domain === 'appliance' && prev.subject) {
      if (parseAction(text) || /(调到|调成|设为|温度|水温|湿度|风速|度|%|暖风|换气|干燥|吹风|除臭|照明|小夜灯|单胆|双胆|抑菌|云智能|爆炒|炖煮|净化|暂停|开始|启动|精煮|快煮|煮粥|静音|睡眠|强力|自动|恒湿)/.test(text)) {
        return `${prev.subject}${text}`
      }
    } else if (prev.domain === 'vacuum' && prev.subject) {
      if (/(吸力|水量|暂停|停止|回充|充电|回家|静音|标准|强劲|超强|先扫后拖|边扫边拖|单拖|扫地|开始|继续)/.test(text)) {
        return `${prev.subject}${text}`
      }
    } else if (prev.domain === 'plug' && prev.subject && parseAction(text)) {
      return `${prev.subject}${text}`
    } else if (prev.domain === 'switch' && prev.room && parseAction(text)) {
      return `${prev.room.label}开关${text}`
    }
  }
  return text
}

function shortRoomName(name: string) {
  return name.replace(/^\S+\s+/, '').trim() || name
}

function parseAction(text: string): 'on' | 'off' | null {
  if (/关闭|关掉|关上|熄灭|断电|全关|停掉|关一下|^关(?=\S)/.test(text) || /关了$|关掉$|关闭$/.test(text)) return 'off'
  if (/打开|开启|点亮|全开|通电|启动|开一下|^开(?=\S)/.test(text) || /开了$|打开$|开启$/.test(text)) return 'on'
  return null
}

function isQuery(text: string) {
  return /哪些|哪儿|哪里|哪个|什么|多少|几度|几点|多久|有没有|吗$|呢$|状态|在哪|怎么样|如何|亮着|开着|还剩|电量|温度|天气/.test(text)
}

function findMatchingRooms(text: string, rooms: Map<string, string>) {
  const matched: {key: string, label: string}[] = []
  const candidates = Array.from(rooms.entries())
    .filter(([k]) => k !== '')
    .map(([key, name]) => ({key, full: name, short: shortRoomName(name)}))
    .sort((a, b) => b.short.length - a.short.length)

  for (const r of candidates) {
    if (text.includes(r.full) || (r.short.length >= 2 && text.includes(r.short))) {
      matched.push({key: r.key, label: r.short})
    }
  }
  return matched
}

function isValidItem(i?: {value: string}) {
  return !!i && !['unknown', 'unavailable'].includes(i.value)
}

function fmtMinsZh(mins: number) {
  const mTotal = Math.max(0, Math.round(mins))
  const h = Math.floor(mTotal / 60)
  const m = mTotal % 60
  if (h && m) return `${h}小时${m}分钟`
  if (h) return `${h}小时`
  return `${m}分钟`
}

function parsePercent(text: string): number | null {
  const m = text.match(/(\d{1,3})\s*%?/)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isInteger(n) || n < 1 || n > 100) return null
  return n
}

function findLampTargets(text: string, viewCards: readonly VoiceCard[], matchedRooms: {key: string, label: string}[]) {
  const allLamps: {item: LightItem, name: string, room: string, roomKey: string}[] = []
  for (const card of viewCards) {
    if (!card.hasLamp) continue
    const items = card.items.filter((i): i is LightItem => !!i.light)
    for (const item of items) {
      allLamps.push({
        item,
        name: lampDisplayName(card, item),
        room: shortRoomName(card.room),
        roomKey: card.roomKey
      })
    }
  }

  // 1. Exact/substring match on specific lamp name (prefer longer names first; prevent "客厅灯带" from also matching "客厅灯")
  const roomSet = new Set(matchedRooms.map(r => r.key))
  const candidatesByName = allLamps
    .filter(l => l.name.length >= 2 && text.includes(l.name))
    .sort((a, b) => b.name.length - a.name.length)
  if (candidatesByName.length) {
    let remaining = text
    const keptNames = new Set<string>()
    for (const name of Array.from(new Set(candidatesByName.map(l => l.name)))) {
      if (remaining.includes(name)) {
        keptNames.add(name)
        remaining = remaining.split(name).join(' ')
      }
    }
    const byName = candidatesByName.filter(l => keptNames.has(l.name))
    // If the user joined targets with 和/与/及/跟 but left an unrecognized chunk (e.g. an unknown ASR typo),
    // flag it so the hybrid router can hand it to the LLM instead of only operating half the request.
    if (/[和与及跟]/.test(text)) {
      const leftover = remaining
        .replace(/(打开|开启|点亮|全开|关闭|关掉|关上|熄灭|全关|停掉|调亮|调暗|调到|调成|设为|设置|亮度|色温|暖光|冷白|自然光|把|将|的|和|与|及|跟|一下|吧|了|都|全|\d+\s*%?|\s)/g, '')
        .trim()
      if (leftover.length >= 2) {
        return {lamps: [] as typeof allLamps, label: '', partialMiss: true}
      }
    }
    const scoped = roomSet.size ? byName.filter(l => roomSet.has(l.roomKey)) : byName
    if (scoped.length) return {lamps: scoped, label: scoped.map(l => l.name).join('、')}
    return {lamps: [] as typeof allLamps, label:''}
  }

  // 2. Fixture keyword + room (e.g. "主卧吊灯", "客厅灯带", "主卧射灯")
  const fixtureKeyword = text.match(/(灯带|吊灯|顶灯|射灯|筒灯|台灯|桌灯|吸顶灯|浴霸灯|氛围灯)/)?.[1]
  if (fixtureKeyword) {
    const pool = roomSet.size ? allLamps.filter(l => roomSet.has(l.roomKey)) : allLamps
    const hit = pool.filter(l => l.name.includes(fixtureKeyword))
    return {lamps: hit, label: hit.map(l => l.room + l.name.replace(l.room, '')).join('、')}
  }

  // 3. Whole-room lights
  if (roomSet.size) {
    const hit = allLamps.filter(l => roomSet.has(l.roomKey))
    return {lamps: hit, label: matchedRooms.map(r => r.label).join('、') + '灯光'}
  }

  // 4. Whole-house lights
  if (/全屋|全部|所有|家里|全都|都/.test(text)) {
    return {lamps: allLamps, label: '全屋灯光'}
  }

  return {lamps: [] as typeof allLamps, label: '', allLamps}
}

const cancelled:VoiceReply={text:'本次语音操作已结束。',tone:'info'}
function inactive(signal?:AbortSignal){
  return signal?.aborted || (typeof document!=='undefined' && document.hidden)
}

type LocalVoiceReply = VoiceReply & {unmatched?: boolean}

// 本地解析与 AI 解析共用同一套灯组筛选、发送和反馈逻辑。
function availableLamp(lamp:{item:LightItem}){
  const item=lamp.item
  return item.toggle && !item.powerBusy && (item.value==='on'||item.value==='off')
}

function batchReply(message:string, skipped:number, unit:string, reason='状态未确认'):LocalVoiceReply {
  return skipped ? {text:message+'另有 '+skipped+' '+unit+reason+'，已跳过。',tone:'warn'}
    : {text:message,tone:'ok'}
}

async function sendLightPower(lamps:{item:LightItem}[], label:string, action:'on'|'off', whole:boolean):Promise<LocalVoiceReply>{
  const available=lamps.filter(availableLamp)
  const skipped=lamps.length-available.length
  if(!available.length)return {tone:'warn',text:label+'的 '+skipped+' 盏灯状态未确认，没有发送指令。'}
  // 全屋只操作需要改变的灯。单灯和指定房间仍可强制发送，以应对状态延迟。
  const targets=whole ? available.filter(l=>l.item.value!==action) : available
  if(!targets.length){
    const state=action==='on'?'开着':'关着'
    return skipped ? batchReply('已确认的 '+available.length+' 盏灯都'+state+'。',skipped,'盏')
      : {tone:'info',text:label+'已经都'+state+'。'}
  }
  await confirmRequest(toggleRoomLights(targets.map(l=>l.item.id),action,!whole))
  const count=lamps.length>1?'向 '+targets.length+' 盏灯':''
  return batchReply(label+'，已'+count+'发送'+(action==='on'?'开灯':'关灯')+'指令。',skipped,'盏')
}

async function runLocalVoiceCommand(
  rawInput: string,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>,
  prevContext?: VoiceContext,
  signal?:AbortSignal
): Promise<LocalVoiceReply> {
  if(inactive(signal))return cancelled
  const baseText = normalize(rawInput)
  if (!baseText) return {text: '请说出一条指令，例如“打开客厅灯”或“哪些房间亮着灯”。', tone: 'info'}
  const text = expandWithContext(baseText, rooms, prevContext)

  if (status.value !== '已连接') {
    return {text: `当前中枢状态为「${status.value}」，暂时无法查询实时状态或执行控制。`, tone: 'warn'}
  }

  // Safety guard: never control locks or alarms via voice
  if (/(门锁|智能锁|开门|开锁|解锁|反锁|报警)/.test(text)) {
    if (isQuery(text) && !parseAction(text)) {
      const lock = viewCards.find(c => /门锁|智能锁/.test(c.name))
      if (!lock) return {text: '未找到门锁设备。', tone: 'info'}
      const battery = lock.items.find(i => (i.battery || i.name.includes('电量')) && !['unknown', 'unavailable'].includes(i.value))
      return {
        text: `${lock.name}（${shortRoomName(lock.room)}）当前在线，共有 ${lock.items.length} 项只读状态${battery ? `，电量 ${battery.display}` : ''}。`,
        tone: 'info'
      }
    }
    return {text: '出于安全考虑，暂不支持通过语音控制门锁或安防报警。', tone: 'warn'}
  }

  const matchedRooms = findMatchingRooms(text, rooms)
  const action = parseAction(text)
  let nextContext: VoiceContext | undefined

  async function handle(): Promise<LocalVoiceReply> {

  // 0. HA One-Tap Scenes & Scripts (query or execute by exact/contains name)
  const allQuickScenes = [...haScripts.value.map(s => ({id: s.id, name: s.name})), ...haScenes.value]
  if (allQuickScenes.length) {
    if (/(有哪些场景|什么场景|查看场景|场景列表)/.test(text)) {
      return {
        text: `当前可用一键场景（${allQuickScenes.length} 个）：${allQuickScenes.map(s => s.name).join('、')}。`,
        tone: 'info',
        suggestions: allQuickScenes.slice(0, 4).map(s => ({label: s.name, command: `执行${s.name}场景`}))
      }
    }
    const strippedScene = text.replace(/^(?:执行|运行|启动|开启|打开|切换|进入|来一个|帮我)/, '').replace(/(?:场景|模式)$/, '').trim()
    const exactScene = allQuickScenes.find(s => {
      const sn = normalize(s.name)
      const snClean = sn.replace(/(?:场景|模式)$/, '')
      return sn === text || sn === strippedScene || (snClean.length >= 2 && snClean === strippedScene)
    })
    const sceneCue = /(场景|模式|执行|启动|进入)/.test(text)
    const matchedScene = exactScene ?? (sceneCue
      ? [...allQuickScenes].sort((a, b) => b.name.length - a.name.length).find(s => s.name.length >= 2 && text.includes(normalize(s.name)))
      : undefined)
    if (matchedScene && !isQuery(text)) {
      const ok = await waitForControl(activateScene(matchedScene.id))
      return ok
        ? {text: `已发送场景指令「${matchedScene.name}」。`, tone: 'ok'}
        : {text: `「${matchedScene.name}」场景执行失败，请检查 HA 连接。`, tone: 'warn'}
    }
  }

function localDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatForecastLine(label: string, day: WeatherForecastDay): string {
  const d = new Date(day.datetime)
  const dateTag = Number.isNaN(d.getTime()) ? '' : `（${d.getMonth() + 1}月${d.getDate()}日）`
  const tempPart = day.templow !== undefined && day.temperature !== undefined
    ? `${Math.round(day.templow)}～${Math.round(day.temperature)}${day.unit}`
    : day.temperature !== undefined
      ? `${Math.round(day.temperature)}${day.unit}`
      : ''
  const rainPart = day.precipitationProbability !== undefined && day.precipitationProbability >= 30
    ? `，降水概率 ${Math.round(day.precipitationProbability)}%`
    : ''
  return `${label}${dateTag}${day.conditionLabel}${tempPart ? ` ${tempPart}` : ''}${rainPart}`
}

function formatForecastReply(label: string, day: WeatherForecastDay, text: string): string {
  const base = formatForecastLine(label, day)
  const asksSnow = /(下雪|有雪)/.test(text)
  const asksRain = /(下雨|有雨|降雨)/.test(text)
  if (asksSnow) {
    const hasSnow = /snow/i.test(day.condition)
    return `${hasSnow ? '会下雪' : '不会下雪'}，${base}。`
  }
  if (asksRain) {
    const hasRain = /rain|pouring|lightning|hail/i.test(day.condition)
    return `${hasRain ? '有雨' : '不会下雨'}，${base}。`
  }
  return `${base}。`
}

async function handleWeatherQuery(text: string): Promise<LocalVoiceReply> {
  const wantsTomorrow = /(明天|明日)/.test(text)
  const wantsDayAfter = /后天/.test(text) && !/大后天/.test(text)
  const wantsDayAfter2 = /大后天/.test(text)
  const weekdayMatch = text.match(/(?:周|星期)([一二三四五六日天])/)
  const wantsWeek = /(未来|这几天|接下来|预报|一周|几日|几天)/.test(text)
  const wantsForecast = wantsTomorrow || wantsDayAfter || wantsDayAfter2 || !!weekdayMatch || wantsWeek

  if (wantsForecast) {
    const days = await fetchWeatherForecast()
    if (!days.length) {
      const nowHint = conditions.value.length ? `当前实时：${conditions.value.join(' · ')}。` : ''
      return {text: `暂未从 HA 获取到未来天气预报。${nowHint}`, tone: 'info'}
    }
    const today = new Date()
    const byDate = new Map<string, WeatherForecastDay>()
    for (const item of days) {
      const parsed = new Date(item.datetime)
      if (!Number.isNaN(parsed.getTime())) byDate.set(localDateKey(parsed), item)
    }
    const pickOffset = (offset: number): WeatherForecastDay | undefined => {
      const target = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
      return byDate.get(localDateKey(target)) ?? days[offset]
    }
    if (wantsTomorrow) {
      const d = pickOffset(1)
      if (d) return {text: formatForecastReply('明天', d, text), tone: 'info'}
    }
    if (wantsDayAfter) {
      const d = pickOffset(2)
      if (d) return {text: formatForecastReply('后天', d, text), tone: 'info'}
    }
    if (wantsDayAfter2) {
      const d = pickOffset(3)
      if (d) return {text: formatForecastReply('大后天', d, text), tone: 'info'}
    }
    if (weekdayMatch) {
      const wdMap: Record<string, number> = {日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6}
      const wantWd = wdMap[weekdayMatch[1]!]
      const hit = days.find(item => {
        const dt = new Date(item.datetime)
        return !Number.isNaN(dt.getTime()) && dt.getDay() === wantWd
      })
      if (hit) return {text: formatForecastReply(`周${weekdayMatch[1]}`, hit, text), tone: 'info'}
    }
    const summary = days.slice(0, 3).map((d, i) => formatForecastLine(i === 0 ? '今天' : i === 1 ? '明天' : '后天', d))
    return {text: `未来天气预报：${summary.join('；')}。`, tone: 'info'}
  }

  if (!conditions.value.length) return {text: '当前未获取到天气或日出日落信息。', tone: 'warn'}
  const w = outdoorWeather.value
  const extras: string[] = []
  if (w?.apparentTemp) extras.push(`体感 ${w.apparentTemp}`)
  if (w?.aqi !== undefined) extras.push(`室外空气质量${w.aqiLabel ? ` ${w.aqiLabel}` : ''}（AQI ${w.aqi}）`)
  else if (w?.aqiLabel) extras.push(`室外空气质量${w.aqiLabel}`)
  if (w?.warning) extras.push(`预警：${w.warning}`)
  const extraStr = extras.length ? `，${extras.join('，')}` : ''
  return {text: `当前天气：${conditions.value.join(' · ')}${extraStr}。`, tone: 'info'}
}

function fmtEnergyNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, '')
}

function fmtIsoDateZh(iso: string): string {
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/)
  return m ? `${Number(m[1])}月${Number(m[2])}日` : iso
}

function handleEnergyQuery(text: string, viewCards: readonly VoiceCard[]): LocalVoiceReply {
  const plugCards = viewCards.filter(c => c.isPlug)
  let totalW = 0
  const drawing: string[] = []
  let powerSensors = 0
  for (const c of plugCards) {
    const pItem = c.items.find(i =>
      i.id.startsWith('sensor.') && isValidItem(i) &&
      /(electric_power|电功率)/i.test(i.id + ' ' + i.name) &&
      !/_p_10_1$|保护|阈值/.test(i.id + ' ' + i.name)
    )
    if (!pItem) continue
    const val = Number.parseFloat(pItem.value)
    if (!Number.isFinite(val)) continue
    powerSensors++
    totalW += val
    if (val >= 1) drawing.push(`${c.name} ${val.toFixed(1)}W`)
  }

  const meters = electricityAccounts.value
  const askPowerOnly = /(实时功率|电功率|功耗|多少瓦|几瓦)/.test(text) && !/(电费|余额|多少度|几度|阶梯|账单)/.test(text)

  if (meters.length && !askPowerOnly) {
    const specific = meters.filter(m => {
      const cleanShort = m.shortName.replace(/\*/g, '').trim()
      const cleanDef = m.defaultShortName.replace(/\*/g, '').trim()
      const tokens = new Set<string>(
        [cleanShort, cleanShort.replace(/^碧桂园/, ''), cleanDef, cleanDef.replace(/^碧桂园/, '')]
          .filter(s => s.length >= 2)
      )
      for (const kw of ['充电桩', '车位', '车库', '住宅', '家里', '家用']) {
        if (cleanShort.includes(kw)) tokens.add(kw)
      }
      return Array.from(tokens).some(tok => text.includes(tok)) || (cleanShort.length === 1 && text.includes(m.shortName))
    })
    const targets = specific.length ? specific : meters
    const askBalance = /(余额|还剩|剩多少|多少钱|欠费)/.test(text) && !/(阶梯|几档|三档|二档|一档)/.test(text)
    const askTier = /(阶梯|电价|第几档|几档|单价|三档|二档|一档)/.test(text)
    const askDaily = /(昨天|昨日|前天|最近|每天|每日|日用电|一天|几度|多少度)/.test(text) && !/(上月|上个月|本月|这个月|月度|账单)/.test(text)
    const askMonth = /(上月|上个月|本月|这个月|月度|历史|账单)/.test(text)

    const lines: string[] = []
    for (const m of targets) {
      const prefix = targets.length > 1 ? `${m.shortName}` : `${m.shortName}`
      if (askTier) {
        const askPrev = /(上月|上个月|上期)/.test(text)
        if (!askPrev && m.monthTierEstimate) {
          const est = m.monthTierEstimate
          const rem = est.nextTier && est.remainingToNext !== undefined
            ? `，距第 ${est.nextTier} 档还剩 ${fmtEnergyNum(est.remainingToNext)} 度`
            : est.exceedTier2 !== undefined
              ? `，已超二档 ${fmtEnergyNum(est.exceedTier2)} 度`
              : ''
          lines.push(
            `${prefix}截至${fmtIsoDateZh(est.throughDate)}已用 ${fmtEnergyNum(est.kwh)} 度，本月估算第 ${est.currentTier} 档（${est.currentPrice} 元每度）${rem}，预估电费 ${fmtEnergyNum(est.estimatedBill)} 元`
          )
        } else if (m.tier) {
          const t = m.tier
          const bits = [
            t.queryMonthLabel ? `${t.queryMonthLabel}账单` : '',
            t.currentTier ? (/^\d+$/.test(t.currentTier) ? `第 ${t.currentTier} 档` : t.currentTier) : '',
            t.currentPrice !== undefined ? `电价 ${t.currentPrice} 元每度` : '',
            t.totalConsumption !== undefined ? `电量 ${fmtEnergyNum(t.totalConsumption)} 度` : '',
            t.totalBill !== undefined ? `电费 ${fmtEnergyNum(t.totalBill)} 元` : ''
          ].filter(Boolean)
          lines.push(`${prefix}：${bits.join('，')}`)
        } else if (m.monthFlatEstimate) {
          const f = m.monthFlatEstimate
          lines.push(
            `${prefix}不执行居民阶梯电价，按近 ${f.sampleMonths} 月账单推算单价约 ${f.unitPrice} 元每度，截至${fmtIsoDateZh(f.throughDate)}已用 ${fmtEnergyNum(f.kwh)} 度，预估电费 ${fmtEnergyNum(f.estimatedBill)} 元`
          )
        } else {
          lines.push(`${prefix}不执行居民阶梯电价`)
        }
        continue
      }

      if (askBalance && !askDaily && !askMonth) {
        if (m.balance !== undefined) {
          lines.push(`${prefix}电费余额 ${fmtEnergyNum(m.balance)} 元${m.lowBalance ? '（余额偏低）' : ''}`)
        } else {
          lines.push(`${prefix}余额暂不可用`)
        }
        continue
      }

      if (askDaily) {
        if (m.latestDay) {
          const dateStr = m.latestDay.date ? fmtIsoDateZh(m.latestDay.date) : '最近一天'
          const r7 = m.recent7Kwh !== undefined ? `，近7天共 ${fmtEnergyNum(m.recent7Kwh)} 度` : ''
          lines.push(`${prefix}最近已出数据为 ${dateStr}，用电 ${fmtEnergyNum(m.latestDay.kwh)} 度${r7}`)
        } else {
          lines.push(`${prefix}暂无每日用电数据`)
        }
        continue
      }

      if (askMonth) {
        const bits: string[] = []
        if (/(本月|这个月)/.test(text) && m.monthDailyKwh !== undefined && m.monthDailyLabel) {
          const estPart = m.monthTierEstimate
            ? `，估算第 ${m.monthTierEstimate.currentTier} 档，预估电费 ${fmtEnergyNum(m.monthTierEstimate.estimatedBill)} 元`
            : m.monthFlatEstimate
              ? `，按 ${m.monthFlatEstimate.unitPrice} 元每度预估电费 ${fmtEnergyNum(m.monthFlatEstimate.estimatedBill)} 元`
              : ''
          bits.push(`${m.monthDailyLabel}已出${m.monthDailyDays ? ` ${m.monthDailyDays} 天` : ''}共 ${fmtEnergyNum(m.monthDailyKwh)} 度${estPart}`)
        }
        if (m.currentBill !== undefined || m.currentPeriodKwh !== undefined) {
          const parts = [
            m.currentPeriodKwh !== undefined ? `${fmtEnergyNum(m.currentPeriodKwh)} 度` : '',
            m.currentBill !== undefined ? `电费 ${fmtEnergyNum(m.currentBill)} 元` : ''
          ].filter(Boolean)
          if (parts.length) bits.push(`本期 ${parts.join('，')}`)
        } else if (m.monthly.length) {
          const last = m.monthly[0]!
          const parts = [
            last.kwh !== undefined ? `${fmtEnergyNum(last.kwh)} 度` : '',
            last.bill !== undefined ? `电费 ${fmtEnergyNum(last.bill)} 元` : ''
          ].filter(Boolean)
          if (parts.length) bits.push(`${last.label} ${parts.join('，')}`)
        } else if (m.tier?.totalBill !== undefined) {
          bits.push(`${m.tier.queryMonthLabel || '上期'}电费 ${fmtEnergyNum(m.tier.totalBill)} 元`)
        } else if (m.monthDailyKwh !== undefined && m.monthDailyLabel) {
          bits.push(`${m.monthDailyLabel}已出共 ${fmtEnergyNum(m.monthDailyKwh)} 度`)
        }
        lines.push(bits.length ? `${prefix}：${bits.join('；')}` : `${prefix}暂无月度账单数据`)
        continue
      }

      // Full concise summary per meter
      const bits: string[] = []
      if (m.balance !== undefined) bits.push(`余额 ${fmtEnergyNum(m.balance)} 元`)
      if (m.latestDay) {
        const dateStr = m.latestDay.date ? fmtIsoDateZh(m.latestDay.date) : '最近'
        bits.push(`${dateStr}用电 ${fmtEnergyNum(m.latestDay.kwh)} 度`)
      }
      if (m.monthDailyKwh !== undefined && m.monthDailyLabel) {
        bits.push(`${m.monthDailyLabel}已出 ${fmtEnergyNum(m.monthDailyKwh)} 度`)
      } else if (m.tier?.totalBill !== undefined) {
        bits.push(`${m.tier.queryMonthLabel || '上期'}电费 ${fmtEnergyNum(m.tier.totalBill)} 元`)
      }
      lines.push(bits.length ? `${prefix}（${bits.join('，')}）` : `${prefix}数据暂不可用`)
    }

    const anyWarn = targets.some(m => m.lowBalance)
    return {
      text: lines.join('；') + '。',
      tone: anyWarn && askBalance ? 'warn' : 'info'
    }
  }

  const extraStats: string[] = []
  for (const c of viewCards) {
    const eItem = c.items.find(i =>
      i.id.startsWith('sensor.') && isValidItem(i) &&
      /(totalelectricityused|累计用电量)/i.test(i.id + ' ' + i.name)
    )
    if (eItem) {
      const val = Number.parseFloat(eItem.value)
      if (Number.isFinite(val)) extraStats.push(`${c.name}累计用电 ${val.toFixed(1)} 度`)
    }
  }

  const available: string[] = []
  if (powerSensors) {
    available.push(
      drawing.length
        ? `${powerSensors} 台智能插座实时总功率 ${totalW.toFixed(1)} W（${drawing.slice(0, 3).join('、')}）`
        : `${powerSensors} 台智能插座实时总功率 ${totalW.toFixed(1)} W`
    )
  }
  available.push(...extraStats)

  if (askPowerOnly && meters.length) {
    return {
      text: available.length
        ? `蒙电e家仅提供按天和月度电费统计，不含全屋实时功率。目前可查：${available.join('，')}。`
        : '蒙电e家仅提供按天和月度电费统计，暂不含全屋实时功率。',
      tone: 'info'
    }
  }

  return {
    text: available.length
      ? `家里暂未接入全屋电表，没有总用电统计。目前可查：${available.join('，')}。`
      : '家里暂未接入全屋电表，目前没有家庭用电统计数据。',
    tone: 'info'
  }
}

  // 1. Weather & Forecast queries
  if (/(天气|日出|日落|室外温度|外面.*度|今天.*度|明天.*度|后天.*度|现在几度|降雨|下雨|下雪)/.test(text)) {
    return handleWeatherQuery(text)
  }

  // 1b. Whole-house energy / electricity stats query (IMPC Energy meters + smart plug fallback)
  if (/(家庭用电|全屋用电|用电统计|电费|电表|阶梯|几档|三档|二档|总用电|耗电|电功率|功耗|用了多少电|用电量|多少度电|几度电)/.test(text) && !/(热水器|洗衣机|干衣机|冰箱|插座)/.test(text)) {
    return handleEnergyQuery(text, viewCards)
  }

  // 2. Presence sensor queries
  if (/(有人|无人|人在)/.test(text)) {
    nextContext = {domain: 'presence', room: matchedRooms[0]}
    const list = viewCards.filter(c => c.presence)
    if (!list.length) return {text: '当前未接入人在传感器。', tone: 'info'}
    const getLabel = (c: VoiceCard) => {
      const shared = list.some(o => o !== c && o.roomKey === c.roomKey)
      return shared ? c.name.replace(/人在传感器$/, '') || c.name : shortRoomName(rooms.get(c.roomKey) || c.room)
    }
    const targetList = matchedRooms.length
      ? list.filter(c => matchedRooms.some(r => r.key === c.roomKey || getLabel(c).includes(r.label)))
      : list
    if (matchedRooms.length && !targetList.length) {
      return {text: `${matchedRooms.map(r => r.label).join('、')}没有接入人在传感器。`, tone: 'info'}
    }
    const occupied = targetList.filter(c => c.presence === '有人').map(getLabel)
    const unknown = targetList.filter(c => c.presence !== '有人' && c.presence !== '无人').map(getLabel)
    if (!occupied.length && !unknown.length) {
      return {text: matchedRooms.length ? `${matchedRooms.map(r => r.label).join('、')}当前无人。` : '目前全部区域均未检测到有人。', tone: 'info'}
    }
    const parts: string[] = []
    if (occupied.length) parts.push(`${occupied.join('、')} 有人`)
    if (unknown.length) parts.push(`${unknown.join('、')} 状态未知`)
    return {text: parts.join('；') + '。', tone: 'info'}
  }

  // 2b. Gas Guard & Indoor Thermometer queries (strictly read-only)
  if (/(天然气|燃气|可燃气体|煤气)/.test(text)) {
    const gas = viewCards.find(c => c.isGasGuard)
    if (!gas) return {text: '当前未接入天然气卫士设备。', tone: 'info'}
    const st = gas.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(工作状态|监测状态|状态$)/.test(i.name))
    const conc = gas.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(天然气浓度|燃气浓度|浓度|%LEL)/i.test(i.name))
    const concStr = conc ? (/lel/i.test(conc.display) ? conc.display : `${conc.display} LEL`) : ''
    return {
      text: `${gas.name}（${shortRoomName(gas.room)}）：${st?.display || '监测正常'}${concStr ? `，当前浓度 ${concStr}` : ''}。`,
      tone: gas.active ? 'warn' : 'info'
    }
  }

  if (/(温湿度计|室内温度|家里温度|室内湿度|家里湿度|玄关温度|玄关湿度)/.test(text) && !/(热水器|水壶|冰箱|空调|加湿器|浴霸)/.test(text)) {
    const thermo = viewCards.find(c => c.isThermometer)
    if (thermo) {
      const t = thermo.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && (i.deviceClass === 'temperature' || /温度/.test(i.name)))
      const h = thermo.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && (i.deviceClass === 'humidity' || /湿度/.test(i.name)))
      const parts = [t && `温度 ${t.display}`, h && `湿度 ${h.display}`].filter(Boolean)
      if (parts.length) return {text: `${shortRoomName(thermo.room)}${thermo.name}：${parts.join('，')}。`, tone: 'info'}
    }
  }

  // 3. Robot Vacuum (Ecovacs) control & query
  const vacuumCard = viewCards.find(c => c.isVacuum)
  const mentionsVacuum = /(扫地|扫地机|机器人|地宝|小科|集尘|清空垃圾桶|回充|回去充电|拖地|边扫边拖|先扫后拖)/.test(text) ||
    (vacuumCard && text.includes(vacuumCard.name))
  if (mentionsVacuum) {
    if (!vacuumCard) return {text: '未找到扫地机器人设备。', tone: 'warn'}
    const vItem = vacuumCard.items.find((i): i is VacuumItem => !!i.vacuum)
    if (!vItem) return {text: `「${vacuumCard.name}」暂不支持控制。`, tone: 'warn'}
    nextContext = {domain: 'vacuum', subject: vacuumCard.name}

    // Query vacuum status
    if (isQuery(text) && !/(开始|启动|打扫|扫地|清扫|拖地|暂停|停止|回充|充电|回家|寻找|找|清空|集尘|吸力|水量|模式)/.test(text)) {
      const battery = vacuumCard.items.find(i => (i.battery || i.name.includes('电池')) && !['unknown', 'unavailable'].includes(i.value))
      const station = vacuumCard.items.find(i => /站点状态|基站状态/.test(i.name) && !['unknown', 'unavailable'].includes(i.value))
      const bits = [
        `状态：${vItem.display}`,
        battery && `电量 ${battery.display}`,
        station && `基站 ${station.display}`
      ].filter(Boolean)
      return {text: `${vacuumCard.name}当前${bits.join('，')}。`, tone: 'info'}
    }

    if (/自动集尘/.test(text) && action) {
      const extras = extractGenericExtras(vacuumCard, {
        online: true, locked: false, toggleEntity: toggle, setNumber: setNumberValue, pressButton
      })
      const autoEmpty = extras.auxToggles.find(t => /自动集尘|auto.?empty/i.test(t.label + ' ' + t.id))
      if (!autoEmpty) return {text: `未找到「${vacuumCard.name}」的自动集尘开关。`, tone: 'warn'}
      if ((action === 'on') === autoEmpty.on) {
        return {text: `${vacuumCard.name}自动集尘已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
      }
      await confirmRequest(toggle(autoEmpty.id))
      return {text: `已发送${action === 'on' ? '开启' : '关闭'}「${vacuumCard.name}」自动集尘指令。`, tone: 'ok'}
    }
    if (/(清空垃圾桶|集尘|倒垃圾)/.test(text)) {
      const btn = vacuumCard.items.find(i => i.pressable)
      if (!btn) return {text: `${vacuumCard.name}暂未找到可用的清空垃圾桶按钮。`, tone: 'warn'}
      await confirmRequest(pressButton(btn.id))
      return {text: `已向「${vacuumCard.name}」发送清空垃圾桶指令。`, tone: 'ok'}
    }
    if (/(回充|充电|回家|回去|结束并返回)/.test(text)) {
      if (vItem.value === 'docked') return {text: `${vacuumCard.name}已经在充电座上了。`, tone: 'info'}
      await confirmRequest(runVacuum(vItem.id, 'stop_and_return',undefined,signal))
      return {text: `已发送指令，让「${vacuumCard.name}」返回充电座。`, tone: 'ok'}
    }
    if (/(寻找|找一下|在哪|叫一声|发声)/.test(text)) {
      await confirmRequest(runVacuum(vItem.id, 'locate'))
      return {text: `已向「${vacuumCard.name}」发送定位发声指令。`, tone: 'ok'}
    }
    if (/暂停/.test(text)) {
      await confirmRequest(runVacuum(vItem.id, 'pause'))
      return {text: `已向「${vacuumCard.name}」发送暂停清扫指令。`, tone: 'ok'}
    }
    if (/停止|结束/.test(text)) {
      await confirmRequest(runVacuum(vItem.id, 'stop'))
      return {text: `已向「${vacuumCard.name}」发送停止任务指令。`, tone: 'ok'}
    }

    // Work mode switch (when HA work_mode entity is enabled)
    const wantsModeChange = /(先扫后拖|边扫边拖|扫拖|单拖|只拖|只扫|纯扫|清洁模式|工作模式|清扫模式)/.test(text)
    if (wantsModeChange && !/(打扫|清扫|开始|启动)/.test(text.replace(/(清扫模式|清洁模式|工作模式)/g, ''))) {
      const modeItem = vacuumCard.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(工作模式|清扫模式|清洁模式|work.?mode)/i.test(i.name))
      if (!modeItem) {
        return {text: `HA 中「${vacuumCard.name}」的工作模式实体尚未启用，请在 HA 设备页启用后再切换清洁模式。`, tone: 'warn'}
      }
      const modeMap: [RegExp, RegExp][] = [
        [/先扫后拖/, /mop_after_vacuum|vacuum_then_mop/i],
        [/边扫边拖|扫拖/, /vacuum_and_mop|sweep_and_mop/i],
        [/单拖|只拖/, /^mop(_only)?$/i],
        [/只扫|纯扫|扫地/, /^(vacuum|sweep)(_only)?$/i]
      ]
      let targetMode = modeItem.choices.find(c => text.toLowerCase().includes(c.toLowerCase()))
      if (!targetMode) {
        for (const [zh, en] of modeMap) {
          if (zh.test(text)) {
            targetMode = modeItem.choices.find(c => en.test(c))
            if (targetMode) break
          }
        }
      }
      if (!targetMode) {
        return {
          text: `请选择「${vacuumCard.name}」要切换的清洁模式：`,
          tone: 'info',
          suggestions: modeItem.choices.map(c => ({label: c, command: `${vacuumCard.name}模式设为${c}`}))
        }
      }
      await confirmRequest(toggle(modeItem.id, targetMode))
      return {text: `已向「${vacuumCard.name}」发送切换清洁模式指令。`, tone: 'ok'}
    }

    // Water level adjustment
    if (/水量|水流/.test(text)) {
      const waterItem = vacuumCard.items.find(i => (i.id.startsWith('number.') || i.id.startsWith('select.')) && i.choices.length > 0 && /(水流级别|水量|water)/i.test(i.name))
      if (!waterItem) return {text: `未找到「${vacuumCard.name}」的水量调节项。`, tone: 'warn'}
      const numMatch = text.match(/(\d{1,2})/)
      if (waterItem.range && numMatch) {
        const val = Number(numMatch[1])
        if (val >= waterItem.range.min && val <= waterItem.range.max) {
          await confirmRequest(toggle(waterItem.id, String(val)))
          return {text: `已发送指令，将「${vacuumCard.name}」水量调至 ${val}。`, tone: 'ok'}
        }
        return {text: `水量范围应在 ${waterItem.range.min}～${waterItem.range.max} 之间。`, tone: 'warn'}
      }
      const targetWater = waterItem.choices.find(c => text.toLowerCase().includes(c.toLowerCase()))
      if (targetWater) {
        await confirmRequest(toggle(waterItem.id, targetWater))
        return {text: `已发送指令，将「${vacuumCard.name}」水量设为 ${targetWater}。`, tone: 'ok'}
      }
      return {text: `请说明具体水量数值${waterItem.range ? `（${waterItem.range.min}～${waterItem.range.max}）` : ''}，例如“小科水量调到20”。`, tone: 'info'}
    }

    if (/吸力/.test(text) && vItem.vacuum.fanSpeeds.length) {
      const speedMap: [RegExp, RegExp][] = [
        [/静音/, /quiet|silent/i],
        [/标准|普通|正常/, /normal|standard/i],
        [/超强|最大/, /max[_+]?plus|max\+|turbo/i],
        [/强劲|强力|高/, /^max$|strong|high/i],
        [/超强|最大/, /^max$/i]
      ]
      let targetSpeed = vItem.vacuum.fanSpeeds.find(s => text.toLowerCase().includes(s.toLowerCase()))
      if (!targetSpeed) {
        for (const [zh, en] of speedMap) {
          if (zh.test(text)) {
            targetSpeed = vItem.vacuum.fanSpeeds.find(s => en.test(s))
            if (targetSpeed) break
          }
        }
      }
      const speedZh: Record<string, string> = {quiet: '静音', silent: '静音', normal: '标准', standard: '标准', max: '强劲', strong: '强劲', max_plus: '超强', 'max+': '超强', turbo: '超强'}
      const speedLabel = (s: string) => speedZh[s.toLowerCase()] ?? s
      if (!targetSpeed) {
        return {
          text: `请选择「${vacuumCard.name}」要切换的吸力档位：`,
          tone: 'info',
          suggestions: vItem.vacuum.fanSpeeds.map(s => ({label: `吸力${speedLabel(s)}`, command: `${vacuumCard.name}吸力设为${speedLabel(s)}`}))
        }
      }
      await confirmRequest(runVacuum(vItem.id, 'set_fan_speed', targetSpeed))
      return {text: `已发送指令，将「${vacuumCard.name}」吸力切换为「${speedLabel(targetSpeed)}」。`, tone: 'ok'}
    }

    // Room-targeted or whole-house cleaning launch
    if (/(开始|启动|打扫|扫地|清扫|扫一下|拖一下|拖地|继续)/.test(text)) {
      const activeMap = vacuumCard.items.find(i => /活动地图/.test(i.name) && !['unknown', 'unavailable'].includes(i.value))
      const vacRooms = resolveVacuumRooms(vacuumCard.id, vItem.id, vItem.vacuum.rooms, activeMap?.display)
      const hitRooms = vacRooms
        .map(r => ({room: r, pos: r.name.length >= 2 ? text.indexOf(r.name) : -1}))
        .filter(x => x.pos >= 0)
        .sort((a, b) => a.pos - b.pos)
        .map(x => x.room)
      const passes = /(两次|2次|两遍|2遍)/.test(text) ? 2 : 1

      if (hitRooms.length) {
        if (!vItem.vacuum.sendCommand) {
          return {text: `「${vacuumCard.name}」暂未标记选区清扫能力。`, tone: 'warn'}
        }
        const ok = await waitForControl(cleanVacuumRooms(vItem.id, hitRooms.map(r => r.id), passes,signal))
        if (!ok) return {text: `未能向「${vacuumCard.name}」发送区域清扫指令，请检查设备连接。`, tone: 'warn'}
        return {text: `已发送指令，让「${vacuumCard.name}」前往打扫${hitRooms.map(r => r.name).join('、')}（${passes} 遍）。`, tone: 'ok'}
      }

      // Guard: if user clearly asked for a specific HA room that wasn't matched on the vacuum map, clarify instead of launching whole-house clean
      if (matchedRooms.length && !/全屋|全部|所有/.test(text) && vacRooms.length) {
        const wanted = matchedRooms.map(r => r.label).join('、')
        return {
          text: `未在「${vacuumCard.name}」地图分区中匹配到「${wanted}」（当前分区：${vacRooms.map(r => r.name).join('、')}）。可在小科面板点「标注房间」补充命名。`,
          tone: 'warn',
          suggestions: vacRooms.slice(0, 4).map(r => ({label: `打扫${r.name}`, command: `让${vacuumCard.name}打扫${r.name}`}))
        }
      }

      await confirmRequest(runVacuum(vItem.id, 'start'))
      return {text: `已发送指令，让「${vacuumCard.name}」开始全屋清扫。`, tone: 'ok'}
    }

    return {
      text: `当前「${vacuumCard.name}」${vItem.display}，你可以这样操作：`,
      tone: 'info',
      suggestions: [
        {label: '打扫餐厅', command: `让${vacuumCard.name}打扫餐厅`},
        {label: '全屋清扫', command: `让${vacuumCard.name}开始扫地`},
        {label: '返回充电', command: `让${vacuumCard.name}回去充电`}
      ]
    }
  }

  // 3b. 3D Printer monitoring query, safe chamber light & guarded linked-plug power (print job remains strictly read-only)
  const printerCard = viewCards.find(c => c.isPrinter)
  if (/(3d\s*打印|打印机|拓竹)/i.test(text) || (printerCard && printerCard.name.length >= 2 && text.includes(printerCard.name))) {
    if (!printerCard) return {text: '当前未接入 3D 打印机监测设备。', tone: 'info'}
    const {targetToPlugId} = resolvePlugLinkMaps(viewCards)
    const linkedPlugId = targetToPlugId.get(printerCard.id)
    const linkedPlugCard = linkedPlugId ? viewCards.find(c => c.id === linkedPlugId) : undefined
    const printerPoweredOff = linkedPlugCard?.plug?.value === 'off'

    // Safe chamber light query & control
    if (/(照明|腔灯|腔体灯|箱灯|灯)/.test(text)) {
      const lampItem = printerCard.items.find(i => i.printerPart === 'lamp')
      if (isQuery(text) && !action) {
        if (printerPoweredOff) return {text: `${printerCard.name}当前已断电，腔体照明已关闭。`, tone: 'info'}
        if (!lampItem || !['on', 'off'].includes(lampItem.value)) {
          return {text: `${printerCard.name}的腔体照明状态当前不可用。`, tone: 'info'}
        }
        return {text: `${printerCard.name}腔体照明目前是${lampItem.value === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
      }
      if (action) {
        if (printerPoweredOff) return {text: `${printerCard.name}当前已断电，无法操作腔体照明。`, tone: 'warn'}
        if (!lampItem || !['on', 'off'].includes(lampItem.value)) {
          return {text: `${printerCard.name}未暴露可控的腔体照明或当前不可用。`, tone: 'warn'}
        }
        if ((action === 'on') === (lampItem.value === 'on')) {
          return {text: `${printerCard.name}照明已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        }
        await waitForControl(haCallHaService('light', action === 'on' ? 'turn_on' : 'turn_off', {}, {entity_id: lampItem.id}))
        return {text: `已发送${action === 'on' ? '打开' : '关闭'}${printerCard.name}照明指令。`, tone: 'ok'}
      }
    }

    // Guarded linked-plug power query & control (blocks power-off while printing or hot nozzle)
    if (linkedPlugCard && /(电源|断电|通电|供电|插座)/.test(text)) {
      if (isQuery(text) && !action) {
        if (!linkedPlugCard.plug?.toggle || !['on', 'off'].includes(linkedPlugCard.plug.value)) {
          return {text: `${printerCard.name}关联电源状态当前不可用。`, tone: 'info'}
        }
        return {text: `${printerCard.name}当前${linkedPlugCard.plug.value === 'on' ? '正在通电' : '已断电'}。`, tone: 'info'}
      }
      if (action) {
        if (!linkedPlugCard.plug?.toggle || !['on', 'off'].includes(linkedPlugCard.plug.value)) {
          return {text: `${printerCard.name}关联电源当前不可用，无法操作。`, tone: 'warn'}
        }
        if ((action === 'on') === (linkedPlugCard.plug.value === 'on')) {
          return {text: `${printerCard.name}电源已经是${action === 'on' ? '通电' : '断电'}状态。`, tone: 'info'}
        }
        if (action === 'off') {
          const warn = typeof plugOffConfirmReason === 'function' ? plugOffConfirmReason(printerCard, true) : null
          if (warn) {
            return {text: `已拦截断电：${warn.message}如需强制断电，请在设备弹窗内手动确认。`, tone: 'warn'}
          }
        }
        await confirmRequest(setPlugPower([linkedPlugCard.id], action))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}${printerCard.name}电源指令。`, tone: 'ok'}
      }
    }

    if (!isQuery(text) && (action || /(开始|启动|暂停|继续|停止|取消|加热|预热)/.test(text))) {
      return {text: '出于安全考虑，栖光对 3D 打印机保持严格只读，暂不支持通过语音控制打印。', tone: 'warn'}
    }
    if (printerPoweredOff) {
      return {text: `${printerCard.name}：当前已断电。`, tone: 'info'}
    }
    const info = extractPrinterInfo(printerCard, true)
    const bits = [
      info.progress !== null ? `${info.stateText}（${info.progress}%）` : info.stateText,
      info.remainText,
      info.layerText,
      ...info.metrics.slice(0, 2).map(m => `${m.label} ${m.value}`),
      info.alertText
    ].filter(Boolean)
    return {
      text: `${printerCard.name}：${bits.join('，')}。${info.hintText ? info.hintText + '。' : ''}`,
      tone: info.tone === 'warn' ? 'warn' : 'info'
    }
  }

  // 4. All Home Appliances query & safe control
  const appliancePatterns: [RegExp, ApplianceType, string][] = [
    [/(浴霸)/, 'climate', '浴霸'],
    [/(电热水器|热水器)/, 'water_heater', '热水器'],
    [/(电水壶|烧水壶|恒温水壶|热水壶|水壶|饮水机|烧开水|烧水)/, 'kettle', '电水壶'],
    [/(电饭锅|电饭煲|饭煲|饭锅|压力锅|精煮饭|快煮饭|煮粥)/, 'cooker', '电饭锅'],
    [/(洗衣机|洗烘)/, 'washer', '洗衣机'],
    [/(干衣机|烘干机|空气洗)/, 'dryer', '干衣机'],
    [/(吸油烟机|抽油烟机|油烟机|烟机)/, 'hood', '吸油烟机'],
    [/(冰箱)/, 'fridge', '冰箱'],
    [/(空调|取暖器|暖风机)/, 'climate', '空调'],
    [/(空气净化器|净化器|空气质量|pm\s*2\.?5)/i, 'fan', '净化器'],
    [/(电风扇|落地扇|循环扇|风扇)/, 'fan', '风扇'],
    [/(加湿器|除湿机)/, 'humidifier', '加湿器'],
    [/(窗帘|晾衣架)/, 'cover', '窗帘'],
    [/(音箱|小爱)/, 'media', '音箱'],
    [/(电视)/, 'media', '电视']
  ]
  const hitAppliance = !/插座|插排|排插|插线板/.test(text)
    ? appliancePatterns.find(([re]) => re.test(text))
    : undefined
  if (hitAppliance) {
    const [, appType, label] = hitAppliance
    const isBathIntent = label === '浴霸'
    const isPurifierIntent = label === '净化器'
    const candidates = isBathIntent
      ? viewCards.filter(c => c.isBathHeater || /浴霸/.test(c.name))
      : isPurifierIntent
        ? viewCards.filter(c => /净化/.test(c.name))
        : label === '音箱'
          ? viewCards.filter(c => c.applianceType === 'media' && /音箱|小爱/.test(c.name))
          : label === '电视'
            ? viewCards.filter(c => c.applianceType === 'media' && /电视/.test(c.name))
            : viewCards.filter(c => (c.applianceType === appType || c.name.includes(label)) && !c.isBathHeater)

    // Disambiguate multiple devices of the same type (e.g. 主卫浴霸 vs 客卫浴霸)
    let device = candidates.find(c => c.name.length >= 2 && text.includes(c.name))
    if (!device && isBathIntent && candidates.length > 1) {
      if (/主卫/.test(text)) device = candidates.find(c => c.name.includes('主卫'))
      else if (/客卫/.test(text)) device = candidates.find(c => c.name.includes('客卫'))
      else if (!isQuery(text)) {
        return {
          text: '卫生间有两台浴霸，请指定要操作哪一台：',
          tone: 'info',
          suggestions: candidates.map(c => ({
            label: c.name,
            command: text.replace(/浴霸/, c.name)
          }))
        }
      }
    }
    if (!device && matchedRooms.length) {
      device = candidates.find(c => matchedRooms.some(r => r.key === c.roomKey))
    }
    device = device ?? candidates[0]
    if (!device) return {text: `未找到「${label}」设备。`, tone: 'warn'}
    nextContext = {
      domain: 'appliance',
      subject: device.name.includes(label) ? device.name : `${device.name}${label}`,
      room: matchedRooms[0] ?? {key: device.roomKey, label: shortRoomName(device.room)},
      action: action ?? undefined
    }

    // 4a. Bath Heater (AUPU climate presets + lamp + night light)
    if (device.isBathHeater) {
      const cli = device.items.find(i => !!i.climate && isValidItem(i))
      const lamp = device.items.find(i => !!i.light && i.toggle)
      const night = device.items.find(i => i.toggle && /小夜灯|夜灯/.test(i.name))
      if (/小夜灯|夜灯/.test(text) && night) {
        const want = action ?? (night.value === 'on' ? 'off' : 'on')
        if (night.value === want) return {text: `${device.name}小夜灯已经是${want === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        await confirmRequest(toggle(night.id))
        return {text: `已发送${want === 'on' ? '开启' : '关闭'}${device.name}小夜灯指令。`, tone: 'ok'}
      }
      if (/(浴霸灯|照明|灯)/.test(text) && lamp) {
        const want = action ?? (lamp.value === 'on' ? 'off' : 'on')
        if (lamp.value === want) return {text: `${device.name}照明已经是${want === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        await confirmRequest(toggle(lamp.id))
        return {text: `已发送${want === 'on' ? '开启' : '关闭'}${device.name}照明指令。`, tone: 'ok'}
      }
      if (cli?.climate) {
        const presetMap: [RegExp, RegExp, string][] = [
          [/暖风|制热|恒温暖|取暖/, /恒温暖|暖风|取暖|制热/, '恒温暖'],
          [/换气|排风|通风/, /换气|排风/, '换气'],
          [/干燥|烘干|除湿/, /干燥|除湿/, '干燥'],
          [/吹风|凉风|送风/, /吹风|送风/, '吹风'],
          [/除臭|除味|净化/, /除臭|净化/, '除臭']
        ]
        for (const [zh, matchOpt, zhName] of presetMap) {
          if (zh.test(text)) {
            if (action === 'off') {
              await confirmRequest(controlClimate(cli.id, 'turn_off'))
              return {text: `已发送关闭${device.name}指令。`, tone: 'ok'}
            }
            const opt = cli.climate.presetModes.find(m => matchOpt.test(m))
            if (opt) {
              const ok = await waitForControl(controlClimate(cli.id, 'preset_mode', opt))
              return ok ? {text: `已发送开启${device.name}「${opt}」指令。`, tone: 'ok'} : {text: `${device.name}切换「${zhName}」失败。`, tone: 'warn'}
            }
          }
        }
        if (action === 'off') {
          await confirmRequest(controlClimate(cli.id, 'turn_off'))
          return {text: `已发送关闭${device.name}指令。`, tone: 'ok'}
        }
      }
      const sum = device.highlights.length ? device.highlights.join('、') : '已关闭'
      return {
        text: `${device.name}当前：${sum}。`,
        tone: 'info',
        suggestions: [
          {label: `${device.name}开暖风`, command: `打开${device.name}暖风`},
          {label: `${device.name}换气`, command: `打开${device.name}换气`},
          {label: `关闭${device.name}`, command: `关闭${device.name}`}
        ]
      }
    }

    // 4b. Rice Cooker (notify.send_message [mode] + cancel button + pan check)
    if (device.applianceType === 'cooker') {
      const statusItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(status|工作状态|运行状态|烹饪状态)/i.test(i.id + ' ' + i.name))
      const noPanItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(no_pan|无锅|有锅)/i.test(i.id + ' ' + i.name))
      const leftItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(left_time|剩余时间|剩余烹饪)/i.test(i.id + ' ' + i.name))
      const cancelBtn = device.items.find(i => i.pressable && /(cancel|停止|取消)/i.test(i.id + ' ' + i.name))
      const startNotify = device.items.find(i => i.id.startsWith('notify.') && /(start_cook|开始烹饪)/i.test(i.id + ' ' + i.name))

      if (/(取消|停止|关掉|关闭)/.test(text) && cancelBtn) {
        await confirmRequest(pressButton(cancelBtn.id))
        return {text: `已发送取消「${device.name}」烹饪指令。`, tone: 'ok'}
      }
      const modeMatch: [RegExp, 1 | 2 | 3, string][] = [
        [/精煮/, 1, '精煮饭'],
        [/快煮/, 2, '快煮饭'],
        [/煮粥|熬粥|稀饭/, 3, '煮粥'],
        [/开始煮饭|煮饭|做饭|启动/, 1, '精煮饭']
      ]
      const hitMode = modeMatch.find(([re]) => re.test(text))
      if (hitMode && !isQuery(text)) {
        if (noPanItem && /nopan|无锅/i.test(noPanItem.value + noPanItem.display)) {
          return {text: `检测到${device.name}未放入内胆，请放好内胆后再启动。`, tone: 'warn'}
        }
        if (!startNotify) return {text: `未找到${device.name}启动服务实体。`, tone: 'warn'}
        const ok = await waitForControl(startRiceCooker(startNotify.id, hitMode[1]))
        return ok
          ? {text: `已发送启动${device.name}「${hitMode[2]}」指令。`, tone: 'ok'}
          : {text: `未能启动${device.name}，请检查连接或是否正在烹饪中。`, tone: 'warn'}
      }
      const leftMins = leftItem ? Number.parseFloat(leftItem.value) : 0
      const leftStr = Number.isFinite(leftMins) && leftMins > 0
        ? `，剩余 ${/s|秒/i.test(leftItem?.unit || '') ? fmtMinsZh(leftMins / 60) : fmtMinsZh(leftMins)}`
        : ''
      return {
        text: `${device.name}当前：${statusItem?.display || '待机中'}${leftStr}。`,
        tone: 'info',
        suggestions: [
          {label: '精煮饭', command: '电饭锅精煮饭'},
          {label: '快煮饭', command: '电饭锅快煮饭'},
          {label: '煮粥', command: '电饭锅煮粥'}
        ]
      }
    }

    // 4c. Kettle (heat_mode / boil_mode text.set_value + stop button + lifting guard)
    if (device.applianceType === 'kettle') {
      const tempItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(temperature|温度|水温)/i.test(i.id + ' ' + i.name))
      const statusItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(status|工作状态|状态$)/i.test(i.id + ' ' + i.name))
      const liftItem = device.items.find(i => i.id.startsWith('binary_sensor.') && /(lifting|提壶|提起)/i.test(i.id + ' ' + i.name))
      const heatText = device.items.find(i => i.id.startsWith('text.') && /(heat_mode|通用模式-加热)/i.test(i.id + ' ' + i.name))
      const boilText = device.items.find(i => i.id.startsWith('text.') && /(boil_mode|通用模式-煮沸)/i.test(i.id + ' ' + i.name))
      const stopBtn = device.items.find(i => i.pressable && /(stop_work|停止)/i.test(i.id + ' ' + i.name))

      if (/(停止|取消|关闭|关掉)/.test(text) && stopBtn) {
        await confirmRequest(pressButton(stopBtn.id))
        return {text: `已发送停止${device.name}加热指令。`, tone: 'ok'}
      }
      const numMatch = text.match(/(\d{2,3})\s*(?:度|℃|°)/)
      const targetTemp = numMatch ? Number(numMatch[1]) : null
      const wantsBoil = /(煮沸|烧开水|烧开|开水|烧水|烧点水)/.test(text) && targetTemp === null
      const wantsHeat = (targetTemp !== null && /(加热|烧到|调到|保温|水壶|烧水)/.test(text)) || /(加热)/.test(text)

      if ((wantsBoil || wantsHeat) && !isQuery(text)) {
        if (liftItem?.value === 'on') {
          return {text: `检测到${device.name}已提壶离开底座，请放回底座后再启动。`, tone: 'warn'}
        }
        if (wantsBoil && boilText) {
          const ok = await waitForControl(startKettleMode(boilText.id, {heatTemp: 99, keepWarm: /保温/.test(text), keepWarmTemp: 45, keepWarmMins: 720}))
          return ok ? {text: `已发送启动${device.name}煮沸烧水指令。`, tone: 'ok'} : {text: `${device.name}启动煮沸失败。`, tone: 'warn'}
        }
        if (heatText) {
          const t = targetTemp ?? 70
          if (t < 40 || t > 99) return {text: '电水壶加热温度需在 40～99°C 之间。', tone: 'warn'}
          const kw = /保温/.test(text)
          const ok = await waitForControl(startKettleMode(heatText.id, {heatTemp: t, keepWarm: kw, keepWarmTemp: t, keepWarmMins: 720}))
          return ok ? {text: `已发送启动${device.name}加热至 ${t}°C${kw ? '并保温' : ''}指令。`, tone: 'ok'} : {text: `${device.name}启动加热失败。`, tone: 'warn'}
        }
      }
      const stStr = liftItem?.value === 'on' ? '已提壶' : (statusItem?.display || '待机中')
      return {
        text: `${device.name}当前：${stStr}${tempItem ? `，水温 ${tempItem.display}` : ''}。`,
        tone: 'info',
        suggestions: [
          {label: '水壶烧开水', command: '电水壶烧开水'},
          {label: '加热到 50°C', command: '电水壶加热到50度'},
          {label: '停止加热', command: '停止电水壶'}
        ]
      }
    }

    // 4d. Haier Water Heater (raw temp 35~80°C + cloud smart guard + half/full tank + switches)
    if (device.applianceType === 'water_heater' && device.brandKey === 'haier') {
      const curTemp = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(currenttemperature|当前温度)/i.test(i.id + ' ' + i.name))
      const tgtTemp = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(targettemperature|目标温度)/i.test(i.id + ' ' + i.name))
      const heatState = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(heatingstatus|保温\/加热功能状态)/i.test(i.id + ' ' + i.name))
      const modeSel = device.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(heatingmode|加热模式)/i.test(i.id + ' ' + i.name))
      const cloudSw = device.items.find(i => i.toggle && /(cloudsmartstatus|云smart|云智能)/i.test(i.id + ' ' + i.name))
      const sterSw = device.items.find(i => i.toggle && /(sterilizationstatus|抑菌模式|抑菌)/i.test(i.id + ' ' + i.name))
      const expSw = device.items.find(i => i.toggle && /(dynamicexpansionstatus|动态增容|超大水量)/i.test(i.id + ' ' + i.name))
      const fastSw = device.items.find(i => i.toggle && /(manual3dstatus|手动3d|水量提升)/i.test(i.id + ' ' + i.name))
      const pwrSw = device.items.find(i => i.toggle && /(onoffstatus|开关机状态)/i.test(i.id + ' ' + i.name))

      // Named feature switches
      const swPairs: [RegExp, typeof cloudSw, string][] = [
        [/云智能|云smart/i, cloudSw, '云智能'],
        [/抑菌|杀菌/, sterSw, '手动抑菌'],
        [/超大水量|动态增容/, expSw, '超大水量'],
        [/水量提升|3d|速热/i, fastSw, '水量提升']
      ]
      for (const [re, sw, swLabel] of swPairs) {
        if (re.test(text) && sw && action) {
          if (sw.value === action) return {text: `电热水器${swLabel}已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
          await confirmRequest(toggle(sw.id))
          return {text: `已发送${action === 'on' ? '开启' : '关闭'}电热水器「${swLabel}」指令。`, tone: 'ok'}
        }
      }

      // Heating mode (单胆/双胆/增容)
      if (modeSel && /(单胆|半胆|双胆|整胆|增容)/.test(text)) {
        const wantOpt = /单胆|半胆/.test(text) ? modeSel.choices.find(c => /半胆|单胆/.test(c))
          : /双胆|整胆/.test(text) ? modeSel.choices.find(c => /整胆|双胆/.test(c))
            : modeSel.choices.find(c => /增容/.test(c))
        if (wantOpt) {
          await confirmRequest(toggle(modeSel.id, wantOpt))
          return {text: `已发送指令，将电热水器加热模式切换为「${wantOpt}」。`, tone: 'ok'}
        }
      }

      // Target temperature (35~80°C via haier.send_raw_command)
      const tempMatch = text.match(/(\d{2})\s*(?:度|℃|°)/)
      if (tempMatch && /(调到|调成|设为|设置|温度|水温|烧到)/.test(text)) {
        const t = Number(tempMatch[1])
        if (t < 35 || t > 80) return {text: '电热水器目标水温需在 35～80°C 之间。', tone: 'warn'}
        if (cloudSw?.value === 'on') {
          return {
            text: '电热水器当前开启了「云智能」自动控温，请先关闭云智能再手动调温。',
            tone: 'warn',
            suggestions: [{label: '关闭热水器云智能', command: '关闭电热水器云智能'}]
          }
        }
        if (!(await hasHaService('haier', 'send_raw_command'))) {
          return {text: '当前 HA 海尔集成未开放调温服务接口，请在海尔智家 App 中调节。', tone: 'warn'}
        }
        if(inactive(signal))return cancelled
        const ok = await waitForControl(setHaierWaterHeaterTemp(device.id, t))
        return ok
          ? {text: `已发送指令，将电热水器目标水温设为 ${t}°C。`, tone: 'ok'}
          : {text: '调温指令发送失败，请确认设备在线。', tone: 'warn'}
      }

      // Power toggle
      if (action && pwrSw) {
        if (pwrSw.value === action) return {text: `电热水器已经是${action === 'on' ? '开机' : '关机'}状态。`, tone: 'info'}
        await confirmRequest(toggle(pwrSw.id))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}电热水器指令。`, tone: 'ok'}
      }

      const bits = [
        pwrSw?.value === 'off' ? '已关机' : (heatState?.display || '运行中'),
        curTemp && `当前水温 ${curTemp.display}`,
        tgtTemp && `目标 ${tgtTemp.display}`,
        modeSel && isValidItem(modeSel) && modeSel.value !== '未设置' && modeSel.display,
        cloudSw?.value === 'on' && '云智能开'
      ].filter(Boolean)
      return {
        text: `电热水器：${bits.join('，')}。`,
        tone: 'info',
        suggestions: [
          {label: '调到 55°C', command: '把电热水器调到55度'},
          {label: '切换整胆加热', command: '电热水器切换双胆'},
          {label: '开启手动抑菌', command: '开启电热水器抑菌'}
        ]
      }
    }

    // 4e. Haier Fridge (3-zone temps + doors + manual sterilization buttons)
    if (device.applianceType === 'fridge' && device.brandKey === 'haier') {
      const onBtn = device.items.find(i => i.pressable && /(refsterilizationforcedon|强制开启.*杀菌)/i.test(i.id + ' ' + i.name))
      const offBtn = device.items.find(i => i.pressable && /(refsterilizationforcedoff|强制关闭.*杀菌)/i.test(i.id + ' ' + i.name))
      if (/(净化|杀菌|除菌|净味)/.test(text) && action) {
        const btn = action === 'on' ? onBtn : offBtn
        if (!btn) return {text: `未找到冰箱${action === 'on' ? '开启' : '关闭'}净化按钮。`, tone: 'warn'}
        await confirmRequest(pressButton(btn.id))
        return {text: `已发送${action === 'on' ? '手动开启' : '关闭'}冰箱冷藏室净化指令。`, tone: 'ok'}
      }
      const refT = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /冷藏室显示温度/.test(i.name))
      const varT = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /珍品变温/.test(i.name))
      const frzT = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /冷冻室显示温度/.test(i.name))
      const openDoors = device.items.filter(i => i.id.startsWith('binary_sensor.') && /门.*开关状态/.test(i.name) && i.value === 'on')
      const sterStatus = device.items.find(i => i.id.startsWith('binary_sensor.') && /冷藏杀菌/.test(i.name))
      const parts = [
        refT && `冷藏 ${refT.display}`,
        varT && `变温 ${varT.display}`,
        frzT && `冷冻 ${frzT.display}`,
        openDoors.length ? `有 ${openDoors.length} 扇门未关` : '箱门均已关好',
        sterStatus?.value === 'on' && '正在净化'
      ].filter(Boolean)
      return {
        text: `冰箱：${parts.join('，')}。`,
        tone: openDoors.length ? 'warn' : 'info',
        suggestions: [{label: '开启冰箱净化', command: '冰箱开启净化'}]
      }
    }

    // 4f. Haier Range Hood (power, light, working mode, smart wind gear; no smart-ventilation trigger)
    if (device.applianceType === 'hood' && device.brandKey === 'haier') {
      if (/智能换气|换气/.test(text) && action) {
        return {text: '海尔油烟机智能换气需在海尔智家 App 设置定时开始时间，暂不支持单点触发。', tone: 'warn'}
      }
      const pwrSw = device.items.find(i => i.toggle && /(onoffstatus|开关机状态)/.test(i.id + ' ' + i.name))
      const lightSw = device.items.find(i => i.toggle && /(lightstatus|照明状态)/.test(i.id + ' ' + i.name))
      const modeSel = device.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(workingmode|工作模式)/.test(i.id + ' ' + i.name))
      const windSel = device.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(smartwindlevel|智慧风档位)/.test(i.id + ' ' + i.name))

      if (/(照明|灯)/.test(text) && lightSw && action) {
        if (lightSw.value === action) return {text: `油烟机照明已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        await confirmRequest(toggle(lightSw.id))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}油烟机照明指令。`, tone: 'ok'}
      }
      if (windSel && /(爆炒|智慧风|炖煮)/.test(text)) {
        const want = /爆炒/.test(text) ? '爆炒' : /炖煮/.test(text) ? '炖煮' : '智慧风'
        const opt = windSel.choices.find(c => c.includes(want))
        if (opt) {
          await confirmRequest(toggle(windSel.id, opt))
          return {text: `已发送指令，将油烟机风档切换为「${opt}」。`, tone: 'ok'}
        }
      }
      if (modeSel && /(静音|低噪音|标准|正常|自定义|定制)/.test(text)) {
        const opt = /静音|低噪音/.test(text) ? modeSel.choices.find(c => /静音|低噪音/.test(c))
          : /自定义|定制/.test(text) ? modeSel.choices.find(c => /自定义|定制/.test(c))
            : modeSel.choices.find(c => /标准|正常/.test(c))
        if (opt) {
          await confirmRequest(toggle(modeSel.id, opt))
          return {text: `已发送指令，将油烟机模式切换为「${opt}」。`, tone: 'ok'}
        }
      }
      if (action && pwrSw) {
        if (pwrSw.value === action) return {text: `吸油烟机已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        await confirmRequest(toggle(pwrSw.id))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}吸油烟机指令。`, tone: 'ok'}
      }
      return {
        text: `吸油烟机：${pwrSw?.value === 'on' ? '运行中' : '已关机'}，照明${lightSw?.value === 'on' ? '开启' : '关闭'}${modeSel && isValidItem(modeSel) ? `，${modeSel.display}` : ''}。`,
        tone: 'info',
        suggestions: [
          {label: '打开油烟机', command: '打开油烟机'},
          {label: '打开油烟机照明', command: '打开油烟机照明'},
          {label: '切到爆炒档', command: '油烟机爆炒'}
        ]
      }
    }

    // 4g. Haier Dryer & Washer (power + program + start/pause + door safety guard + remaining time)
    if ((device.applianceType === 'dryer' || device.applianceType === 'washer') && device.brandKey === 'haier') {
      const isDryer = device.applianceType === 'dryer'
      const pwrSw = device.items.find(i => i.toggle && /(onoffstatus|开关机状态)/.test(i.id + ' ' + i.name))
      const runSel = device.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(runningmode_sel|运行状态)/.test(i.id + ' ' + i.name))
      const doorItem = device.items.find(i => i.id.startsWith('binary_sensor.') && /(doorswitchstatus|doorstatus$|门开关状态|筒门状态)/.test(i.id + ' ' + i.name))
      const phaseItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(cyclephase|程序运行节点|洗涤阶段)/.test(i.id + ' ' + i.name))
      const progSel = isDryer ? device.items.find(i => i.id.startsWith('select.') && i.choices.length > 0 && /(drycycle_sel|干燥程序)/.test(i.id + ' ' + i.name)) : undefined
      const progSensor = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && (isDryer ? /(drycycle$|干燥程序)/ : /(laundrycycle$|洗衣程序)/).test(i.id + ' ' + i.name))

      // Dryer program selection
      if (isDryer && progSel && !isQuery(text)) {
        const hitProg = progSel.choices.find(c => c.length >= 2 && text.includes(c))
        if (hitProg) {
          if (pwrSw?.value !== 'on') {
            return {
              text: `${device.name}当前已关机，请先开机后再切换「${hitProg}」程序。`,
              tone: 'warn',
              suggestions: [{label: `打开${device.name}`, command: `打开${device.name}`}]
            }
          }
          await confirmRequest(toggle(progSel.id, hitProg))
          return {text: `已发送指令，将${device.name}程序切换为「${hitProg}」。`, tone: 'ok'}
        }
      }

      // Helper toggles
      const helperPairs: [RegExp, RegExp, string][] = isDryer
        ? [[/快烘/, /fastdrystatus|快烘/, '快烘'], [/除菌/, /sterilizationstatus|除菌/, '除菌']]
        : [
            [/加速洗/, /speedupstatus|加速洗/, '加速洗'],
            [/夜间洗/, /nightwashstatus|夜间洗/, '夜间洗'],
            [/蒸汽洗/, /steamwashstatus|蒸汽洗/, '蒸汽洗'],
            [/新风/, /freshair|新风/, '新风防皱']
          ]
      for (const [textRe, entRe, hLabel] of helperPairs) {
        if (textRe.test(text) && action) {
          const sw = device.items.find(i => i.toggle && entRe.test(i.id + ' ' + i.name))
          if (sw) {
            if (sw.value === action) return {text: `${device.name}${hLabel}已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
            await confirmRequest(toggle(sw.id))
            return {text: `已发送${action === 'on' ? '开启' : '关闭'}${device.name}「${hLabel}」指令。`, tone: 'ok'}
          }
        }
      }

      // Start / Pause cycle
      if (runSel && /(暂停|开始烘干|开始洗|开始运行|启动烘干|启动洗|开始)/.test(text) && !/开机|关机|关闭/.test(text)) {
        const wantPause = /暂停/.test(text)
        if (pwrSw?.value !== 'on') {
          return {
            text: `${device.name}当前已关机，请先开机后再启动。`,
            tone: 'warn',
            suggestions: [{label: `打开${device.name}`, command: `打开${device.name}`}]
          }
        }
        if (!wantPause && doorItem?.value === 'on') {
          return {text: `检测到${device.name}${isDryer ? '舱门' : '筒门'}未关，请先关门后再启动。`, tone: 'warn'}
        }
        const targetOpt = wantPause ? '暂停' : '启动'
        if (runSel.choices.includes(targetOpt)) {
          await confirmRequest(toggle(runSel.id, targetOpt))
          return {text: `已向${device.name}发送「${wantPause ? '暂停' : '开始'}」指令。`, tone: 'ok'}
        }
      }

      // Power on/off
      if (action && pwrSw) {
        if (pwrSw.value === action) return {text: `${device.name}已经是${action === 'on' ? '开机' : '关机'}状态。`, tone: 'info'}
        await confirmRequest(toggle(pwrSw.id))
        return {text: `已发送${action === 'on' ? '开机' : '关机'}${device.name}指令。`, tone: 'ok'}
      }

      // Status query
      const isOn = pwrSw?.value === 'on'
      let remainStr = ''
      if (isOn) {
        if (isDryer) {
          const dryItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(remainingdrytime|剩余定时时间)/.test(i.id + ' ' + i.name))
          const dm = dryItem ? Number.parseFloat(dryItem.value) : 0
          if (Number.isFinite(dm) && dm > 0) remainStr = `剩余 ${fmtMinsZh(dm)}`
        } else {
          const hh = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(remainingtimehh|时间小时)/.test(i.id + ' ' + i.name))
          const mm = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && /(remainingtimemm|时间分钟)/.test(i.id + ' ' + i.name))
          const total = (hh ? Math.max(0, Math.round(Number.parseFloat(hh.value) || 0)) : 0) * 60 +
            (mm ? Math.max(0, Math.round(Number.parseFloat(mm.value) || 0)) : 0)
          if (total > 0) remainStr = `剩余 ${fmtMinsZh(total)}`
        }
      }
      const progName = (progSel && isValidItem(progSel) ? progSel.display : progSensor?.display) || ''
      const bits = [
        !isOn ? '已关机' : (phaseItem && !/待机|未启动/.test(phaseItem.display) ? phaseItem.display : (runSel?.value === '启动' ? (isDryer ? '烘干中' : '洗涤中') : '待机中')),
        progName && `程序 ${progName}`,
        remainStr,
        doorItem?.value === 'on' ? `${isDryer ? '舱门' : '筒门'}未关` : '门已关好'
      ].filter(Boolean)
      return {
        text: `${device.name}：${bits.join('，')}。`,
        tone: doorItem?.value === 'on' ? 'warn' : 'info',
        suggestions: isOn
          ? [{label: `启动${device.name}`, command: `开始${device.name}`}, {label: `关闭${device.name}`, command: `关闭${device.name}`}]
          : [{label: `打开${device.name}`, command: `打开${device.name}`}]
      }
    }

    // 4h. Air Purifier UV / Lights / Ambient Light / Mode & Air Quality Query
    if (isPurifierIntent || /净化/.test(device.name)) {
      const pmItem = device.items.find(i => i.id.startsWith('sensor.') && isValidItem(i) && (i.deviceClass === 'pm25' || /pm\s*2\.?5/i.test(i.name)))
      const fan = device.items.find(i => !!i.fan)
      if (/(uv|紫外|杀菌|除菌)/i.test(text) && action) {
        const sw = device.items.find(i => i.toggle && /(uv|紫外|杀菌|除菌)/i.test(i.id + ' ' + i.name))
        if (sw) {
          if (sw.value === action) return {text: `${device.name} UV 杀菌已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
          await confirmRequest(toggle(sw.id))
          return {text: `已发送${action === 'on' ? '开启' : '关闭'}${device.name} UV 杀菌指令。`, tone: 'ok'}
        }
      }
      if (/氛围灯/.test(text) && action) {
        const sw = device.items.find(i => i.toggle && /氛围灯|氛围/.test(i.name))
        if (sw) {
          if (sw.value === action) return {text: `${device.name}氛围灯已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
          await confirmRequest(toggle(sw.id))
          return {text: `已发送${action === 'on' ? '开启' : '关闭'}${device.name}氛围灯指令。`, tone: 'ok'}
        }
      }
      if (/(灯光|指示灯|屏显|灯)/.test(text) && action) {
        const sw = device.items.find(i => i.toggle && /(指示灯|灯光|屏显|屏幕)/.test(i.name) && !/氛围/.test(i.name))
        if (sw) {
          if (sw.value === action) return {text: `${device.name}灯光已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
          await confirmRequest(toggle(sw.id))
          return {text: `已发送${action === 'on' ? '开启' : '关闭'}${device.name}灯光指令。`, tone: 'ok'}
        }
      }
      if (fan?.fan?.presetModes.length && /(自动|睡眠|强力|最爱|手动|静音)/.test(text)) {
        const mWord = text.match(/(自动|睡眠|强力|最爱|手动|静音)/)?.[1] ?? ''
        const mapRe: Record<string, RegExp> = {自动: /auto|自动/i, 睡眠: /sleep|睡眠/i, 强力: /strong|turbo|high|强力/i, 最爱: /favorite|最爱/i, 手动: /manual|手动/i, 静音: /silent|quiet|静音/i}
        const opt = fan.fan.presetModes.find(m => mapRe[mWord]?.test(m))
        if (opt) {
          await confirmRequest(controlFan(fan.id, 'preset_mode', opt))
          return {text: `已发送指令，将${device.name}切换为「${mWord}」模式。`, tone: 'ok'}
        }
      }
      if (isQuery(text) && !action) {
        const pmVal = pmItem ? Number.parseFloat(pmItem.value) : NaN
        const grade = Number.isFinite(pmVal) ? (pmVal <= 35 ? '优' : pmVal <= 75 ? '良' : pmVal <= 115 ? '轻度污染' : '较差') : ''
        return {
          text: `${device.name}（${shortRoomName(device.room)}）：${fan?.fan?.on ? '运行中' : '已关闭'}${Number.isFinite(pmVal) ? `，空气质量${grade}（PM2.5 ${Math.round(pmVal)}）` : ''}。`,
          tone: 'info'
        }
      }
    }

    // 4i. Humidifier mode switch & humidity query
    if (device.applianceType === 'humidifier') {
      const hum = device.items.find(i => !!i.humidifier)
      if (hum?.humidifier && /(恒湿|强力|睡眠|自动|静音|模式)/.test(text) && !isQuery(text)) {
        const mWord = text.match(/(恒湿|强力|睡眠|自动|静音)/)?.[1] ?? ''
        const mapRe: Record<string, RegExp> = {恒湿: /const|恒湿/i, 强力: /strong|high|强力/i, 睡眠: /sleep|睡眠/i, 自动: /auto|自动/i, 静音: /silent|quiet|静音/i}
        const opt = hum.humidifier.modes.find(m => mapRe[mWord]?.test(m))
        if (opt) {
          await confirmRequest(controlHumidifier(hum.id, 'mode', opt))
          return {text: `已发送指令，将${device.name}切换为「${mWord}」模式。`, tone: 'ok'}
        }
      }
    }

    // Temperature or numeric setting (e.g. "空调调到26度", "加湿器湿度调到55%", "净化器风速调到60%")
    const numValMatch = text.match(/(-?\d{1,3})\s*(?:度|℃|°|%)/)
    const targetNum = numValMatch ? Number(numValMatch[1]) : null
    if (targetNum !== null && /(调到|调成|设为|设置|温度|保温|湿度|风速|开到)/.test(text)) {
      const cli = device.items.find(i => i.climate)
      if (cli?.climate?.canTargetTemp && /度|℃|°|温度/.test(text)) {
        const ok = await waitForControl(controlClimate(cli.id, 'temperature', targetNum))
        return ok
          ? {text: `已发送指令，将${device.name}目标温度设为 ${targetNum}°C。`, tone: 'ok'}
          : {text: `目标温度需在 ${cli.climate.minTemp}～${cli.climate.maxTemp}°C 之间。`, tone: 'warn'}
      }
      const wh = device.items.find(i => i.waterHeater)
      if (wh?.waterHeater?.canTargetTemp && /度|℃|°|温度/.test(text)) {
        const ok = await waitForControl(controlWaterHeater(wh.id, 'temperature', targetNum))
        return ok
          ? {text: `已发送指令，将${device.name}目标水温设为 ${targetNum}°C。`, tone: 'ok'}
          : {text: `目标水温需在 ${wh.waterHeater.minTemp}～${wh.waterHeater.maxTemp}°C 之间。`, tone: 'warn'}
      }
      const hum = device.items.find(i => i.humidifier)
      if (hum?.humidifier && /%|湿度/.test(text)) {
        const ok = await waitForControl(controlHumidifier(hum.id, 'humidity', targetNum))
        return ok
          ? {text: `已发送指令，将${device.name}目标湿度设为 ${targetNum}%。`, tone: 'ok'}
          : {text: `目标湿度需在 ${hum.humidifier.minHumidity}～${hum.humidifier.maxHumidity}% 之间。`, tone: 'warn'}
      }
      const fan = device.items.find(i => i.fan)
      if (fan?.fan?.canSpeed && /%|风速/.test(text)) {
        const ok = await waitForControl(controlFan(fan.id, 'percentage', targetNum))
        return ok
          ? {text: `已发送指令，将${device.name}风速调至 ${targetNum}%。`, tone: 'ok'}
          : {text: '风速需在 0～100% 之间。', tone: 'warn'}
      }
      const cv = device.items.find(i => i.cover)
      if (cv?.cover?.canPosition && /%|开到/.test(text)) {
        const ok = await waitForControl(controlCover(cv.id, 'set_cover_position', targetNum))
        return ok
          ? {text: `已发送指令，将${device.name}位置调至 ${targetNum}%。`, tone: 'ok'}
          : {text: '位置需在 0～100% 之间。', tone: 'warn'}
      }
      const numItem = device.items.find(i =>
        i.id.startsWith('number.') && !!i.range && (
          (/冷藏/.test(text) && /冷藏/.test(i.name)) ||
          (/冷冻/.test(text) && /冷冻/.test(i.name)) ||
          (/保温/.test(text) && /保温/.test(i.name)) ||
          /温度|水温/.test(i.name)
        )
      ) ?? device.items.find(i => i.id.startsWith('number.') && !!i.range)
      if (numItem?.range) {
        const ok = await waitForControl(setNumberValue(numItem.id, targetNum))
        return ok
          ? {text: `已发送指令，将「${numItem.name}」设为 ${targetNum}${numItem.range.unit}。`, tone: 'ok'}
          : {text: `「${numItem.name}」可调范围为 ${numItem.range.min}～${numItem.range.max}${numItem.range.unit}。`, tone: 'warn'}
      }
    }

    // Cover open/close/stop
    const coverItem = device.items.find(i => i.cover)
    if (coverItem && (action || /暂停|停止/.test(text))) {
      const act = /暂停|停止/.test(text) ? 'stop_cover' : action === 'on' ? 'open_cover' : 'close_cover'
      const ok = await waitForControl(controlCover(coverItem.id, act))
      return ok
        ? {text: `已向「${device.name}」发送${act === 'stop_cover' ? '暂停' : act === 'open_cover' ? '打开' : '关闭'}指令。`, tone: 'ok'}
        : {text: `「${device.name}」当前无法执行该操作。`, tone: 'warn'}
    }

    // Media player input source switch (e.g. "把电视切换到 HDMI 2" / "音箱输入源切到蓝牙")
    const mpSourceItem = device.items.find(i => i.media?.canSelectSource && i.media.sourceList.length)
    if (mpSourceItem?.media && /(切换|切到|调到|输入源|信号源|hdmi|蓝牙|光纤)/i.test(text)) {
      const normText = text.toLowerCase().replace(/\s+/g, '')
      const matchedSource = mpSourceItem.media.sourceList.find(s => {
        const normS = s.toLowerCase().replace(/\s+/g, '')
        return normS.length >= 2 && normText.includes(normS)
      })
      if (matchedSource) {
        const ok = await waitForControl(controlMedia(mpSourceItem.id, 'select_source', matchedSource))
        return ok
          ? {text: `已将「${device.name}」输入源切换为「${matchedSource}」。`, tone: 'ok'}
          : {text: `「${device.name}」当前已是「${matchedSource}」或无法切换。`, tone: 'info'}
      }
    }

    // Power / feature toggle / start-stop button
    if (action || /暂停|停止|取消/.test(text)) {
      const cli = device.items.find(i => i.climate)
      if (cli && action) {
        const ok = await waitForControl(controlClimate(cli.id, action === 'on' ? 'turn_on' : 'turn_off'))
        return ok ? {text: `已发送${action === 'on' ? '开启' : '关闭'}「${device.name}」指令。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const wh = device.items.find(i => i.waterHeater)
      if (wh && action) {
        const ok = await waitForControl(controlWaterHeater(wh.id, action === 'on' ? 'turn_on' : 'turn_off'))
        return ok ? {text: `已发送${action === 'on' ? '开启' : '关闭'}「${device.name}」指令。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const fan = device.items.find(i => i.fan)
      if (fan && action) {
        const ok = await waitForControl(controlFan(fan.id, action === 'on' ? 'turn_on' : 'turn_off'))
        return ok ? {text: `已发送${action === 'on' ? '开启' : '关闭'}「${device.name}」指令。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const hum = device.items.find(i => i.humidifier)
      if (hum && action) {
        const ok = await waitForControl(controlHumidifier(hum.id, action === 'on' ? 'turn_on' : 'turn_off'))
        return ok ? {text: `已发送${action === 'on' ? '开启' : '关闭'}「${device.name}」指令。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const mp = device.items.find(i => i.media)
      if (mp && (action || /暂停/.test(text))) {
        const act = /暂停/.test(text) ? 'media_play_pause' : action === 'on' ? 'turn_on' : 'turn_off'
        const ok = await waitForControl(controlMedia(mp.id, act))
        return ok ? {text: `已向「${device.name}」发送指令。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const extras = extractGenericExtras(device, {
        online: true, locked: false, toggleEntity: toggle, setNumber: setNumberValue, pressButton
      })
      const matchedAux = action
        ? extras.auxToggles.find(t => t.label.length >= 2 && text.includes(t.label))
          ?? (/显示屏|屏幕/.test(text) ? extras.auxToggles.find(t => /显示屏|屏幕/.test(t.label)) : undefined)
        : undefined
      if (matchedAux && action) {
        if ((action === 'on') === matchedAux.on) {
          return {text: `${device.name}${matchedAux.label}目前已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        }
        await confirmRequest(toggle(matchedAux.id))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}「${device.name} · ${matchedAux.label}」指令。`, tone: 'ok'}
      }
      const matchedExtraBtn = extras.buttons.find(b => b.label.length >= 2 && text.includes(b.label))
      if (matchedExtraBtn) {
        await confirmRequest(pressButton(matchedExtraBtn.id))
        return {text: `已向「${device.name}」发送「${matchedExtraBtn.label}」指令。`, tone: 'ok'}
      }
      const targetSwitch = (/照明|灯/.test(text) && device.items.find(i => i.toggle && i.name.includes('照明')))
        || (/保温/.test(text) && device.items.find(i => i.toggle && i.name.includes('保温')))
        || (/速冷/.test(text) && device.items.find(i => i.toggle && i.name.includes('速冷')))
        || (/速冻/.test(text) && device.items.find(i => i.toggle && i.name.includes('速冻')))
        || (/抑菌|除菌/.test(text) && device.items.find(i => i.toggle && /抑菌|除菌/.test(i.name)))
        || device.items.find(i => i.toggle && /(开关机|电源|总开关|开机|开关)/.test(i.name))
        || device.items.find(i => i.toggle)
      if (targetSwitch && action) {
        if (targetSwitch.value === action) {
          return {text: `${targetSwitch.name}目前已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        }
        await confirmRequest(toggle(targetSwitch.id))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}「${targetSwitch.name}」指令。`, tone: 'ok'}
      }
      const targetBtn = device.items.find(i => i.pressable && (
        (/停止|取消/.test(text) && /停止|取消/.test(i.name)) ||
        (/暂停/.test(text) && /暂停/.test(i.name)) ||
        (action === 'on' && /开始|启动|烧水|烹饪/.test(i.name))
      ))
      if (targetBtn) {
        await confirmRequest(pressButton(targetBtn.id))
        return {text: `已发送触发「${targetBtn.name}」指令。`, tone: 'ok'}
      }
    }

    const validSensors = device.items.filter(i => !i.id.startsWith('event.') && !['unknown', 'unavailable'].includes(i.value))
    const summary = device.highlights.length
      ? device.highlights.join('，')
      : validSensors.slice(0, 3).map(i => `${i.name} ${i.display}`).join('，')
    return {text: `${device.name}（${shortRoomName(device.room)}）：${summary || '暂无可用状态'}。`, tone: 'info'}
  }

  // 5. Smart Plugs & Multi-Outlet Power Strips query & control (excludes device-bound plugs from batch control; guards active devices on power-off)
  const plugCards = viewCards.filter(c => c.isPlug)
  const {links: plugLinkMap, boundPlugIds} = resolvePlugLinkMaps(viewCards)
  const independentPlugs = plugCards.filter(c => !boundPlugIds.has(c.id))
  const namedPlug = plugCards.find(c => c.name.length >= 2 && text.includes(c.name) &&
    (!matchedRooms.length || matchedRooms.some(r=>r.key===c.roomKey)))
  if (namedPlug || /插座|插排|排插|插线板/.test(text)) {
    if (!plugCards.length) return {text: '当前未接入智能插座。', tone: 'info'}
    nextContext = {domain: 'plug', subject: namedPlug?.name, room: matchedRooms[0], action: action ?? undefined}
    if (isQuery(text) && !action) {
      if (namedPlug) {
        if (!namedPlug.plug?.toggle) return {text: `${namedPlug.name}状态未知。`, tone: 'info'}
        return {text: `${namedPlug.name}目前${namedPlug.active ? '正在通电' : '已断电'}。`, tone: 'info'}
      }
      const queryPool = independentPlugs.length ? independentPlugs : plugCards
      const onList = queryPool.filter(c => c.active).map(c => `${shortRoomName(c.room)}·${c.name}`)
      const unknown = queryPool.filter(c => !c.plug?.toggle).length
      if (!onList.length && !unknown) return {text: `全部 ${queryPool.length} 台智能插座目前均为关闭状态。`, tone: 'info'}
      return {
        text: [
          onList.length ? `正在通电：${onList.join('、')}` : '当前没有通电的插座',
          unknown ? `${unknown} 台状态未知` : ''
        ].filter(Boolean).join('；') + '。',
        tone: 'info'
      }
    }
    if (!action) {
      return {
        text: '请说明要开启还是关闭插座：',
        tone: 'info',
        suggestions: [
          {label: '查看哪些插座开着', command: '哪些插座开着'},
          {label: '关闭全屋插座', command: '关闭全屋插座'}
        ]
      }
    }
    const targets = namedPlug
      ? [namedPlug]
      : matchedRooms.length
        ? independentPlugs.filter(c => matchedRooms.some(r => r.key === c.roomKey))
        : /全屋|全部|所有|都/.test(text) ? independentPlugs : []

    if (!targets.length) {
      const boundInScope = !namedPlug && (
        matchedRooms.length
          ? plugCards.some(c => boundPlugIds.has(c.id) && matchedRooms.some(r => r.key === c.roomKey))
          : /全屋|全部|所有|都/.test(text) && plugCards.some(c => boundPlugIds.has(c.id))
      )
      if (boundInScope) {
        const scopeLabel = matchedRooms.length ? matchedRooms.map(r => r.label).join('、') : '全屋'
        return {text: `${scopeLabel}的插座均已关联至专属设备，不参与批量插座控制。`, tone: 'info'}
      }
      const roomSug = Array.from(new Set(independentPlugs.map(c => shortRoomName(c.room)))).slice(0, 3)
      const verb = action === 'on' ? '打开' : '关闭'
      return {
        text: `请指定要${verb}哪个房间的插座：`,
        tone: 'info',
        suggestions: [
          {label: `${verb}全屋插座`, command: `${verb}全屋插座`},
          ...roomSug.map(r => ({label: `${verb}${r}插座`, command: `${verb}${r}插座`}))
        ]
      }
    }
    // Multi-outlet power strip individual channel control (e.g. "关闭插排插孔1" / "打开插排USB")
    if (targets.length === 1 && (targets[0]!.plugOutlets?.length ?? 0) > 1) {
      const strip = targets[0]!
      const caps = extractPlugCapabilities(strip, {
        online: true, locked: false, toggleEntity: toggle, setNumber: setNumberValue
      })
      const outlet = caps.outlets.find(o => o.label.length >= 2 && text.toLowerCase().includes(o.label.toLowerCase()))
      if (outlet) {
        if ((action === 'on') === outlet.on) {
          return {text: `${strip.name}${outlet.label}已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
        }
        await confirmRequest(toggle(outlet.id))
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}「${strip.name} · ${outlet.label}」指令。`, tone: 'ok'}
      }
    }
    const valid = targets.filter(c =>
      (c.plugOutlets?.length ?? 0) > 1
        ? c.plugOutlets!.some(o => o.toggle && ['on', 'off'].includes(o.value))
        : (c.plug?.toggle && ['on', 'off'].includes(c.plug.value))
    )
    // Safe auxiliary switch control on plugs (e.g. "关闭二弟插座指示灯" / "开启充电保护") — never cuts main power!
    if (targets.length === 1 && /(指示灯|状态灯|勿扰|充电保护|充满断电|过度用电|用电提醒)/.test(text)) {
      const targetPlug = targets[0]!
      const caps = extractPlugCapabilities(targetPlug, {
        online: true, locked: false, toggleEntity: toggle, setNumber: setNumberValue
      })
      const aux = caps.auxToggles.find(t =>
        (t.label.length >= 2 && text.includes(t.label)) ||
        (/指示灯|状态灯/.test(text) && t.icon === 'indicator') ||
        (/勿扰/.test(text) && t.icon === 'moon') ||
        (/充满断电/.test(text) && /充满断电/.test(t.label)) ||
        (/充电保护/.test(text) && /充电保护/.test(t.label))
      )
      if (!aux) return {text: `「${targetPlug.name}」未暴露该辅助开关。`, tone: 'warn'}
      if ((action === 'on') === aux.on) {
        return {text: `${targetPlug.name}${aux.label}已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
      }
      await confirmRequest(toggle(aux.id))
      return {text: `已发送${action === 'on' ? '开启' : '关闭'}「${targetPlug.name} · ${aux.label}」指令。`, tone: 'ok'}
    }
    const skipped=targets.length-valid.length
    if (!valid.length) return {text: '目标插座当前状态不可用，无法操作。', tone: 'warn'}
    const blockedReasons: string[] = []
    const safeValid = action === 'off'
      ? valid.filter(plug => {
          const linkedTargetId = plugLinkMap[plug.id]
          if (!linkedTargetId) return true
          const linkedTarget = viewCards.find(c => c.id === linkedTargetId)
          const warn = linkedTarget && typeof plugOffConfirmReason === 'function'
            ? plugOffConfirmReason(linkedTarget, true)
            : null
          if (warn) {
            blockedReasons.push(warn.message)
            return false
          }
          return true
        })
      : valid
    if (!safeValid.length && blockedReasons.length) {
      return {text: `已拦截断电：${blockedReasons[0]}如需强制断电，请在设备弹窗内手动确认。`, tone: 'warn'}
    }
    const changed=safeValid.filter(c =>
      (c.plugOutlets?.length ?? 0) > 1
        ? c.plugOutlets!.some(o => o.toggle && o.value !== action)
        : c.plug?.value !== action
    )
    if(!changed.length){
      const text=action==='on'?'可用插座都通着电。':'可用插座都已断电。'
      return skipped?batchReply(text,skipped,'台'):{tone:'info',text}
    }
    await confirmRequest(setPlugPower(safeValid.map(c => c.id), action))
    const targetName = namedPlug ? namedPlug.name : matchedRooms.length ? matchedRooms.map(r => r.label).join('、') + '插座' : '全屋插座'
    return batchReply(`${targetName}，已向 ${changed.length} 台发送${action==='on'?'通电':'断电'}指令。`,skipped,'台')
  }

  // 6. Wall Switches query & control (wired keys only)
  const wallCards = viewCards.filter(c => c.rockers.length)
  if (/墙壁开关|面板开关|开关/.test(text) && !/灯/.test(text)) {
    if (!wallCards.length) return {text: '当前未接入墙壁开关。', tone: 'info'}
    nextContext = {domain: 'switch', room: matchedRooms[0], action: action ?? undefined}
    if (isQuery(text) && !action) {
      const unavailable=wallCards.flatMap(c=>c.rockers).filter(k=>!k.toggle && k.rocker?.mode!=='无线开关').length
      const onKeys = wallCards.flatMap(c =>
        c.rockers.filter(k => k.toggle && k.value === 'on').map(k => `${shortRoomName(c.room)}·${k.rocker!.title || k.rocker!.label}`)
      )
      return {
        text: (onKeys.length ? `当前开启的开关按键：${onKeys.join('、')}。` : '未检测到已开启的有线按键。')
          +(unavailable ? `${unavailable} 个按键状态未确认。` : ''),
        tone: 'info'
      }
    }
    if (!action) {
      return {
        text: '请说明要打开还是关闭哪个房间的开关：',
        tone: 'info',
        suggestions: [
          {label: '哪些开关开着', command: '哪些开关开着'},
          {label: '关闭全屋开关', command: '关闭全屋开关'}
        ]
      }
    }
    const targets = matchedRooms.length
      ? wallCards.filter(c => matchedRooms.some(r => r.key === c.roomKey))
      : /全屋|全部|所有|都/.test(text) ? wallCards : []
    if (!targets.length) {
      const verb = action === 'on' ? '打开' : '关闭'
      const roomSug = Array.from(new Set(wallCards.map(c => shortRoomName(c.room)))).slice(0, 3)
      return {
        text: `请指定要${verb}哪个房间的墙壁开关：`,
        tone: 'info',
        suggestions: [
          {label: `${verb}全屋开关`, command: `${verb}全屋开关`},
          ...roomSug.map(r => ({label: `${verb}${r}开关`, command: `${verb}${r}开关`}))
        ]
      }
    }
    const keys=targets.flatMap(c=>c.rockers).filter(r=>r.rocker?.mode!=='无线开关')
    const wired=keys.filter(r=>r.toggle)
    const skipped=keys.length-wired.length
    if(!wired.length)return {tone:'warn',text:'没有可操作的有线按键。'}
    if(wired.every(r=>r.value===action)){
      const text=action==='on'?'可用开关都开着。':'可用开关都关着。'
      return skipped?batchReply(text,skipped,'个按键','不可控'):{tone:'info',text}
    }
    await confirmRequest(setWallGroupPower(targets.map(c => c.id), action))
    const label = matchedRooms.length ? matchedRooms.map(r => r.label).join('、') + '开关' : '全屋开关'
    return batchReply(`已发送${action === 'on' ? '开启' : '关闭'}${label}指令。`,skipped,'个按键','不可控')
  }

  // 7. Lights query & control (power / brightness / color temp / color / effects)
  const mentionsLight = /(灯|亮|暗|色温|暖光|冷白|自然光)/.test(text) || COLOR_CUE_RE.test(text)
  if (mentionsLight) {
    nextContext = {
      domain: 'light',
      room: matchedRooms[0],
      subject: matchedRooms[0] ? `${matchedRooms[0].label}灯` : undefined,
      action: action ?? undefined
    }
    // 7a. Query lights status
    if (isQuery(text) && !action && !/(调亮|调暗|调到|调成|设为|色温|暖光|冷白|自然光)/.test(text)) {
      const lamps = viewCards.flatMap(c =>
        c.hasLamp ? c.items.filter((i): i is LightItem => !!i.light).map(i => ({
          item: i,
          room: shortRoomName(c.room),
          roomKey: c.roomKey,
          name: lampDisplayName(c, i)
        })) : []
      )
      const scope = matchedRooms.length ? lamps.filter(l => matchedRooms.some(r => r.key === l.roomKey)) : lamps
      if(!scope.length)return {text:'没有找到可查询的灯。',tone:'info'}
      const onList = scope.filter(l => availableLamp(l) && l.item.value === 'on')
      const unknown = scope.filter(l => !availableLamp(l)).length
      if (!onList.length && !unknown) {
        return {text: matchedRooms.length ? `${matchedRooms.map(r => r.label).join('、')}的灯都关着。` : '全屋灯光目前都关着。', tone: 'info'}
      }
      const grouped = new Map<string, string[]>()
      for (const l of onList) {
        const arr = grouped.get(l.room) ?? []
        arr.push(l.name)
        grouped.set(l.room, arr)
      }
      const desc = Array.from(grouped, ([r, names]) => `${r}（${names.join('、')}）`).join('，')
      const msg = [
        onList.length ? `当前有 ${grouped.size} 个房间亮灯：${desc}` : '目前没有确认亮着的灯',
        unknown ? `${unknown} 盏状态未知` : ''
      ].filter(Boolean).join('；')
      return {
        text: msg + '。',
        tone: 'info',
        suggestions: onList.length ? [{label: '关闭全屋灯光', command: '关闭全屋灯光'}] : undefined
      }
    }

    const found = findLampTargets(text, viewCards, matchedRooms)
    if ('partialMiss' in found && found.partialMiss) {
      return {
        text: `暂未完全识别「${rawInput.trim()}」中的全部灯具。`,
        tone: 'info',
        unmatched: true
      }
    }
    const {lamps, label} = found
    if (!matchedRooms.length && lamps.length>1 && new Set(lamps.map(l=>l.name)).size<lamps.length &&
        !/全屋|全部|所有|家里|全都|都/.test(text)) {
      return {tone:'info',text:'有几盏灯同名，请带上房间名再说一次。'}
    }
    if (lamps.length) {
      const only = lamps.length === 1 ? lamps[0]! : undefined
      nextContext = {
        domain: 'light',
        room: matchedRooms[0] ?? (only ? {key: only.roomKey, label: only.room} : undefined),
        subject: only ? only.name : (matchedRooms[0] ? `${matchedRooms[0].label}灯` : (label && label !== '全屋灯光' ? label : undefined)),
        action: action ?? undefined
      }
    }

    // 7b. Brightness adjustment
    const wantsBright = /(亮度|调亮|调暗|最亮|最暗|亮一点|暗一点|调到\s*\d|调成\s*\d|设为\s*\d|\d{1,3}\s*%)/.test(text)
    if (wantsBright) {
      if (!lamps.length) {
        return {
          text: '请说明要调节哪一盏或哪个房间的灯光亮度，例如“客厅灯亮度调到50%”。',
          tone: 'info',
          suggestions: [
            {label: '客厅灯亮度50%', command: '客厅灯亮度调到50%'},
            {label: '客厅灯调亮一点', command: '客厅灯调亮一点'}
          ]
        }
      }
      const dimmable = lamps.filter(l => l.item.light.dimmable && availableLamp(l))
      if (!dimmable.length) return {text: `${label}暂不支持调节亮度。`, tone: 'warn'}
      const onLamps = dimmable.filter(l => l.item.value === 'on')
      if (!onLamps.length) {
        return {
          text: `${label}目前是关闭状态，请先开启后再调节亮度。`,
          tone: 'warn',
          suggestions: [{label: `打开${label}`, command: `打开${label}`}]
        }
      }
      const explicit = parsePercent(text)
      await confirmRequest(Promise.all(onLamps.map(l => {
        const cur = l.item.light.percent ?? 50
        const next = explicit ?? (
          /最亮/.test(text) ? 100
            : /最暗/.test(text) ? 10
              : /亮/.test(text) ? Math.min(100, cur + 20)
                : Math.max(5, cur - 20)
        )
        return adjustLight(l.item.id, 'brightness', next)
      })))
      return batchReply(explicit !== null ? `${label}，已发送调至 ${explicit}% 的指令。` : `已发送${label}亮度调节指令。`,
        lamps.length-onLamps.length,'盏','未开启或不可调')
    }

    // 7c. Color temperature adjustment
    const wantsTemp = /(色温|暖光|暖一点|冷白|冷一点|白光|自然光|中性光)/.test(text)
    if (wantsTemp) {
      if (!lamps.length) {
        return {text: '请说明要调节哪个房间或哪盏灯的色温，例如“客厅灯调暖一点”。', tone: 'info'}
      }
      const tempLamps = lamps.filter(l => l.item.light.temperature && availableLamp(l) && l.item.value === 'on')
      if (!tempLamps.length) return {text: `${label}未开启或不支持调节色温。`, tone: 'warn'}
      await confirmRequest(Promise.all(tempLamps.map(l => {
        const t = l.item.light.temperature!
        const cur = t.value ?? Math.round((t.min + t.max) / 2)
        const step = Math.round((t.max - t.min) * 0.25)
        const next = /暖光/.test(text) ? t.min
          : /冷白|白光/.test(text) ? t.max
            : /自然光|中性光/.test(text) ? Math.round((t.min + t.max) / 2)
              : /暖/.test(text) ? Math.max(t.min, cur - step)
                : Math.min(t.max, cur + step)
        return adjustLight(l.item.id, 'color_temp_kelvin', Math.round(next))
      })))
      return batchReply(`已发送${label}色温调节指令。`,lamps.length-tempLamps.length,'盏','未开启或不可调')
    }

    // 7c-2. Color & Light Effect adjustment (light_color capability)
    const matchedColor = VOICE_LIGHT_COLORS.find(c => c.re.test(text))
    const matchedEffectTarget = !matchedColor && lamps.length
      ? lamps.flatMap(l => (l.item.light.effects ?? []).map(eff => ({eff, lamp: l}))).find(x => x.eff.length >= 2 && text.includes(x.eff))
      : undefined
    if (matchedColor || matchedEffectTarget) {
      if (!lamps.length) {
        return {text: '请说明要调节哪盏灯的颜色或灯效，例如“把氛围灯调成雾海蓝”。', tone: 'info'}
      }
      if (matchedColor) {
        const colorLamps = lamps.filter(l => l.item.light.color && availableLamp(l))
        if (!colorLamps.length) return {text: `${label}不支持彩光调节。`, tone: 'warn'}
        await confirmRequest(Promise.all(colorLamps.map(l => setLightColor(l.item.id, matchedColor.hs))))
        return batchReply(`已发送指令，将${label}调为「${matchedColor.label}」。`, lamps.length - colorLamps.length, '盏', '不支持彩光')
      }
      if (matchedEffectTarget) {
        const effectName = matchedEffectTarget.eff
        const effectLamps = lamps.filter(l => (l.item.light.effects ?? []).includes(effectName) && availableLamp(l))
        await confirmRequest(Promise.all(effectLamps.map(l => setLightEffect(l.item.id, effectName))))
        return batchReply(`已发送指令，将${label}灯效切换为「${effectName}」。`, lamps.length - effectLamps.length, '盏', '不支持该灯效')
      }
    }

    // 7d. Light power on/off
    if (action) {
      if (!lamps.length) {
        const verb = action === 'on' ? '打开' : '关闭'
        const lightRooms = Array.from(new Set(viewCards.filter(c => c.hasLamp).map(c => shortRoomName(c.room)))).slice(0, 3)
        return {
          context: {pendingLightRoom:action},
          text: `要${verb}哪个房间的灯？`,
          tone: 'info',
          suggestions: [
            {label: `${verb}全屋灯光`, command: `${verb}全屋灯光`},
            ...lightRooms.map(r => ({label: `${verb}${r}灯`, command: `${verb}${r}灯`}))
          ]
        }
      }
      const location=nextContext?.room?.label
      const target=location && !label.includes(location) ? location+label : label
      return sendLightPower(lamps,target,action,label==='全屋灯光')
    }
  }

  return {
    text: `暂未识别「${rawInput.trim()}」，你可以这样说：`,
    tone: 'info',
    unmatched: true,
    suggestions: [
      {label: '哪些房间亮着灯？', command: '哪些房间亮着灯'},
      {label: '现在哪有人？', command: '现在哪有人'},
      {label: '关掉全屋灯', command: '关掉全屋灯'},
      {label: '小科回去充电', command: '让小科回去充电'}
    ]
  }
  }

  const reply = await handle().catch(controlWarning)
  return nextContext && !reply.context ? {...reply, context: nextContext} : reply
}

function resolveAiLightTargets(
  action: Extract<AiAction, {type: 'light_power' | 'light_brightness' | 'light_temp'}>,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>
) {
  const allLamps: {item: LightItem, name: string, room: string, roomKey: string}[] = []
  for (const card of viewCards) {
    if (!card.hasLamp) continue
    for (const item of card.items.filter((i): i is LightItem => !!i.light)) {
      allLamps.push({
        item,
        name: lampDisplayName(card, item),
        room: shortRoomName(card.room),
        roomKey: card.roomKey
      })
    }
  }
  const matchedRooms = action.room ? findMatchingRooms(action.room, rooms) : []
  const roomSet = new Set(matchedRooms.map(r => r.key))
  const pool = roomSet.size ? allLamps.filter(l => roomSet.has(l.roomKey)) : allLamps

  const missing={lamps:[] as typeof allLamps,label:'',room:undefined}
  if(action.room && !roomSet.size && !/^(全屋|全部|家里)$/.test(action.room))return missing
  if (action.target) {
    const t = normalize(action.target)
    const exactInRoom = pool.filter(l => l.name === t || l.name === action.target || (action.room && l.name === `${action.room}${t}`))
    if(exactInRoom.length>1 && !action.all && !roomSet.size)return missing
    if (exactInRoom.length) return {lamps: exactInRoom, label: exactInRoom.map(l => l.name).join('、'), room: matchedRooms[0]}
    // 指定灯具匹配失败时不能扩大到其他房间或整屋。
    if(!/^(灯|灯光|所有灯|全部灯光|全屋灯光)$/.test(t) && !matchedRooms.some(r=>t===r.label+'灯' || t===r.label+'灯光')){
      const named=pool.filter(l=>t.length>=2 && l.name.includes(t))
      if(!named.length || (!roomSet.size && !action.all && named.length>1))return missing
      return {lamps:named,label:named.map(l=>l.name).join('、'),room:matchedRooms[0]}
    }
  }

  if (roomSet.size) {
    return {lamps: pool, label: `${matchedRooms.map(r => r.label).join('、')}灯光`, room: matchedRooms[0]}
  }
  if (action.all) {
    return {lamps: allLamps, label: '全屋灯光', room: undefined}
  }
  return {lamps: [] as typeof allLamps, label: '', room: undefined}
}

async function executeValidatedAiAction(
  action: AiAction,
  query: string,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>,
  signal?:AbortSignal
): Promise<LocalVoiceReply> {
  if(inactive(signal))return cancelled
  if (action.type === 'clarify') {
    return {text: action.message, tone: 'info'}
  }

  if (action.type === 'light_power') {
    const {lamps, label, room} = resolveAiLightTargets(action, viewCards, rooms)
    if (!lamps.length) return {text: `未找到「${action.target || action.room || '目标'}」灯光。`, tone: 'warn'}
    const ctx: VoiceContext = {
      domain: 'light',
      room: room ?? (lamps.length === 1 ? {key: lamps[0]!.roomKey, label: lamps[0]!.room} : undefined),
      subject: lamps.length === 1 ? lamps[0]!.name : label,
      action: action.state
    }
    const result=await sendLightPower(lamps,label,action.state,!!action.all || label==='全屋灯光')
    return {...result,context:ctx}
  }

  if (action.type === 'light_brightness') {
    const {lamps, label, room} = resolveAiLightTargets(action, viewCards, rooms)
    if (!lamps.length) return {text: `未找到「${action.target || action.room || '目标'}」灯光。`, tone: 'warn'}
    const dimmable = lamps.filter(l => l.item.light.dimmable && availableLamp(l))
    if (!dimmable.length) return {text: `${label}暂不支持调节亮度。`, tone: 'warn'}
    const onLamps = dimmable.filter(l => l.item.value === 'on')
    if (!onLamps.length) return {text: `${label}未开启，请先打开再调亮度。`, tone: 'warn'}
    await confirmRequest(Promise.all(onLamps.map(l => {
      const cur = l.item.light.percent ?? 50
      const next = action.percent ?? (
        action.delta === 'max' ? 100
          : action.delta === 'min' ? 10
            : action.delta === 'up' ? Math.min(100, cur + 20)
              : Math.max(5, cur - 20)
      )
      return adjustLight(l.item.id, 'brightness', next)
    })))
    const ctx: VoiceContext = {
      domain: 'light',
      room: room ?? (lamps.length === 1 ? {key: lamps[0]!.roomKey, label: lamps[0]!.room} : undefined),
      subject: lamps.length === 1 ? lamps[0]!.name : label
    }
    const message=action.percent!==undefined ? `${label}，已发送调至 ${action.percent}% 的指令。` : `已发送${label}亮度调节指令。`
    return {...batchReply(message,lamps.length-onLamps.length,'盏','未开启或不可调'),context:ctx}
  }

  if (action.type === 'light_temp') {
    const {lamps, label, room} = resolveAiLightTargets(action, viewCards, rooms)
    if (!lamps.length) return {text: `未找到「${action.target || action.room || '目标'}」灯光。`, tone: 'warn'}
    const tempLamps = lamps.filter(l => l.item.light.temperature && availableLamp(l) && l.item.value === 'on')
    if (!tempLamps.length) return {text: `${label}未开启或不支持调节色温。`, tone: 'warn'}
    await confirmRequest(Promise.all(tempLamps.map(l => {
      const t = l.item.light.temperature!
      const cur = t.value ?? Math.round((t.min + t.max) / 2)
      const step = Math.round((t.max - t.min) * 0.25)
      const next = action.mode === 'warm' ? t.min
        : action.mode === 'cool' ? t.max
          : action.mode === 'neutral' ? Math.round((t.min + t.max) / 2)
            : action.mode === 'warmer' ? Math.max(t.min, cur - step)
              : Math.min(t.max, cur + step)
      return adjustLight(l.item.id, 'color_temp_kelvin', Math.round(next))
    })))
    const ctx: VoiceContext = {
      domain: 'light',
      room: room ?? (lamps.length === 1 ? {key: lamps[0]!.roomKey, label: lamps[0]!.room} : undefined),
      subject: lamps.length === 1 ? lamps[0]!.name : label
    }
    return {...batchReply(`已发送${label}色温调节指令。`,lamps.length-tempLamps.length,'盏','未开启或不可调'),context:ctx}
  }

  if (action.type === 'switch_power') {
    const verb = action.state === 'on' ? '打开' : '关闭'
    return runLocalVoiceCommand(`${verb}${action.all ? '全屋' : (action.room || '')}开关`, viewCards, rooms,undefined,signal)
  }

  if (action.type === 'plug_power') {
    const verb = action.state === 'on' ? '打开' : '关闭'
    const scope = action.target || (action.all ? '全屋插座' : `${action.room || ''}插座`)
    return runLocalVoiceCommand(`${verb}${scope}`, viewCards, rooms,undefined,signal)
  }

  if (action.type === 'scene') {
    const allQuick = [...haScripts.value.map(s => ({id: s.id, name: s.name})), ...haScenes.value]
    const target = allQuick.find(s => s.name === action.name || normalize(s.name) === normalize(action.name))
    if (!target) return {text: `未找到「${action.name}」场景。`, tone: 'warn'}
    const ok = await waitForControl(activateScene(target.id))
    return ok ? {text: `已发送场景指令「${target.name}」。`, tone: 'ok'} : {text: `「${target.name}」场景执行失败。`, tone: 'warn'}
  }

  if (action.type === 'vacuum') {
    const vacName = viewCards.find(c => c.isVacuum)?.name || '小科'
    const map: Record<typeof action.command, string> = {
      start: `让${vacName}开始扫地`,
      clean_rooms: action.rooms?.length
        ? `让${vacName}打扫${action.rooms.join('和')}${action.passes === 2 ? '2遍' : ''}`
        : `让${vacName}开始扫地`,
      pause: `暂停${vacName}`,
      stop: `停止${vacName}`,
      return: `让${vacName}回去充电`,
      locate: `寻找${vacName}`,
      set_fan_speed: `${vacName}吸力设为${action.value || '标准'}`,
      set_mode: `${vacName}模式设为${action.value || ''}`,
      set_water: `${vacName}水量调到${action.value || ''}`
    }
    return runLocalVoiceCommand(map[action.command], viewCards, rooms,undefined,signal)
  }

  if (action.type === 'appliance') {
    const t = action.target
    const v = action.value !== undefined ? String(action.value) : ''
    let cmd = t
    switch (action.command) {
      case 'on': cmd = `打开${t}`; break
      case 'off': cmd = `关闭${t}`; break
      case 'temp': cmd = `${t}调到${v}度`; break
      case 'humidity': cmd = `${t}湿度调到${v}%`; break
      case 'speed': cmd = `${t}风速调到${v}%`; break
      case 'mode':
      case 'preset': cmd = `${t}${v}`; break
      case 'start': cmd = `开始${t}`; break
      case 'pause': cmd = `暂停${t}`; break
      case 'stop': cmd = `停止${t}`; break
      case 'light_on': cmd = `打开${t}照明`; break
      case 'light_off': cmd = `关闭${t}照明`; break
      case 'purify_on': cmd = `开启${t}净化`; break
      case 'purify_off': cmd = `关闭${t}净化`; break
      case 'night_on': cmd = `打开${t}小夜灯`; break
      case 'night_off': cmd = `关闭${t}小夜灯`; break
      case 'boil': cmd = `${t}烧开水`; break
      case 'heat': cmd = `${t}加热到${v || '70'}度`; break
      case 'cook': cmd = `${t}${v || '精煮饭'}`; break
    }
    return runLocalVoiceCommand(cmd, viewCards, rooms,undefined,signal)
  }

  if (action.type === 'create_scene' || action.type === 'create_automation') {
    if (
      action.type === 'create_automation' &&
      action.triggers.some(t => t.type === 'time' && t.at === '00:00') &&
      !/(?:0点|零点|午夜|半夜|凌晨|00:00|0:00|二十四点|24点)/.test(query) &&
      /(?:[零〇一二两三四五六七八九十百半刻\d]+(?:个)?(?:小时|钟头|分钟?|秒钟?|刻钟?)(?:之?后|以后)|一次(?:性)?定时|倒计时)/.test(query)
    ) {
      return {text: '一次性倒计时直接说“5分钟后叫我”或“计时5分钟”即可，不会创建每天重复的自动化。', tone: 'info'}
    }
    const compiled = compileAiRuleDraft(action, viewCards, rooms, true, query)
    if (!compiled) {
      return {text: '识别到了规则意图，但未匹配到对应的家庭设备，请前往「智能」页手动选择。', tone: 'warn'}
    }
    return {
      text: `已为你生成${compiled.summary}。请确认无误后保存至 HA。`,
      tone: 'ok',
      smartDraft: compiled
    }
  }

  // query
  const r = action.room || ''
  const weatherQuery = action.day === 'tomorrow' ? '明天天气怎么样'
    : action.day === 'day_after' ? '后天天气怎么样'
      : action.day === 'week' ? '未来几天天气预报'
        : '天气怎么样'
  const queryMap: Record<typeof action.topic, string> = {
    lights: r ? `${r}亮着灯吗` : '哪些房间亮着灯',
    presence: r ? `${r}有人吗` : '现在哪有人',
    weather: weatherQuery,
    energy: action.target ? `${action.target}电费统计` : '家庭用电统计',
    gas: '厨房天然气正常吗',
    climate: '家里温湿度多少',
    vacuum: '小科现在什么状态',
    plugs: '哪些插座开着',
    switches: '哪些开关开着',
    appliance: `${action.target || r}状态怎么样`
  }
  return runLocalVoiceCommand(queryMap[action.topic], viewCards, rooms,undefined,signal)
}

function summarizeActionReplies(results: LocalVoiceReply[]): VoiceReply {
  if (results.length === 1) {
    const {unmatched: _, ...single} = results[0]!
    return single
  }
  const hasWarn = results.some(r => r.tone === 'warn')
  const hasOk = results.some(r => r.tone === 'ok')
  const parts = results.map(r => r.text.replace(/[。！!]+$/, '').trim()).filter(Boolean)
  const lastCtx = [...results].reverse().find(r => r.context)?.context
  const suggestions = results.flatMap(r => r.suggestions ?? []).slice(0, 4)
  const smartDraft = results.find(r => r.smartDraft)?.smartDraft
  return {
    text: parts.join('，') + '。',
    tone: hasWarn ? 'warn' : hasOk ? 'ok' : 'info',
    ...(lastCtx ? {context: lastCtx} : {}),
    ...(suggestions.length ? {suggestions} : {}),
    ...(smartDraft ? {smartDraft} : {})
  }
}

function splitSimpleCompoundClauses(text: string): string[] {
  const sepRe = /(?:并且|同时|顺便|顺手|顺带|然后|另外|还要|以及|并将|并(?=(?:打开|开启|关闭|关掉|关上|调|切|让|启动|停止|暂停))|再(?=(?:打开|开启|关闭|关掉|关上|把|帮|给|让|调|切))|[，,；;])+/
  let parts = text.split(sepRe).map(s => s.trim()).filter(s => s.length >= 2)
  if (parts.length < 2) {
    // Split chained "把...把..." clauses first
    const byBa = text.replace(/(?<=.)(?=把[\p{Script=Han}\d]{1,10}(?:打开|开启|关闭|关掉|关上|调|设))/gu, '\n')
    const verbPrefix = '(?:打开|开启|点亮|全开|关闭|关掉|关上|熄灭|全关|停掉)(?!(?:一下|吧|了)(?:$|\\s))[\\p{Script=Han}\\d]{2,}|让小科'
    const verbSplitRe = new RegExp(`(?<=.)(?=${verbPrefix})`, 'gu')
    const afterLeRe = new RegExp(`(?<=了)(?=${verbPrefix})`, 'gu')
    parts = byBa.split('\n').flatMap(seg => {
      const s = seg.trim()
      if (!s) return []
      if (/^[把将]/.test(s)) return s.replace(afterLeRe, '\n').split('\n')
      return s.replace(verbSplitRe, '\n').split('\n')
    }).map(s => s.trim()).filter(s => s.length >= 2)
  }
  return parts.length >= 2 && parts.length <= 4 ? parts : []
}

// 只在当前对话中保留最近几个不同目标，不保存原话，也不把历史传给模型。
type Target = Pick<VoiceContext,'domain'|'room'|'subject'>
function sameTarget(a:Target,b:Target){
  return a.domain===b.domain && a.room?.key===b.room?.key && a.subject===b.subject
}

function lightStatus(text:string, cards:readonly VoiceCard[], rooms:Map<string,string>, prev?:VoiceContext):VoiceReply {
  const matched=findMatchingRooms(text,rooms)
  const implicit=!matched.length && !/灯|全屋|全部|家里/.test(text) && prev?.domain==='light'
  if(implicit && prev.room)matched.push(prev.room)
  const query=implicit ? prev.subject || text : !matched.length && /哪些|哪[里儿]|几盏/.test(text) ? '全屋灯' : text
  const {lamps}=findLampTargets(query,cards,matched)
  const scoped=lamps.filter(l=>!matched.length || matched.some(r=>r.key===l.roomKey))
  if(!scoped.length)return {tone:'info',text:'想查哪个房间的灯？'}
  if(!matched.length && scoped.length>1 && new Set(scoped.map(l=>l.name)).size<scoped.length &&
    !/全屋|全部|所有|家里|都|哪些|哪里|几盏/.test(query))
    return {tone:'info',text:'有几盏灯同名，想查哪个房间？'}
  const room=matched.length===1?matched[0]:undefined
  const only=scoped.length===1?scoped[0]:undefined
  const context:VoiceContext={domain:'light',room:room ?? (only?{key:only.roomKey,label:only.room}:undefined),
    subject:only?.name ?? (room?room.label+'灯':undefined)}
  const available=scoped.filter(availableLamp)
  const unknown=scoped.length-available.length
  const on=available.filter(l=>l.item.value==='on')
  const scope=room?.label ?? matched.map(r=>r.label).join('、')
  if(only){
    const name=only.name.includes(only.room)?only.name:only.room+only.name
    const level=only.item.light.percent
    const state=unknown?'的状态还没同步':!on.length?'关着':/亮度|多亮/.test(text) && level!=null?'亮度是 '+level+'%':'亮着'
    return {tone:'info',text:name+state+'。',context}
  }
  const result=on.length?(scope||'家里')+'有 '+on.length+' 盏灯亮着，'+on.map(l=>l.name).join('、')
    :unknown?'目前没有确认亮着的灯':(scope||'家里')+'的灯都关着'
  return {tone:'info',text:result+(unknown?'，还有 '+unknown+' 盏状态待确认':'')+'。',context}
}

export async function runVoiceCommand(
  rawInput:string, viewCards:readonly VoiceCard[], rooms:Map<string,string>, prev?:VoiceContext, signal?:AbortSignal
):Promise<VoiceReply>{
  if(inactive(signal))return cancelled
  let text=normalize(rawInput).replace(/\s/g,'')
  const stop=(message:string):VoiceReply=>({tone:'info',text:message})
  if (isRestrictedQuery(text)) return stop('当前版本未开放此项查询。')
  if (!features.phonePush && /手机(?:通知|提醒)|推送/.test(text)) return stop('当前版本未开放手机推送。')
  const question=/[?？]|能不能|可不可以/.test(rawInput) || /吗|么$|呢$|是不是|有没有|是否|能否|可不可以|能不能|怎么|为何|为什么|了没|没[有]?$|开没开|关没关|开不开|关不关|多少|几度|多久|哪[里个些]|查一下|看一下|查下|查看|询问|确认一下|还是关着|还是开着|查一查|查查|看看|想知道|有没|关没|开没/.test(text)
  const correction=/(?:不对|说错了?|搞错了?|改口|应该是|我是说|改成|换成)/
  const guarded=/门锁|智能锁|开门|开锁|解锁|反锁|报警/
  if(guarded.test(text)){
    const {unmatched:_,...reply}=await runLocalVoiceCommand(text,viewCards,rooms)
    return reply
  }
  // 描述故障或否认指令时，不能把其中的动作词当成新的控制请求。
  const fault=/失败|没反应|没有反应|没成功|没生效|没执行|未生效|没动静|无响应|没响应|未响应|没起作用|没能|无法(?:打开|关闭|启动|执行)|[开关]不了/.test(text)
  const denied=/(?:没|没有|并未|从未)(?:说|叫|要求|想要|让)|没(?:有)?(?:能|被)?(?:打开|开启|关闭|关掉|启动|停止|调到|执行|开灯|关灯)|未(?:打开|开启|关闭|启动|执行)/.test(text)
  if(fault || denied){
    if(/灯/.test(text) && /为什么|为何|怎么没|咋没/.test(text))
      return await voiceHomeRequest(text,viewCards,rooms) ?? stop('暂时查不到原因，没有执行操作。')
    if(!question || fault || /说|叫|要求|想要|让/.test(text))
      return stop(fault?'听起来上次操作没成功，我没有重试。':'好的，没有执行操作。')
  }
  const negated=/不要|不用|不必|不可以|不希望|没让|不许|不准|不想|禁止|先不|算了|取消操作|停止操作|先等等|等一下|还是取消|不需要|暂不|无需|撤回|(?<!能)不能|不(?:开|关|调|启动|执行)|(?<!分)别(?!名)/.test(text)
  if(negated)return stop('好的，没有执行操作。')
  // 整句话先纠正，再走一次正常控制流程，不能先执行前半句。
  const parts=/灯|插座/.test(text) && parseAction(text) ? text.split(correction) : text.split(/不对|说错了?|搞错了?/)
  if(parts.length>1){
    const before=parts[0]!
    const after=parts[parts.length-1]!.replace(/^(?:我说的是|我是说|应该是|改成|换成|是)/,'')
    const target=findMatchingRooms(after,rooms)
    const original=findMatchingRooms(before,rooms)
    if(question || parts.length!==2 || target.length!==1 || original.length!==1 ||
      !/灯|插座/.test(before) || !parseAction(before) || /和|再|然后|全屋|全部|所有/.test(before))
      return stop('我没听准，能再说一遍完整指令吗？')
    const room=target[0]!.label
    if(after===room || after===room+'的' || after===room+'灯' && before.includes('灯')){
      text=before.replace(original[0]!.label,room)
    }else if(parseAction(after) && /灯|插座/.test(after) && !/和|再|然后|全屋|全部|所有/.test(after))text=after
    else return stop('要改成哪个房间、哪台设备？')
    rawInput=text
  }
  if(/不是|弄错了|改一下|搞反了/.test(text) && !question)return stop('我没听准，请再说一遍完整指令。')
  if(/^(?:谢谢|谢谢你|好的|好哒|明白了|知道了|收到)$/.test(text))
    return {tone:'info',text:text.startsWith('谢谢')?'不客气。':'好。',context:prev?.domain?prev:undefined}
  const history=prev?.recent ?? []
  if(/^(?:刚才|之前|前面)/.test(text)){
    const named=findMatchingRooms(text,rooms)
    const targets=history.filter(t=>t.room?.key===named[0]?.key && t.subject)
    if(named.length===1 && /那个|那台|那盏/.test(text)){
      if(targets.length!==1)return stop('你指的是哪台设备？')
      prev={...targets[0],recent:history}
      rawInput=text=text.replace(named[0]!.label,'').replace(/刚才|之前|前面|那个|那台|那盏|的/g,'')
    }
  }
  if(/上一个房间|刚才那个房间|上一间/.test(text)){
    const previous=history.find(t=>t.room && t.room.key!==(prev?.room ?? history[0]?.room)?.key)
    const priorRoom=previous?.room
    if(!priorRoom || rooms.get(priorRoom.key)===undefined ||
      shortRoomName(rooms.get(priorRoom.key)!)!==priorRoom.label)return stop('你指的是哪个房间？')
    text=text.replace(/上一个房间|刚才那个房间|上一间/,priorRoom.label)
    rawInput=text
    prev={...previous,recent:history}
  }
  if(/上一个设备|上一台|上一盏/.test(text)){
    const previous=history.slice(1).find(t=>t.subject && (!text.includes('上一盏') || t.domain==='light'))
    if(!previous)return stop('你指的是哪台设备？')
    prev={...previous,recent:history}
    rawInput=text=text.replace(/上一个设备|上一台|上一盏灯?/,'它')
  }
  if(!prev?.domain && !prev?.pendingLightRoom && /^(?:那就|那|再)?(?:把)?(?:它|这个|那个|那盏|这盏|上一台|关掉$|调暗一点$|调亮一点$)/.test(text)
    && !explicitTargetRe.test(text) && !findMatchingRooms(text,rooms).length && !/灯|计时|定时|闹钟/.test(text))
    return stop('你指的是哪个房间的哪台设备？')
  const deviceQuestion=question && !/(倒计时|延时关|定时).*(?:还剩|还有|剩余|剩下|多久)/.test(text) && /开|关|亮|暗|(?<!空)调|设为|设置|启动|暂停|停止|打扫|清扫|回充|执行|切换|运行|加热|取消|灯|插座|它|播放|拉上|拉起|煮饭|烧水|换气|暖风|吸力|清空|集尘|模式|设成|断电|通电|熄灭|点亮|重启|开始|继续|切到|拉开|打印/.test(text)
  let reply:VoiceReply
  if(deviceQuestion && !/为什么|为何|怎么没|怎么不|咋没|没触发|没自动/.test(text)){
    if(status.value!=='已连接')return stop('中枢还没连接，暂时查不到状态。')
    if((/灯/.test(text) || prev?.domain==='light' && !explicitTargetRe.test(text)) && !/浴霸|烟机|净化器|氛围灯开关/.test(text)){
      reply=lightStatus(text,viewCards,rooms,prev)
    }else if(/插座/.test(text) || prev?.domain==='plug' && !explicitTargetRe.test(text)){
      const matches=findMatchingRooms(text,rooms)
      const plugs=viewCards.filter(c=>c.isPlug && (!matches.length || matches.some(r=>r.key===c.roomKey)))
      const named=plugs.filter(c=>text.includes(c.name))
      const scope=named.length?named:plugs
      if(!scope.length)return stop('没有找到对应的插座。')
      reply=stop(scope.map(c=>c.name+(!c.plug?.toggle?'状态未知':c.active?'通着电':'已断电')).join('，')+'。')
      if(scope.length===1)reply.context={domain:'plug',subject:scope[0]!.name,room:matches[0]}
    }else{
      const matches=findMatchingRooms(text,rooms)
      const label=text.match(/热水器|洗衣机|干衣机|浴霸|风扇|净化器|加湿器|空调|电视|窗帘|烟机|水壶|冰箱|电饭锅|打印机|拓竹/)?.[0]
      const candidates=viewCards.filter(c=>!c.isLock && (c.isAppliance || c.isVacuum || c.isBathHeater || c.isPrinter)
        && (!matches.length || matches.some(r=>r.key===c.roomKey))
        && (text.includes(c.name) || (prev?.subject===c.name && !explicitTargetRe.test(text))
          || (label && (c.name.includes(label) || (c.isPrinter && /打印|拓竹/.test(label))))))
      if(candidates.length!==1)return stop('我没法确认这个状态，没有执行操作。')
      const device=candidates[0]!
      if(device.isPrinter){
        const info=extractPrinterInfo(device,true)
        const bits=[
          info.progress!==null?`${info.stateText}（${info.progress}%）`:info.stateText,
          info.remainText,
          info.layerText,
          ...info.metrics.slice(0,2).map(m=>`${m.label} ${m.value}`),
          info.alertText
        ].filter(Boolean)
        reply=stop(`${device.name}，${bits.join('，')}。${info.hintText?info.hintText+'。':''}`)
      }else{
        const details=device.highlights.slice(0,3).join('，')
        reply=stop(details?device.name+'，'+details+'。':device.name+'的状态暂时查不到。')
        reply.context={domain:device.isVacuum?'vacuum':'appliance',subject:device.name,room:{key:device.roomKey,label:shortRoomName(device.room)}}
      }
    }
  }else if(deviceQuestion){
    return await voiceHomeRequest(text,viewCards,rooms) ?? stop('暂时查不到原因，没有执行操作。')
  }else{
    reply=await routeCommand(rawInput,viewCards,rooms,prev,question,signal)
  }
  if(!reply.context && history.length && reply.tone==='info')reply.context={recent:history}
  const ctx=reply.context
  if(ctx?.domain && (ctx.room || ctx.subject)){
    const target={domain:ctx.domain,room:ctx.room,subject:ctx.subject}
    ctx.recent=[target,...history.filter(t=>!sameTarget(t,target))].slice(0,4)
  }
  return reply
}

const COUNTDOWN_DUR_PAT = '([零〇一二两三四五六七八九十百半刻\\d.]+(?:个)?(?:小时|钟头|分钟?))'
const COUNTDOWN_AFTER_VERB_RE = new RegExp(`${COUNTDOWN_DUR_PAT}(?:之?后|以后)?(?:关闭|关掉|断电|停掉|关上)`)
const COUNTDOWN_AFTER_OBJ_RE = new RegExp(`${COUNTDOWN_DUR_PAT}(?:之?后|以后)?(?:把|将)?.{0,18}?(?:关闭|关掉|断电|停掉|关上)`)
const COUNTDOWN_DEV_FIRST_RE = new RegExp(`(?:倒计时|延时关机?|延迟关|定时关?)(?:为)?${COUNTDOWN_DUR_PAT}`)

function findCountdownDevice(text: string, viewCards: readonly VoiceCard[], rooms: Map<string, string>): VoiceCard | undefined {
  const {boundPlugIds} = resolvePlugLinkMaps(viewCards)
  const eligible = viewCards.filter(c =>
    !c.isLock && !c.isGasGuard && !c.isPrinter && !c.isThermometer && !c.isWirelessSwitch && !c.presence
  )
  const matchedRooms = findMatchingRooms(text, rooms)
  const byName = eligible
    .filter(c => c.name.length >= 2 && text.includes(c.name))
    .sort((a, b) => b.name.length - a.name.length)
  if (byName.length) {
    return byName.find(c => !matchedRooms.length || matchedRooms.some(r => r.key === c.roomKey)) ?? byName[0]
  }
  const catTests: [RegExp, (c: VoiceCard) => boolean][] = [
    [/插座/, c => !!c.isPlug && !boundPlugIds.has(c.id)],
    [/加湿器|除湿机/, c => c.applianceType === 'humidifier'],
    [/空气净化器|净化器/, c => /净化/.test(c.name)],
    [/电风扇|落地扇|循环扇|风扇/, c => c.applianceType === 'fan' && !/净化/.test(c.name)],
    [/浴霸/, c => !!c.isBathHeater],
    [/空调/, c => c.applianceType === 'climate' && !c.isBathHeater],
    [/热水器/, c => c.applianceType === 'water_heater'],
    [/油烟机|烟机/, c => c.applianceType === 'hood']
  ]
  for (const [re, pred] of catTests) {
    if (!re.test(text)) continue
    const list = eligible.filter(pred)
    const scoped = matchedRooms.length ? list.filter(c => matchedRooms.some(r => r.key === c.roomKey)) : list
    if (scoped.length === 1) return scoped[0]
    const withCap = scoped.filter(c => !!extractCountdownCap(c, {online: true, locked: false, toggleEntity: toggle, setNumber: setNumberValue}, new Set()))
    if (withCap.length === 1) return withCap[0]
  }
  return undefined
}

async function handleDeviceCountdown(
  text: string,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>
): Promise<VoiceReply | undefined> {
  if (/(每天|每晚|每早|工作日|周末|日出|日落|创建|新建|添加|自动化|规则|联动|场景|提醒|叫我|叫醒|喊我|闹钟|\d+\s*点)/.test(text)) {
    return undefined
  }
  const isCancel = /(?:取消|关闭|关掉|停掉|停止).{0,16}(?:倒计时|延时关机?|延迟关|定时)|(?:倒计时|延时关机?|延迟关|定时).{0,6}(?:取消|关闭|关掉|停掉|停止)/.test(text)
  const isQueryCd = /(?:倒计时|延时关机?|延迟关|定时).{0,8}(?:还剩|还有|剩余|剩下|多久|状态|开着吗|开了吗)/.test(text)
  const afterMatch = !isCancel && !isQueryCd ? (text.match(COUNTDOWN_AFTER_VERB_RE) ?? text.match(COUNTDOWN_AFTER_OBJ_RE)) : null
  const devFirstMatch = !isCancel && !isQueryCd && !afterMatch ? text.match(COUNTDOWN_DEV_FIRST_RE) : null
  if (!isCancel && !isQueryCd && !afterMatch && !devFirstMatch) return undefined

  const target = findCountdownDevice(text, viewCards, rooms)
  if (!target) return undefined

  const cap = extractCountdownCap(target, {
    online: true,
    locked: false,
    toggleEntity: toggle,
    setNumber: setNumberValue
  }, new Set())
  const ctx: VoiceContext = {
    domain: target.isPlug ? 'plug' : 'appliance',
    subject: target.name,
    room: {key: target.roomKey, label: shortRoomName(target.room)}
  }
  if (!cap) {
    return {text: `「${target.name}」暂不支持硬件倒计时关闭。`, tone: 'warn', context: ctx}
  }
  if (isQueryCd) {
    if (!cap.active) return {text: `「${target.name}」当前未开启倒计时关闭。`, tone: 'info', context: ctx}
    const detail = cap.remainingMinutes > 0
      ? `剩余 ${formatDurationMinutes(cap.remainingMinutes)}`
      : `已设定 ${formatDurationMinutes(cap.configuredMinutes)}后关闭`
    return {text: `「${target.name}」倒计时关闭进行中，${detail}。`, tone: 'info', context: ctx}
  }
  if (isCancel) {
    if (!cap.active) return {text: `「${target.name}」当前没有进行中的倒计时。`, tone: 'info', context: ctx}
    await waitForControl(cap.cancel())
    return {text: `已取消「${target.name}」的倒计时关闭。`, tone: 'ok', context: ctx}
  }
  const durRaw = afterMatch?.[1] ?? devFirstMatch?.[1] ?? ''
  const secs = parseDurationSeconds(durRaw)
  if (!secs || secs <= 0) return undefined
  const mins = Math.max(1, Math.round(secs / 60))
  if (mins < cap.minMinutes || mins > cap.maxMinutes) {
    return {
      text: `「${target.name}」硬件倒计时仅支持 ${formatDurationMinutes(cap.minMinutes)}～${formatDurationMinutes(cap.maxMinutes)}。`,
      tone: 'warn',
      context: ctx
    }
  }
  const snapped = Math.max(cap.minMinutes, Math.min(cap.maxMinutes, Math.round(mins / cap.stepMinutes) * cap.stepMinutes))
  await waitForControl(cap.start(snapped))
  return {
    text: `已为「${target.name}」设定 ${formatDurationMinutes(snapped)}后自动关闭。`,
    tone: 'ok',
    context: ctx
  }
}

async function routeCommand(
  rawInput: string,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>,
  prevContext?: VoiceContext,
  question=false,
  signal?:AbortSignal
): Promise<VoiceReply> {
  const baseText = normalize(rawInput)
  if (!baseText) return {text: '请说出一条指令，例如“打开客厅灯”或“哪些房间亮着灯”。', tone: 'info'}

  const timerReply=question && !/还剩|多久|剩余|几分钟|到了吗|到时间|结束了吗|叫我|提醒我/.test(baseText) ? undefined : await timerCommand(rawInput)
  if(inactive(signal))return cancelled
  if(timerReply)return timerReply

  if (status.value !== '已连接') {
    return {text: `当前中枢状态为「${status.value}」，暂时无法查询实时状态或执行控制。`, tone: 'warn'}
  }

  // Hard security guard before any LLM call
  if (/(门锁|智能锁|开门|开锁|解锁|反锁|报警)/.test(baseText)) {
    const {unmatched: _, ...reply} = await runLocalVoiceCommand(rawInput, viewCards, rooms, prevContext,signal)
    return reply
  }

  // 在动作解析、复合句拆分之前拦截问句与草稿请求。
  const homeReply = await voiceHomeRequest(baseText, viewCards, rooms, prevContext?.pendingPair)
  if(inactive(signal))return cancelled
  if (homeReply) return homeReply

  // 0a. Hardware Countdown Control for devices (e.g. "30分钟后关闭二弟插座", "2小时后关闭净化器", "取消二弟插座倒计时")
  const countdownReply = await handleDeviceCountdown(baseText, viewCards, rooms).catch(controlWarning)
  if (inactive(signal)) return cancelled
  if (countdownReply) return countdownReply

  // 0. Smart scene / automation creation intent (always preview & confirm, never silent-save)
  if (isSmartCreationRequest(baseText)) {
    const res = await parseSmartVoiceDraft(/燃气|天然气|煤气|气费|中燃|水费|供排水/.test(baseText) ? rawInput : baseText, viewCards, rooms)
    if (res.draft) {
      return {
        text: `已为你生成${res.draft.summary}。请点下方按钮确认后保存至 HA。`,
        tone: 'ok',
        viaAi: res.viaAi,
        smartDraft: res.draft
      }
    }
    return {
      text: res.error || '未能解析出可用的智能规则，可前往「智能」页手动配置。',
      tone: 'warn',
      viaAi: res.viaAi
    }
  }

  const waterReply=features.water && waterAnswer(baseText,utilityAccounts.value.filter(a=>a.water))
  if(waterReply)return {tone:'info',text:waterReply}
  const gasReply=features.gas && gasAnswer(baseText,utilityAccounts.value.filter(a=>!a.water),todayCN())
  if(gasReply)return {tone:'info',text:gasReply}

  const compound = !question && isCompoundCommand(baseText)

  // 1. Simple single-action command: local rules first (0ms instant execution)
  let localMiss: LocalVoiceReply | undefined
  if (!compound) {
    const localReply = await runLocalVoiceCommand(rawInput, viewCards, rooms, prevContext,signal)
    if (!localReply.unmatched) {
      const {unmatched: _, ...reply} = localReply
      return reply
    }
    if(question)return {tone:'info',text:'暂时没有查到相关信息。'}
    localMiss = localReply
  }

  // 2. Compound sentence or local-rule miss: call GLM-4.7-Flash intent backend
  if(inactive(signal))return cancelled
  const actions = features.cloudAI ? await requestAiIntent(baseText, buildAiCatalog(viewCards, rooms), prevContext?.domain ? prevContext : undefined,signal) : null
  if(inactive(signal))return cancelled
  if (actions?.length) {
    // Run independent device actions in parallel so multi-light / multi-device commands fire together.
    const sameLightAdjust = actions.some(a => a.type === 'light_power') &&
      actions.some(a => a.type === 'light_brightness' || a.type === 'light_temp')
    const results = sameLightAdjust
      ? await actions.reduce<Promise<LocalVoiceReply[]>>(async (accP, act) => {
          const acc = await accP
          if(inactive(signal))return [cancelled]
          if(acc.some(r=>r.tone==='warn'))return acc
          acc.push(await executeValidatedAiAction(act, baseText, viewCards, rooms,signal).catch(controlWarning))
          return acc
        }, Promise.resolve([]))
      : await Promise.all(actions.map(act => executeValidatedAiAction(act, baseText, viewCards, rooms,signal).catch(controlWarning)))
    return {...summarizeActionReplies(results), viaAi: true}
  }

  // 3. Graceful fallback when LLM API key is missing or request failed
  if (compound) {
    const clauses = splitSimpleCompoundClauses(baseText)
    if (clauses.length >= 2) {
      const results = await Promise.all(clauses.map(clause => runLocalVoiceCommand(clause, viewCards, rooms, prevContext,signal)))
      // 已拆分执行过的部分不能再随原句重复发送。
      return summarizeActionReplies(results.map(r=>r.unmatched?{tone:'warn',text:'有一条指令没听清，请单独说一次。'}:r))
    }
    const {unmatched: _, ...fallback} = await runLocalVoiceCommand(rawInput, viewCards, rooms, prevContext,signal)
    return fallback
  }

  const {unmatched: _, ...reply} = localMiss ?? await runLocalVoiceCommand(rawInput, viewCards, rooms, prevContext,signal)
  return reply
}
