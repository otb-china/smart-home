<script lang="ts">
import type {Component} from 'vue'
import type {DeviceGlyphKind} from './deviceGlyph'
import type {cards} from './home'

export type DetailCard = (typeof cards.value)[number] & {
  icon: Component
  glyph: DeviceGlyphKind
}

export interface PlugOffConfirm {
  plugId: string
  title: string
  message: string
}

const PANEL_LOADERS = {
  wall: () => import('./WallSwitch.vue'),
  vacuum: () => import('./VacuumPanel.vue'),
  lock: () => import('./LockPanel.vue'),
  presence: () => import('./PresencePanel.vue'),
  gateway: () => import('./GatewayPanel.vue'),
  plug: () => import('./PlugPanel.vue'),
  thermometer: () => import('./ThermometerPanel.vue'),
  wirelessSwitch: () => import('./WirelessSwitchPanel.vue'),
  gasGuard: () => import('./GasGuardPanel.vue'),
  bathHeater: () => import('./BathHeaterPanel.vue'),
  cooker: () => import('./CookerPanel.vue'),
  fryer: () => import('./FryerPanel.vue'),
  kettle: () => import('./KettlePanel.vue'),
  waterHeater: () => import('./WaterHeaterPanel.vue'),
  fridge: () => import('./FridgePanel.vue'),
  hood: () => import('./HoodPanel.vue'),
  dryer: () => import('./DryerPanel.vue'),
  washer: () => import('./WasherPanel.vue'),
  speaker: () => import('./SpeakerPanel.vue'),
  appliance: () => import('./AppliancePanel.vue'),
  printer: () => import('./PrinterPanel.vue')
} as const

export function panelPrefetchEntries(
  list: ReadonlyArray<{
    isPrinter?: boolean
    isVacuum?: boolean
    isPlug?: boolean
    presence?: string
    rockers?: readonly unknown[]
    isLock?: boolean
    isBathHeater?: boolean
  }>
): Array<readonly [string, () => Promise<unknown>]> {
  const result: Array<readonly [string, () => Promise<unknown>]> = []
  const push = (key: string, loader: () => Promise<unknown>) => {
    if (result.length < 5) result.push([key, loader])
  }
  if (list.some(c => c.isPrinter)) push('panel:printer', PANEL_LOADERS.printer)
  if (list.some(c => c.isVacuum)) push('panel:vacuum', PANEL_LOADERS.vacuum)
  if (list.some(c => c.isPlug)) push('panel:plug', PANEL_LOADERS.plug)
  if (list.some(c => c.presence)) push('panel:presence', PANEL_LOADERS.presence)
  if (list.some(c => (c.rockers?.length ?? 0) > 0)) push('panel:wall', PANEL_LOADERS.wall)
  if (list.some(c => c.isLock)) push('panel:lock', PANEL_LOADERS.lock)
  if (list.some(c => c.isBathHeater)) push('panel:bathHeater', PANEL_LOADERS.bathHeater)
  return result
}
</script>

<script setup lang="ts">
import {AlertTriangle} from 'lucide-vue-next'
import DeviceGlyph from './DeviceGlyph.vue'
import {lazyComponent} from './asyncComponent'
import {vSheetDismiss} from './sheetDismiss'
import {toggle, lampDisplayName, type LightItem} from './home'

const WallSwitch = lazyComponent(PANEL_LOADERS.wall)
const VacuumPanel = lazyComponent(PANEL_LOADERS.vacuum)
const LockPanel = lazyComponent(PANEL_LOADERS.lock)
const PresencePanel = lazyComponent(PANEL_LOADERS.presence)
const GatewayPanel = lazyComponent(PANEL_LOADERS.gateway)
const PlugPanel = lazyComponent(PANEL_LOADERS.plug)
const ThermometerPanel = lazyComponent(PANEL_LOADERS.thermometer)
const WirelessSwitchPanel = lazyComponent(PANEL_LOADERS.wirelessSwitch)
const GasGuardPanel = lazyComponent(PANEL_LOADERS.gasGuard)
const BathHeaterPanel = lazyComponent(PANEL_LOADERS.bathHeater)
const CookerPanel = lazyComponent(PANEL_LOADERS.cooker)
const FryerPanel = lazyComponent(PANEL_LOADERS.fryer)
const KettlePanel = lazyComponent(PANEL_LOADERS.kettle)
const WaterHeaterPanel = lazyComponent(PANEL_LOADERS.waterHeater)
const FridgePanel = lazyComponent(PANEL_LOADERS.fridge)
const HoodPanel = lazyComponent(PANEL_LOADERS.hood)
const DryerPanel = lazyComponent(PANEL_LOADERS.dryer)
const WasherPanel = lazyComponent(PANEL_LOADERS.washer)
const SpeakerPanel = lazyComponent(PANEL_LOADERS.speaker)
const AppliancePanel = lazyComponent(PANEL_LOADERS.appliance)
const PrinterPanel = lazyComponent(PANEL_LOADERS.printer)
const CapLightControl = lazyComponent(() => import('./cap/CapLightControl.vue'))
const CapExtrasSection = lazyComponent(() => import('./cap/CapExtrasSection.vue'))
const AllEntitiesDrawer = lazyComponent(() => import('./cap/AllEntitiesDrawer.vue'))
const DeviceRules = lazyComponent(() => import('./DeviceRules.vue'))

defineProps<{
  card?: DetailCard
  lamp?: LightItem
  online: boolean
  locked: boolean
  plugConfirm: PlugOffConfirm | null
}>()

const emit = defineEmits<{
  close: []
  confirmPlugOff: []
  cancelPlugOff: []
}>()
</script>

<template>
  <!-- Device Detail Drawer -->
  <WallSwitch v-if="card?.rockers.length && !lamp" :card="card" @back="emit('close')"/>
  <VacuumPanel v-else-if="card?.isVacuum" :card="card" @close="emit('close')"/>
  <LockPanel v-else-if="card?.isLock" :card="card" @close="emit('close')"/>
  <PresencePanel v-else-if="card?.presence" :card="card" @close="emit('close')"/>
  <GatewayPanel v-else-if="card?.isGateway" :card="card" @close="emit('close')"/>
  <PlugPanel v-else-if="card?.isPlug" :card="card" @close="emit('close')"/>
  <ThermometerPanel v-else-if="card?.isThermometer" :card="card" @close="emit('close')"/>
  <WirelessSwitchPanel v-else-if="card?.isWirelessSwitch" :card="card" @close="emit('close')"/>
  <GasGuardPanel v-else-if="card?.isGasGuard" :card="card" @close="emit('close')"/>
  <BathHeaterPanel v-else-if="card?.isBathHeater && !lamp" :card="card" @close="emit('close')"/>
  <CookerPanel v-else-if="card?.applianceType==='cooker'" :card="card" @close="emit('close')"/>
  <FryerPanel v-else-if="card?.fryerEntityId" :card="card" @close="emit('close')"/>
  <KettlePanel v-else-if="card?.applianceType==='kettle'" :card="card" @close="emit('close')"/>
  <WaterHeaterPanel v-else-if="card?.applianceType==='water_heater'" :card="card" @close="emit('close')"/>
  <FridgePanel v-else-if="card?.applianceType==='fridge'" :card="card" @close="emit('close')"/>
  <HoodPanel v-else-if="card?.applianceType==='hood'" :card="card" @close="emit('close')"/>
  <DryerPanel v-else-if="card?.applianceType==='dryer'" :card="card" @close="emit('close')"/>
  <WasherPanel v-else-if="card?.applianceType==='washer'" :card="card" @close="emit('close')"/>
  <SpeakerPanel v-else-if="card?.applianceType==='media' && card.glyph==='speaker'" :card="card" @close="emit('close')"/>
  <AppliancePanel v-else-if="card?.isAppliance" :card="card" @close="emit('close')"/>
  <PrinterPanel v-else-if="card?.isPrinter" :card="card" @close="emit('close')"/>
  <div v-else-if="card" class="sheet-mask device-sheet-mask" @click.self="emit('close')">
    <div v-sheet-dismiss="() => emit('close')" class="sheet-box detail-sheet" role="dialog" aria-modal="true" :aria-label="card.name">
      <div class="sheet-sticky-top">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="detail-head">
          <span class="detail-icon" :class="{active:card.active && !!lamp, glyph:!lamp}">
            <DeviceGlyph v-if="!lamp" :kind="card.glyph" :active="card.active"/>
            <component v-else :is="card.icon" :size="20" :stroke-width="1.9"/>
          </span>
          <div class="detail-meta">
            <h3>{{lamp ? lampDisplayName(card, lamp) : card.name}}</h3>
            <small>{{card.room}} · {{card.brand}} · {{card.items.length + (card.fryer?.rows.length ?? 0)}} 项</small>
          </div>
          <DeviceRules :card="card"/>
        </div>
      </div>

      <!-- Lamp quick controls when opened from a LightCard -->
      <div v-if="lamp" class="lamp-detail-wrap">
        <CapLightControl
          :item="lamp"
          :disabled="!online || !lamp.toggle || lamp.powerBusy"
          @power="toggle(lamp.id)"
        />
      </div>

      <AllEntitiesDrawer
        v-if="lamp"
        :items="card.items"
        :card-name="card.name"
        :card-room="card.room"
      />

      <template v-else>
        <CapExtrasSection
          :card="card"
          :online="online"
          :locked="locked"
          :collapsible="false"
        />
        <AllEntitiesDrawer
          :items="card.items"
          :card-name="card.name"
          :card-room="card.room"
        />
      </template>
    </div>
  </div>

  <!-- Safety Confirmation Dialog before cutting power to active/hot linked device -->
  <div v-if="plugConfirm" class="plug-confirm-mask" @click.self="emit('cancelPlugOff')">
    <div class="plug-confirm-card" role="alertdialog" aria-modal="true" :aria-label="plugConfirm.title">
      <div class="plug-confirm-head">
        <span class="plug-confirm-ico" aria-hidden="true"><AlertTriangle :size="18" :stroke-width="2"/></span>
        <b>{{plugConfirm.title}}</b>
      </div>
      <p class="plug-confirm-msg">{{plugConfirm.message}}</p>
      <div class="plug-confirm-actions">
        <button type="button" class="btn-secondary" @click="emit('cancelPlugOff')">取消</button>
        <button type="button" class="btn-danger-ghost" @click="emit('confirmPlugOff')">仍要断电</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.36);
  animation: mask-fade 160ms ease;
}

.sheet-box {
  width: min(100%, 600px);
  max-height: 88dvh;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #ffffff;
  border-radius: 24px 24px 0 0;
  padding: 0 16px calc(22px + env(safe-area-inset-bottom));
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

.detail-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.detail-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.detail-icon.glyph {
  background: transparent;
  width: 42px;
  height: 42px;
}

.detail-icon.active {
  background: linear-gradient(135deg, var(--teal-700), var(--teal-500));
  color: #ffffff;
}

.detail-meta {
  flex: 1;
  min-width: 0;
}

.detail-meta h3 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 700;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-meta small {
  display: block;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.lamp-detail-wrap {
  margin-bottom: 12px;
}

.plug-confirm-mask {
  position: fixed;
  inset: 0;
  z-index: 52;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(14, 28, 30, 0.42);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

.plug-confirm-card {
  width: min(340px, 100%);
  padding: 18px 18px 16px;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-lg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.plug-confirm-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.plug-confirm-ico {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  background: var(--warn-bg);
  color: var(--warn-text);
  flex: none;
}

.plug-confirm-head b {
  font-size: 16px;
  font-weight: 600;
  color: var(--ink-primary);
}

.plug-confirm-msg {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.plug-confirm-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 4px;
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
