// Copy of the built-in GitHub Actions widget (extensions/github): the newest
// (or running) workflow run with its jobs and steps, and the last runs below.
// A click opens the run on github.com.

const PROVIDER = "kavibay.github/github";

function statusLabel(status, conclusion) {
  const labels = { queued: "Queued", in_progress: "In progress", waiting: "Waiting", requested: "Requested", pending: "Pending" };
  if (labels[status]) return labels[status];
  if (status === "completed") {
    const done = { success: "Success", failure: "Failed", cancelled: "Cancelled", skipped: "Skipped", neutral: "Neutral",
      timed_out: "Timed out", action_required: "Action required", stale: "Stale" };
    return done[conclusion] || "Completed";
  }
  return String(status || "").replace(/_/g, " ");
}
function statusTone(status, conclusion) {
  if (["queued", "waiting", "pending", "requested"].includes(status)) return "queued";
  if (status === "in_progress") return "progress";
  if (status === "completed") {
    if (conclusion === "success") return "success";
    if (conclusion === "failure" || conclusion === "timed_out") return "failure";
    if (conclusion === "cancelled") return "cancelled";
  }
  return "neutral";
}
function mark(item) {
  const tone = statusTone(item.status, item.conclusion);
  return { success: "✓", failure: "✕", progress: "●", queued: "○", cancelled: "–" }[tone] || "·";
}
function relative(iso) {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const s = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  const days = Math.floor(s / 86400);
  return days < 30 ? `${days}d ago` : new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function progressOf(run) {
  let done = 0;
  let total = 0;
  for (const job of (run && run.jobs) || []) {
    for (const step of job.steps || []) {
      total += 1;
      if (step.status === "completed" || step.conclusion != null) done += 1;
    }
  }
  return { done, total };
}
const shouldExpand = (job) =>
  job.status === "in_progress" || job.status === "queued" || job.conclusion === "failure" || job.conclusion === "timed_out";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

kavibayWidget.define({
  async setup(ctx) {
    const owner = String(ctx.config.owner || "").trim();
    const repo = String(ctx.config.repo || "").trim();
    if (!owner || !repo) throw { kind: "unconfigured", message: "Owner and repository are required" };
    // The original keeps no data of its own; drop the hand-over cell if there is one.
    if ((await ctx.data.get("fromBuiltin")) !== undefined) await ctx.data.delete("fromBuiltin");

    const listeners = new Set();
    let status = null;
    const subscription = await ctx.providers[PROVIDER].subscribe("repoStatus", { owner, repo }, (state) => {
      if (state.status !== "success") return;
      status = state.data;
      for (const listener of listeners) listener();
    });
    window.addEventListener("pagehide", () => subscription.unsubscribe());

    return {
      title: repo,
      status: () => status,
      onChange: (listener) => listeners.add(listener),
      openRun: (url) => (url ? ctx.openExternal.open(url).catch(() => {}) : undefined),
    };
  },

  render(model, root) {
    const expanded = new Map();
    const wrap = el("div", "gha");
    const title = el("p", "title", model.title);
    const body = el("div", "content");
    wrap.append(title, body);
    root.append(wrap);

    function draw() {
      const status = model.status();
      const spotlight = status && status.spotlight;
      const recent = (status && status.recent) || [];
      const scroll = body.scrollTop;
      body.replaceChildren();
      if (!spotlight) {
        body.append(el("p", "muted", "No workflow runs yet."));
        return;
      }

      const section = el("section", "spotlight");
      const open = el("button", "open");
      open.type = "button";
      open.title = spotlight.htmlUrl;
      open.addEventListener("click", () => model.openRun(spotlight.htmlUrl));
      const meta = el("span", "meta");
      meta.append(el("span", "", spotlight.branch), el("span", "", "·"), el("span", "", relative(spotlight.updatedAt)));
      open.append(
        el("span", `pill ${statusTone(spotlight.status, spotlight.conclusion)}`, statusLabel(spotlight.status, spotlight.conclusion)),
        el("span", "name ellipsis", spotlight.name),
        meta,
      );
      const progress = progressOf(spotlight);
      if (progress.total > 0) {
        const fill = el("div");
        fill.style.width = `${Math.round((progress.done / progress.total) * 100)}%`;
        const bar = el("div", "bar");
        bar.append(fill);
        open.append(el("span", "count", `${progress.done}/${progress.total}`), bar);
      }
      section.append(open);

      if (spotlight.jobs && spotlight.jobs.length) {
        const jobs = el("ul", "jobs");
        for (const job of spotlight.jobs) {
          const isOpen = expanded.has(job.id) ? expanded.get(job.id) : shouldExpand(job);
          const li = el("li");
          const head = el("button", "job-head");
          head.type = "button";
          head.setAttribute("aria-expanded", String(isOpen));
          head.append(
            el("span", `mark tone-${statusTone(job.status, job.conclusion)}`, mark(job)),
            el("span", "job-name ellipsis", job.name),
            el("span", "job-status", statusLabel(job.status, job.conclusion)),
            el("span", `chev${isOpen ? " open" : ""}`, "›"),
          );
          head.addEventListener("click", () => {
            expanded.set(job.id, !isOpen);
            draw();
          });
          li.append(head);
          if (isOpen && job.steps && job.steps.length) {
            const steps = el("ul", "steps");
            for (const step of job.steps) {
              const row = el("li", `step${step.status === "in_progress" ? " pulse" : ""}`);
              row.append(el("span", `mark tone-${statusTone(step.status, step.conclusion)}`, mark(step)), el("span", "ellipsis", step.name));
              steps.append(row);
            }
            li.append(steps);
          }
          jobs.append(li);
        }
        section.append(jobs);
      } else if (spotlight.jobsError) {
        section.append(el("p", "muted", "Jobs unavailable"));
      }
      body.append(section);

      if (recent.length) {
        const list = el("ul", "recent");
        for (const run of recent) {
          const li = el("li");
          const row = el("button", "recent-row");
          row.type = "button";
          row.title = run.htmlUrl;
          row.addEventListener("click", () => model.openRun(run.htmlUrl));
          row.append(
            el("span", `mark tone-${statusTone(run.status, run.conclusion)}`, mark(run)),
            el("span", "recent-name ellipsis", run.name),
            el("span", "branch ellipsis", run.branch),
            el("span", "age", relative(run.updatedAt)),
          );
          li.append(row);
          list.append(li);
        }
        body.append(list);
      }
      body.scrollTop = scroll;
    }

    model.onChange(draw);
    draw();
  },
});
