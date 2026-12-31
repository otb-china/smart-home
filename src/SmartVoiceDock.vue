<script setup lang="ts">
import {computed, onBeforeUnmount, ref} from 'vue'
import {AlertTriangle, Mic, Sparkles, X} from 'lucide-vue-next'
import {features} from './features'
import {parseSmartVoiceDraft, type PendingSmartDraft} from './smartDraft'
import {getSpeechEngineInfo, hasNativeSpeech, hasWebSpeech, startSpeechSession, type SpeechSession} from './nativeSpeech'
import VoiceWave from './VoiceWave.vue'
import type {VoiceCard, VoiceReply} from './voice'
import {voiceHomeRequest} from './voiceHome'

const props = defineProps<{
  cards: readonly VoiceCard[]
  rooms: Map<string, string>
  online: boolean
  visible: boolean
  homeReply?: VoiceReply
}>()

const emit = defineEmits<{
  'update:homeReply': [reply: VoiceReply | undefined]
  openDraft: [draft: PendingSmartDraft]
  parsingChange: [parsing: boolean]
}>()

const aiParsing = ref(false)
const aiListening = ref(false)
const aiHolding = ref(false)
const aiCancelling = ref(false)
const aiStopping = ref(false)
const aiTranscript = ref('')
const aiError = ref('')
const aiVoiceLevel = ref(0)
const aiVoiceBars = ref<number[]>([0, 0, 0, 0, 0])
let aiSession: SpeechSession | null = null
let aiTailTimer: number | undefined
let aiAborted = false
let aiPointerId: number | null = null
let aiPressStart = 0
let aiPressY = 0
let aiTapStopping = false

const canUseAiVoice = computed(() => hasNativeSpeech() || hasWebSpeech())

const aiBarLabel = computed(() => {
  if (!props.online) return '中枢未连接'
  if (aiParsing.value) return features.cloudAI ? 'AI 正在生成规则…' : '正在生成规则…'
  if (aiStopping.value) return '识别中…'
  if (aiCancelling.value) return '松开取消'
  if (aiHolding.value && aiListening.value) return '松开生成 · 上滑取消'
  if (aiListening.value) return '正在聆听 · 轻点生成'
  return '说出智能规则'
})

function setParsing(next: boolean) {
  aiParsing.value = next
  emit('parsingChange', next)
}

function clearAiTail() {
  if (aiTailTimer !== undefined) {
    window.clearTimeout(aiTailTimer)
    aiTailTimer = undefined
  }
}

function cancelAiVoice() {
  clearAiTail()
  aiHolding.value = false
  aiCancelling.value = false
  aiStopping.value = false
  aiPointerId = null
  aiTapStopping = false
  if (aiSession) {
    aiAborted = true
    const cur = aiSession
    aiSession = null
    cur.cancel()
  }
  aiListening.value = false
  aiTranscript.value = ''
  aiVoiceLevel.value = 0
  aiVoiceBars.value = [0, 0, 0, 0, 0]
}

function finishAiVoice(withTail = false) {
  aiHolding.value = false
  aiCancelling.value = false
  clearAiTail()
  if (!aiSession) return
  aiStopping.value = true
  const target = aiSession
  if (withTail) {
    aiTailTimer = window.setTimeout(() => {
      aiTailTimer = undefined
      if (aiSession === target) target.stop()
    }, 220)
  } else {
    target.stop()
  }
}

async function submitText(raw: string) {
  const spoken = raw.trim()
  if (!spoken || aiParsing.value) return
  cancelAiVoice()
  aiError.value = ''
  aiTranscript.value = spoken
  setParsing(true)
  try {
    const reply = await voiceHomeRequest(spoken, props.cards, props.rooms, props.homeReply?.context?.pendingPair)
    emit('update:homeReply', reply)
    if (reply) {
      if (reply.smartDraft) emit('openDraft', reply.smartDraft)
      return
    }
    const res = await parseSmartVoiceDraft(spoken, props.cards, props.rooms, true)
    if (res.draft) {
      aiTranscript.value = ''
      emit('openDraft', res.draft)
    } else {
      aiError.value = res.error || '未能解析出规则，请换个说法再试。'
    }
  } finally {
    setParsing(false)
  }
}

function startAiVoice(): boolean {
  if (!hasNativeSpeech() && !hasWebSpeech()) {
    aiError.value = '当前环境暂不支持语音识别，可轻点下方示例体验，或在「随手开」中使用语音。'
    return false
  }
  aiError.value = ''
  aiTranscript.value = ''
  aiAborted = false
  let finalTxt = ''
  let latestTxt = ''
  try {
    const active = startSpeechSession({
      onVolume(level, bars) {
        aiVoiceLevel.value = level
        aiVoiceBars.value = bars
      },
      onPartial(text) {
        latestTxt = text.trim()
        aiTranscript.value = latestTxt
      },
      onFinal(text) {
        const c = text.trim()
        if (!c) return
        finalTxt = c
        latestTxt = c
        aiTranscript.value = c
      },
      onError(code, msg) {
        aiStopping.value = false
        if (aiAborted || code === 'aborted') {
          aiListening.value = false
          aiHolding.value = false
          aiCancelling.value = false
          if (aiSession === active) aiSession = null
          return
        }
        aiError.value = code === 'no-speech' ? '未检测到语音，请再试一次。'
          : (code === 'not-allowed' || code === 'service-not-allowed') ? '未获得麦克风权限，请先允许使用麦克风。'
            : code === 'network' ? (msg || getSpeechEngineInfo().networkHint)
              : (msg || '语音识别暂不可用，请重试或在随手开中使用。')
        aiListening.value = false
        aiHolding.value = false
        aiCancelling.value = false
        if (aiSession === active) aiSession = null
      },
      onEnd() {
        const aborted = aiAborted || aiCancelling.value
        const spoken = (finalTxt || latestTxt).trim()
        aiAborted = false
        aiStopping.value = false
        aiListening.value = false
        aiHolding.value = false
        aiCancelling.value = false
        if (aiSession === active) aiSession = null
        if (!aborted && spoken) void submitText(spoken)
      }
    }, 'zh-CN')
    aiSession = active
    aiListening.value = true
    return true
  } catch {
    aiError.value = '无法启动语音识别，请确认麦克风权限。'
    return false
  }
}

function onAiBarDown(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !props.online || aiParsing.value) return
  event.preventDefault()
  const el = event.currentTarget as HTMLElement | null
  try { el?.setPointerCapture(event.pointerId) } catch {}
  aiPointerId = event.pointerId
  aiPressStart = Date.now()
  aiPressY = event.clientY
  aiCancelling.value = false
  if (aiListening.value) {
    aiTapStopping = true
    return
  }
  aiTapStopping = false
  aiHolding.value = true
  if (!startAiVoice()) {
    aiHolding.value = false
    aiPointerId = null
  }
}

function onAiBarMove(event: PointerEvent) {
  if (aiPointerId !== event.pointerId || !aiHolding.value || !aiListening.value) return
  if (Date.now() - aiPressStart < 180) return
  aiCancelling.value = aiPressY - event.clientY > 48
}

function onAiBarUp(event: PointerEvent) {
  if (aiPointerId !== event.pointerId) return
  aiPointerId = null
  if (aiTapStopping) {
    aiTapStopping = false
    finishAiVoice()
    return
  }
  if (!aiHolding.value) return
  const elapsed = Date.now() - aiPressStart
  const shouldCancel = aiCancelling.value
  aiHolding.value = false
  aiCancelling.value = false
  if (shouldCancel) cancelAiVoice()
  else if (elapsed >= 420) finishAiVoice(true)
}

function onAiBarCancel(event: PointerEvent) {
  if (aiPointerId !== event.pointerId) return
  aiPointerId = null
  aiTapStopping = false
  if (aiCancelling.value) cancelAiVoice()
  aiHolding.value = false
  aiCancelling.value = false
}

function dismissReply() {
  emit('update:homeReply', undefined)
  aiTranscript.value = ''
}

onBeforeUnmount(cancelAiVoice)

defineExpose({submitText})
</script>

<template>
  <!-- Bottom Centered Floating Voice Capsule -->
  <div v-if="visible && (canUseAiVoice || aiTranscript || (homeReply && !aiParsing && !aiListening) || aiError)" class="smart-voice-dock">
    <div v-if="aiTranscript || (homeReply && !aiParsing && !aiListening) || aiError" class="ai-float-bubble">
      <div v-if="aiTranscript" class="ai-float-spoken">“{{aiTranscript}}”</div>

      <div v-if="homeReply && !aiParsing && !aiListening" class="ai-float-reply" role="status">
        <div class="ai-float-head">
          <span>{{homeReply.text}}</span>
          <button type="button" class="ai-float-close" aria-label="关闭回复" @click="dismissReply">
            <X :size="14" :stroke-width="2.2"/>
          </button>
        </div>
        <div v-if="homeReply.suggestions?.length || homeReply.drafts?.length" class="empty-chips">
          <button v-for="s in homeReply.suggestions" :key="s.command" class="empty-chip" type="button"
            @click="submitText(s.command)">{{s.label}}</button>
          <button v-for="(item,i) in homeReply.drafts" :key="i" class="empty-chip" type="button"
            @click="emit('openDraft', item)">查看草稿「{{item.draft.name}}」</button>
        </div>
      </div>

      <div v-if="aiError" class="sheet-alert warn">
        <AlertTriangle :size="14"/>
        <span>{{aiError}}</span>
        <button type="button" class="ai-float-close" aria-label="关闭提示" @click="aiError = ''">
          <X :size="13" :stroke-width="2.2"/>
        </button>
      </div>
    </div>

    <button
      v-if="canUseAiVoice"
      type="button"
      class="ai-voice-bar"
      :class="{active: aiListening && !aiCancelling, cancel: aiCancelling}"
      :style="aiListening && !aiCancelling ? {'--vl': aiVoiceLevel.toFixed(3)} : undefined"
      :disabled="!online || aiParsing || aiStopping"
      @pointerdown="onAiBarDown"
      @pointermove="onAiBarMove"
      @pointerup="onAiBarUp"
      @pointercancel="onAiBarCancel"
      @contextmenu.prevent
    >
      <span v-if="aiListening && !aiCancelling" class="ai-voice-glow" aria-hidden="true"></span>
      <X v-if="aiCancelling" :size="16" :stroke-width="2.3"/>
      <VoiceWave v-else-if="aiListening" :bars="aiVoiceBars" :height="18"/>
      <Sparkles v-else :size="15.5" :stroke-width="2.1" class="ai-bar-spark-ico"/>
      <span class="ai-voice-text">{{aiBarLabel}}</span>
      <Mic v-if="!aiListening && !aiCancelling" :size="15.5" :stroke-width="2.1" class="ai-bar-mic-ico"/>
    </button>
  </div>
</template>

<style scoped>
.smart-voice-dock {
  position: fixed;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  z-index: 16;
  width: min(360px, calc(100vw - 28px));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  pointer-events: none;
}

.ai-float-bubble {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border-radius: 18px;
  background: var(--surface-glass-strong);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: var(--card-ring), var(--shadow-lg);
  pointer-events: auto;
}

.ai-float-spoken {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink-primary);
}

.ai-float-reply {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13.5px;
  line-height: 1.45;
  color: var(--ink-primary);
}

.ai-float-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.ai-float-close {
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--ink-muted);
  flex: none;
}

.empty-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 7px;
}

.empty-chip {
  padding: 7px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.86);
  box-shadow: var(--card-ring), var(--shadow-xs);
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.sheet-alert {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 11px 13px;
  border-radius: 14px;
  font-size: 12.5px;
  line-height: 1.45;
}

.sheet-alert.warn {
  background: #faeeed;
  color: var(--danger-text);
}

.sheet-alert svg {
  flex: none;
  margin-top: 2px;
}

.ai-voice-bar {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  min-width: 184px;
  max-width: 100%;
  height: 48px;
  padding: 0 20px;
  border-radius: 999px;
  background: linear-gradient(135deg, #185855 0%, #1f726b 55%, #134647 100%);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    0 10px 26px rgba(17, 66, 64, 0.28),
    0 2px 6px rgba(17, 66, 64, 0.14);
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
  touch-action: none;
  pointer-events: auto;
  transition: background 180ms ease, box-shadow 90ms linear, transform 140ms var(--ease-out);
}

.ai-voice-bar > * {
  position: relative;
  z-index: 1;
}

.ai-bar-spark-ico {
  color: #fde3a7;
  flex: none;
}

.ai-bar-mic-ico {
  opacity: 0.88;
  flex: none;
}

.ai-voice-bar.active {
  background: linear-gradient(135deg, #114544 0%, #1a6761 60%, #124b4a 100%);
  color: #ffffff;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.22),
    0 0 0 calc(4px + var(--vl, 0) * 11px) rgba(38, 174, 155, calc(0.18 + var(--vl, 0) * 0.24)),
    0 10px 26px rgba(17, 66, 64, 0.3);
}

.ai-voice-glow {
  position: absolute !important;
  inset: 0;
  z-index: 0 !important;
  border-radius: inherit;
  pointer-events: none;
  background: radial-gradient(
    ellipse 68% 120% at 50% 50%,
    rgba(96, 224, 202, calc(0.08 + var(--vl, 0) * 0.34)),
    rgba(96, 224, 202, 0) 74%
  );
  transition: opacity 70ms linear;
}

.ai-voice-text {
  white-space: nowrap;
  letter-spacing: 0.015em;
}

.ai-voice-bar.cancel {
  background: var(--danger-text);
  color: #ffffff;
  box-shadow: 0 0 0 5px rgba(190, 58, 50, 0.2), 0 10px 24px rgba(180, 70, 64, 0.26);
}
</style>
