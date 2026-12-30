import type {ApplianceType} from './home'

export type DeviceGlyphKind =
  | 'vacuum' | 'lock' | 'fridge' | 'washer' | 'dryer' | 'water_heater'
  | 'hood' | 'kettle' | 'cooker' | 'air_fryer' | 'climate' | 'bathheater' | 'fan'
  | 'purifier' | 'humidifier' | 'cover' | 'tv' | 'speaker' | 'gateway'
  | 'plug' | 'presence' | 'wireless_switch' | 'gas' | 'printer' | 'sensor' | 'generic'

export function resolveDeviceGlyph(card: {
  name: string
  model?: string
  isPlug?: boolean
  presence?: string
  isWirelessSwitch?: boolean
  isVacuum?: boolean
  isLock?: boolean
  isGasGuard?: boolean
  isPrinter?: boolean
  applianceType?: ApplianceType | null
}): DeviceGlyphKind {
  if (card.isVacuum) return 'vacuum'
  if (card.isLock) return 'lock'
  if (card.isPlug) return 'plug'
  if (card.presence) return 'presence'
  if (card.isWirelessSwitch) return 'wireless_switch'
  if (card.isGasGuard) return 'gas'
  if (card.isPrinter) return 'printer'

  const name = card.name || ''
  const kind = card.model?.split('.')[1] ?? ''

  if (/浴霸/.test(name) || kind === 'bhf_light' || kind === 'bathheater') return 'bathheater'
  if (/净化|新风/.test(name) || kind === 'airp' || kind === 'airfresh') return 'purifier'
  if (/音箱|小爱/.test(name) || kind === 'speaker') return 'speaker'
  if (/电视/.test(name) || kind === 'tv') return 'tv'
  if (/网关|中枢/.test(name) || kind === 'gateway') return 'gateway'

  if (card.applianceType) {
    if (card.applianceType === 'media') return /音箱|小爱/.test(name) ? 'speaker' : 'tv'
    return card.applianceType
  }

  if (/冰箱/.test(name)) return 'fridge'
  if (/洗衣机|洗烘/.test(name)) return 'washer'
  if (/干衣机|烘干/.test(name)) return 'dryer'
  if (/热水器/.test(name)) return 'water_heater'
  if (/油烟机|烟机/.test(name)) return 'hood'
  if (/水壶|烧水|饮水|茶吧|净水/.test(name)) return 'kettle'
  if (/炸锅|air[ _-]?fryer/i.test(name + ' ' + (card.model ?? ''))) return 'air_fryer'
  if (/电饭|饭煲|饭锅|压力锅|电炖|炖锅|微波|烤箱/.test(name)) return 'cooker'
  if (/空调|取暖|暖风|地暖/.test(name)) return 'climate'
  if (/风扇|落地扇|循环扇/.test(name)) return 'fan'
  if (/加湿|除湿/.test(name)) return 'humidifier'
  if (/窗帘|晾衣/.test(name)) return 'cover'
  if (/天然气|燃气|可燃气体|烟雾卫士|烟感/.test(name) || ['sensor_natgas', 'sensor_smoke'].includes(kind)) return 'gas'
  if (/传感|温湿度|门窗|水浸|烟雾|光照/.test(name)) return 'sensor'
  return 'generic'
}
