export function snapshot(clients,mesh,optical) {
  const devices=new Map()
  for(const row of clients.split(/\r?\n/)) {
    const match=row.match(/(?:^|\s)((?:[\da-f]{2}:){5}[\da-f]{2})\s+(在线|离线)\s+(\S+)\s+((?:\d+天[,，]?\s*)?\d+:\d+:\d+|--)/i)
    if(!match) continue
    const [,mac,state,port,duration]=match
    const name=row.trim().split('\t')[0]?.trim()
    devices.set(mac.toLowerCase(),{name:name && name!=='--' && name.length<=40 && !name.includes(':') ? name : '未命名设备',
      port,duration,online:state==='在线'})
  }
  if(!devices.size) throw Error('无法解析设备列表')
  function number(text, pattern, field) {
    const match=text.match(pattern)
    if(!match || !Number.isFinite(Number(match[1]))) throw Error('无法解析'+field)
    return Number(match[1])
  }
  return {devices, online:[...devices.values()].filter(d=>d.online).length,
    aps:number(mesh,/在线\s*AP\s*[:：]\s*(\d+)/i,'在线节点'),
    offline:number(mesh,/离线\s*AP\s*[:：]\s*(\d+)/i,'离线节点'),
    rx:number(optical,/接收光功率\s*[:：]?\s*(-?[\d.]+)\s*dBm/i,'接收光功率'),
    tx:number(optical,/发送光功率\s*[:：]?\s*(-?[\d.]+)\s*dBm/i,'发送光功率'),
    temp:number(optical,/工作温度\s*[:：]?\s*(-?[\d.]+)\s*(?:℃|°\s*C)/i,'温度')}
}

// 只在当前进程内比较连续采样，首轮建立基线，二次确认后才报告。
export function monitor() {
  let known
  let previous=new Set()
  let reported=new Set()
  return data=>{
    const online=[...data.devices].filter(([,d])=>d.online).map(([id])=>id)
    known ??= new Set(data.devices.keys())
    const pending=new Set(online.filter(id=>!known.has(id)))
    const notices=[]
    if(data.offline>0) pending.add('子节点离线')
    if(data.rx < -28 || data.rx > -8) pending.add('接收光功率异常')
    if(data.tx < 2 || data.tx > 7) pending.add('发送光功率异常')
    if(data.temp < -10 || data.temp > 85) pending.add('光模块温度异常')
    let count=0
    for(const key of pending) {
      if(!previous.has(key) || reported.has(key)) continue
      if(data.devices.has(key)) {
        known.add(key)
        count++
      } else notices.push(key)
    }
    if(count) notices.push('新出现 '+count+' 台设备')
    reported=new Set([...pending].filter(key=>previous.has(key)))
    previous=pending
    return notices
  }
}
