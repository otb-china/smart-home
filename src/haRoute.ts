import {ref} from 'vue'
import {createSocket,createLongLivedTokenAuth,type ConnectionOptions,type Connection,type HaWebSocket} from 'home-assistant-js-websocket'
import {home,hubAddress} from './hub'

// Only pair the deployment's own HA with its explicitly trusted TLS proxy.
// Never infer a token destination from the current Wi-Fi or a user-entered hub.
const primary=hubAddress(import.meta.env.VITE_HA_URL || 'https://ha.otblab.cc')
const candidate=hubAddress(import.meta.env.VITE_HA_LAN_URL || '')
const lan=home===primary && candidate.startsWith('https://') && candidate!==home ? candidate : ''
export const usingLan=ref(false)

// Display only. A direct HA socket can already be local without the TLS proxy.
// Never use this classification to select a destination or send credentials.
export function isLocalSocket(address:string){
  try{
    const {protocol,hostname}=new URL(address)
    if(protocol!=='ws:' && protocol!=='wss:') return false
    const host=hostname.replace(/\.$/,'')
    return host==='localhost' || host.endsWith('.local') ||
      /^(?:10|127|192\.168|169\.254|172\.(?:1[6-9]|2\d|3[01]))\./.test(host) && /^\d+(?:\.\d+){3}$/.test(host) ||
      host==='[::1]' || /^\[(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host)
  }catch{return false}
}

type NetworkInfo=EventTarget & {type?:string}

function getNetworkInfo():NetworkInfo|undefined{
  return (window.navigator as Navigator & {connection?:NetworkInfo})?.connection
}

function isCellular():boolean{
  return getNetworkInfo()?.type==='cellular'
}

async function localSocket(options:ConnectionOptions){
  const auth=options.auth
  if(!lan || !auth || auth.expired) return
  // Wrap only the current short-lived access token. Refresh stays on the original URL.
  const local=createLongLivedTokenAuth(lan,auth.accessToken)
  let timer:number|undefined
  let timedOut=false
  try{
    const socket=createSocket({...options,auth:local,setupRetry:0,connectTimeout:1000})
      .then(ws=>{
        if(!timedOut) return ws
        ws.close()
      })
    return await Promise.race([socket,new Promise<undefined>(resolve=>{
      timer=window.setTimeout(()=>{timedOut=true;resolve(undefined)},1300)
    })])
  }catch{return undefined}
  finally{window.clearTimeout(timer)}
}

export async function probeConnection(c:Connection,timeoutMs=4500):Promise<boolean>{
  if(!c.connected || c.closeRequested) return false
  let timer:number|undefined
  try{
    await Promise.race([
      c.ping(),
      new Promise<never>((_,reject)=>{timer=window.setTimeout(()=>reject(new Error('ping_timeout')),timeoutMs)})
    ])
    return true
  }catch{
    return false
  }finally{
    window.clearTimeout(timer)
  }
}

export function createRoute(){
  let spare:HaWebSocket|undefined
  let probing=false
  let lastAttempt=0
  let lanFails=0
  let lanCooldownUntil=0
  function resetLanCooldown(){
    lanFails=0
    lanCooldownUntil=0
  }
  function canProbeLan(now=Date.now()){
    return !!lan && !isCellular() && now>=lanCooldownUntil
  }
  async function tryLocal(options:ConnectionOptions){
    const ws=await localSocket(options)
    if(ws){
      resetLanCooldown()
      return ws
    }
    lanFails++
    lanCooldownUntil=Date.now()+(lanFails===1 ? 60000 : 180000)
    return undefined
  }
  async function open(options:ConnectionOptions){
    const prepared=spare
    spare=undefined
    const now=Date.now()
    lastAttempt=now
    let local=prepared?.readyState===WebSocket.OPEN ? prepared : undefined
    if(!local && canProbeLan(now)){
      if(options.auth?.expired) await options.auth.refreshAccessToken()
      local=await tryLocal(options)
    }
    return local || createSocket(options)
  }
  function watchRoute(c:Connection, idle:()=>boolean, lastTraffic:()=>number){
    let stopped=false
    let onProxy=false
    let readyAt=Date.now()
    let hiddenAt=0
    let resumeTimer:number|undefined
    let prevNetType=getNetworkInfo()?.type
    function update(){
      readyAt=Date.now()
      onProxy=!!lan && c.socket?.url===lan.replace(/^https:/,'wss:')+'/api/websocket'
      usingLan.value=onProxy || isLocalSocket(c.socket?.url || '')
      if(onProxy) resetLanCooldown()
    }
    update()
    c.addEventListener('ready',update)

    async function check(reason:'tick'|'resume'|'online'|'network'){
      if(stopped || document.hidden || probing || !c.connected || c.closeRequested) return
      const now=Date.now()
      const localRoute=onProxy || usingLan.value
      // Avoid racing right after initial connect/reconnect while large startup payloads arrive.
      const startupGrace=localRoute ? 20000 : 45000
      if(reason==='tick' && !idle() && now-readyAt<startupGrace) return
      // Skip periodic ping if HA already pushed live traffic recently (keeps Cloudflare Tunnel warm without noise).
      const recentWindow=localRoute ? 25000 : 35000
      const recent=(reason==='tick' || reason==='network') && now-Math.max(readyAt, lastTraffic())<recentWindow
      // Live remote events prove liveness, but should not starve the trusted LAN route.
      const interval=reason==='tick' ? 120000 : 15000
      const wantLan=!onProxy && canProbeLan(now) && idle() && now-lastAttempt>=interval
      if(recent && !wantLan) return
      // Cellular signal changes must not trigger ping teardowns when LAN switchback isn't eligible.
      if(reason==='network' && !localRoute && !wantLan) return
      probing=true
      const previous=c.socket
      try{
        // When network handoff makes LAN eligible (e.g. cellular -> Wi-Fi), try the fast LAN route before waiting on a stale remote ping.
        if(reason==='network' && wantLan){
          lastAttempt=Date.now()
          const next=await tryLocal(c.options)
          if(next){
            if(stopped || c.socket!==previous || c.closeRequested || !idle() || document.hidden){next.close();return}
            spare=next
            c.reconnect(true)
            return
          }
          if(stopped || previous!==c.socket || document.hidden) return
        }
        const openNow=previous?.readyState===WebSocket.OPEN
        const firstTimeout=localRoute
          ? (reason==='tick' ? 6000 : 4000)
          : (reason==='tick' ? 9500 : 7500)
        const secondTimeout=localRoute
          ? (reason==='tick' ? 5000 : 3500)
          : (reason==='tick' ? 8500 : 6500)
        const retryGap=localRoute ? 600 : 1000
        const probeStart=Date.now()
        let alive=openNow && (recent || await probeConnection(c, firstTimeout))
        if(!alive && lastTraffic()>probeStart) alive=true
        // Never tear down a healthy mobile/tunnel socket on a single jittery ping timeout; confirm once first.
        if(stopped || previous!==c.socket) return
        if(!alive && c.socket===previous && !c.closeRequested && previous?.readyState===WebSocket.OPEN){
          await new Promise(resolve=>window.setTimeout(resolve, retryGap))
          if(c.socket===previous && !c.closeRequested && !document.hidden){
            const retryStart=Date.now()
            alive=lastTraffic()>probeStart || await probeConnection(c, secondTimeout)
            if(!alive && lastTraffic()>retryStart) alive=true
          }
        }
        if(stopped || previous!==c.socket || document.hidden) return
        if(!alive){
          if(c.socket===previous && !c.closeRequested && !document.hidden) c.reconnect(true)
          return
        }
        const checkNow=Date.now()
        if(!canProbeLan(checkNow) || onProxy || !idle() || checkNow-lastAttempt<interval || c.closeRequested) return
        lastAttempt=checkNow
        const next=await tryLocal(c.options)
        if(!next) return
        if(stopped || c.socket!==previous || c.closeRequested || !idle() || document.hidden){next.close();return}
        spare=next
        c.reconnect(true)
      }finally{probing=false}
    }

    const onVisibility=()=>{
      window.clearTimeout(resumeTimer)
      resumeTimer=undefined
      if(document.hidden){
        hiddenAt=Date.now()
        return
      }
      const awayMs=hiddenAt ? Date.now()-hiddenAt : 0
      hiddenAt=0
      const recentWindow=(onProxy || usingLan.value) ? 25000 : 35000
      // Short app glance (<12s) with an open socket rarely drops; give mobile network 350ms to wake after longer sleep.
      if(awayMs<12000 && c.socket?.readyState===WebSocket.OPEN && Date.now()-lastTraffic()<recentWindow) return
      resumeTimer=window.setTimeout(()=>{
        resumeTimer=undefined
        void check('resume')
      }, 350)
    }
    const onOnline=()=>{
      if(!isCellular()) resetLanCooldown()
      window.clearTimeout(resumeTimer)
      resumeTimer=window.setTimeout(()=>{
        resumeTimer=undefined
        void check('online')
      }, 400)
    }
    // Network Information can also fire for bandwidth changes. Only probe an idle
    // remote session when LAN probing is eligible, keeping cellular sockets intact.
    const network=lan ? getNetworkInfo() : undefined
    const onNetwork=()=>{
      const nextType=network?.type
      const typeChanged=nextType!==prevNetType
      prevNetType=nextType
      if(typeChanged && nextType!=='cellular' && (nextType==='wifi' || nextType==='ethernet' || !nextType)){
        resetLanCooldown()
        if(nextType==='wifi' || nextType==='ethernet') lastAttempt=0
      }
      if(document.hidden || onProxy || !idle() || !canProbeLan() || Date.now()-lastAttempt<15000 || resumeTimer!==undefined) return
      resumeTimer=window.setTimeout(()=>{
        resumeTimer=undefined
        void check('network')
      },400)
    }
    network?.addEventListener('change',onNetwork)
    // Restoring a cached mobile page can skip visibilitychange.
    const onPageShow=(event:PageTransitionEvent)=>{ if(event.persisted) onOnline() }
    window.addEventListener('pageshow',onPageShow)
    const onTick=()=>void check('tick')
    const timer=window.setInterval(onTick,35000)
    window.addEventListener('online',onOnline)
    document.addEventListener('visibilitychange',onVisibility)
    return ()=>{
      stopped=true
      network?.removeEventListener('change',onNetwork)
      window.clearTimeout(resumeTimer)
      c.removeEventListener('ready',update)
      usingLan.value=false
      spare?.close()
      window.clearInterval(timer)
      window.removeEventListener('pageshow',onPageShow)
      window.removeEventListener('online',onOnline)
      document.removeEventListener('visibilitychange',onVisibility)
    }
  }
  return {open,watchRoute}
}
