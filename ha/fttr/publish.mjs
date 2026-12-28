import {createHash,randomBytes} from 'node:crypto'
import {createServer} from 'node:http'

const home='http://homeassistant.local:8123'
const entity='/api/states/sensor.qiguang_fttr'

export function payload(data,alerts) {
  const devices=Array.from(data.devices.values(),({name,port,online,duration})=>{
    const safeName=/[:@/]|(?:\d{1,3}\.){3}\d|[\da-f]{12}|(?:[\da-f]{2}-){5}[\da-f]{2}/i.test(name)
      ? '未命名设备' : name.replace(/[\x00-\x1f\x7f-\x9f]/g,'').slice(0,40)
    return {name:safeName,port:/^(?:SSID|ONU|LAN|ETH|WLAN)\d*$/i.test(port)?port:'其他',online,duration}
  })
  const {aps,offline,rx,tx,temp}=data
  return {state:String(data.online),attributes:{friendly_name:'栖光家庭网络',sample:Date.now(),
    aps,offline,rx,tx,temp,devices,alerts}}
}

async function request(path,body,token) {
  const response=await fetch(home+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:token?{Authorization:'Bearer '+token,'Content-Type':'application/json'}:{},body})
  if(!response.ok) throw Error('HA 请求失败 '+response.status)
  return response
}

export async function authorize(browser) {
  const verifier=randomBytes(32).toString('base64url')
  const state=randomBytes(24).toString('hex')
  const server=createServer()
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const client_id='http://127.0.0.1:'+server.address().port+'/'
  const params=new URLSearchParams({client_id,redirect_uri:client_id+'callback',state,
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'})
  const login=await browser.newPage()
  const code=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('HA 授权超时')),900000)
    server.once('close',()=>clearTimeout(timeout))
    server.on('request',(req,res)=>{
      res.setHeader('Cache-Control','no-store')
      res.setHeader('Referrer-Policy','no-referrer')
      if(req.headers.host!==new URL(client_id).host || req.method!=='GET') return res.writeHead(403).end()
      if(req.url==='/') return res.writeHead(302,{Location:home+'/auth/authorize?'+params}).end()
      const url=new URL(req.url,client_id)
      const query=url.searchParams
      if(url.pathname!=='/callback'||query.get('state')!==state||!query.get('code')) return res.writeHead(400).end()
      res.writeHead(200,{'Content-Type':'text/plain;charset=utf-8'}).end('已收到授权，可以关闭此标签页。')
      resolve(query.get('code'))
    })
    console.log('请在独立窗口授权家庭 HA')
    login.goto(client_id,{waitUntil:'commit'}).catch(()=>reject(Error('HA 页面打开失败')))
    login.once('close',()=>reject(Error('HA 授权窗口已关闭')))
  }).finally(async()=>{server.close();await login.close().catch(()=>{})})
  const grant=async fields=>(await request('/auth/token',new URLSearchParams({client_id,...fields}))).json()
  let auth=await grant({grant_type:'authorization_code',code,code_verifier:verifier})
  const refresh_token=auth.refresh_token
  let expires=Date.now()+auth.expires_in*1000
  return {
    async write(data,alerts) {
      if(Date.now()+60000>=expires) {
        auth=await grant({grant_type:'refresh_token',refresh_token})
        expires=Date.now()+auth.expires_in*1000
      }
      if(!auth.access_token) throw Error('HA 授权无效')
      const body=payload(data,alerts)
      const result=await (await request(entity,JSON.stringify(body),auth.access_token)).json()
      if(result.attributes?.sample!==body.attributes.sample) throw Error('HA 写入未确认')
      console.log('HA 已确认本轮家庭网络状态')
    },
    async close(){
      await request('/auth/token',new URLSearchParams({action:'revoke',token:refresh_token}))
    }
  }
}
