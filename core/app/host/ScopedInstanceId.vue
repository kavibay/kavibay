<script setup lang="ts">
/**
 * Re-provides `widgetInstanceId` for what it wraps.
 *
 * A contract copy of a built-in keeps its per-card state under its own id
 * (`copyStateInstanceId` in `runtime/builtinOverride.ts`). The card itself —
 * focus, menu, layout — still answers to the card's id, so only the widget
 * body and its settings are wrapped in this.
 */
import { provide } from "vue";

const props = defineProps<{ id: string }>();
provide("widgetInstanceId", props.id);
</script>

<template>
  <slot />
</template>
