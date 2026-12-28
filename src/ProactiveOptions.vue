<script setup lang="ts">
import {computed,onMounted,ref,watch} from 'vue'
import {Check,ChevronDown} from 'lucide-vue-next'
import {cards,electricityAccounts,haSendWsMessage,status} from './home'

const names = {
  done:'洗衣、干衣完成', running:'家电长时间运行', battery:'设备低电量',
  supply:'耗材到期', offline:'设备长时间离线', energy:'异常耗电'
}
type Kind=keyof typeof names
type Config={
  enabled:boolean
  start:string
  end:string
  interval:number
  running:number
  offline:number
  groups:Record<Kind,{enabled:boolean;targets:string[]}>
}
interface Reply {config:Config; targets:Record<Kind,string[]>; revision:number}
const limits={running:[60,120,180,240],offline:[30,60,120,360]}
const hints:Partial<Record<Kind,string>>={
  battery:'电量不高于 20% 或设备报告低电量',
  supply:'寿命不高于 15% 或设备提示需更换',
  energy:'沿用能耗页阈值，已单独开启推送的电表不重复提醒'
}
const reply=ref<Reply>()
const settings=computed(()=>reply.value?.config)
const busy=ref(false)
const error=ref('')
const expanded=ref<Kind>()
const labels=computed(()=>{
  const result=new Map(cards.value.map(c=>[c.id,c.room==='未分区'?c.name:c.room+' · '+c.name]))
  for(const meter of electricityAccounts.value)for(const id of meter.entityIds)result.set(id,meter.shortName)
  return result
})
function options(k:Kind){
  const choices=reply.value?.targets[k].filter(id=>labels.value.has(id))??[]
  return [...new Set([...choices,...(settings.value?.groups[k].targets??[])])]
}
async function sync(change?:(s:Config)=>void){
  if(busy.value)return
  busy.value=true
  error.value=''
  const request:Record<string,unknown>={type:'qiguang_energy/proactive'}
  if(change && settings.value){
    const draft:Config=JSON.parse(JSON.stringify(settings.value))
    change(draft)
    request.config=draft
    request.revision=reply.value?.revision
  }
  try{
    reply.value=await haSendWsMessage<Reply>(request)
  }catch(e){
    error.value=(e as {code?:string})?.code==='unauthorized'?'仅家庭管理员可设置':change?'保存未确认，请重新读取':'主动提醒暂不可用'
  }finally{busy.value=false}
}
function toggle(k:Kind){
  if(!settings.value)return
  const group=settings.value.groups[k]
  if(!group.enabled)expanded.value=k
  void sync(s=>{s.groups[k].enabled=!group.enabled})
}
function select(k:Kind,id:string){
  void sync(s=>{
    const group=s.groups[k]
    group.targets=group.targets.includes(id)?group.targets.filter(t=>t!==id):[...group.targets,id]
  })
}
function time(field:'start'|'end',event:Event){
  const input=event.target as HTMLInputElement
  const value=input.value
  input.value=settings.value![field]
  if(value)void sync(s=>{s[field]=value})
}
onMounted(()=>void sync())
watch(status,v=>{if(v==='已连接')void sync()})
</script>

<template>
  <section class="proactive">
    <div class="line">
      <b>主动提醒 <small v-if="!error">家庭共享</small></b>
      <button v-if="error" class="retry" :disabled="busy" @click="sync()">{{error}} · 重试</button>
      <button v-else-if="settings" class="switch" role="switch" aria-label="主动提醒"
        :aria-checked="settings.enabled" :disabled="busy" @click="sync(s=>s.enabled=!s.enabled)"/>
      <small v-else>读取中…</small>
    </div>
    <template v-if="settings?.enabled && !error">
      <p>仅推送至已配置的随手开手机，按设备开启</p>
      <div v-for="(name,k) in names" :key="k" class="group">
        <div class="line">
          <button :aria-expanded="expanded===k" class="expand" @click="expanded=expanded===k?undefined:k">
            {{name}}
            <small v-if="settings.groups[k].enabled">{{settings.groups[k].targets.length?settings.groups[k].targets.length+' 台':'请选择设备'}}</small>
            <ChevronDown :size="14" :class="{up:expanded===k}"/>
          </button>
          <button class="switch" role="switch" :aria-label="name" :aria-checked="settings.groups[k].enabled"
            :disabled="busy" @click="toggle(k)"/>
        </div>
        <template v-if="expanded===k">
          <p v-if="hints[k]">{{hints[k]}}</p>
          <div v-if="k==='running'||k==='offline'" class="pills">
            <button v-for="n in limits[k]" :key="n" :disabled="busy" :aria-pressed="settings[k]===n"
              @click="sync(s=>{if(k==='running'||k==='offline')s[k]=n})">{{n<60?n+'分':n/60+'小时'}}</button>
          </div>
          <div v-if="options(k).length" class="targets">
            <button v-for="id in options(k)" :key="id" :disabled="busy"
              :aria-pressed="settings.groups[k].targets.includes(id)" @click="select(k,id)">
              {{labels.get(id)??'已不可用，点击移除'}}
              <Check v-if="settings.groups[k].targets.includes(id)" :size="15"/>
            </button>
          </div>
          <p v-else>暂无支持的设备</p>
        </template>
      </div>
      <div class="line group">
        <span>推送免打扰</span>
        <div class="times">
          <input type="time" :disabled="busy" aria-label="主动免打扰开始" :value="settings.start" @change="time('start',$event)"/>
          至
          <input type="time" :disabled="busy" aria-label="主动免打扰结束" :value="settings.end" @change="time('end',$event)"/>
        </div>
      </div>
      <p v-if="settings.start===settings.end">免打扰已关闭</p>
      <div class="line">持续异常重复间隔</div>
      <div class="pills">
        <button v-for="n in [6,12,24,72]" :key="n" :disabled="busy" :aria-pressed="settings.interval===n"
          @click="sync(s=>s.interval=n)">{{n<24?n+'小时':n/24+'天'}}</button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.proactive{margin-top:12px;padding-top:6px;border-top:1px solid var(--border-default);font-size:13px;color:var(--ink-primary)}
.line,.times,.expand,.targets button{display:flex;align-items:center;gap:6px}
.line,.targets button{justify-content:space-between;min-height:46px}
button,input{font:inherit;color:inherit;border:none;background:none;padding:0}
button{cursor:pointer}
button:disabled,input:disabled{opacity:.55}
.group{border-top:1px solid var(--border-subtle)}
.expand{flex:1;min-height:44px;text-align:left}
.up{transform:rotate(180deg)}
.switch{position:relative;width:42px;height:24px;border-radius:24px;background:var(--border-default);flex:none}
.switch::before{content:'';position:absolute;inset:-9px 0}
.switch::after{content:'';position:absolute;left:3px;top:3px;width:18px;height:18px;background:white;border-radius:50%;box-shadow:0 1px 3px #0002;transition:transform .16s}
.switch[aria-checked=true],.proactive button[aria-pressed=true]{background:#25645e;color:white}
.switch[aria-checked=true]::after{transform:translateX(18px)}
p,small,.retry,.times{color:var(--ink-muted);font-size:12px}
p{margin:0 0 10px;line-height:1.5}
.pills,.targets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:10px}
.targets{grid-template-columns:repeat(2,minmax(0,1fr));max-height:240px;overflow:auto;overscroll-behavior:contain}
.pills button,.targets button,input{background:var(--surface-solid);border-radius:13px;min-height:36px;font-size:12px}
.targets button{padding:7px 10px;text-align:left;overflow-wrap:anywhere}
.targets svg{flex:none}
.times input{width:74px;padding:0 5px;text-align:center;color:var(--ink-primary)}
input::-webkit-calendar-picker-indicator{display:none}
</style>
