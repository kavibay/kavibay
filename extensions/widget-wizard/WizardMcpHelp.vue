<script setup lang="ts">
import DialogCloseButton from "@sdk/ui/DialogCloseButton.vue";
import { computed, onUnmounted, ref, useId } from "vue";
import { holdHostDismiss } from "@sdk/hostDismiss";
import { PlugIcon } from "@sdk/icons";
import {
  connectMcpClient,
  detectMcpClients,
  getMcpServerStatus,
  retryMcpServer,
  setMcpServerEnabled,
  type McpClientId,
  type McpClientInfo,
  type McpServerStatus,
} from "@sdk/mcp/mcpServerApi";
import {
  buildClaudeCodeCommand,
  buildClaudeDesktopConfigSnippet,
  buildCodexCommand,
  buildMcpSetupPrompt,
  buildMcpUrl,
  MCP_DEFAULT_PORT,
  MCP_STATUS_POLL_MS,
  MCP_TOKEN_ENV_VAR,
  MCP_TOKEN_PLACEHOLDER,
  mcpStatusPresentationFor,
} from "@sdk/mcp/mcpServerLogic";

const emit = defineEmits<{ openSettings: [] }>();
const dialog = ref<HTMLDialogElement | null>(null);
const titleId = useId();
let releaseDismiss: (() => void) | undefined;
const status = ref<McpServerStatus | null>(null);
const requestError = ref<string | null>(null);
const pending = ref(false);
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let requestVersion = 0;

const presentation = computed(() => status.value
  ? mcpStatusPresentationFor(status.value)
  : { label: requestError.value ? "Unavailable" : "Checking…", tone: "neutral" });
const serverUrl = computed(() => status.value?.url ?? buildMcpUrl(MCP_DEFAULT_PORT));
const tokenRequired = computed(() => status.value?.tokenRequired === true);
const setupPrompt = computed(() => buildMcpSetupPrompt(serverUrl.value, tokenRequired.value));
const claudeCodeCommand = computed(() => buildClaudeCodeCommand(serverUrl.value, tokenRequired.value));
const codexCommand = computed(() => buildCodexCommand(serverUrl.value, tokenRequired.value));
/** Which text was just copied, so only that button says "Copied". */
const copied = ref<string | null>(null);
const copyError = ref<string | null>(null);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;
/** Coding agents found on this computer; `null` while looking. */
const clients = ref<McpClientInfo[] | null>(null);
const connecting = ref<McpClientId | null>(null);
const clientError = ref<string | null>(null);
const installedClients = computed(() => (clients.value ?? []).filter((c) => c.state !== "notFound"));

/** Look for Claude Code and Codex; quietly none outside the desktop app. */
async function refreshClients(): Promise<void> {
  if (!("__TAURI_INTERNALS__" in window)) {
    clients.value = [];
    return;
  }
  try {
    clients.value = await detectMcpClients();
  } catch {
    clients.value = [];
  }
}

/** One click: the agent's own CLI adds Kavibay to its user-wide config. */
async function connectClient(id: McpClientId): Promise<void> {
  if (connecting.value) return;
  connecting.value = id;
  clientError.value = null;
  try {
    const next = await connectMcpClient(id);
    clients.value = (clients.value ?? []).map((c) => (c.id === id ? next : c));
  } catch (error) {
    clientError.value = error instanceof Error ? error.message : String(error);
  } finally {
    connecting.value = null;
  }
}

function clientButtonLabel(client: McpClientInfo): string {
  if (connecting.value === client.id) return "Connecting…";
  if (client.state === "connected") return "Connected";
  if (client.state === "outdated") return "Update";
  return "Connect";
}

const busy = computed(() => pending.value || status.value?.state === "starting" || status.value?.state === "stopping");

/** Poll only while this dialog is open, without overlapping requests. */
function scheduleRefresh(): void {
  clearTimeout(pollTimer);
  if (dialog.value?.open) {
    pollTimer = setTimeout(() => void refreshStatus(), MCP_STATUS_POLL_MS);
  }
}

/** A response from before a toggle or close must not replace newer status. */
async function refreshStatus(): Promise<void> {
  if (pending.value) {
    scheduleRefresh();
    return;
  }
  const version = ++requestVersion;
  try {
    if (!("__TAURI_INTERNALS__" in window)) {
      throw new Error("Server controls are available in the Kavibay desktop app.");
    }
    const next = await getMcpServerStatus();
    if (version !== requestVersion || !dialog.value?.open) return;
    status.value = next;
    requestError.value = null;
  } catch (error) {
    if (version !== requestVersion || !dialog.value?.open) return;
    status.value = null;
    requestError.value = error instanceof Error ? error.message : String(error);
  } finally {
    if (version === requestVersion) scheduleRefresh();
  }
}

/** Keep the switch authoritative: it changes only when the backend replies. */
async function runAction(operation: () => Promise<McpServerStatus>): Promise<void> {
  if (busy.value || !status.value) return;
  clearTimeout(pollTimer);
  const version = ++requestVersion;
  pending.value = true;
  requestError.value = null;
  try {
    const next = await operation();
    if (version === requestVersion && dialog.value?.open) status.value = next;
  } catch (error) {
    if (version === requestVersion && dialog.value?.open) {
      requestError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    pending.value = false;
    scheduleRefresh();
  }
}

/** Copy and acknowledge only a successful write; a failure says so instead. */
async function copy(text: string, key: string): Promise<void> {
  clearTimeout(copiedTimer);
  copyError.value = null;
  try {
    if (!navigator.clipboard) throw new Error("Clipboard access is unavailable.");
    await navigator.clipboard.writeText(text);
    copied.value = key;
    copiedTimer = setTimeout(() => { copied.value = null; }, 1600);
  } catch (error) {
    copied.value = null;
    copyError.value = `Could not copy: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** Persist the inverse of the backend's current preference. */
function toggleServer(): void {
  const enabled = !status.value?.desiredEnabled;
  void runAction(() => setMcpServerEnabled(enabled));
}

/** Keep the cockpit open while the native dialog owns focus and Escape. */
function show(): void {
  if (!dialog.value || dialog.value.open) return;
  dialog.value.showModal();
  releaseDismiss = holdHostDismiss("wizard-mcp-help");
  status.value = null;
  requestError.value = null;
  clientError.value = null;
  void refreshStatus();
  void refreshClients();
}

/** Release the host gesture hold on every close path, including disposal. */
function release(): void {
  clearTimeout(pollTimer);
  clearTimeout(copiedTimer);
  copied.value = null;
  copyError.value = null;
  requestVersion += 1;
  releaseDismiss?.();
  releaseDismiss = undefined;
}

/** Hand off to the existing server settings after dismissing this guide. */
function openSettings(): void {
  dialog.value?.close();
  emit("openSettings");
}

onUnmounted(release);
</script>

<template>
  <div class="mcp-help">
    <button type="button" class="mcp-help-trigger" aria-haspopup="dialog" @click="show">
      <PlugIcon :size="14" />
      Use MCP
    </button>

    <dialog
      ref="dialog"
      class="mcp-help-overlay"
      data-interactive
      :aria-labelledby="titleId"
      @close="release"
      @keydown.esc.stop
      @pointerdown.stop
      @click.self="dialog?.close()"
    >
      <div class="mcp-help-card">
        <header class="mcp-help-header">
          <div>
            <h2 :id="titleId" tabindex="-1" autofocus>Use MCP</h2>
            <p>Build Kavibay widgets with your own AI client.</p>
          </div>
          <DialogCloseButton label="Close MCP guide" @click="dialog?.close()" />
        </header>

        <ol class="mcp-help-steps">
          <li>
            <div class="mcp-help-server">
              <div>
                <h3>MCP Server</h3>
                <span class="mcp-help-status" :class="`mcp-help-status--${presentation.tone}`" role="status">
                  {{ presentation.label }}{{ pending ? ' · Updating…' : '' }}
                </span>
              </div>
              <button
                type="button"
                class="mcp-help-switch"
                role="switch"
                aria-label="Enable MCP Server"
                :aria-checked="status?.desiredEnabled === true"
                :disabled="status === null || busy"
                @click="toggleServer"
              ><span /></button>
            </div>
            <p v-if="requestError || status?.lastError" class="mcp-help-error" role="alert">
              {{ requestError || status?.lastError }}
            </p>
            <button
              v-if="status?.state === 'error' && status.desiredEnabled"
              type="button"
              class="mcp-help-settings"
              :disabled="busy"
              @click="runAction(retryMcpServer)"
            >Retry connection</button>
            <p>
              Enabled by default. Keep Kavibay open while you work.
            </p>
          </li>
          <li>
            <h3>Connect your client</h3>
            <template v-if="installedClients.length">
              <p>Found on this computer. One click adds Kavibay to it:</p>
              <div v-for="client in installedClients" :key="client.id" class="mcp-help-client">
                <span>{{ client.name }}</span>
                <span v-if="client.state === 'outdated'" class="mcp-help-client-note">old address</span>
                <button
                  type="button"
                  class="mcp-help-copy"
                  :class="{ 'mcp-help-copy--primary': client.state !== 'connected' }"
                  :disabled="client.state === 'connected' || connecting !== null || tokenRequired"
                  @click="connectClient(client.id)"
                >{{ clientButtonLabel(client) }}</button>
              </div>
              <p v-if="clientError" class="mcp-help-error" role="alert">{{ clientError }}</p>
              <p v-if="tokenRequired">
                One-click connect works without a token. Turn the token off in
                MCP settings, or use the prompt below.
              </p>
              <p v-else-if="installedClients.some((c) => c.state === 'connected')">
                Start a new session in your agent to use Kavibay.
              </p>
              <p>Using another agent? Paste this prompt into it instead:</p>
            </template>
            <p v-else>
              Easiest: copy this prompt and paste it into Claude Code, Codex or
              another coding agent. It sets up the connection for you.
            </p>
            <div class="mcp-help-prompt">
              <pre><code>{{ setupPrompt }}</code></pre>
              <button
                type="button"
                class="mcp-help-copy mcp-help-copy--primary"
                @click="copy(setupPrompt, 'prompt')"
              >{{ copied === 'prompt' ? 'Copied' : 'Copy prompt' }}</button>
            </div>
            <p v-if="!status?.url">This uses the default port. Start the server to show its current address.</p>
            <p v-if="tokenRequired">
              This server requires a token. Your agent will ask for it; a lost
              token can be replaced in Settings.
            </p>
            <p v-if="copyError" class="mcp-help-error" role="alert">{{ copyError }}</p>
            <details class="mcp-help-desktop">
              <summary>Prefer the terminal? Run the command yourself</summary>
              <div class="mcp-help-address">
                <span>Claude Code</span>
                <code>{{ claudeCodeCommand }}</code>
                <button type="button" class="mcp-help-copy" @click="copy(claudeCodeCommand, 'claude')">
                  {{ copied === 'claude' ? 'Copied' : 'Copy' }}
                </button>
              </div>
              <div class="mcp-help-address">
                <span>Codex</span>
                <code>{{ codexCommand }}</code>
                <button type="button" class="mcp-help-copy" @click="copy(codexCommand, 'codex')">
                  {{ copied === 'codex' ? 'Copied' : 'Copy' }}
                </button>
              </div>
              <p v-if="tokenRequired">
                Put your token in place of <code>{{ MCP_TOKEN_PLACEHOLDER }}</code>;
                Codex reads it from <code>{{ MCP_TOKEN_ENV_VAR }}</code>.
              </p>
            </details>
            <!-- The chat app cannot take an HTTP server on localhost, so it
                 needs a bridge. Folded: most people here use Claude Code or
                 Codex, and the setup is long for the few who need it. -->
            <details class="mcp-help-desktop">
              <summary>Using the Claude Desktop chat? See how</summary>
              <p>
                It needs a small bridge and Node.js. Quit Claude from the tray
                first (a running Claude overwrites the file), add the
                <code>kavibay</code> entry to <code>mcpServers</code> in
                <code>%APPDATA%\Claude\claude_desktop_config.json</code>, then
                start Claude again.
              </p>
              <pre><code>{{ buildClaudeDesktopConfigSnippet(serverUrl, tokenRequired) }}</code></pre>
            </details>
          </li>
          <li>
            <h3>Ask for a widget</h3>
            <p>Try this in your connected client:</p>
            <blockquote>
              Use Kavibay MCP to read the authoring guide and create a habit
              tracker widget draft: three habits I tick off daily, a 7-day
              streak row per habit, and a quiet celebration when all three are
              done.
            </blockquote>
            <p>
              The draft appears in this Wizard. Open it, review the preview,
              then choose <strong>Save</strong> or <strong>Save &amp; Run</strong>.
            </p>
          </li>
        </ol>

        <footer class="mcp-help-footer">
          <span>Connect from this computer.</span>
          <button type="button" class="mcp-help-settings" @click="openSettings">
            Open MCP settings
          </button>
        </footer>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
h2[tabindex="-1"] { outline: none; }

.mcp-help {
  flex: 0 0 auto;
}

.mcp-help-trigger {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: rgba(var(--fg-rgb), 0.5);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.mcp-help-trigger:hover {
  background: rgba(var(--fg-rgb), 0.06);
  color: rgba(var(--fg-rgb), 0.85);
}

/* The top layer escapes the widget's clipping; the full viewport also keeps
   backdrop clicks inside the host's interactive region. */
.mcp-help-overlay {
  position: fixed;
  inset: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 20px;
  border: 0;
  background: transparent;
  color: rgba(var(--fg-rgb), 0.9);
  font: inherit;
  pointer-events: auto;
}

.mcp-help-overlay[open] {
  display: grid;
  place-items: center;
}

.mcp-help-overlay::backdrop {
  background: rgba(0, 0, 0, 0.45);
}

.mcp-help-card {
  box-sizing: border-box;
  width: min(480px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 24px;
  border: 1px solid rgba(var(--fg-rgb), 0.12);
  border-radius: 16px;
  background: rgb(var(--surface-bg-rgb, 28, 28, 32));
  box-shadow: 0 20px 64px rgba(0, 0, 0, 0.35);
  font-size: 12px;
  line-height: 1.6;
}

.mcp-help-header,
.mcp-help-footer {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

h2,
h3,
p {
  margin: 0;
}

h2 {
  margin-bottom: 4px;
  font-size: 18px;
  font-weight: 600;
}

h3 {
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
}

p,
.mcp-help-footer > span {
  color: rgba(var(--fg-rgb), 0.6);
}

strong {
  color: rgba(var(--fg-rgb), 0.8);
  font-weight: 500;
}

.mcp-help-steps {
  display: grid;
  gap: 20px;
  margin: 24px 0;
  padding-left: 20px;
}

.mcp-help-steps li {
  padding-left: 6px;
}

.mcp-help-steps li::marker {
  color: rgba(var(--fg-rgb), 0.4);
}

.mcp-help-server {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 8px;
}

.mcp-help-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: rgba(var(--fg-rgb), 0.6);
  font-size: 11px;
}

.mcp-help-status::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.mcp-help-status--success { color: rgb(104, 194, 144); }
.mcp-help-status--warning { color: rgb(220, 166, 80); }
.mcp-help-status--danger,
.mcp-help-error { color: rgb(228, 112, 112); }
.mcp-help-error { margin-bottom: 8px; }

.mcp-help-switch {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  width: 34px;
  height: 20px;
  padding: 3px;
  border: 0;
  border-radius: 10px;
  background: rgba(var(--fg-rgb), 0.2);
  cursor: pointer;
}

.mcp-help-switch span {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: rgb(var(--fg-rgb));
}

.mcp-help-switch[aria-checked="true"] { background: rgb(62, 142, 96); }
.mcp-help-switch[aria-checked="true"] span { transform: translateX(14px); }
.mcp-help-switch:disabled,
.mcp-help-settings:disabled { opacity: 0.45; cursor: default; }

.mcp-help-address,
blockquote {
  margin: 10px 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(var(--fg-rgb), 0.04);
}

.mcp-help-address span {
  display: block;
  margin-bottom: 2px;
  color: rgba(var(--fg-rgb), 0.45);
  font-size: 10px;
}

code {
  font-size: 11px;
  overflow-wrap: anywhere;
}

.mcp-help-desktop {
  margin: 10px 0;
}

.mcp-help-client {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0;
  padding: 8px 8px 8px 12px;
  border-radius: 8px;
  background: rgba(var(--fg-rgb), 0.04);
}

.mcp-help-client > span:first-child {
  flex: 1;
  color: rgba(var(--fg-rgb), 0.85);
}

.mcp-help-client-note {
  color: rgb(220, 166, 80);
  font-size: 11px;
}

.mcp-help-copy:disabled {
  opacity: 0.55;
  cursor: default;
}

.mcp-help-prompt {
  position: relative;
  margin: 10px 0;
}

.mcp-help-prompt pre {
  max-height: 140px;
  overflow-y: auto;
  padding-bottom: 40px;
}

.mcp-help-prompt .mcp-help-copy {
  position: absolute;
  right: 8px;
  bottom: 8px;
}

.mcp-help-address {
  position: relative;
  padding-right: 64px;
}

.mcp-help-address .mcp-help-copy {
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);
}

.mcp-help-copy {
  padding: 4px 9px;
  border: 1px solid rgba(var(--fg-rgb), 0.12);
  border-radius: 6px;
  background: rgba(var(--fg-rgb), 0.08);
  color: inherit;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.mcp-help-copy:hover {
  background: rgba(var(--fg-rgb), 0.14);
}

.mcp-help-copy--primary {
  border-color: transparent;
  background: rgb(62, 142, 96);
  color: #fff;
}

.mcp-help-copy--primary:hover {
  background: rgb(72, 160, 110);
}

.mcp-help-desktop summary {
  color: rgba(var(--fg-rgb), 0.7);
  cursor: pointer;
}

.mcp-help-desktop summary:hover {
  color: rgba(var(--fg-rgb), 0.95);
}

.mcp-help-prompt pre,
.mcp-help-desktop pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(var(--fg-rgb), 0.04);
  white-space: pre-wrap;
}

blockquote {
  border-left: 2px solid rgba(var(--fg-rgb), 0.16);
  color: rgba(var(--fg-rgb), 0.8);
}

.mcp-help-footer {
  align-items: center;
  flex-wrap: wrap;
  padding-top: 16px;
  border-top: 1px solid rgba(var(--fg-rgb), 0.08);
  font-size: 11px;
}

.mcp-help-settings {
  flex-shrink: 0;
  border: 1px solid rgba(var(--fg-rgb), 0.12);
  border-radius: 7px;
  background: rgba(var(--fg-rgb), 0.06);
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.mcp-help-settings {
  padding: 7px 10px;
}

.mcp-help-settings:hover {
  background: rgba(var(--fg-rgb), 0.12);
}

.mcp-help-switch:focus-visible,
.mcp-help-settings:focus-visible,
.mcp-help-copy:focus-visible,
.mcp-help-trigger:focus-visible {
  outline: 2px solid rgba(var(--fg-rgb), 0.5);
  outline-offset: 3px;
}
</style>
