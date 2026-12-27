<script setup lang="ts">
import {computed} from 'vue'
import {speakers,type ReminderSettings} from './reminders'

const settings = defineModel<ReminderSettings>({required:true})
const selected = computed(() => settings.value.mode==='speaker' ? settings.value.speaker : settings.value.mode)
const bound = computed(() => speakers.value.filter(s=>s.target.sensors.length))
function choose(value:string) {
  settings.value = {...settings.value, mode:value==='smart'||value==='phone'?value:'speaker',
    speaker:value.startsWith('notify.')?value:''}
}
function setTime(key:'start'|'end',value:string) {
  if (value) settings.value = {...settings.value,[key]:value}
}
</script>

<template>
  <div class="reminder-options">
    <label>提醒方式
      <select :value="selected" @change="choose(($event.target as HTMLSelectElement).value)">
        <option value="smart">智能提醒</option>
        <option value="phone">仅手机</option>
        <option v-if="settings.mode==='speaker' && !speakers.some(s=>s.target.notify===selected)" :value="selected" disabled>原音箱不可用</option>
        <option v-for="s in speakers" :key="s.target.notify" :value="s.target.notify">手机＋{{s.label}}</option>
      </select>
    </label>
    <template v-if="settings.mode!=='phone'">
      <small v-if="settings.mode==='smart'">手机始终推送。同房间确认有人时，最多追加一台音箱播报。
        {{bound.length ? '可联动 '+bound.map(s=>s.label).join('、') : '暂无与人在传感器同分区的音箱，当前仅手机提醒。'}}</small>
      <small v-else>同时推送手机。指定音箱不判断房间是否有人。</small>
      <label>音箱免打扰
        <span><input type="time" aria-label="免打扰开始" :value="settings.start" @change="setTime('start',($event.target as HTMLInputElement).value)"/>
        至 <input type="time" aria-label="免打扰结束" :value="settings.end" @change="setTime('end',($event.target as HTMLInputElement).value)"/></span>
      </label>
      <small>按中枢时间，起止相同表示不设时段。音箱离线、静音、睡眠或播放中会跳过。</small>
    </template>
  </div>
</template>

<style scoped>
.reminder-options{display:grid;gap:9px;color:var(--ink-primary);font-size:13px;min-width:0}
label,span{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
label{justify-content:space-between;font-weight:600}
select,input{min-width:0;border:1px solid var(--border-subtle);border-radius:10px;padding:8px 6px;color:var(--teal-700);background:var(--surface-soft);font:inherit}
select{max-width:74%}
small{color:var(--ink-muted);font-size:12px;line-height:1.6}
</style>
