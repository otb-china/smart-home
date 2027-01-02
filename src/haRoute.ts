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

async function localSocket(options:ConnectionOptions){
  const auth=options.auth
  if(!lan || !auth || auth.expired) return
  // Wrap only the current short-lived access token. Refresh stays on the original URL.
  const local=createLongLivedTokenAuth(lan,auth.accessToken)
  let timer:number|undefined
  let timedOut=false
  try{
    const socket=createSocket({...options,auth:local,setupRetry:0,connectTimeout:1500})
      .then(ws=>{
        if(!timedOut) return ws
        ws.close()
      })
    return await Promise.race([socket,new Promise<undefined>(resolve=>{
      timer=window.setTimeout(()=>{timedOut=true;resolve(undefined)},2200)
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
  async function open(options:ConnectionOptions){
    const prepared=spare
    spare=undefined
    lastAttempt=Date.now()
    if(lan && options.auth?.expired) await options.auth.refreshAccessToken()
    const local=prepared?.readyState===WebSocket.OPEN ? prepared : await localSocket(options)
    return local || createSocket(options)
  }
  function watchRoute(c:Connection, idle:()=>boolean, lastTraffic:()=>number){
    let stopped=false
    let onProxy=false
    let readyAt=Date.now()
    let hiddenAt=0
    let resumeTimer:number|undefined
    function update(){
      readyAt=Date.now()
      onProxy=!!lan && c.socket?.url===lan.replace(/^https:/,'wss:')+'/api/websocket'
      usingLan.value=onProxy || isLocalSocket(c.socket?.url || '')
    }
    update()
    c.addEventListener('ready',update)

    async function check(reason:'tick'|'resume'|'online'|'network'){
      if(stopped || document.hidden || probing || !c.connected || c.closeRequested) return
      // Avoid racing right after initial connect/reconnect while large startup payloads arrive.
      if(reason==='tick' && !idle() && Date.now()-readyAt<20000) return
      // Skip periodic ping if HA already pushed live traffic recently (keeps Cloudflare Tunnel warm without noise).
      const recent=(reason==='tick' || reason==='network') && Date.now()-Math.max(readyAt, lastTraffic())<25000
      // Live remote events prove liveness, but should not starve the trusted LAN route.
      const interval=reason==='tick' ? 120000 : 15000
      if(recent && (!lan || onProxy || !idle() || Date.now()-lastAttempt<interval)) return
      probing=true
      const previous=c.socket
      try{
        const openNow=previous?.readyState===WebSocket.OPEN
        let alive=openNow && (recent || await probeConnection(c, reason==='tick' ? 6000 : 4000))
        // Never tear down a healthy mobile/tunnel socket on a single jittery ping timeout; confirm once first.
        if(stopped || previous!==c.socket) return
        if(!alive && c.socket===previous && !c.closeRequested && previous?.readyState===WebSocket.OPEN){
          await new Promise(resolve=>window.setTimeout(resolve, 600))
          if(c.socket===previous && !c.closeRequested && !document.hidden){
            alive=await probeConnection(c, reason==='tick' ? 5000 : 3500)
          }
        }
        if(stopped || previous!==c.socket || document.hidden) return
        if(!alive){
          if(c.socket===previous && !c.closeRequested && !document.hidden) c.reconnect(true)
          return
        }
        if(!lan || onProxy || !idle() || Date.now()-lastAttempt<interval || c.closeRequested) return
        lastAttempt=Date.now()
        const next=await localSocket(c.options)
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
      // Short app glance (<12s) with an open socket rarely drops; give mobile network 350ms to wake after longer sleep.
      if(awayMs<12000 && c.socket?.readyState===WebSocket.OPEN && Date.now()-lastTraffic()<25000) return
      resumeTimer=window.setTimeout(()=>{
        resumeTimer=undefined
        void check('resume')
      }, 350)
    }
    const onOnline=()=>{
      window.clearTimeout(resumeTimer)
      resumeTimer=window.setTimeout(()=>{
        resumeTimer=undefined
        void check('online')
      }, 400)
    }
    // Network Information can also fire for bandwidth changes. Only probe an idle
    // remote session, rate limited by lastAttempt, keeping the live socket intact.
    const network=lan ? (window.navigator as Navigator & {connection?:EventTarget})?.connection : undefined
    const onNetwork=()=>{
      if(document.hidden || onProxy || !idle() || Date.now()-lastAttempt<15000 || resumeTimer!==undefined) return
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
