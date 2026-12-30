import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {voiceGuard} from '../worker/voiceGuard.js'
import dashboard from '../worker/cloudflare-dashboard-worker.js'
const source = readFileSync('worker/voiceGuard.js','utf8').split('export {voiceGuard}')[0]
assert(readFileSync('worker/cloudflare-dashboard-worker.js','utf8').includes(source))
const config = readFileSync('worker/wrangler.toml','utf8')
assert.match(config, /^main = "cloudflare-dashboard-worker.js"$/m)
assert.match(config, /^keep_vars = true$/m)
assert.match(config, /^ALLOWED_ORIGIN = "https:\/\/home\.otblab\.cc"$/m)
const alg = {name:'ECDSA',namedCurve:'P-256'}
const pair = await crypto.subtle.generateKey(alg,true,['sign','verify'])
const env = {QIGUANG_EDITION:'personal',LLM_API_KEY:'fixture',TTS_API_KEY:'fixture',
  VOICE_PUBLIC_KEY:Buffer.from(await crypto.subtle.exportKey('spki',pair.publicKey)).toString('base64')}
const enc = x => Buffer.from(JSON.stringify(x)).toString('base64url')
const now = Math.floor(Date.now()/1000)
async function ticket(scope='intent',exp=now+45){
  const input = enc({alg:'ES256'})+'.'+enc({scope,exp,iat:exp-45,jti:crypto.randomUUID(),iss:'qiguang-ha',aud:'qiguang-voice'})
  return input+'.'+Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,Buffer.from(input))).toString('base64url')
}
function req(voiceTicket,path='/'){
  return new Request('https://example.org'+path,{method:'POST',headers:{'content-type':'application/json',origin:'https://home.otblab.cc'},body:JSON.stringify({voiceTicket})})
}
globalThis.fetch = () => { throw Error('Unexpected network') }
for (const path of ['/','/tts']) {
  for (const [origin, status] of [['https://home.otblab.cc',204],['https://otb-china.github.io',403]]) {
    const preflight = new Request('https://example.org'+path, {method:'OPTIONS',headers:{origin,'Access-Control-Request-Method':'POST'}})
    const response = await dashboard.fetch(preflight,env)
    assert.equal(response.status,status)
    assert.equal(response.headers.get('Access-Control-Allow-Origin'),status===204?origin:null)
  }
  const legacy = req(undefined,path)
  legacy.headers.set('Origin','https://otb-china.github.io')
  assert.equal((await dashboard.fetch(legacy,env)).status,403)
  assert.equal((await dashboard.fetch(req(undefined,path),env)).status,401)
  assert.equal((await dashboard.fetch(req(await ticket(path==='/'?'tts':'intent'),path),env)).status,401)
  assert.equal((await dashboard.fetch(req(undefined,path),{...env,VOICE_PUBLIC_KEY:''})).status,503)
}
const guard = t => voiceGuard(req(t),env,'intent',{})
const good = await ticket()
assert.equal((await guard(await ticket('intent',now-1))).status,401)
assert.equal((await guard(good.slice(0,-6)+'aaaaaa')).status,401)
assert.deepEqual(await guard(good),{})
assert.equal((await guard(good)).status,401)
for(let i=1;i<15;i++) assert.deepEqual(await guard(await ticket()),{})
assert.equal((await guard(await ticket())).status,429)
console.log('Voice guard checks passed')
