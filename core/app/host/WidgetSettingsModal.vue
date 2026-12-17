<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch, type Component } from "vue";
import DialogCloseButton from "@sdk/ui/DialogCloseButton.vue";
import { KeyRoundIcon, PaletteIcon, PlugIcon, SlidersHorizontalIcon } from "@sdk/icons";
import { setClickThroughPaused, syncInteractiveRegions } from "../system/clickThrough";

/**
 * A widget's settings, laid out like Kavibay's own Settings: a modal with the
 * sections on the left and the chosen one on the right. The content of each
 * section is the parent's slot of the same name.
 */
export type WidgetSettingsSection = "settings" | "appearance" | "connections" | "permissions";

const props = defineProps<{ title: string; instanceId: string }>();
const section = defineModel<WidgetSettingsSection>("section", { required: true });
const emit = defineEmits<{ close: [] }>();

// What the card provides to its own settings popover, so a widget's settings
// panel works the same here.
provide("widgetInstanceId", props.instanceId);
provide("closeWidgetSettings", () => emit("close"));

const SECTIONS: { id: WidgetSettingsSection; label: string; icon: Component }[] = [
  { id: "settings", label: "Settings", icon: SlidersHorizontalIcon },
  { id: "appearance", label: "Appearance", icon: PaletteIcon },
  { id: "connections", label: "Connections", icon: PlugIcon },
  { id: "permissions", label: "Permissions", icon: KeyRoundIcon },
];

/**
 * Moved by its top strip, the title in the sidebar or the heading, like
 * Kavibay's Settings. Kept on screen; starts centred each time it opens.
 */
const offset = ref({ x: 0, y: 0 });
const dialogEl = ref<HTMLElement | null>(null);
const dialogStyle = computed(() => ({ transform: `translate(${offset.value.x}px, ${offset.value.y}px)` }));

function onMovePointerDown(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);
  const pointer = { x: event.clientX, y: event.clientY };
  const origin = { ...offset.value };
  const box = dialogEl.value?.getBoundingClientRect();
  // A 48px edge of the dialog always stays on screen, the top never above it.
  const keep = 48;
  function onMove(ev: PointerEvent) {
    let dx = ev.clientX - pointer.x;
    let dy = ev.clientY - pointer.y;
    if (box) {
      dx = Math.min(Math.max(dx, keep - box.right), window.innerWidth - keep - box.left);
      dy = Math.min(Math.max(dy, -box.top), window.innerHeight - keep - box.top);
    }
    offset.value = { x: origin.x + dx, y: origin.y + dy };
  }
  function onUp(ev: PointerEvent) {
    target.releasePointerCapture(ev.pointerId);
    target.removeEventListener("pointermove", onMove);
    target.removeEventListener("pointerup", onUp);
    target.removeEventListener("pointercancel", onUp);
    void nextTick().then(() => syncInteractiveRegions());
  }
  target.addEventListener("pointermove", onMove);
  target.addEventListener("pointerup", onUp);
  target.addEventListener("pointercancel", onUp);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopImmediatePropagation();
  emit("close");
}

function onBackdropPointerDown(event: PointerEvent) {
  if (event.target === event.currentTarget) emit("close");
}

onMounted(() => {
  setClickThroughPaused(true);
  document.addEventListener("keydown", onKeydown, true);
  void nextTick().then(() => syncInteractiveRegions());
});
onBeforeUnmount(() => {
  setClickThroughPaused(false);
  document.removeEventListener("keydown", onKeydown, true);
});
watch(section, () => void nextTick().then(() => syncInteractiveRegions()));
</script>

<template>
  <Teleport to="body">
    <div class="wsm-backdrop" data-interactive @pointerdown="onBackdropPointerDown">
      <div
        ref="dialogEl"
        class="wsm"
        :style="dialogStyle"
        data-interactive
        role="dialog"
        aria-modal="true"
        :aria-label="`${title} settings`"
        @pointerdown.stop
        @contextmenu.stop
      >
        <div class="wsm-drag" role="button" aria-label="Move" @pointerdown="onMovePointerDown" />
        <aside class="wsm-nav">
          <div class="wsm-nav-title wsm-grab" @pointerdown="onMovePointerDown">{{ title }}</div>
          <button
            v-for="item in SECTIONS"
            :key="item.id"
            type="button"
            class="wsm-nav-item"
            :class="{ 'wsm-nav-item--active': section === item.id }"
            data-icon-motion
            @click="section = item.id"
          >
            <span class="wsm-nav-tile" data-icon-tile>
              <component :is="item.icon" :size="16" animated />
            </span>
            {{ item.label }}
          </button>
        </aside>
        <section class="wsm-content">
          <DialogCloseButton class="wsm-close" label="Close" @click="emit('close')" />
          <div class="wsm-body">
            <h2 class="wsm-heading wsm-grab" @pointerdown="onMovePointerDown">{{ SECTIONS.find((item) => item.id === section)?.label }}</h2>
            <slot :name="section" />
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.wsm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  pointer-events: auto;
  background: rgba(0, 0, 0, 0.35);
}

.wsm {
  position: relative;
  display: flex;
  width: min(720px, calc(100vw - 48px));
  height: min(520px, calc(100vh - 48px));
  border-radius: var(--surface-radius, 16px);
  /* Opaque like Kavibay's Settings: a reading surface over the widgets. */
  background: rgb(var(--surface-bg-rgb));
  border: 1px solid rgba(var(--fg-rgb), 0.12);
  box-shadow: var(--surface-box-shadow);
  overflow: hidden;
  color: rgba(var(--fg-rgb), 0.92);
}

/* 12px strip on the top edge, as on Kavibay's Settings and the cards. */
.wsm-drag {
  position: absolute;
  top: -6px;
  left: 0;
  right: 0;
  z-index: 3;
  height: 12px;
  cursor: grab;
  touch-action: none;
}
.wsm-grab {
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.wsm-drag:active,
.wsm-grab:active {
  cursor: grabbing;
}

.wsm-nav {
  width: 200px;
  flex-shrink: 0;
  padding: 16px 10px;
  border-right: 1px solid rgba(var(--fg-rgb), 0.1);
  background: rgba(0, 0, 0, 0.18);
  overflow-y: auto;
}

.wsm-nav-title {
  padding: 4px 10px 10px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: rgba(var(--fg-rgb), 0.4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wsm-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 9px 10px;
  border: none;
  border-radius: 30px;
  corner-shape: var(--surface-corner-shape, round);
  background: transparent;
  color: rgba(var(--fg-rgb), 0.75);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.wsm-nav-tile {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  margin: -4px 0 -4px -3px;
  border-radius: 7px;
  color: var(--icon-tile-fg, currentColor);
  background: var(--icon-tile-bg, rgba(var(--fg-rgb), 0.08));
}

.wsm-nav-item--active,
.wsm-nav-item:focus-visible {
  outline: none;
  background: var(--row-selected-sheen), var(--row-selected-bg);
  box-shadow: var(--row-selected-rim), var(--row-selected-shadow);
  color: rgba(var(--fg-rgb), 0.95);
}

.wsm-nav-item:hover:not(.wsm-nav-item--active):not(:focus-visible) {
  background: rgba(var(--fg-rgb), 0.06);
  color: rgba(var(--fg-rgb), 0.95);
}

.wsm-content {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.wsm-body {
  flex: 1;
  min-height: 0;
  padding: 24px 24px 24px 28px;
  overflow-y: auto;
}

.wsm-heading {
  margin: 0 0 16px;
  font-size: 18px;
  font-weight: 600;
  color: rgba(var(--fg-rgb), 0.95);
}

.wsm-close {
  position: absolute;
  top: 12px;
  right: 14px;
  z-index: 2;
}

/* The forms inside were made for a narrow popover; give them the room. */
.wsm-body :deep(.config) {
  padding: 0;
  height: auto;
  max-width: 420px;
}
.wsm-body :deep(.appearance) {
  padding: 0;
  max-width: 420px;
}
</style>
