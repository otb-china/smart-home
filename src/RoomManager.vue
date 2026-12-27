<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, watch} from 'vue'
import {ChevronLeft, Plus, Check, X, Trash2, GripVertical, Pencil} from 'lucide-vue-next'
import type {Group, Source} from './rooms'

type SourceEntry = Source & {count: number}

type DragPayload =
  | {kind: 'source', key: string, source: Source, count: number, fromGroup?: string}
  | {kind: 'group', groupName: string, count: number, memberCount: number}

type DropTarget =
  | {kind: 'group', groupName: string}
  | {kind: 'source', key: string, name: string}
  | {kind: 'detach'}

const props = defineProps<{groups: Group[], sources: Map<string, SourceEntry>}>()
const emit = defineEmits<{save: [groups: Group[]], back: []}>()

const creating = ref(false)
const name = ref('')
const selected = ref<string[]>([])
const renaming = ref<string | null>(null)
const renameDraft = ref('')
const renameInput = ref<HTMLInputElement | null>(null)
const confirming = ref('')
const feedback = ref('')
let confirmTimer: number | undefined
let feedbackTimer: number | undefined

const groupedKeys = computed(() => new Set(props.groups.flatMap(g => g.members.map(m => m.key))))
const unmergedSources = computed(() =>
  [...props.sources.values()].filter(s => !groupedKeys.value.has(s.key))
)

const options = computed(() =>
  [...props.sources.values()].map(source => ({
    ...source,
    owner: props.groups.find(g => g.members.some(m => m.key === source.key))?.name
  }))
)

const problem = computed(() => {
  if (changed.value) return '房间分组已更新，请返回后重新操作'
  const label = name.value.trim()
  if (!label) return '请输入房间名称'
  if (label === '全屋' || props.groups.some(g => g.name === label)) return '名称已使用'
  if (selected.value.length < 2) return '请至少选择 2 个来源'
  if (selected.value.some(key => !options.value.some(s => s.key === key && !s.owner))) return '来源已变化，请重选'
  return ''
})

const renameProblem = computed(() => {
  if (!renaming.value) return ''
  const label = renameDraft.value.trim()
  if (!label) return '请输入房间名称'
  if (label === '全屋' || props.groups.some(g => g.name !== renaming.value && g.name === label)) {
    return '名称已使用'
  }
  return ''
})

// A remote change can update groups while the create form or inline rename is open.
const changed = ref(false)
watch(() => JSON.stringify(props.groups), () => {
  if (creating.value) changed.value = true
  if (renaming.value && !props.groups.some(g => g.name === renaming.value)) renaming.value = null
})

function totalCount(group: Group) {
  return group.members.reduce((sum, m) => sum + (props.sources.get(m.key)?.count ?? 0), 0)
}

function shortRoomName(raw: string): string {
  const trimmed = raw.trim()
  return trimmed.split(/\s+/).pop() || trimmed || '合并房间'
}

function uniqueGroupName(raw: string, existing: Group[]): string {
  const base = shortRoomName(raw).slice(0, 26)
  const used = new Set(existing.map(g => g.name))
  if (base && base !== '全屋' && !used.has(base)) return base
  const stem = !base || base === '全屋' ? '房间' : base
  let n = 2
  while (used.has(`${stem} ${n}`)) n++
  return `${stem} ${n}`
}

function flashFeedback(msg: string) {
  feedback.value = msg
  window.clearTimeout(feedbackTimer)
  feedbackTimer = window.setTimeout(() => { feedback.value = '' }, 2200)
}

function openCreate() {
  if (Date.now() < suppressClickUntil) return
  confirming.value = ''
  renaming.value = null
  changed.value = false
  name.value = ''
  selected.value = []
  creating.value = true
}

function submit() {
  if (problem.value || !creating.value) return
  const members = options.value
    .filter(s => selected.value.includes(s.key))
    .map(({key, name, brand}) => ({key, name, brand}))
  emit('save', [...props.groups, {name: name.value.trim(), members}])
  creating.value = false
}

function startRename(group: Group) {
  if (Date.now() < suppressClickUntil) return
  confirming.value = ''
  renaming.value = group.name
  renameDraft.value = group.name
  void nextTick(() => {
    renameInput.value?.focus()
    renameInput.value?.select()
  })
}

function cancelRename() {
  renaming.value = null
}

function commitRename(group: Group) {
  if (renameProblem.value) {
    flashFeedback(renameProblem.value)
    return
  }
  const nextName = renameDraft.value.trim()
  renaming.value = null
  if (nextName === group.name) return
  emit('save', props.groups.map(g => g.name === group.name ? {name: nextName, members: g.members} : g))
  flashFeedback(`已改名为「${nextName}」`)
}

function split(group: Group) {
  if (confirming.value !== group.name) {
    confirming.value = group.name
    window.clearTimeout(confirmTimer)
    confirmTimer = window.setTimeout(() => { confirming.value = '' }, 3000)
    return
  }
  window.clearTimeout(confirmTimer)
  confirming.value = ''
  emit('save', props.groups.filter(g => g !== group))
  flashFeedback(`已解除「${group.name}」合并`)
}

// ── Unified Pointer Drag-to-Merge & Drag-out-to-Split ──
const activeDrag = ref<DragPayload | null>(null)
const dragX = ref(0)
const dragY = ref(0)
const hoverTarget = ref<DropTarget | null>(null)

let pending: {
  payload: DragPayload
  pointerId: number
  pointerType: string
  startX: number
  startY: number
  immediate: boolean
} | null = null
let holdTimer: number | undefined
let scrollRaf = 0
let suppressClickUntil = 0

function clearHoldTimer() {
  if (holdTimer !== undefined) {
    window.clearTimeout(holdTimer)
    holdTimer = undefined
  }
}

function stopAutoScroll() {
  if (scrollRaf) {
    window.cancelAnimationFrame(scrollRaf)
    scrollRaf = 0
  }
}

function canDropOn(drag: DragPayload, target: DropTarget): boolean {
  if (target.kind === 'detach') {
    return drag.kind === 'source' && !!drag.fromGroup
  }
  if (target.kind === 'group') {
    if (drag.kind === 'group') return drag.groupName !== target.groupName
    return drag.fromGroup !== target.groupName
  }
  // target.kind === 'source'
  if (drag.kind === 'source') return drag.key !== target.key
  return true
}

function hitTestTarget(x: number, y: number, drag: DragPayload): DropTarget | null {
  const els = document.elementsFromPoint(x, y)
  for (const el of els) {
    const node = (el as HTMLElement).closest?.('[data-drop-kind]') as HTMLElement | null
    if (!node) continue
    const kind = node.dataset.dropKind
    if (kind === 'group' && node.dataset.dropId) {
      const t: DropTarget = {kind: 'group', groupName: node.dataset.dropId}
      if (canDropOn(drag, t)) return t
    } else if (kind === 'source' && node.dataset.dropId) {
      const t: DropTarget = {kind: 'source', key: node.dataset.dropId, name: node.dataset.dropName || ''}
      if (canDropOn(drag, t)) return t
    } else if (kind === 'detach') {
      const t: DropTarget = {kind: 'detach'}
      if (canDropOn(drag, t)) return t
    }
  }
  return null
}

function removeMemberFromGroups(list: Group[], key: string): Group[] {
  const out: Group[] = []
  for (const g of list) {
    const members = g.members.filter(m => m.key !== key)
    if (members.length >= 2) out.push({name: g.name, members})
  }
  return out
}

function applyDrop(drag: DragPayload, target: DropTarget) {
  if (!canDropOn(drag, target)) return

  if (drag.kind === 'source') {
    const member: Source = {key: drag.source.key, name: drag.source.name, brand: drag.source.brand}
    if (target.kind === 'detach') {
      const next = removeMemberFromGroups(props.groups, drag.key)
      emit('save', next)
      flashFeedback(`已将「${drag.source.name}」移出分组`)
      return
    }
    const cleaned = removeMemberFromGroups(props.groups, drag.key)
    if (target.kind === 'group') {
      const next = cleaned.map(g =>
        g.name === target.groupName && !g.members.some(m => m.key === member.key)
          ? {name: g.name, members: [...g.members, member]}
          : g
      )
      emit('save', next)
      flashFeedback(`已加入「${target.groupName}」`)
      return
    }
    // Merge source onto unmerged source
    const targetSrc = props.sources.get(target.key)
    if (!targetSrc) return
    const targetMember: Source = {key: targetSrc.key, name: targetSrc.name, brand: targetSrc.brand}
    const newName = uniqueGroupName(targetSrc.name, cleaned)
    emit('save', [...cleaned, {name: newName, members: [targetMember, member]}])
    flashFeedback(`已合并为「${newName}」`)
    return
  }

  // drag.kind === 'group'
  const srcGroup = props.groups.find(g => g.name === drag.groupName)
  if (!srcGroup) return

  if (target.kind === 'group') {
    const next = props.groups
      .filter(g => g.name !== drag.groupName)
      .map(g => {
        if (g.name !== target.groupName) return g
        const existingKeys = new Set(g.members.map(m => m.key))
        const added = srcGroup.members.filter(m => !existingKeys.has(m.key))
        return {name: g.name, members: [...g.members, ...added]}
      })
    emit('save', next)
    flashFeedback(`已合并至「${target.groupName}」`)
    return
  }

  if (target.kind === 'source') {
    const targetSrc = props.sources.get(target.key)
    if (!targetSrc) return
    const targetMember: Source = {key: targetSrc.key, name: targetSrc.name, brand: targetSrc.brand}
    const next = props.groups.map(g =>
      g.name === drag.groupName && !g.members.some(m => m.key === targetMember.key)
        ? {name: g.name, members: [...g.members, targetMember]}
        : g
    )
    emit('save', next)
    flashFeedback(`已将「${targetSrc.name}」加入「${drag.groupName}」`)
  }
}

function tickAutoScroll() {
  scrollRaf = 0
  if (!activeDrag.value) return
  const edge = 68
  const vh = window.innerHeight
  let dy = 0
  if (dragY.value < edge) dy = -Math.ceil(((edge - dragY.value) / edge) * 10)
  else if (dragY.value > vh - edge) dy = Math.ceil(((dragY.value - (vh - edge)) / edge) * 10)
  if (dy !== 0) {
    window.scrollBy(0, dy)
    hoverTarget.value = hitTestTarget(dragX.value, dragY.value, activeDrag.value)
  }
  scrollRaf = window.requestAnimationFrame(tickAutoScroll)
}

function engageDrag(payload: DragPayload, x: number, y: number) {
  confirming.value = ''
  activeDrag.value = payload
  dragX.value = x
  dragY.value = y
  hoverTarget.value = hitTestTarget(x, y, payload)
  try { navigator.vibrate?.(12) } catch { /* ignore */ }
  if (!scrollRaf) scrollRaf = window.requestAnimationFrame(tickAutoScroll)
}

function onWindowPointerMove(event: PointerEvent) {
  if (!pending || event.pointerId !== pending.pointerId) return
  const dx = event.clientX - pending.startX
  const dy = event.clientY - pending.startY
  const dist = Math.hypot(dx, dy)

  if (!activeDrag.value) {
    if (pending.pointerType === 'mouse' || pending.immediate) {
      if (dist >= 6) {
        clearHoldTimer()
        engageDrag(pending.payload, event.clientX, event.clientY)
      }
    } else if (dist > 9) {
      // Touch scroll gesture: cancel long-press cleanly so scrolling never feels sticky.
      endDrag(true)
    }
    return
  }

  dragX.value = event.clientX
  dragY.value = event.clientY
  hoverTarget.value = hitTestTarget(event.clientX, event.clientY, activeDrag.value)
}

function onWindowTouchMove(event: TouchEvent) {
  if (activeDrag.value || pending?.immediate) {
    event.preventDefault()
  }
}

function onWindowPointerUp(event: PointerEvent) {
  if (!pending || event.pointerId !== pending.pointerId) return
  endDrag(false)
}

function onWindowPointerCancel(event: PointerEvent) {
  if (!pending || event.pointerId !== pending.pointerId) return
  endDrag(true)
}

function detachWindowListeners() {
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerCancel)
  window.removeEventListener('touchmove', onWindowTouchMove)
}

function endDrag(cancelled: boolean) {
  clearHoldTimer()
  stopAutoScroll()
  detachWindowListeners()
  const drag = activeDrag.value
  const target = hoverTarget.value
  pending = null
  activeDrag.value = null
  hoverTarget.value = null
  if (drag) {
    suppressClickUntil = Date.now() + 260
    if (!cancelled && target) {
      try { navigator.vibrate?.(16) } catch { /* ignore */ }
      applyDrop(drag, target)
    }
  }
}

function startPointerDrag(event: PointerEvent, payload: DragPayload, immediate = false) {
  if (creating.value || renaming.value !== null || !event.isPrimary || event.button !== 0) return
  if (immediate) event.preventDefault()
  clearHoldTimer()
  detachWindowListeners()
  pending = {
    payload,
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    startX: event.clientX,
    startY: event.clientY,
    immediate
  }
  window.addEventListener('pointermove', onWindowPointerMove, {passive: true})
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerCancel)
  window.addEventListener('touchmove', onWindowTouchMove, {passive: false})

  if (event.pointerType !== 'mouse' && !immediate) {
    const startX = event.clientX
    const startY = event.clientY
    holdTimer = window.setTimeout(() => {
      holdTimer = undefined
      if (pending && !activeDrag.value) {
        engageDrag(pending.payload, startX, startY)
      }
    }, 210)
  }
}

function isDraggingSource(key: string): boolean {
  return activeDrag.value?.kind === 'source' && activeDrag.value.key === key
}

function isDraggingGroup(groupName: string): boolean {
  return activeDrag.value?.kind === 'group' && activeDrag.value.groupName === groupName
}

function isDropGroup(groupName: string): boolean {
  return hoverTarget.value?.kind === 'group' && hoverTarget.value.groupName === groupName
}

function isDropSource(key: string): boolean {
  return hoverTarget.value?.kind === 'source' && hoverTarget.value.key === key
}

const showDetachZone = computed(() =>
  activeDrag.value?.kind === 'source' && !!activeDrag.value.fromGroup
)

const dragGuideText = computed(() => {
  if (!activeDrag.value || !hoverTarget.value) return ''
  if (hoverTarget.value.kind === 'detach') return '松手移出分组，恢复为独立房间'
  if (hoverTarget.value.kind === 'group') return `松手加入「${hoverTarget.value.groupName}」`
  if (hoverTarget.value.kind === 'source') return `松手与「${hoverTarget.value.name}」合并分组`
  return ''
})

onBeforeUnmount(() => {
  window.clearTimeout(confirmTimer)
  window.clearTimeout(feedbackTimer)
  endDrag(true)
})
</script>

<template>
  <div class="manager" :class="{'is-dragging': !!activeDrag}">
    <!-- Compact 1-row header -->
    <div class="head-bar">
      <button
        type="button"
        class="back-icon"
        :aria-label="!creating ? '返回我的' : '返回房间列表'"
        @click="!creating ? emit('back') : (creating = false)"
      >
        <ChevronLeft :size="20" :stroke-width="2.1"/>
      </button>
      <h2>{{!creating ? '房间' : '新建合并'}}</h2>
      <button v-if="!creating" type="button" class="head-action" @click="openCreate">
        <Plus :size="15" :stroke-width="2.4"/>合并
      </button>
      <button v-else type="button" class="head-action" :disabled="!!problem" @click="submit">
        保存
      </button>
    </div>

    <template v-if="!creating">
      <div v-if="dragGuideText || feedback" class="guide-strip" :class="{active: !!dragGuideText, ok: !!feedback && !dragGuideText}">
        <span>{{dragGuideText || feedback}}</span>
      </div>

      <!-- Merged Room Groups -->
      <section v-if="groups.length" class="room-section">
        <div class="sec-head">
          <h3>已合并</h3>
          <small>{{groups.length}} 组</small>
        </div>

        <div class="group-stack">
          <div
            v-for="group in groups"
            :key="group.name"
            class="group-card"
            :class="{
              dragging: isDraggingGroup(group.name),
              'drop-over': isDropGroup(group.name),
              renaming: renaming === group.name
            }"
            data-drop-kind="group"
            :data-drop-id="group.name"
            @pointerdown="startPointerDrag($event, {kind: 'group', groupName: group.name, count: totalCount(group), memberCount: group.members.length}, false)"
            @contextmenu.prevent
          >
            <div class="group-top">
              <span
                v-if="renaming !== group.name"
                class="drag-handle"
                aria-hidden="true"
                @pointerdown.stop="startPointerDrag($event, {kind: 'group', groupName: group.name, count: totalCount(group), memberCount: group.members.length}, true)"
              >
                <GripVertical :size="15" :stroke-width="2"/>
              </span>

              <form
                v-if="renaming === group.name"
                class="rename-form"
                @submit.prevent="commitRename(group)"
                @click.stop
                @pointerdown.stop
              >
                <input
                  :ref="el => { if (el) renameInput = el as HTMLInputElement }"
                  v-model="renameDraft"
                  class="rename-input"
                  maxlength="30"
                  placeholder="输入房间名称"
                  @keydown.esc.stop.prevent="cancelRename"
                >
                <button
                  type="submit"
                  class="rename-btn ok"
                  :disabled="!!renameProblem"
                  aria-label="保存名称"
                >
                  <Check :size="14" :stroke-width="2.6"/>
                </button>
                <button
                  type="button"
                  class="rename-btn"
                  aria-label="取消改名"
                  @click="cancelRename"
                >
                  <X :size="14" :stroke-width="2.2"/>
                </button>
              </form>

              <template v-else>
                <button
                  type="button"
                  class="group-title"
                  :aria-label="'重命名' + group.name"
                  @click.stop="startRename(group)"
                >
                  <b>{{group.name}}</b>
                  <small v-if="totalCount(group)">{{totalCount(group)}} 台</small>
                </button>
                <span v-if="isDropGroup(group.name)" class="drop-pill">松手加入</span>
                <div v-else class="row-actions" @click.stop @pointerdown.stop>
                  <button
                    type="button"
                    class="icon-btn"
                    :aria-label="'重命名' + group.name"
                    @click="startRename(group)"
                  >
                    <Pencil :size="14" :stroke-width="2"/>
                  </button>
                  <button
                    type="button"
                    class="split-btn"
                    :class="{confirm: confirming === group.name}"
                    :aria-label="confirming === group.name ? '确认解除' + group.name : '解除' + group.name + '合并'"
                    @click="split(group)"
                  >
                    <template v-if="confirming === group.name">确认解除</template>
                    <Trash2 v-else :size="14" :stroke-width="2"/>
                  </button>
                </div>
              </template>
            </div>

            <div class="source-tags">
              <span
                v-for="m in group.members"
                :key="m.key"
                class="source-tag draggable-tag"
                :class="{missing: !sources.has(m.key), dragging: isDraggingSource(m.key)}"
                @pointerdown.stop="startPointerDrag($event, {kind: 'source', key: m.key, source: {key: m.key, name: sources.get(m.key)?.name ?? m.name, brand: sources.get(m.key)?.brand ?? m.brand}, count: sources.get(m.key)?.count ?? 0, fromGroup: group.name}, false)"
                @contextmenu.prevent
              >
                <em>{{sources.get(m.key)?.brand ?? m.brand}}</em>
                <span>{{sources.get(m.key)?.name ?? m.name}}</span>
                <small v-if="sources.has(m.key)">{{sources.get(m.key)?.count}}</small>
              </span>
            </div>
          </div>
        </div>
      </section>

      <!-- Independent / Unmerged Rooms -->
      <section
        class="room-section detach-zone"
        :class="{
          'detach-ready': showDetachZone,
          'detach-over': hoverTarget?.kind === 'detach'
        }"
        data-drop-kind="detach"
      >
        <div class="sec-head">
          <h3>独立房间</h3>
          <small>{{unmergedSources.length}} 个</small>
        </div>

        <div v-if="showDetachZone" class="detach-banner">
          {{hoverTarget?.kind === 'detach' ? '松手移出当前分组' : '拖到此处可移出分组'}}
        </div>

        <div v-if="unmergedSources.length" class="single-grid">
          <div
            v-for="s in unmergedSources"
            :key="s.key"
            class="single-card"
            :class="{
              dragging: isDraggingSource(s.key),
              'drop-over': isDropSource(s.key)
            }"
            data-drop-kind="source"
            :data-drop-id="s.key"
            :data-drop-name="s.name"
            @pointerdown="startPointerDrag($event, {kind: 'source', key: s.key, source: {key: s.key, name: s.name, brand: s.brand}, count: s.count}, false)"
            @contextmenu.prevent
          >
            <div class="single-top">
              <b>{{s.name}}</b>
              <span
                class="drag-handle compact"
                aria-hidden="true"
                @pointerdown.stop="startPointerDrag($event, {kind: 'source', key: s.key, source: {key: s.key, name: s.name, brand: s.brand}, count: s.count}, true)"
              >
                <GripVertical :size="14" :stroke-width="2"/>
              </span>
            </div>
            <div class="single-foot">
              <span class="brand-chip">{{s.brand}}</span>
              <small>{{s.count}} 台</small>
            </div>
            <span v-if="isDropSource(s.key)" class="single-drop-badge">松手合并</span>
          </div>
        </div>
        <p v-else-if="!showDetachZone" class="all-merged-hint">全部来源房间已合并</p>
      </section>
    </template>

    <!-- Checkbox & Rename Editor -->
    <form v-else class="editor" @submit.prevent="submit">
      <div class="panel-card">
        <label class="field">
          <span class="field-title">房间名称</span>
          <input class="name-input" v-model="name" maxlength="30" placeholder="例如：厨房">
        </label>
      </div>

      <div class="panel-card">
        <div class="section-head">
          <span>选择来源房间</span>
          <small :class="{ready: selected.length >= 2}">已选 {{selected.length}}</small>
        </div>
        <div class="option-list">
          <label
            v-for="s in options"
            :key="s.key"
            class="option-row"
            :class="{taken: !!s.owner, checked: selected.includes(s.key)}"
          >
            <input class="sr-check" type="checkbox" v-model="selected" :value="s.key" :disabled="!!s.owner">
            <span class="check-dot" aria-hidden="true">
              <Check v-if="selected.includes(s.key)" :size="12" :stroke-width="3"/>
            </span>
            <span class="option-brand">{{s.brand}}</span>
            <span class="option-name">{{s.name}}</span>
            <small class="option-meta">
              {{s.owner ? '已合并至 ' + s.owner : sources.has(s.key) ? sources.get(s.key)?.count + ' 台' : '未找到'}}
            </small>
          </label>
        </div>
      </div>

      <p v-if="problem" class="form-hint">{{problem}}</p>
    </form>

    <!-- Floating Drag Ghost -->
    <Teleport to="body">
      <div
        v-if="activeDrag"
        class="drag-ghost"
        :style="{transform: `translate3d(${dragX}px, ${dragY}px, 0) translate(-50%, -50%) scale(1.04)`}"
        aria-hidden="true"
      >
        <template v-if="activeDrag.kind === 'source'">
          <em>{{activeDrag.source.brand}}</em>
          <b>{{activeDrag.source.name}}</b>
          <small v-if="activeDrag.count">{{activeDrag.count}} 台</small>
        </template>
        <template v-else>
          <em>分组</em>
          <b>{{activeDrag.groupName}}</b>
          <small>{{activeDrag.memberCount}} 项 · {{activeDrag.count}} 台</small>
        </template>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.manager {
  margin: 6px auto 0;
  max-width: 640px;
  overflow-wrap: anywhere;
  user-select: none;
  -webkit-user-select: none;
}

.manager.is-dragging {
  cursor: grabbing;
}

.head-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.back-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  box-shadow: var(--card-ring), var(--shadow-xs);
  color: var(--ink-primary);
  flex: none;
}

.head-bar h2 {
  margin: 0;
  flex: 1;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--ink-primary);
}

.head-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 7px 14px;
  border-radius: var(--radius-pill);
  background: var(--teal-700);
  color: #ffffff;
  font-size: 13px;
  font-weight: 600;
  flex: none;
}

.head-action:disabled {
  background: #cdd8da;
  color: #ffffff;
  opacity: 0.75;
}

.guide-strip {
  position: fixed;
  left: 50%;
  bottom: calc(20px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  z-index: 30;
  max-width: calc(100vw - 32px);
  padding: 8px 16px;
  border-radius: 999px;
  background: var(--ok-bg);
  color: var(--ok-text);
  font-size: 12.5px;
  font-weight: 500;
  text-align: center;
  white-space: nowrap;
  box-shadow: var(--shadow-md);
  pointer-events: none;
}

.room-section {
  margin-bottom: 16px;
}

.sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 4px 8px;
}

.sec-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.sec-head small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.group-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.group-card {
  position: relative;
  padding: 13px 14px;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  cursor: pointer;
  transition: transform 150ms var(--ease-out), box-shadow 150ms ease, opacity 150ms ease, background-color 150ms ease;
}

.group-card.dragging {
  opacity: 0.36;
  transform: scale(0.98);
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.28);
}

.group-card.drop-over {
  background: #f2faf8;
  transform: scale(1.015);
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 8px 22px rgba(25, 134, 120, 0.14);
}

.group-top {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}

.drag-handle {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 26px;
  margin-left: -4px;
  border-radius: 7px;
  color: var(--ink-muted);
  opacity: 0.55;
  cursor: grab;
  touch-action: none;
  flex: none;
}

.drag-handle.compact {
  width: 20px;
  height: 22px;
  margin-left: 0;
  margin-right: -4px;
}

.group-title {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
  text-align: left;
}

.group-title:active {
  transform: none;
}

.rename-form {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
}

.rename-input {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1.5px solid var(--teal-600);
  background: var(--surface-soft);
  color: var(--ink-primary);
  font-size: 14.5px;
  font-weight: 600;
  user-select: text;
  -webkit-user-select: text;
}

.rename-btn {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--ink-secondary);
  flex: none;
}

.rename-btn.ok {
  background: var(--teal-700);
  color: #ffffff;
}

.rename-btn.ok:disabled {
  opacity: 0.4;
}

.group-title b {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.group-title small {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.drop-pill {
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 600;
  flex: none;
}

.row-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.icon-btn,
.split-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  color: var(--ink-muted);
  font-size: 12px;
  font-weight: 600;
  transition: background-color var(--t-fast) ease, color var(--t-fast) ease;
}

.icon-btn:hover {
  background: #eef4f3;
  color: var(--teal-700);
}

.split-btn:hover {
  background: var(--danger-bg);
  color: var(--danger-text);
}

.split-btn.confirm {
  padding: 0 10px;
  background: var(--danger-bg);
  color: var(--danger-text);
}

.source-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.source-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 10px;
  background: #f0f5f4;
  font-size: 12.5px;
  line-height: 1.3;
  color: var(--ink-primary);
  transition: opacity 140ms ease, transform 140ms ease, background-color 140ms ease;
}

.source-tag.draggable-tag {
  cursor: grab;
}

.source-tag.dragging {
  opacity: 0.3;
  transform: scale(0.95);
}

.source-tag em {
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: var(--teal-700);
}

.source-tag small {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.source-tag.missing {
  opacity: 0.6;
}

/* Detach Zone & Independent Rooms 2-Column Grid */
.detach-zone {
  border-radius: 22px;
  border: 1.5px solid transparent;
  transition: background-color 160ms ease, border-color 160ms ease, padding 160ms ease;
}

.detach-zone.detach-ready {
  padding: 10px;
  background: rgba(236, 245, 243, 0.55);
  border: 1.5px dashed rgba(25, 134, 120, 0.42);
}

.detach-zone.detach-over {
  background: rgba(226, 244, 240, 0.92);
  border: 1.5px solid var(--teal-600);
}

.detach-banner {
  margin-bottom: 10px;
  padding: 7px 10px;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.85);
  color: var(--teal-800);
  font-size: 12px;
  font-weight: 600;
  text-align: center;
}

.single-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.single-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 82px;
  padding: 12px 13px;
  border-radius: 18px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  cursor: pointer;
  transition: transform 150ms var(--ease-out), box-shadow 150ms ease, opacity 150ms ease, background-color 150ms ease;
}

.single-card:active:not(.dragging) {
  transform: scale(0.985);
}

.single-card.dragging {
  opacity: 0.34;
  transform: scale(0.96);
  box-shadow: inset 0 0 0 1.5px rgba(25, 94, 90, 0.28);
}

.single-card.drop-over {
  background: #f2faf8;
  transform: scale(1.025);
  box-shadow: inset 0 0 0 2px var(--teal-600), 0 8px 20px rgba(25, 134, 120, 0.16);
}

.single-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.single-top b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.single-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 10px;
}

.brand-chip {
  padding: 2px 7px;
  border-radius: 7px;
  background: #edf4f3;
  color: var(--teal-700);
  font-size: 11px;
  font-weight: 600;
}

.single-foot small {
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}

.single-drop-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--teal-700);
  color: #ffffff;
  font-size: 11px;
  font-weight: 600;
}

.all-merged-hint {
  margin: 4px 0;
  padding: 16px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.65);
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-muted);
}

/* Floating Drag Ghost */
.drag-ghost {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 60;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: inset 0 0 0 1.5px rgba(25, 134, 120, 0.4), 0 14px 32px rgba(18, 42, 46, 0.18);
  font-size: 14px;
  color: var(--ink-primary);
  white-space: nowrap;
  will-change: transform;
}

.drag-ghost em {
  font-style: normal;
  padding: 2px 7px;
  border-radius: 7px;
  background: #edf4f3;
  color: var(--teal-700);
  font-size: 11px;
  font-weight: 600;
}

.drag-ghost b {
  font-weight: 600;
}

.drag-ghost small {
  font-size: 12px;
  color: var(--ink-muted);
}

/* Editor */
.panel-card {
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--card-ring), var(--shadow-sm);
  overflow: hidden;
  margin-bottom: 10px;
  padding: 14px 16px;
}

.field {
  display: block;
}

.field-title {
  display: block;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
  margin-bottom: 8px;
}

.name-input {
  display: block;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border-default);
  border-radius: 12px;
  background: var(--surface-soft);
  font-size: 15px;
  color: var(--ink-primary);
  user-select: text;
  -webkit-user-select: text;
}

.name-input:focus {
  outline: none;
  background: #ffffff;
  border-color: var(--teal-600);
  box-shadow: 0 0 0 3px rgba(24, 134, 118, 0.12);
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.section-head small {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
}

.section-head small.ready {
  color: var(--teal-700);
}

.option-list {
  display: flex;
  flex-direction: column;
}

.option-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 11px 2px;
  cursor: pointer;
}

.option-row + .option-row {
  border-top: 1px solid var(--border-subtle);
}

.option-row.taken {
  opacity: 0.45;
  cursor: default;
}

.sr-check {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.check-dot {
  display: grid;
  place-items: center;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 1.5px solid #c3d0d3;
  background: #ffffff;
  color: #ffffff;
  flex: none;
  transition: background-color var(--t-fast) ease, border-color var(--t-fast) ease;
}

.option-row.checked .check-dot {
  background: var(--teal-600);
  border-color: var(--teal-600);
}

.option-brand {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--teal-700);
  flex: none;
}

.option-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.option-meta {
  font-size: 12px;
  color: var(--ink-muted);
  flex: none;
}

.form-hint {
  margin: 8px 4px 0;
  font-size: 12px;
  color: var(--ink-muted);
}
</style>
