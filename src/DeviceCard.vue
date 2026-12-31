<script setup lang="ts">
import {computed,onBeforeUnmount,type Component} from 'vue'
import {Check,ChevronsUpDown,ChevronRight,Power,Lightbulb,Fan,Sun} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {
  busy, status, statesLoaded, toggle, setPlugPower, runVacuum,
  controlClimate, controlWaterHeater, controlFan, controlHumidifier, controlMedia,
  type Rocker, type ApplianceType, type ClimateItem, type WaterHeaterItem,
  type FanItem, type HumidifierItem, type MediaItem, type LightItem, type VacuumItem
} from './home'
import type {Size} from './cardLayout'

export interface DeviceCardData {
  id:string
  name:string
  room:string
  brand:string
  isPlug?:boolean
  isLock?:boolean
  isGateway?:boolean
  isGasGuard?:boolean
  isPrinter?:boolean
  isBathHeater?:boolean
  isVacuum?:boolean
  isWirelessSwitch?:boolean
  isAppliance?:boolean
  applianceType?:ApplianceType | null
  plug?:{id:string,toggle:boolean,value:string,display:string}
  plugOutlets?:{id:string,toggle:boolean,value:string,display:string}[]
  plugStatus?:string
  linkedPlug?:{on:boolean,off:boolean,disabled:boolean,label:string,run:()=>void}
  presence?:string
  rockers:Rocker[]
  active:boolean
  icon:Component
  glyph:DeviceGlyphKind
  highlights:string[]
  items:{
    id:string
    name:string
    value:string
    display:string
    toggle:boolean
    priority?:number
    choices:string[]
    powerBusy:boolean
    light?:LightItem['light'] | null
    climate?:ClimateItem['climate'] | null
    waterHeater?:WaterHeaterItem['waterHeater'] | null
    fan?:FanItem['fan'] | null
    humidifier?:HumidifierItem['humidifier'] | null
    media?:MediaItem['media'] | null
    vacuum?:VacuumItem['vacuum'] | null
  }[]
}

const props=defineProps<{
  card:DeviceCardData
  size:Size
  editing:boolean
  selected:boolean
}>()

const emit=defineEmits<{
  open:[]
  edit:[]
  select:[]
  resize:[]
  drag:[event:PointerEvent,resize:boolean,el:HTMLElement]
}>()

let hold:number|undefined
let held=false
let origin:[number,number]=[0,0]

function cancelHold(){ window.clearTimeout(hold) }

function start(event:PointerEvent){
  if(!event.isPrimary || event.button!==0){ cancelHold(); return }
  held=false
  const el=event.currentTarget as HTMLElement
  origin=[event.clientX,event.clientY]
  if(props.editing){
    emit('drag',event,!!(event.target as Element).closest('.handle'),el)
    return
  }
  if((event.target as Element).closest('.card-power-btn,.bh-quick-keys')) return
  el.setPointerCapture(event.pointerId)
  cancelHold()
  hold=window.setTimeout(()=>{
    held=true
    emit('edit')
    emit('drag',event,false,el)
  },500)
}

function moving(event:PointerEvent){
  if(event.buttons && Math.hypot(event.clientX-origin[0],event.clientY-origin[1])>8){
    cancelHold()
    held=true
  }
}

function activate(){
  if(held){ held=false; return }
  if(props.editing) emit('select')
  else emit('open')
}

onBeforeUnmount(cancelHold)

const syncingStates=computed(()=>!statesLoaded.value && (status.value==='连接中' || status.value==='重连中' || status.value==='已连接'))

const primaryState=computed(()=>{
  if(syncingStates.value) return '同步中…'
  if(props.card.linkedPlug?.off) return '已断电'
  if(props.card.plugStatus) return props.card.plugStatus
  if(props.card.presence) return props.card.presence
  if(cardPower.value) return cardPower.value.on ? '已开启' : '已关闭'
  const toggleItem=props.card.items.find(i=>i.toggle)
  if(toggleItem) return toggleItem.display
  const first=props.card.items[0]?.display
  if(first && props.card.items.length>1 && (first==='是' || first==='否')) return ''
  return first || ''
})

const shortSummary=computed(()=>{
  if(syncingStates.value) return '同步中…'
  if(props.card.highlights.length) return props.card.highlights[0]!
  return primaryState.value || props.card.brand
})

const compactSubtitle=computed(()=>{
  if(props.card.isVacuum){
    if(syncingStates.value) return '同步中…'
    const st=props.card.highlights[0] || primaryState.value || props.card.room
    const batRaw=props.card.highlights.find(h=>h.startsWith('电量 '))?.slice(3)
      ?? props.card.items.find(i=>i.id.startsWith('sensor.') && /电池|电量|battery/i.test(i.id+' '+i.name) && !['unknown','unavailable'].includes(i.value))?.display
    return batRaw ? `${st} · ${batRaw}` : `${props.card.room} · ${st}`
  }
  return `${props.card.room} · ${shortSummary.value}`
})

const squareBadge=computed(()=>{
  if(syncingStates.value) return null
  if(props.card.active) return {text:props.card.presence || props.card.highlights[0] || '运行中', on:true}
  if(props.card.highlights.length) return {text:props.card.highlights[0]!, on:false}
  if(primaryState.value && primaryState.value.length<=6) return {text:primaryState.value, on:false}
  return null
})

interface QuickPower {
  on:boolean
  disabled:boolean
  label?:string
  run:()=>void
}

const bathActions=computed(()=>{
  if(!props.card.isBathHeater) return []
  const cli=props.card.items.find(i=>!!i.climate)
  const mainLight=props.card.items.find(i=>!!i.light) ??
    props.card.items.find(i=>(i.id.startsWith('light.') || i.id.startsWith('switch.')) && i.toggle && /(^灯$|照明|主灯)/.test(i.name))
  const list:{key:string,icon:'light'|'vent'|'heat',shortLabel:string,label:string,on:boolean,disabled:boolean,run:()=>void}[]=[]

  if(mainLight){
    const on=mainLight.value==='on'
    list.push({
      key:'light',
      icon:'light',
      shortLabel:'照明',
      label:(on?'关闭':'开启')+props.card.name+'灯光',
      on,
      disabled:!mainLight.toggle || mainLight.powerBusy,
      run:()=>{ void toggle(mainLight.id) }
    })
  }

  if(cli?.climate){
    const c=cli.climate
    const cliOn=!['off','unavailable','unknown'].includes(c.hvacMode)
    const turnOff=()=>{
      if(c.hvacModes.includes('off')) void controlClimate(cli.id,'hvac_mode','off')
      else if(c.canTurnOff) void controlClimate(cli.id,'turn_off')
    }
    const ventPreset=c.presetModes.find(p=>/换气/.test(p))
    const ventMode=c.hvacModes.includes('fan_only') ? 'fan_only' : c.hvacModes.includes('dry') ? 'dry' : ''
    if(ventPreset){
      const on=cliOn && c.presetMode===ventPreset
      list.push({
        key:'vent',
        icon:'vent',
        shortLabel:'换气',
        label:(on?'关闭':'开启')+props.card.name+'换气',
        on,
        disabled:cli.value==='unavailable',
        run:()=>{ if(on) turnOff(); else void controlClimate(cli.id,'preset_mode',ventPreset) }
      })
    } else if(ventMode){
      const on=c.hvacMode===ventMode
      list.push({
        key:'vent',
        icon:'vent',
        shortLabel:ventMode==='fan_only'?'换气':'干燥',
        label:(on?'关闭':'开启')+props.card.name+(ventMode==='fan_only'?'换气':'干燥'),
        on,
        disabled:cli.value==='unavailable',
        run:()=>{ if(on) turnOff(); else void controlClimate(cli.id,'hvac_mode',ventMode) }
      })
    }
    const heatPreset=c.presetModes.find(p=>/恒温暖|暖风|制热/.test(p))
    const heatMode=c.hvacModes.includes('heat') ? 'heat' : c.hvacModes.includes('auto') ? 'auto' : c.hvacModes.includes('heat_cool') ? 'heat_cool' : ''
    if(heatPreset){
      const on=cliOn && c.presetMode===heatPreset
      list.push({
        key:'heat',
        icon:'heat',
        shortLabel:'暖风',
        label:(on?'关闭':'开启')+props.card.name+'暖风',
        on,
        disabled:cli.value==='unavailable',
        run:()=>{ if(on) turnOff(); else void controlClimate(cli.id,'preset_mode',heatPreset) }
      })
    } else if(heatMode){
      const on=c.hvacMode===heatMode
      list.push({
        key:'heat',
        icon:'heat',
        shortLabel:'暖风',
        label:(on?'关闭':'开启')+props.card.name+'暖风',
        on,
        disabled:cli.value==='unavailable',
        run:()=>{ if(on) turnOff(); else void controlClimate(cli.id,'hvac_mode',heatMode) }
      })
    }
  }
  return list
})

const cardPower=computed<QuickPower | null>(()=>{
  const c=props.card
  if(c.isPrinter) return c.linkedPlug ?? null
  if(c.isLock || c.isGateway || c.isGasGuard || c.isBathHeater || c.rockers.length || c.isWirelessSwitch || c.presence) return null
  if(c.applianceType==='fridge' || c.applianceType==='cover') return c.linkedPlug ?? null

  if(c.isVacuum){
    const vac=c.items.find(i=>!!i.vacuum)
    if(!vac?.vacuum) return null
    const cap=vac.vacuum
    const active=vac.value==='cleaning' || vac.value==='returning'
    const canStop=vac.value==='returning' ? cap.stop : (cap.returnHome || cap.stop || cap.pause)
    const canAct=active ? canStop : cap.start
    if(!canAct) return null
    return {
      on:active,
      disabled:vac.value==='unavailable',
      label:active
        ? (vac.value==='returning' ? `停止${c.name}` : `结束${c.name}清扫并返回`)
        : `启动${c.name}清扫`,
      run:()=>{
        if(!active) void runVacuum(vac.id, 'start')
        else if(vac.value==='returning') void runVacuum(vac.id, 'stop')
        else if(cap.returnHome) void runVacuum(vac.id, 'stop_and_return')
        else if(cap.stop) void runVacuum(vac.id, 'stop')
        else void runVacuum(vac.id, 'pause')
      }
    }
  }

  if(c.isPlug && (c.plug || (c.plugOutlets?.length ?? 0) > 1)){
    const outlets=c.plugOutlets ?? []
    if(outlets.length>1){
      const on=outlets.some(o=>o.value==='on')
      const anyToggle=outlets.some(o=>o.toggle && o.value!=='unavailable')
      return {
        on,
        disabled:!anyToggle,
        run:()=>{ void setPlugPower([c.id], on ? 'off' : 'on') }
      }
    }
    const on=c.plug!.value==='on'
    return {
      on,
      disabled:!c.plug!.toggle || c.plug!.value==='unavailable',
      run:()=>{ void setPlugPower([c.id], on ? 'off' : 'on') }
    }
  }

  const hum=c.items.find(i=>!!i.humidifier)
  if(hum?.humidifier){
    const drying=c.items.some(i=>i.id.startsWith('sensor.') && /(风干.*剩余|风干.*时间)/.test(i.name) && Number.parseFloat(i.value)>0)
    const on=hum.humidifier.on
    return {
      on: on || drying,
      disabled:hum.value==='unavailable',
      run:()=>{ void controlHumidifier(hum.id, (on || drying) ? 'turn_off' : 'turn_on') }
    }
  }

  const fan=c.items.find(i=>!!i.fan)
  if(fan?.fan){
    const on=fan.fan.on
    return {
      on,
      disabled:fan.value==='unavailable',
      run:()=>{ void controlFan(fan.id, on ? 'turn_off' : 'turn_on') }
    }
  }

  const cli=c.items.find(i=>!!i.climate)
  if(cli?.climate){
    const info=cli.climate
    const on=!['off','unavailable','unknown'].includes(info.hvacMode)
    const fallbackOnMode=info.hvacModes.find(m=>m!=='off')
    const canAct=on ? (info.canTurnOff || info.hvacModes.includes('off')) : (info.canTurnOn || !!fallbackOnMode)
    if(canAct){
      return {
        on,
        disabled:cli.value==='unavailable',
        run:()=>{
          if(on){
            void (info.canTurnOff ? controlClimate(cli.id,'turn_off') : controlClimate(cli.id,'hvac_mode','off'))
          } else {
            void (info.canTurnOn ? controlClimate(cli.id,'turn_on') : controlClimate(cli.id,'hvac_mode',fallbackOnMode!))
          }
        }
      }
    }
  }

  const wh=c.items.find(i=>!!i.waterHeater)
  if(wh?.waterHeater?.canPower){
    const on=!['off','unavailable','unknown'].includes(wh.waterHeater.mode)
    return {
      on,
      disabled:wh.value==='unavailable',
      run:()=>{ void controlWaterHeater(wh.id, on ? 'turn_off' : 'turn_on') }
    }
  }

  const mp=c.items.find(i=>!!i.media)
  if(mp?.media && (mp.media.canTurnOn || mp.media.canTurnOff)){
    const on=!['off','standby','unavailable','unknown'].includes(mp.media.state)
    const canAct=on ? mp.media.canTurnOff : mp.media.canTurnOn
    return {
      on,
      disabled:!canAct || mp.value==='unavailable',
      run:()=>{ void controlMedia(mp.id, on ? 'turn_off' : 'turn_on') }
    }
  }

  if(c.isAppliance){
    const sw=c.items.find(i=>i.id.startsWith('switch.') && i.toggle && (i.priority ?? 0)>=5)
    if(sw){
      const on=sw.value==='on'
      return {
        on,
        disabled:sw.value==='unavailable',
        run:()=>{ void toggle(sw.id) }
      }
    }
  }

  return c.linkedPlug ?? null
})

const hasCardPower=computed(()=>!!cardPower.value)
const isCardOn=computed(()=>cardPower.value ? cardPower.value.on : props.card.active)
const isLockedSafe=computed(()=>props.card.glyph==='lock' && /已上锁|安全/.test(shortSummary.value))

function triggerCardPower(){
  const p=cardPower.value
  if(!p || p.disabled || props.editing || !!busy.value || status.value!=='已连接') return
  p.run()
}

function splitChip(text:string){
  const idx=text.indexOf(' ')
  if(idx<0) return {label:'',value:text}
  return {label:text.slice(0,idx),value:text.slice(idx+1)}
}
</script>

<template>
  <div
    class="dcard"
    :class="[size,{active:isCardOn,editing,selected,'has-power':hasCardPower}]"
    :data-card="card.id"
    role="button"
    tabindex="0"
    :aria-label="editing ? '选择'+card.name : '查看'+card.name"
    @pointerdown="start"
    @pointermove="moving"
    @pointercancel="cancelHold"
    @pointerup="cancelHold"
    @touchmove="held && editing && selected && $event.cancelable && $event.preventDefault()"
    @contextmenu.prevent
    @click="activate"
    @keydown.enter.exact.prevent="activate"
    @keydown.space.prevent="activate"
    @keydown.enter.shift.prevent.stop="emit('edit')"
  >
    <template v-if="card.rockers.length">
      <span class="plate" aria-hidden="true">
        <span v-for="key in card.rockers" :key="key.id" class="plate-key" :class="{on:key.value==='on'}"><i/></span>
      </span>
      <div class="title-block switch-title"><b>{{card.name}}</b><small>{{card.room}}</small></div>
      <div v-if="size!=='mini'" class="keys" :class="{locked:editing}" @pointerdown.stop @click.stop @keydown.stop>
        <button v-for="key in card.rockers" :key="key.id" :class="{on:key.value==='on', wireless:key.rocker?.mode==='无线开关'}"
          :aria-pressed="key.value==='on'" :aria-label="card.room+card.name+(key.rocker!.title || key.rocker!.label)+' '+key.display"
          :title="(key.rocker!.title ? key.rocker!.title+'（'+key.rocker!.label+'）' : key.rocker!.label)+' · '+(key.rocker!.mode || '模式未知')"
          :disabled="editing || !key.toggle || !!busy || status!=='已连接'" @click.stop="toggle(key.id)">
          <Power :size="size==='wide' || card.rockers.length===1 ? 14 : (card.rockers.length>=3 ? 15 : 17)" :stroke-width="2.2" class="key-ico"/>
          <span v-if="size==='wide' || card.rockers.length===1" class="key-name">{{key.rocker!.title || key.rocker!.label}}</span>
        </button>
      </div>
    </template>
    <template v-else-if="card.isBathHeater">
      <span class="glyph-box bathheater" :class="{active:card.active}" aria-hidden="true">
        <DeviceGlyph kind="bathheater" :active="card.active"/>
      </span>
      <div class="title-block switch-title">
        <b>{{card.name}}</b>
        <small>{{card.room}}<template v-if="shortSummary && shortSummary!==card.brand"> · {{shortSummary}}</template></small>
      </div>
      <div v-if="size!=='mini' && bathActions.length" class="keys bh-quick-keys" :class="{locked:editing}" @pointerdown.stop @click.stop @keydown.stop>
        <button
          v-for="act in bathActions"
          :key="act.key"
          type="button"
          :class="[act.icon, {on:act.on}]"
          :aria-pressed="act.on"
          :aria-label="act.label"
          :disabled="editing || act.disabled || !!busy || status!=='已连接'"
          @click.stop="act.run()"
        >
          <Lightbulb v-if="act.icon==='light'" :size="size==='wide'?14:16" :fill="act.on?'currentColor':'none'" :stroke-width="2" class="key-ico"/>
          <Fan v-else-if="act.icon==='vent'" :size="size==='wide'?14:16" :stroke-width="2" class="key-ico"/>
          <Sun v-else :size="size==='wide'?14:16" :stroke-width="2" class="key-ico"/>
          <span v-if="size==='wide'" class="key-name">{{act.shortLabel}}</span>
        </button>
      </div>
    </template>
    <template v-else>
    <span class="glyph-box" :class="[card.glyph, {active:isCardOn}]" aria-hidden="true">
      <DeviceGlyph :kind="card.glyph" :active="isCardOn"/>
    </span>

    <div class="title-block">
      <b>{{card.name}}</b>
      <small v-if="size==='wide'">{{card.room}} · {{card.brand}}</small>
      <small v-else :class="{guarded:isLockedSafe}">{{compactSubtitle}}</small>
    </div>

    </template>
    <button
      v-if="editing"
      class="tick"
      :aria-label="'选择'+card.name"
      :aria-pressed="selected"
      @click.stop="activate"
    >
      <Check v-if="selected" :size="13" :stroke-width="3"/>
    </button>
    <button
      v-else-if="cardPower"
      type="button"
      class="card-power-btn"
      :class="{on:cardPower.on}"
      :disabled="cardPower.disabled || !!busy || status!=='已连接'"
      :aria-label="cardPower.label || ((cardPower.on?'关闭':'开启')+card.room+card.name)"
      :aria-pressed="cardPower.on"
      @pointerdown.stop
      @keydown.stop
      @click.stop="triggerCardPower"
    >
      <Power :size="size==='mini'?15:18" :stroke-width="2.1"/>
    </button>
    <template v-else-if="!card.rockers.length && !card.isBathHeater && size==='square'">
      <span v-if="squareBadge" class="status-badge" :class="{on:squareBadge.on}">{{squareBadge.text}}</span>
    </template>
    <span v-else-if="!card.rockers.length && !card.isBathHeater && size==='wide' && card.active" class="active-dot" aria-hidden="true"></span>
    <span v-else-if="!card.rockers.length && !card.isBathHeater && size==='wide'" class="wide-chevron" aria-hidden="true">
      <ChevronRight :size="16" :stroke-width="2"/>
    </span>

    <!-- Wide card bottom bar -->
    <div v-if="!card.rockers.length && !card.isBathHeater && size==='wide'" class="wide-foot">
      <div v-if="card.highlights.length" class="chips">
        <span v-for="(hl, idx) in card.highlights" :key="hl" class="chip" :class="{primary: isCardOn && idx===0}">
          <template v-if="splitChip(hl).label">
            <em>{{splitChip(hl).label}}</em>
            <strong>{{splitChip(hl).value}}</strong>
          </template>
          <strong v-else>{{hl}}</strong>
        </span>
      </div>
      <div v-else class="state-row">
        <span v-if="primaryState" class="state-pill" :class="{on:isCardOn}">{{primaryState}}</span>
        <span class="item-count">{{card.brand}}</span>
      </div>
    </div>

    <button
      v-if="editing"
      class="handle"
      :aria-label="'调整'+card.name+'大小'"
      @click.stop="emit('resize')"
    >
      <ChevronsUpDown :size="13" :stroke-width="2.6"/>
    </button>
  </div>
</template>

<style scoped>
.dcard {
  position: relative;
  min-width: 0;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  color: var(--ink-primary);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: pan-y;
  cursor: pointer;
  transition: box-shadow 200ms ease, background-color 200ms ease;
}

.dcard.active {
  background: #ffffff;
  box-shadow: inset 0 0 0 1px rgba(25, 94, 90, 0.08), var(--shadow-sm);
}

.dcard.editing.selected {
  touch-action: none;
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 4px 16px rgba(25, 110, 102, 0.14);
}

.dcard button {
  padding: 0;
  background: transparent;
  color: inherit;
}

.dcard button:active:not(:disabled) {
  transform: none;
}

.glyph-box {
  position: absolute;
  top: 16px;
  left: 14px;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 3px;
  border-radius: 12px;
  background: linear-gradient(145deg, #f0f5f6, #e4edf0);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.85);
  transition: transform 180ms ease, background 200ms ease;
}

.glyph-box.lock {
  background: linear-gradient(145deg, #eaf2f4, #dce8ec);
}

.glyph-box.vacuum,
.glyph-box.climate,
.glyph-box.fan,
.glyph-box.purifier,
.glyph-box.cover,
.glyph-box.gateway,
.glyph-box.gas {
  background: linear-gradient(145deg, #ecf5f3, #def0ec);
}

.glyph-box.gas.active {
  background: linear-gradient(145deg, #fde8e6, #fad4d0);
  box-shadow: 0 3px 10px rgba(220, 76, 62, 0.18);
}

.glyph-box.kettle,
.glyph-box.cooker,
.glyph-box.air_fryer,
.glyph-box.dryer,
.glyph-box.water_heater,
.glyph-box.bathheater,
.glyph-box.hood {
  background: linear-gradient(145deg, #fbf4e6, #f4e6cc);
}

.glyph-box.fridge,
.glyph-box.washer,
.glyph-box.humidifier {
  background: linear-gradient(145deg, #ecf4fa, #ddebf6);
}

.glyph-box.active {
  background: linear-gradient(145deg, #d4f4eb, #bae8dc);
  box-shadow: 0 3px 10px rgba(25, 134, 120, 0.14);
}

.title-block {
  position: absolute;
  left: 64px;
  top: 17px;
  right: 44px;
  min-width: 0;
  overflow: hidden;
}

.title-block b,
.title-block small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title-block b {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--ink-primary);
}

.title-block small {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.35;
  color: var(--ink-muted);
}

.title-block small.guarded {
  color: var(--ok-text);
  font-weight: 500;
}

/* Square layout: icon top-left, badge top-right, title bottom */
.square .title-block {
  left: 14px;
  top: auto;
  bottom: 14px;
  right: 14px;
}

/* Mini layout: single compact row */
.mini .glyph-box {
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 34px;
  height: 34px;
  border-radius: 10px;
}

.mini .title-block {
  left: 52px;
  right: 12px;
  top: 50%;
  transform: translateY(-50%);
}

.mini.editing .title-block {
  right: 38px;
}

.mini.has-power:not(.editing) .title-block {
  right: 50px;
}

.wide.has-power:not(.editing) .title-block {
  right: 60px;
}

.dcard .card-power-btn {
  position: absolute;
  top: 17px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  transition: transform 140ms var(--ease-out), background-color 180ms ease, color 180ms ease, box-shadow 180ms ease;
}

.dcard.square .card-power-btn {
  width: 38px;
  height: 38px;
}

.dcard.mini .card-power-btn {
  top: 50%;
  right: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
}

.dcard .card-power-btn:active:not(:disabled) {
  transform: scale(0.91);
}

.dcard.mini .card-power-btn:active:not(:disabled) {
  transform: translateY(-50%) scale(0.91);
}

.mini .title-block b {
  font-size: 13.5px;
}

/* Top-right status indicators */
.status-badge {
  position: absolute;
  top: 18px;
  right: 14px;
  max-width: calc(100% - 76px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  line-height: 1.3;
  background: var(--surface-soft);
  color: var(--ink-secondary);
}

.status-badge.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.active-dot {
  position: absolute;
  top: 32px;
  right: 18px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--teal-500);
  box-shadow: 0 0 0 3px rgba(29, 161, 139, 0.2);
  animation: dot-pulse 2.2s ease-in-out infinite;
}

@keyframes dot-pulse {
  0%, 100% { box-shadow: 0 0 0 3px rgba(29, 161, 139, 0.22); }
  50% { box-shadow: 0 0 0 6px rgba(29, 161, 139, 0.06); }
}

.wide-chevron {
  position: absolute;
  top: 21px;
  right: 14px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: rgba(235, 240, 241, 0.72);
  color: var(--ink-muted);
}

/* Wide bottom highlights / state */
.wide-foot {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 14px;
  overflow: hidden;
}

.chips {
  display: flex;
  align-items: center;
  padding: 6px 4px;
  border-radius: 12px;
  background: #f5f7f7;
  overflow-x: auto;
  scrollbar-width: none;
}

.dcard.active .chips {
  background: #f2f6f6;
}

.chips::-webkit-scrollbar {
  display: none;
}

.chip {
  position: relative;
  flex: 1 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 2px 10px;
  font-size: 12.5px;
  line-height: 1.35;
  white-space: nowrap;
}

.chip + .chip::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 12px;
  background: rgba(20, 56, 60, 0.09);
}

.chip.primary strong {
  color: var(--teal-700);
}

.chip em {
  font-style: normal;
  color: var(--ink-muted);
}

.chip strong {
  font-weight: 600;
  color: var(--ink-primary);
}

.state-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.state-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 9px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 600;
  max-width: 72%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.state-pill.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.item-count {
  font-size: 12px;
  color: var(--ink-muted);
  white-space: nowrap;
}

/* Editing tick & resize handle */
.tick {
  position: absolute;
  top: 13px;
  right: 13px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #eceef0;
}

.mini .tick {
  top: 0;
  bottom: 0;
  margin: auto 0;
  right: 10px;
}

.selected .tick {
  background: var(--teal-600);
  color: #ffffff;
}

.handle {
  position: absolute;
  right: -2px;
  bottom: -2px;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #ffffff;
  border: 1px solid rgba(20, 56, 60, 0.12);
  color: var(--teal-600);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
  touch-action: none;
  cursor: nwse-resize;
  transform: rotate(45deg);
}

.dcard .handle:active:not(:disabled) {
  transform: rotate(45deg);
}
/* Wall Switch DeviceCard styling */
.plate {
  position: absolute;
  left: 14px;
  top: 14px;
  width: 38px;
  height: 38px;
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: #e7eaee;
  box-shadow: inset 0 1px 1px rgba(0, 0, 0, 0.05);
}

.plate-key {
  flex: 1;
  display: flex;
  justify-content: center;
  padding-top: 5px;
  border-radius: 5px;
  background: linear-gradient(180deg, #ffffff 0%, #f3f5f7 100%);
  box-shadow: 0 1px 1.5px rgba(0, 0, 0, 0.08);
}

.plate-key i {
  display: block;
  width: 5px;
  height: 2px;
  border-radius: 2px;
  background: #d0d5dc;
  transition: background-color 180ms ease;
}

.plate-key.on i {
  background: var(--teal-600);
}

.square .switch-title {
  top: 15px;
  bottom: auto;
  left: 60px;
  right: 12px;
}

.square.editing .switch-title {
  right: 36px;
}

.mini .plate {
  top: 50%;
  left: 10px;
  transform: translateY(-50%);
  width: 32px;
  height: 32px;
  border-radius: 8px;
  padding: 2.5px;
}

.keys {
  position: absolute;
  inset: auto 12px 12px;
  display: flex;
  gap: 8px;
}

.keys.locked {
  pointer-events: none;
}

.keys button {
  flex: 1;
  min-width: 0;
  height: 40px;
  padding: 0 8px;
  border-radius: 999px;
  background: #eef1f4;
  color: #364150;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  transition: transform 140ms var(--ease-out), background-color 180ms ease, color 180ms ease;
}

.key-ico {
  flex: none;
}

.key-name {
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.keys button:active:not(:disabled) {
  transform: scale(0.93);
}

.keys button.on {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.bh-quick-keys button.light.on {
  background: linear-gradient(135deg, #e59d28, #f0b84b);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(229, 157, 40, 0.26);
}

.bh-quick-keys button.vent.on {
  background: linear-gradient(135deg, #178e79, #22ae95);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(23, 142, 121, 0.24);
}

.bh-quick-keys button.heat.on {
  background: linear-gradient(135deg, #ea8439, #f4a154);
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(234, 132, 57, 0.26);
}

.keys button.wireless {
  background: #f3f5f7;
  color: #9aa3ae;
}

.square .keys {
  gap: 6px;
  inset-inline: 10px;
}

.square .keys button {
  height: 36px;
}

@media (max-width: 385px) {
  .dcard {
    border-radius: 18px;
  }

  .glyph-box {
    top: 13px;
    left: 12px;
    width: 36px;
    height: 36px;
    border-radius: 11px;
  }

  .title-block {
    left: 56px;
    top: 14px;
    right: 42px;
  }

  .title-block b {
    font-size: 14px;
  }

  .title-block small {
    font-size: 11.5px;
  }

  .square .title-block {
    top: auto;
    left: 12px;
    right: 12px;
    bottom: 12px;
  }

  .mini .glyph-box {
    top: 50%;
    left: 10px;
    width: 32px;
    height: 32px;
  }

  .mini .title-block {
    left: 48px;
    top: 50%;
  }

  .mini .title-block b {
    font-size: 13px;
  }

  .dcard .card-power-btn,
  .dcard.square .card-power-btn {
    top: 13px;
    right: 12px;
    width: 36px;
    height: 36px;
  }

  .dcard.mini .card-power-btn {
    top: 50%;
    right: 10px;
    width: 30px;
    height: 30px;
  }

  .wide-foot {
    left: 12px;
    right: 12px;
    bottom: 11px;
  }
}
</style>
