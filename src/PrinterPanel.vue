<script setup lang="ts">
import {computed, ref, watch, onUnmounted} from 'vue'
import {status, type cards, signPath, haCallHaService, notice, printCacheFor, resolvePrintCover, haSendWsMessage} from './home'
import type {DeviceGlyphKind} from './deviceGlyph'
import {extractPrinterInfo} from './capabilities'
import {Lightbulb, Camera, Box} from 'lucide-vue-next'
import {printerMediaPath, cachedPrintCovers, type PrintCover} from './printer'
import PrinterCamera from './PrinterCamera.vue'
import DeviceSheetShell from './cap/DeviceSheetShell.vue'
import CapJobProgress from './cap/CapJobProgress.vue'
import AllEntitiesDrawer from './cap/AllEntitiesDrawer.vue'

type Card = (typeof cards.value)[number] & {glyph: DeviceGlyphKind}
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const info = computed(() => extractPrinterInfo(props.card, online.value))

const amsGroups = computed(() => info.value.accessories.filter(g => g.slots.length > 1 || !!g.envText))
const singleSpools = computed(() => info.value.accessories.filter(g => g.slots.length === 1 && !g.envText))
const lamp = computed(() => props.card.items.find(i => i.printerPart === 'lamp'))
const pending = ref(false)
async function switchLamp() {
  const item = lamp.value
  if (!online.value || pending.value || !item || !['on','off'].includes(item.value)) return
  pending.value = true
  try {
    await haCallHaService('light',item.value === 'on' ? 'turn_off' : 'turn_on',{}, {entity_id:item.id})
    for (let n=0; n<24 && lamp.value?.id === item.id && lamp.value.value === item.value && online.value; n++)
      await new Promise(resolve => setTimeout(resolve,250))
    if (lamp.value?.id === item.id && lamp.value.value !== (item.value === 'on' ? 'off' : 'on')) notice.value='腔灯状态未确认'
  } catch { notice.value='腔灯操作失败' }
  finally { pending.value=false }
}

type Media = 'camera' | 'cover'
const media = computed(() => (['camera','cover'] as const).flatMap(kind => {
  const item = props.card.items.find(i => i.printerPart === kind)
  return item ? [{kind, id:item.id, label:kind==='camera'?'画面':'模型', value:item.value}] : []
}))
const selected = ref<Media>()
const visible = ref(!document.hidden)
const onVisibility = () => { visible.value = !document.hidden }
document.addEventListener('visibilitychange',onVisibility)
onUnmounted(()=>document.removeEventListener('visibilitychange',onVisibility))
const source = ref('')
const failed = ref(false)
const path = computed(()=>{
  const item=media.value.find(m=>m.kind===selected.value)
  return item && online.value && visible.value && item.value!=='unavailable' ? printerMediaPath(item.kind,item.id) : ''
})
watch(()=>props.card.id,()=>{selected.value=undefined})
watch([path,()=>selected.value==='cover'?media.value.find(m=>m.kind==='cover')?.value:''],async ([url],_,cleanup)=>{
  let current=true
  cleanup(()=>{current=false})
  source.value=''
  failed.value=false
  if(!url || selected.value!=='cover')return
  const signed=await signPath(url,60)
  if(!current)return
  if(signed)source.value=signed
  else failed.value=true
})
const history=ref<PrintCover[]>([])
const urls=ref<Record<string,string>>({})
const picked=ref<PrintCover>()
const historyHint=ref('')
const preview=computed(()=>picked.value ? urls.value[picked.value.id] : source.value)
const previewHint=computed(()=>{
  if(picked.value)return urls.value[picked.value.id]===undefined?'加载中…':'暂无模型预览'
  if(!failed.value && path.value)return '加载中…'
  return selected.value==='camera'?'摄像头暂不可用':'暂无模型预览'
})
const cache=computed(()=>selected.value==='cover' && online.value && visible.value ? printCacheFor(props.card.id) : '')
const limit=ref(12)
function moreCovers(event:Event){
  const row=event.currentTarget as HTMLElement
  if(row.scrollLeft+row.clientWidth>=row.scrollWidth-120 && limit.value<history.value.length)limit.value+=8
}
watch([cache,()=>media.value.find(m=>m.kind==='cover')?.value,()=>info.value.subtitle],async ([root],_,cleanup)=>{
  let active=true
  cleanup(()=>{active=false})
  picked.value=undefined
  history.value=[]
  historyHint.value=''
  limit.value=12
  if(!root)return
  try {
    const list=await cachedPrintCovers(root,async id=>{
      const result=await haSendWsMessage<{children:{media_content_id:string;can_expand:boolean}[]}>({
        type:'media_source/browse_media',media_content_id:id
      })
      return result.children??[]
    },()=>active,info.value.subtitle)
    if(active){
      history.value=list
      if(!list.length)historyHint.value='暂无其他模型封面'
    }
  } catch { if(active)historyHint.value='暂时无法读取历史模型' }
})
watch(history,()=>{urls.value={}})
watch([history,limit],async ([list,count],_,cleanup)=>{
  let active=true
  cleanup(()=>{active=false})
  for(const item of list.slice(0,count)){
    if(!active)return
    if(item.id in urls.value)continue
    const url=await resolvePrintCover(props.card.id,item.id).catch(()=>'')
    if(active)urls.value[item.id]=url
  }
})
</script>

<template>
  <DeviceSheetShell
    :card="card"
    :active="info.printing"
    :show-rules="card.items.some(i=>i.printerPart==='job')"
    sheet-class="printer-sheet"
    @close="emit('close')"
  >
    <CapJobProgress
      :state-text="info.stateText"
      :tone="info.tone"
      :progress="info.progress"
      :subtitle="info.subtitle"
      :remain-text="info.remainText"
      :layer-text="info.layerText"
      :alert-text="info.alertText"
      :hint-text="info.hintText"
      :metrics="info.metrics"
    />

    <div v-if="lamp || media.length" class="pr-actions">
      <button v-if="lamp" :aria-pressed="lamp.value==='on'" :disabled="pending || !online || !['on','off'].includes(lamp.value)" @click="switchLamp">
        <Lightbulb :size="16"/>腔灯
      </button>
      <button v-for="m in media" :key="m.id" :aria-pressed="selected===m.kind" :disabled="!online && !selected"
        @click="selected=selected===m.kind ? undefined : m.kind">
        <component :is="m.kind==='camera'?Camera:Box" :size="16"/>{{m.label}}
      </button>
    </div>
    <div v-if="selected && visible" class="pr-preview">
      <PrinterCamera v-if="selected==='camera' && path" :key="path" :entity-id="media.find(m=>m.kind==='camera')!.id"/>
      <img v-else-if="preview && (picked || !failed)" :key="preview" :src="preview" referrerpolicy="no-referrer"
        alt="打印模型" @error="picked ? urls[picked.id]='' : failed=true"/>
      <span v-else>{{previewHint}}</span>
    </div>

    <template v-if="cache">
      <div v-if="history.length" class="pr-history">
        <small>{{picked?.name || '当前模型'}}</small>
        <div class="pr-strip" aria-label="模型封面" @scroll.passive="moreCovers">
          <button :aria-pressed="!picked" @click="picked=undefined">当前</button>
          <button v-for="item in history.slice(0,limit)" :key="item.id" :aria-label="item.name"
            :aria-pressed="picked?.id===item.id" @click="picked=item">
            <img v-if="urls[item.id]" :src="urls[item.id]" alt="" referrerpolicy="no-referrer" @error="urls[item.id]=''"/>
            <span v-else>{{item.name}}</span>
          </button>
        </div>
      </div>
      <small v-else-if="historyHint" class="pr-hint">{{historyHint}}</small>
    </template>

    <!-- Merged AMS Units (Slots + Temp/Humidity) -->
    <section v-for="acc in amsGroups" :key="acc.name" class="pr-acc-card">
      <div class="pr-acc-head">
        <b>{{acc.name}}</b>
        <small v-if="acc.envText">{{acc.envText}}</small>
      </div>
      <div v-if="acc.slots.length" class="pr-slot-grid">
        <div
          v-for="slot in acc.slots"
          :key="slot.id"
          class="pr-slot"
          :class="{active: slot.active, empty: slot.empty}"
        >
          <span
            class="pr-swatch"
            :class="{empty: slot.empty || !slot.color}"
            :style="slot.color ? {background: slot.color} : undefined"
            aria-hidden="true"
          />
          <div class="pr-slot-copy">
            <span class="pr-slot-label">{{slot.label}}<em v-if="slot.active" class="pr-in-use"> · 在用</em></span>
            <b>{{slot.material}}<em v-if="slot.remain !== null && slot.remain !== undefined">{{slot.remain}}%</em></b>
          </div>
        </div>
      </div>
    </section>

    <!-- Merged External Spools (e.g. 左外置料盘 / 右外置料盘) -->
    <section v-if="singleSpools.length" class="pr-acc-card">
      <div class="pr-acc-head">
        <b>外置料盘</b>
      </div>
      <div class="pr-slot-grid" :class="{single: singleSpools.length === 1}">
        <div
          v-for="acc in singleSpools"
          :key="acc.name"
          class="pr-slot"
          :class="{active: acc.slots[0]?.active, empty: acc.slots[0]?.empty}"
        >
          <span
            class="pr-swatch"
            :class="{empty: acc.slots[0]?.empty || !acc.slots[0]?.color}"
            :style="acc.slots[0]?.color ? {background: acc.slots[0].color} : undefined"
            aria-hidden="true"
          />
          <div class="pr-slot-copy">
            <span class="pr-slot-label">{{acc.name}}<em v-if="acc.slots[0]?.active" class="pr-in-use"> · 在用</em></span>
            <b>{{acc.slots[0]?.material || '空'}}</b>
          </div>
        </div>
      </div>
    </section>

    <AllEntitiesDrawer
      :items="card.items"
      :card-name="card.name"
      :card-room="card.room"
    />
  </DeviceSheetShell>
</template>

<style scoped>
.pr-history {min-width:0;flex:none;text-align:center}
.pr-history small,.pr-hint {display:block;color:var(--ink-secondary);font-size:12px;text-align:center;overflow-wrap:anywhere}
.pr-strip {display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:8px 0 2px;overscroll-behavior-x:contain}
.pr-strip button {flex:0 0 60px;height:60px;overflow:hidden;padding:4px;border-radius:14px;border:2px solid transparent;background:color-mix(in srgb,var(--ink-primary) 6%,transparent);color:var(--ink-primary);font-size:12px}
.pr-strip button[aria-pressed="true"] {border-color:var(--teal-600);color:var(--teal-600)}
.pr-strip img {width:100%;height:100%;object-fit:contain}
.pr-strip span {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.pr-actions { display:flex; gap:8px; flex:none }
.pr-actions button {
  display:flex; align-items:center; justify-content:center; gap:5px;
  flex:1; min-height:42px; border:0; border-radius:16px; font-size:13px;
  color:var(--ink-primary); background:color-mix(in srgb,var(--ink-primary) 6%, transparent);
}
.pr-actions button[aria-pressed="true"] {background:var(--teal-600);color:white}
.pr-actions button:disabled {opacity:.5}
.pr-preview {display:grid;place-items:center;color:var(--ink-muted);font-size:13px;flex:none;min-height:44px}
.pr-preview img {display:block;width:100%;max-height:32vh;object-fit:contain;border-radius:16px}

.pr-acc-card {
  flex: none;
  border-radius: 18px;
  background: #f5f7f8;
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-acc-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.pr-acc-head b {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--ink-primary);
}

.pr-acc-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.pr-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.pr-slot-grid.single {
  grid-template-columns: minmax(0, 1fr);
}

.pr-slot {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  border-radius: 13px;
  background: #ffffff;
  min-width: 0;
}

.pr-slot.active {
  box-shadow: inset 0 0 0 1.5px var(--teal-600);
}

.pr-slot.empty {
  opacity: 0.6;
}

.pr-swatch {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  flex: none;
  box-shadow: inset 0 0 0 1px rgba(15, 29, 32, 0.14);
}

.pr-swatch.empty {
  background: repeating-linear-gradient(
    -45deg,
    #e5ecef,
    #e5ecef 3px,
    #f5f7f8 3px,
    #f5f7f8 6px
  );
}

.pr-slot-copy {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.pr-slot-label {
  font-size: 11px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pr-slot-copy b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.pr-slot-copy em {
  margin-left: 5px;
  font-style: normal;
  font-weight: 500;
  color: var(--ink-secondary);
}

.pr-slot-label .pr-in-use {
  margin-left: 0;
  color: var(--teal-700);
  font-weight: 600;
}
</style>
