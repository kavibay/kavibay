<script setup lang="ts">
import { computed, ref } from "vue";
import type { HostExtensionRef } from "../runtime/runtimeTypes";
import { useRuntimeExtensions } from "../runtime/useRuntimeExtensions";
import { permissionInfo } from "./widgetPermissionInfo";

/**
 * The Permissions section of a widget's settings: what the package asked for,
 * each with a switch, plus the chat grant. Allowing goes through Rust, which
 * only grants what the manifest on disk asks for.
 */
const props = defineProps<{
  def: HostExtensionRef;
  /** The card's chat grant, if any. */
  chat?: { model: string };
}>();
const emit = defineEmits<{ "revoke-chat": [] }>();

const runtime = useRuntimeExtensions();
const error = ref("");
const busy = ref<string | null>(null);

const isPackage = computed(() => props.def.origin === "runtime");
const granted = computed(() => new Set(props.def.grantedPermissions ?? []));
const rows = computed(() =>
  isPackage.value
    ? [...new Set(props.def.permissions)]
        .map((id) => ({ id, ...permissionInfo(id) }))
        .filter((row) => row.known)
    : [],
);
const accounts = computed(() => {
  const record = runtime.installs.value.find((install) => install.id === props.def.id);
  return record?.contractGrant?.approved ?? [];
});

async function toggle(id: string, event: Event) {
  const on = (event.target as HTMLInputElement).checked;
  busy.value = id;
  error.value = "";
  try {
    await runtime.setPermission(props.def.id, id, on);
  } catch (cause) {
    error.value = String(cause);
    (event.target as HTMLInputElement).checked = !on;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="wp">
    <p v-if="!isPackage" class="wp-note">
      Built-in widgets are part of Kavibay and need no separate permissions.
    </p>
    <template v-else>
      <label v-for="row in rows" :key="row.id" class="settings-row">
        <span class="settings-row-copy">
          <span class="settings-row-title">{{ row.title }}</span>
          <span class="settings-row-hint">{{ row.hint }}</span>
        </span>
        <span class="switch">
          <input
            type="checkbox"
            :checked="granted.has(row.id)"
            :disabled="busy === row.id"
            @change="toggle(row.id, $event)"
          />
          <span class="switch-ui" />
        </span>
      </label>
      <div v-if="accounts.length > 0" class="settings-row">
        <span class="settings-row-copy">
          <span class="settings-row-title">Data from your accounts</span>
          <span class="settings-row-hint">{{ accounts.join(", ") }}</span>
        </span>
      </div>
      <p v-if="rows.length === 0 && accounts.length === 0 && !chat" class="wp-note">
        This widget uses no special permissions.
      </p>
    </template>
    <label v-if="chat" class="settings-row">
      <span class="settings-row-copy">
        <span class="settings-row-title">Chat about this widget</span>
        <span class="settings-row-hint">Sends this widget's data to {{ chat.model }}</span>
      </span>
      <span class="switch">
        <input type="checkbox" checked @change="emit('revoke-chat')" />
        <span class="switch-ui" />
      </span>
    </label>
    <p v-if="error" class="wp-error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.wp {
  max-width: 480px;
}
.wp-note {
  margin: 0;
  font-size: 13px;
  color: rgba(var(--fg-rgb), 0.6);
}
.wp-error {
  margin: 8px 0 0;
  font-size: 12px;
  color: rgb(240, 120, 110);
}
</style>
