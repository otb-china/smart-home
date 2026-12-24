<script setup lang="ts">
import {computed} from 'vue'
import {ArrowLeft,ChevronRight,Power} from 'lucide-vue-next'
import OverviewCard from './OverviewCard.vue'
import {SWITCHES_CARD_ID,type Size} from './cardLayout'
import {busy,notice,status,setWallGroupPower,toggle,type Rocker} from './home'

type Wall={id:string,name:string,room:string,roomKey:string,rockers:Rocker[]}
const props=defineProps<{
  cards:Wall[]
  rooms:Map<string,string>
  detailOpen:boolean
  cardSize:Size
  cardEditing:boolean
  cardSelected:boolean
}>()
const emit=defineEmits<{
  detail:[id:string]
  edit:[]
  select:[]
  resize:[]
  drag:[event:PointerEvent,resize:boolean,el:HTMLElement]
}>()
const opened=defineModel<boolean>('opened',{required:true})
const locked=computed(()=>!!busy.value || status.value!=='已连接')
function describe(key:Rocker){
  if(key.rocker?.mode==='无线开关') return '已转无线'
  if(!key.toggle) return ['on','off'].includes(key.value)?'模式未知':key.display
  return key.display
}
function group(cards:Wall[],id:string,name:string){
  const keys=cards.flatMap(c=>c.rockers).filter(k=>k.rocker?.mode!=='无线开关')
  const available=keys.filter(k=>k.toggle)
  const on=available.filter(k=>k.value==='on').length
  const unknown=keys.length-available.length
  const summary=status.value!=='已连接'?status.value:[
    on?on+' 个按键开启':available.length?(unknown?'可控按键已关闭':'全部关闭'):keys.length?'':'全部为无线按键',
    unknown?unknown+' 个状态未知':''
  ].filter(Boolean).join(' · ')
  const names=[...props.rooms.values()]
  const suffix=name.replace(/^\S+\s+/,'')
  const label=names.some(n=>n!==name && (n===suffix || n.endsWith(' '+suffix)))?name:suffix
  return {id,name,label,cards,summary,active:on>0,disabled:locked.value || !available.length}
}
const all=computed(()=>group(props.cards,'','全屋'))
const groups=computed(()=>{
  const map=new Map<string,Wall[]>()
  for(const card of props.cards){
    const list=map.get(card.roomKey) ?? []
    list.push(card)
    map.set(card.roomKey,list)
  }
  return Array.from(map,([id,list])=>group(list,id,props.rooms.get(id) ?? list[0]!.room))
})
function power(id:string){
  const g=id?groups.value.find(g=>g.id===id):all.value
  if(!g || g.disabled || props.cardEditing) return
  void setWallGroupPower(g.cards.map(c=>c.id),g.active?'off':'on')
}
</script>
<template>
  <OverviewCard :id="SWITCHES_CARD_ID" title="开关" switches :active="all.active"
    :summary="all.summary" :disabled="all.disabled" :groups="groups"
    :card-size="cardSize" :card-editing="cardEditing" :card-selected="cardSelected"
    @open="opened=true" @power="power" @edit="emit('edit')" @select="emit('select')"
    @resize="emit('resize')" @drag="(event,resize,el)=>emit('drag',event,resize,el)"/>
  <Teleport to="body">
    <section v-if="opened" :inert="detailOpen" class="switch-panel device-sheet-mask" role="dialog" aria-modal="true" aria-label="全屋开关">
      <header>
        <button aria-label="返回首页" @click="opened=false"><ArrowLeft/></button>
        <div><b>开关</b><small>{{all.summary}}</small></div>
        <button class="power" :class="{on:all.active}" :disabled="all.disabled"
          :aria-label="all.active?'关闭全屋开关':'开启全屋开关'" @click="power('')"><Power :size="21"/></button>
      </header>
      <p v-if="notice" role="status">{{notice}}</p>
      <article v-for="g in groups" :key="g.id">
        <div class="room">
          <div><b>{{g.label}}</b><small>{{g.summary}}</small></div>
          <button class="power" :class="{on:g.active}" :disabled="g.disabled"
            :aria-label="(g.active?'关闭':'开启')+g.name+'开关'" @click="power(g.id)"><Power :size="19"/></button>
        </div>
        <div v-for="card in g.cards" :key="card.id" class="switch">
          <button class="name" @click="emit('detail',card.id)">{{card.name}}<ChevronRight :size="18"/></button>
          <div class="keys">
            <button v-for="k in card.rockers" :key="k.id" :disabled="locked || !k.toggle"
              :class="{on:k.toggle && k.value==='on'}" :aria-pressed="k.toggle && k.value==='on'" @click="toggle(k.id)">
              <Power :size="18"/>{{k.rocker!.label}}<small>{{describe(k)}}</small>
            </button>
          </div>
        </div>
      </article>
    </section>
  </Teleport>
</template>
<style scoped>
.switch-panel{position:fixed;inset:0;z-index:15;overflow:auto;overscroll-behavior:contain;background:#f2f3f5;color:#191d23;padding:0 max(15px,calc((100% - 540px)/2)) calc(32px + env(safe-area-inset-bottom))}
header,.room,.name,.keys{display:flex;align-items:center;justify-content:space-between;gap:10px}
header{position:sticky;top:0;background:#f2f3f5;text-align:center;padding:calc(10px + env(safe-area-inset-top)) 0 10px;font-size:18px}
header button,.power{display:grid;place-items:center;width:42px;height:42px;border-radius:50%}
.power,.keys button{background:#e1e8ed;color:#263444}
small{display:block;font-size:12px;color:#737b84;margin-top:3px}
.room{padding:18px 4px 10px}
.switch,p{background:white;border-radius:18px;padding:14px;margin-bottom:8px}
.name{width:100%;font-size:15px;font-weight:600;padding-bottom:14px}
.keys button{flex:1;min-width:0;border-radius:16px;padding:12px 2px;font-size:14px}
.keys svg{vertical-align:middle;margin-right:5px}
.keys .on,.power.on{background:#458bec;color:white}
.on small{color:white}
</style>
