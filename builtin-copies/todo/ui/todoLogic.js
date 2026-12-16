// The built-in's todoLogic.ts as plain JS: flat parentId/order tree, moves, normalize.
/* exported TodoLogic */
// oxlint-disable-next-line no-unused-vars -- a global for app.js, loaded by the next <script>
const TodoLogic = (() => {
  const MAX_DEPTH = 5;
  const newId = () =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `todo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const createItem = (parentId, order) => ({ id: newId(), text: "", done: false, parentId, order, collapsed: false });
  const emptyState = () => ({ items: [createItem(null, 0)], width: 280, height: 260 });
  const indexById = (items) => new Map(items.map((i) => [i.id, i]));

  function childrenOf(items, parentId) {
    return items.filter((i) => i.parentId === parentId).slice().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }
  function depthOf(items, id) {
    const byId = indexById(items);
    let depth = 0;
    let cur = byId.get(id);
    const seen = new Set();
    while (cur && cur.parentId) {
      if (seen.has(cur.id)) break;
      seen.add(cur.id);
      depth += 1;
      cur = byId.get(cur.parentId);
    }
    return depth;
  }
  function subtreeHeight(items, id) {
    const kids = childrenOf(items, id);
    return kids.length ? 1 + Math.max(...kids.map((k) => subtreeHeight(items, k.id))) : 0;
  }
  function descendantIds(items, id) {
    const out = [];
    const walk = (parentId) => {
      for (const child of childrenOf(items, parentId)) {
        out.push(child.id);
        walk(child.id);
      }
    };
    walk(id);
    return out;
  }
  function visibleRows(items) {
    const rows = [];
    const walk = (parentId, depth) => {
      for (const item of childrenOf(items, parentId)) {
        const kids = childrenOf(items, item.id);
        rows.push({ id: item.id, depth, hasChildren: kids.length > 0, collapsed: item.collapsed });
        if (!item.collapsed && kids.length) walk(item.id, depth + 1);
      }
    };
    walk(null, 0);
    return rows;
  }
  function reindexOrders(items) {
    const groups = new Map();
    for (const item of items) {
      const list = groups.get(item.parentId) || [];
      list.push(item);
      groups.set(item.parentId, list);
    }
    const orderById = new Map();
    for (const list of groups.values()) {
      list.slice().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).forEach((item, index) => orderById.set(item.id, index));
    }
    return items.map((i) => ({ ...i, order: orderById.has(i.id) ? orderById.get(i.id) : i.order }));
  }
  const setItemText = (items, id, text) => items.map((i) => (i.id === id ? { ...i, text } : i));
  function toggleDone(items, id) {
    const item = items.find((i) => i.id === id);
    if (!item) return items;
    if (item.done) return items.map((i) => (i.id === id ? { ...i, done: false } : i));
    const cascade = new Set([id, ...descendantIds(items, id)]);
    return items.map((i) => (cascade.has(i.id) ? { ...i, done: true } : i));
  }
  const toggleCollapsed = (items, id) => items.map((i) => (i.id === id ? { ...i, collapsed: !i.collapsed } : i));
  const expandItem = (items, id) => items.map((i) => (i.id === id ? { ...i, collapsed: false } : i));
  function removeItem(items, id) {
    const drop = new Set([id, ...descendantIds(items, id)]);
    const next = reindexOrders(items.filter((i) => !drop.has(i.id)));
    return next.length ? next : [createItem(null, 0)];
  }
  function clearCompleted(items) {
    const kept = items.filter((i) => !i.done);
    if (kept.length === items.length) return items;
    const known = new Set(kept.map((i) => i.id));
    const next = reindexOrders(kept.map((i) => (i.parentId && !known.has(i.parentId) ? { ...i, parentId: null } : i)));
    return next.length ? next : [createItem(null, 0)];
  }
  function moveItem(items, dragId, targetId, placement) {
    if (dragId === targetId) return items;
    const drag = items.find((i) => i.id === dragId);
    const target = items.find((i) => i.id === targetId);
    if (!drag || !target || descendantIds(items, dragId).includes(targetId)) return items;
    const newParentId = placement === "into" ? targetId : target.parentId;
    const insertOrder =
      placement === "into"
        ? childrenOf(items, targetId).filter((c) => c.id !== dragId).length
        : placement === "before" ? target.order : target.order + 1;
    const parentDepth = newParentId == null ? -1 : depthOf(items, newParentId);
    if (parentDepth + 1 + subtreeHeight(items, dragId) > MAX_DEPTH) return items;
    let next = items.map((i) => (i.id === dragId ? { ...i, parentId: newParentId, order: -1 } : i));
    next = next.map((i) => (i.id !== dragId && i.parentId === newParentId && i.order >= insertOrder ? { ...i, order: i.order + 1 } : i));
    next = next.map((i) => (i.id === dragId ? { ...i, order: insertOrder } : i));
    if (placement === "into") next = expandItem(next, targetId);
    return reindexOrders(next);
  }
  function moveAmongSiblings(items, id, direction) {
    const item = items.find((i) => i.id === id);
    if (!item) return items;
    const siblings = childrenOf(items, item.parentId);
    const other = siblings[siblings.findIndex((s) => s.id === id) + direction];
    return other ? moveItem(items, id, other.id, direction < 0 ? "before" : "after") : items;
  }
  function addSiblingAfter(items, afterId) {
    const after = items.find((i) => i.id === afterId);
    if (!after) {
      const item = createItem(null, childrenOf(items, null).length);
      return { items: [...items, item], newId: item.id };
    }
    const newbie = createItem(after.parentId, after.order + 1);
    const shifted = items.map((i) => (i.parentId === after.parentId && i.order > after.order ? { ...i, order: i.order + 1 } : i));
    return { items: reindexOrders([...shifted, newbie]), newId: newbie.id };
  }
  function addRootItem(items) {
    const roots = childrenOf(items, null);
    const item = createItem(null, roots.length ? roots[roots.length - 1].order + 1 : 0);
    return { items: reindexOrders([...items, item]), newId: item.id };
  }
  function indentItem(items, id) {
    const item = items.find((i) => i.id === id);
    if (!item) return items;
    const siblings = childrenOf(items, item.parentId);
    const idx = siblings.findIndex((s) => s.id === id);
    if (idx <= 0) return items;
    const prev = siblings[idx - 1];
    if (depthOf(items, prev.id) + 1 + subtreeHeight(items, id) > MAX_DEPTH) return items;
    const lastChildOrder = childrenOf(items, prev.id).length;
    return reindexOrders(expandItem(items.map((i) => (i.id === id ? { ...i, parentId: prev.id, order: lastChildOrder } : i)), prev.id));
  }
  function outdentItem(items, id) {
    const item = items.find((i) => i.id === id);
    if (!item || item.parentId == null) return items;
    const parent = items.find((i) => i.id === item.parentId);
    if (!parent) return items;
    return reindexOrders(items.map((i) => {
      if (i.id === id) return { ...i, parentId: parent.parentId, order: parent.order + 1 };
      if (i.parentId === parent.parentId && i.order > parent.order) return { ...i, order: i.order + 1 };
      return i;
    }));
  }
  const placementFromYRatio = (r) => (r < 0.28 ? "before" : r > 0.72 ? "after" : "into");
  function normalizeState(raw) {
    if (!raw || typeof raw !== "object") return emptyState();
    const ids = new Set();
    const items = [];
    for (const entry of Array.isArray(raw.items) ? raw.items : []) {
      if (!entry || typeof entry !== "object") continue;
      const id = typeof entry.id === "string" && entry.id ? entry.id : newId();
      if (ids.has(id)) continue;
      ids.add(id);
      items.push({
        id,
        text: typeof entry.text === "string" ? entry.text : "",
        done: entry.done === true,
        parentId: typeof entry.parentId === "string" ? entry.parentId : null,
        order: typeof entry.order === "number" && Number.isFinite(entry.order) ? entry.order : items.length,
        collapsed: entry.collapsed === true,
      });
    }
    const linked = items.map((i) => (i.parentId && !ids.has(i.parentId) ? { ...i, parentId: null } : i));
    const byId = indexById(linked);
    const acyclic = linked.map((item) => {
      const seen = new Set();
      let cur = item;
      while (cur && cur.parentId) {
        if (seen.has(cur.id)) return { ...item, parentId: null };
        seen.add(cur.id);
        cur = byId.get(cur.parentId);
      }
      return item;
    });
    const next = reindexOrders(acyclic);
    return { items: next.length ? next : [createItem(null, 0)], width: 280, height: 260 };
  }
  return {
    normalizeState, visibleRows, setItemText, toggleDone, toggleCollapsed, removeItem, clearCompleted,
    moveItem, moveAmongSiblings, addSiblingAfter, addRootItem, indentItem, outdentItem, placementFromYRatio,
  };
})();
