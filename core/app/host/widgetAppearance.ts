/**
 * A widget's own surface: background, opacity, blur, corner radius and shadow.
 *
 * Every field is optional, and an absent field keeps the shared appearance from
 * Settings › Appearance. A bundled widget sets its defaults under `ui.appearance`
 * in its manifest; with `editable`, each instance can change them in its
 * settings, and those values win over the manifest's.
 */

import type { WidgetAppearance } from "@sdk/types";
import {
  cornerGeometry,
  hexToRgbChannels,
  MAX_SURFACE_BLUR,
  type CornerShape,
} from "../settings/appearanceLogic";

export type { WidgetAppearance };

export const MAX_WIDGET_RADIUS = 64;
export const MAX_WIDGET_BLUR = MAX_SURFACE_BLUR;

const APPEARANCE_KEYS = ["background", "accent", "opacity", "blur", "radius", "shadow"] as const;

/**
 * Above this opacity a custom background is the card's colour rather than a
 * tint on the glass, so the text on it takes its own ink. Below it the
 * wallpaper still decides what the text sits on, and the mode's text stays.
 */
export const SOLID_OPACITY = 0.6;

/**
 * Named full-colour surfaces in the spirit of bold phone widgets: one colour
 * fills the card, the ink is worked out from it, and the accent is the one
 * second hue for a bar, a ring or a dot. Picking a tone sets background and
 * accent together, opaque and without blur. `docs/DESIGN.md` lists the same
 * values for packages, and widgetAppearance.assert.ts keeps the two in step.
 */
export interface WidgetTone {
  id: string;
  name: string;
  background: string;
  accent: string;
}

export const WIDGET_PALETTE: readonly WidgetTone[] = [
  { id: "cobalt", name: "Cobalt", background: "#1f3fb8", accent: "#e8c35a" },
  { id: "lime", name: "Lime", background: "#dcef4c", accent: "#2f3a12" },
  { id: "plum", name: "Plum", background: "#4a1442", accent: "#f2a6c9" },
  { id: "raspberry", name: "Raspberry", background: "#b3214f", accent: "#ffd9a0" },
  { id: "lavender", name: "Lavender", background: "#d9d0f7", accent: "#3b2bb5" },
  { id: "butter", name: "Butter", background: "#f7e27a", accent: "#2f3fb0" },
  { id: "forest", name: "Forest", background: "#1f5c3a", accent: "#b6e3a0" },
  { id: "midnight", name: "Midnight", background: "#141a33", accent: "#f2e3b3" },
  { id: "paper", name: "Paper", background: "#f4efe6", accent: "#b8862b" },
  { id: "coral", name: "Coral", background: "#f59a7f", accent: "#8a2a12" },
];

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Text colour for a solid background, as rgb channels: a warm near-white on
 * dark colours, and on light ones the background itself taken almost to black,
 * so the ink belongs to the colour instead of sitting on it as plain grey.
 */
export function inkFor(background: string): string {
  const light: [number, number, number] = [250, 249, 246];
  const dark = channels(background).map((c) => Math.round(c * 0.16)) as [number, number, number];
  const bg = luminance(background);
  const toHex = (rgb: number[]) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  const useLight = contrast(bg, luminance(toHex(light))) >= contrast(bg, luminance(toHex(dark)));
  return (useLight ? light : dark).join(", ");
}

/** The palette tone whose background this is, if any. */
export function toneFor(background: string | undefined): WidgetTone | undefined {
  return background ? WIDGET_PALETTE.find((tone) => tone.background === background) : undefined;
}

function hexColor(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const hex = raw.trim();
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(hex);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toLowerCase() : undefined;
}

function clamped(raw: unknown, min: number, max: number, round: boolean): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  const value = Math.min(max, Math.max(min, raw));
  return round ? Math.round(value) : Math.round(value * 100) / 100;
}

/**
 * Keeps only valid fields, clamped into range. Undefined when nothing valid is
 * left, so an instance without its own look stores nothing.
 */
export function normalizeWidgetAppearance(raw: unknown): WidgetAppearance | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Record<string, unknown>;
  const next: WidgetAppearance = {};
  const background = hexColor(value.background);
  const accent = hexColor(value.accent);
  const opacity = clamped(value.opacity, 0, 1, false);
  const blur = clamped(value.blur, 0, MAX_WIDGET_BLUR, true);
  const radius = clamped(value.radius, 0, MAX_WIDGET_RADIUS, true);
  if (background !== undefined) next.background = background;
  if (accent !== undefined) next.accent = accent;
  if (opacity !== undefined) next.opacity = opacity;
  if (blur !== undefined) next.blur = blur;
  if (radius !== undefined) next.radius = radius;
  if (typeof value.shadow === "boolean") next.shadow = value.shadow;
  return APPEARANCE_KEYS.some((key) => next[key] !== undefined) ? next : undefined;
}

/** The instance's own values over the manifest's, field by field. */
export function effectiveWidgetAppearance(
  manifest: WidgetAppearance | undefined,
  instance: WidgetAppearance | undefined,
): WidgetAppearance {
  return { ...manifest, ...instance };
}

/**
 * CSS variables for the card's glass layer. Only fields the appearance sets are
 * written; the rest fall through to the shared values on `:root`.
 */
export function surfaceStyle(appearance: WidgetAppearance): Record<string, string> {
  const style: Record<string, string> = {};
  if (appearance.background !== undefined) {
    style["--surface-bg-rgb"] = hexToRgbChannels(appearance.background);
  }
  if (appearance.opacity !== undefined) {
    style["--surface-alpha"] = String(appearance.opacity);
  }
  if (appearance.blur !== undefined) {
    style["--surface-backdrop-filter"] =
      appearance.blur > 0 ? `blur(${appearance.blur}px) saturate(var(--surface-saturate, 1))` : "none";
  }
  // A solid colour is the card, not light through glass: the mode's sheen and
  // rim would wash it out (a white rim around lime reads as a sticker).
  if (isSolid(appearance)) {
    style["--surface-sheen"] = "linear-gradient(transparent, transparent)";
    style["--surface-border"] = "transparent";
  }
  // A transparent shadow rather than `none`: the variable sits in a
  // comma-separated list with the inner highlight, which `none` would invalidate.
  if (appearance.shadow === false) {
    style["--surface-box-shadow"] = "0 0 transparent";
    // The lit top edge belongs to the same depth; alone it reads as a stray line.
    style["--surface-top-edge"] = "transparent";
  }
  return style;
}

/**
 * The radius as the engine will draw it with the shared corner shape. Set on
 * the whole card, since its outline, the glass layer and the chrome all derive
 * their corners from it.
 */
export function radiusStyle(
  appearance: WidgetAppearance,
  shape: CornerShape,
  cornerShapeSupported: boolean,
): Record<string, string> {
  if (appearance.radius === undefined) return {};
  const geometry = cornerGeometry(appearance.radius, shape, cornerShapeSupported);
  return { "--surface-radius": `${geometry.radiusPx}px` };
}

/** A custom background opaque enough to be the card's colour. */
function isSolid(appearance: WidgetAppearance): boolean {
  return appearance.background !== undefined && (appearance.opacity ?? 1) >= SOLID_OPACITY;
}

/**
 * Ink and accent for what sits on the card: its title and body, not the chrome
 * pill, which keeps the shared look. styles.css applies them only where these
 * variables are set, so a card without its own colour keeps the mode's text.
 * An absent opacity counts as solid: the shared default is near-opaque, and a
 * manifest that names a colour without an opacity means that colour.
 */
export function inkStyle(appearance: WidgetAppearance): Record<string, string> {
  const style: Record<string, string> = {};
  if (isSolid(appearance)) style["--widget-ink-rgb"] = inkFor(appearance.background!);
  if (appearance.accent !== undefined) style["--widget-accent-rgb"] = hexToRgbChannels(appearance.accent);
  return style;
}
