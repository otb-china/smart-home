import {home, hubAddress, selectHub} from './hub'
import {createLightCommands} from './lightCommands'
import { computed, ref, shallowRef } from 'vue'
import { Auth, ERR_INVALID_AUTH, genClientId, getAuth, createConnection, subscribeEntities, callService, type AuthData, type Connection, type HassEntities } from 'home-assistant-js-websocket'

interface Device { entry_type?:string; manufacturer?:string; id:string; name:string; name_by_user?:string; area_id?:string; model?:string }
interface Entity { original_name?:string; entity_id:string; platform:string; device_id:string; area_id?:string; disabled_by?:string }
interface Area { area_id:string; name:string }
const brands:Record<string,string> = { xiaomi_home:'米家', haier:'海尔智家', ecovacs:'科沃斯' }
const services = new Set(['sun','backup','google_translate','met','hassio','radio_browser','shopping_list'])
const devices = ref<Device[]>([])
const entities = ref<Entity[]>([])
const areas = ref<Area[]>([])
const states = shallowRef<HassEntities>({})
const weatherLabels:Record<string,string> = {
  'clear-night':'晴夜', sunny:'晴', cloudy:'阴', partlycloudy:'多云', fog:'雾', hail:'冰雹',
  lightning:'雷电', 'lightning-rainy':'雷雨', pouring:'大雨', rainy:'雨', snowy:'雪',
  'snowy-rainy':'雨夹雪', windy:'有风', 'windy-variant':'多云有风', exceptional:'异常天气'
}
const sunTime = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
const weatherIds = computed(()=>entities.value.filter(e=>e.platform==='met' && !e.disabled_by &&
  e.entity_id.startsWith('weather.')).map(e=>e.entity_id))
export const conditions = computed(()=>{
  const parts:string[]=[]
  const weather=weatherIds.value.map(id=>states.value[id]).find(w=>w && !['unknown','unavailable'].includes(w.state))
  if(weather){
    const {temperature,temperature_unit}=weather.attributes
    if(weatherLabels[weather.state]) parts.push(weatherLabels[weather.state])
    if(typeof temperature==='number' && temperature_unit) parts.push(temperature+' '+temperature_unit)
  }
  const sun=states.value['sun.sun']
  if(sun && ['above_horizon','below_horizon'].includes(sun.state)){
    for(const [key,label] of [['next_rising','日出'],['next_setting','日落']] as const){
      const date=Date.parse(sun.attributes[key])
      if(Number.isFinite(date)) parts.push(label+' '+sunTime.format(date))
    }
  }
  return parts
})
export const status = ref('未连接')
export const busy = ref('')
export const notice = ref('')
const lightCommands = createLightCommands(message=>{notice.value=message})
let connection:Connection | undefined
export {home}
const extraKey = 'smart-home:platforms:v1:' + location.pathname + ':' + home
function loadPlatforms():string[] {
  try {
    const list = JSON.parse(read(extraKey,true) || '[]')
    if (Array.isArray(list)) return list.filter(id=>typeof id==='string')
  } catch { /* Ignore malformed preferences. */ }
  return []
}
export const extras = ref(loadPlatforms())
// Use the same device eligibility for brand discovery and the dashboard.
const deviceEntities = computed(()=>{
  const ids = new Set(devices.value.filter(d=>d.entry_type!=='service').map(d=>d.id))
  return entities.value.filter(e=>e.platform && !services.has(e.platform) && !e.disabled_by && ids.has(e.device_id))
})
export const platforms = computed(()=>{
  const available = new Map<string,Set<string>>()
  const manufacturers = new Map(devices.value.map(d=>[d.id,d.manufacturer?.trim()]))
  for (const e of deviceEntities.value) {
    const ids = available.get(e.platform) ?? new Set<string>()
    ids.add(e.device_id)
    available.set(e.platform,ids)
  }
  return Array.from(available, ([id, ids])=>{
    const names = new Set(Array.from(ids,device=>manufacturers.get(device)))
    const manufacturer = names.size===1 ? [...names][0] : undefined
    return {id,name:brands[id] || manufacturer || id,count:ids.size,builtin:!!brands[id]}
  }).sort((a,b)=>Number(b.builtin)-Number(a.builtin))
})
const platformNames = computed(()=>new Map(platforms.value.map(p=>[p.id,p.name])))
export function showPlatform(id:string, enabled:boolean) {
  extras.value = enabled ? [...new Set([...extras.value,id])] : extras.value.filter(p=>p!==id)
  write(extraKey,JSON.stringify(extras.value),true)
}
// Only expose the controls registered for this hood. Read choices from live HA attributes.
function hoodChoices(domain:string, name:string, attrs:Record<string,unknown>):string[] {
  if (domain==='select' && ['工作模式','智慧风档位'].includes(name)) {
    return Array.isArray(attrs.options) ? attrs.options.filter(v=>typeof v==='string') : []
  }
  if (domain!=='number' || !['爆炒档风量','智慧风档风量','炖煮档风量'].includes(name)) return []
  const min=Number(attrs.min), max=Number(attrs.max)
  if (!Number.isInteger(min) || !Number.isInteger(max) || max<min || max-min>30 || Number(attrs.step)!==1) return []
  return Array.from({length:max-min+1},(_,i)=>String(min+i))
}
function lightSettings(attrs: Record<string,unknown>) {
  const modes = Array.isArray(attrs.supported_color_modes) ? attrs.supported_color_modes : []
  const dimmable = modes.some(mode => ['brightness','color_temp','hs','xy','rgb','rgbw','rgbww','white'].includes(mode))
  const min = Number(attrs.min_color_temp_kelvin)
  const max = Number(attrs.max_color_temp_kelvin)
  const kelvin = Number(attrs.color_temp_kelvin)
  const level = attrs.brightness
  return {
    dimmable,
    percent: typeof level === 'number' && level > 0 && level <= 255 ? Math.max(1,Math.round(level*100/255)) : null,
    temperature: modes.includes('color_temp') && Number.isInteger(min) && Number.isInteger(max) && min>0 && min<max
      ? {min,max,value:kelvin>=min && kelvin<=max ? kelvin : null} : null
  }
}

const entitiesByDevice = computed(()=>{
  const map = new Map<string, Entity[]>()
  for (const e of deviceEntities.value) {
    if (!brands[e.platform] && !extras.value.includes(e.platform)) continue
    const list = map.get(e.device_id) ?? []
    list.push(e)
    map.set(e.device_id,list)
  }
  return map
})

export const cards = computed(() => devices.value.flatMap(device => {
  const entries = entitiesByDevice.value.get(device.id) ?? []
  const first = entries.find(e=>brands[e.platform]) ?? entries[0]
  if (!first) return []
  // Switch entities can also be lock settings and alarm controls.
  const kind = device.model?.split('.')[1]
  const controls: Record<string,string[]> = {
    light:['light'], switch:['switch','light'], plug:['switch'],
    fan:['fan'], airp:['fan'], humidifier:['humidifier'], bhf_light:['light']
  }
  const allowed = first.platform === 'xiaomi_home' && kind ? controls[kind] : []
  const items = entries.map(e => {
    const state = states.value[e.entity_id]
    const domain = e.entity_id.split('.')[0]!
    const pending = lightCommands.pending.get(e.entity_id)
    const value = pending?.power ?? state?.state ?? 'unavailable'
    const hood = e.platform==='haier' && device.model==='CXW-358-C5K90BGUD'
    const field = e.original_name || ''
    const hoodSwitch = hood && domain==='switch' && ['开关机状态','照明状态','智能换气功能状态'].includes(field)
    const choices = hood && state && value!=='unavailable' ? hoodChoices(domain,field,state.attributes) : []
    const label:Record<string,string> = {on:'开启',off:'关闭',unavailable:'不可用',unknown:'未知'}
    if(e.platform==='ecovacs' && domain==='vacuum') {
      Object.assign(label,{docked:'已停靠',cleaning:'清扫中',returning:'回充中',idle:'空闲',paused:'已暂停',error:'故障'})
    }
    return { battery:state?.attributes.device_class==='battery' && domain==='sensor', id:e.entity_id, switching:!!pending?.power, powerBusy:!!(pending?.power || pending?.sending), choices, priority:hoodSwitch ? (field==='开关机状态'?4:field==='照明状态'?3:2) : choices.length?1:0, name:state?.attributes.friendly_name || e.entity_id,
      light: domain==='light' && e.platform==='xiaomi_home' && (kind==='light' || kind==='bhf_light')
        ? lightSettings({...state?.attributes,...pending?.settings}) : null,
      value, display:domain === 'binary_sensor' && ['on','off'].includes(value) ? (value==='on'?'是':'否') : label[value] ?? value + (state?.attributes.unit_of_measurement || ''),
      toggle: (hoodSwitch || (e.platform==='xiaomi_home' && !!allowed?.includes(domain))) && ['on','off'].includes(value) }
  })
  items.sort((a,b)=>b.priority-a.priority || Number(b.toggle)-Number(a.toggle))
  return [{id:device.id, name:device.name_by_user || device.name || device.model || '未命名设备',
    isLamp:items.some(i=>i.light),
    areaId:device.area_id || first.area_id,
    room:areas.value.find(a=>a.area_id === (device.area_id || first.area_id))?.name || '未分区',
    brandKey:first.platform, brand:platformNames.value.get(first.platform) || first.platform, items, active:items.some(i=>i.toggle && i.value==='on')}]
}))
export const syncError = ref('')
export const subscriptionWarning = ref('')
export const registryLoaded = ref(false)
let pendingSync: number | undefined
let syncVersion = 0

function cancelSync() {
  window.clearTimeout(pendingSync)
  pendingSync = undefined
  syncVersion++
}

// One device can register dozens of entities in quick succession.
function scheduleSync(c: Connection) {
  if (connection !== c || status.value !== '已连接' || pendingSync !== undefined) return
  pendingSync = window.setTimeout(() => void sync(), 500)
}

function watchRegistries(c: Connection) {
  // The websocket client restores subscriptions on reconnect.
  for (const registry of ['device', 'entity', 'area']) {
    void c.subscribeEvents(() => scheduleSync(c), registry + '_registry_updated').catch(() => {
      if (connection === c) subscriptionWarning.value = '部分设备变更无法实时接收，切回栖光时会自动同步。'
    })
  }
}

export function syncOnReturn() {
  if (document.visibilityState === 'visible' && connection) scheduleSync(connection)
}
document.addEventListener('visibilitychange', syncOnReturn)
window.addEventListener('focus', syncOnReturn)

async function sync() {
  const c = connection
  if (!c || status.value !== '已连接') return
  cancelSync()
  const version = syncVersion
  try {
    const list = <T>(type:string) => c.sendMessagePromise<T[]>({type:'config/'+type+'_registry/list'})
    const result = await Promise.all([list<Device>('device'),list<Entity>('entity'),list<Area>('area')])
    if (version !== syncVersion) return
    ;[devices.value,entities.value,areas.value] = result
    registryLoaded.value = true
    syncError.value = ''
  } catch {
    if (version === syncVersion) syncError.value = '读取设备列表失败，请检查权限，切回栖光时会自动重试。'
  }
}
const hassUrl = home.replace(/\/$/, '')
const authKey = (address:string) => `smart-home:ha:v1:${location.pathname}:${address}`
const key = authKey(hassUrl)
const preference = key + ':remember'
export const remember = ref(false)
export const hasSession = ref(false)
export const storageWarning = ref('')
let auth: Auth | undefined

function read(key: string, persistent = false) {
  try {
    return (persistent ? localStorage : sessionStorage).getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null, persistent = false) {
  try {
    const store = persistent ? localStorage : sessionStorage
    if (value === null) store.removeItem(key)
    else store.setItem(key, value)
  } catch {
    storageWarning.value = '浏览器存储不可用，无法保存设置或登录信息，请检查站点权限。'
  }
}

function saveTokens(data: AuthData | null) {
  if (!data?.refresh_token || auth?.data !== data) return
  write(key, data.refresh_token, remember.value)
}

function clearSession(remove = true) {
  cancelSync()
  syncError.value = ''
  subscriptionWarning.value = ''
  if (remove) write(key, null, remember.value)
  auth = undefined
  hasSession.value = false
  remember.value = false
  const old = connection
  connection = undefined
  old?.close()
  registryLoaded.value = false
  devices.value = []
  entities.value = []
  areas.value = []
  lightCommands.reset()
  states.value = {}
  status.value = '未连接'
}

export async function logout() {
  const current = auth
  clearSession()
  notice.value = ''
  if (!current) return
  status.value = '退出中'
  try {
    await Promise.race([
      current.revoke(),
      new Promise((_, reject) => setTimeout(reject, 8000))
    ])
  } catch {
    notice.value = '未能确认中枢已撤销授权，请在 Home Assistant 个人资料中检查。'
  } finally {
    status.value = '未连接'
  }
}

function expired() {
  clearSession()
  notice.value = '授权已失效，请重新连接 Home Assistant。'
}

export async function login(input = home) {
  const address = hubAddress(input)
  if (!address || (hasSession.value && address !== home) || status.value !== '未连接') return
  status.value = '连接中'
  notice.value = ''
  const callback = new URLSearchParams(location.search).has('auth_callback')
  let current = auth
  try {
    if (!current) {
      if (callback) {
        remember.value = read(preference) === '1'
        write(preference, null)
      } else {
        selectHub(address,remember.value)
        sessionStorage.setItem(authKey(address)+':remember', remember.value ? '1' : '0')
      }
      current = auth = await getAuth({hassUrl:address, limitHassInstance:true, redirectUrl:location.origin+location.pathname, saveTokens})
      history.replaceState(null,'',location.pathname)
      saveTokens(current.data)
      hasSession.value = true
    }
    if (current.expired) await current.refreshAccessToken()
    if (current !== auth) return
    const c = await createConnection({auth: current})
    if (current !== auth) return c.close()
    connection = c
    c.addEventListener('disconnected',()=>{
      if (connection !== c) return
      cancelSync()
      status.value='重连中'
      lightCommands.reset()
      states.value={}
    })
    c.addEventListener('ready',()=>{
      if (connection !== c) return
      status.value='已连接'
      void sync()
    })
    c.addEventListener('reconnect-error',()=>{if (connection === c) expired()})
    subscribeEntities(c, data=>{
      if (connection !== c) return
      states.value={...data}
      lightCommands.reconcile(data)
    })
    status.value='已连接'
    watchRegistries(c)
    await sync()
  } catch (error) {
    if (current !== auth) return
    if (callback) history.replaceState(null,'',location.pathname)
    if (error === ERR_INVALID_AUTH) return expired()
    status.value='未连接'
    notice.value='连接失败，请确认本机能打开中枢地址，并检查 HA 的跨域设置和 WebSocket 连接。'
  }
}
export type LightItem = (typeof cards.value)[number]['items'][number] & {light: ReturnType<typeof lightSettings>}
export type Adjustment = 'brightness' | 'color_temp_kelvin'

export async function toggleRoomLights(ids:string[], target?:'on'|'off') {
  if (!connection || status.value!=='已连接') return
  const requested = new Set(ids)
  const lights = cards.value.flatMap(card=>card.items)
    .filter(item=>item.light && item.toggle && requested.has(item.id))
  if (!lights.length) return
  const desired=target ?? (lights.some(item=>item.value==='on')?'off':'on')
  const targets=lights.filter(item=>item.value!==desired).map(item=>item.id)
  if(!targets.length || lights.some(item=>item.powerBusy)) return
  notice.value=''
  await lightCommands.power(connection,targets,desired)
}

export async function adjustLight(id:string, field:Adjustment, value:number) {
  const item = cards.value.flatMap(c=>c.items).find(i=>i.id===id)
  if (!connection || status.value!=='已连接' || !item?.toggle || item.switching ||
      !item.light || item.value!=='on' || !Number.isInteger(value)) return
  const {temperature, dimmable} = item.light
  if (field==='brightness') {
    if (!dimmable || value<1 || value>100) return
    value = Math.round(value*255/100)
  } else if (!temperature || value<temperature.min || value>temperature.max) return
  if (lightCommands.pending.get(id)?.settings[field]===value) return
  notice.value=''
  await lightCommands.adjust(connection,id,{[field]:value},()=>states.value)
}

export async function toggle(id:string, choice?:string) {
  const item = cards.value.flatMap(c=>c.items).find(i=>i.id===id)
  if (!connection || !item || status.value!=='已连接') return
  const domain=id.split('.')[0]!
  if (domain==='light' && choice===undefined && item.toggle) {
    if (item.powerBusy) return
    notice.value=''
    return lightCommands.power(connection,[id],item.value==='off'?'on':'off')
  }
  if (busy.value) return
  let service:string, prompt:string
  let data:object={}
  if (choice!==undefined) {
    if (!item.choices.includes(choice) || item.value===choice) return
    service=domain==='select'?'select_option':'set_value'
    data=domain==='select'?{option:choice}:{value:Number(choice)}
    prompt='将「'+item.name+'」设为「'+choice+'」'
  } else {
    if (!item.toggle) return
    const on=item.value==='off'
    service=on?'turn_on':'turn_off'
    prompt=(on?'开启':'关闭')+'「'+item.name+'」'
  }
  if (!confirm('确认'+prompt+'？')) return
  busy.value=id
  notice.value=''
  try {
    await callService(connection,domain,service,data, {entity_id:id})
    notice.value='指令已发送，请以设备回报状态为准'
  } catch { notice.value='操作失败，请检查设备连接' }
  finally {busy.value=''}
}
window.addEventListener('pageshow', event=>{
  if (event.persisted) syncOnReturn()
  if (event.persisted && !auth && status.value==='连接中') status.value='未连接'
})
if (new URLSearchParams(location.search).has('auth_callback')) {
  if (home) void login()
  else {
    history.replaceState(null,'',location.pathname)
    notice.value='未找到中枢地址，请在同一浏览器中重新授权。'
  }
} else if (home) {
  const temporary = read(key)
  const token = temporary || read(key, true)
  if (token) {
    remember.value = !temporary
    hasSession.value = true
    auth = new Auth({
      hassUrl, clientId: genClientId(), refresh_token: token,
      access_token: '', expires: 0, expires_in: 0
    }, saveTokens)
    void login()
  }
}

window.addEventListener('storage', event => {
  if (!remember.value || !auth || event.storageArea !== localStorage) return
  if (event.key !== key && event.key !== null) return
  if (event.newValue === auth.data.refresh_token) return
  clearSession(false)
  if (event.newValue) location.reload()
  else notice.value = '此设备已退出登录。'
})
