import {ref} from 'vue'
import {createSocket,createLongLivedTokenAuth,type ConnectionOptions,type Connection,type HaWebSocket} from 'home-assistant-js-websocket'
import {home,hubAddress} from './hub'

// Only pair the deployment's own HA with its explicitly trusted TLS proxy.
// Never infer a token destination from the current Wi-Fi or a user-entered hub.
const primary=hubAddress(import.meta.env.VITE_HA_URL || 'https://ha.otblab.cc')
const candidate=hubAddress(import.meta.env.VITE_HA_LAN_URL || '')
const lan=home===primary && candidate.startsWith('https://') && candidate!==home ? candidate : ''
export const usingLan=ref(false)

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
  function watchRoute(c:Connection,idle:()=>boolean){
    let readyAt=Date.now()
    function update(){
      readyAt=Date.now()
      usingLan.value=!!lan && c.socket?.url===lan.replace(/^https:/,'wss:')+'/api/websocket'
    }
    update()
    c.addEventListener('ready',update)
    async function check(periodic=false){
      if(document.hidden || probing || !c.connected || c.closeRequested) return
      // Avoid racing right after initial connect/reconnect while large startup payloads arrive.
      if(periodic && !idle() && Date.now()-readyAt<20000) return
      probing=true
      const previous=c.socket
      try{
        // Mobile network switches or Cloudflare Tunnel idle drops can leave an apparently open zombie socket.
        const alive=await probeConnection(c,periodic && !idle() ? 8000 : 5000)
        if(!alive){
          if(c.socket===previous && !c.closeRequested) c.reconnect(true)
          return
        }
        if(!lan || usingLan.value || !idle() || Date.now()-lastAttempt<15000 || c.closeRequested) return
        lastAttempt=Date.now()
        const next=await localSocket(c.options)
        if(!next) return
        if(c.socket!==previous || c.closeRequested || !idle() || document.hidden){next.close();return}
        spare=next
        c.reconnect(true)
      }finally{probing=false}
    }
    const onResume=()=>void check(false)
    const onTick=()=>void check(true)
    const timer=window.setInterval(onTick,25000)
    window.addEventListener('online',onResume)
    document.addEventListener('visibilitychange',onResume)
    return ()=>{
      c.removeEventListener('ready',update)
      usingLan.value=false
      spare?.close()
      window.clearInterval(timer)
      window.removeEventListener('online',onResume)
      document.removeEventListener('visibilitychange',onResume)
    }
  }
  return {open,watchRoute}
}
