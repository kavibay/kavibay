<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import RuntimeExtensionFrame from "../runtime/RuntimeExtensionFrame.vue";
import ContractPackageWidget from "../extension-host/ui/ContractPackageWidget.vue";
import CockpitWidgetSettings from "../extension-host/ui/CockpitWidgetSettings.vue";
import ConfigForm from "../extension-host/ui/ConfigForm.vue";
import { frameSettingsValues, type FrameSettings } from "../runtime/frameSettings";
import WidgetPreviewShare from "../extension-host/ui/WidgetPreviewShare.vue";
import { tauriWidgetCapabilityTransport } from "../extension-host/tauriWidgetCapabilityTransport";
import { extensionHost, packageDefinitionId } from "../extension-host/cockpit";
import type { HostExtensionRef } from "../runtime/runtimeTypes";
import type { WidgetInstance, WidgetProps } from "./types";
import { isGalleryWidget } from "./builtinWidgetIds";
import { canEditInWizard } from "./wizardEditable";
import { builtinCustomizeBlocker } from "../runtime/customizeBuiltinSource";
import {
  acknowledgeOriginalVersion,
  acknowledgedOriginalVersion,
  copyStateInstanceId,
  originalUpdated,
  overrideAckRevision,
} from "../runtime/builtinOverride";
import { getExtension } from "../extensions/registry";
import { useWidgetData } from "@sdk/useWidgetData";
import WidgetCard from "./WidgetCard.vue";
import QuickEditBar from "./QuickEditBar.vue";
import { quickEditAvailable } from "./quickEditBridge";
import { useSettingsModal } from "../settings/useSettingsModal";
import ScopedInstanceId from "./ScopedInstanceId.vue";
import WidgetAppearanceSettings from "./WidgetAppearanceSettings.vue";
import {
  effectiveWidgetAppearance,
  inkStyle,
  radiusStyle,
  surfaceStyle,
  type WidgetAppearance,
} from "./widgetAppearance";
import { CORNER_SHAPE_SUPPORTED } from "../settings/appearanceLogic";
import { useAppearance } from "../settings/useAppearance";
import { connectionEpoch } from "../settings/credentials/connections";
import { chatDefinition } from "./widgetChatSessions";

const props = defineProps<{
  instance: WidgetInstance;
  /** Builtin Vue component or runtime HostExtensionRef (iframe via RuntimeExtensionFrame). */
  def: HostExtensionRef;
  /** Brief search-result flash highlight from the palette. */
  highlighted?: boolean;
  /** Palette row is selected; card stays in stack and shows a ring. */
  previewed?: boolean;
  /** When true, Remove menu offers scoped vs global delete. */
  multiDeskRemove?: boolean;
  /** The chat panel is open beside this card. */
  chatOpen?: boolean;
}>();

const emit = defineEmits<{
  rename: [title: string | undefined];
  "update:hideTitle": [hideTitle: boolean];
  /** One changed field, or null to drop this instance's own look. */
  "update:appearance": [patch: WidgetAppearance | null];
  duplicate: [];
  about: [];
  /** Reopen this widget's package in the Wizard; carries the package id. */
  "edit-in-wizard": [packageId: string];
  /** Show the built-in again instead of this copy; carries the built-in's id. */
  "reset-to-original": [builtinId: string];
  /** Rebuild this built-in in the Wizard as an editable copy. */
  customize: [];
  /** Bring the original's newer changes into this copy: built-in id, package id. */
  "update-from-original": [builtinId: string, packageId: string];
  hide: [];
  "move-to-panel": [];
  remove: [mode: "desk" | "everywhere"];
  "toggle-pin": [];
  "move-pointerdown": [event: PointerEvent];
  resize: [
    payload: {
      width: number;
      height: number;
      deltaOffset: { x: number; y: number };
      contentScale?: number;
      edge?: string;
    },
  ];
  "resize-end": [];
  "update:contentScale": [scale: number];
  "toggle-chat": [];
  /** Grant or (null) revoke this card's chat. */
  "update:chat": [chat: { model: string } | null];
}>();

const isRuntime = computed(() => props.def.origin === "runtime");

const canChat = computed(() => Boolean(chatDefinition(props.def)));

/** Built here, so the Wizard has a draft to reopen. */
const wizardEditable = computed(() => canEditInWizard(props.def));
/**
 * Set when this card shows a customized copy whose original has a different
 * version than the copy was made from, and "Keep mine" was not chosen for it.
 */
const originalUpdate = computed(() => {
  void overrideAckRevision.value;
  const builtinId = props.def.replacesBuiltin;
  const basedOn = props.def.basedOn;
  if (!builtinId || !basedOn) return null;
  const current = getExtension(builtinId)?.version;
  if (!originalUpdated(basedOn.version, current, acknowledgedOriginalVersion(props.def.id))) {
    return null;
  }
  return { builtinId, from: basedOn.version, to: current! };
});

/** "Keep mine": quiet until the original changes again. */
function keepMine() {
  if (originalUpdate.value) acknowledgeOriginalVersion(props.def.id, originalUpdate.value.to);
}

/** A built-in card whose widget the sandbox can rebuild (see customizeBuiltin.ts). */
const customizable = computed(
  () => props.def.origin === "builtin" && builtinCustomizeBlocker(props.instance.typeId) === null,
);

/**
 * "Change…": what the card's change field works on. A widget built in the
 * Wizard (a built-in's copy in use is one too), or a built-in the sandbox can
 * rebuild, whose ready-made copy is changed and then shown instead.
 */
const quickEditTarget = computed((): { packageId?: string; builtin?: string } | null => {
  if (wizardEditable.value) return { packageId: props.def.id };
  if (customizable.value) return { builtin: props.instance.typeId };
  return null;
});
const quickEditSupported = ref(false);
void quickEditAvailable().then((available) => (quickEditSupported.value = available)).catch(() => undefined);
const quickEditOpen = ref(false);

/** Without a Wizard window (the web build) the change field is the Wizard itself. */
function openQuickEdit() {
  if (quickEditSupported.value) {
    quickEditOpen.value = true;
  } else if (wizardEditable.value) {
    emit("edit-in-wizard", props.def.id);
  } else {
    emit("customize");
  }
}

const settingsModal = useSettingsModal();
function openAiSettings() {
  settingsModal.showSection("ai");
}

function quickEditToWizard(target: { packageId?: string; builtin?: string }) {
  quickEditOpen.value = false;
  if (target.packageId) emit("edit-in-wizard", target.packageId);
  else if (target.builtin) emit("customize");
}

/**
 * Which frame a package gets, from the manifest's own discriminator.
 *
 * The two speak different protocols and neither answers the other's messages,
 * so this is not a preference: a contract package in `RuntimeExtensionFrame`
 * has its handshake dropped without a word and renders black.
 */
const isContractPackage = computed(
  () => isRuntime.value && props.def.packageFormat === "contract",
);

/**
 * The gear for a contract **package**, which nothing was providing.
 *
 * A bundled contract widget gets `settingsComponent` from `cockpit.ts`, whose
 * comment names the exact failure: "without it the gate's form is a one-way
 * door: asked once, never reachable again." A package takes the
 * `origin === "runtime"` branch instead, where `def` comes from the runtime
 * extensions list — a shape that has never heard of a contract `configuration`.
 * So the gate asked for a WAQI token once, and after it was answered the form
 * was gone for good.
 *
 * Derived from the loaded definition rather than from the manifest on disk: the
 * definition is what the widget actually runs with, and its `configuration` has
 * already been through `widgetPackageManifest`.
 */
const contractSettingsId = computed(() => {
  if (!isContractPackage.value) return undefined;
  const definitionId = packageDefinitionId(props.def.id);
  if (!definitionId) return undefined;
  const fields = extensionHost.registry.widget(definitionId)?.widget.configuration;
  return fields && Object.keys(fields).length > 0 ? definitionId : undefined;
});

const state = useWidgetData(props.def);

/** Keep the generic widget props reactive as backend data changes. */
const widgetProps = computed<WidgetProps>(() => ({
  data: state.data.value,
  loading: state.loading.value,
  error: state.error.value,
  lastUpdated: state.lastUpdated.value,
}));

/** Prefer a custom instance title when set. */
const displayTitle = computed(() => props.instance.title ?? props.def.title);

const { cornerShape } = useAppearance();

/** The instance's own look over the manifest's `ui.appearance`. */
const appearance = computed(() =>
  effectiveWidgetAppearance(props.def.appearance, props.instance.appearance),
);
const cardVars = computed(() => ({
  ...radiusStyle(appearance.value, cornerShape.value, CORNER_SHAPE_SUPPORTED),
  ...inkStyle(appearance.value),
}));
const surfaceVars = computed(() => surfaceStyle(appearance.value));

/**
 * Every runtime package carries the connections panel as its settings, but
 * most have no account to pick and no field to fill: the gear then opened an
 * empty box, and a package with its own in-widget ⚙ (a built-in's copy) seemed
 * to have lost its settings. Offered only when the panel has something in it.
 */
const runtimePanelHasContent = ref(false);
watch(
  () => [props.def.origin, props.def.id, connectionEpoch.value] as const,
  async ([origin, id]) => {
    if (origin !== "runtime") return;
    const definitionId = packageDefinitionId(id);
    const fields = definitionId ? extensionHost.registry.widget(definitionId)?.widget.configuration : undefined;
    if (fields && Object.keys(fields).length > 0) {
      runtimePanelHasContent.value = true;
      return;
    }
    try {
      const types = await invoke<string[]>("connections_package_types", { id });
      runtimePanelHasContent.value = types.length > 0;
    } catch {
      runtimePanelHasContent.value = true;
    }
  },
  { immediate: true },
);

/** What the host's settings popover would show: the widget's own panel, Appearance, a chat grant. */
const hostSettings = computed(
  () =>
    (Boolean(props.def.settingsComponent) && (props.def.origin !== "runtime" || runtimePanelHasContent.value)) ||
    Boolean(contractSettingsId.value) ||
    Boolean(props.def.appearanceEditable) ||
    Boolean(props.instance.chat),
);

/**
 * A package's own settings (`kavibay.settings.define`, e.g. a built-in's
 * copy), drawn in the card menu's Settings popover with the same form the
 * original uses. Saving sends the values back to the package.
 */
const frameSettings = ref<FrameSettings | null>(null);
const frameSettingsSaved = ref<Record<string, unknown> | null>(null);
const frameSettingsEpoch = ref(0);
watch(() => props.def.runtimeEntryUrl, () => { frameSettings.value = null; });
function onFrameSettings(next: FrameSettings | null) {
  frameSettings.value = next;
}
function saveFrameSettings(saved: Record<string, unknown>) {
  if (!frameSettings.value) return;
  const values = frameSettingsValues(frameSettings.value, saved);
  frameSettings.value = { ...frameSettings.value, values };
  frameSettingsSaved.value = values;
  frameSettingsEpoch.value += 1;
}
const hasSettings = computed(() => hostSettings.value || Boolean(frameSettings.value));

/** Playground widgets stay square while resizing; keep normal card chrome (border). */
const isPlayground = computed(() => props.def.playground === true);
/** Dock-style: width from host, height hugs the icon row. */
const hugHeight = computed(() => props.def.hugHeight === true);

const sharing = ref(false);
const shareBusy = ref(false);
const shareFeedback = ref("");
const shareStage = ref<HTMLElement | null>(null);
const shareCard = ref<HTMLElement | null>(null);
const shareSize = ref({ w: 280, h: 180 });
const shareScale = ref(1);
const shareOffset = ref({ x: 0, y: 0 });
let resizeStartOffset: { x: number; y: number } | undefined;
let stopShareMove: (() => void) | undefined;

/** Reuse the mounted card and its data; presentation sizes stay local to Share. */
function openShare(): void {
  const element = shareCard.value?.firstElementChild;
  const card = element instanceof HTMLElement ? element : null;
  shareSize.value = {
    w: card?.offsetWidth || props.instance.width || props.def.defaultSize?.w || 280,
    h: card?.offsetHeight || props.instance.height || props.def.defaultSize?.h || 180,
  };
  shareScale.value = props.instance.contentScale ?? props.def.defaultScale;
  shareOffset.value = { x: 0, y: 0 };
  shareFeedback.value = "";
  sharing.value = true;
}

/** Pointer pixels must be converted back from the automatically fitted preview. */
function shareRenderedScale(): number {
  const card = shareCard.value;
  return card?.offsetWidth ? card.getBoundingClientRect().width / card.offsetWidth : 1;
}

/** Keep the widget within the canvas after moving or resizing it. */
function clampShareOffset(offset: { x: number; y: number }): { x: number; y: number } {
  const stage = shareStage.value;
  const card = shareCard.value;
  if (!stage || !card) return offset;
  const scale = shareRenderedScale();
  const maxX = Math.max(0, (stage.clientWidth / scale - shareSize.value.w) / 2);
  const maxY = Math.max(0, (stage.clientHeight / scale - (hugHeight.value ? card.offsetHeight : shareSize.value.h)) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y)),
  };
}

/** Moving in Share composes the image; moving on the desk belongs to WidgetHost. */
function onMove(event: PointerEvent): void {
  if (!sharing.value) {
    emit("move-pointerdown", event);
    return;
  }
  stopShareMove?.();
  const start = { x: event.clientX, y: event.clientY };
  const from = { ...shareOffset.value };
  const scale = shareRenderedScale();
  const move = (next: PointerEvent) => {
    shareOffset.value = clampShareOffset({
      x: from.x + (next.clientX - start.x) / scale,
      y: from.y + (next.clientY - start.y) / scale,
    });
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
    stopShareMove = undefined;
  };
  stopShareMove = stop;
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}

/** Share resizing leaves the desk's persisted dimensions and position untouched. */
function onResize(payload: {
  width: number;
  height: number;
  deltaOffset: { x: number; y: number };
  contentScale?: number;
  edge?: string;
}): void {
  if (!sharing.value) {
    emit("resize", payload);
    return;
  }
  resizeStartOffset ??= { ...shareOffset.value };
  shareSize.value = { w: payload.width, h: payload.height };
  shareOffset.value = clampShareOffset({
    x: resizeStartOffset.x + payload.deltaOffset.x,
    y: resizeStartOffset.y + payload.deltaOffset.y,
  });
  if (payload.contentScale !== undefined) shareScale.value = payload.contentScale;
}

/** Only desk resize gestures enter the host's layout history. */
function onResizeEnd(): void {
  if (!sharing.value) emit("resize-end");
  resizeStartOffset = undefined;
}

/** Content zoom follows the active surface, like edge resizing. */
function onContentScale(scale: number): void {
  if (sharing.value) shareScale.value = scale;
  else emit("update:contentScale", scale);
}

/** End any canvas gesture before restoring the desk presentation. */
function closeShare(): void {
  stopShareMove?.();
  resizeStartOffset = undefined;
  sharing.value = false;
}

/** Use the same native save dialog and ZIP export as the Widget Wizard. */
async function exportWidget(): Promise<void> {
  if (!isRuntime.value || shareBusy.value) return;
  shareBusy.value = true;
  shareFeedback.value = "";
  try {
    const report = await tauriWidgetCapabilityTransport.wizardExportPackage(props.def.id);
    if (report) shareFeedback.value = report.source === "draft" ? "Unsaved draft exported." : "Widget exported.";
  } catch (error) {
    shareFeedback.value = `Could not export widget: ${String(error)}`;
  } finally {
    shareBusy.value = false;
  }
}

onBeforeUnmount(() => stopShareMove?.());
</script>

<template>
  <WidgetPreviewShare
    v-slot="{ captureActive }"
    :open="sharing"
    :busy="shareBusy"
    :title="displayTitle"
    :preview-target="shareCard"
    :capture-target="shareStage"
    :feedback="shareFeedback"
    :exportable="isRuntime"
    inline-layout="contents"
    @close="closeShare"
    @export="exportWidget"
  >
  <div ref="shareStage" class="instance-share-stage" :class="{ 'instance-share-stage--open': sharing }">
  <div ref="shareCard" class="instance-share-card" :style="sharing ? { transform: `scale(var(--share-preview-scale, 1)) translate(${shareOffset.x}px, ${shareOffset.y}px)` } : undefined">
  <WidgetCard
    :capture-active="captureActive"
    :title="displayTitle"
    :hide-title="Boolean(instance.hideTitle)"
    :instance-id="instance.instanceId"
    :has-settings="hasSettings"
    :has-about="true"
    :can-share="!sharing"
    :can-edit-in-wizard="wizardEditable"
    :can-reset-to-original="Boolean(def.replacesBuiltin)"
    :can-customize="customizable"
    :can-quick-edit="quickEditTarget !== null"
    :can-chat="canChat"
    :chat-open="chatOpen"
    @toggle-chat="$emit('toggle-chat')"
    :flush="Boolean(def.flush)"
    :padding="def.padding !== false"
    :compact="Boolean(def.compact)"
    :allow-duplicate="def.allowDuplicate !== false"
    :highlighted="!sharing && Boolean(highlighted)"
    :previewed="!sharing && Boolean(previewed)"
    :pinned="Boolean(instance.pinned)"
    :resizable="def.resizable !== false"
    :width="sharing ? shareSize.w : instance.width"
    :height="hugHeight ? undefined : sharing ? shareSize.h : instance.height"
    :content-scale="sharing ? shareScale : instance.contentScale"
    :lock-square="isPlayground"
    :playground="isPlayground"
    :hug-height="hugHeight"
    :full-drag="Boolean(def.fullDrag)"
    :opaque="Boolean(def.opaque)"
    :card-vars="cardVars"
    :surface-vars="surfaceVars"
    :multi-desk-remove="Boolean(multiDeskRemove)"
    :coach-targets="!isGalleryWidget(instance.typeId)"
    data-interactive
    @rename="$emit('rename', $event)"
    @update:hide-title="$emit('update:hideTitle', $event)"
    @duplicate="$emit('duplicate')"
    @about="$emit('about')"
    @share="openShare"
    @edit-in-wizard="$emit('edit-in-wizard', def.id)"
    @reset-to-original="def.replacesBuiltin && $emit('reset-to-original', def.replacesBuiltin)"
    @customize="$emit('customize')"
    @quick-edit="openQuickEdit"
    @hide="$emit('hide')"
    @move-to-panel="$emit('move-to-panel')"
    @remove="$emit('remove', $event)"
    @toggle-pin="$emit('toggle-pin')"
    @move-pointerdown="onMove"
    @resize="onResize"
    @resize-end="onResizeEnd"
    @update:content-scale="onContentScale"
  >
    <QuickEditBar
      v-if="quickEditOpen && quickEditTarget"
      :target="quickEditTarget"
      @close="quickEditOpen = false"
      @open-in-wizard="quickEditToWizard"
      @open-ai-settings="openAiSettings"
    />
    <div v-if="originalUpdate" class="original-updated" role="status" data-interactive>
      <span class="original-updated-text">
        Original updated ({{ originalUpdate.from }} → {{ originalUpdate.to }})
      </span>
      <button
        type="button"
        @click="$emit('update-from-original', originalUpdate.builtinId, def.id)"
      >
        Update in Wizard
      </button>
      <button type="button" @click="keepMine">Keep mine</button>
      <button type="button" @click="$emit('reset-to-original', originalUpdate.builtinId)">
        Reset
      </button>
    </div>
    <ScopedInstanceId
      v-if="isContractPackage && def.runtimeEntryUrl"
      :id="copyStateInstanceId(def, instance.instanceId)"
      :key="copyStateInstanceId(def, instance.instanceId)"
    >
      <ContractPackageWidget :package-id="def.id" :entry-url="def.runtimeEntryUrl" />
    </ScopedInstanceId>
    <RuntimeExtensionFrame
      v-else-if="isRuntime && def.runtimeEntryUrl"
      :key="connectionEpoch"
      :ext-id="def.id"
      :instance-id="instance.instanceId"
      :entry-url="def.runtimeEntryUrl"
      :granted-permissions="def.grantedPermissions ?? []"
      :settings-saved="frameSettingsSaved"
      @settings="onFrameSettings"
    />
    <component v-else-if="def.component" :is="def.component" v-bind="widgetProps" />
    <template v-if="def.menuComponent" #menu>
      <component :is="def.menuComponent" />
    </template>
    <template v-if="hasSettings" #settings>
      <ConfigForm
        v-if="frameSettings"
        :key="frameSettingsEpoch"
        :schema="frameSettings.schema"
        :missing="[]"
        :values="frameSettings.values"
        @save="saveFrameSettings"
      />
      <component v-if="def.settingsComponent && (def.origin !== 'runtime' || runtimePanelHasContent)" :is="def.settingsComponent" />
      <ScopedInstanceId
        v-else-if="contractSettingsId"
        :id="copyStateInstanceId(def, instance.instanceId)"
        :key="copyStateInstanceId(def, instance.instanceId)"
      >
        <CockpitWidgetSettings :definition-id="contractSettingsId" />
      </ScopedInstanceId>
      <div v-if="instance.chat" class="chat-grant">
        <span>Chat sends this widget's data to {{ instance.chat.model }}.</span>
        <button type="button" @click="$emit('update:chat', null)">Revoke</button>
      </div>
      <WidgetAppearanceSettings
        v-if="def.appearanceEditable"
        :effective="appearance"
        :own="instance.appearance"
        @update="$emit('update:appearance', $event)"
      />
    </template>
  </WidgetCard>
  </div>
  </div>
  </WidgetPreviewShare>
</template>

<style scoped>
.original-updated {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  padding: 4px 8px;
  border-radius: 8px;
  font-size: 11px;
  background: rgba(255, 205, 120, 0.14);
  color: rgba(255, 205, 120, 0.95);
}
.original-updated-text { flex: 1 1 auto; }
.original-updated button {
  all: unset;
  cursor: pointer;
  padding: 1px 6px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(var(--fg-rgb), 0.9);
}
.original-updated button:hover { background: rgba(255, 255, 255, 0.16); }
.instance-share-stage, .instance-share-card { display: contents; }
.instance-share-stage--open {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 12px;
  background-image: var(--share-canvas-background);
  background-size: cover;
  background-position: center;
}
.instance-share-stage--open > .instance-share-card { display: block; flex-shrink: 0; }
</style>
