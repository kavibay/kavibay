// SPDX-License-Identifier: MIT
import { defineProvider, type ProviderHostContext } from "@sdk/contract/sdk";

/**
 * Jira Cloud: issues and projects, reached only through this provider.
 *
 * The site is whatever address the person typed (`{{origin}}`, filled by the
 * host from the credential); email + API token go as HTTP Basic, attached
 * host-side. Jira's nested `fields` object and its transition model stop
 * here: a widget sees flat rows and moves an issue by status category
 * (to do, in progress, done) rather than by a per-workflow transition id.
 */

export const PROVIDER_ID = "kavibay.jira/jira";

export interface JiraProject {
  id: string;
  key: string;
  name: string;
}

export interface JiraIssue {
  id: string;
  key: string;
  summary: string;
  status: string;
  /** new (to do), indeterminate (in progress) or done. */
  statusCategory: string;
  priority: string;
  issueType: string;
  assignee: string;
  projectKey: string;
  updated: string;
  dueDate: string;
  /** The issue page on the Jira site. */
  url: string;
}

interface SearchArgs {
  jql: string;
  limit?: number;
}

interface MoveArgs {
  key: string;
  statusCategory: string;
}

interface CommentArgs {
  key: string;
  text: string;
}

const API = "{{origin}}/rest/api/3";
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const FIELDS = ["summary", "status", "priority", "issuetype", "assignee", "project", "updated", "duedate"];
const MY_ISSUES_JQL = "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC";
const CATEGORIES = ["new", "indeterminate", "done"];

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

function requireKey(raw: string | undefined): string {
  const key = (raw ?? "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(key)) throw new Error("key must look like ABC-123");
  return key;
}

/** `https://site.atlassian.net/rest/api/3/issue/10001` → the browse page. */
export function browseUrl(self: string, key: string): string {
  const at = self.indexOf("/rest/api/");
  return at > 0 && key ? `${self.slice(0, at)}/browse/${key}` : "";
}

export function mapIssue(raw: unknown): JiraIssue {
  const row = asRecord(raw);
  const key = asString(row.key);
  if (!key) throw new Error("issue missing key");
  const fields = asRecord(row.fields);
  const status = asRecord(fields.status);
  return {
    id: asString(row.id),
    key,
    summary: asString(fields.summary),
    status: asString(status.name),
    statusCategory: asString(asRecord(status.statusCategory).key),
    priority: asString(asRecord(fields.priority).name),
    issueType: asString(asRecord(fields.issuetype).name),
    assignee: asString(asRecord(fields.assignee).displayName),
    projectKey: asString(asRecord(fields.project).key),
    updated: asString(fields.updated),
    dueDate: asString(fields.duedate),
    url: browseUrl(asString(row.self), key),
  };
}

async function connected(host: ProviderHostContext): Promise<void> {
  if (!(await host.credentials.isConnected())) {
    throw { kind: "disconnected", message: "Jira is not connected" };
  }
}

/** The enhanced search (`/search/jql`); the old `/search` is gone on Cloud. */
async function search(host: ProviderHostContext, jql: string, limit: number): Promise<JiraIssue[]> {
  await connected(host);
  const raw = asRecord(
    await host.http.post<unknown>(`${API}/search/jql`, { jql, fields: FIELDS, maxResults: limit }),
  );
  if (!Array.isArray(raw.issues)) throw new Error("issues missing or not a list");
  return raw.issues.map(mapIssue);
}

const clampLimit = (value: unknown) =>
  Math.min(Math.max(Math.floor(Number(value) || DEFAULT_LIMIT), 1), MAX_LIMIT);

/** Atlassian Document Format: one paragraph per line, the least v3 accepts. */
export function adfText(text: string) {
  return {
    type: "doc",
    version: 1,
    content: text.split(/\r?\n/).map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    })),
  };
}

const issueSchema = {
  type: "object" as const,
  fields: {
    id: { type: "string" as const },
    key: { type: "string" as const },
    summary: { type: "string" as const },
    status: { type: "string" as const },
    statusCategory: { type: "string" as const },
    priority: { type: "string" as const },
    issueType: { type: "string" as const },
    assignee: { type: "string" as const },
    projectKey: { type: "string" as const },
    updated: { type: "string" as const },
    dueDate: { type: "string" as const },
    url: { type: "string" as const },
  },
};

export const jiraProvider = defineProvider({
  name: "jira",
  displayName: "Jira",
  requiresCredential: true,
  credentialType: "jiraApi",
  hosts: { fromCredential: "origin" },
  queries: {
    myIssues: {
      description: "Open Jira issues assigned to you, most recently updated first",
      args: {},
      result: { type: "list", of: issueSchema },
      key: () => [],
      staleTime: 60_000,
      fetch: async (_args: Record<string, never>, host): Promise<JiraIssue[]> =>
        search(host, MY_ISSUES_JQL, DEFAULT_LIMIT),
    },
    search: {
      description:
        "Jira issues matching a JQL query, e.g. project = ABC AND statusCategory != Done ORDER BY priority DESC. limit defaults to 25, at most 100. statusCategory is new (to do), indeterminate (in progress) or done.",
      args: {
        jql: { type: "string", label: "JQL", required: true },
        limit: { type: "number", label: "How many", required: false },
      },
      result: { type: "list", of: issueSchema },
      key: (args: SearchArgs) => [(args.jql ?? "").trim(), clampLimit(args.limit)],
      staleTime: 60_000,
      fetch: async (args: SearchArgs, host): Promise<JiraIssue[]> => {
        const jql = (args.jql ?? "").trim();
        if (!jql) throw new Error("jql required");
        return search(host, jql, clampLimit(args.limit));
      },
    },
    projects: {
      description: "The Jira projects you can see",
      args: {},
      result: {
        type: "list",
        of: {
          type: "object",
          fields: { id: { type: "string" }, key: { type: "string" }, name: { type: "string" } },
        },
      },
      key: () => [],
      staleTime: 5 * 60_000,
      fetch: async (_args: Record<string, never>, host): Promise<JiraProject[]> => {
        await connected(host);
        const raw = asRecord(await host.http.get<unknown>(`${API}/project/search`, { maxResults: 100 }));
        if (!Array.isArray(raw.values)) throw new Error("projects missing or not a list");
        return raw.values.map((value) => {
          const row = asRecord(value);
          return { id: asString(row.id), key: asString(row.key), name: asString(row.name) };
        });
      },
    },
  },
  actions: {
    moveIssue: {
      effect: "write",
      description:
        "Move a Jira issue to another status category: new (to do), indeterminate (in progress) or done. Uses the first transition of the issue's workflow that leads there.",
      args: {
        key: { type: "string", label: "Issue (ABC-123)", required: true },
        statusCategory: { type: "string", label: "new, indeterminate or done", required: true },
      },
      execute: async (args: MoveArgs, host): Promise<void> => {
        const key = requireKey(args.key);
        const category = (args.statusCategory ?? "").trim().toLowerCase();
        if (!CATEGORIES.includes(category)) throw new Error(`statusCategory must be one of ${CATEGORIES.join(", ")}`);
        await connected(host);
        const raw = asRecord(await host.http.get<unknown>(`${API}/issue/${key}/transitions`));
        const transitions = Array.isArray(raw.transitions) ? raw.transitions : [];
        const match = transitions
          .map(asRecord)
          .find((row) => asString(asRecord(asRecord(asRecord(row.to).statusCategory)).key) === category);
        if (!match) throw new Error(`no transition to ${category} for ${key}`);
        await host.http.post(`${API}/issue/${key}/transitions`, { transition: { id: asString(match.id) } });
      },
      invalidates: () => [{ query: "myIssues" }, { query: "search" }],
    },
    addComment: {
      effect: "write",
      description: "Add a plain-text comment to a Jira issue.",
      args: {
        key: { type: "string", label: "Issue (ABC-123)", required: true },
        text: { type: "string", label: "Comment", required: true },
      },
      execute: async (args: CommentArgs, host): Promise<void> => {
        const key = requireKey(args.key);
        const text = (args.text ?? "").trim();
        if (!text) throw new Error("the comment is empty");
        await connected(host);
        await host.http.post(`${API}/issue/${key}/comment`, { body: adfText(text) });
      },
    },
  },
});

export default jiraProvider;
