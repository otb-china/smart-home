import assert from 'node:assert/strict'
import worker from '../worker/cloudflare-dashboard-worker.js'
const base='https://example.org'
const env={QIGUANG_EDITION:'personal',PUSH_SECRET:'fixture',HW_PUSH_TOKENS:'bound',
  HW_PROJECT_ID:'fixture',HW_KEY_ID:'fixture',HW_SUB_ACCOUNT:'fixture',HW_PRIVATE_KEY:'fixture'}
globalThis.fetch=()=>assert.fail('offline only')
for(const path of ['/','/push','/tts']) {
  const res=await worker.fetch(new Request(base+path),env)
  assert.deepEqual(await res.json(),{ok:true})
}
async function push(body,auth='fixture'){
  return (await worker.fetch(new Request(base+'/push',{method:'POST',body:JSON.stringify(body),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth}}),env)).status
}
assert.equal(await push({title:'test'},'invalid'),401)
for(const field of ['tokens','category','testMessage','token','url'])
  assert.equal(await push({title:'test',[field]:'override'}),400)
assert.equal(await push({body:'天'.repeat(12000)}),413)
assert.equal(await push({}),400)
assert.equal((await worker.fetch(new Request(base+'/unlisted'),env)).status,404)
console.log('推送鉴权、服务端目标限制、字节上限、健康信息最小化通过')
// Sign a local fixture and intercept the upstream request. No third-party keys or traffic.
const keys=await crypto.subtle.generateKey({name:'RSA-PSS',modulusLength:2048,
  publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify'])
env.HW_PRIVATE_KEY=Buffer.from(await crypto.subtle.exportKey('pkcs8',keys.privateKey)).toString('base64')
const attempts=[]
globalThis.fetch=async (_url,options)=>{
  attempts.push(JSON.parse(options.body))
  return Response.json({code:'80000000'})
}
assert.equal(await push({title:'测试',body:'离线模拟',targetUrl:'https://example.org/'}),200)
assert.equal(attempts.length,1)
assert.deepEqual(attempts[0].target.token,['bound'])
assert.equal(attempts[0].payload.notification.clickAction.data.targetUrl,'https://home.otblab.cc/')
console.log('模拟推送仅发给绑定手机，外部跳转已回落到栖光首页')
