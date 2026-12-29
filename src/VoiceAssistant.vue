<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {activeTimer,remaining,timerFinished} from './voiceTimer'
import {Timer,Mic,Trash2,Volume2,VolumeX,X,Sparkles,ChevronRight,MoreHorizontal,EyeOff} from 'lucide-vue-next'
import SiriOrb from './SiriOrb.vue'
import VoiceWave from './VoiceWave.vue'
import {runVoiceCommand,type VoiceCard,type VoiceContext,type VoiceReply,type VoiceSuggestion} from './voice'
import type {PendingSmartDraft} from './smartDraft'
import {fetchWeatherForecast} from './home'
import {
  TTS_VOICES, getCloudTtsState, getSavedTtsEnabled, getSavedTtsVoice,
  getSpeechEngineInfo, getTtsPlayState, hasAnyTTS, hasCloudTtsEndpoint,
  hasNativeSpeech, hasWebSpeech, onCloudTtsState, onTtsPlayState,
  primeAudioPlayback, setSavedTtsEnabled, speakText,
  startSpeechSession, stopSpeaking,
  type SpeechSession, type TtsPlayState, type TtsVoiceId
} from './nativeSpeech'
import {vSheetDismiss} from './sheetDismiss'

const TAIL_RELEASE_MS = 220

const props=defineProps<{
  cards: readonly VoiceCard[]
  rooms: Map<string, string>
  online: boolean
  autoListen?: boolean
  ttsEnabled?: boolean
  ttsVoice?: TtsVoiceId
}>()
const emit=defineEmits<{
  close: []
  hideOrb: []
  openDraft: [draft: PendingSmartDraft, choices?: PendingSmartDraft[]]
  toggleTts: [enabled: boolean]
}>()

type Message =
  | {id: number, role: 'user', text: string}
  | {id: number, role: 'bot', text: string, tone: VoiceReply['tone'], suggestions?: VoiceSuggestion[], viaAi?: boolean, drafts?: PendingSmartDraft[]}

const messages=ref<Message[]>([])
const moreOpen=ref(false)
const running=ref(false)
const continuous=ref(false)
let disposed=false
let currentTurn:AbortController|undefined
function cancelTurn(){
  currentTurn?.abort()
  currentTurn=undefined
  running.value=false
}
let micId=0
let lastTurn=0
let silenceTimer:number|undefined
let limitTimer:number|undefined

function endConversation(hint=''){
  continuous.value=false
  cancelListening()
  lastContext=undefined
  speechHint.value=hint
}
function armTimeout(){
  if(!continuous.value)return
  window.clearTimeout(silenceTimer)
  silenceTimer=window.setTimeout(()=>endConversation('等待超时，连续对话已结束'),10000)
  limitTimer=window.setTimeout(()=>endConversation('本轮聆听已结束'),30000)
}
function clearTimeouts(){
  window.clearTimeout(silenceTimer)
  window.clearTimeout(limitTimer)
}
function toggleConversation(){
  if(continuous.value){
    cancelTurn()
    endConversation()
    stopSpeaking()
    return
  }
  primeAudioPlayback()
  speechHint.value=''
  continuous.value=true
  if(listening.value)armTimeout()
  else if(!running.value && !isSpeaking.value && !startListening())continuous.value=false
}
const listening=ref(false)
const holding=ref(false)
const cancelling=ref(false)
const stopping=ref(false)
const liveTranscript=ref('')
const speechHint=ref('')
const voiceLevel=ref(0)
const voiceBars=ref<number[]>([0, 0, 0, 0, 0])
const feedEl=ref<HTMLElement>()
const nativeReady=ref(hasNativeSpeech())
const ttsAvailable=ref(hasAnyTTS())
const localTtsEnabled=ref(props.ttsEnabled ?? getSavedTtsEnabled())
const ttsEnabled=computed(() => props.ttsEnabled ?? localTtsEnabled.value)
const selectedVoice=computed<TtsVoiceId>(() => props.ttsVoice ?? getSavedTtsVoice())
const cloudTtsState=ref(getCloudTtsState())
const ttsPlayState=ref<TtsPlayState>(getTtsPlayState())
const isSpeaking=computed(() => ttsPlayState.value !== 'idle')
let offCloudTtsState: (() => void) | undefined
let offTtsPlayState: (() => void) | undefined
let lastContext: VoiceContext | undefined
let msgSeq=0

watch(() => props.ttsEnabled, v => {
  if (typeof v === 'boolean') localTtsEnabled.value = v
})

const activeVoiceLabel=computed(() =>
  TTS_VOICES.find(v => v.id === selectedVoice.value)?.label ?? '系统语音'
)

const headSubtitle=computed(() => {
  if (ttsPlayState.value === 'loading') return '正在合成播报…'
  if (ttsPlayState.value === 'playing') return '正在播报 · 点喇叭可打断'
  if (continuous.value) return listening.value?'说「结束对话」退出':'连续对话中'
  if (!ttsEnabled.value) {
    return nativeReady.value ? '鸿蒙原生语音 · 本地解析' : '本地解析 · 不上传家庭数据'
  }
  if (selectedVoice.value !== 'system' && cloudTtsState.value === 'unconfigured') {
    return '未配硅基流动密钥 · 暂用系统语音'
  }
  if (selectedVoice.value !== 'system' && hasCloudTtsEndpoint()) {
    return `AI 拟人播报 · ${activeVoiceLabel.value}`
  }
  return nativeReady.value ? '鸿蒙原生语音 · 系统播报' : '系统语音播报'
})

let session: SpeechSession | null = null
let tailTimer: number | undefined
let activePointerId: number | null = null
let pressStartTime=0
let pressStartY=0
let tapStopping=false

const countdown=computed(()=>[Math.floor(remaining.value/3600),Math.floor(remaining.value%3600/60),remaining.value%60]
  .slice(remaining.value>=3600?0:1).map(n=>String(n).padStart(2,'0')).join(':'))
watch(timerFinished,text=>{
  if(!text)return
  messages.value.push({id:++msgSeq,role:'bot',text,tone:'ok'})
  scrollToBottom()
})
const quickPrompts: VoiceSuggestion[] = [
  {label:'计时 25 分钟',command:'计时25分钟'},
  {label: '家里还有哪些灯没关？', command: '家里还有哪些灯没关'},
  {label: '今天家里有什么异常？', command: '今天家里有什么异常'},
  {label: '现在哪有人？', command: '现在哪有人'},
  {label: '热水器水温多少？', command: '电热水器现在多少度'},
  {label: '厨房天然气正常吗？', command: '厨房天然气正常吗'},
  {label: '小科打扫客厅', command: '让小科打扫客厅'},
  {label: '打开主卫浴霸暖风', command: '打开主卫浴霸暖风'},
  {label: '关闭全屋灯光', command: '关闭全屋灯光'}
]

const barLabel=computed(() => {
  if (!props.online) return '中枢未连接'
  if (running.value) return '正在执行…'
  if (stopping.value) return '识别中…'
  if (cancelling.value) return '松开取消'
  if (holding.value && listening.value) return '松开发送 · 上滑取消'
  if (listening.value) return '正在聆听 · 轻点结束'
  return '按住或轻点说话'
})

// 仅在前台、播报结束且上一轮已完成后重新开麦，避免识别到自己的回答。
watch([continuous,running,isSpeaking,listening,stopping,()=>props.online],(_,__,cleanup)=>{
  if(!continuous.value || running.value || isSpeaking.value || listening.value || stopping.value || !props.online)return
  const timer=window.setTimeout(()=>{
    if(disposed || document.hidden || !continuous.value || !props.online || running.value || session || getTtsPlayState()!=='idle')return
    if(!startListening())continuous.value=false
  },500)
  cleanup(()=>window.clearTimeout(timer))
})
watch(()=>props.online,online=>{
  if(!online){cancelTurn();endConversation();stopSpeaking()}
})
function scrollToBottom() {
  nextTick(() => {
    if (feedEl.value) feedEl.value.scrollTop = feedEl.value.scrollHeight
  })
}

async function submit(raw: string) {
  const command=raw.trim()
  if (!command || running.value || disposed || document.hidden) return
  if (continuous.value && /^(?:栖光)?(?:结束对话|退出对话|停止对话|停止聆听|不用了|没事了|再见|结束连续对话)$/.test(command.replace(/[，。！？,.!?\s]/g,''))){
    endConversation('连续对话已结束')
    stopSpeaking()
    return
  }
  const turn=new AbortController()
  currentTurn=turn
  if(Date.now()-lastTurn>90000)lastContext=undefined
  primeAudioPlayback()
  cancelListening()
  stopSpeaking()
  speechHint.value=''
  messages.value.push({id: ++msgSeq, role: 'user', text: command})
  scrollToBottom()
  running.value=true
  try {
    const reply=await runVoiceCommand(command, props.cards, props.rooms, lastContext,turn.signal)
    if(disposed || turn.signal.aborted || document.hidden)return
    lastTurn=Date.now()
    lastContext=reply.tone==='warn'?undefined:reply.context
    messages.value.push({
      id: ++msgSeq,
      role: 'bot',
      text: reply.text,
      tone: reply.tone,
      suggestions: reply.suggestions,
      viaAi: reply.viaAi,
      drafts: reply.drafts ?? (reply.smartDraft ? [reply.smartDraft] : [])
    })
    if (ttsEnabled.value) {
      // 长回答保留在对话中，避免连续模式下一次播报占用太久。
      const brief=reply.text.split(/[。！？；]/)[0]!
      const spoken=continuous.value && reply.text.length>60
        ? (brief.length<=36 ? brief+'。' : '')+'详细结果可以在对话里看。'
        : reply.text
      speakText(spoken, selectedVoice.value)
    }
  } catch {
    if(!disposed && !turn.signal.aborted)endConversation('暂时无法处理，请重试')
  } finally {
    if(currentTurn===turn){
      currentTurn=undefined
      running.value=false
      scrollToBottom()
    }
  }
}

function onTtsButtonClick() {
  primeAudioPlayback()
  if (isSpeaking.value) {
    stopSpeaking()
    return
  }
  const next = !ttsEnabled.value
  localTtsEnabled.value = next
  setSavedTtsEnabled(next)
  emit('toggleTts', next)
  if (next && !listening.value) speakText('已开启语音播报', selectedVoice.value)
  else stopSpeaking()
}

function clearMessages() {
  cancelTurn()
  endConversation()
  stopSpeaking()
  messages.value = []
}

function clearTailTimer() {
  if (tailTimer !== undefined) {
    window.clearTimeout(tailTimer)
    tailTimer = undefined
  }
}

function finishListening(withTail = false) {
  holding.value=false
  cancelling.value=false
  clearTailTimer()
  if (!session) return
  stopping.value=true
  const target=session
  if (withTail) {
    tailTimer=window.setTimeout(() => {
      tailTimer=undefined
      if (session===target) target.stop()
    }, TAIL_RELEASE_MS)
  } else {
    target.stop()
  }
}

function cancelListening() {
  micId++
  clearTimeouts()
  clearTailTimer()
  holding.value=false
  cancelling.value=false
  stopping.value=false
  activePointerId=null
  tapStopping=false
  if (session) {
    const current=session
    session=null
    current.cancel()
  }
  listening.value=false
  liveTranscript.value=''
  voiceLevel.value=0
  voiceBars.value=[0, 0, 0, 0, 0]
}

function startListening(silentAuto = false): boolean {
  if(disposed || document.hidden || !props.online || running.value || session)return false
  const token=++micId
  stopSpeaking()
  nativeReady.value=hasNativeSpeech()
  if (!nativeReady.value && !hasWebSpeech()) {
    if (!silentAuto) speechHint.value='当前环境暂不支持语音识别，请更新随手开或轻点上方快捷指令。'
    return false
  }
  speechHint.value=''
  liveTranscript.value=''
  let finalText=''
  let latestText=''
  const useNative=nativeReady.value
  try {
    const active=startSpeechSession({
      onVolume(level, bars) {
        if(token!==micId)return
        voiceLevel.value=level
        voiceBars.value=bars
      },
      onPartial(text) {
        if(token!==micId)return
        latestText=text.trim()
        if(latestText && latestText!==finalText)finalText=''
        if(latestText)window.clearTimeout(silenceTimer)
        liveTranscript.value=latestText
      },
      onFinal(text) {
        if(token!==micId)return
        const cleaned=text.trim()
        if (!cleaned) return
        window.clearTimeout(silenceTimer)
        finalText=cleaned
        latestText=cleaned
        liveTranscript.value=cleaned
      },
      onError(code, message) {
        if(token!==micId)return
        micId++
        clearTimeouts()
        const quietStart=silentAuto && !continuous.value
        if(continuous.value)lastContext=undefined
        continuous.value=false
        session=null
        stopping.value=false
        if (code==='aborted') {
          listening.value=false
          holding.value=false
          cancelling.value=false
          liveTranscript.value=''
          return
        }
        const quietAutoError = quietStart && (code==='no-speech' || code==='not-allowed' || code==='service-not-allowed' || code==='not-supported')
        if (!quietAutoError) {
          if (code==='not-allowed' || code==='service-not-allowed') {
            speechHint.value=useNative
              ? '未获得麦克风权限，请在系统设置中允许随手开使用麦克风。'
              : '未获得麦克风权限，请在浏览器中允许录音后重试。'
          } else if (code==='no-speech') {
            speechHint.value='未检测到语音，请靠近麦克风再试一次。'
          } else if (code==='not-supported') {
            speechHint.value='当前设备暂不支持本地语音识别，可直接轻点上方快捷指令。'
          } else if (code==='network') {
            speechHint.value=message || getSpeechEngineInfo().networkHint
          } else {
            speechHint.value=message || '语音识别暂不可用，可直接轻点上方快捷指令。'
          }
        }
        listening.value=false
        holding.value=false
        cancelling.value=false
        liveTranscript.value=''
      },
      onEnd() {
        if(token!==micId)return
        micId++
        clearTimeouts()
        session=null
        const wasAborted=cancelling.value
        const spoken=finalText.trim()
        const incomplete=!spoken && !!latestText
        stopping.value=false
        listening.value=false
        holding.value=false
        cancelling.value=false
        liveTranscript.value=''
        if (!wasAborted && spoken) void submit(spoken)
        else if(!wasAborted && incomplete)endConversation('没听完整，请再说一遍')
        else if(continuous.value)endConversation('连续对话已结束')
      }
    }, 'zh-CN')
    if(token!==micId)return false
    session=active
    armTimeout()
    listening.value=true
    return true
  } catch {
    listening.value=false
    holding.value=false
    cancelling.value=false
    session=null
    if (!silentAuto) speechHint.value='无法启动语音识别，请确认麦克风权限或轻点上方快捷指令。'
    return false
  }
}

function onVisibilityChange() {
  if (document.hidden) {
    cancelTurn()
    endConversation()
    stopSpeaking()
  }
}

onMounted(() => {
  nativeReady.value=hasNativeSpeech()
  ttsAvailable.value=hasAnyTTS()
  offCloudTtsState=onCloudTtsState(s => { cloudTtsState.value = s })
  offTtsPlayState=onTtsPlayState(s => {
    ttsPlayState.value = s
    // 计时器等外部播报插入时，丢弃正在识别的片段。
    if(s!=='idle' && continuous.value && listening.value)cancelListening()
  })
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (props.online) {
    void fetchWeatherForecast()
    if (props.autoListen && (hasNativeSpeech() || hasWebSpeech())) {
      startListening(true)
    }
  }
})

function onBarPointerDown(event: PointerEvent) {
  if (!event.isPrimary || event.button!==0 || !props.online || running.value) return
  event.preventDefault()
  primeAudioPlayback()
  const el=event.currentTarget as HTMLElement | null
  if (el) {
    try { el.setPointerCapture(event.pointerId) } catch { /* ignore */ }
  }
  activePointerId=event.pointerId
  pressStartTime=Date.now()
  pressStartY=event.clientY
  cancelling.value=false

  if (listening.value) {
    tapStopping=true
    return
  }

  tapStopping=false
  holding.value=true
  if (!startListening()) {
    holding.value=false
    activePointerId=null
  }
}

function onBarPointerMove(event: PointerEvent) {
  if (activePointerId!==event.pointerId || !holding.value || !listening.value) return
  if (Date.now() - pressStartTime < 180) return
  cancelling.value = pressStartY - event.clientY > 48
}

function onBarPointerUp(event: PointerEvent) {
  if (activePointerId!==event.pointerId) return
  activePointerId=null

  if (tapStopping) {
    tapStopping=false
    finishListening()
    return
  }

  if (!holding.value) return
  const elapsed=Date.now() - pressStartTime
  const shouldCancel=cancelling.value
  holding.value=false
  cancelling.value=false

  if (shouldCancel) {
    endConversation()
  } else if (elapsed >= 420) {
    finishListening(true)
  }
  // Quick tap (<420ms): stay in hands-free listening mode until speech ends or user taps again.
}

function onBarPointerCancel(event: PointerEvent) {
  if (activePointerId!==event.pointerId) return
  activePointerId=null
  tapStopping=false
  const shouldCancel=cancelling.value
  holding.value=false
  cancelling.value=false
  if (shouldCancel) endConversation()
}

onBeforeUnmount(() => {
  disposed=true
  cancelTurn()
  continuous.value=false
  offCloudTtsState?.()
  offTtsPlayState?.()
  document.removeEventListener('visibilitychange', onVisibilityChange)
  cancelListening()
  stopSpeaking()
})
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box voice-sheet" role="dialog" aria-modal="true" aria-label="语音控制" @click="moreOpen = false">
      <div class="sheet-grabber" aria-hidden="true"></div>

      <div class="v-head">
        <SiriOrb :size="36" :active="listening || running || isSpeaking" :level="listening ? voiceLevel : (isSpeaking ? 0.45 : 0)" :disabled="!online"/>
        <div class="v-title">
          <b>语音控制</b>
          <small>{{headSubtitle}}</small>
        </div>
        <button type="button" class="dialog-toggle" :aria-pressed="continuous" aria-label="连续对话"
          :disabled="!online" @click="toggleConversation">{{continuous?'结束':'连续'}}</button>
        <button
          v-if="ttsAvailable"
          type="button"
          class="head-btn"
          :class="{on: ttsEnabled, speaking: isSpeaking}"
          :aria-pressed="ttsEnabled"
          :aria-label="isSpeaking ? '打断当前播报' : (ttsEnabled ? '关闭语音播报' : '开启语音播报')"
          @click="onTtsButtonClick"
        >
          <Volume2 v-if="ttsEnabled || isSpeaking" :size="16"/>
          <VolumeX v-else :size="16"/>
        </button>
        <div class="v-more-wrap" @click.stop>
          <button
            type="button"
            class="head-btn"
            :class="{on: moreOpen}"
            :aria-expanded="moreOpen"
            aria-haspopup="menu"
            aria-label="更多操作"
            @click="moreOpen = !moreOpen"
          >
            <MoreHorizontal :size="16"/>
          </button>
          <div v-if="moreOpen" class="v-menu" role="menu">
            <button
              v-if="messages.length"
              type="button"
              role="menuitem"
              class="v-menu-item"
              @click="moreOpen = false; clearMessages()"
            >
              <Trash2 :size="15" :stroke-width="1.9"/>
              <span>清空对话记录</span>
            </button>
            <button
              type="button"
              role="menuitem"
              class="v-menu-item"
              :disabled="listening || running"
              @click="moreOpen = false; emit('hideOrb')"
            >
              <EyeOff :size="15" :stroke-width="1.9"/>
              <span>隐藏底部光环</span>
            </button>
          </div>
        </div>
      </div>

      <div v-if="activeTimer" class="countdown-row">
        <Timer :size="19"/>
        <div>
          <strong>{{countdown}}</strong>
          <small>{{activeTimer.mode==='remote'?'到点手机推送':activeTimer.mode==='local'?'仅页面提醒':activeTimer.mode==='pending'?'正在连接中枢':'后台提醒未确认'}}</small>
        </div>
        <button type="button" :disabled="running || listening || (!online && activeTimer.mode!=='local')" @click="submit('取消计时')">取消计时</button>
      </div>
      <!-- Conversation Feed -->
      <div ref="feedEl" class="feed">
        <div v-if="!messages.length" class="welcome">
          <div class="prompt-chips">
            <button
              v-for="p in quickPrompts"
              :key="p.command"
              class="prompt-chip"
              :disabled="!online || running"
              @click="submit(p.command)"
            >{{p.label}}</button>
          </div>
        </div>

        <template v-else>
          <div v-for="m in messages" :key="m.id" class="msg" :class="m.role">
            <div class="bubble" :class="m.role==='bot' ? m.tone : ''">
              <span v-if="m.role==='bot' && m.viaAi" class="ai-tag">AI</span>{{m.text}}
            </div>
            <button
              v-for="(draft,idx) in m.role==='bot' ? m.drafts : []"
              :key="idx"
              type="button"
              class="draft-cta"
              @click="emit('openDraft', draft, m.role==='bot' ? m.drafts : undefined)"
            >
              <Sparkles :size="14" :stroke-width="2.1"/>
              <span>查看草稿「{{draft.draft.name}}」</span>
              <ChevronRight :size="15" :stroke-width="2.2"/>
            </button>
            <div v-if="m.role==='bot' && m.suggestions?.length" class="sug-row">
              <button
                v-for="s in m.suggestions"
                :key="s.command"
                class="sug-btn"
                :disabled="!online || running"
                @click="submit(s.command)"
              >{{s.label}}</button>
            </div>
          </div>
        </template>

        <div v-if="listening" class="live-wave" :class="{cancel: cancelling}">
          <span class="wave-dot" aria-hidden="true"></span>
          <span>{{cancelling ? '松开手指取消发送' : (liveTranscript || '正在聆听，请说出指令…')}}</span>
        </div>
        <p v-if="speechHint" class="speech-hint">{{speechHint}}</p>
      </div>

      <!-- Full-width Tactile Voice Bar -->
      <div class="voice-bar-wrap">
        <button
          type="button"
          class="voice-bar"
          :class="{active: listening && !cancelling, cancel: cancelling}"
          :style="listening && !cancelling ? {'--vl': voiceLevel.toFixed(3)} : undefined"
          :disabled="!online || running || stopping"
          :aria-pressed="listening"
          :aria-label="barLabel"
          data-no-sheet-dismiss
          @pointerdown="onBarPointerDown"
          @pointermove="onBarPointerMove"
          @pointerup="onBarPointerUp"
          @pointercancel="onBarPointerCancel"
          @keydown.enter.prevent="listening ? finishListening() : startListening()"
          @keydown.space.prevent="listening ? finishListening() : startListening()"
          @contextmenu.prevent
        >
          <span v-if="listening && !cancelling" class="voice-bar-glow" aria-hidden="true"></span>
          <X v-if="cancelling" :size="18" :stroke-width="2.2"/>
          <VoiceWave v-else-if="listening" :bars="voiceBars" :height="20"/>
          <Mic v-else class="voice-bar-mic" :size="18.5" :stroke-width="2.1"/>
          <span>{{barLabel}}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dialog-toggle{flex:none;height:32px;border:0;border-radius:16px;padding:0 11px;font-size:12.5px;font-weight:600;background:var(--surface-soft);color:var(--teal-800)}
.dialog-toggle[aria-pressed=true]{background:var(--teal-50);box-shadow:inset 0 0 0 1px var(--teal-700)}
.v-title small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.countdown-row{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:16px;background:var(--surface-soft);color:var(--teal-700);flex:none}
.countdown-row strong{font-size:22px;line-height:1.2;font-variant-numeric:tabular-nums}
.countdown-row small{display:block;font-size:12px;color:var(--ink-muted)}
.countdown-row button{margin-left:auto;padding:10px 4px;color:inherit;font-weight:600;font-size:13px}
.countdown-row button:disabled{opacity:.5}
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: mask-fade 160ms ease;
}

.voice-sheet {
  width: min(100%, 600px);
  max-height: 78dvh;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 10px 16px calc(16px + env(safe-area-inset-bottom));
  animation: sheet-rise 220ms var(--ease-out);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.v-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border-subtle);
  flex: none;
}

.v-title {
  flex: 1;
  min-width: 0;
}

.v-title b {
  display: block;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--ink-primary);
  white-space: nowrap;
}

.v-more-wrap {
  position: relative;
  flex: none;
}

.v-menu {
  position: absolute;
  top: calc(100% + 7px);
  right: 0;
  z-index: 12;
  min-width: 144px;
  padding: 5px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-md);
  display: flex;
  flex-direction: column;
  gap: 2px;
  transform-origin: top right;
  animation: menu-pop 140ms var(--ease-out);
}

.v-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 9px 10px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-primary);
  white-space: nowrap;
  text-align: left;
}

.v-menu-item:active:not(:disabled) {
  background: var(--surface-soft);
  transform: none;
}

@keyframes menu-pop {
  from { opacity: 0; transform: scale(0.92) translateY(-4px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}

.v-title small {
  display: block;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.head-btn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f4f5;
  color: var(--ink-secondary);
  flex: none;
  transition: background-color 160ms ease, color 160ms ease;
}

.head-btn.on {
  background: var(--teal-100);
  color: var(--teal-700);
}

.head-btn.speaking {
  background: var(--teal-700);
  color: #ffffff;
  animation: speak-ring 1.25s ease-in-out infinite;
}

@keyframes speak-ring {
  0%, 100% { box-shadow: 0 0 0 0 rgba(25, 134, 120, 0.32); }
  50% { box-shadow: 0 0 0 6px rgba(25, 134, 120, 0); }
}

.feed {
  flex: 1;
  min-height: 118px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px 2px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.prompt-chips,
.sug-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.prompt-chip,
.sug-btn {
  padding: 7px 12px;
  border-radius: 999px;
  background: #f2f6f6;
  color: var(--teal-800);
  font-size: 13px;
  font-weight: 500;
}

.sug-row {
  margin-top: 6px;
}

.sug-btn {
  padding: 5px 11px;
  font-size: 12.5px;
  background: var(--teal-50);
  border: 1px solid rgba(25, 110, 102, 0.16);
}

.msg {
  display: flex;
  flex-direction: column;
}

.msg.user {
  align-items: flex-end;
}

.msg.bot {
  align-items: flex-start;
}

.bubble {
  max-width: 86%;
  padding: 10px 13px;
  border-radius: 16px;
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.msg.user .bubble {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  border-bottom-right-radius: 5px;
}

.msg.bot .bubble {
  background: #f3f6f7;
  color: var(--ink-primary);
  border-bottom-left-radius: 5px;
}

.msg.bot .bubble.ok {
  background: #eaf6f2;
  color: var(--teal-900);
}

.msg.bot .bubble.warn {
  background: #fbf3e4;
  color: #9a5d10;
}

.ai-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(25, 110, 102, 0.14);
  color: var(--teal-800);
  font-size: 10.5px;
  font-weight: 700;
  vertical-align: 1px;
}

.draft-cta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  margin-top: 7px;
  height: 36px;
  padding: 0 13px;
  border-radius: 999px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 4px 12px rgba(25, 94, 90, 0.2);
}

.live-wave {
  display: inline-flex;
  align-items: center;
  align-self: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  background: var(--teal-50);
  color: var(--teal-800);
  font-size: 13px;
  font-weight: 500;
}

.live-wave.cancel {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.wave-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--teal-600);
  animation: mic-pulse 1s ease-in-out infinite;
}

.live-wave.cancel .wave-dot {
  background: #c9473f;
  animation: none;
}

.speech-hint {
  margin: 0;
  padding: 8px 12px;
  border-radius: 12px;
  background: #fbf3e4;
  color: #9a5d10;
  font-size: 12.5px;
}

.voice-bar-wrap {
  padding-top: 12px;
  flex: none;
}

.voice-bar {
  position: relative;
  width: 100%;
  height: 48px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: linear-gradient(135deg, #185855 0%, #1f726b 55%, #134647 100%);
  color: #ffffff;
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.2),
    0 8px 20px rgba(17, 66, 64, 0.22),
    0 2px 6px rgba(17, 66, 64, 0.1);
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  transition: transform 140ms var(--ease-out), background 180ms ease, color 180ms ease, box-shadow 90ms linear;
}

.voice-bar-mic {
  color: #fde3a7;
  flex: none;
}

.voice-bar > * {
  position: relative;
  z-index: 1;
}

.voice-bar:active:not(:disabled) {
  transform: scale(0.985);
}

.voice-bar.active {
  background: linear-gradient(135deg, #14635c 0%, #208d7f 58%, #15665f 100%);
  color: #ffffff;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    0 0 0 calc(4px + var(--vl, 0) * 10px) rgba(38, 174, 155, calc(0.18 + var(--vl, 0) * 0.24)),
    0 8px 22px rgba(17, 66, 64, 0.28);
}

.voice-bar-glow {
  position: absolute !important;
  inset: 0;
  z-index: 0 !important;
  border-radius: inherit;
  pointer-events: none;
  background: radial-gradient(
    ellipse 68% 120% at 50% 50%,
    rgba(116, 238, 218, calc(0.08 + var(--vl, 0) * 0.34)),
    rgba(116, 238, 218, 0) 74%
  );
}

.voice-bar.cancel {
  background: #c9473f;
  color: #ffffff;
  box-shadow: 0 0 0 5px rgba(201, 71, 63, 0.16);
}

.voice-bar:disabled {
  background: #eef2f3;
  color: var(--ink-muted);
  box-shadow: none;
}

.voice-bar:disabled .voice-bar-mic {
  color: currentColor;
}

@keyframes mic-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.45); opacity: 0.45; }
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { transform: translateY(24px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}
</style>
