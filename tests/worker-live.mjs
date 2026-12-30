// Personal deployment only. Synthetic preflights and unauthenticated requests, no device data.
import assert from 'node:assert/strict'
const base = 'https://ai.otblab.cc'
const origin = 'https://home.otblab.cc'
const options = {redirect:'error',signal:AbortSignal.timeout(25000)}
for (const path of ['/','/tts','/push']) {
  const res = await fetch(base+path,options)
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{ok:true})
}
for (const path of ['/','/tts']) {
  for (const site of [origin,'https://otb-china.github.io']) {
    const res = await fetch(base+path,{...options,method:'OPTIONS',headers:{
      Origin:site,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'
    }})
    assert.equal(res.status,site===origin?204:403,path+' '+site)
    assert.equal(res.headers.get('access-control-allow-origin'),site===origin?site:null)
  }
}
for (const path of ['/','/tts','/push']) {
  const res = await fetch(base+path,{...options,method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})
  assert.equal(res.status,401,path)
}
console.log('公开响应最小化、语音新旧来源、三个接口的未授权拒绝检查通过')
