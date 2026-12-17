/**
 * Which widgets a coding agent (Claude Code, Codex) is working on over Kavibay
 * MCP right now, for the badge and ring on their cards.
 *
 * Kavibay's MCP server reports it (`runtime-draft:presence`): `editing`
 * between the agent's begin_editing and end_editing, `active` while one of its
 * tool calls runs. Agents that never say begin_editing still light the card
 * during their calls, held a little longer so it does not flicker between them.
 */
import { reactive } from "vue";
import type { DraftPresence } from "@sdk/contract/sdk";
import { tauriWidgetCapabilityTransport } from "../extension-host/tauriWidgetCapabilityTransport";

type Presence = DraftPresence & { editing?: boolean };

export interface AgentAtWork {
  client: "claude" | "codex" | null;
  name: string;
}

/** Between tool calls without begin_editing: still "at work" for this long. */
const CALL_GRACE_MS = 4_000;

const working = reactive(new Map<string, AgentAtWork>());
const latest = new Map<string, { presence: Presence; seenAt: number }>();
let started = false;
let ticker: ReturnType<typeof setInterval> | undefined;

function agentName(presence: Presence): string {
  if (presence.client === "claude") return "Claude Code";
  if (presence.client === "codex") return "Codex";
  return presence.clientName?.trim() || "Your AI agent";
}

/** Pure: is this presence, last heard at `seenAt`, still someone at work at `now`? */
export function presenceAtWork(presence: Presence, seenAt: number, now: number): boolean {
  if (presence.expiresAt && now > presence.expiresAt && !presence.editing) return false;
  if (presence.editing) return true;
  if (presence.active) return true;
  return now - seenAt < CALL_GRACE_MS;
}

function settle() {
  const now = Date.now();
  for (const [id, { presence, seenAt }] of latest) {
    if (presenceAtWork(presence, seenAt, now)) {
      if (working.get(id)?.client !== presence.client) working.set(id, { client: presence.client, name: agentName(presence) });
    } else {
      working.delete(id);
      // Idle and past its window: nothing left to wait for.
      if (!presence.editing && now - seenAt > CALL_GRACE_MS) latest.delete(id);
    }
  }
  if (latest.size === 0 && ticker) {
    clearInterval(ticker);
    ticker = undefined;
  }
}

function hear(presence: Presence) {
  if (!presence?.id) return;
  // A call that just ended (active=false) still counts for CALL_GRACE_MS from now.
  latest.set(presence.id, { presence, seenAt: Date.now() });
  settle();
  ticker ??= setInterval(settle, 1_000);
}

export function startAgentPresenceWatch(): void {
  if (started) return;
  started = true;
  void tauriWidgetCapabilityTransport.wizardOnDraftPresenceChanged((event) => hear(event as Presence)).catch(() => undefined);
  void (tauriWidgetCapabilityTransport.wizardDraftPresence() as Promise<Presence[]>)
    .then((rows) => {
      for (const row of rows ?? []) if (row.editing || row.active) hear(row);
    })
    .catch(() => undefined);
}

/** The agent working on this widget package now, or null. */
export function agentAtWork(packageId: string | undefined): AgentAtWork | null {
  return packageId ? (working.get(packageId) ?? null) : null;
}
