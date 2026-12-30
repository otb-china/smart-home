// Offline checks, no HA credentials, live devices or external HTTP.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const load = (file, imports={}) => {
  const out={}
  const js=ts.transpile(fs.readFileSync(file,'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
  new Function('exports','require',js)(out,name=>imports[name])
  return out
}
const policy=load('src/featurePolicy.ts')
const {resolveFeatures, permitsEntity, permitsPayload, blockedQuery}=policy
const own=resolveFeatures('personal'), base=resolveFeatures('commercial')
assert(Object.values(own).every(Boolean))
assert(Object.values(base).every(v=>!v))
assert(Object.isFrozen(base))
assert.deepEqual(resolveFeatures(undefined,'cloudAI,phonePush'),base)
assert.deepEqual(resolveFeatures('commercial','personal,water,electricity,gas,bambu,*'),base)
assert.deepEqual(resolveFeatures('commercial','cloudAI'),{...base,cloudAI:true})
assert.deepEqual(resolveFeatures('commercial','phonePush'),{...base,phonePush:true})
for (const p of ['bambu_lab','impc_energy','qiguang_energy','qiguang_water','qiguang_gas']) {
  assert(!permitsEntity(base,p,'sensor.custom'))
  assert(!permitsEntity(base,'', 'sensor.'+p+'_balance'))
  assert(permitsEntity(own,p,'sensor.custom'))
}
for (const q of ['水费余额','上月电费','燃气余额','水表读数']) {
  assert(blockedQuery(base,q))
  assert(!blockedQuery(own,q))
}
for (const q of ['洗衣机用水量','厨房天然气浓度','客厅插座功率','打开厨房灯']) assert(!blockedQuery(base,q))
const {devices, entities, denied}=policy.filterRegistry(base,[
  {id:'printer',identifiers:[['bambu_lab','printer']]},{id:'meter'},{id:'gas',identifiers:[['qiguang_gas','account']]},{id:'guard'}
],[
  {device_id:'printer',platform:'other',entity_id:'camera.renamed'},
  {device_id:'meter',platform:'qiguang_water',entity_id:'sensor.meter_renamed'},
  {device_id:'meter',platform:'other',entity_id:'sensor.sibling'},
  {device_id:'gas',platform:'other',entity_id:'sensor.gas_renamed'},
  {device_id:'guard',platform:'xiaomi_home',entity_id:'sensor.gas_alarm'},
  {platform:'other',entity_id:'sensor.impc_energy_x_balance'}
])
assert.deepEqual(devices.map(d=>d.id),['guard'])
assert.deepEqual(entities.map(e=>e.entity_id),['sensor.gas_alarm'])
assert.equal(denied.size,5)
assert(!permitsPayload(base,{entity_id:'camera.renamed'},denied))
assert(!permitsPayload(base,{condition:"{{ states('sensor.meter_renamed') }}"},denied))
for(const p of [{actions:[{action:'rest_command.qiguang_push'}]}, {type:'qiguang_energy/summary'},
  {triggers:[{entity_id:['sensor.meter_renamed']}]}, {type:'execute_script',sequence:[{else:[{action:'rest_command.qiguang_push'}]}]}]){
  assert(!permitsPayload(base,p,denied))
}
assert(permitsPayload(base,{actions:[{action:'light.turn_on',target:{entity_id:'light.kitchen'}}]},denied))

async function run(){
  const dashboard=(await import('../worker/cloudflare-dashboard-worker.js')).default
  const cli=load('worker/ai-intent.ts',{'../src/featurePolicy':policy,'../server/llmIntent':{}}).default
  for(const edition of [undefined,'personal','commercial','typo']){
    for(const grants of ['', 'cloudAI','phonePush','phonePush,cloudAI']){
      const env={QIGUANG_EDITION:edition,QIGUANG_GRANTS:grants}
      const f=resolveFeatures(edition,grants)
      for(const path of ['/','/tts','/push','/push/']){
        const enabled=path.startsWith('/push')?f.phonePush:f.cloudAI
        const req=new Request('https://example.org'+path,{headers:{Origin:'https://otb-china.github.io','X-Qiguang-Edition':'personal'}})
        const answer=await dashboard.fetch(req,env)
        assert.equal(answer.status!==403,enabled,JSON.stringify({env,path,status:answer.status}))
        if(path==='/')assert.equal((await cli.fetch(req,env)).status!==403,enabled)
      }
    }
  }
  const {loadConfigFromFile}=await import('vite')
  for(const edition of ['personal','commercial']){
    process.env.QIGUANG_EDITION=edition
    process.env.QIGUANG_GRANTS=''
    for(const command of ['serve','build']){
      // 只读取配置，不启动服务或执行构建。
      const {config}=await loadConfigFromFile({command,mode:command==='serve'?'development':'production'})
      assert.deepEqual(JSON.parse(config.define.__QG_FEATURES__),resolveFeatures(edition))
    }
  }
  console.log('部署权限、实体过滤、自动化请求、两种 Worker 权限矩阵通过')
}
run().catch(err=>{console.error(err);process.exitCode=1})
