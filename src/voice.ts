import {
  status, conditions, toggleRoomLights, adjustLight,
  setWallGroupPower, setPlugPower, runVacuum, cleanVacuumRooms, resolveVacuumRooms, pressButton, toggle,
  setNumberValue, controlClimate, controlWaterHeater, controlFan, controlHumidifier, controlCover, controlMedia,
  type cards, type LightItem, type VacuumItem, type ApplianceType
} from './home'

export type VoiceCard = (typeof cards.value)[number] & {
  roomKey: string
  highlights: string[]
}

export interface VoiceSuggestion {
  label: string
  command: string
}

export interface VoiceReply {
  text: string
  tone: 'ok' | 'info' | 'warn'
  suggestions?: VoiceSuggestion[]
}

function normalize(raw: string) {
  return raw
    .trim()
    .replace(/[，。！？、,.!?；;：:“”"'`~～]/g, ' ')
    .replace(/^(?:请问?|帮我|麻烦|能不能|可以|小栖|栖光)+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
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
    if (!card.isLamp) continue
    const items = card.items.filter((i): i is LightItem => !!i.light)
    for (const item of items) {
      allLamps.push({
        item,
        name: items.length === 1 ? card.name : item.name,
        room: shortRoomName(card.room),
        roomKey: card.roomKey
      })
    }
  }

  // 1. Exact/substring match on specific lamp name (prefer longer names first)
  const roomSet = new Set(matchedRooms.map(r => r.key))
  const byName = allLamps
    .filter(l => l.name.length >= 2 && text.includes(l.name))
    .sort((a, b) => b.name.length - a.name.length)
  if (byName.length) {
    const scoped = roomSet.size ? byName.filter(l => roomSet.has(l.roomKey)) : byName
    if (scoped.length) return {lamps: scoped, label: scoped.map(l => l.name).join('、')}
    return {lamps: byName, label: byName.map(l => l.name).join('、')}
  }

  // 2. Fixture keyword + room (e.g. "主卧吊灯", "客厅灯带", "主卧射灯")
  const fixtureKeyword = text.match(/(灯带|吊灯|顶灯|射灯|筒灯|台灯|桌灯|吸顶灯|浴霸灯|氛围灯)/)?.[1]
  if (fixtureKeyword) {
    const pool = roomSet.size ? allLamps.filter(l => roomSet.has(l.roomKey)) : allLamps
    const hit = pool.filter(l => l.name.includes(fixtureKeyword))
    if (hit.length) return {lamps: hit, label: hit.map(l => l.room + l.name.replace(l.room, '')).join('、')}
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

export async function runVoiceCommand(
  rawInput: string,
  viewCards: readonly VoiceCard[],
  rooms: Map<string, string>
): Promise<VoiceReply> {
  const text = normalize(rawInput)
  if (!text) return {text: '请说出或输入一条指令，例如“打开客厅灯”或“哪些房间亮着灯”。', tone: 'info'}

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

  // 1. Weather & Sun queries
  if (/(天气|日出|日落|室外温度|外面.*度|今天.*度|现在几度)/.test(text)) {
    if (!conditions.value.length) return {text: '当前未获取到天气或日出日落信息。', tone: 'warn'}
    return {text: `当前环境信息：${conditions.value.join(' · ')}。`, tone: 'info'}
  }

  // 2. Presence sensor queries
  if (/(有人|无人|人在)/.test(text)) {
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

  // 3. Robot Vacuum (Ecovacs) control & query
  const vacuumCard = viewCards.find(c => c.isVacuum)
  const mentionsVacuum = /(扫地|扫地机|机器人|地宝|小科|集尘|清空垃圾桶|回充|回去充电|拖地|边扫边拖|先扫后拖)/.test(text) ||
    (vacuumCard && text.includes(vacuumCard.name))
  if (mentionsVacuum) {
    if (!vacuumCard) return {text: '未找到扫地机器人设备。', tone: 'warn'}
    const vItem = vacuumCard.items.find((i): i is VacuumItem => !!i.vacuum)
    if (!vItem) return {text: `「${vacuumCard.name}」暂不支持控制。`, tone: 'warn'}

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

    if (/(清空垃圾桶|集尘|倒垃圾)/.test(text)) {
      const btn = vacuumCard.items.find(i => i.pressable)
      if (!btn) return {text: `${vacuumCard.name}暂未找到可用的清空垃圾桶按钮。`, tone: 'warn'}
      await pressButton(btn.id)
      return {text: `已向「${vacuumCard.name}」发送清空垃圾桶指令。`, tone: 'ok'}
    }
    if (/(回充|充电|回家|回去|结束并返回)/.test(text)) {
      if (vItem.value === 'docked') return {text: `${vacuumCard.name}已经在充电座上了。`, tone: 'info'}
      await runVacuum(vItem.id, 'return_to_base')
      return {text: `已让「${vacuumCard.name}」返回充电座。`, tone: 'ok'}
    }
    if (/(寻找|找一下|在哪|叫一声|发声)/.test(text)) {
      await runVacuum(vItem.id, 'locate')
      return {text: `已向「${vacuumCard.name}」发送定位发声指令。`, tone: 'ok'}
    }
    if (/暂停/.test(text)) {
      await runVacuum(vItem.id, 'pause')
      return {text: `已向「${vacuumCard.name}」发送暂停清扫指令。`, tone: 'ok'}
    }
    if (/停止|结束/.test(text)) {
      await runVacuum(vItem.id, 'stop')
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
      await toggle(modeItem.id, targetMode)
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
          await toggle(waterItem.id, String(val))
          return {text: `已将「${vacuumCard.name}」水量调至 ${val}。`, tone: 'ok'}
        }
        return {text: `水量范围应在 ${waterItem.range.min}～${waterItem.range.max} 之间。`, tone: 'warn'}
      }
      const targetWater = waterItem.choices.find(c => text.toLowerCase().includes(c.toLowerCase()))
      if (targetWater) {
        await toggle(waterItem.id, targetWater)
        return {text: `已将「${vacuumCard.name}」水量设为 ${targetWater}。`, tone: 'ok'}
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
      if (!targetSpeed) {
        return {
          text: `请选择「${vacuumCard.name}」要切换的吸力档位：`,
          tone: 'info',
          suggestions: vItem.vacuum.fanSpeeds.map(s => ({label: `吸力设为 ${s}`, command: `${vacuumCard.name}吸力设为${s}`}))
        }
      }
      await runVacuum(vItem.id, 'set_fan_speed', targetSpeed)
      return {text: `已将「${vacuumCard.name}」吸力档位指令下发为「${targetSpeed}」。`, tone: 'ok'}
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
        const ok = await cleanVacuumRooms(vItem.id, hitRooms.map(r => r.id), passes)
        if (!ok) return {text: `未能向「${vacuumCard.name}」发送区域清扫指令，请检查设备连接。`, tone: 'warn'}
        return {text: `已让「${vacuumCard.name}」前往打扫${hitRooms.map(r => r.name).join('、')}（${passes} 遍）。`, tone: 'ok'}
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

      await runVacuum(vItem.id, 'start')
      return {text: `已让「${vacuumCard.name}」开始全屋清扫。`, tone: 'ok'}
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

  // 4. All Home Appliances query & safe control
  const appliancePatterns: [RegExp, ApplianceType, string][] = [
    [/(电水壶|烧水壶|恒温水壶|热水壶|水壶|饮水机)/, 'kettle', '电水壶'],
    [/(电饭锅|电饭煲|饭煲|饭锅|压力锅)/, 'cooker', '电饭锅'],
    [/(洗衣机|洗烘)/, 'washer', '洗衣机'],
    [/(干衣机|烘干机)/, 'dryer', '干衣机'],
    [/(电热水器|热水器)/, 'water_heater', '热水器'],
    [/(吸油烟机|抽油烟机|油烟机|烟机)/, 'hood', '吸油烟机'],
    [/(冰箱)/, 'fridge', '冰箱'],
    [/(空调|浴霸|取暖器|暖风机)/, 'climate', '空调'],
    [/(电风扇|落地扇|循环扇|风扇|空气净化器|净化器)/, 'fan', '风扇'],
    [/(加湿器|除湿机)/, 'humidifier', '加湿器'],
    [/(窗帘|晾衣架)/, 'cover', '窗帘'],
    [/(电视|音箱)/, 'media', '电视']
  ]
  const hitAppliance = appliancePatterns.find(([re]) => re.test(text))
  if (hitAppliance) {
    const [, appType, label] = hitAppliance
    const candidates = viewCards.filter(c => c.applianceType === appType || c.name.includes(label))
    const device = (matchedRooms.length
      ? candidates.find(c => matchedRooms.some(r => r.key === c.roomKey))
      : undefined) ?? candidates[0]
    if (!device) return {text: `未找到「${label}」设备。`, tone: 'warn'}

    // Temperature or numeric setting (e.g. "热水器调到55度", "空调调到26度", "电水壶保温调到85度")
    const numValMatch = text.match(/(-?\d{1,3})\s*(?:度|℃|°|%)/)
    const targetNum = numValMatch ? Number(numValMatch[1]) : null
    if (targetNum !== null && /(调到|调成|设为|设置|温度|保温|湿度|风速|开到)/.test(text)) {
      const cli = device.items.find(i => i.climate)
      if (cli?.climate?.canTargetTemp && /度|℃|°|温度/.test(text)) {
        const ok = await controlClimate(cli.id, 'temperature', targetNum)
        return ok
          ? {text: `已将${device.name}目标温度设为 ${targetNum}°C。`, tone: 'ok'}
          : {text: `目标温度需在 ${cli.climate.minTemp}～${cli.climate.maxTemp}°C 之间。`, tone: 'warn'}
      }
      const wh = device.items.find(i => i.waterHeater)
      if (wh?.waterHeater?.canTargetTemp && /度|℃|°|温度/.test(text)) {
        const ok = await controlWaterHeater(wh.id, 'temperature', targetNum)
        return ok
          ? {text: `已将${device.name}目标水温设为 ${targetNum}°C。`, tone: 'ok'}
          : {text: `目标水温需在 ${wh.waterHeater.minTemp}～${wh.waterHeater.maxTemp}°C 之间。`, tone: 'warn'}
      }
      const hum = device.items.find(i => i.humidifier)
      if (hum?.humidifier && /%|湿度/.test(text)) {
        const ok = await controlHumidifier(hum.id, 'humidity', targetNum)
        return ok
          ? {text: `已将${device.name}目标湿度设为 ${targetNum}%。`, tone: 'ok'}
          : {text: `目标湿度需在 ${hum.humidifier.minHumidity}～${hum.humidifier.maxHumidity}% 之间。`, tone: 'warn'}
      }
      const fan = device.items.find(i => i.fan)
      if (fan?.fan?.canSpeed && /%|风速/.test(text)) {
        const ok = await controlFan(fan.id, 'percentage', targetNum)
        return ok
          ? {text: `已将${device.name}风速调至 ${targetNum}%。`, tone: 'ok'}
          : {text: '风速需在 0～100% 之间。', tone: 'warn'}
      }
      const cv = device.items.find(i => i.cover)
      if (cv?.cover?.canPosition && /%|开到/.test(text)) {
        const ok = await controlCover(cv.id, 'set_cover_position', targetNum)
        return ok
          ? {text: `已将${device.name}位置调至 ${targetNum}%。`, tone: 'ok'}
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
        const ok = await setNumberValue(numItem.id, targetNum)
        return ok
          ? {text: `已将「${numItem.name}」设为 ${targetNum}${numItem.range.unit}。`, tone: 'ok'}
          : {text: `「${numItem.name}」可调范围为 ${numItem.range.min}～${numItem.range.max}${numItem.range.unit}。`, tone: 'warn'}
      }
    }

    // Cover open/close/stop
    const coverItem = device.items.find(i => i.cover)
    if (coverItem && (action || /暂停|停止/.test(text))) {
      const act = /暂停|停止/.test(text) ? 'stop_cover' : action === 'on' ? 'open_cover' : 'close_cover'
      const ok = await controlCover(coverItem.id, act)
      return ok
        ? {text: `已向「${device.name}」发送${act === 'stop_cover' ? '暂停' : act === 'open_cover' ? '打开' : '关闭'}指令。`, tone: 'ok'}
        : {text: `「${device.name}」当前无法执行该操作。`, tone: 'warn'}
    }

    // Power / feature toggle / start-stop button
    if (action || /暂停|停止|取消/.test(text)) {
      const cli = device.items.find(i => i.climate)
      if (cli && action) {
        const ok = await controlClimate(cli.id, action === 'on' ? 'turn_on' : 'turn_off')
        return ok ? {text: `已${action === 'on' ? '开启' : '关闭'}「${device.name}」。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const wh = device.items.find(i => i.waterHeater)
      if (wh && action) {
        const ok = await controlWaterHeater(wh.id, action === 'on' ? 'turn_on' : 'turn_off')
        return ok ? {text: `已${action === 'on' ? '开启' : '关闭'}「${device.name}」。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const fan = device.items.find(i => i.fan)
      if (fan && action) {
        const ok = await controlFan(fan.id, action === 'on' ? 'turn_on' : 'turn_off')
        return ok ? {text: `已${action === 'on' ? '开启' : '关闭'}「${device.name}」。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const hum = device.items.find(i => i.humidifier)
      if (hum && action) {
        const ok = await controlHumidifier(hum.id, action === 'on' ? 'turn_on' : 'turn_off')
        return ok ? {text: `已${action === 'on' ? '开启' : '关闭'}「${device.name}」。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const mp = device.items.find(i => i.media)
      if (mp && (action || /暂停/.test(text))) {
        const act = /暂停/.test(text) ? 'media_play_pause' : action === 'on' ? 'turn_on' : 'turn_off'
        const ok = await controlMedia(mp.id, act)
        return ok ? {text: `已向「${device.name}」发送指令。`, tone: 'ok'} : {text: `「${device.name}」暂不支持此操作。`, tone: 'warn'}
      }
      const targetSwitch = (/照明|灯/.test(text) && device.items.find(i => i.toggle && i.name.includes('照明')))
        || (/换气/.test(text) && device.items.find(i => i.toggle && i.name.includes('换气')))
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
        await toggle(targetSwitch.id)
        return {text: `已发送${action === 'on' ? '开启' : '关闭'}「${targetSwitch.name}」指令。`, tone: 'ok'}
      }
      const targetBtn = device.items.find(i => i.pressable && (
        (/停止|取消/.test(text) && /停止|取消/.test(i.name)) ||
        (/暂停/.test(text) && /暂停/.test(i.name)) ||
        (action === 'on' && /开始|启动|烧水|烹饪/.test(i.name))
      ))
      if (targetBtn) {
        await pressButton(targetBtn.id)
        return {text: `已触发「${targetBtn.name}」。`, tone: 'ok'}
      }
    }

    const validSensors = device.items.filter(i => !i.id.startsWith('event.') && !['unknown', 'unavailable'].includes(i.value))
    const summary = device.highlights.length
      ? device.highlights.join('，')
      : validSensors.slice(0, 3).map(i => `${i.name} ${i.display}`).join('，')
    return {text: `${device.name}（${shortRoomName(device.room)}）：${summary || '暂无可用状态'}。`, tone: 'info'}
  }

  // 5. Smart Plugs query & control
  const plugCards = viewCards.filter(c => c.isPlug)
  const namedPlug = plugCards.find(c => c.name.length >= 2 && text.includes(c.name))
  if (namedPlug || /插座/.test(text)) {
    if (!plugCards.length) return {text: '当前未接入智能插座。', tone: 'info'}
    if (isQuery(text) && !action) {
      const onList = plugCards.filter(c => c.active).map(c => `${shortRoomName(c.room)}·${c.name}`)
      const unknown = plugCards.filter(c => !c.plug?.toggle).length
      if (!onList.length && !unknown) return {text: `全部 ${plugCards.length} 台智能插座目前均为关闭状态。`, tone: 'info'}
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
        ? plugCards.filter(c => matchedRooms.some(r => r.key === c.roomKey))
        : /全屋|全部|所有|都/.test(text) ? plugCards : []

    if (!targets.length) {
      const roomSug = Array.from(new Set(plugCards.map(c => shortRoomName(c.room)))).slice(0, 3)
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
    const valid = targets.filter(c => c.plug?.toggle)
    if (!valid.length) return {text: '目标插座当前状态不可用，无法操作。', tone: 'warn'}
    await setPlugPower(valid.map(c => c.id), action)
    const targetName = namedPlug ? namedPlug.name : matchedRooms.length ? matchedRooms.map(r => r.label).join('、') + '插座' : '全屋插座'
    return {text: `已发送${action === 'on' ? '开启' : '关闭'}${targetName}（${valid.length} 台）指令。`, tone: 'ok'}
  }

  // 6. Wall Switches query & control (wired keys only)
  const wallCards = viewCards.filter(c => c.rockers.length)
  if (/墙壁开关|面板开关|开关/.test(text) && !/灯/.test(text)) {
    if (!wallCards.length) return {text: '当前未接入墙壁开关。', tone: 'info'}
    if (isQuery(text) && !action) {
      const onKeys = wallCards.flatMap(c =>
        c.rockers.filter(k => k.toggle && k.value === 'on').map(k => `${shortRoomName(c.room)}·${k.rocker!.label}`)
      )
      return {
        text: onKeys.length ? `当前开启的开关按键：${onKeys.join('、')}。` : '全部可控墙壁开关目前均为关闭状态。',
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
    await setWallGroupPower(targets.map(c => c.id), action)
    const label = matchedRooms.length ? matchedRooms.map(r => r.label).join('、') + '开关' : '全屋开关'
    return {text: `已发送${action === 'on' ? '开启' : '关闭'}${label}有线按键指令。`, tone: 'ok'}
  }

  // 7. Lights query & control (power / brightness / color temp)
  const mentionsLight = /(灯|亮|暗|色温|暖光|冷白|自然光)/.test(text)
  if (mentionsLight) {
    // 7a. Query lights status
    if (isQuery(text) && !action && !/(调亮|调暗|调到|调成|设为|色温|暖光|冷白|自然光)/.test(text)) {
      const lamps = viewCards.flatMap(c =>
        c.isLamp ? c.items.filter((i): i is LightItem => !!i.light).map(i => ({
          item: i,
          room: shortRoomName(c.room),
          roomKey: c.roomKey,
          name: c.items.filter(x => x.light).length === 1 ? c.name : i.name
        })) : []
      )
      const scope = matchedRooms.length ? lamps.filter(l => matchedRooms.some(r => r.key === l.roomKey)) : lamps
      const onList = scope.filter(l => l.item.value === 'on')
      const unknown = scope.filter(l => !l.item.toggle).length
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
        onList.length ? `当前有 ${grouped.size} 个房间亮灯：${desc}` : '当前没有亮着的灯',
        unknown ? `${unknown} 盏状态未知` : ''
      ].filter(Boolean).join('；')
      return {
        text: msg + '。',
        tone: 'info',
        suggestions: onList.length ? [{label: '关闭全屋灯光', command: '关闭全屋灯光'}] : undefined
      }
    }

    const found = findLampTargets(text, viewCards, matchedRooms)
    const {lamps, label} = found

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
      const dimmable = lamps.filter(l => l.item.light.dimmable && l.item.toggle)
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
      let done = 0
      for (const l of onLamps) {
        const cur = l.item.light.percent ?? 50
        const next = explicit ?? (
          /最亮/.test(text) ? 100
            : /最暗/.test(text) ? 10
              : /亮/.test(text) ? Math.min(100, cur + 20)
                : Math.max(5, cur - 20)
        )
        await adjustLight(l.item.id, 'brightness', next)
        done++
      }
      return {
        text: explicit !== null ? `已将${label}（${done} 盏）亮度调至 ${explicit}%。` : `已调节${label}（${done} 盏）亮度。`,
        tone: 'ok'
      }
    }

    // 7c. Color temperature adjustment
    const wantsTemp = /(色温|暖光|暖一点|冷白|冷一点|白光|自然光|中性光)/.test(text)
    if (wantsTemp) {
      if (!lamps.length) {
        return {text: '请说明要调节哪个房间或哪盏灯的色温，例如“客厅灯调暖一点”。', tone: 'info'}
      }
      const tempLamps = lamps.filter(l => l.item.light.temperature && l.item.toggle && l.item.value === 'on')
      if (!tempLamps.length) return {text: `${label}未开启或不支持调节色温。`, tone: 'warn'}
      for (const l of tempLamps) {
        const t = l.item.light.temperature!
        const cur = t.value ?? Math.round((t.min + t.max) / 2)
        const step = Math.round((t.max - t.min) * 0.25)
        const next = /暖光/.test(text) ? t.min
          : /冷白|白光/.test(text) ? t.max
            : /自然光|中性光/.test(text) ? Math.round((t.min + t.max) / 2)
              : /暖/.test(text) ? Math.max(t.min, cur - step)
                : Math.min(t.max, cur + step)
        await adjustLight(l.item.id, 'color_temp_kelvin', Math.round(next))
      }
      return {text: `已调节${label}色温。`, tone: 'ok'}
    }

    // 7d. Light power on/off
    if (action) {
      if (!lamps.length) {
        const verb = action === 'on' ? '打开' : '关闭'
        const lightRooms = Array.from(new Set(viewCards.filter(c => c.isLamp).map(c => shortRoomName(c.room)))).slice(0, 3)
        return {
          text: `请明确要${verb}哪个房间的灯光：`,
          tone: 'info',
          suggestions: [
            {label: `${verb}全屋灯光`, command: `${verb}全屋灯光`},
            ...lightRooms.map(r => ({label: `${verb}${r}灯`, command: `${verb}${r}灯`}))
          ]
        }
      }
      const controllable = lamps.filter(l => l.item.toggle)
      if (!controllable.length) return {text: `${label}当前状态不可用。`, tone: 'warn'}
      const needChange = controllable.filter(l => l.item.value !== action)
      if (!needChange.length) {
        return {text: `${label}目前已经是${action === 'on' ? '开启' : '关闭'}状态。`, tone: 'info'}
      }
      await toggleRoomLights(controllable.map(l => l.item.id), action)
      return {text: `已${action === 'on' ? '开启' : '关闭'}${label}（${needChange.length} 盏）。`, tone: 'ok'}
    }
  }

  return {
    text: `暂未识别「${rawInput.trim()}」，你可以这样说：`,
    tone: 'info',
    suggestions: [
      {label: '哪些房间亮着灯？', command: '哪些房间亮着灯'},
      {label: '现在哪有人？', command: '现在哪有人'},
      {label: '关掉全屋灯', command: '关掉全屋灯'},
      {label: '小科回去充电', command: '让小科回去充电'}
    ]
  }
}
