import {allActions} from './automationOptions'
import {automationState, haAutomations, haSendWsMessage, lampDisplayName, statesLoaded, status, type LightItem} from './home'
import {homeIssues, homeOfflineDevices} from './homeTools'
import {loadHaAutomation, describeTrigger, describeAction, type SmartAutomationDraft, type SmartAction} from './automationApi'
import {lightSensors} from './automationLighting'
import {recentRuns, runDetail, triggerStatus, windowStatus} from './automationReview'
import {pairRequest, parseSmartVoiceDraft, type PendingSmartDraft} from './smartDraft'
import type {VoiceCard, VoiceReply} from './voice'

type Cards = readonly VoiceCard[]
const warn = (text:string):VoiceReply => ({text,tone:'warn'})
const info = (text:string):VoiceReply => ({text,tone:'info'})
const short = (name:string) => name.replace(/\s*·\s*[^·]+$/, '').replace(/^\S+\s+/, '').trim()
const roomName = (c:VoiceCard) => short(c.room)
const sensors = (cards:Cards) => cards.flatMap(c => c.items.filter(i=>i.presence).map(i=>({id:i.id,card:c})))
const lamps = (cards:Cards) => cards.flatMap(c => c.items.filter((i):i is LightItem=>!!i.light)
  .map(i=>({id:i.id,name:lampDisplayName(c,i),card:c,item:i})))
const inRoom = (cards:Cards, room:string) => cards.filter(c=>roomName(c)===room)
const mentioned = (text:string, cards:Cards) => [...new Set(cards.map(roomName))]
  .filter(r=>r && r!=='未分区' && text.includes(r)).sort((a,b)=>b.length-a.length)
  .filter((r,i,all)=>!all.slice(0,i).some(long=>long.includes(r)))

function lightsOn(text:string, cards:Cards):VoiceReply {
  const names=mentioned(text,cards)
  const list=lamps(cards).filter(l=>!names.length || names.includes(roomName(l.card)))
  if (!list.length) return warn('当前范围内没有可查询的灯光。')
  const groups=new Map<string,string[]>()
  let unknown=0
  for(const l of list){
    const state=automationState(l.id)?.state
    if(l.item.powerBusy || !state || !['on','off'].includes(state)){unknown++; continue}
    if(state==='off') continue
    const room=roomName(l.card)
    const items=groups.get(room) ?? []
    items.push(l.name)
    groups.set(room,items)
  }
  const result=[...groups].map(([room,items])=>room+'（'+items.join('、')+'）').join('，')
  const scope=names.join('、') || '全屋'
  return info((result ? '还亮着的灯有'+result : unknown ? scope+'暂未检测到亮灯' : scope+'的灯都关着')+
    (unknown?'，另有 '+unknown+' 盏状态待确认':'')+'。')
}

// 只读电量、耗材、扫地机和主要设备状态，不拉取人员活动或门锁记录。
async function issueReport(cards:Cards, today:boolean):Promise<VoiceReply> {
  const now=[...homeOfflineDevices(cards), ...homeIssues(cards)]
  const summary=now.length ? '目前有 '+now.length+' 台设备需要关注，'+now.map(r=>short(r.room)+r.name+' '+r.message).join('，')+'。'
    : '当前没有检测到离线、低电量、耗材不足或扫地机异常。'
  if(!today) return info(summary)
  const items=cards.filter(c=>!c.isLock).flatMap(c=>c.items.filter(i=>!i.presence && (i.light || i.plugPower || i.priority>=5 ||
    /^(climate|fan|water_heater|vacuum|humidifier|media_player|cover)\./.test(i.id) ||
    (/^(sensor|binary_sensor)\./.test(i.id) && (i.battery || /电池|低电量|电量低|寿命|耗材|滤芯|滤网/.test(i.name)))))
    .map(i=>({c,i})))
  if(!items.length) return info(summary+'没有可查询的历史指标。')
  const start=new Date()
  start.setHours(0,0,0,0)
  try {
    const data=await haSendWsMessage<Record<string,{s?:string,state?:string}[]>>({
      type:'history/history_during_period',start_time:start.toISOString(),end_time:new Date().toISOString(),
      entity_ids:items.map(({i})=>i.id),minimal_response:true,no_attributes:true,
      significant_changes_only:false,include_start_time_state:true
    })
    const events=new Set<string>()
    let covered=0
    for(const {c,i} of items){
      const rows=data[i.id]
      if(!rows?.length) continue
      covered++
      const values=new Set(rows.map(r=>r.s ?? r.state))
      const label=roomName(c)+c.name
      if(values.has('unavailable') && i.value!=='unavailable') events.add(label+'有状态曾不可用')
      if(!/^(sensor|binary_sensor|vacuum)\./.test(i.id) || now.some(r=>r.id===c.id)) continue
      for(const value of values){
        if(!value || value==='unavailable' || value==='unknown') continue
        const issue=homeIssues([{...c,items:[{...i,value}]}])[0]
        if(issue){events.add(label+'曾出现'+issue.message); break}
      }
    }
    const note=!covered?'今天没有可用的历史记录。':events.size?'今天还记录到'+[...events].join('，')+'。':'今天可读的历史里未发现其他异常。'
    return info(summary+note+(covered && covered<items.length?'部分指标缺少历史。':''))
  } catch {return info(summary+'今天的历史暂时无法读取。')}
}

type Rule = {draft:SmartAutomationDraft, enabled:boolean}
async function readRules(cards:Cards) {
  const names=new Map(cards.flatMap(c=>c.items.map(i=>[i.id,c.name] as const)))
  const lookup=(id:string)=>names.get(id) ?? '设备'
  const queue=[...haAutomations.value]
  const rules:Rule[]=[]
  let incomplete=false
  async function read(){
    while(queue.length){
      const a=queue.shift()!
      try {
        const result=await loadHaAutomation(a.id,a.configId,a.name,lookup)
        if(result.unsupported) {incomplete=true;continue}
        rules.push({draft:result.draft,enabled:a.enabled})
      } catch {incomplete=true}
    }
  }
  await Promise.all([read(),read(),read()])
  return {rules,lookup,incomplete}
}

async function diagnose(text:string, cards:Cards):Promise<VoiceReply>{
  const room=mentioned(text,cards)
  if(room.length!==1) return warn('请说一个房间，例如“玄关为什么没有自动关灯”。')
  const lights=lamps(inRoom(cards,room[0]!))
  const ids=new Set(lights.map(l=>l.id))
  if(!ids.size) return warn(room[0]+'没有识别到可查询的灯光。')
  const direction=text.replace(/玄关|开关|网关/g,'')
  if(!/关|熄|开|亮/.test(direction)) return warn('请说明要查自动开灯还是自动关灯。')
  const state=/关|熄/.test(direction)?'off':'on'
  const {rules,lookup,incomplete}=await readRules(cards)
  const matches=rules.filter(({draft})=>allActions(draft).some(a=>(a.type==='light'||a.type==='switch') &&
    a.state===state && a.entityIds.some(id=>ids.has(id))))
  if(!matches.length) return info('未找到控制'+room[0]+'灯光的自动'+(state==='off'?'关闭':'开启')+'规则。'+(incomplete?'部分规则无法解析。':''))
  const reports=await Promise.all(matches.slice(0,3).map(async ({draft:d,enabled})=>{
    const lines=[d.name+(enabled?'':'已停用')]
    if(d.pauseUntil && d.pauseUntil>Date.now()/1000) lines.push('已暂停至'+new Date(d.pauseUntil*1000).toLocaleString('zh-CN'))
    if(d.slots?.length) lines.push('配置了分时动作，请核对当前时段')
    const targets=new Set(allActions(d).flatMap(a=>(a.type==='light'||a.type==='switch') && a.state===state ? a.entityIds : []))
    const states=lights.filter(l=>targets.has(l.id)).map(l=>{
      const value=l.item.powerBusy ? undefined : automationState(l.id)?.state
      return l.name+(value==='on'?'亮着':value==='off'?'已关':'状态未知')
    })
    lines.push('当前灯光：'+states.join('、'))
    const current=d.triggers.map(t=>triggerStatus(t,automationState,Date.now()))
    const w=d.window
    if(w.mode==='lux' && w.lux){
      const value=automationState(w.lux.id)?.state
      current.push(!value || !Number.isFinite(Number(value))?'照度不可用（夜间仍按日出日落生效）':'光照 '+value+' lx（夜间或白天低于 '+w.lux.below+' lx 生效）')
    }
    try {current.push(...await windowStatus(w))} catch {current.push('生效时段无法核对')}
    lines.push('当前条件：'+current.join('，'))
    try {
      const last=(await recentRuns(d.configId!,lookup))[0]
      if(last){
        lines.push('最近记录：'+last.time+'，'+last.result)
        if(last.id) {
          const details=await runDetail(d.configId!,last.id,lookup).catch(()=>'')
          if(details) lines.push(details)
        }
      } else lines.push('没有执行记录，无法确认上次原因')
    } catch {lines.push('追踪暂不可读，无法确认上次原因')}
    return lines.join('。')
  }))
  return info(reports.join('。\n')+'。'+(matches.length>3?'另有 '+(matches.length-3)+' 条相关规则。':'')+
    (incomplete?'部分规则无法读取。':'')+'当前条件不代表触发时的状态。')
}

async function copyAutomation(text:string,cards:Cards):Promise<VoiceReply>{
  const parts=text.split(/(?:复制|拷贝|照搬)(?:一份)?(?:给|至|到|去)?/)
  const from=mentioned(parts[0] ?? '',cards)
  const to=mentioned(parts[1] ?? '',cards)
  if(parts.length!==2 || from.length!==1 || to.length!==1 || from[0]===to[0])
    return warn('请说清原房间和目标房间，例如“把餐厅的自动化复制到厨房”。')
  const source=from[0]!, target=to[0]!
  const src=inRoom(cards,source), dest=inRoom(cards,target)
  if([src,dest].some(group=>new Set(group.map(c=>c.roomKey)).size!==1)) return warn('存在同名房间，请在智能页选择具体设备。')
  const oldLights=lamps(src), newLights=lamps(dest)
  const oldSensors=sensors(src), newSensors=sensors(dest)
  if(!newLights.length) return warn(target+'没有识别到可控灯光，未复制规则。')
  const {rules,incomplete}=await readRules(cards)
  const drafts:PendingSmartDraft[]=[]
  const direction=/关灯|无人/.test(parts[0]!)?'off':/开灯|有人/.test(parts[0]!)?'on':undefined
  for(const {draft:d,enabled} of rules){
    const t=d.triggers[0]
    if(!enabled || d.slots?.length || !t || d.triggers.length!==1 || !d.actions.length) continue
    if(t.type==='presence' && !oldSensors.some(s=>s.id===t.entityId)) continue
    if(t.type!=='presence' && t.type!=='sun' && t.type!=='time') continue
    const first=d.actions[0]
    if(!first || (first.type!=='light' && first.type!=='switch') || (direction && first.state!==direction)) continue
    if(!d.actions.every(a=>(a.type==='light'||a.type==='switch') && a.state===first.state &&
      a.entityIds.every(id=>oldLights.some(l=>l.id===id)))) continue
    const ids=d.actions.flatMap(a=>'entityIds' in a?a.entityIds:[])
    const all=(oldLights.length>1 || newLights.length===1) && ids.length===oldLights.length && oldLights.every(l=>ids.includes(l.id))
    const notes:string[]=[]
    if(d.daily)notes.push('请为副本选择独立计数器或将每日次数改为 0')
    const actions:SmartAction[]=[]
    const pct=first.type==='light'?first.brightnessPct:undefined
    if(d.actions.length>1 && d.actions.some(a=>a.type==='light' && a.brightnessPct!==pct)) continue
    // 整间灯光可整体替换；单灯只有唯一同名或唯一目标时才自动绑定。
    const matched=all || newLights.length===1 ? newLights : oldLights.filter(l=>ids.includes(l.id)).flatMap(l=>{
      const label=l.name.replace(source,'').trim()
      const hits=newLights.filter(n=>label && n.name.replace(target,'').trim()===label)
      return hits.length===1?hits:[]
    })
    if(matched.length && new Set(matched.map(l=>l.id)).size===matched.length && (all || matched.length===ids.length)) {
      const dimmable=matched.some(l=>l.item.light.dimmable)
      if(pct!==undefined && !dimmable) notes.push('目标灯不可调光，已省略亮度')
      actions.push({type:'light',entityIds:matched.map(l=>l.id),label:all?target+'全部灯':matched.map(l=>l.name).join('、'),
        state:first.state,brightnessPct:dimmable?pct:undefined})
    } else notes.push('请补选'+target+'的灯光')
    const sensor=newSensors.length===1?newSensors[0]:undefined
    const triggers:SmartAutomationDraft['triggers']=[]
    if(t.type==='presence'){
      if(sensor) triggers.push({...t,entityId:sensor.id,label:target+'人在传感器'})
      else notes.push('请补选'+target+'的人在传感器')
    } else triggers.push({...t})
    const window={...d.window,weekdays:[...d.window.weekdays]}
    if(window.mode==='lux' && window.lux){
      const lux=lightSensors(dest).filter(s=>!sensor || s.occupancy===sensor.id)
      window.lux={below:window.lux.below,id:lux.length===1?lux[0]!.id:''}
      if(!window.lux.id) notes.push('请指定目标照度传感器或重新选择生效时段')
    }
    const name=d.name.includes(source)?d.name.split(source).join(target):target+(t.type==='presence'?t.occupied?'有人':'无人':describeTrigger(t))+(first.state==='on'?'开灯':'关灯')
    drafts.push({kind:'automation',draft:{name,triggers,actions,window,cooldown:d.cooldown,recover:d.recover,daily:d.daily?{id:'',max:d.daily.max}:undefined},useDefaultMode:false,notes,viaAi:false,
      summary:'从「'+d.name+'」复制到'+target+'，'+[...triggers.map(describeTrigger),...actions.map(describeAction),...notes].join('，')})
  }
  if(!drafts.length) return warn('未找到可复制的'+source+'灯光规则。支持已启用的单个人在、定时或日出日落触发，且灯光都在原房间。'+(incomplete?'部分规则无法解析。':''))
  return {tone:'info',text:'已生成 '+drafts.length+' 条'+target+'灯光草稿，请逐条核对后保存。'+(incomplete?'部分规则无法解析，已跳过。':'')+
    [...new Set(drafts.flatMap(d=>d.notes))].join('。'),drafts}
}

export async function voiceHomeRequest(raw:string, viewCards:Cards, rooms:Map<string,string>, pending?:string):Promise<VoiceReply|undefined>{
  const text=raw.replace(/[，,。？！!?、\s]/g,'').replace(/门口|入户/g,'玄关')
  if(/门锁|智能锁|开门|开锁|解锁|反锁|报警/.test(text)) return
  const cards=viewCards.filter(c=>!c.isLock && !/门锁|智能锁|报警/.test(c.name))
  const copy=/(复制|拷贝|照搬)/.test(text) && /自动化|规则|联动|开灯|关灯/.test(text)
  const why=/灯/.test(text) && /为什么|怎么没|为何|怎么不|咋没|没能自动|没自动|没有自动|没触发/.test(text)
  const issues=!/自动化|提醒|通知|推送/.test(text) && /异常|故障|离线|出问题|不正常/.test(text) && /家里|全屋|家中|今天|今日|设备|哪些|什么/.test(text)
  const lights=/灯/.test(text) && /没关|没关闭|未关|忘关|还亮|还开着|哪些.*亮|亮着的灯/.test(text)
  const replyRoom=pending && mentioned(text,cards).find(r=>[r,'就'+r,'选'+r,r+'吧'].includes(text))
  const pair=replyRoom ? replyRoom+pending : pairRequest.test(text)?text:''
  if(!copy && !why && !issues && !lights && !pair) return
  if(status.value!=='已连接'||!statesLoaded.value||!cards.length) return warn('中枢状态尚未同步，请稍后再试。')
  try{
    if(copy) return await copyAutomation(text,cards)
    if(why) return await diagnose(text,cards)
    if(pair){
      const names=mentioned(pair,cards)
      if(!names.length){
        const options=[...new Set(sensors(cards).map(s=>roomName(s.card)))].filter(r=>{
          const area=inRoom(cards,r)
          return r!=='未分区' && new Set(area.map(c=>c.roomKey)).size===1 && sensors(area).length===1 && lamps(area).length
        })
        if(!options.length) return warn('没有找到同时具备人在传感器和灯光的明确房间，请在智能页手动选择。')
        return {text:'要在哪个房间创建这对规则？可以直接说房间名。',tone:'info',context:{pendingPair:pair},
          suggestions:options.map(label=>({label,command:label+pair}))}
      }
      const area=inRoom(cards,names[0]!)
      if(names.length!==1 || new Set(area.map(c=>c.roomKey)).size!==1 || sensors(area).length!==1 || !lamps(area).length)
        return warn('请指定一个能唯一匹配人在传感器和灯光的房间。')
      const res=await parseSmartVoiceDraft(pair,area,rooms)
      if(!res.draft) return warn(res.error || '请重新描述规则。')
      return {text:res.draft.summary+'。请核对后保存。',tone:'info',smartDraft:res.draft}
    }
    if(issues) return await issueReport(cards,/今天|今日/.test(text))
    return lightsOn(text,cards)
  } catch {return warn('暂时无法读取中枢数据，请稍后重试。')}
}
