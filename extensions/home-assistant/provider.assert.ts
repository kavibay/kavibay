// SPDX-License-Identifier: MIT
/**
 * Home Assistant provider: entity flattening, domain filter, climate, actions.
 * Run: npx tsx extensions/home-assistant/provider.assert.ts
 */
import type { ProviderHostContext } from "@sdk/contract/sdk";
import { homeAssistantProvider, type HaClimate, type HaEntity, type HaEntityDetail } from "./provider";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const STATES = [
  {
    entity_id: "sensor.living_temp",
    state: "21.5",
    attributes: { friendly_name: "Living room", unit_of_measurement: "°C", device_class: "temperature" },
    last_changed: "2026-12-16T20:00:00+00:00",
  },
  { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen", brightness: 200 }, last_changed: "x" },
  {
    entity_id: "climate.bedroom",
    state: "heat",
    attributes: { friendly_name: "Bedroom", current_temperature: 19, temperature: 20.5, hvac_action: "heating" },
    last_changed: "y",
  },
];

const posts: Array<{ url: string; body: unknown }> = [];
const gets: string[] = [];
const host: ProviderHostContext = {
  credentials: { isConnected: async () => true },
  http: {
    get: async <T>(url: string): Promise<T> => {
      gets.push(url);
      if (url.endsWith("/api/states")) return STATES as T;
      return STATES[1] as T;
    },
    post: async <T>(url: string, body?: unknown): Promise<T> => {
      posts.push({ url, body });
      return [] as T;
    },
    put: async () => undefined as never,
    patch: async () => undefined as never,
  },
};

const all = (await homeAssistantProvider.queries.entities.fetch({}, host)) as HaEntity[];
assert(all.length === 3 && all[0]?.name === "Bedroom", "entities are sorted by name");
assert(gets[0] === "{{origin}}/api/states", "the instance is a placeholder the host fills");
const sensor = all.find((row) => row.entityId === "sensor.living_temp");
assert(sensor?.value === 21.5 && sensor.unit === "°C" && sensor.domain === "sensor", "numeric state and unit flatten");
assert(sensor?.id === sensor?.entityId, "id mirrors entityId for pickers");

const lights = (await homeAssistantProvider.queries.entities.fetch({ domain: " Light " }, host)) as HaEntity[];
assert(lights.length === 1 && lights[0]?.value === null, "domain filters; a non-numeric state has no value");

const detail = (await homeAssistantProvider.queries.entity.fetch({ entityId: "light.kitchen" }, host)) as HaEntityDetail;
assert(JSON.parse(detail.attributesJson).brightness === 200, "attributes travel as JSON text");
assert(gets[gets.length - 1] === "{{origin}}/api/states/light.kitchen", "one entity by id");

let refused = false;
try {
  await homeAssistantProvider.queries.entity.fetch({ entityId: "../config" }, host);
} catch {
  refused = true;
}
assert(refused, "an entity id cannot become a path");

const climate = (await homeAssistantProvider.queries.climate.fetch({}, host)) as HaClimate[];
assert(climate.length === 1 && climate[0]?.targetTemperature === 20.5 && climate[0]?.hvacAction === "heating", "climate");

await homeAssistantProvider.actions.toggle.execute({ entityId: "light.kitchen" }, host);
assert(posts[0]?.url === "{{origin}}/api/services/homeassistant/toggle", "toggle uses the generic service");

await homeAssistantProvider.actions.callService.execute(
  { domain: "light", service: "turn_on", entityId: "light.kitchen", dataJson: '{"brightness_pct":40}' },
  host,
);
const call = posts[1]?.body as Record<string, unknown>;
assert(call.brightness_pct === 40 && call.entity_id === "light.kitchen", "service data merges with entity_id");

refused = false;
try {
  await homeAssistantProvider.actions.callService.execute({ domain: "light/../x", service: "turn_on" }, host);
} catch {
  refused = true;
}
assert(refused, "domain must be a slug");

console.log("home-assistant provider.assert.ts: ok");
