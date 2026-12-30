import {reactive} from 'vue'
import {type callService, type Connection, type HassEntities} from 'home-assistant-js-websocket'

type Settings = {
  brightness?: number
  color_temp_kelvin?: number
  hs_color?: [number, number]
  effect?: string
}
type Pending = {
  power?:'on'|'off'
  settings:Settings
  queued:Settings
  sending:boolean
  timer:number
}

export function createLightCommands(fail:(message:string)=>void, send:typeof callService) {
  const pending=reactive(new Map<string,Pending>())

  function clear(id:string) {
    window.clearTimeout(pending.get(id)?.timer)
    pending.delete(id)
  }

  function set(id:string, command:Pending) {
    clear(id)
    command.timer=window.setTimeout(()=>{
      clear(id)
      fail('灯光状态未确认，已恢复中枢回报值')
    },12000)
    pending.set(id,command)
  }

  function reconcile(data:HassEntities) {
    for(const [id,p] of pending) {
      const state=data[id]
      if(!state || !['on','off'].includes(state.state)) {
        clear(id)
        fail('灯光暂不可用，请检查设备连接')
      } else if(p.power) {
        if(state.state===p.power) clear(id)
      } else if(state.state==='off') {
        clear(id)
      } else if(!p.sending) {
        const {brightness,color_temp_kelvin,hs_color,effect}=p.settings
        const attrs=state.attributes
        const hsActual = Array.isArray(attrs.hs_color) ? attrs.hs_color : null
        const hsOk = hs_color===undefined || (
          !!hsActual && hsActual.length>=2 &&
          Math.min(Math.abs(Number(hsActual[0])-hs_color[0]), 360-Math.abs(Number(hsActual[0])-hs_color[0]))<=6 &&
          Math.abs(Number(hsActual[1])-hs_color[1])<=8
        )
        const effectOk = effect===undefined || attrs.effect===effect
        if((brightness===undefined || Math.abs(Number(attrs.brightness)-brightness)<=2) &&
           (color_temp_kelvin===undefined || Math.abs(Number(attrs.color_temp_kelvin)-color_temp_kelvin)<=50) &&
           hsOk && effectOk) clear(id)
      }
    }
  }

  async function power(c:Connection, ids:string[], target:'on'|'off', states?:()=>HassEntities) {
    if(!ids.length || ids.some(id=>pending.get(id)?.power || pending.get(id)?.sending)) return
    const commands=new Map<string,Pending>()
    for(const id of ids) {
      const p=reactive<Pending>({power:target,settings:{},queued:{},sending:false,timer:0})
      set(id,p)
      commands.set(id,p)
    }
    const byDomain=new Map<string,string[]>()
    for(const id of ids) {
      const domain=id.split('.')[0]==='switch' ? 'switch' : 'light'
      const group=byDomain.get(domain) ?? []
      group.push(id)
      byDomain.set(domain,group)
    }
    const service=target==='on'?'turn_on':'turn_off'
    const results=await Promise.all(Array.from(byDomain, async ([domain, groupIds]) => {
      try {
        await send(c,domain,service,{}, {entity_id:groupIds})
        if(states) reconcile(states())
        return true
      } catch {
        for(const id of groupIds) {
          if(pending.get(id)!==commands.get(id)) continue
          clear(id)
          fail('灯光操作失败，请检查设备连接')
        }
        return false
      }
    }))
    return results.every(Boolean)
  }

  // Keep only the latest unsent value for each slider while HA is busy.
  async function adjust(c:Connection,id:string,change:Settings,states:()=>HassEntities) {
    const current=pending.get(id)
    if(current?.power) return
    const command=current ?? reactive<Pending>({settings:{},queued:{},sending:false,timer:0})
    if(change.hs_color) {
      delete command.settings.color_temp_kelvin
      delete command.queued.color_temp_kelvin
    } else if(change.color_temp_kelvin) {
      delete command.settings.hs_color
      delete command.queued.hs_color
    }
    Object.assign(command.settings,change)
    Object.assign(command.queued,change)
    if(command.sending) return
    while(Object.keys(command.queued).length) {
      const payload=command.queued
      command.queued={}
      command.sending=true
      set(id,command)
      try {
        await send(c,'light','turn_on',payload,{entity_id:id})
      } catch {
        if(pending.get(id)===command) {
          clear(id)
          fail('灯光调节失败，请检查设备连接')
        }
        return
      }
      if(pending.get(id)!==command) return
    }
    set(id,{...command,sending:false})
    reconcile(states())
    return true
  }

  return {pending,power,adjust,reconcile,reset:()=>Array.from(pending.keys()).forEach(clear)}
}
