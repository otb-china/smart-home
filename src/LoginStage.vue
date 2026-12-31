<script setup lang="ts">
import {ref} from 'vue'
import {Home, RefreshCw} from 'lucide-vue-next'
import logo from './assets/qiguang.png?inline'
import {securePage, hubAddress} from './hub'
import {home, login, remember, status, switchingAccount} from './home'

defineProps<{
  appVersion: string
}>()

const address = ref(home)
const addressError = ref('')

function submitAddress() {
  if (!hubAddress(address.value)) {
    addressError.value = securePage && /^http:/i.test(address.value.trim())
      ? '当前网页使用 HTTPS，无法连接 HTTP 中枢。请使用支持 HTTPS 和 WSS 的中枢地址。'
      : '请填写完整的中枢根地址，包含协议和所需端口，不含账号、路径或参数。'
    return
  }
  addressError.value = ''
  void login(address.value)
}
</script>

<template>
  <section class="login-stage" aria-label="连接家庭中枢">
    <div class="login-main">
      <div class="login-brand">
        <div class="login-emblem" aria-hidden="true">
          <img :src="logo" alt="" width="40" height="40">
        </div>
        <div class="login-title">
          <h1>栖光</h1>
          <span class="login-pinyin" aria-hidden="true">Qīguāng</span>
        </div>
        <p class="login-sub">连接家庭中枢，一处掌控家中设备</p>
      </div>

      <div v-if="switchingAccount" class="login-card login-switching" role="status">
        <RefreshCw :size="18" class="spinning"/>
        <span>正在切换账号…</span>
      </div>

      <div v-else-if="home" class="login-card">
        <div class="login-hub">
          <span class="login-hub-ico" aria-hidden="true"><Home :size="17" :stroke-width="2"/></span>
          <div class="login-hub-copy">
            <b>家庭中枢</b>
            <small>{{home}}</small>
          </div>
        </div>

        <label class="login-remember">
          <span class="login-remember-copy">
            <b>记住此设备</b>
            <small>仅限个人设备</small>
          </span>
          <input
            v-model="remember"
            class="switch-input"
            type="checkbox"
            role="switch"
            :disabled="status!=='未连接'"
          >
        </label>

        <button class="login-cta" :disabled="status!=='未连接'" @click="login()">
          <RefreshCw v-if="status!=='未连接'" :size="16" class="spinning"/>
          <span>{{status==='未连接' ? '连接 Home Assistant' : status + '…'}}</span>
        </button>
      </div>

      <form v-else class="login-card" @submit.prevent="submitAddress">
        <label class="login-field-label" for="hub">Home Assistant 中枢地址</label>
        <input
          id="hub"
          class="login-input"
          v-model="address"
          inputmode="url"
          autocapitalize="none"
          autocomplete="off"
          spellcheck="false"
          :placeholder="securePage?'https://ha.example.com':'http://homeassistant.local:8123'"
          @input="addressError=''"
        >
        <p class="login-tip">只填写自己信任的 HA 地址。{{securePage?'需使用支持 HTTPS 与 WSS 的地址，并允许本站跨域访问。':'请先确认手机能直接打开该地址。'}}</p>
        <p v-if="addressError" role="alert" class="login-error">{{addressError}}</p>

        <label class="login-remember">
          <span class="login-remember-copy">
            <b>记住此设备</b>
            <small>仅限个人设备</small>
          </span>
          <input
            v-model="remember"
            class="switch-input"
            type="checkbox"
            role="switch"
            :disabled="status!=='未连接'"
          >
        </label>

        <button class="login-cta" :disabled="status!=='未连接'">
          <RefreshCw v-if="status!=='未连接'" :size="16" class="spinning"/>
          <span>{{status==='未连接' ? '前往授权' : status + '…'}}</span>
        </button>
      </form>
    </div>

    <footer class="login-foot">v{{appVersion}}</footer>
  </section>
</template>

<style scoped>
/* Login Stage (Centered Minimalist Welcome) */
.login-stage {
  flex: 1;
  width: 100%;
  max-width: 392px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

.login-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-bottom: 6vh;
}

.login-brand {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  margin-bottom: 26px;
}

.login-brand::before {
  content: '';
  position: absolute;
  top: -22px;
  width: 172px;
  height: 172px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(24, 108, 102, 0.14) 0%, rgba(223, 142, 34, 0.08) 48%, transparent 72%);
  pointer-events: none;
  z-index: 0;
}

.login-emblem {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 68px;
  height: 68px;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 12px 28px rgba(17, 68, 66, 0.1);
  margin-bottom: 16px;
}

.login-emblem img {
  display: block;
}

.login-title {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
}

.login-title h1 {
  margin: 0;
  font-size: 27px;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.15;
  color: var(--ink-primary);
}

.login-pinyin {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--teal-800);
  opacity: 0.82;
}

.login-sub {
  position: relative;
  z-index: 1;
  margin: 8px 0 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.login-card {
  display: flex;
  flex-direction: column;
  border-radius: 24px;
  padding: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), 0 10px 30px rgba(17, 68, 66, 0.07);
}

.login-switching {
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 26px 20px;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.login-hub {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 2px 2px 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.login-hub-ico {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--ok-bg);
  color: var(--ok-text);
}

.login-hub-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.login-hub-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.25;
}

.login-hub-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.login-remember {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 2px 18px;
  cursor: pointer;
}

.login-remember-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.login-remember-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
  line-height: 1.25;
}

.login-remember-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.login-field-label {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.login-input {
  width: 100%;
  border: 1px solid var(--border-default);
  border-radius: 14px;
  padding: 12px 14px;
  font-size: 15px;
  color: var(--ink-primary);
  background: var(--surface-soft);
  transition: border-color var(--t-fast) ease, box-shadow var(--t-fast) ease;
}

.login-input:focus {
  outline: none;
  border-color: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(24, 108, 102, 0.14);
}

.login-tip {
  margin: 8px 0 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-muted);
}

.login-error {
  margin: 6px 0 4px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--danger-bg);
  color: var(--danger-text);
  font-size: 12.5px;
  line-height: 1.45;
}

.login-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 48px;
  border-radius: var(--radius-pill);
  background: linear-gradient(142deg, #185855 0%, #1e6e68 52%, #134546 100%);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 8px 20px rgba(17, 68, 66, 0.22);
  transition: transform 140ms var(--ease-out), opacity 140ms ease;
}

.login-cta:active:not(:disabled) {
  transform: scale(0.985);
}

.login-cta:disabled {
  opacity: 0.65;
}

.login-foot {
  text-align: center;
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.03em;
  color: var(--ink-muted);
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

.switch-input {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 42px;
  height: 24px;
  margin: 0;
  border-radius: var(--radius-pill);
  background: #d5e0e0;
  cursor: pointer;
  transition: background-color var(--t-fast) ease;
}

.switch-input::after {
  content: '';
  position: absolute;
  top: 2.5px;
  left: 2.5px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 3.5px rgba(0, 0, 0, 0.16);
  transition: transform var(--t-base) var(--ease-out);
}

.switch-input:checked {
  background: var(--teal-700);
}

.switch-input:checked::after {
  transform: translateX(18px);
}

.spinning {
  animation: sync-spin 1.1s linear infinite;
}

@keyframes sync-spin {
  to { transform: rotate(360deg); }
}
</style>
