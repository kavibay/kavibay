<script setup lang="ts">
import { computed, inject, onMounted, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import ConnectionSelect from "../settings/credentials/ConnectionSelect.vue";
import { widgetConnectionOwner, connectionEpoch } from "../settings/credentials/connections";
import CockpitWidgetSettings from "../extension-host/ui/CockpitWidgetSettings.vue";
import { packageDefinitionId, extensionHost, instanceConfig, updateInstanceConfig } from "../extension-host/cockpit";

const props = defineProps<{
  packageId: string;
  /** One half only, for the Connections and Settings sections of the settings window. */
  part?: "connections" | "settings";
}>();
const instanceId = inject<string>("widgetInstanceId");
if (!instanceId) throw new Error("widgetInstanceId missing");
const boundId = instanceId;
const types = ref<string[]>([]);
const error = ref("");
const loaded = ref(false);
onMounted(async () => {
  try { types.value = await invoke("connections_package_types", { id: props.packageId }); }
  catch (cause) { error.value = String(cause); }
  finally { loaded.value = true; }
});
const definitionId = computed(() => packageDefinitionId(props.packageId));
/**
 * Every package gets this panel, but most have nothing in it: no account, no
 * fields. An empty popover looked like the gear doing nothing, so say so.
 */
const empty = computed(() => {
  if (!loaded.value || types.value.length > 0 || error.value) return false;
  const fields = definitionId.value ? extensionHost.registry.widget(definitionId.value)?.widget.configuration : undefined;
  return !fields || Object.keys(fields).length === 0;
});
function changed() {
  const definition = definitionId.value && extensionHost.registry.widget(definitionId.value);
  if (!definition) return;
  const values = { ...instanceConfig(boundId) };
  for (const [key, field] of Object.entries(definition.widget.configuration ?? {})) {
    if (field.source) values[key] = undefined;
  }
  updateInstanceConfig(boundId, values);
}
</script>
<template>
  <template v-if="part !== 'settings'">
    <ConnectionSelect :owner="widgetConnectionOwner(boundId)" :type-ids="types" :package-id="packageId" @changed="changed" />
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="part === 'connections' && loaded && !error && types.length === 0" class="runtime-settings-empty">
      This widget uses no accounts.
    </p>
  </template>
  <p v-if="!part && empty" class="runtime-settings-empty">
    This widget has nothing to set up. To change how it looks or works, use the chat button on the card.
  </p>
  <CockpitWidgetSettings v-if="part !== 'connections' && definitionId" :key="connectionEpoch" :definition-id="definitionId" />
</template>

<style scoped>
.runtime-settings-empty {
  margin: 0;
  max-width: 240px;
  color: rgba(var(--fg-rgb), 0.65);
  font-size: 12px;
  line-height: 1.5;
}
</style>
