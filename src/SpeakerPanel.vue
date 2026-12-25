<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch, type Component} from 'vue'
import {
  X, Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, BellOff,
  MicOff, Moon, Megaphone, Sparkles, ChevronDown
} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import {
  busy, status, toggle, controlMedia,
  playSpeakerText, executeSpeakerDirective, stopSpeakerAlarm,
  type cards, type MediaItem
} from './home'
import {vSheetDismiss} from './sheetDismiss'

type Card = (typeof cards.value)[number] & {icon: Component, glyph: DeviceGlyphKind}
type Item = Card['items'][number]
const props = defineProps<{card: Card}>()
const emit = defineEmits<{close: []}>()

const online = computed(() => status.value === '已连接')
const locked = computed(() => !online.value || !!busy.value)

function shortLabel(raw: string) {
  const prefix = props.card.name + ' '
  let s = raw.startsWith(prefix) ? raw.slice(prefix.length) : raw
  if (props.card.room && s.startsWith(props.card.room + ' ')) s = s.slice(props.card.room.length + 1)
  return s.replace(/^\*+\s*/, '').trim() || raw
}

// Core entities (verified from xiaomi.wifispeaker.lx06)
const mediaItem = computed(() =>
  props.card.items.find((i): i is MediaItem => !!i.media)
)
const playTextNotify = computed(() =>
  props.card.items.find(i => i.id.startsWith('notify.') && /(play_text|播放文本)/i.test(i.id + ' ' + i.name))
)
const directiveNotify = computed(() =>
  props.card.items.find(i => i.id.startsWith('notify.') && /(execute_text_directive|执行文本指令)/i.test(i.id + ' ' + i.name))
)
const stopAlarmBtn = computed(() =>
  props.card.items.find(i => i.id.startsWith('button.') && /(stop_alarm|停止闹钟)/i.test(i.id + ' ' + i.name))
)
const micMuteSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(mute|麦克风)/i.test(i.id + ' ' + i.name))
)
const sleepModeSwitch = computed(() =>
  props.card.items.find(i => i.id.startsWith('switch.') && i.toggle && /(sleep_mode|睡眠模式)/i.test(i.id + ' ' + i.name))
)

const isPlaying = computed(() => online.value && mediaItem.value?.value === 'playing')
const isPaused = computed(() => online.value && mediaItem.value?.value === 'paused')
const isSleep = computed(() => online.value && sleepModeSwitch.value?.value === 'on')
const isMicMuted = computed(() => online.value && micMuteSwitch.value?.value === 'on')
const isVolMuted = computed(() => online.value && mediaItem.value?.media.muted === true)

const statusWord = computed(() => {
  if (!online.value) return '未连接'
  if (isPlaying.value) return '播放中'
  if (isPaused.value) return '已暂停'
  if (isSleep.value) return '睡眠中'
  return '待机中'
})

// Volume slider with smooth drag preview
const volDraft = ref<number | null>(null)
const volumeVal = computed(() => {
  if (volDraft.value !== null) return volDraft.value
  return mediaItem.value?.media.volume ?? 0
})
watch(() => mediaItem.value?.media.volume, () => {
  volDraft.value = null
})

function onVolInput(e: Event) {
  volDraft.value = Number((e.target as HTMLInputElement).value)
}

function onVolCommit() {
  const v = volDraft.value
  volDraft.value = null
  if (v !== null && mediaItem.value && !locked.value) {
    void controlMedia(mediaItem.value.id, 'volume_set', v)
  }
}

function toggleVolMute() {
  if (!mediaItem.value || !mediaItem.value.media.canMute || locked.value) return
  void controlMedia(mediaItem.value.id, 'volume_mute', !isVolMuted.value)
}

// Broadcast TTS & Silent Directive
const commandText = ref('')
const feedbackMsg = ref('')
let feedbackTimer: number | undefined

function showFeedback(msg: string) {
  feedbackMsg.value = msg
  window.clearTimeout(feedbackTimer)
  feedbackTimer = window.setTimeout(() => { feedbackMsg.value = '' }, 2200)
}

onBeforeUnmount(() => {
  window.clearTimeout(feedbackTimer)
})

async function sendBroadcast() {
  const txt = commandText.value.trim()
  if (!txt || !playTextNotify.value || locked.value) return
  const ok = await playSpeakerText(playTextNotify.value.id, txt)
  if (ok) {
    commandText.value = ''
    showFeedback('已发送语音播报')
  }
}

async function sendDirective() {
  const txt = commandText.value.trim()
  if (!txt || !directiveNotify.value || locked.value) return
  const ok = await executeSpeakerDirective(directiveNotify.value.id, txt, true)
  if (ok) {
    commandText.value = ''
    showFeedback('已静默下发给小爱')
  }
}

async function onStopAlarm() {
  if (!stopAlarmBtn.value || locked.value) return
  const ok = await stopSpeakerAlarm(stopAlarmBtn.value.id)
  if (ok) showFeedback('已发送停止闹钟')
}

function isValidItem(i: Item) {
  return !['unknown', 'unavailable'].includes(i.value)
}
</script>

<template>
  <div class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box speaker-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="s-head">
          <span class="s-icon">
            <DeviceGlyph kind="speaker" :active="isPlaying"/>
          </span>
          <div class="s-meta">
            <h3>{{card.name}}</h3>
            <small>{{card.room}} · {{card.brand}}</small>
          </div>
          <button class="sheet-close" aria-label="关闭音箱面板" @click="emit('close')">
            <X :size="18"/>
          </button>
        </div>
      </div>

      <!-- Hero Status & Playback Controls -->
      <section v-if="mediaItem" class="s-hero" :class="{playing: isPlaying}">
        <div class="hero-top">
          <div class="status-line">
            <span class="status-dot" :class="{on: isPlaying}" aria-hidden="true"></span>
            <strong class="status-word">{{statusWord}}</strong>
          </div>
          <span class="vol-pill" :class="{muted: isVolMuted}">
            <VolumeX v-if="isVolMuted" :size="13"/>
            <Volume2 v-else :size="13"/>
            <span>{{isVolMuted ? '已静音' : `${volumeVal}%`}}</span>
          </span>
        </div>

        <p v-if="mediaItem.media.title" class="media-title">{{mediaItem.media.title}}</p>

        <!-- Transport Bar -->
        <div class="transport-row">
          <button
            v-if="mediaItem.media.canPrev"
            type="button"
            class="trans-btn"
            :disabled="locked"
            aria-label="上一首"
            @click="controlMedia(mediaItem.id, 'media_previous_track')"
          >
            <SkipBack :size="18"/>
          </button>

          <button
            v-if="mediaItem.media.canPlay || mediaItem.media.canPause"
            type="button"
            class="trans-btn main"
            :class="{playing: isPlaying}"
            :disabled="locked"
            :aria-label="isPlaying ? '暂停' : '播放'"
            @click="controlMedia(mediaItem.id, 'media_play_pause')"
          >
            <Pause v-if="isPlaying" :size="20" fill="currentColor"/>
            <Play v-else :size="20" fill="currentColor"/>
            <span>{{isPlaying ? '暂停' : '播放'}}</span>
          </button>

          <button
            v-if="mediaItem.media.canNext"
            type="button"
            class="trans-btn"
            :disabled="locked"
            aria-label="下一首"
            @click="controlMedia(mediaItem.id, 'media_next_track')"
          >
            <SkipForward :size="18"/>
          </button>
        </div>

        <!-- Volume Slider -->
        <div v-if="mediaItem.media.canVolume" class="vol-row" data-no-sheet-dismiss>
          <button
            v-if="mediaItem.media.canMute"
            type="button"
            class="mute-btn"
            :class="{muted: isVolMuted}"
            :disabled="locked"
            :aria-label="isVolMuted ? '取消静音' : '静音'"
            @click="toggleVolMute"
          >
            <VolumeX v-if="isVolMuted" :size="16"/>
            <Volume2 v-else :size="16"/>
          </button>
          <input
            class="vol-slider"
            type="range"
            min="0"
            max="100"
            step="1"
            :value="volumeVal"
            :disabled="locked"
            aria-label="音量"
            :style="{'--p': volumeVal + '%'}"
            @input="onVolInput"
            @change="onVolCommit"
          >
          <span class="vol-num">{{volumeVal}}%</span>
        </div>

        <!-- Stop Alarm Quick Action -->
        <button
          v-if="stopAlarmBtn"
          type="button"
          class="alarm-stop-btn"
          :disabled="locked"
          @click="onStopAlarm"
        >
          <BellOff :size="14"/>
          <span>停止闹钟</span>
        </button>
      </section>

      <!-- Broadcast TTS & Silent Directive -->
      <section v-if="playTextNotify || directiveNotify" class="s-card" data-no-sheet-dismiss>
        <div class="card-head">
          <h4>喊话与指令</h4>
          <span v-if="feedbackMsg" class="fb-tag">{{feedbackMsg}}</span>
        </div>
        <input
          v-model="commandText"
          class="msg-input"
          type="text"
          maxlength="120"
          :disabled="locked"
          placeholder="输入要播报的内容，或让小爱执行的指令…"
          @keydown.enter.prevent="directiveNotify ? sendDirective() : sendBroadcast()"
        >
        <div class="msg-actions">
          <button
            v-if="playTextNotify"
            type="button"
            class="msg-btn"
            :disabled="locked || !commandText.trim()"
            @click="sendBroadcast"
          >
            <Megaphone :size="15"/>
            <span>播报语音</span>
          </button>
          <button
            v-if="directiveNotify"
            type="button"
            class="msg-btn primary"
            :disabled="locked || !commandText.trim()"
            @click="sendDirective"
          >
            <Sparkles :size="15"/>
            <span>静默执行</span>
          </button>
        </div>
      </section>

      <!-- Practical Toggles: Mic Mute + Sleep Mode -->
      <section v-if="micMuteSwitch || sleepModeSwitch" class="s-card toggle-card">
        <div v-if="micMuteSwitch" class="toggle-row">
          <span class="t-icon" :class="{on: isMicMuted}"><MicOff :size="16"/></span>
          <div class="t-copy">
            <b>麦克风静音</b>
            <small>开启后暂停语音唤醒</small>
          </div>
          <button
            type="button"
            class="switch-track"
            :class="{on: isMicMuted}"
            role="switch"
            :aria-checked="isMicMuted"
            :disabled="locked"
            @click="toggle(micMuteSwitch.id)"
          ><i/></button>
        </div>

        <div v-if="sleepModeSwitch" class="toggle-row">
          <span class="t-icon" :class="{on: isSleep}"><Moon :size="16"/></span>
          <div class="t-copy">
            <b>睡眠模式</b>
            <small>夜间柔和灯光与低音量</small>
          </div>
          <button
            type="button"
            class="switch-track"
            :class="{on: isSleep}"
            role="switch"
            :aria-checked="isSleep"
            :disabled="locked"
            @click="toggle(sleepModeSwitch.id)"
          ><i/></button>
        </div>
      </section>

      <!-- Slim Collapsible All Raw Entities -->
      <details class="all-entities">
        <summary>全部状态 ({{card.items.length}})<ChevronDown :size="13"/></summary>
        <div class="raw-list">
          <div v-for="i in card.items" :key="i.id" class="raw-row">
            <span class="raw-name">{{shortLabel(i.name)}}</span>
            <b class="raw-val">{{isValidItem(i) ? i.display : '—'}}</b>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.speaker-sheet {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(20px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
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

.s-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.s-icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  flex: none;
}

.s-meta {
  flex: 1;
  min-width: 0;
}

.s-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
}

.s-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  color: var(--ink-muted);
}

.sheet-close {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: #f2f3f5;
  color: var(--ink-secondary);
  flex: none;
}

/* Hero Status & Playback */
.s-hero {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 15px 15px 14px;
  border-radius: 20px;
  background: #f4f7f7;
}

.s-hero.playing {
  background: linear-gradient(180deg, #eef8f6 0%, #e6f4f1 100%);
}

.hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.status-line {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #9aa7ab;
}

.status-dot.on {
  background: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(31, 133, 120, 0.2);
}

.status-word {
  font-size: 18px;
  font-weight: 700;
  color: var(--ink-primary);
}

.vol-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  background: #ffffff;
  color: var(--teal-800);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.vol-pill.muted {
  color: var(--ink-muted);
}

.media-title {
  margin: -4px 0 0;
  font-size: 13px;
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.transport-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.trans-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 46px;
  height: 44px;
  border-radius: 14px;
  background: #ffffff;
  color: var(--ink-primary);
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.05);
  flex: none;
}

.trans-btn.main {
  flex: 1;
  width: auto;
  font-size: 14.5px;
  font-weight: 600;
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.trans-btn:disabled {
  opacity: 0.45;
}

.vol-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.85);
}

.mute-btn {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #eef3f3;
  color: var(--teal-800);
  flex: none;
}

.mute-btn.muted {
  background: #f2ebe4;
  color: #b56a12;
}

.vol-slider {
  flex: 1;
  min-width: 0;
  height: 6px;
  border-radius: 999px;
  appearance: none;
  -webkit-appearance: none;
  background: linear-gradient(90deg, var(--teal-600) 0%, var(--teal-600) var(--p, 0%), #dfe6e7 var(--p, 0%), #dfe6e7 100%);
  outline: none;
}

.vol-slider::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ffffff;
  border: 2px solid var(--teal-600);
  box-shadow: 0 2px 6px rgba(15, 36, 38, 0.16);
}

.vol-num {
  width: 36px;
  text-align: right;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
  flex: none;
}

.alarm-stop-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  border-radius: 11px;
  background: #ffffff;
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.04);
}

.alarm-stop-btn:disabled {
  opacity: 0.45;
}

/* Cards */
.s-card {
  flex: none;
  padding: 13px 14px;
  border-radius: 18px;
  background: #f5f7f8;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.card-head h4 {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
}

.fb-tag {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--teal-700);
}

.msg-input {
  width: 100%;
  box-sizing: border-box;
  height: 40px;
  padding: 0 12px;
  border: 1px solid rgba(20, 56, 60, 0.08);
  border-radius: 12px;
  background: #ffffff;
  font-size: 13.5px;
  color: var(--ink-primary);
  outline: none;
}

.msg-input:focus {
  border-color: var(--teal-600);
}

.msg-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.msg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 40px;
  border-radius: 12px;
  background: #ffffff;
  color: var(--ink-primary);
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 36, 38, 0.05);
}

.msg-btn.primary {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-600));
  color: #ffffff;
  box-shadow: var(--shadow-teal);
}

.msg-btn:disabled {
  opacity: 0.45;
  box-shadow: none;
}

/* Switches */
.toggle-card {
  gap: 0;
  padding: 4px 14px;
}

.toggle-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 0;
}

.toggle-row + .toggle-row {
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.t-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: #ffffff;
  color: var(--ink-muted);
  flex: none;
}

.t-icon.on {
  background: #e2f2ee;
  color: var(--teal-700);
}

.t-copy {
  flex: 1;
  min-width: 0;
}

.t-copy b {
  display: block;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-primary);
}

.t-copy small {
  display: block;
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.switch-track {
  position: relative;
  width: 46px;
  height: 27px;
  padding: 2px;
  border-radius: 999px;
  background: #d4dcde;
  transition: background-color 180ms ease;
  flex: none;
}

.switch-track.on {
  background: var(--teal-600);
}

.switch-track i {
  display: block;
  width: 23px;
  height: 23px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  transform: translateX(0);
  transition: transform 180ms var(--ease-out);
}

.switch-track.on i {
  transform: translateX(19px);
}

.switch-track:disabled {
  opacity: 0.45;
}

/* Collapsible All Entities */
.all-entities {
  flex: none;
  padding: 2px 0 0;
  border-radius: 14px;
  transition: background-color 180ms ease, padding 180ms ease;
}

.all-entities[open] {
  background: #f5f7f8;
  padding: 10px 12px;
}

.all-entities summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--ink-muted);
  opacity: 0.78;
  cursor: pointer;
  list-style: none;
}

.all-entities[open] summary {
  justify-content: space-between;
  padding: 0;
  opacity: 1;
}

.all-entities summary::-webkit-details-marker {
  display: none;
}

.all-entities summary svg {
  transition: transform 180ms ease;
}

.all-entities[open] summary svg {
  transform: rotate(180deg);
}

.raw-list {
  margin-top: 8px;
}

.raw-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 0;
  font-size: 12.5px;
  border-top: 1px solid rgba(20, 56, 60, 0.06);
}

.raw-name {
  color: var(--ink-secondary);
  flex-shrink: 0;
}

.raw-val {
  color: var(--ink-primary);
  font-weight: 600;
  text-align: right;
  word-break: break-word;
}

@keyframes mask-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes sheet-rise {
  from { opacity: 0; transform: translateY(36px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
