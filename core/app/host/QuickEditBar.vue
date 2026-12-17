<script setup lang="ts">
/**
 * The side panel's "Change" tab: a chat about the widget's look and behaviour.
 *
 * Each message goes to the Wizard without opening it (`quickEditBridge.ts`);
 * the card shows the result as soon as the package is saved. Answers,
 * questions about new rights and Undo appear as replies. The conversation
 * lives in `quickEditChat.ts`, so closing the panel keeps it and its Undo.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import BrandMark from "@sdk/brand/BrandMark.vue";
import { detectMcpClients, getMcpServerStatus, setMcpServerEnabled } from "@sdk/mcp/mcpServerApi";
import { buildMcpSetupPrompt } from "@sdk/mcp/mcpServerLogic";
import { tauriWidgetCapabilityTransport } from "../extension-host/tauriWidgetCapabilityTransport";
import {
  MAX_QUICK_EDIT_FILES,
  MAX_QUICK_EDIT_IMAGE_BYTES,
  MAX_QUICK_EDIT_IMAGES,
  QUICK_EDIT_IMAGE_TYPES,
  isQuickEditTextFile,
  type QuickEditImage,
  type QuickEditTextFile,
} from "@sdk";
import type { QuickEditTarget } from "./quickEditBridge";
import {
  agentAutoApply,
  cancelChange,
  changeChatFor,
  resetChangeChat,
  noteInChange,
  sendChange,
  setAgentAutoApply,
  watchAgentDrafts,
  type ChangeFollowUp,
} from "./quickEditChat";
import { widgetAgentPrompt } from "./widgetAgentPrompt";
import { WIDGET_WIZARD_ID } from "./builtinWidgetIds";
import { widgetWindowInstanceId } from "./widgetWindow";

const props = defineProps<{
  /** The widget this card shows: its package, or a built-in still in its original form. */
  target: QuickEditTarget;
  /** The card's instance: its conversation survives the panel closing. */
  sessionKey: string;
  title: string;
}>();

const emit = defineEmits<{
  "open-in-wizard": [target: QuickEditTarget];
  "open-ai-settings": [];
}>();

const chat = computed(() => changeChatFor(props.sessionKey));
const draft = ref("");
const input = ref<HTMLTextAreaElement | null>(null);
const messages = ref<HTMLOListElement | null>(null);

/**
 * Which model makes the change. The Wizard's own list, read for the Wizard's
 * window (its connections are bound there), set-up models only. Remembered
 * for every card; the Wizard falls back to its default if it disappears.
 */
type ModelOption = { value: string; label: string; provider: string };
const MODEL_KEY = "kavibay.quickEdit.model";
const models = ref<ModelOption[]>([]);
const model = ref(localStorage.getItem(MODEL_KEY) ?? "");
void (tauriWidgetCapabilityTransport.wizardModels(widgetWindowInstanceId(WIDGET_WIZARD_ID)) as Promise<
  { id: string; label: string; provider: string; configured: boolean; authoringDefault?: boolean }[]
>)
  .then((all) => {
    const usable = all.filter((each) => each.configured);
    models.value = usable.map((each) => ({ value: each.id, label: each.label, provider: each.provider }));
    if (!usable.some((each) => each.id === model.value)) {
      model.value = (usable.find((each) => each.authoringDefault) ?? usable[0])?.id ?? "";
    }
  })
  .catch(() => undefined);
function pickModel(value: string | number) {
  model.value = String(value);
  localStorage.setItem(MODEL_KEY, model.value);
}

/** Starting points for an empty chat; they fill the field, the person finishes the sentence. */
const IDEAS = ["Make it more compact", "Use a calmer colour", "Larger text", "A different layout"];
function useIdea(idea: string) {
  draft.value = idea;
  void nextTick(() => {
    fitInput();
    const field = input.value;
    field?.focus();
    field?.setSelectionRange(idea.length, idea.length);
  });
}

/** One line to start; grows with the text up to its max-height. */
function fitInput() {
  const field = input.value;
  if (!field) return;
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}
watch(draft, (text) => {
  if (!text) void nextTick(fitInput);
});

/** The "+" menu: open state, closed by a click anywhere else. */
const menuOpen = ref(false);
const menuEl = ref<HTMLElement | null>(null);
function onOutside(event: PointerEvent) {
  if (!menuEl.value?.contains(event.target as Node)) menuOpen.value = false;
}
watch(menuOpen, (open) => {
  if (open) window.addEventListener("pointerdown", onOutside, true);
  else window.removeEventListener("pointerdown", onOutside, true);
});

/** Seconds since the request went out, as m:ss, while it runs. */
const now = ref(Date.now());
const ticker = setInterval(() => (now.value = Date.now()), 1000);
const elapsed = computed(() => {
  const since = chat.value.pending?.startedAt ?? now.value;
  const seconds = Math.max(0, Math.floor((now.value - since) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
});
const working = computed(() => chat.value.pending !== null);
const lastDone = computed(() => chat.value.done[chat.value.done.length - 1]);

const canSend = computed(
  () => !working.value && !reading.value && (draft.value.trim().length > 0 || images.value.length + files.value.length > 0),
);

function send(follow: ChangeFollowUp = {}) {
  const answering = Boolean(follow.undoOf || follow.approveOf || follow.declineOf || follow.applyDraft || follow.discardDraft);
  if (working.value || (!answering && !canSend.value)) return;
  void sendChange(
    chat.value,
    props.target,
    answering ? "" : draft.value,
    model.value,
    follow,
    answering ? undefined : { images: images.value, files: files.value },
  );
  if (!answering) {
    draft.value = "";
    images.value = [];
    files.value = [];
    attachError.value = "";
  }
}

/**
 * Screenshots and mockups go to the model as images; text files (CSV, JSON,
 * Markdown, code…) are read and put under the sentence. Picked, pasted or
 * dropped.
 */
const fileInput = ref<HTMLInputElement | null>(null);
const images = ref<QuickEditImage[]>([]);
const files = ref<QuickEditTextFile[]>([]);
const reading = ref(false);
const attachError = ref("");
const dragging = ref(false);
/** Text files above this are refused before they are read; long ones are cut later. */
const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

function readFile(file: File, as: "dataUrl" | "text"): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = reader.onabort = () => reject(new Error("read_failed"));
    if (as === "text") reader.readAsText(file);
    else reader.readAsDataURL(file);
  });
}

async function attach(list: File[]) {
  if (reading.value || !list.length) return;
  reading.value = true;
  attachError.value = "";
  try {
    for (const file of list) {
      try {
        if (file.type.startsWith("image/") && file.type !== "image/svg+xml") {
          if (images.value.length >= MAX_QUICK_EDIT_IMAGES) attachError.value = `At most ${MAX_QUICK_EDIT_IMAGES} images per message.`;
          else if (!QUICK_EDIT_IMAGE_TYPES.includes(file.type)) attachError.value = "Images must be PNG, JPEG, WebP or GIF.";
          else if (file.size > MAX_QUICK_EDIT_IMAGE_BYTES) attachError.value = `${file.name} is larger than 4 MB.`;
          else {
            const url = await readFile(file, "dataUrl");
            const at = url.indexOf("base64,");
            if (at < 0) throw new Error("read_failed");
            images.value.push({ name: file.name, mediaType: file.type, data: url.slice(at + 7) });
          }
        } else if (isQuickEditTextFile(file)) {
          if (files.value.length >= MAX_QUICK_EDIT_FILES) attachError.value = `At most ${MAX_QUICK_EDIT_FILES} files per message.`;
          else if (file.size > MAX_TEXT_FILE_BYTES) attachError.value = `${file.name} is larger than 2 MB.`;
          else files.value.push({ name: file.name, text: await readFile(file, "text") });
        } else {
          attachError.value = `${file.name}: only images and text files (CSV, JSON, Markdown, code…) can be attached.`;
        }
      } catch {
        attachError.value = `Could not read ${file.name}.`;
      }
    }
  } finally {
    reading.value = false;
  }
}

function onFilePicked(event: Event) {
  const picker = event.target as HTMLInputElement;
  void attach(Array.from(picker.files ?? []));
  // Cleared, or picking the same file twice in a row does nothing.
  picker.value = "";
}

function onPaste(event: ClipboardEvent) {
  const pasted = Array.from(event.clipboardData?.files ?? []);
  if (!pasted.length) return;
  event.preventDefault();
  void attach(pasted);
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  void attach(Array.from(event.dataTransfer?.files ?? []));
}

function imageSrc(image: QuickEditImage): string {
  return `data:${image.mediaType};base64,${image.data}`;
}

/**
 * Hand the change to a coding agent instead: a prompt for Claude Code or
 * Codex, copied, that edits this widget over Kavibay's MCP server. Only for
 * a widget with a package of its own; an original has none until its first
 * change here.
 */
const agentBusy = ref(false);
async function copyForAgent() {
  const packageId = props.target.packageId;
  if (agentBusy.value) return;
  if (!packageId) {
    // An original has no package of its own yet; its first change makes one.
    noteInChange(
      chat.value,
      "This is still the original widget. Make one change here first: that gives you your own copy, which your AI agent can then edit.",
    );
    return;
  }
  agentBusy.value = true;
  const request = draft.value;
  try {
    let server = await getMcpServerStatus();
    if (!server.desiredEnabled || server.state === "stopped" || server.state === "error") {
      server = await setMcpServerEnabled(true);
    }
    if (!server.url) throw new Error("no_url");
    // Setup steps only when no agent on this computer reaches Kavibay yet.
    const connected = await detectMcpClients()
      .then((clients) => clients.some((client) => client.state === "connected"))
      .catch(() => false);
    const setup = connected ? undefined : buildMcpSetupPrompt(server.url, server.tokenRequired);
    if (!navigator.clipboard) throw new Error("no_clipboard");
    await navigator.clipboard.writeText(widgetAgentPrompt(packageId, request, setup));
    noteInChange(
      chat.value,
      request.trim()
        ? "Copied a prompt with your request for Claude Code or Codex. Paste it there; the agent changes this widget through Kavibay MCP."
        : "Copied a prompt for Claude Code or Codex. Paste it there and add what should change; the agent edits this widget through Kavibay MCP.",
    );
    draft.value = "";
  } catch {
    noteInChange(chat.value, "Could not prepare the prompt. Check Kavibay MCP in Settings.", true);
  } finally {
    agentBusy.value = false;
  }
}

function scrollToEnd() {
  void nextTick(() => {
    const list = messages.value;
    if (list) list.scrollTop = list.scrollHeight;
  });
}
watch(() => [chat.value.lines.length, working.value], scrollToEnd);
watch(working, (busy) => {
  if (!busy) void nextTick(() => input.value?.focus());
});

/**
 * The card's widget changed under the chat: an original became its copy (the
 * first change), or a copy went back to the original ("Reset to original"),
 * after which the old copy's history and Undo no longer apply.
 */
watch(
  () => props.target.packageId ?? null,
  (packageId) => {
    if (packageId) watchAgentDrafts(chat.value, packageId);
    else if (chat.value.packageId && !chat.value.pending) resetChangeChat(chat.value);
  },
  { immediate: true },
);

onMounted(() => {
  input.value?.focus();
  scrollToEnd();
});
onBeforeUnmount(() => {
  clearInterval(ticker);
  window.removeEventListener("pointerdown", onOutside, true);
});
</script>

<template>
  <div class="change" data-interactive @pointerdown.stop>
    <!-- Nothing said yet: a few starting points, picked into the field rather than sent. -->
    <div v-if="chat.lines.length === 0 && !working" class="change-empty">
      <button v-for="idea in IDEAS" :key="idea" type="button" class="change-idea" @click="useIdea(idea)">{{ idea }}</button>
    </div>
    <ol v-else ref="messages" class="change-lines" aria-label="Changes" aria-live="polite">
      <li v-for="line in chat.lines" :key="line.id" :class="`change-line change-line--${line.role}`">
        <div v-if="line.images?.length" class="change-thumbs">
          <img v-for="(image, at) in line.images" :key="at" :src="imageSrc(image)" :alt="image.name ?? 'attached image'" />
        </div>
        <div v-if="line.files?.length" class="change-files">
          <span v-for="(name, at) in line.files" :key="at" class="change-file">{{ name }}</span>
        </div>
        <p v-if="line.text" class="change-text" :class="{ 'change-text--bad': line.bad }">{{ line.text }}</p>
        <ul v-if="line.consent?.length" class="change-rights">
          <li v-for="(right, at) in line.consent" :key="at">{{ right }}</li>
        </ul>
        <div
          v-if="
            (line.consent && chat.awaitingConsent === line.requestId) ||
            line.needsModel ||
            line.openInWizard ||
            line.agentDraft ||
            (line.role === 'assistant' && line.requestId && line.requestId === lastDone)
          "
          class="change-actions"
        >
          <template v-if="line.consent && line.requestId && chat.awaitingConsent === line.requestId">
            <button type="button" class="change-button change-button--primary" :disabled="working" @click="send({ approveOf: line.requestId })">
              Allow and apply
            </button>
            <button type="button" class="change-button" :disabled="working" @click="send({ declineOf: line.requestId })">Not now</button>
          </template>
          <template v-if="line.agentDraft && target.packageId">
            <button type="button" class="change-button change-button--primary" :disabled="working" @click="send({ applyDraft: true })">Apply</button>
            <button type="button" class="change-button" @click="emit('open-in-wizard', { packageId: target.packageId })">Review in Wizard</button>
            <button type="button" class="change-button" :disabled="working" @click="send({ discardDraft: true })">Discard</button>
          </template>
          <button v-if="line.needsModel" type="button" class="change-button" @click="emit('open-ai-settings')">Connect a model</button>
          <button v-if="line.openInWizard" type="button" class="change-button" @click="emit('open-in-wizard', line.openInWizard)">
            Open in Wizard
          </button>
          <button
            v-if="line.role === 'assistant' && line.requestId && line.requestId === lastDone"
            type="button"
            class="change-button"
            :disabled="working"
            @click="send({ undoOf: line.requestId })"
          >
            Undo
          </button>
        </div>
      </li>
      <!-- The Wizard's own "Working" line: shimmering words and the time so far. -->
      <li v-if="chat.pending" class="change-line change-line--assistant">
        <p class="change-working" role="status">
          <span class="change-working-label">{{ chat.pending.message ?? (chat.pending.undo ? "Undoing…" : "Changing…") }}</span>
          <span class="change-working-elapsed" aria-hidden="true">{{ elapsed }}</span>
        </p>
      </li>
    </ol>

    <form
      class="change-composer"
      @submit.prevent="send()"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <div v-if="images.length || files.length" class="change-draft" aria-label="Attached">
        <div v-for="(image, at) in images" :key="`i${at}`" class="change-draft-item">
          <img :src="imageSrc(image)" :alt="image.name" />
          <button type="button" class="change-remove" :aria-label="`Remove ${image.name}`" v-tip="`Remove ${image.name}`" @click="images.splice(at, 1)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div v-for="(file, at) in files" :key="`f${at}`" class="change-draft-item change-draft-item--file">
          <span class="change-file">{{ file.name }}</span>
          <button type="button" class="change-remove" :aria-label="`Remove ${file.name}`" v-tip="`Remove ${file.name}`" @click="files.splice(at, 1)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>
      </div>
      <p v-if="attachError" class="change-attach-error" role="alert">{{ attachError }}</p>
      <input ref="fileInput" type="file" multiple hidden aria-label="Choose files" @change="onFilePicked" />
      <div class="change-input" :class="{ 'change-input--drop': dragging }">
        <!-- Files, model, AI agent and auto-apply: one quiet menu instead of a row of icons. -->
        <div ref="menuEl" class="change-more">
          <button
            class="change-action"
            type="button"
            aria-label="More"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            title="Files, model, AI agent"
            @click="menuOpen = !menuOpen"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </button>
          <div v-if="menuOpen" class="change-menu" role="menu" @keydown.esc.stop="menuOpen = false">
            <button type="button" role="menuitem" class="change-menu-item" :disabled="reading || working" @click="menuOpen = false; fileInput?.click()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 11-8.6 8.6a5 5 0 0 1-7-7l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" /></svg>
              <span>Attach images or files</span>
            </button>
            <button type="button" role="menuitem" class="change-menu-item" :disabled="agentBusy" @click="menuOpen = false; copyForAgent()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 17 6-6-6-6M12 19h8" /></svg>
              <span>Edit with your AI agent</span>
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              class="change-menu-item"
              :aria-checked="agentAutoApply"
              @click="setAgentAutoApply(!agentAutoApply)"
            >
              <span class="change-switch" :class="{ 'change-switch--on': agentAutoApply }" aria-hidden="true" />
              <span>Apply agent changes automatically</span>
            </button>
            <template v-if="models.length">
              <p class="change-menu-heading">Model</p>
              <button
                v-for="option in models"
                :key="option.value"
                type="button"
                role="menuitemradio"
                class="change-menu-item"
                :aria-checked="option.value === model"
                :disabled="working"
                @click="pickModel(option.value); menuOpen = false"
              >
                <BrandMark :provider="option.provider" :size="14" />
                <span>{{ option.label }}</span>
                <span v-if="option.value === model" class="change-menu-check" aria-hidden="true">✓</span>
              </button>
            </template>
          </div>
        </div>
        <textarea
          ref="input"
          v-model="draft"
          rows="1"
          maxlength="2000"
          :placeholder="`Change ${title}…`"
          aria-label="What should be different?"
          @paste="onPaste"
          @input="fitInput"
          @keydown.enter.exact="if (!$event.isComposing) { $event.preventDefault(); send(); }"
        />
        <button
          v-if="chat.pending && !chat.pending.undo"
          class="change-send change-send--stop"
          type="button"
          aria-label="Stop"
          v-tip="'Stop'"
          @click="cancelChange(chat, target)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" /></svg>
        </button>
        <button v-else class="change-send" type="submit" :disabled="!canSend" aria-label="Change it" v-tip="'Change it'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
        </button>
      </div>
      <span v-if="reading" class="change-hint" role="status">Reading files…</span>
    </form>
  </div>
</template>

<style scoped>
/* The Ask tab's look (WidgetChatPanel.vue), so both tabs read as one chat. */
.change {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}
svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
button:focus-visible {
  outline: 2px solid var(--border-strong);
  outline-offset: 2px;
}
button:disabled {
  opacity: 0.35;
  cursor: default;
}
.change-empty {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 14px 16px 4px;
}
.change-idea {
  padding: 5px 11px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border);
  color: var(--text-muted);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.change-idea:hover { background: var(--fill); color: var(--text); }
.change-lines {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 18px 16px;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.change-line {
  flex-shrink: 0;
  min-width: 0;
}
.change-line--user {
  align-self: flex-end;
  max-width: 90%;
}
.change-line--user .change-text {
  padding: 9px 12px;
  border-radius: 13px 13px 4px 13px;
  background: var(--fill);
  font-weight: 500;
}
.change-text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text);
}
.change-text--bad { color: rgb(var(--danger-rgb, 220, 38, 38)); }
.change-rights {
  margin: 6px 0 0;
  padding-left: 18px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.5;
}
.change-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}
.change-button, .change-action, .change-send {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border: 0;
  border-radius: 9px;
  font: inherit;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
/* Quiet pills under the answer they belong to, not buttons that shout. */
.change-button {
  padding: 3px 10px;
  border-radius: 999px;
  color: var(--text-muted);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border);
  font-size: 12px;
  line-height: 1.5;
}
.change-button:hover:not(:disabled), .change-action:hover:not(:disabled) {
  background: var(--fill-hover);
  color: var(--text);
}
.change-button--primary {
  color: var(--text);
  background: var(--fill);
  box-shadow: none;
  font-weight: 500;
}
.change-working {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 12px;
}
.change-working-label {
  font-weight: 500;
  color: transparent;
  background: linear-gradient(90deg, rgba(var(--fg-rgb), 0.5) 35%, rgb(var(--fg-rgb)) 50%, rgba(var(--fg-rgb), 0.5) 65%);
  background-size: 200% 100%;
  background-clip: text;
  animation: change-shimmer 1.4s linear infinite;
}
/* Fixed-width digits so the line does not jitter every tick. */
.change-working-elapsed {
  font-family: var(--font-mono, monospace);
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}
@keyframes change-shimmer {
  from { background-position: 200% 0; }
  to { background-position: 0 0; }
}
@media (prefers-reduced-motion: reduce) {
  .change-working-label {
    animation: none;
    color: var(--text-muted);
  }
}
.change-composer {
  padding: 8px 12px 12px;
  flex-shrink: 0;
}
.change-input {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  padding: 5px;
  background: var(--fill);
  border: 1px solid transparent;
  border-radius: 12px;
}
.change-input:focus-within { border-color: var(--border-strong); }
.change-input textarea {
  flex: 1;
  min-width: 0;
  align-self: center;
  padding: 4px 2px;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  line-height: 1.5;
  resize: none;
  max-height: 120px;
}
.change-input textarea::placeholder { color: var(--text-muted); }
.change-action {
  width: 28px;
  height: 28px;
  padding: 0;
  background: transparent;
  color: var(--text-muted);
}
.change-send {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  padding: 0;
  background: rgb(var(--fg-rgb));
  color: rgb(var(--surface-bg-rgb));
}
.change-send:hover:not(:disabled) { background: rgba(var(--fg-rgb), 0.85); }
.change-send--stop svg { fill: currentColor; stroke: none; }
.change-send:disabled { background: var(--fill-hover); color: var(--text-muted); opacity: 0.6; }
.change-hint {
  display: block;
  margin-top: 6px;
  font-size: 10px;
  color: var(--text-muted);
}
.change-input--drop { border-color: var(--border-strong); border-style: dashed; }
.change-thumbs, .change-files, .change-draft {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  margin-bottom: 6px;
}
.change-draft {
  justify-content: flex-start;
  max-height: 140px;
  overflow-y: auto;
  margin-bottom: 8px;
}
.change-thumbs img, .change-draft-item img {
  display: block;
  width: 64px;
  height: 64px;
  object-fit: contain;
  border-radius: 8px;
  background: var(--fill);
}
.change-file {
  display: inline-block;
  max-width: 200px;
  padding: 4px 9px;
  border-radius: 8px;
  background: var(--fill);
  color: var(--text-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.change-draft-item { position: relative; }
.change-draft-item--file .change-file { padding-right: 26px; }
.change-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  display: grid;
  width: 20px;
  height: 20px;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: rgb(var(--surface-bg-rgb));
  color: var(--text);
  cursor: pointer;
}
.change-remove svg { width: 12px; height: 12px; }
.change-draft-item--file .change-remove { top: 50%; transform: translateY(-50%); }
.change-attach-error {
  margin: 0 0 8px;
  color: rgb(var(--danger-rgb, 220, 38, 38));
  font-size: 12px;
}
.change-more { position: relative; }
/* Upward, into the chat: below the panel the desk lets clicks through to Windows. */
.change-menu {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  width: max-content;
  min-width: 230px;
  max-width: 300px;
  max-height: 320px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: rgba(var(--surface-bg-rgb), 0.98);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}
.change-menu-heading {
  margin: 6px 8px 2px;
  padding-top: 6px;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 11px;
}
.change-menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.change-menu-item:hover:not(:disabled) { background: var(--fill-hover); }
.change-menu-item svg { width: 14px; height: 14px; flex: 0 0 auto; color: var(--text-muted); }
.change-menu-check { margin-left: auto; color: var(--text-muted); }
.change-switch {
  position: relative;
  flex: 0 0 auto;
  width: 22px;
  height: 13px;
  border-radius: 999px;
  background: var(--fill-hover);
  transition: background 0.15s;
}
.change-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: rgb(var(--fg-rgb));
  transition: transform 0.15s;
}
.change-switch--on { background: rgb(var(--success-rgb, 52, 199, 89)); }
.change-switch--on::after { transform: translateX(9px); }
</style>
