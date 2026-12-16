// SPDX-License-Identifier: MIT
/**
 * Todoist provider: cursor paging, priority inversion, filters, actions.
 * Run: npx tsx extensions/todoist/provider.assert.ts
 */
import type { ProviderHostContext } from "@sdk/contract/sdk";
import { todoistProvider, type TodoistTask } from "./provider";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const calls: string[] = [];
const posts: Array<{ url: string; body: unknown }> = [];
const host: ProviderHostContext = {
  credentials: { isConnected: async () => true },
  http: {
    get: async <T>(url: string, params?: Record<string, string | number | boolean>): Promise<T> => {
      calls.push(`${url} ${JSON.stringify(params)}`);
      if (url.endsWith("/tasks") && !params?.cursor) {
        return {
          results: [
            { id: "1", content: "Later", priority: 1, due: null, project_id: "p" },
            { id: "2", content: "Urgent", priority: 4, due: { date: "2026-12-17", string: "tomorrow", is_recurring: false } },
          ],
          next_cursor: "c2",
        } as T;
      }
      if (url.endsWith("/tasks")) {
        return {
          results: [
            {
              id: "3",
              content: "Standup",
              priority: 2,
              due: { date: "2026-12-16T09:00:00", string: "every day 9am", is_recurring: true },
              labels: ["work"],
            },
          ],
          next_cursor: null,
        } as T;
      }
      return { results: [], next_cursor: null } as T;
    },
    post: async <T>(url: string, body?: unknown): Promise<T> => {
      posts.push({ url, body });
      return { id: "9", content: "New", priority: 4 } as T;
    },
    put: async () => undefined as never,
    patch: async () => undefined as never,
  },
};

const tasks = (await todoistProvider.queries.tasks.fetch({}, host)) as TodoistTask[];
assert(tasks.length === 3, "next_cursor pages are followed");
assert(tasks.map((t) => t.id).join(",") === "3,2,1", "due first, undated last");
const standup = tasks[0];
assert(standup?.dueDate === "2026-12-16" && standup.dueDateTime === "2026-12-16T09:00:00", "date with time");
assert(standup?.recurring && standup.priority === 3 && standup.labels[0] === "work", "flags and P3");
assert(tasks[1]?.priority === 1 && tasks[2]?.priority === 4, "API 4 is P1, API 1 is none");
assert(tasks[0]?.url === "https://app.todoist.com/app/task/3", "link");

await todoistProvider.queries.tasks.fetch({ filter: "today | overdue" }, host);
assert(calls[calls.length - 1]?.includes("/tasks/filter") && calls[calls.length - 1]?.includes("today | overdue"), "filters use /tasks/filter");

await todoistProvider.actions.completeTask.execute({ id: "2" }, host);
assert(posts[0]?.url === "https://api.todoist.com/api/v1/tasks/2/close", "close");

await todoistProvider.actions.createTask.execute({ content: " Buy milk ", due: "tomorrow", priority: 1 }, host);
const body = posts[1]?.body as Record<string, unknown>;
assert(body.content === "Buy milk" && body.due_string === "tomorrow" && body.priority === 4, "P1 is sent as 4");

console.log("todoist provider.assert.ts: ok");
