<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from 'vue'
import {Bell,ChevronLeft,ChevronRight,RefreshCw,WashingMachine} from 'lucide-vue-next'
import {cards,electricityAccounts as accounts,haSendWsMessage,status} from './home'
import {analyze,fmt,periods,todayCN,type Period,type EnergyData} from './energyAnalysis'

const props=defineProps<{initial:string}>()
defineEmits<{back:[]}>()
const selected=ref(props.initial)
const account=computed(()=>accounts.value.find(a=>a.id===selected.value)??accounts.value[0])
const data=ref<EnergyData>()
const entity=computed(()=>account.value?.entityIds.find(id=>data.value?.meters[id]))
const meter=computed(()=>data.value?.meters[entity.value??''])
const today=ref(todayCN())
const period=ref<Period>('月')
const offset=ref(0)
const focus=ref('')
const busy=ref(false),error=ref('')
const stats=computed(()=>account.value && analyze(account.value,meter.value,period.value,offset.value,today.value))
const peak=computed(()=>Math.max(0.01,...(stats.value?.bars.map(b=>b.value??0)??[])))
const point=computed(()=>stats.value?.bars.find(b=>b.day===focus.value))
const change=(v?:number)=>v===undefined?'—':(v>0?'+':'')+fmt(v)+'%'
const washers=computed(()=>cards.value.filter(c=>c.applianceType==='washer').map(card=>{
  const rows=data.value?.washers[card.id]??[]
  const month=rows.filter(r=>r.at.startsWith(today.value.slice(0,7)))
  const sum=(k:'count'|'water'|'power')=>month.reduce((s,r)=>s+r[k],0)
  return {name:card.name,id:card.id,rows,count:sum('count'),water:sum('water'),power:sum('power')}
}))
const alerts=computed(()=>accounts.value.flatMap(a=>{
  const id=a.entityIds.find(k=>data.value?.meters[k])
  return (data.value?.meters[id??'']?.alerts??[]).map(row=>({...row,name:a.shortName}))
}).sort((a,b)=>b.date.localeCompare(a.date)))
const low=computed(()=>accounts.value.filter(a=>{
  const id=a.entityIds.find(k=>data.value?.meters[k])
  return a.balance!==undefined && a.balance<(data.value?.meters[id??'']?.minimum??50)
}))
async function refresh(){
  if(busy.value)return
  busy.value=true
  today.value=todayCN()
  try{
    data.value=await haSendWsMessage<EnergyData>({type:'qiguang_energy/summary'})
    error.value=''
  }catch{error.value='未能同步归档和预警，点击右上角重试'}
  finally{busy.value=false}
}
async function save(patch:{enabled?:boolean,minimum?:number,limit?:number}){
  const m=meter.value
  if(!m || !account.value || busy.value)return
  busy.value=true
  try{
    await haSendWsMessage({type:'qiguang_energy/settings',entity:entity.value,
      label:account.value.shortName.slice(0,24),enabled:m.enabled??false,minimum:m.minimum??50,limit:m.limit??100,...patch})
    Object.assign(m,patch)
    if(patch.enabled===false)delete m.failure
    error.value=''
  }catch{error.value='提醒设置未保存，请重试'}
  finally{busy.value=false}
}
watch([period,selected],()=>{offset.value=0;focus.value=''})
watch(offset,()=>focus.value='')
watch(status,s=>{if(s==='已连接')void refresh()})
function visible(){if(!document.hidden)void refresh()}
onMounted(()=>{window.scrollTo(0,0);void refresh();document.addEventListener('visibilitychange',visible)})
onUnmounted(()=>document.removeEventListener('visibilitychange',visible))
</script>

<template>
<section class="usage">
  <header><button aria-label="返回" @click="$emit('back')"><ChevronLeft/>返回</button><b>能耗</b>
    <button aria-label="同步能耗" :disabled="busy" @click="refresh"><RefreshCw :size="17"/></button></header>
  <p v-if="error" class="error" role="alert">{{error}}</p>
  <div v-if="accounts.length>1" class="choices meters">
    <button v-for="a in accounts" :key="a.id" :aria-pressed="a.id===account?.id" @click="selected=a.id">{{a.shortName}}</button>
  </div>
  <template v-if="stats && account">
    <article class="hero">
      <div class="row"><span>{{account.shortName}} · {{period}}用电量</span><span v-if="stats.cost!==undefined">{{stats.estimated?'预估':'账单'}} ¥{{fmt(stats.cost)}}</span></div>
      <div class="number">{{fmt(stats.current.value)}} <small>度</small></div>
      <div class="row">
        <span>{{stats.current.covered?'已计 '+stats.current.covered+' 天':'暂无用量'}}{{!offset && stats.last && period!=='日'?' · 至 '+stats.last.slice(5):''}}</span>
        <span>{{period==='年'?'同比':'环比'}} {{change(stats.prior)}} <template v-if="period==='日'||period==='月'"> · 同比 {{change(stats.yearly)}}</template></span>
      </div>
    </article>
    <article>
      <div class="choices"><button v-for="p in periods" :key="p" :aria-pressed="period===p" @click="period=p">{{p}}</button></div>
      <div class="row date"><button aria-label="上一期" :disabled="!stats.canBack" @click="offset--"><ChevronLeft :size="18"/></button>
        <b>{{stats.label}}</b><button aria-label="下一期" :disabled="offset>=0" @click="offset++"><ChevronRight :size="18"/></button>
      </div>
      <div v-if="stats.detailDays" class="chart">
        <button v-for="(b,i) in stats.bars" :key="b.day" :aria-label="b.day+' '+fmt(b.value)+'度'" @click="focus=b.day">
          <i :class="{hot:focus?b.day===focus:period==='年'?stats.last?.startsWith(b.day.slice(0,7)):b.day===stats.last,empty:b.value===undefined}" :style="{height:Math.max(2,(b.value??0)*96/peak)+'px'}"></i>
          <small>{{period!=='月'||i%5===0?b.label:' '}}</small>
        </button>
      </div>
      <p v-if="!stats.detailDays">暂无逐日明细</p>
      <p v-else-if="point">{{period==='年'?point.day.slice(0,7):point.day}} · {{point.value===undefined?'暂无数据':fmt(point.value)+' 度'}}{{point.value!==undefined&&!point.complete?'（部分）':''}}</p>
      <p v-else-if="period==='日'">所选日及前 6 天 · 单位为度</p>
      <p v-else>{{period==='年'?'每月用量':stats.detailDays<stats.current.covered?'仅有 '+stats.detailDays+' 天明细':'每日用量'}} · {{stats.current.covered?'日均 '+fmt(stats.current.value!/stats.current.covered)+' 度':'等待数据'}} </p>
      <p v-if="stats.billPrior!==undefined || stats.billYearly!==undefined">电费环比 {{change(stats.billPrior)}} · 同比 {{change(stats.billYearly)}}</p>
    </article>
  </template>
  <article v-else>暂无电表数据</article>

  <h3>家庭预警 · 全部电表</h3>
  <article>
    <div v-for="a in low" :key="a.id" class="row warn"><b>{{a.shortName}}余额偏低</b>¥{{fmt(a.balance)}}</div>
    <details :open="!!alerts.length && alerts[0]!.date===account?.latestDay?.date">
      <summary><Bell :size="17"/>预警记录 <span>{{data?alerts.length+' 条':'—'}}</span></summary>
      <div v-for="(r,i) in alerts" :key="i" class="entry"><small>{{r.date}} · {{r.name}}</small>{{r.text}}</div>
      <p v-if="!alerts.length">{{data?'暂无预警':'未获取到记录'}}</p>
    </details>
    <details v-if="meter && account" :key="entity">
      <summary>提醒设置 · {{account.shortName}}<span>{{meter.enabled?'推送已开':'推送已关'}}</span></summary>
      <p>比前 14 天日均高出，且多用至少 1 度</p>
      <div class="choices"><button v-for="n in [50,100,150,200]" :key="n" :disabled="busy" :aria-pressed="(meter.limit??100)===n" @click="save({limit:n})">{{n}}%</button></div>
      <p>余额低于</p>
      <div class="choices"><button v-for="n in [10,20,50,100]" :key="n" :disabled="busy" :aria-pressed="(meter.minimum??50)===n" @click="save({minimum:n})">{{n}} 元</button></div>
      <div class="row">随手开推送<button class="toggle" role="switch" :aria-checked="!!meter.enabled" :disabled="busy" @click="save({enabled:!meter.enabled})">{{meter.enabled?'已开启':'已关闭'}}</button></div>
      <p v-if="meter.failure">{{meter.failure}} 推送失败</p>
    </details>
  </article>
  <h3>家电能耗</h3>
  <article v-for="w in washers" :key="w.id">
    <div class="row"><b><WashingMachine :size="18"/> {{w.name}}</b><span>本月已记录 {{w.count}} 次</span></div>
    <template v-if="w.count">
      <strong>{{fmt(w.water)}} 升 · {{fmt(w.power)}} 度</strong>
      <p>平均每次 {{fmt(w.water/w.count)}} 升 · {{fmt(w.power/w.count)}} 度</p>
    </template>
    <details v-if="w.rows.length"><summary>洗衣记录<span>{{w.rows.length}} 条</span></summary>
      <div v-for="r in w.rows" :key="r.at" class="entry"><small>{{r.at.slice(0,16).replace('T',' ')}} · {{r.count>1?r.count+' 次合计':'单次'}}</small>{{fmt(r.water)}} 升 · {{fmt(r.power)}} 度</div>
    </details>
    <p v-else>{{data?'等待洗衣机更新累计读数':'暂无记录'}}</p>
  </article>
  <article v-if="!washers.length">暂无可统计的洗衣机</article>
</section>
</template>

<style scoped>
.usage{max-width:620px;margin:auto;color:var(--ink-primary);font-size:14px;line-height:1.5;font-variant-numeric:tabular-nums}
header,.row,summary,.choices,button,b{display:flex;align-items:center;gap:6px}
header,.row{justify-content:space-between}
header{position:sticky;top:0;background:var(--bg-top);padding-top:env(safe-area-inset-top);height:calc(56px + env(safe-area-inset-top));z-index:2;margin-bottom:10px}
header b{font-size:17px;position:absolute;left:50%;transform:translateX(-50%)}
button,summary{background:none;border:0;color:inherit;font:inherit;cursor:pointer;min-height:40px;padding:0;justify-content:center}
header button,.date button{min-width:38px;color:var(--teal-800)}
@media(max-width:420px){.hero{padding:16px}.hero .row{flex-wrap:wrap}.chart small{font-size:9px}}
button:disabled{opacity:.32}
article{padding:16px;margin:12px 0;background:var(--surface-solid);border-radius:20px;box-shadow:var(--shadow-sm)}
.hero{background:linear-gradient(118deg,#144848,#1f6661);color:#fff;padding:20px;font-size:12px}
.hero span{opacity:.88}
.number{font-size:36px;line-height:1.8;font-weight:600}
.number small{font-size:14px}
.choices button,.toggle{flex:1;border-radius:14px;color:var(--ink-muted);background:var(--surface-soft);font-size:13px;padding:0 8px;overflow-wrap:anywhere}
.toggle{flex:none;padding:0 16px}
button[aria-pressed=true],.toggle[aria-checked=true]{color:white;background:#22645e}
.meters{overflow-x:auto}
.meters button{white-space:nowrap;max-width:100%}
.date{margin:8px 0}
.chart{display:flex;align-items:flex-end;height:124px}
.chart button{flex:1;min-width:0;flex-direction:column;height:100%;justify-content:flex-end}
.chart i{border-radius:5px;width:68%;max-width:22px;background:#80b8ae}
.chart .hot{background:#cf9848}
.chart .empty{background:var(--border-default)}
.chart small{font-size:10px;white-space:nowrap;color:var(--ink-muted)}
h3,p,.entry small,summary span{font-weight:500;font-size:12px;color:var(--ink-muted)}
h3{margin:20px 6px 0}
p{margin:10px 0}
article>p:last-child{margin-bottom:0}
summary{list-style:none;justify-content:flex-start}
summary::-webkit-details-marker{display:none}
summary span{margin-left:auto;white-space:nowrap}
summary::after{content:'›';font-size:21px;color:var(--ink-muted)}
details[open]>summary::after{transform:rotate(90deg)}
details+details,.entry{border-top:1px solid var(--border-subtle);margin-top:8px;padding-top:8px}
.entry small,strong{display:block;margin:6px 0}
strong{font-size:19px;margin-top:14px}
details .row{margin-top:14px}
.error{position:sticky;top:calc(56px + env(safe-area-inset-top));background:var(--surface-solid);padding:8px;border-radius:12px;z-index:1}
.warn{color:var(--teal-800);padding-bottom:8px}
</style>
