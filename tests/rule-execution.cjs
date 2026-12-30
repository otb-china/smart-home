const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const mod={}
const code=ts.transpile(fs.readFileSync('src/ruleExecution.ts','utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
new Function('exports',code)(mod)
async function test(){
  let now=10000
  Date.now=()=>now
  const run=mod.createRuleGuard()
  const ready={state:'off',attributes:{}}
  let done
  const first=run('script.one',ready,()=>new Promise(resolve=>{done=resolve}))
  await assert.rejects(run('script.one',ready,assert.fail),/正在执行/)
  done()
  await first
  await assert.rejects(run('script.one',ready,assert.fail),/正在执行/)
  await assert.rejects(run('script.busy',{...ready,state:'on'},assert.fail),/正在执行/)
  await assert.rejects(run('automation.one',{...ready,attributes:{current:1}},assert.fail),/正在执行/)
  await assert.rejects(run('automation.one',undefined,assert.fail),/不可用/)
  await run('scene.first',{...ready,state:'unknown'},async()=>true)
  now+=2000
  await assert.rejects(run('script.one',ready,async()=>{throw Error('ha_service_timeout')}),/未确认/)
  now+=3000
  await assert.rejects(run('script.one',ready,assert.fail),/正在执行/)
  now+=8000
  assert.equal(await run('script.one',ready,async()=>true),true)
  console.log('场景并发、首次使用、运行中及超时保护通过')
}
test().catch(err=>{console.error(err);process.exitCode=1})
