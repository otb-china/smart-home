<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue'
import {X} from 'lucide-vue-next'
import {cameraStreamUrl, signPath} from '../home'

const props = withDefaults(defineProps<{
  entityId?: string
  title?: string
  ariaLabel?: string
  unavailableText?: string
}>(), {
  entityId: '',
  title: '实时画面',
  ariaLabel: '实时画面',
  unavailableText: '摄像头暂不可用'
})

const emit = defineEmits<{close: []}>()

const player = ref<HTMLVideoElement>()
const playing = ref(false)
const still = ref('')
const failure = ref('')
const retrying = ref(false)
let attempt = 0
let retried = false
let timedOut = false
let image: HTMLImageElement | undefined
let closed = false
let fallback = false
let timer: number | undefined
let hls: import('hls.js').default | undefined

const validEntityId = computed(() =>
  /^camera\.[a-z0-9_]+$/.test(props.entityId) ? props.entityId : ''
)

function stop() {
  window.clearTimeout(timer)
  if (image) {
    image.onload = image.onerror = null
    image.removeAttribute('src')
    image = undefined
  }
  hls?.destroy()
  hls = undefined
  const video = player.value
  if (video) {
    video.onwaiting = null
    video.onerror = null
    video.onplaying = null
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

function retryOrFail(id:number) {
  if (closed || id !== attempt) return
  ++attempt
  stop()
  still.value = ''
  playing.value = false
  if (retried) {
    failure.value = timedOut ? '画面连接超时' : '暂时无法获取画面'
    return
  }
  retried = true
  retrying.value = true
  timer = window.setTimeout(connect, 1500)
}

async function nextFrame(id:number) {
  if (closed || id !== attempt) return
  timer = window.setTimeout(() => {
    timedOut = true
    retryOrFail(id)
  }, 10000)
  const url = await signPath(`/api/camera_proxy/${validEntityId.value}`, 30).catch(()=>'')
  if (closed || id !== attempt) return
  if (!url) return retryOrFail(id)
  const frame = image = new Image()
  frame.referrerPolicy = 'no-referrer'
  frame.onload = () => {
    if (closed || id !== attempt) return
    window.clearTimeout(timer)
    still.value = frame.src
    image = undefined
    timer = window.setTimeout(()=>nextFrame(id), 2000)
  }
  frame.onerror = () => retryOrFail(id)
  frame.src = url
}

async function connect() {
  if (closed || !validEntityId.value) return
  const video = player.value
  if (!video) return
  const id = ++attempt
  const active = () => !closed && id === attempt && !fallback
  fallback = false
  retrying.value = false
  failure.value = ''
  timedOut = false
  function useStills() {
    if (!active()) return
    fallback = true
    stop()
    playing.value = false
    void nextFrame(id)
  }
  function watchdog() {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timedOut = true
      useStills()
    }, 20000)
  }
  watchdog()
  try {
    const url = await cameraStreamUrl(validEntityId.value)
    if (!active()) return
    if (!url) return useStills()
    video.onplaying = () => {
      if (!active()) return
      window.clearTimeout(timer)
      timer = undefined
      playing.value = true
    }
    video.onwaiting = () => { if (active() && playing.value && timer===undefined) watchdog() }
    video.onerror = useStills
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
      await video.play()
    } else {
      const {default: Hls} = await import('hls.js')
      if (!active()) return
      if (!Hls.isSupported()) return useStills()
      hls = new Hls({backBufferLength: 5})
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) useStills()
      })
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (active()) void video.play().catch(useStills)
      })
      hls.attachMedia(video)
      hls.loadSource(url)
    }
  } catch {
    useStills()
  }
}

function retry() {
  retried = false
  void connect()
}
onMounted(connect)

onBeforeUnmount(() => {
  closed = true
  stop()
})
</script>

<template>
  <section class="cap-cam-card">
    <div class="cap-cam-head">
      <span>{{title}}</span>
      <button type="button" class="cap-cam-close" :aria-label="`收起${title}`" @click="emit('close')">
        <X :size="14"/>
      </button>
    </div>
    <div class="cap-cam-stage">
      <video
        v-if="validEntityId"
        ref="player"
        v-show="playing"
        muted
        autoplay
        playsinline
        :aria-label="ariaLabel"
      />
      <span v-if="!validEntityId">{{unavailableText}}</span>
      <button v-else-if="failure" type="button" class="cap-cam-retry" @click="retry">{{failure}} · 重试</button>
      <span v-else-if="retrying">正在重试…</span>
      <template v-else-if="still">
        <img :src="still" referrerpolicy="no-referrer" :alt="ariaLabel"/>
        <small>定时刷新</small>
      </template>
      <span v-else-if="!playing">正在连接摄像头…</span>
    </div>
  </section>
</template>

<style scoped>
.cap-cam-card {
  flex: none;
  border-radius: 20px;
  background: var(--surface);
  box-shadow: var(--card-ring), var(--shadow-xs);
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  animation: cap-cam-reveal 180ms var(--ease-out);
}

@keyframes cap-cam-reveal {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.cap-cam-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cap-cam-head span {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cap-cam-close {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.cap-cam-stage {
  display: grid;
  place-items: center;
  min-height: 76px;
  border-radius: 14px;
  background: var(--surface-soft);
  overflow: hidden;
  color: var(--ink-muted);
  font-size: 12.5px;
}

.cap-cam-stage video,
.cap-cam-stage img {
  width: 100%;
  max-height: 32vh;
  object-fit: contain;
  border-radius: 14px;
}

.cap-cam-retry {
  color: var(--ink-secondary);
  padding: 12px;
  font: inherit;
}

.cap-cam-stage small {
  margin-top: 4px;
  font-size: 11px;
  color: var(--ink-secondary);
}
</style>
