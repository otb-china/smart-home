// 构建与受信任的服务端部署共用。商用构建没有水电燃授权入口。
export function resolveFeatures(edition?: string, grants = '') {
  const personal = edition === 'personal'
  const enabled = new Set(edition === 'commercial' ? grants.split(',').map(v=>v.trim()) : [])
  return Object.freeze({
    bambu: personal,
    electricity: personal,
    gas: personal,
    water: personal,
    cloudAI: personal || enabled.has('cloudAI'),
    phonePush: personal || enabled.has('phonePush')
  })
}

type Features = ReturnType<typeof resolveFeatures>
export function permitsEntity(f: Features, platform: string, id = '') {
  if (!f.bambu && (platform === 'bambu_lab' || /^[a-z_]+\.bambu_lab_/.test(id))) return false
  if (!f.electricity && (platform === 'impc_energy' || platform === 'qiguang_energy' || /^sensor\.(impc_energy|qiguang_energy)_/.test(id))) return false
  if (!f.gas && (platform === 'qiguang_gas' || id.startsWith('sensor.qiguang_gas_'))) return false
  if (!f.water && (platform === 'qiguang_water' || id.startsWith('sensor.qiguang_water_'))) return false
  return true
}

// 先按集成标识和注册表识别整台设备，兼容用户重命名的传感器。
export function filterRegistry<
  D extends {id:string; identifiers?:[string,string][]},
  E extends {entity_id:string; platform:string; device_id?:string}
>(f:Features, devices:D[], entities:E[]) {
  const blocked = new Set(devices.filter(d =>
    d.identifiers?.some(([platform])=>!permitsEntity(f,platform))).map(d=>d.id))
  for (const e of entities) {
    if (e.device_id && !permitsEntity(f,e.platform,e.entity_id)) blocked.add(e.device_id)
  }
  const denied = new Set<string>()
  const visible = entities.filter(e=>{
    if ((!e.device_id || !blocked.has(e.device_id)) && permitsEntity(f,e.platform,e.entity_id)) return true
    denied.add(e.entity_id)
    return false
  })
  return {devices:devices.filter(d=>!blocked.has(d.id)), entities:visible, denied}
}

export function blockedQuery(f: Features, text: string) {
  if (!f.water && /水费|水表|供排水|自来水|用了多少水|用了几吨水|用水量/.test(text) && !/洗衣机|热水器|净水器|洗碗机/.test(text)) return true
  if (!f.gas && /气费|中燃|燃气表|煤气表|用气量|余气|用了多少气|用了几方气|用气.*(?:多少|几方)|(?:燃气|天然气|煤气).*(?:余额|剩|账单|欠费|抄表|几方)|(?:余额|账单|欠费|几方).*(?:燃气|天然气|煤气)/.test(text)) return true
  return !f.electricity && /蒙电|家庭用电|全屋用电|电费|电表|阶梯电价|总用电/.test(text)
}

export function permitsPayload(f: Features, payload: unknown, denied: ReadonlySet<string>): boolean {
  if (typeof payload === 'string') {
    if (!f.phonePush && /(?:^|\.)(?:qiguang_push|notify_printer_report)$|^qiguang_energy\/(settings|proactive)$/.test(payload)) return false
    if (!f.bambu && (payload === 'qiguang_energy/printer_cost' || /(?:^|\.)notify_printer_report$/.test(payload))) return false
    if (payload === 'qiguang_energy/voice_ticket') return f.cloudAI
    if (!f.electricity && payload.startsWith('qiguang_energy/')) return false
    // 已保存的条件可能在 HA 模板中引用重命名后的实体。
    if (denied.has(payload) || !permitsEntity(f,'',payload)) return false
    if (payload.includes('sensor.')) {
      for (const id of payload.match(/\bsensor\.[a-z0-9_]+/g) ?? []) {
        if (denied.has(id) || !permitsEntity(f,'',id)) return false
      }
    }
    return true
  }
  return !payload || typeof payload !== 'object' ||
    Object.values(payload).every(value=>permitsPayload(f,value,denied))
}
