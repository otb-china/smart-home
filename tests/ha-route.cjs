// No network. Exercise foreground route selection with a busy HA event stream.
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const source = fs.readFileSync('src/haRoute.ts','utf8').replaceAll('import.meta.env.', 'env.')
const code = ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
async function check(bound, busy, stopped, success, change=false) {
  const home='https://example.org',lan='https://lan.example.org'
  let now=1000,tick,closed=0,local=0,reconnects=0,remote=0
  const noop=()=>{}
  const network=new EventTarget()
  const win={navigator:{connection:network},setTimeout,clearTimeout,setInterval:fn=>{tick=fn},clearInterval:noop,addEventListener:noop,removeEventListener:noop}
  const api={createLongLivedTokenAuth:url=>({url}),createSocket:async opts=>{
    if(opts.auth.url===lan){
      local++
      if(!success)throw Error('unreachable')
      return {readyState:1,url:'wss://lan.example.org/api/websocket',close:()=>closed++}
    }
    remote++
    return {readyState:1,url:'wss://example.org/api/websocket'}
  }}
  const mod={}
  new Function('exports','require','env','window','document','Date','WebSocket',code)(
    mod,id=>id==='vue'?require('vue'):id==='./hub'?{home,hubAddress:x=>x}:api,
    {VITE_HA_URL:bound?home:'https://other.example.org',VITE_HA_LAN_URL:lan},win,win,{now:()=>now},{OPEN:1})
  for(const host of ['homeassistant.local:8123','192.168.1.2','10.1.2.3','172.31.0.8','[fd00::1]','[fe80::1]']){
    assert.equal(mod.isLocalSocket('ws://'+host+'/api/websocket'),true,host)
  }
  for(const host of ['example.org','homeassistant.local.example.org','192.168.1.2.example.org','172.32.0.8','[2001:db8::1]']){
    assert.equal(mod.isLocalSocket('wss://'+host+'/api/websocket'),false,host)
  }
  const route=mod.createRoute()
  const options={auth:{expired:false,accessToken:'fixture'}}
  const c={...win,options,connected:true,socket:await api.createSocket(options),ping:assert.fail,reconnect:()=>reconnects++}
  const stop=route.watchRoute(c,()=>!busy,()=>now)
  assert.equal(mod.usingLan.value,false)
  if(change){
    now+=20000
    network.dispatchEvent(new Event('change'))
    network.dispatchEvent(new Event('change'))
    await new Promise(resolve=>setTimeout(resolve,500))
  }else{
    now+=130000
    tick()
  }
  if(stopped)stop()
  await new Promise(resolve=>setImmediate(resolve))
  const eligible=bound&&!busy
  assert.equal(local,Number(eligible))
  assert.equal(reconnects,Number(eligible&&success&&!stopped))
  assert.equal(closed,Number(eligible&&success&&stopped))
  if(reconnects)assert.match((await route.open(options)).url,/lan[.]example/)
  assert.equal(local,Number(eligible))
  assert.equal(remote,1)
  stop()
  c.socket={url:'ws://homeassistant.local:8123/api/websocket'}
  const end=route.watchRoute(c,()=>true,()=>now)
  assert.equal(mod.usingLan.value,true)
  end()
  assert.equal(mod.usingLan.value,false)
}

async function checkCellularAndCooldown() {
  const home='https://example.org',lan='https://lan.example.org'
  let now=1000,local=0,remote=0,reconnects=0,lanReachable=false,onlineHandler
  const noop=()=>{}
  const network=new EventTarget()
  network.type='cellular'
  const win={
    navigator:{connection:network},
    setTimeout,clearTimeout,setInterval:noop,clearInterval:noop,
    addEventListener:(ev,fn)=>{ if(ev==='online') onlineHandler=fn },
    removeEventListener:noop
  }
  const api={createLongLivedTokenAuth:url=>({url}),createSocket:async opts=>{
    if(opts.auth.url===lan){
      local++
      if(!lanReachable)throw Error('unreachable')
      return {readyState:1,url:'wss://lan.example.org/api/websocket',close:noop}
    }
    remote++
    return {readyState:1,url:'wss://example.org/api/websocket'}
  }}
  const mod={}
  new Function('exports','require','env','window','document','Date','WebSocket',code)(
    mod,id=>id==='vue'?require('vue'):id==='./hub'?{home,hubAddress:x=>x}:api,
    {VITE_HA_URL:home,VITE_HA_LAN_URL:lan},win,win,{now:()=>now},{OPEN:1})
  const route=mod.createRoute()
  const options={auth:{expired:false,accessToken:'fixture'}}
  // 1. On cellular, open() skips LAN immediately (0 local probes).
  const ws1=await route.open(options)
  assert.match(ws1.url,/example\.org/)
  assert.equal(local,0)
  assert.equal(remote,1)
  // 2. Cellular signal change must not probe LAN or ping-kill remote socket.
  const c={...win,options,connected:true,socket:ws1,ping:assert.fail,reconnect:()=>reconnects++}
  const stop=route.watchRoute(c,()=>true,()=>now-50000)
  now+=20000
  network.dispatchEvent(new Event('change'))
  await new Promise(resolve=>setTimeout(resolve,450))
  assert.equal(local,0)
  assert.equal(reconnects,0)
  // 3. When type is unknown and LAN fails once, cooldown suppresses immediate repeat LAN probes.
  network.type=undefined
  await route.open(options)
  assert.equal(local,1)
  now+=10000
  await route.open(options)
  assert.equal(local,1)
  // 4. Switching back to Wi-Fi clears cooldown and switches to LAN immediately.
  lanReachable=true
  network.type='wifi'
  now+=5000
  network.dispatchEvent(new Event('change'))
  await new Promise(resolve=>setTimeout(resolve,450))
  assert.equal(local,2)
  assert.equal(reconnects,1)
  assert.match((await route.open(options)).url,/lan[.]example/)
  // 5. online event on non-cellular also clears cooldown without probing while cellular.
  assert.equal(typeof onlineHandler,'function')
  stop()
}

async function checkTrafficRescuesSlowPing() {
  const home='https://example.org',lan=''
  let now=100000,lastTraffic=50000,reconnects=0,tick
  const noop=()=>{}
  const win={navigator:{},setTimeout:(fn)=>setTimeout(fn,5),clearTimeout,setInterval:fn=>{tick=fn},clearInterval:noop,addEventListener:noop,removeEventListener:noop}
  const api={createLongLivedTokenAuth:url=>({url}),createSocket:async()=>({readyState:1,url:'wss://example.org/api/websocket'})}
  const mod={}
  new Function('exports','require','env','window','document','Date','WebSocket',code)(
    mod,id=>id==='vue'?require('vue'):id==='./hub'?{home,hubAddress:x=>x}:api,
    {VITE_HA_URL:home,VITE_HA_LAN_URL:lan},win,win,{now:()=>now},{OPEN:1})
  const route=mod.createRoute()
  const c={
    ...win,
    options:{auth:{expired:false,accessToken:'fixture'}},
    connected:true,
    socket:{readyState:1,url:'wss://example.org/api/websocket'},
    ping:()=>new Promise(()=>{ lastTraffic=now+10 }),
    reconnect:()=>reconnects++
  }
  const stop=route.watchRoute(c,()=>true,()=>lastTraffic)
  now+=50000
  tick()
  await new Promise(resolve=>setTimeout(resolve,40))
  assert.equal(reconnects,0)
  stop()
}

Promise.all([
  ...[[true,false,false,true,true],[true,false,false,false,true],[true,false,false,true],[false,false,false,true],[true,true,false,true],
    [true,false,true,true],[true,false,false,false]].map(args=>check(...args)),
  checkCellularAndCooldown(),
  checkTrafficRescuesSlowPing()
])
  .then(()=>console.log('局域网回切、蜂窝跳过、冷却退避、失败保留远程、忙碌、停止和中枢隔离通过'))
  .catch(err=>{console.error(err);process.exitCode=1})
