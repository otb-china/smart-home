<script setup lang="ts">
import {Home, ExternalLink, RefreshCw, LogOut, ChevronRight} from 'lucide-vue-next'
import {vSheetDismiss} from './sheetDismiss'

defineProps<{
  open: boolean
  accountName: string
  home: string
  brandCounts: ReadonlyArray<{id: string, name: string, count: number}>
  totalDevices: number
  roomCount: number
  status: string
  switchingAccount: boolean
}>()

const emit = defineEmits<{
  close: []
  switchAccount: []
  logout: []
}>()
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="acc-mask device-sheet-mask" @click.self="emit('close')">
      <section
        v-sheet-dismiss="() => emit('close')"
        class="acc-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="账号与中枢"
      >
        <div class="sheet-sticky-top">
          <div class="sheet-grabber" aria-hidden="true"></div>
        </div>

        <div class="acc-info-card">
          <span class="acc-avatar" aria-hidden="true">
            <Home :size="19" :stroke-width="2"/>
          </span>
          <div class="acc-info-copy">
            <div class="acc-info-top">
              <b>{{accountName || 'Home Assistant'}}</b>
              <a
                v-if="home"
                class="acc-ha-pill"
                :href="home+'/config/integrations'"
                target="_blank"
                rel="noopener noreferrer"
                @click="emit('close')"
              >
                <span>管理 HA</span>
                <ExternalLink :size="11"/>
              </a>
            </div>
            <small v-if="home">{{home}}</small>
          </div>
        </div>

        <div v-if="brandCounts.length" class="acc-brands-card">
          <div class="acc-brands-head">
            <b>已接入品牌</b>
            <small>{{totalDevices}} 设备<template v-if="roomCount > 0"> · {{roomCount}} 房间</template> · {{brandCounts.length}} 品牌</small>
          </div>
          <div class="acc-brand-chips">
            <span v-for="p in brandCounts" :key="p.id" class="acc-brand-chip">
              <span>{{p.name}}</span>
              <b>{{p.count}}</b>
            </span>
          </div>
        </div>

        <div class="acc-actions-card">
          <button
            type="button"
            class="acc-row"
            :disabled="status==='退出中' || switchingAccount"
            @click="emit('switchAccount')"
          >
            <span class="setting-icon tone-teal"><RefreshCw :size="16" :stroke-width="2" :class="{spinning:switchingAccount}"/></span>
            <span class="acc-row-copy">
              <b>切换账号</b>
              <small>授权新账号后再切换，取消不退出</small>
            </span>
            <ChevronRight :size="16" class="chevron"/>
          </button>

          <button
            type="button"
            class="acc-row danger"
            :disabled="status==='连接中' || status==='退出中'"
            @click="emit('logout')"
          >
            <span class="setting-icon tone-danger"><LogOut :size="16" :stroke-width="2"/></span>
            <span class="acc-row-copy">
              <b>退出登录</b>
              <small>清除当前设备的授权会话</small>
            </span>
            <ChevronRight :size="16" class="chevron"/>
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
/* Account & Hub Action Sheet */
.acc-mask {
  position: fixed;
  inset: 0;
  z-index: 25;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.34);
  animation: acc-fade 160ms ease;
}

.acc-sheet {
  width: min(100%, 600px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #f3f6f6;
  border-radius: 26px 26px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior: contain;
  animation: acc-rise 220ms var(--ease-out);
}

.acc-sheet .sheet-sticky-top {
  padding: 10px 16px 4px;
  background: rgba(243, 246, 246, 0.92);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
}

.sheet-grabber {
  width: 36px;
  height: 4px;
  border-radius: 4px;
  background: #e2e4e7;
  margin: 0 auto 10px;
  flex: none;
}

.acc-sheet .sheet-grabber {
  margin: 0 auto;
}

.acc-info-card {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 14px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
}

.acc-avatar {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(142deg, #185855, #1e6e68);
  color: #ffffff;
  flex: none;
}

.acc-info-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.acc-info-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.acc-info-copy b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acc-ha-pill {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 3.5px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;
}

.acc-ha-pill:hover {
  text-decoration: none;
  opacity: 0.88;
}

.acc-info-copy small {
  font-size: 12px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.acc-actions-card {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
}

.acc-brands-card {
  flex: none;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  padding: 13px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.acc-brands-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.acc-brands-head b {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.acc-brands-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.acc-brand-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.acc-brand-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border-radius: 999px;
  background: #f3f6f6;
  font-size: 12.5px;
  color: var(--ink-secondary);
}

.acc-brand-chip b {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--teal-700);
  font-variant-numeric: tabular-nums;
}

.acc-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 13px 14px;
  text-align: left;
  text-decoration: none;
  color: inherit;
  transition: background-color 140ms ease;
}

.acc-row:hover {
  text-decoration: none;
}

.acc-row + .acc-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 58px;
  right: 14px;
  height: 1px;
  background: var(--border-subtle);
}

.acc-row:active:not(:disabled) {
  transform: none;
}

.acc-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.acc-row-copy b {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.acc-row.danger .acc-row-copy b {
  color: var(--danger-text);
}

.acc-row-copy small {
  font-size: 12px;
  color: var(--ink-muted);
}

.setting-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: #edf4f3;
  color: var(--teal-700);
  flex: none;
}

.setting-icon.tone-teal {
  background: #eaf5f2;
  color: #19665e;
}

.setting-icon.tone-danger {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.chevron {
  color: var(--ink-muted);
  opacity: 0.58;
  transition: transform var(--t-base) var(--ease-out);
}

.spinning {
  animation: sync-spin 1.1s linear infinite;
}

@keyframes sync-spin {
  to { transform: rotate(360deg); }
}

@keyframes acc-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes acc-rise {
  from { transform: translateY(28px); opacity: 0.7; }
  to { transform: translateY(0); opacity: 1; }
}

@media (max-width: 385px) {
  .setting-icon {
    width: 30px;
    height: 30px;
    border-radius: 9px;
  }
}
</style>
