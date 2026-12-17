<script setup lang="ts">
/**
 * The Wizard's start screen: finished widgets to begin from, drawn the way
 * they will look on the desk (one tone each, the number as the poster).
 * A click makes an editable copy; see `startFromTemplate` in the Wizard.
 */
import { WIZARD_TEMPLATES, type WizardTemplate } from "./wizardTemplates";

defineProps<{ disabled?: boolean }>();
defineEmits<{ choose: [template: WizardTemplate] }>();
</script>

<template>
  <div class="tpl-grid" role="group" aria-label="Start from a template">
    <button
      v-for="template in WIZARD_TEMPLATES"
      :key="template.id"
      type="button"
      class="tpl"
      :disabled="disabled"
      :aria-label="`${template.title}: ${template.blurb}`"
      :style="{ '--tpl-bg': template.background, '--tpl-ink': template.ink, '--tpl-accent': template.accent }"
      @click="$emit('choose', template)"
    >
      <span class="tpl-card" aria-hidden="true">
        <span class="tpl-label">{{ template.preview.label }}</span>
        <span class="tpl-value">{{ template.preview.value }}</span>
        <span class="tpl-detail">{{ template.preview.detail }}</span>
        <span v-if="template.preview.shape.kind === 'bar'" class="tpl-bar">
          <i :style="{ width: `${Math.round(template.preview.shape.filled * 100)}%` }"></i>
        </span>
        <span v-else-if="template.preview.shape.kind === 'dots'" class="tpl-dots">
          <i
            v-for="at in template.preview.shape.of"
            :key="at"
            :class="{ on: at <= (template.preview.shape.kind === 'dots' ? template.preview.shape.on : 0) }"
          ></i>
        </span>
        <span v-else class="tpl-list">
          <span v-for="item in template.preview.shape.items" :key="item"><i></i>{{ item }}</span>
        </span>
      </span>
      <span class="tpl-title">{{ template.title }}</span>
      <span class="tpl-blurb">{{ template.blurb }}</span>
    </button>
  </div>
</template>

<style scoped>
.tpl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 132px), 1fr));
  gap: 12px;
}

.tpl {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: rgba(var(--fg-rgb), 0.9);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.tpl-card {
  display: flex;
  flex-direction: column;
  aspect-ratio: 1;
  box-sizing: border-box;
  margin-bottom: 6px;
  padding: 12px;
  overflow: hidden;
  border-radius: 22px;
  corner-shape: squircle;
  background: var(--tpl-bg);
  color: var(--tpl-ink);
  transition: transform 140ms ease, box-shadow 140ms ease;
}

.tpl:hover:not(:disabled) .tpl-card {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.25);
}

.tpl:focus-visible {
  outline: none;
}

.tpl:focus-visible .tpl-card {
  outline: 2px solid rgba(var(--fg-rgb), 0.7);
  outline-offset: 2px;
}

.tpl:disabled {
  opacity: 0.45;
  cursor: default;
}

.tpl-label {
  font-size: 10px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  opacity: 0.7;
}

.tpl-value {
  margin-top: auto;
  font-size: 30px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
}

.tpl-detail {
  margin-top: 4px;
  font-size: 11px;
  opacity: 0.7;
}

.tpl-bar {
  height: 5px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--tpl-ink) 18%, transparent);
}

.tpl-bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--tpl-accent);
}

.tpl-dots {
  display: flex;
  gap: 4px;
  margin-top: 8px;
}

.tpl-dots i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--tpl-ink) 20%, transparent);
}

.tpl-dots i.on {
  background: var(--tpl-accent);
}

.tpl-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 8px;
  font-size: 10px;
}

.tpl-list span {
  display: flex;
  align-items: center;
  gap: 5px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.tpl-list i {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border: 1.2px solid var(--tpl-accent);
  border-radius: 50%;
}

.tpl-title {
  font-size: 12px;
  font-weight: 600;
}

.tpl-blurb {
  font-size: 11px;
  color: rgba(var(--fg-rgb), 0.55);
}

@media (prefers-reduced-motion: reduce) {
  .tpl-card { transition: none; }
  .tpl:hover:not(:disabled) .tpl-card { transform: none; }
}
</style>
