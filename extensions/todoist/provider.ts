// SPDX-License-Identifier: MIT
import { defineProvider, type ProviderHostContext } from "@sdk/contract/sdk";

/**
 * Todoist (API v1): tasks and projects, reached only through this provider.
 *
 * Todoist pages with `next_cursor` and counts priority backwards (API 4 is
 * what the app shows as P1). Both stop here: a widget gets one list and the
 * P-number a person sees in Todoist.
 */

export const PROVIDER_ID = "kavibay.todoist/todoist";

export interface TodoistProject {
  id: string;
  name: string;
  color: string;
  inbox: boolean;
  favorite: boolean;
}

export interface TodoistTask {
  id: string;
  content: string;
  description: string;
  projectId: string;
  /** As shown in Todoist: 1 = P1 (urgent) … 4 = no priority. */
  priority: number;
  /** YYYY-MM-DD, or "" without a due date. */
  dueDate: string;
  /** Full ISO time when the task has one, else null. */
  dueDateTime: string | null;
  /** Todoist's own wording, e.g. "every monday". */
  dueText: string;
  recurring: boolean;
  labels: string[];
  url: string;
}

interface TasksArgs {
  filter?: string;
  projectId?: string;
}

interface CreateTaskArgs {
  content: string;
  due?: string;
  projectId?: string;
  priority?: number;
}

interface TaskIdArgs {
  id: string;
}

const API = "https://api.todoist.com/api/v1";
const PAGE = 200;
const MAX_PAGES = 5;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

function requireId(raw: string | undefined, what: string): string {
  const id = (raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`${what} must be a Todoist id`);
  return id;
}

/** API priority 4 is P1. */
export const uiPriority = (api: unknown): number =>
  typeof api === "number" && api >= 1 && api <= 4 ? 5 - api : 4;

export function mapTask(raw: unknown): TodoistTask {
  const row = asRecord(raw);
  const id = asString(row.id);
  if (!id) throw new Error("task missing id");
  const due = asRecord(row.due);
  const dueDate = asString(due.date);
  return {
    id,
    content: asString(row.content),
    description: asString(row.description),
    projectId: asString(row.project_id),
    priority: uiPriority(row.priority),
    // `date` holds a datetime too when the task has a time; keep the day part.
    dueDate: dueDate.slice(0, 10),
    dueDateTime: asString(due.datetime) || (dueDate.length > 10 ? dueDate : "") || null,
    dueText: asString(due.string),
    recurring: due.is_recurring === true,
    labels: Array.isArray(row.labels) ? row.labels.filter((label): label is string => typeof label === "string") : [],
    url: `https://app.todoist.com/app/task/${id}`,
  };
}

export function mapProject(raw: unknown): TodoistProject {
  const row = asRecord(raw);
  const id = asString(row.id);
  if (!id) throw new Error("project missing id");
  return {
    id,
    name: asString(row.name),
    color: asString(row.color),
    inbox: row.inbox_project === true,
    favorite: row.is_favorite === true,
  };
}

/** Follows `next_cursor` so a widget never sees Todoist's pagination. */
async function listAll(
  host: ProviderHostContext,
  path: string,
  params: Record<string, string | number | boolean>,
): Promise<unknown[]> {
  if (!(await host.credentials.isConnected())) {
    throw { kind: "disconnected", message: "Todoist is not connected" };
  }
  const out: unknown[] = [];
  let cursor = "";
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const raw = asRecord(
      await host.http.get<unknown>(`${API}${path}`, { ...params, limit: PAGE, ...(cursor ? { cursor } : {}) }),
    );
    if (!Array.isArray(raw.results)) throw new Error("results missing or not a list");
    out.push(...raw.results);
    cursor = asString(raw.next_cursor);
    if (!cursor) break;
  }
  return out;
}

/** Due first (earliest on top), then by priority, then undated. */
function byDueThenPriority(a: TodoistTask, b: TodoistTask): number {
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return (a.dueDateTime ?? a.dueDate).localeCompare(b.dueDateTime ?? b.dueDate);
  }
  return a.priority - b.priority;
}

const taskSchema = {
  type: "object" as const,
  fields: {
    id: { type: "string" as const },
    content: { type: "string" as const },
    description: { type: "string" as const },
    projectId: { type: "string" as const },
    priority: { type: "number" as const },
    dueDate: { type: "string" as const },
    dueDateTime: { type: "string" as const, nullable: true },
    dueText: { type: "string" as const },
    recurring: { type: "boolean" as const },
    labels: { type: "list" as const, of: { type: "string" as const } },
    url: { type: "string" as const },
  },
};

export const todoistProvider = defineProvider({
  name: "todoist",
  displayName: "Todoist",
  requiresCredential: true,
  credentialType: "todoistApi",
  hosts: ["api.todoist.com"],
  linkHosts: ["app.todoist.com"],
  queries: {
    projects: {
      description: "Your Todoist projects",
      args: {},
      result: {
        type: "list",
        of: {
          type: "object",
          fields: {
            id: { type: "string" },
            name: { type: "string" },
            color: { type: "string" },
            inbox: { type: "boolean" },
            favorite: { type: "boolean" },
          },
        },
      },
      key: () => [],
      staleTime: 5 * 60_000,
      fetch: async (_args: Record<string, never>, host): Promise<TodoistProject[]> =>
        (await listAll(host, "/projects", {})).map(mapProject),
    },
    tasks: {
      description:
        "Open Todoist tasks, due first, then by priority (1 = P1 urgent … 4 = none). filter is a Todoist filter such as today, overdue | today, 7 days, #Work or p1; without it, every open task (or one project's, with projectId).",
      args: {
        filter: { type: "string", label: "Todoist filter (today, #Work …)", required: false },
        projectId: { type: "string", label: "Project", required: false, source: { query: "projects" } },
      },
      result: { type: "list", of: taskSchema },
      key: (args: TasksArgs) => [(args.filter ?? "").trim(), (args.projectId ?? "").trim()],
      staleTime: 60_000,
      fetch: async (args: TasksArgs, host): Promise<TodoistTask[]> => {
        const filter = (args.filter ?? "").trim();
        const projectId = (args.projectId ?? "").trim();
        const rows = filter
          ? await listAll(host, "/tasks/filter", { query: filter })
          : await listAll(host, "/tasks", projectId ? { project_id: requireId(projectId, "projectId") } : {});
        return rows.map(mapTask).sort(byDueThenPriority);
      },
    },
  },
  actions: {
    completeTask: {
      effect: "write",
      description: "Complete one Todoist task (a recurring task moves to its next date). id comes from tasks.",
      args: { id: { type: "string", label: "Task", required: true } },
      execute: async (args: TaskIdArgs, host): Promise<void> => {
        const id = requireId(args.id, "id");
        await host.http.post(`${API}/tasks/${id}/close`);
      },
      invalidates: () => [{ query: "tasks" }],
    },
    createTask: {
      effect: "write",
      description:
        "Add a Todoist task. due is natural language like tomorrow 9am or every friday; priority 1 (P1, urgent) to 4 (none); without projectId it goes to the Inbox.",
      args: {
        content: { type: "string", label: "Task", required: true },
        due: { type: "string", label: "Due (tomorrow 9am …)", required: false },
        projectId: { type: "string", label: "Project", required: false, source: { query: "projects" } },
        priority: { type: "number", label: "Priority (1–4)", required: false },
      },
      execute: async (args: CreateTaskArgs, host): Promise<TodoistTask> => {
        const content = (args.content ?? "").trim();
        if (!content) throw new Error("the task is empty");
        const body: Record<string, unknown> = { content };
        const due = (args.due ?? "").trim();
        if (due) body.due_string = due;
        const projectId = (args.projectId ?? "").trim();
        if (projectId) body.project_id = requireId(projectId, "projectId");
        const priority = Number(args.priority);
        if (Number.isInteger(priority) && priority >= 1 && priority <= 4) body.priority = 5 - priority;
        return mapTask(await host.http.post<unknown>(`${API}/tasks`, body));
      },
      invalidates: () => [{ query: "tasks" }],
    },
  },
});

export default todoistProvider;
