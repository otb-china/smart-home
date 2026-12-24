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
    function update(){usingLan.value=!!lan && c.socket?.url===lan.replace(/^https:/,'wss:')+'/api/websocket'}
    update()
    c.addEventListener('ready',update)
    if(!lan) return ()=>{usingLan.value=false}
    async function check(){
      if(document.hidden || probing || !c.connected || c.closeRequested) return
      probing=true
      const previous=c.socket
      try{
        // A network change can leave an apparently open but unreachable socket.
        let timeout:number|undefined
        try{
          await Promise.race([c.ping(),new Promise((_,reject)=>{timeout=window.setTimeout(reject,4500)})])
        }catch{
          if(c.socket===previous && !c.closeRequested) c.reconnect(true)
          return
        }finally{window.clearTimeout(timeout)}
        if(usingLan.value || !idle() || Date.now()-lastAttempt<15000 || c.closeRequested) return
        lastAttempt=Date.now()
        const next=await localSocket(c.options)
        if(!next) return
        if(c.socket!==previous || c.closeRequested || !idle() || document.hidden){next.close();return}
        spare=next
        c.reconnect(true)
      }finally{probing=false}
    }
    const timer=window.setInterval(check,30000)
    window.addEventListener('online',check)
    document.addEventListener('visibilitychange',check)
    return ()=>{
      usingLan.value=false
      spare?.close()
      window.clearInterval(timer)
      window.removeEventListener('online',check)
      document.removeEventListener('visibilitychange',check)
    }
  }
  return {open,watchRoute}
}
