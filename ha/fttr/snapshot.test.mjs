import test from 'node:test'
import assert from 'node:assert/strict'
import {snapshot,monitor} from './snapshot.mjs'

const clients = [
  '主机名\t设备类型\tIP地址\t接入MAC地址\t上线状态\t接口\t上线时长',
  '测试\t--\t192.0.2.4\t02:00:00:00:00:01\t在线\tSSID1\t22天,20:30:07',
  '--\t--\t192.0.2.5\t02:00:00:00:00:02\t离线\tONU1\t--'
].join('\n')
const mesh='在线AP：1， 离线AP：0'
const optical='发送光功率：\t3.61 dBm\t2.0–7.0dBm\n接收光功率：\t-13.47 dBm\t-28.0–-8.0dBm\n工作温度：\t73 ℃\t-10–85℃'
test('区分采样值与参考范围，按设备去重',()=>{
  const data=snapshot(clients+'\n'+clients,mesh,optical)
  assert.deepEqual([data.online,data.devices.size,data.aps,data.offline,data.rx,data.tx,data.temp],[1,2,1,0,-13.47,3.61,73])
  assert.equal([...data.devices.values()][0].duration,'22天,20:30:07')
})
test('登录失效或字段缺失不能误报为零',()=>{
  for(const args of [['登录',mesh,optical],[clients,'',optical],[clients,mesh,'']]) {
    assert.throws(()=>snapshot(...args),/无法解析/)
  }
})

test('首轮静默、连续两次异常才提醒，新设备去重，恢复后可再次告警',()=>{
  const check=monitor()
  const base=snapshot(clients,mesh,optical)
  const changed=snapshot(clients.replace(':01\t',':03\t'),mesh,optical)
  changed.temp=86
  assert.deepEqual(check(base),[])
  assert.deepEqual(check(changed),[])
  assert.deepEqual(check(changed),['光模块温度异常','新出现 1 台设备'])
  assert.deepEqual(check(changed),[])
  check(base)
  check(changed)
  assert.deepEqual(check(changed),['光模块温度异常'])
})

import {payload} from './publish.mjs'
test('只同步显示字段，过滤名称和接口中的地址',()=>{
  const raw=snapshot(clients,mesh,optical)
  const device=[...raw.devices.values()][0]
  device.name='192.0.2.4'
  device.port='02:00:00:00:00:01'
  const body=payload(raw,[])
  assert.equal(body.state,'1')
  assert.deepEqual(body.attributes.devices[0],{name:'未命名设备',port:'其他',online:true,duration:'22天,20:30:07'})
  assert.doesNotMatch(JSON.stringify(body),/192\.0\.2|02:00:00/)
})
