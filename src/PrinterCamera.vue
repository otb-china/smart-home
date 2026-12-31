<script setup lang="ts">
import {onMounted, onBeforeUnmount, ref} from 'vue'
import {cameraStreamUrl, signPath} from './home'
import {printerMediaPath} from './printer'

const props=defineProps<{entityId:string}>()
const player=ref<HTMLVideoElement>()
const playing=ref(false)
const still=ref('')
const failed=ref(false)
let closed=false
let fallback=false
let timer:number|undefined
let hls:import('hls.js').default|undefined

function stop(){
  window.clearTimeout(timer)
  hls?.destroy()
  hls=undefined
  const video=player.value
  if(video){
    video.onerror=null
    video.onplaying=null
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

async function nextFrame(){
  if(closed)return
  const url=await signPath(printerMediaPath('camera',props.entityId),30)
  if(closed)return
  if(!url){failed.value=true;return}
  const frame=new Image()
  frame.referrerPolicy='no-referrer'
  frame.onload=()=>{
    if(closed)return
    still.value=frame.src
    timer=window.setTimeout(nextFrame,2000)
  }
  frame.onerror=()=>{if(!closed)failed.value=true}
  frame.src=url
}
function useStills(){
  if(closed || fallback)return
  fallback=true
  stop()
  playing.value=false
  void nextFrame()
}
onMounted(async()=>{
  const video=player.value!
  timer=window.setTimeout(useStills,20000)
  try{
    const url=await cameraStreamUrl(props.entityId)
    if(closed || fallback)return
    if(!url)return useStills()
    video.onplaying=()=>{window.clearTimeout(timer);playing.value=true}
    video.onerror=useStills
    if(video.canPlayType('application/vnd.apple.mpegurl')){
      video.src=url
    }else{
      const {default:Hls}=await import('hls.js')
      if(closed || fallback)return
      if(!Hls.isSupported())return useStills()
      hls=new Hls({backBufferLength:5})
      hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)useStills()})
      hls.on(Hls.Events.MANIFEST_PARSED,()=>{
        if(!closed && !fallback)void video.play().catch(useStills)
      })
      hls.attachMedia(video)
      hls.loadSource(url)
      return
    }
    await video.play()
  }catch{useStills()}
})
onBeforeUnmount(()=>{closed=true;stop()})
</script>

<template>
  <video ref="player" v-show="playing" muted autoplay playsinline aria-label="打印机实时画面"/>
  <span v-if="failed">摄像头暂不可用</span>
  <template v-else-if="still">
    <img :src="still" referrerpolicy="no-referrer" alt="打印机画面"/>
    <small>定时刷新</small>
  </template>
  <span v-else-if="!playing">正在连接摄像头…</span>
</template>

<style scoped>
video,img {width:100%;max-height:32vh;object-fit:contain;border-radius:16px}
small {margin-top:4px;color:var(--ink-secondary)}
</style>
