// SPDX-License-Identifier: MIT
/**
 * Jira provider: search body, issue flattening, transitions by category.
 * Run: npx tsx extensions/jira/provider.assert.ts
 */
import type { ProviderHostContext } from "@sdk/contract/sdk";
import { adfText, jiraProvider, type JiraIssue } from "./provider";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const ISSUE = {
  id: "10001",
  key: "ABC-7",
  self: "https://team.atlassian.net/rest/api/3/issue/10001",
  fields: {
    summary: "Fix login",
    status: { name: "In Review", statusCategory: { key: "indeterminate" } },
    priority: { name: "High" },
    issuetype: { name: "Bug" },
    assignee: { displayName: "Vika" },
    project: { key: "ABC" },
    updated: "2026-12-16T10:00:00.000+0100",
    duedate: null,
  },
};

const posts: Array<{ url: string; body: unknown }> = [];
const host: ProviderHostContext = {
  credentials: { isConnected: async () => true },
  http: {
    get: async <T>(): Promise<T> =>
      ({
        transitions: [
          { id: "11", to: { statusCategory: { key: "new" } } },
          { id: "31", to: { statusCategory: { key: "done" } } },
        ],
      }) as T,
    post: async <T>(url: string, body?: unknown): Promise<T> => {
      posts.push({ url, body });
      return { issues: [ISSUE] } as T;
    },
    put: async () => undefined as never,
    patch: async () => undefined as never,
  },
};

const mine = (await jiraProvider.queries.myIssues.fetch({}, host)) as JiraIssue[];
assert(posts[0]?.url === "{{origin}}/rest/api/3/search/jql", "enhanced search on the typed site");
assert(String((posts[0]!.body as { jql: string }).jql).includes("currentUser()"), "assigned to me");
const issue = mine[0];
assert(issue?.key === "ABC-7" && issue.status === "In Review" && issue.statusCategory === "indeterminate", "status");
assert(issue?.assignee === "Vika" && issue.dueDate === "" && issue.priority === "High", "flattened fields");
assert(issue?.url === "https://team.atlassian.net/browse/ABC-7", "browse url from self");

await jiraProvider.actions.moveIssue.execute({ key: "abc-7", statusCategory: "done" }, host);
assert(
  posts[posts.length - 1]?.url === "{{origin}}/rest/api/3/issue/ABC-7/transitions" &&
    (posts[posts.length - 1]!.body as { transition: { id: string } }).transition.id === "31",
  "the first transition into done is used",
);

let refused = false;
try {
  await jiraProvider.actions.moveIssue.execute({ key: "../x", statusCategory: "done" }, host);
} catch {
  refused = true;
}
assert(refused, "keys are validated before they reach a path");

assert(adfText("a\n\nb").content.length === 3, "one ADF paragraph per line");

console.log("jira provider.assert.ts: ok");
