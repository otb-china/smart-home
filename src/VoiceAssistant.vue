<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,ref} from 'vue'
import {Mic,MicOff,SendHorizontal,X,Sparkles,Trash2} from 'lucide-vue-next'
import {runVoiceCommand,type VoiceCard,type VoiceReply,type VoiceSuggestion} from './voice'
import {vSheetDismiss} from './sheetDismiss'

interface SpeechResultEvent {
  results: ArrayLike<{isFinal: boolean, 0: {transcript: string}}>
}
interface SpeechRecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: ((event: {error?: string}) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

const props=defineProps<{
  cards: readonly VoiceCard[]
  rooms: Map<string, string>
  online: boolean
}>()
const emit=defineEmits<{close: []}>()

type Message =
  | {id: number, role: 'user', text: string}
  | {id: number, role: 'bot', text: string, tone: VoiceReply['tone'], suggestions?: VoiceSuggestion[]}

const messages=ref<Message[]>([])
const inputText=ref('')
const running=ref(false)
const listening=ref(false)
const liveTranscript=ref('')
const speechHint=ref('')
const feedEl=ref<HTMLElement>()
let msgSeq=0

const SpeechCtor=computed(() => {
  const w=window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return w.SpeechRecognition || w.webkitSpeechRecognition || null
})
const speechSupported=computed(() => !!SpeechCtor.value)

let recognition: SpeechRecognitionLike | null = null

const quickPrompts: VoiceSuggestion[] = [
  {label: '哪些房间亮着灯？', command: '哪些房间亮着灯'},
  {label: '现在哪有人？', command: '现在哪有人'},
  {label: '今天天气与日落', command: '今天天气和日落时间'},
  {label: '关闭全屋灯光', command: '关闭全屋灯光'},
  {label: '小科打扫客厅', command: '让小科打扫客厅'}
]

function scrollToBottom() {
  nextTick(() => {
    if (feedEl.value) feedEl.value.scrollTop = feedEl.value.scrollHeight
  })
}

async function submit(raw?: string) {
  const command=(raw ?? inputText.value).trim()
  if (!command || running.value) return
  stopListening()
  inputText.value=''
  speechHint.value=''
  messages.value.push({id: ++msgSeq, role: 'user', text: command})
  scrollToBottom()
  running.value=true
  try {
    const reply=await runVoiceCommand(command, props.cards, props.rooms)
    messages.value.push({
      id: ++msgSeq,
      role: 'bot',
      text: reply.text,
      tone: reply.tone,
      suggestions: reply.suggestions
    })
  } finally {
    running.value=false
    scrollToBottom()
  }
}

function stopListening() {
  if (recognition) {
    try { recognition.stop() } catch { /* ignore */ }
    recognition=null
  }
  listening.value=false
  liveTranscript.value=''
}

function toggleMic() {
  if (listening.value) {
    stopListening()
    return
  }
  const Ctor=SpeechCtor.value
  if (!Ctor) {
    speechHint.value='当前浏览器不支持网页直连麦克风，可点输入框使用手机键盘语音输入。'
    return
  }
  speechHint.value=''
  liveTranscript.value=''
  let finalText=''
  try {
    const rec=new Ctor()
    rec.lang='zh-CN'
    rec.interimResults=true
    rec.continuous=false
    rec.maxAlternatives=1
    rec.onresult=(event) => {
      let combined=''
      for (let i=0; i<event.results.length; i++) {
        const res=event.results[i]
        if (res?.[0]?.transcript) combined+=res[0].transcript
      }
      liveTranscript.value=combined.trim()
      if (event.results[event.results.length - 1]?.isFinal) {
        finalText=combined.trim()
      }
    }
    rec.onerror=(event) => {
      const code=event.error || ''
      if (code==='not-allowed' || code==='service-not-allowed') {
        speechHint.value='未获得麦克风权限，请在浏览器中允许录音，或直接使用键盘语音输入。'
      } else if (code==='no-speech') {
        speechHint.value='未检测到语音，请靠近麦克风再试一次。'
      } else if (code!=='aborted') {
        speechHint.value='浏览器语音识别暂不可用，可直接用输入法语音转文字发送。'
      }
      listening.value=false
      recognition=null
    }
    rec.onend=() => {
      const spoken=(finalText || liveTranscript.value).trim()
      listening.value=false
      liveTranscript.value=''
      recognition=null
      if (spoken) void submit(spoken)
    }
    recognition=rec
    listening.value=true
    rec.start()
  } catch {
    listening.value=false
    recognition=null
    speechHint.value='无法启动语音识别，请直接输入或使用手机键盘语音输入。'
  }
}

onBeforeUnmount(() => {
  if (recognition) {
    try { recognition.abort() } catch { /* ignore */ }
    recognition=null
  }
})
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box voice-sheet" role="dialog" aria-modal="true" aria-label="语音控制">
      <div class="sheet-grabber" aria-hidden="true"></div>

      <div class="v-head">
        <span class="v-badge" aria-hidden="true"><Sparkles :size="18"/></span>
        <div class="v-title">
          <b>语音控制</b>
          <small>本地解析 · 不上传家庭数据</small>
        </div>
        <button
          v-if="messages.length"
          class="head-btn"
          aria-label="清空记录"
          @click="messages = []"
        >
          <Trash2 :size="16"/>
        </button>
        <button class="head-btn" aria-label="关闭语音控制" @click="emit('close')">
          <X :size="18"/>
        </button>
      </div>

      <!-- Conversation Feed -->
      <div ref="feedEl" class="feed">
        <div v-if="!messages.length" class="welcome">
          <p class="welcome-tip">
            {{speechSupported
              ? '点下方麦克风说话，或直接输入指令控制灯光、开关、插座、扫地机与查询状态。'
              : '当前浏览器不支持直连麦克风，可使用手机键盘语音输入或轻点下方快捷指令。'}}
          </p>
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
              {{m.text}}
            </div>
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

        <div v-if="listening" class="live-wave">
          <span class="wave-dot" aria-hidden="true"></span>
          <span>{{liveTranscript || '正在聆听，请说出指令…'}}</span>
        </div>
        <p v-if="speechHint" class="speech-hint">{{speechHint}}</p>
      </div>

      <!-- Input + Mic Bar -->
      <form class="composer" @submit.prevent="submit()">
        <input
          v-model="inputText"
          class="cmd-input"
          type="text"
          :disabled="!online || running"
          :placeholder="online ? '例如：打开客厅灯、让小科打扫厨房和餐厅' : '中枢未连接'"
          aria-label="输入语音或文字指令"
        >
        <button
          v-if="inputText.trim()"
          type="submit"
          class="action-circle send"
          :disabled="!online || running"
          aria-label="发送指令"
        >
          <SendHorizontal :size="18"/>
        </button>
        <button
          v-else
          type="button"
          class="action-circle mic"
          :class="{active: listening}"
          :disabled="!online || running"
          :aria-label="listening ? '停止收音' : '开始语音输入'"
          @click="toggleMic"
        >
          <MicOff v-if="listening" :size="19"/>
          <Mic v-else :size="19"/>
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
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
  border-bottom: 1px solid #f0f3f4;
  flex: none;
}

.v-badge {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  background: var(--teal-100);
  color: var(--teal-700);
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
  color: var(--ink-primary);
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
}

.feed {
  flex: 1;
  min-height: 150px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px 2px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.welcome-tip {
  margin: 0 0 14px;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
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

.wave-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--teal-600);
  animation: mic-pulse 1s ease-in-out infinite;
}

.speech-hint {
  margin: 0;
  padding: 8px 12px;
  border-radius: 12px;
  background: #fbf3e4;
  color: #9a5d10;
  font-size: 12.5px;
}

.composer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid #f0f3f4;
  flex: none;
}

.cmd-input {
  flex: 1;
  min-width: 0;
  height: 44px;
  padding: 0 15px;
  border-radius: 999px;
  border: 1px solid #e2e7e8;
  background: #f5f7f8;
  font-size: 14.5px;
  color: var(--ink-primary);
}

.cmd-input:focus {
  outline: none;
  background: #ffffff;
  border-color: var(--teal-600);
}

.action-circle {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
  flex: none;
}

.action-circle.mic.active {
  background: #c9473f;
  box-shadow: 0 0 0 6px rgba(201, 71, 63, 0.18);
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
