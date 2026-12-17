// Markdown <-> HTML for the note: the subset the built-in's editor writes
// (paragraphs, # / ## headings, bullet, numbered and task lists with nesting,
// **bold**, *italic*, <u>underline</u>, ~~strike~~, `code`, [links](https://…)).
/* exported NotesMarkdown */
// oxlint-disable-next-line no-unused-vars -- a global for app.js, loaded by the next <script>
const NotesMarkdown = (() => {
  const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const safeUrl = (url) => /^https?:\/\//i.test(url.trim());

  function inline(text) {
    // <u> is the one tag the built-in writes into Markdown; keep it, escape the rest.
    let html = escapeHtml(text).replace(/&lt;u&gt;/g, "<u>").replace(/&lt;\/u&gt;/g, "</u>");
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) =>
      safeUrl(url) ? `<a href="${url}">${label}</a>` : m);
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>");
    html = html.replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, "$1<em>$2</em>");
    html = html.replace(/~~([^~]+)~~/g, "<s>$1</s>");
    return html;
  }

  const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(\[( |x|X)\]\s+)?(.*)$/;

  function parseList(lines, start, indent) {
    // Returns [html, nextIndex]. One list per run of same-kind items at `indent`.
    const first = LIST_RE.exec(lines[start]);
    const ordered = /\d/.test(first[2]);
    const task = Boolean(first[4] !== undefined);
    let html = task ? '<ul class="task">' : ordered ? "<ol>" : "<ul>";
    let i = start;
    while (i < lines.length) {
      const m = LIST_RE.exec(lines[i]);
      if (!m || m[1].length < indent) break;
      if (m[1].length > indent) {
        const [nested, next] = parseList(lines, i, m[1].length);
        html = html.replace(/<\/li>$/, `${nested}</li>`);
        i = next;
        continue;
      }
      const isTask = m[4] !== undefined;
      if (/\d/.test(m[2]) !== ordered || isTask !== task) break;
      const checked = isTask && m[4].toLowerCase() === "x";
      html += isTask
        ? `<li data-checked="${checked}"><input type="checkbox" contenteditable="false"${checked ? " checked" : ""}>${inline(m[5]) || "<br>"}</li>`
        : `<li>${inline(m[5]) || "<br>"}</li>`;
      i += 1;
    }
    return [`${html}${task ? "</ul>" : ordered ? "</ol>" : "</ul>"}`, i];
  }

  function toHtml(markdown) {
    const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
    let html = "";
    let para = [];
    const flush = () => {
      if (para.length) html += `<p>${para.map(inline).join("<br>")}</p>`;
      para = [];
    };
    for (let i = 0; i < lines.length; ) {
      const line = lines[i];
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (!line.trim()) {
        flush();
        i += 1;
      } else if (heading) {
        flush();
        const level = heading[1].length === 1 ? 1 : 2;
        html += `<h${level}>${inline(heading[2])}</h${level}>`;
        i += 1;
      } else if (LIST_RE.test(line)) {
        flush();
        const [list, next] = parseList(lines, i, LIST_RE.exec(line)[1].length);
        html += list;
        i = next;
      } else {
        para.push(line.replace(/\\$/, ""));
        i += 1;
      }
    }
    flush();
    return html || "<p><br></p>";
  }

  function inlineMd(node) {
    let out = "";
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        out += child.nodeValue.replace(/\u00a0/g, " ");
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === "input" || tag === "ul" || tag === "ol") continue;
      const inner = inlineMd(child);
      if (tag === "br") out += "\n";
      else if (tag === "strong" || tag === "b") out += inner.trim() ? `**${inner}**` : inner;
      else if (tag === "em" || tag === "i") out += inner.trim() ? `*${inner}*` : inner;
      else if (tag === "u") out += inner ? `<u>${inner}</u>` : "";
      else if (tag === "s" || tag === "strike" || tag === "del") out += inner ? `~~${inner}~~` : "";
      else if (tag === "code") out += `\`${inner}\``;
      else if (tag === "a") out += safeUrl(child.getAttribute("href") || "") ? `[${inner}](${child.getAttribute("href")})` : inner;
      else out += inner;
    }
    return out;
  }

  function listMd(list, depth) {
    const ordered = list.tagName.toLowerCase() === "ol";
    const task = list.classList.contains("task");
    const pad = "  ".repeat(depth);
    let out = "";
    let n = 1;
    for (const li of list.children) {
      if (li.tagName.toLowerCase() !== "li") continue;
      const box = li.querySelector(":scope > input[type=checkbox]");
      const marker = ordered ? `${n++}.` : "-";
      const check = task ? `[${box && box.checked ? "x" : " "}] ` : "";
      out += `${pad}${marker} ${check}${inlineMd(li).replace(/\n+$/, "").replace(/\n/g, " ")}\n`;
      for (const nested of li.querySelectorAll(":scope > ul, :scope > ol")) out += listMd(nested, depth + 1);
    }
    return out;
  }

  function toMarkdown(root) {
    const blocks = [];
    for (const node of root.childNodes) {
      if (node.nodeType === 3) {
        if (node.nodeValue.trim()) blocks.push(node.nodeValue.trim());
        continue;
      }
      if (node.nodeType !== 1) continue;
      const tag = node.tagName.toLowerCase();
      if (tag === "h1") blocks.push(`# ${inlineMd(node).trim()}`);
      else if (tag === "h2" || /^h[3-6]$/.test(tag)) blocks.push(`## ${inlineMd(node).trim()}`);
      else if (tag === "ul" || tag === "ol") blocks.push(listMd(node, 0).replace(/\n$/, ""));
      else {
        const text = inlineMd(node).replace(/\n$/, "");
        blocks.push(text.trim() ? text.replace(/\n/g, "\\\n") : "");
      }
    }
    while (blocks.length && blocks[blocks.length - 1] === "") blocks.pop();
    return blocks.filter((b, i) => b !== "" || (i > 0 && blocks[i - 1] !== "")).join("\n\n");
  }

  return { toHtml, toMarkdown };
})();
