import {chromium} from 'playwright-core'
import {gateway} from './gateway.mjs'
import {monitor} from './snapshot.mjs'

import {authorize} from './publish.mjs'

let ha
const browser = await chromium.launch({channel:'chrome', headless:false, chromiumSandbox:true})
try {
  if(process.argv.includes('--ha')) ha=await authorize(browser)
  const {page,sample,waitForLogin}=await gateway(browser)
  console.log('请在独立窗口用普通账户登录，等待状态页出现。')
  await waitForLogin()
  const watch=!!ha || process.argv.includes('--watch')
  const check=monitor()
  for (let i=0;watch || i<3;i++) {
    const result=await sample()
    console.log('第',i+1,'次读取，当前页已识别',result.online,'台在线，在线 AP',result.aps,'离线 AP',result.offline,
      '接收光功率',result.rx,'dBm，温度',result.temp,'℃')
    if(process.argv.includes('--list')) {
      for(const device of result.devices.values()) {
        const name=device.name.replace(/[\x00-\x1f\x7f-\x9f]/g,'')
        console.log(name,device.online?'在线':'离线',device.port,device.duration)
      }
    }
    if(watch) {
      const notices=check(result)
      if(ha) await ha.write(result,notices)
      for(const message of notices) console.log('本地提醒',message)
    }
    if(watch || i<2) await page.waitForEvent('close',{timeout:watch?120000:30000}).catch(e=>{
      if(e.name!=='TimeoutError') throw e
    })
    if(page.isClosed()) break
  }
} catch (e) {
  console.error(/^(HA |未找到|未读到|无法解析)/.test(e.message)?e.message:'读取中断，请确认窗口及登录状态')
  process.exitCode=1
} finally {
  if(ha) await ha.close().catch(()=>console.error('请在 HA 个人资料中撤销本次授权'))
  await browser.close()
}
