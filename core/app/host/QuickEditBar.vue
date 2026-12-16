<script setup lang="ts">
/**
 * "What should be different?" on the card itself.
 *
 * One line to type a change into, sent to the Wizard without opening it
 * (`quickEditBridge.ts`). The card shows the result as soon as the package is
 * saved, and every change can be undone from here, newest first.
 */
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import type { QuickEditStatus } from "@sdk";
import { newQuickEditId, onQuickEditStatus, sendQuickEdit } from "./quickEditBridge";

const props = defineProps<{
  /** The widget this card shows: its package, or a built-in still in its original form. */
  target: { packageId?: string; builtin?: string };
}>();

const emit = defineEmits<{
  close: [];
  "open-in-wizard": [target: { packageId?: string; builtin?: string }];
  "open-ai-settings": [];
}>();

const text = ref("");
const input = ref<HTMLInputElement | null>(null);
/** The request in flight, or the last one answered. */
const current = ref<{ id: string; undo: boolean } | null>(null);
const status = ref<QuickEditStatus | null>(null);
/** Changes that can still be taken back, oldest first. */
const done = ref<string[]>([]);
let watchdog: ReturnType<typeof setTimeout> | undefined;

const working = () => status.value?.state === "working" || (current.value !== null && status.value === null);

/** A model turn can take a while; only silence from the Wizard itself is a failure. */
function armWatchdog(id: string, ms: number) {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => {
    if (current.value?.id !== id || (status.value && status.value.state !== "working")) return;
    status.value = {
      requestId: id,
      state: "failed",
      message: "The Wizard did not answer. Try again, or open the widget in the Wizard.",
      openInWizard: props.target,
    };
  }, ms);
}

const stop = onQuickEditStatus((next) => {
  if (next.requestId !== current.value?.id) return;
  status.value = next;
  if (next.state === "working") {
    // Started: from here on the model's own time limit applies.
    armWatchdog(next.requestId, 5 * 60_000);
    return;
  }
  clearTimeout(watchdog);
  if (next.state === "done" && next.canUndo) {
    done.value.push(next.requestId);
    text.value = "";
  }
  if (next.state === "undone") done.value.pop();
  void nextTick(() => input.value?.focus());
});

async function send(undoOf?: string) {
  if (working()) return;
  const request = text.value.trim();
  if (!undoOf && !request) return;
  const id = newQuickEditId();
  current.value = { id, undo: Boolean(undoOf) };
  status.value = null;
  // The Wizard's window may have to start first; it says "working" once it has.
  armWatchdog(id, 30_000);
  try {
    await sendQuickEdit({
      requestId: id,
      ...props.target,
      text: undoOf ? "" : request,
      ...(undoOf ? { undoOf } : {}),
    });
  } catch {
    clearTimeout(watchdog);
    status.value = {
      requestId: id,
      state: "failed",
      message: "The Wizard could not be reached.",
      openInWizard: props.target,
    };
  }
}

function undoLast() {
  const last = done.value[done.value.length - 1];
  if (last) void send(last);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.stopPropagation();
    emit("close");
  } else if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    void send();
  }
}

onMounted(() => input.value?.focus());
onBeforeUnmount(() => {
  stop();
  clearTimeout(watchdog);
});
</script>

<template>
  <div class="quick-edit" data-interactive @pointerdown.stop>
    <div class="quick-edit-row">
      <input
        ref="input"
        v-model="text"
        class="quick-edit-input"
        type="text"
        placeholder="What should be different?"
        aria-label="What should be different?"
        maxlength="2000"
        :disabled="working()"
        @keydown="onKeydown"
      />
      <button
        type="button"
        class="quick-edit-btn quick-edit-btn--primary"
        :disabled="working() || !text.trim()"
        aria-label="Change it"
        title="Change it (Enter)"
        @click="send()"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
      </button>
      <button type="button" class="quick-edit-btn" aria-label="Close" title="Close (Esc)" @click="emit('close')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
      </button>
    </div>
    <p v-if="working()" class="quick-edit-status" role="status">
      <span class="quick-edit-spinner" aria-hidden="true"></span>
      {{ status?.message ?? (current?.undo ? "Undoing…" : "Changing…") }}
    </p>
    <p
      v-else-if="status"
      class="quick-edit-status"
      :class="{ 'quick-edit-status--bad': status.state === 'failed' }"
      role="status"
    >
      <span class="quick-edit-message">{{ status.message }}</span>
      <button v-if="status.needsModel" type="button" class="quick-edit-link" @click="emit('open-ai-settings')">
        Connect a model
      </button>
      <button
        v-if="status.openInWizard"
        type="button"
        class="quick-edit-link"
        @click="emit('open-in-wizard', status.openInWizard)"
      >
        Open in Wizard
      </button>
    </p>
    <p v-if="done.length && !working()" class="quick-edit-status quick-edit-status--quiet">
      <button type="button" class="quick-edit-link" @click="undoLast">
        Undo{{ done.length > 1 ? ` (${done.length})` : "" }}
      </button>
    </p>
  </div>
</template>

<style scoped>
.quick-edit {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 6px;
  font-size: 12px;
}
.quick-edit-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.quick-edit-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 28px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 1px solid rgba(var(--fg-rgb), 0.14);
  border-radius: 999px;
  background: rgba(var(--fg-rgb), 0.06);
  color: rgba(var(--fg-rgb), 0.92);
  font: inherit;
  outline: none;
}
.quick-edit-input:focus { border-color: rgba(var(--fg-rgb), 0.35); }
.quick-edit-input::placeholder { color: rgba(var(--fg-rgb), 0.45); }
.quick-edit-btn {
  all: unset;
  display: grid;
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
  place-items: center;
  border-radius: 999px;
  color: rgba(var(--fg-rgb), 0.6);
  cursor: pointer;
}
.quick-edit-btn svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.quick-edit-btn:hover:not(:disabled) { background: rgba(var(--fg-rgb), 0.1); color: rgba(var(--fg-rgb), 0.95); }
.quick-edit-btn--primary { background: rgba(var(--fg-rgb), 0.12); color: rgba(var(--fg-rgb), 0.95); }
.quick-edit-btn:disabled { opacity: 0.4; cursor: default; }
.quick-edit-btn:focus-visible { outline: 1px solid rgba(var(--fg-rgb), 0.55); }
.quick-edit-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0 4px;
  color: rgba(var(--fg-rgb), 0.65);
  font-size: 11px;
  line-height: 1.4;
}
.quick-edit-status--bad { color: rgba(255, 157, 157, 0.95); }
.quick-edit-status--quiet { justify-content: flex-end; }
.quick-edit-message { flex: 1 1 auto; min-width: 0; }
.quick-edit-link {
  all: unset;
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(var(--fg-rgb), 0.1);
  color: rgba(var(--fg-rgb), 0.92);
  cursor: pointer;
}
.quick-edit-link:hover { background: rgba(var(--fg-rgb), 0.18); }
.quick-edit-link:focus-visible { outline: 1px solid rgba(var(--fg-rgb), 0.55); }
.quick-edit-spinner {
  width: 10px;
  height: 10px;
  border: 1.5px solid rgba(var(--fg-rgb), 0.25);
  border-top-color: rgba(var(--fg-rgb), 0.85);
  border-radius: 50%;
  animation: quick-edit-spin 0.8s linear infinite;
}
@keyframes quick-edit-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .quick-edit-spinner { animation-duration: 2.4s; }
}
</style>
