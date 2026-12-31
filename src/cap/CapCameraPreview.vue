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
const failed = ref(false)
let closed = false
let fallback = false
let timer: number | undefined
let hls: import('hls.js').default | undefined

const validEntityId = computed(() =>
  /^camera\.[a-z0-9_]+$/.test(props.entityId) ? props.entityId : ''
)

function stop() {
  window.clearTimeout(timer)
  hls?.destroy()
  hls = undefined
  const video = player.value
  if (video) {
    video.onerror = null
    video.onplaying = null
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

async function nextFrame() {
  if (closed || !validEntityId.value) return
  const url = await signPath(`/api/camera_proxy/${validEntityId.value}`, 30)
  if (closed) return
  if (!url) {
    failed.value = true
    return
  }
  const frame = new Image()
  frame.referrerPolicy = 'no-referrer'
  frame.onload = () => {
    if (closed) return
    still.value = frame.src
    timer = window.setTimeout(nextFrame, 2000)
  }
  frame.onerror = () => {
    if (!closed) failed.value = true
  }
  frame.src = url
}

function useStills() {
  if (closed || fallback) return
  fallback = true
  stop()
  playing.value = false
  void nextFrame()
}

onMounted(async () => {
  if (!validEntityId.value) {
    failed.value = true
    return
  }
  const video = player.value
  if (!video) return
  timer = window.setTimeout(useStills, 20000)
  try {
    const url = await cameraStreamUrl(validEntityId.value)
    if (closed || fallback) return
    if (!url) return useStills()
    video.onplaying = () => {
      window.clearTimeout(timer)
      playing.value = true
    }
    video.onerror = useStills
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url
    } else {
      const {default: Hls} = await import('hls.js')
      if (closed || fallback) return
      if (!Hls.isSupported()) return useStills()
      hls = new Hls({backBufferLength: 5})
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) useStills()
      })
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (!closed && !fallback) void video.play().catch(useStills)
      })
      hls.attachMedia(video)
      hls.loadSource(url)
      return
    }
    await video.play()
  } catch {
    useStills()
  }
})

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
      <span v-if="failed">{{unavailableText}}</span>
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

.cap-cam-stage small {
  margin-top: 4px;
  font-size: 11px;
  color: var(--ink-secondary);
}
</style>
