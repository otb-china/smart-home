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
Promise.all([[true,false,false,true,true],[true,false,false,false,true],[true,false,false,true],[false,false,false,true],[true,true,false,true],
  [true,false,true,true],[true,false,false,false]].map(args=>check(...args)))
  .then(()=>console.log('局域网回切、失败保留远程、忙碌、停止和中枢隔离通过'))
  .catch(err=>{console.error(err);process.exitCode=1})
