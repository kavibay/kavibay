// SPDX-License-Identifier: MIT
import { defineProvider, type ProviderHostContext } from "@sdk/contract/sdk";

/**
 * Home Assistant: entity states and service calls, reached only through this
 * provider.
 *
 * The instance is whatever address the person typed (often a LAN address over
 * http). This file writes `{{origin}}` and the host fills it from the
 * credential, so the webview never chooses where the token goes.
 *
 * Home Assistant answers with entities whose `attributes` differ per domain.
 * The contract's result schema cannot express that, and should not: the
 * common fields are flattened here, climate gets its own query, and the rest
 * of the attributes travel as one JSON string a widget may parse.
 */

export const PROVIDER_ID = "kavibay.home-assistant/home-assistant";

export interface HaEntity {
  /** Same as `entityId`; `id` + `name` is what a settings picker reads. */
  id: string;
  entityId: string;
  domain: string;
  name: string;
  state: string;
  /** `state` as a number when it is one (sensors), else null. */
  value: number | null;
  unit: string | null;
  deviceClass: string | null;
  icon: string | null;
  lastChanged: string;
}

export interface HaEntityDetail extends HaEntity {
  /** Every attribute as JSON text — the per-domain part the schema leaves out. */
  attributesJson: string;
}

export interface HaClimate {
  id: string;
  entityId: string;
  name: string;
  /** off, heat, cool, heat_cool, auto, dry, fan_only. */
  hvacMode: string;
  /** What it is doing right now (heating, idle, off), when reported. */
  hvacAction: string | null;
  currentTemperature: number | null;
  targetTemperature: number | null;
  currentHumidity: number | null;
  unit: string | null;
}

interface EntitiesArgs {
  domain?: string;
}

interface EntityArgs {
  entityId: string;
}

interface CallServiceArgs {
  domain: string;
  service: string;
  entityId?: string;
  dataJson?: string;
}

interface ToggleArgs {
  entityId: string;
}

interface SetTemperatureArgs {
  entityId: string;
  temperature: number;
}

const API = "{{origin}}/api";

/** Domains whose entities `toggle` can switch. */
const TOGGLE_DOMAINS = new Set([
  "light",
  "switch",
  "fan",
  "input_boolean",
  "automation",
  "script",
  "cover",
  "media_player",
  "humidifier",
  "climate",
  "siren",
  "valve",
  "lock",
]);

/** Domain and service are path segments; nothing else may reach the URL. */
const SLUG = /^[a-z0-9_]+$/;
const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

const asNullableString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function domainOf(entityId: string): string {
  const dot = entityId.indexOf(".");
  return dot > 0 ? entityId.slice(0, dot) : "";
}

function requireEntityId(raw: string | undefined): string {
  const entityId = (raw ?? "").trim().toLowerCase();
  if (!ENTITY_ID.test(entityId)) throw new Error("entityId must look like light.kitchen");
  return entityId;
}

/** Maps one `/api/states` row into the flat widget DTO. */
export function mapEntity(raw: unknown): HaEntity {
  const row = asRecord(raw);
  const entityId = asString(row.entity_id);
  if (!entityId) throw new Error("entity missing entity_id");
  const attributes = asRecord(row.attributes);
  const state = asString(row.state);
  return {
    id: entityId,
    entityId,
    domain: domainOf(entityId),
    name: asString(attributes.friendly_name) || entityId,
    state,
    value: asNumber(state),
    unit: asNullableString(attributes.unit_of_measurement),
    deviceClass: asNullableString(attributes.device_class),
    icon: asNullableString(attributes.icon),
    lastChanged: asString(row.last_changed),
  };
}

export function mapClimate(raw: unknown): HaClimate {
  const entity = mapEntity(raw);
  const attributes = asRecord(asRecord(raw).attributes);
  return {
    id: entity.id,
    entityId: entity.entityId,
    name: entity.name,
    hvacMode: entity.state,
    hvacAction: asNullableString(attributes.hvac_action),
    currentTemperature: asNumber(attributes.current_temperature),
    targetTemperature: asNumber(attributes.temperature),
    currentHumidity: asNumber(attributes.current_humidity),
    unit: asNullableString(attributes.temperature_unit) ?? null,
  };
}

async function connected(host: ProviderHostContext): Promise<void> {
  if (!(await host.credentials.isConnected())) {
    throw { kind: "disconnected", message: "Home Assistant is not connected" };
  }
}

async function allStates(host: ProviderHostContext): Promise<unknown[]> {
  await connected(host);
  const raw = await host.http.get<unknown>(`${API}/states`);
  if (!Array.isArray(raw)) throw new Error("states missing or not a list");
  return raw;
}

const entityFields = {
  id: { type: "string" as const },
  entityId: { type: "string" as const },
  domain: { type: "string" as const },
  name: { type: "string" as const },
  state: { type: "string" as const },
  value: { type: "number" as const, nullable: true },
  unit: { type: "string" as const, nullable: true },
  deviceClass: { type: "string" as const, nullable: true },
  icon: { type: "string" as const, nullable: true },
  lastChanged: { type: "string" as const },
};

const entitySchema = { type: "object" as const, fields: entityFields };

const entityDetailSchema = {
  type: "object" as const,
  fields: { ...entityFields, attributesJson: { type: "string" as const } },
};

const climateSchema = {
  type: "object" as const,
  fields: {
    id: { type: "string" as const },
    entityId: { type: "string" as const },
    name: { type: "string" as const },
    hvacMode: { type: "string" as const },
    hvacAction: { type: "string" as const, nullable: true },
    currentTemperature: { type: "number" as const, nullable: true },
    targetTemperature: { type: "number" as const, nullable: true },
    currentHumidity: { type: "number" as const, nullable: true },
    unit: { type: "string" as const, nullable: true },
  },
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export const homeAssistantProvider = defineProvider({
  name: "home-assistant",
  displayName: "Home Assistant",
  requiresCredential: true,
  credentialType: "homeAssistantApi",
  hosts: { fromCredential: "origin" },
  queries: {
    entities: {
      description:
        "Every Home Assistant entity (lights, switches, sensors, …) with its state, sorted by name. domain narrows it to one kind, e.g. light, sensor, switch, binary_sensor, climate, cover, media_player. value is the state as a number for sensors, else null.",
      args: {
        domain: { type: "string", label: "Domain (light, sensor, …)", required: false },
      },
      result: { type: "list", of: entitySchema },
      key: (args: EntitiesArgs) => [(args.domain ?? "").trim().toLowerCase()],
      staleTime: 15_000,
      fetch: async (args: EntitiesArgs, host): Promise<HaEntity[]> => {
        const domain = (args.domain ?? "").trim().toLowerCase();
        const rows = (await allStates(host)).map(mapEntity);
        return (domain ? rows.filter((row) => row.domain === domain) : rows).sort(byName);
      },
    },
    entity: {
      description:
        "One Home Assistant entity with its state and every attribute as JSON text (attributesJson) for domain-specific values like brightness or media title.",
      args: {
        entityId: {
          type: "string",
          label: "Entity",
          required: true,
          source: { query: "entities" },
        },
      },
      result: entityDetailSchema,
      key: (args: EntityArgs) => [(args.entityId ?? "").trim().toLowerCase()],
      staleTime: 10_000,
      fetch: async (args: EntityArgs, host): Promise<HaEntityDetail> => {
        const entityId = requireEntityId(args.entityId);
        await connected(host);
        const raw = await host.http.get<unknown>(`${API}/states/${entityId}`);
        return {
          ...mapEntity(raw),
          attributesJson: JSON.stringify(asRecord(asRecord(raw).attributes)),
        };
      },
    },
    climate: {
      description:
        "Home Assistant thermostats and heating zones: mode, what they are doing, current and target temperature and humidity.",
      args: {},
      result: { type: "list", of: climateSchema },
      key: () => [],
      staleTime: 30_000,
      fetch: async (_args: Record<string, never>, host): Promise<HaClimate[]> => {
        const rows = await allStates(host);
        return rows
          .filter((row) => domainOf(asString(asRecord(row).entity_id)) === "climate")
          .map(mapClimate)
          .sort(byName);
      },
    },
  },
  actions: {
    toggle: {
      effect: "write",
      description:
        "Toggle one entity on or off (lights, switches, fans, covers, automations, input booleans and similar).",
      args: {
        entityId: { type: "string", label: "Entity", required: true, source: { query: "entities" } },
      },
      execute: async (args: ToggleArgs, host): Promise<void> => {
        const entityId = requireEntityId(args.entityId);
        const domain = domainOf(entityId);
        if (!TOGGLE_DOMAINS.has(domain)) throw new Error(`${domain} entities cannot be toggled`);
        await connected(host);
        await host.http.post(`${API}/services/homeassistant/toggle`, { entity_id: entityId });
      },
      invalidates: () => [{ query: "entities" }, { query: "entity" }, { query: "climate" }],
    },
    setTemperature: {
      effect: "write",
      description: "Set the target temperature of one climate entity.",
      args: {
        entityId: { type: "string", label: "Thermostat", required: true, source: { query: "climate" } },
        temperature: { type: "number", label: "Temperature", required: true },
      },
      execute: async (args: SetTemperatureArgs, host): Promise<void> => {
        const entityId = requireEntityId(args.entityId);
        if (domainOf(entityId) !== "climate") throw new Error("setTemperature needs a climate entity");
        const temperature = Number(args.temperature);
        if (!Number.isFinite(temperature)) throw new Error("temperature must be a number");
        await connected(host);
        await host.http.post(`${API}/services/climate/set_temperature`, {
          entity_id: entityId,
          temperature,
        });
      },
      invalidates: () => [{ query: "climate" }, { query: "entity" }, { query: "entities" }],
    },
    callService: {
      effect: "write",
      description:
        "Call any Home Assistant service, e.g. domain light + service turn_on, or scene + turn_on. entityId is optional; dataJson is an optional JSON object of extra service data such as {\"brightness_pct\":40}.",
      args: {
        domain: { type: "string", label: "Domain", required: true },
        service: { type: "string", label: "Service", required: true },
        entityId: { type: "string", label: "Entity", required: false, source: { query: "entities" } },
        dataJson: { type: "string", label: "Service data (JSON)", required: false },
      },
      execute: async (args: CallServiceArgs, host): Promise<void> => {
        const domain = args.domain.trim().toLowerCase();
        const service = args.service.trim().toLowerCase();
        if (!SLUG.test(domain) || !SLUG.test(service)) {
          throw new Error("domain and service are lowercase words like light and turn_on");
        }
        let data: Record<string, unknown> = {};
        const text = args.dataJson?.trim() ?? "";
        if (text) {
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            throw new Error("dataJson is not valid JSON");
          }
          if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
            throw new Error("dataJson must be a JSON object");
          }
          data = parsed as Record<string, unknown>;
        }
        if (args.entityId?.trim()) data = { ...data, entity_id: requireEntityId(args.entityId) };
        await connected(host);
        await host.http.post(`${API}/services/${domain}/${service}`, data);
      },
      invalidates: () => [{ query: "entities" }, { query: "entity" }, { query: "climate" }],
    },
  },
});

export default homeAssistantProvider;
