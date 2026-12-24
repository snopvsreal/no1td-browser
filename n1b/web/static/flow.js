/* Trình soạn quy trình: sơ đồ khối nối dây. Dữ liệu G = {nodes, edges}; mọi thay đổi đi qua change() để hoàn tác được. */
(function () {
  "use strict";
  if (window.n1bFlow) { window.n1bFlow(); return; }          // hx-boost nạp lại script: chỉ gắn vào trang mới
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const W = 88, STEP = 200, ROW = 176, SNAP = 8;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fold = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
  const uid = () => Math.random().toString(16).slice(2, 10).padEnd(8, "0");
  const copy = o => JSON.parse(JSON.stringify(o));
  const svg = (d, s) => `<svg width="${s || 16}" height="${s || 16}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="${d}"/></svg>`;
  const I = { x: "M6 6l12 12M18 6 6 18", plus: "M12 5v14M5 12h14", play: "M7 5l12 7-12 7z", stop: "M6 6h12v12H6z", trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", power: "M12 4v8M7 7a7 7 0 1 0 10 0", more: "M5 12h.01M12 12h.01M19 12h.01",
    ok: "M5 12l5 5 9-10", err: "M12 7v6M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", warn: "M12 4 3 20h18zM12 10v5M12 17.500h.01", pin: "M9 4h6l-1 6 3 3H7l3-3zM12 13v8", retry: "M20 11a8 8 0 1 0-2.300 5.700M20 4v7h-7", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3", target: "M12 3v4M12 17v4M3 12h4M17 12h4M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z" };
  const toast = (m, e) => window.n1bToast(m, e);
  const api = async (url, body) => {
    const r = await fetch(url, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.text()).slice(0, 300) || "Lỗi " + r.status);
    return r.status === 204 ? null : r.json();
  };
  let E = null;                                             // trình soạn đang mở

  function mount() {
    const root = $("#fx"); if (!root) { E = null; return; }
    if (E && E.root === root) return;
    const data = JSON.parse($("#fx-data").textContent);
    E = { root, data, defs: data.defs.nodes, G: data.graph, id: data.id, sel: new Set(), esel: null, v: { x: 80, y: 200, k: 1 }, undo: [], redo: [], bad: data.problems || {}, run: null, ro: false, saved: "" };
    E.saved = JSON.stringify(E.G);
    const prof = $("#fx-prof"), last = localStorage.getItem("n1b-fx-prof");
    prof.innerHTML = data.profiles.length ? data.profiles.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("") : '<option value="">Chưa có hồ sơ</option>';
    if (data.profiles.some(p => p.id === last)) prof.value = last;
    prof.onchange = () => localStorage.setItem("n1b-fx-prof", prof.value);
    $("#fx-name").oninput = dirty; $("#fx-q").oninput = drawPal;
    draw(); fit(true); palette(false);
    if (data.run) { tab("runs").then(() => showRun(+data.run)); }
    const cv = $("#fx-cv"); cv.focus({ preventScroll: true });
    new ResizeObserver(() => { if (E && E.root === root) { view(); } }).observe(cv);
  }
  window.n1bFlow = mount;

  /* ---------- dữ liệu ---------- */
  const node = id => E.G.nodes.find(n => n.id === id);
  const def = n => E.defs[n.type];
  function weights(v) { let w = String(v || "").split(",").filter(x => x.trim()).map(x => Math.max(0, parseFloat(x) || 0)).slice(0, 10); if (!w.length) w = [50, 50]; const s = w.reduce((a, b) => a + b, 0) || 1; return w.map(x => Math.round(x * 1000 / s) / 10); }
  function outs(n) {
    let o = def(n).outs.map(x => x.slice());
    if (n.type === "switch") o = (n.params.cases || []).map((c, i) => ["c" + i, c.name || "Nhánh " + (i + 1)]).concat(o);
    if (n.type === "random") o = weights(n.params.weights).map((w, i) => ["r" + i, w + "%"]);
    if (n.onError === "branch" && o.length) o.push(["error", "Lỗi"]);
    return o;
  }
  const height = n => Math.max(W, outs(n).length * 32 + 24);
  const size = n => n.type === "sticky" ? [n.w || 240, n.h || 140] : [W, height(n)];
  function outPos(n, o) { const l = outs(n), i = l.findIndex(x => x[0] === o), h = height(n); return i < 0 ? null : [n.x + W, n.y + h * (i + 1) / (l.length + 1)]; }
  const inPos = n => [n.x, n.y + height(n) / 2];
  const hasIn = n => n.type !== "start" && n.type !== "sticky";
  function uniq(name, but) { const have = new Set(E.G.nodes.filter(n => n.id !== but).map(n => n.name)); let s = name, k = 1; while (have.has(s)) s = name + " " + (++k); return s; }
  function make(type, x, y, params) {
    const d = E.defs[type], p = {}; d.params.forEach(q => { p[q.k] = params && params[q.k] !== undefined ? params[q.k] : /pairs|vars|fields|conds|cases/.test(q.t) ? [] : q.d; });
    if (p.conds && !p.conds.length) p.conds = [{ l: "", op: "eq", r: "" }];
    if (p.cases && !p.cases.length) p.cases = [{ name: "", l: "", op: "eq", r: "" }, { name: "", l: "", op: "eq", r: "" }];
    if (p.fields && !p.fields.length) p.fields = [{ k: "", sel: "", attr: "" }];
    if (type === "set" && !p.vars.length) p.vars = [{ k: "", v: "" }];
    const n = { id: uid(), type, name: uniq(d.name), x: snap(x), y: snap(y), params: p };
    if (type === "sticky") { n.w = 240; n.h = 140; }
    return n;
  }
  const snap = v => Math.round(v / SNAP) * SNAP;
  /* làm 1 thay đổi: chụp lại để hoàn tác, vẽ lại, kiểm tra khối thiếu */
  function change(fn, keep) {
    if (E.ro) return; const was = JSON.stringify(E.G); fn();
    if (JSON.stringify(E.G) === was) { draw(); return; }
    if (!keep || E.lastKeep !== keep) { E.undo.push(was); if (E.undo.length > 100) E.undo.shift(); }
    E.lastKeep = keep || null; E.redo = []; dirty(); draw(); check();
  }
  function dirty() { const s = $("#fx-ok"); if (s) s.textContent = ""; window.n1bDirty(JSON.stringify(E.G) !== E.saved || $("#fx-name").value !== E.data.name || !E.id); }
  function back(from, to) { if (!from.length || E.ro) return; to.push(JSON.stringify(E.G)); E.G = JSON.parse(from.pop()); E.lastKeep = null; E.sel = new Set([...E.sel].filter(node)); dirty(); draw(); check(); }
  let checkT; function check() { clearTimeout(checkT); const me = E; checkT = setTimeout(async () => { try { const b = await api("/flows/check", { graph: me.G }); if (E === me) { me.bad = b; draw(); } } catch (e) { /* mất mạng: bỏ qua */ } }, 350); }
  function prune() { const ok = new Set(); E.G.nodes.forEach(n => outs(n).forEach(o => ok.add(n.id + "|" + o[0]))); E.G.edges = E.G.edges.filter(e => ok.has(e.from + "|" + e.out) && node(e.to)); }
  function link(a, o, b) { if (a === b && def(node(a)).outs.length === 0) return; const t = node(b); if (!t || !hasIn(t) || E.G.edges.some(e => e.from === a && e.out === o && e.to === b)) return; E.G.edges.push({ from: a, out: o, to: b }); }
  function remove(ids) {
    ids = [...ids].filter(i => node(i) && node(i).type !== "start"); if (!ids.length) return;
    change(() => {
      ids.forEach(i => {                                     // xoá khối giữa chừng: nối thẳng trước -> sau
        const ins = E.G.edges.filter(e => e.to === i && e.from !== i), out = E.G.edges.filter(e => e.from === i && e.to !== i);
        E.G.edges = E.G.edges.filter(e => e.from !== i && e.to !== i); E.G.nodes = E.G.nodes.filter(n => n.id !== i);
        const o0 = out.length && out.every(e => e.out === out[0].out) ? out : []; if (ids.length === 1) ins.forEach(a => o0.forEach(b => link(a.from, a.out, b.to)));
      }); E.sel.clear();
    });
  }

  /* ---------- vẽ ---------- */
  function sub(n) {
    const d = def(n), p = n.params;
    if (n.type === "start") return p.vars.length ? p.vars.map(v => v.k).filter(Boolean).join(", ") : "";
    if (n.type === "if" || (n.type === "loop" && p.mode === "while")) { const c = (p.conds || [])[0]; return c && c.l ? c.l.replace(/\{\{\s*|\s*\}\}/g, "") + " " + E.data.defs.ops[c.op] + " " + c.r : ""; }
    if (n.type === "loop") return p.mode === "times" ? p.times + " lần" : p.mode === "list" ? p.list : p.sel;
    if (n.type === "flow") return (E.data.flows.find(f => f.id === p.flow) || {}).name || "";
    if (n.type === "set" || (n.type === "write_file" && 0)) return p.vars.map(v => v.k).filter(Boolean).join(", ");
    if (n.type === "scroll") return p.to === "px" ? p.px + " px" : p.to === "el" ? p.sel : "";
    if (!d.sub) return ""; const s = d.sub.replace(/\{(\w+)\}/g, (_, k) => p[k] || ""); return /[^\s–giây-]/.test(s) ? s : "";
  }
  const colr = g => `--nc:var(--g-${g})`;
  function state(id) { const r = E.run && E.run.by[id]; return r && r.length ? r : null; }
  function draw() {
    const w = $("#fx-w"), used = new Set(E.G.edges.map(e => e.from + "|" + e.out)), keep = new Set();
    E.G.nodes.forEach(n => {
      keep.add(n.id); let el = E.root.querySelector(`[data-n="${n.id}"]`); const st = n.type === "sticky";
      if (!el) { el = document.createElement("div"); el.dataset.n = n.id; w.append(el); }
      el.style.transform = `translate(${n.x}px,${n.y}px)`;
      if (st) {
        el.className = "stk" + (E.sel.has(n.id) ? " sel" : ""); el.style.width = n.w + "px"; el.style.height = n.h + "px";
        if (!$("textarea", el)) el.innerHTML = `<p>${esc(n.params.text) || '<span class="muted">Nhấp đúp để ghi</span>'}</p>${E.ro ? "" : '<i class="rs"></i>'}`;
        return;
      }
      const rs = state(n.id), last = rs && rs[rs.length - 1], o = outs(n), h = height(n), s = sub(n), bad = !E.ro && E.bad[n.id];
      el.className = `fn ${n.type === "start" ? "start" : ""} ${E.sel.has(n.id) ? "sel" : ""} ${n.disabled ? "off" : ""} ${last ? ({ ok: "ok", error: "err", running: "run", stop: "stop" }[last.status]) : ""}`; el.style.cssText += ";" + colr(def(n).group);
      const html = `<div class="tb"><button type="button" data-fx="node-run" title="Chạy tới khối này" aria-label="Chạy tới khối này">${svg(I.play)}</button>${n.type === "start" ? "" : `<button type="button" data-fx="node-off" title="${n.disabled ? "Bật" : "Tắt"} khối (D)" aria-label="Bật, tắt khối">${svg(I.power)}</button><button type="button" data-fx="node-del" title="Xoá (Delete)" aria-label="Xoá khối">${svg(I.trash)}</button>`}<button type="button" data-fx="node-more" title="Thao tác khác" aria-label="Thao tác khác">${svg(I.more)}</button></div>
        <div class="bx" style="height:${h}px">${svg(def(n).icon, 34).replace("<svg", '<svg class="ic"')}
        <div class="bdg l">${"pin" in n ? `<span class="pin" title="Đang dùng kết quả đã ghim">${svg(I.pin)}</span>` : ""}${n.retry ? `<span class="rt" title="Thử lại ${n.retry.n} lần khi lỗi">${svg(I.retry)}</span>` : ""}</div>
        <div class="bdg">${last && last.status === "ok" ? `<span class="ok">${rs.length > 1 ? rs.length : ""}${svg(I.ok)}</span>` : last && last.status === "error" ? `<span class="err" title="${esc(last.msg)}">${svg(I.err)}</span>` : bad ? `<span class="warn" title="${esc(bad)}">${svg(I.warn)}</span>` : ""}</div></div>
        ${hasIn(n) ? `<div class="pt in" data-in style="left:0;top:${h / 2}px"></div>` : ""}
        ${o.map((x, i) => { const free = !used.has(n.id + "|" + x[0]); return `<div class="pt out${free ? " free" : ""}${x[1] ? " lab" : ""}" data-out="${x[0]}" style="left:${W}px;top:${h * (i + 1) / (o.length + 1)}px">${free ? `<button class="pl" type="button" data-fx="plus" title="Thêm khối tiếp theo" aria-label="Thêm khối sau ${esc(n.name)}"></button>` : ""}${x[1] ? `<em>${esc(x[1])}</em>` : ""}</div>`; }).join("")}
        <div class="nm"><b>${esc(n.name)}</b>${s ? `<small>${esc(s)}</small>` : ""}</div>`;
      if (el.__h !== html) { el.innerHTML = html; el.__h = html; }
    });
    $$("[data-n]", w).forEach(el => { if (!keep.has(el.dataset.n)) el.remove(); });
    edges(); $('[data-fx="undo"]').disabled = E.ro || !E.undo.length; $('[data-fx="redo"]').disabled = E.ro || !E.redo.length; mini();
  }
  function path(a, b, low) {
    const [x1, y1] = a, [x2, y2] = b;
    if (x2 >= x1 + 24) { const c = Math.max(36, (x2 - x1) / 2); return { d: `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`, m: [(x1 + x2) / 2, (y1 + y2) / 2] }; }
    const r = 14, yb = Math.max(low, y1 + 40, y2 + 40), s2 = 34;                        // dây quay về: vòng xuống dưới
    return { d: `M${x1} ${y1}H${x1 + s2 - r}q${r} 0 ${r} ${r}V${yb - r}q0 ${r} ${-r} ${r}H${x2 - s2 + r}q${-r} 0 ${-r} ${-r}V${y2 + r}q0 ${-r} ${r} ${-r}H${x2}`, m: [(x1 + x2) / 2, yb] };
  }
  function edges() {
    const s = $("#fx-e"), have = new Set(); $$(".fx-el", E.root).forEach(x => x.remove());
    E.G.edges.forEach((e, i) => {
      const a = node(e.from), b = node(e.to); if (!a || !b) return; const p1 = outPos(a, e.out); if (!p1) return;
      const lo = Math.min(a.x, b.x), hi = Math.max(a.x, b.x); let low = 0; E.G.nodes.forEach(n => { if (n.type !== "sticky" && n.x >= lo - 20 && n.x <= hi + 20 && n.y < Math.max(a.y, b.y) + ROW * .9) low = Math.max(low, n.y + height(n) + 62); });
      const p = path(p1, inPos(b), low), k = `${e.from}|${e.out}|${e.to}`; have.add(k); let g = s.querySelector(`[data-e="${CSS.escape(k)}"]`);
      if (!g) { g = document.createElementNS("http://www.w3.org/2000/svg", "g"); g.dataset.e = k; g.innerHTML = '<path class="hit"/><path class="ln" marker-end="url(#fx-a)"/>'; s.append(g); }
      g.children[0].setAttribute("d", p.d); g.children[1].setAttribute("d", p.d); g.__m = p.m;
      const rs = state(e.from), n = !rs ? 0 : e.out === "loop" ? (state(e.to) || []).length : rs.filter(r => r.port === e.out && r.status !== "running").length;
      g.setAttribute("class", (n && state(e.to) ? (e.out === "error" ? "err" : "ok") : "") + (E.esel === k ? " sel" : "") + (a.disabled || b.disabled ? " off" : ""));
      if (n > 1 && state(e.to)) { const l = document.createElement("div"); l.className = "fx-el"; l.textContent = n + " lần"; l.style.left = p.m[0] + "px"; l.style.top = p.m[1] - 12 + "px"; $("#fx-w").append(l); }
    });
    $$("[data-e]", s).forEach(g => { if (!have.has(g.dataset.e)) g.remove(); });
    const h = $(".fx-eb", E.root); if (h && !have.has(h.dataset.k)) h.remove();
  }
  function edgeBar(k) {
    let h = $(".fx-eb", E.root); const g = k && $("#fx-e").querySelector(`[data-e="${CSS.escape(k)}"]`);
    if (!g || E.ro) { if (h) h.remove(); return; }
    if (!h) { h = document.createElement("div"); h.className = "fx-eb"; h.innerHTML = `<button type="button" data-fx="edge-add" title="Chèn khối vào giữa" aria-label="Chèn khối vào giữa">${svg(I.plus, 14)}</button><button type="button" data-fx="edge-del" title="Xoá dây" aria-label="Xoá dây">${svg(I.trash, 14)}</button>`; $("#fx-w").append(h); }
    h.dataset.k = k; h.style.left = g.__m[0] + "px"; h.style.top = g.__m[1] + "px"; h.classList.add("on");
  }
  function view() {
    const { x, y, k } = E.v, cv = $("#fx-cv"); if (!cv) return; $("#fx-w").style.transform = `translate(${x}px,${y}px) scale(${k})`;
    const g = k < .5 ? 64 : 24; cv.style.backgroundSize = `${g * k}px ${g * k}px`; cv.style.backgroundPosition = `${x}px ${y}px`; $("#fx-z").textContent = Math.round(k * 100) + "%"; mini();
  }
  function box(ns) { let a = [1e9, 1e9, -1e9, -1e9]; ns.forEach(n => { const [w, h] = size(n); a = [Math.min(a[0], n.x), Math.min(a[1], n.y), Math.max(a[2], n.x + w), Math.max(a[3], n.y + h)]; }); return a; }
  function fit(first) {
    const cv = $("#fx-cv"), b = box(E.G.nodes), pad = 90, w = cv.clientWidth, h = cv.clientHeight, bw = b[2] - b[0] + pad * 2, bh = b[3] - b[1] + pad * 2 + 40;
    const k = Math.max(.15, Math.min(first === true ? 1 : 1.2, w / bw, (h - 60) / bh)); E.v = { k, x: (w - (b[2] + b[0]) * k) / 2, y: (h - 60 - (b[3] + b[1] + 40) * k) / 2 };
    if (E.G.nodes.length < 3) E.v = { k: 1, x: w * .3 - b[0], y: h * .4 - b[1] }; view();
  }
  function zoom(f, cx, cy) { const cv = $("#fx-cv"), v = E.v; if (cx === undefined) { cx = cv.clientWidth / 2; cy = cv.clientHeight / 2; } const k = Math.max(.15, Math.min(2.5, v.k * f)); v.x = cx - (cx - v.x) * k / v.k; v.y = cy - (cy - v.y) * k / v.k; v.k = k; view(); }
  const at = ev => { const r = $("#fx-cv").getBoundingClientRect(); return [(ev.clientX - r.left - E.v.x) / E.v.k, (ev.clientY - r.top - E.v.y) / E.v.k]; };
  function mm() { const cv = $("#fx-cv"), v = E.v, b = box(E.G.nodes), vis = [-v.x / v.k, -v.y / v.k, (cv.clientWidth - v.x) / v.k, (cv.clientHeight - v.y) / v.k], a = [Math.min(b[0], vis[0]) - 40, Math.min(b[1], vis[1]) - 40, Math.max(b[2], vis[2]) + 40, Math.max(b[3], vis[3]) + 40], s = Math.min(180 / (a[2] - a[0]), 112 / (a[3] - a[1])); return { vis, s, ox: (180 - (a[2] - a[0]) * s) / 2 - a[0] * s, oy: (112 - (a[3] - a[1]) * s) / 2 - a[1] * s }; }
  let mmT; function mini() { cancelAnimationFrame(mmT); mmT = requestAnimationFrame(() => {
    const c = $("#fx-mm"); if (!E || !c) return; const q = devicePixelRatio || 1; if (c.width !== 180 * q) { c.width = 180 * q; c.height = 112 * q; } const x = c.getContext("2d"), m = mm(), cs = getComputedStyle(document.documentElement), col = n => cs.getPropertyValue(n).trim();
    x.setTransform(q, 0, 0, q, 0, 0); x.clearRect(0, 0, 180, 112); E.G.nodes.forEach(n => { const [w, h] = size(n); x.fillStyle = n.type === "sticky" ? col("--warn-tint") : E.sel.has(n.id) ? col("--primary") : col("--t3"); x.fillRect(n.x * m.s + m.ox, n.y * m.s + m.oy, Math.max(3, w * m.s), Math.max(3, h * m.s)); });
    x.strokeStyle = col("--primary"); x.lineWidth = 1.5; x.strokeRect(m.vis[0] * m.s + m.ox, m.vis[1] * m.s + m.oy, (m.vis[2] - m.vis[0]) * m.s, (m.vis[3] - m.vis[1]) * m.s); }); }

  /* ---------- sắp xếp ---------- */
  function tidy() {
    change(() => {
      const next = {}, start = E.G.nodes.find(n => n.type === "start"), depth = {}, rowOf = {}; E.G.nodes.forEach(n => { const o = outs(n).map(x => x[0]); next[n.id] = E.G.edges.filter(e => e.from === n.id).sort((a, b) => o.indexOf(a.out) - o.indexOf(b.out) || node(a.to).y - node(b.to).y).map(e => e.to); });
      const seen = new Set(), walk = (id, stack) => { seen.add(id); stack.add(id); next[id] = next[id].filter(t => !stack.has(t)); next[id].forEach(t => { if (!seen.has(t)) walk(t, stack); }); stack.delete(id); };      // bỏ dây quay về
      const roots = [start.id]; walk(start.id, new Set()); E.G.nodes.forEach(n => { if (n.type !== "sticky" && !seen.has(n.id) && !E.G.edges.some(e => e.to === n.id)) { roots.push(n.id); walk(n.id, new Set()); } }); E.G.nodes.forEach(n => { if (n.type !== "sticky" && !seen.has(n.id)) { roots.push(n.id); walk(n.id, new Set()); } });
      const deep = (id, d) => { if ((depth[id] ?? -1) >= d) return; depth[id] = d; next[id].forEach(t => deep(t, d + 1)); }; roots.forEach(r => deep(r, 0));
      let row = 0; const put = id => { if (rowOf[id] !== undefined) return rowOf[id]; rowOf[id] = -1; const ys = next[id].filter(t => rowOf[t] === undefined).map(put); return rowOf[id] = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : row++; }; roots.forEach(put);
      const y0 = start.y, x0 = start.x, r0 = rowOf[start.id]; E.G.nodes.forEach(n => { if (n.type === "sticky") return; n.x = snap(x0 + depth[n.id] * STEP); n.y = snap(y0 + (rowOf[n.id] - r0) * ROW - (height(n) - W) / 2); });
    }); fit();
  }

  /* ---------- bảng chọn khối ---------- */
  function palette(on, pend) { E.pend = on ? pend || null : null; const p = $("#fx-pal"); p.hidden = !on; if (on) { $("#fx-q").value = ""; E.pi = 0; drawPal(); $("#fx-q").focus(); } }
  function drawPal() {
    const q = fold($("#fx-q").value.trim()), w = q.split(/\s+/), g = E.data.defs.groups; let h = "", i = 0; E.pl = [];
    Object.keys(g).forEach(k => { const l = Object.entries(E.defs).filter(([t, d]) => d.group === k && t !== "start" && !(E.pend && t === "sticky") && w.every(x => fold(d.name + " " + d.kw + " " + g[k]).includes(x))); if (!l.length) return;
      h += `<h3>${esc(g[k])}</h3>` + l.map(([t, d]) => { E.pl.push(t); return `<button type="button" draggable="true" data-type="${t}" class="${q && i++ === E.pi ? "on" : ""}" style="${colr(k)}">${svg(d.icon, 20)}${esc(d.name)}</button>`; }).join(""); });
    $("#fx-pal-b").innerHTML = h || '<div class="none">Không có khối nào khớp</div>'; const on = $("#fx-pal-b .on"); if (on) on.scrollIntoView({ block: "nearest" });
  }
  function add(type, pos) {
    const pd = E.pend; let n;
    change(() => {
      const cv = $("#fx-cv"); let x, y;
      if (pos) [x, y] = pos;
      else if (pd && pd.from) { const a = node(pd.from), p = outPos(a, pd.out), i = outs(a).findIndex(o => o[0] === pd.out), m = outs(a).length; x = a.x + STEP; y = m > 1 ? a.y + (height(a) - W) / 2 + (i - (m - 1) / 2) * ROW : p[1] - W / 2; if (pd.to) { const t = node(pd.to); if (t.x >= a.x && t.x - x < STEP) shift(t, x + STEP - t.x, a.id); } }
      else if (pd && pd.to) { x = node(pd.to).x - STEP; y = node(pd.to).y; }
      else { const s = E.sel.size === 1 && node([...E.sel][0]), o = s && s.type !== "sticky" && outs(s).find(q => !E.G.edges.some(e => e.from === s.id && e.out === q[0])); if (o && type !== "sticky") { E.pend = { from: s.id, out: o[0] }; x = s.x + STEP; y = s.y; } else { x = (cv.clientWidth / 2 - E.v.x) / E.v.k - W / 2; y = (cv.clientHeight / 2 - E.v.y) / E.v.k - W / 2; } }
      while (E.G.nodes.some(o => o.type !== "sticky" && type !== "sticky" && Math.abs(o.x - x) < 100 && Math.abs(o.y - y) < 120)) y += ROW;
      n = make(type, x, y); E.G.nodes.push(n); const p = E.pend;
      if (p && p.from && hasIn(n)) { if (p.to) E.G.edges = E.G.edges.filter(e => !(e.from === p.from && e.out === p.out && e.to === p.to)); link(p.from, p.out, n.id); const o = outs(n)[0]; if (p.to && o) link(n.id, n.type === "loop" ? "done" : o[0], p.to); }
      else if (p && p.to && outs(n).length) link(n.id, outs(n)[0][0], p.to);
      E.sel = new Set([n.id]);
    });
    palette(false); reveal(n); $("#fx-cv").focus({ preventScroll: true });
    if (type === "sticky") editSticky(n.id); else if (def(n).params.length) openNode(n.id);
    return n;
  }
  function shift(t, dx, but) { const seen = new Set([but]), go = id => { if (seen.has(id)) return; seen.add(id); const n = node(id); n.x += dx; E.G.edges.filter(e => e.from === id).forEach(e => { if (node(e.to).x >= n.x - dx) go(e.to); }); }; go(t.id); }
  function reveal(n) { const cv = $("#fx-cv"), k = E.v.k, x = n.x * k + E.v.x, y = n.y * k + E.v.y, m = 110; if (x < m) E.v.x += m - x; if (x > cv.clientWidth - m - W) E.v.x -= x - (cv.clientWidth - m - W); if (y < m) E.v.y += m - y; if (y > cv.clientHeight - m - W - 40) E.v.y -= y - (cv.clientHeight - m - W - 40); view(); }
  function editSticky(id) { const el = $(`[data-n="${id}"]`), n = node(id); if (!el || E.ro || $("textarea", el)) return; const t = document.createElement("textarea"); t.value = n.params.text; el.append(t); t.focus(); t.select(); t.onblur = () => { const v = t.value; t.remove(); change(() => { n.params.text = v; }); draw(); }; t.onkeydown = e => { e.stopPropagation(); if (e.key === "Escape") t.blur(); }; }

  /* ---------- chuột ---------- */
  let drag = null, space = false;
  document.addEventListener("pointerdown", ev => {
    if (!E) return; const cv = ev.target.closest("#fx-cv"); if (!ev.target.closest("#fx-ctx")) ctx(null); if (!cv) return;
    if (ev.target.closest("button, select, textarea, .fx-ctx, .fx-msg")) { if (!ev.target.closest("[data-n]")) return; if (ev.target.closest(".tb, textarea")) return; }
    cv.focus({ preventScroll: true }); const el = ev.target.closest("[data-n]"), n = el && node(el.dataset.n), p = at(ev), base = { x: ev.clientX, y: ev.clientY, p, moved: false };
    if (ev.target.id === "fx-mm") { drag = { ...base, t: "mm" }; mmGo(ev); }
    else if (ev.button === 1 || (ev.button === 0 && (space || ev.ctrlKey && !el))) { ev.preventDefault(); drag = { ...base, t: "pan", v: { ...E.v } }; cv.classList.add("pan", "down"); }
    else if (ev.button !== 0) return;
    else if (!E.ro && ev.target.closest("[data-out]")) drag = { ...base, t: "wire", from: n.id, out: ev.target.closest("[data-out]").dataset.out };
    else if (!E.ro && ev.target.closest("[data-in]")) drag = { ...base, t: "wire", to: n.id };
    else if (!E.ro && ev.target.classList.contains("rs")) drag = { ...base, t: "size", n, w: n.w, h: n.h };
    else if (n) {
      E.esel = null; if (ev.shiftKey || ev.ctrlKey) { E.sel.has(n.id) ? E.sel.delete(n.id) : E.sel.add(n.id); } else if (!E.sel.has(n.id)) E.sel = new Set([n.id]);
      let ids = new Set(E.sel); if (n.type === "sticky") { const [a, b, c, d] = [n.x, n.y, n.x + n.w, n.y + n.h]; E.G.nodes.forEach(m => { const [w, h] = size(m); if (m.x >= a && m.y >= b && m.x + w <= c && m.y + h <= d) ids.add(m.id); }); }
      drag = { ...base, t: "move", id: n.id, at: [...ids].map(i => [node(i), node(i).x, node(i).y]), was: JSON.stringify(E.G) }; draw();
    } else { const g = ev.target.closest("[data-e]"); E.esel = g ? g.dataset.e : null; if (!ev.shiftKey) E.sel.clear(); drag = g ? null : { ...base, t: "band", keep: new Set(E.sel) }; draw(); }
    if (drag) drag.pid = ev.pointerId;
  });
  function mmGo(ev) { const r = $("#fx-mm").getBoundingClientRect(), m = drag.m || (drag.m = mm()), cv = $("#fx-cv"), x = (ev.clientX - r.left - m.ox) / m.s, y = (ev.clientY - r.top - m.oy) / m.s; E.v.x = cv.clientWidth / 2 - x * E.v.k; E.v.y = cv.clientHeight / 2 - y * E.v.k; view(); }
  const under = ev => { const l = document.elementsFromPoint(ev.clientX, ev.clientY).map(x => x.closest("[data-n]")).filter(Boolean); return l.length ? node(l[0].dataset.n) : null; };
  document.addEventListener("pointermove", ev => {
    if (!E) return;
    if (!drag) { const g = ev.target.closest && ev.target.closest("[data-e], .fx-eb"); if (g) { edgeBar(g.dataset.e || g.dataset.k); clearTimeout(E.ebT); E.ebT = 0; } else if ($(".fx-eb", E.root) && !E.ebT) E.ebT = setTimeout(() => { if (E) { edgeBar(null); E.ebT = 0; } }, 350); return; }
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) { drag.moved = true; try { $("#fx-cv").setPointerCapture(drag.pid); } catch (e) { /* chuột giả */ } }      // bắt chuột sớm hơn thì nhấp đúp không còn biết bấm trúng khối nào
    const k = E.v.k, p = at(ev);
    if (drag.t === "pan") { E.v.x = drag.v.x + dx; E.v.y = drag.v.y + dy; view(); }
    if (drag.t === "mm") mmGo(ev);
    if (drag.t === "move" && !E.ro) { const [n0, x0, y0] = drag.at.find(a => a[0].id === drag.id), sx = snap(x0 + dx / k) - x0, sy = snap(y0 + dy / k) - y0; if (n0) drag.at.forEach(([n, x, y]) => { n.x = x + sx; n.y = y + sy; }); drag.at.forEach(([n]) => { $(`[data-n="${n.id}"]`).style.transform = `translate(${n.x}px,${n.y}px)`; }); edges(); edgeBar(null); mini(); }
    if (drag.t === "size") { drag.n.w = Math.max(120, snap(drag.w + dx / k)); drag.n.h = Math.max(64, snap(drag.h + dy / k)); draw(); }
    if (drag.t === "band") { const [a, b] = drag.p, [c, d] = p, l = Math.min(a, c), t = Math.min(b, d), r = Math.max(a, c), m = Math.max(b, d), el = $("#fx-band"); el.hidden = false; el.style.cssText = `left:${l * k + E.v.x}px;top:${t * k + E.v.y}px;width:${(r - l) * k}px;height:${(m - t) * k}px`; E.sel = new Set(drag.keep); E.G.nodes.forEach(n => { const [w, h] = size(n); if (n.type === "sticky" ? n.x >= l && n.y >= t && n.x + w <= r && n.y + h <= m : n.x < r && n.x + w > l && n.y < m && n.y + h > t) E.sel.add(n.id); }); $$("[data-n]", E.root).forEach(x => x.classList.toggle("sel", E.sel.has(x.dataset.n))); }
    if (drag.t === "wire") {
      let g = $("#fx-e .tmp"); if (!g) { g = document.createElementNS("http://www.w3.org/2000/svg", "path"); g.setAttribute("class", "ln tmp"); $("#fx-e").append(g); }
      const a = drag.from ? outPos(node(drag.from), drag.out) : p, b = drag.from ? p : inPos(node(drag.to)), c = Math.max(30, Math.abs(b[0] - a[0]) / 2); g.setAttribute("d", `M${a[0]} ${a[1]}C${a[0] + c} ${a[1]} ${b[0] - c} ${b[1]} ${b[0]} ${b[1]}`);
      const t = under(ev); $$(".fn.drop", E.root).forEach(x => x.classList.remove("drop")); if (t && t.type !== "sticky" && (drag.from ? hasIn(t) : outs(t).length)) $(`[data-n="${t.id}"]`).classList.add("drop");
    }
  });
  document.addEventListener("pointerup", ev => {
    if (!E || !drag) return; const d = drag; drag = null; const cv = $("#fx-cv"); cv.classList.remove("down"); if (!space) cv.classList.remove("pan"); $("#fx-band").hidden = true; const tmp = $("#fx-e .tmp"); if (tmp) tmp.remove(); $$(".fn.drop", E.root).forEach(x => x.classList.remove("drop"));
    if (d.t === "move" && d.moved && JSON.stringify(E.G) !== d.was) { E.undo.push(d.was); E.redo = []; E.lastKeep = null; dirty(); draw(); }
    else if (d.t === "move" && !d.moved && !ev.shiftKey && !ev.ctrlKey && E.sel.size > 1) { E.sel = new Set([d.id]); draw(); }
    if (d.t === "size" && d.moved) { const w = d.n.w, h = d.n.h; d.n.w = d.w; d.n.h = d.h; change(() => { d.n.w = w; d.n.h = h; }); }
    if (d.t === "wire") {
      if (!d.moved) { if (d.from) palette(true, { from: d.from, out: d.out }); else palette(true, { to: d.to }); return; }
      const t = under(ev), els = document.elementsFromPoint(ev.clientX, ev.clientY), port = els.map(x => x.closest("[data-out]")).find(Boolean);
      if (t && t.type !== "sticky") { if (d.from && hasIn(t)) change(() => link(d.from, d.out, t.id)); else if (d.to && outs(t).length) change(() => link(t.id, port ? port.dataset.out : (outs(t).find(o => !E.G.edges.some(e => e.from === t.id && e.out === o[0])) || outs(t)[0])[0], d.to)); }
      else { const p = at(ev); palette(true, d.from ? { from: d.from, out: d.out, pos: [p[0], p[1] - W / 2] } : { to: d.to, pos: [p[0] - W, p[1] - W / 2] }); }
    }
  });
  document.addEventListener("dblclick", ev => { if (!E || !ev.target.closest("#fx-cv") || ev.target.closest("button, select, .pt, #fx-mm, .fx-msg")) return; const el = ev.target.closest("[data-n]"), n = el && node(el.dataset.n); if (n) n.type === "sticky" ? editSticky(n.id) : openNode(n.id); else if (!E.ro && !ev.target.closest("[data-e]")) { const p = at(ev); palette(true, { pos: [p[0] - W / 2, p[1] - W / 2] }); } });
  document.addEventListener("wheel", ev => {
    if (!E || !ev.target.closest("#fx-cv") || ev.target.closest("textarea")) return; ev.preventDefault(); const r = $("#fx-cv").getBoundingClientRect();
    if (ev.ctrlKey || ev.metaKey) zoom(Math.exp(-ev.deltaY * .0016), ev.clientX - r.left, ev.clientY - r.top); else { E.v.x -= ev.shiftKey ? ev.deltaY : ev.deltaX; E.v.y -= ev.shiftKey ? 0 : ev.deltaY; view(); }
  }, { passive: false });
  document.addEventListener("contextmenu", ev => { if (!E || !ev.target.closest("#fx-cv") || ev.target.closest("textarea")) return; ev.preventDefault(); if (E.ro) return; const el = ev.target.closest("[data-n]"); if (el && !E.sel.has(el.dataset.n)) { E.sel = new Set([el.dataset.n]); draw(); } ctx(ev, el && el.dataset.n); });
  function ctx(ev, id) {
    const m = $("#fx-ctx"); if (!m) return; if (!ev) { m.hidden = true; return; }
    const n = id && node(id), r = $("#fx-cv").getBoundingClientRect(), many = E.sel.size > 1, st = n && n.type === "sticky", b = (fx, t, k, dis, c) => `<button type="button" role="menuitem" data-fx="${fx}" class="${c || ""}" ${dis ? "disabled" : ""}>${t}<span>${k || ""}</span></button>`; E.cp = at(ev);
    m.innerHTML = n ? (many || st ? "" : b("open", "Mở cài đặt", "Enter") + b("node-run", "Chạy tới khối này") + b("node-one", "Chạy riêng khối này", "", n.type === "start" || /loop|break|continue/.test(n.type)) + b("rename", "Đổi tên", "F2") + "<hr>")
      + (st ? "" : b("node-off", n.disabled ? "Bật" : "Tắt", "D", n.type === "start" && !many) + (many ? "" : b("node-pin", "pin" in n ? "Bỏ ghim kết quả" : "Ghim kết quả", "P", !("pin" in n) && !state(n.id)))) + b("copy", "Chép", "Ctrl C") + b("dup", "Nhân đôi", "Ctrl D") + "<hr>" + b("del", many ? `Xoá ${E.sel.size} khối` : "Xoá", "Delete", n.type === "start" && !many, "danger")
      : b("add-here", "Thêm khối", "Tab") + b("sticky-here", "Thêm ghi chú", "Shift S") + b("paste", "Dán", "Ctrl V") + "<hr>" + b("all", "Chọn tất cả", "Ctrl A") + b("tidy", "Sắp xếp lại", "Shift A") + b("fit", "Vừa màn hình", "1");
    m.hidden = false; const x = ev.clientX ? ev.clientX - r.left : (n.x + W) * E.v.k + E.v.x, y = ev.clientX ? ev.clientY - r.top : n.y * E.v.k + E.v.y; m.style.left = Math.min(x, r.width - m.offsetWidth - 8) + "px"; m.style.top = Math.max(8, Math.min(y, r.height - m.offsetHeight - 8)) + "px";
  }

  /* ---------- lệnh ---------- */
  const one = () => E.sel.size === 1 ? node([...E.sel][0]) : null;
  const A = {
    add: () => palette($("#fx-pal").hidden), palx: () => { palette(false); $("#fx-cv").focus(); }, sticky: () => { E.pend = null; E.sel.clear(); add("sticky"); }, fit, zin: () => zoom(1.25), zout: () => zoom(.8), z100: () => zoom(1 / E.v.k), undo: () => back(E.undo, E.redo), redo: () => back(E.redo, E.undo), tidy,
    all: () => { E.sel = new Set(E.G.nodes.map(n => n.id)); draw(); }, open: () => one() && openNode(one().id), del: () => { if (E.esel) { const k = E.esel; E.esel = null; cut(k); } else remove(E.sel); },
    dup: () => paste(JSON.stringify(pack()), 40), copy: () => { navigator.clipboard.writeText(JSON.stringify(pack())).then(() => toast("Đã chép " + E.sel.size + " khối")).catch(() => toast("Bấm Ctrl C để chép", true)); }, paste: async () => { try { paste(await navigator.clipboard.readText(), 0, E.cp); } catch (e) { toast("Bấm Ctrl V để dán", true); } },
    rename: () => { const n = one(); if (n && n.type !== "sticky") openNode(n.id).then(() => { const i = $("#nd-name"); i.focus(); i.select(); }); },
    "add-here": () => palette(true, { pos: [E.cp[0] - W / 2, E.cp[1] - W / 2] }), "sticky-here": () => { E.pend = null; add("sticky", E.cp); },
    "node-del": b => remove([own(b)]), "node-off": b => { const ids = b && b.closest(".fn") ? [own(b)] : [...E.sel], ns = ids.map(node).filter(n => n && n.type !== "start" && n.type !== "sticky"); if (!ns.length) return; const on = ns.every(n => n.disabled); change(() => ns.forEach(n => { if (on) delete n.disabled; else n.disabled = true; })); },
    "node-more": (b, ev) => { E.sel = new Set([own(b)]); draw(); ctx(ev, own(b)); }, "node-run": b => test({ until: own(b) || one().id }), "node-one": () => one() && test({ node: one().id }),
    "node-pin": () => { const n = one(); if (!n || n.type === "sticky" || n.type === "start") return; const r = state(n.id); if ("pin" in n) change(() => { delete n.pin; }); else if (r) change(() => { n.pin = copy(r[r.length - 1].out ?? null); }); else toast("Chạy thử trước rồi ghim kết quả", true); },
    plus: b => { const p = b.closest("[data-out]"); palette(true, { from: own(b), out: p.dataset.out }); },
    "edge-add": b => { const [from, out, to] = b.parentNode.dataset.k.split("|"); palette(true, { from, out, to }); }, "edge-del": b => cut(b.parentNode.dataset.k),
    tab: b => tab(b.dataset.v), save, test: () => E.run && E.run.live ? stop() : test({}), runmany, versions, keys, folder: () => fetch("/flows/folder", { method: "POST" }),
    clone: async () => { if (await save()) htmx.ajax("POST", `/flows/${E.id}/clone`, { swap: "none" }); }, export: async () => { if (E.id && !window.n1bDirty() || await save()) { const a = document.createElement("a"); a.href = `/flows/${E.id}/export`; a.setAttribute("hx-boost", "false"); a.download = ""; document.body.append(a); a.click(); a.remove(); } },
    remove: () => ask("Xoá quy trình này?", "Các lần chạy cũ vẫn giữ. Không khôi phục được quy trình.", "Xoá quy trình", true, () => { window.n1bDirty(false); if (E.id) htmx.ajax("POST", `/flows/${E.id}/delete`, { swap: "none" }); else location.href = "/flows"; }),
    halt: () => stop(),
    rec, recdone: () => recEnd(false), recdrop: () => recEnd(true), recx: b => api(`/flows/rec/${R.pid}/drop`, { i: +b.dataset.i }).then(() => { R.k = ""; }),
    adopt: () => { const g = copy(E.G); tab("edit"); change(() => { E.G = g; }); fit(); toast("Đã đưa sơ đồ của lần chạy này vào trang soạn"); }
  };
  const own = b => { const n = b && b.closest("[data-n]"); return n && n.dataset.n; };
  const cut = k => change(() => { E.G.edges = E.G.edges.filter(e => `${e.from}|${e.out}|${e.to}` !== k); });
  function pack() { const ns = E.G.nodes.filter(n => E.sel.has(n.id) && n.type !== "start"), ids = new Set(ns.map(n => n.id)); return { n1bflow: 1, nodes: ns, edges: E.G.edges.filter(e => ids.has(e.from) && ids.has(e.to)) }; }
  function paste(t, off, pos) {
    let d; try { d = JSON.parse(t); } catch (e) { return false; } if (d && d.graph) d = { ...d.graph, n1bflow: 1 }; if (!d || !d.n1bflow || !Array.isArray(d.nodes)) return false;
    const ns = copy(d.nodes).filter(n => E.defs[n.type] && n.type !== "start"); if (!ns.length) return true; const map = {}, b = box(ns), cv = $("#fx-cv"); let dx = off, dy = off; if (!off) { const c = pos || [(cv.clientWidth / 2 - E.v.x) / E.v.k - (b[2] - b[0]) / 2, (cv.clientHeight / 2 - E.v.y) / E.v.k - (b[3] - b[1]) / 2]; dx = snap(c[0] - b[0]); dy = snap(c[1] - b[1]); }
    change(() => { ns.forEach(n => { const id = uid(); map[n.id] = id; n.id = id; n.x = snap(n.x + dx); n.y = snap(n.y + dy); const nm = uniq(n.name || def(n).name); n.name = nm; E.G.nodes.push(n); }); (d.edges || []).forEach(e => { if (map[e.from] && map[e.to]) link(map[e.from], e.out, map[e.to]); }); E.sel = new Set(ns.map(n => n.id)); prune(); }); return true;
  }
  function ask(h, p, ok, danger, fn) { const d = $("#ask"); $("h2", d).textContent = h; $("p", d).textContent = p; $("p", d).parentNode.hidden = !p; const b = $("[data-ok]", d); b.textContent = ok; b.classList.toggle("danger", !!danger); b.onclick = () => { d.close(); fn(); }; d.showModal(); $("[data-no]", d).focus(); }

  document.addEventListener("click", ev => {
    if (!E) return; const b = ev.target.closest("[data-fx]"); if (b && A[b.dataset.fx]) { const inCtx = b.closest("#fx-ctx"); if (inCtx) ctx(null); ev.preventDefault(); A[b.dataset.fx](b, ev); return; }
    const t = ev.target.closest("#fx-pal [data-type]"); if (t) { add(t.dataset.type, E.pend && E.pend.pos); return; }
    const r = ev.target.closest("#fx-runs [data-run]"); if (r) showRun(+r.dataset.run); if (ev.target.closest("#fx-msg")) { const l = E.run && E.run.rec.filter(x => x.status === "error").pop(); if (l && node(l.id)) { E.sel = new Set([l.id]); reveal(node(l.id)); draw(); openNode(l.id); } else $("#fx-msg").hidden = true; }
  });
  document.addEventListener("dragstart", ev => { const t = ev.target.closest && ev.target.closest("#fx-pal [data-type]"); if (t) ev.dataTransfer.setData("n1b/type", t.dataset.type); const k = ev.target.closest && ev.target.closest("[data-ex]"); if (k) { ev.dataTransfer.setData("n1b/ex", k.dataset.ex); ev.dataTransfer.setData("text/plain", "{{ " + k.dataset.ex + " }}"); } });
  document.addEventListener("dragover", ev => { if (E && ev.target.closest && ev.target.closest("#fx-cv") && [...ev.dataTransfer.types].some(t => t === "n1b/type" || t === "Files")) ev.preventDefault(); });
  document.addEventListener("drop", ev => { if (!E || !ev.target.closest || !ev.target.closest("#fx-cv")) return; const t = ev.dataTransfer.getData("n1b/type"), f = ev.dataTransfer.files[0], p = at(ev); if (t) { ev.preventDefault(); const e = ev.target.closest("[data-e]"); E.pend = null; if (e) { const [from, out, to] = e.dataset.e.split("|"); E.pend = { from, out, to }; } add(t, [p[0] - W / 2, p[1] - W / 2]); } else if (f) { ev.preventDefault(); f.text().then(x => { if (!paste(x, 0, p)) toast("File này không phải quy trình", true); }); } });
  const free = () => { const el = document.activeElement; return E && !$("dialog[open]") && !(el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)); };
  ["copy", "cut"].forEach(k => document.addEventListener(k, ev => { if (!free() || !E.sel.size || String(getSelection())) return; ev.clipboardData.setData("text/plain", JSON.stringify(pack())); ev.preventDefault(); if (k === "cut" && !E.ro) remove(E.sel); }));
  document.addEventListener("paste", ev => { if (free() && !E.ro && paste(ev.clipboardData.getData("text/plain"))) ev.preventDefault(); });
  document.addEventListener("keyup", ev => { if (ev.key === " ") { space = false; const c = $("#fx-cv"); if (c && !drag) c.classList.remove("pan"); } });
  document.addEventListener("keydown", ev => {
    if (!E) return; const k = ev.key, l = k.toLowerCase(), mod = ev.ctrlKey || ev.metaKey, hit = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (document.activeElement === $("#fx-q")) { if (k === "Enter" && E.pl.length) { hit(); add(E.pl[$("#fx-q").value.trim() ? E.pi : 0], E.pend && E.pend.pos); } if (k === "ArrowDown" || k === "ArrowUp") { hit(); if (!$("#fx-q").value.trim()) return; E.pi = Math.max(0, Math.min(E.pl.length - 1, E.pi + (k === "ArrowDown" ? 1 : -1))); drawPal(); } if (k === "Escape") { hit(); A.palx(); } return; }
    if (mod && k === "Enter" && !$("#ask[open], #fx-dlg[open]")) { hit(); if (!E.ro) { const nd = $("#fx-nd"); if (nd.open) { nodeRun(); } else A.test(); } return; }
    if (!free() || ev.target.closest && ev.target.closest(".side, .topbar") && !mod) return;
    if (mod) { if (l === "z") { hit(); ev.shiftKey ? A.redo() : A.undo(); } else if (l === "y") { hit(); A.redo(); } else if (l === "a") { hit(); A.all(); } else if (l === "d") { hit(); if (E.sel.size && !E.ro) A.dup(); } return; }
    if (ev.altKey) return;
    if (k === " ") { if (document.activeElement && document.activeElement.closest("button")) return; hit(); space = true; $("#fx-cv").classList.add("pan"); return; }
    if (k === "Escape") { if (!$("#fx-ctx").hidden) { hit(); ctx(null); } else if (!$("#fx-pal").hidden) { hit(); A.palx(); } else if (E.sel.size) { hit(); E.sel.clear(); draw(); } return; }
    if (k === "1") { hit(); fit(); } else if (k === "0") { hit(); A.z100(); } else if (k === "+" || k === "=") { hit(); A.zin(); } else if (k === "-") { hit(); A.zout(); } else if (k === "?") { hit(); keys(); }
    else if (k === "Enter" && one() && document.activeElement === $("#fx-cv")) { hit(); one().type === "sticky" ? editSticky(one().id) : A.open(); }
    else if (/^Arrow/.test(k)) { hit(); step(k); }
    else if (E.ro) return;
    else if (k === "Tab" && document.activeElement === $("#fx-cv") && !ev.shiftKey) { hit(); palette(true); } else if (k === "Delete" || k === "Backspace") { hit(); A.del(); } else if (k === "F2") { hit(); A.rename(); } else if (l === "d") { hit(); A["node-off"](); } else if (l === "p") { hit(); A["node-pin"](); } else if (ev.shiftKey && l === "s") { hit(); A.sticky(); } else if (ev.shiftKey && l === "a") { hit(); tidy(); }
  }, true);
  function step(k) {
    const n = one() || E.G.nodes.find(x => x.type === "start"); if (!one()) { E.sel = new Set([n.id]); reveal(n); draw(); return; } let best = null, bs = 1e9;
    E.G.nodes.forEach(m => { if (m === n || m.type === "sticky") return; const dx = m.x - n.x, dy = m.y - n.y, a = { ArrowRight: dx, ArrowLeft: -dx, ArrowDown: dy, ArrowUp: -dy }[k], c = /Left|Right/.test(k) ? Math.abs(dy) : Math.abs(dx); if (a > 10 && a + c * 2 < bs) { bs = a + c * 2; best = m; } }); if (best) { E.sel = new Set([best.id]); reveal(best); draw(); }
  }

  /* ---------- lưu, bản cũ, chạy nhiều hồ sơ ---------- */
  let okT; function saved(t) { const s = $("#fx-ok"); s.textContent = t; clearTimeout(okT); okT = setTimeout(() => { if (s.isConnected) s.textContent = ""; }, 2500); }
  async function save() {
    if (E.ro) return false; const me = E, name = $("#fx-name").value, g = JSON.stringify(E.G);
    try { const r = await api("/flows/save", { id: me.id, name, graph: me.G }); if (!me.id) { me.id = r.id; history.replaceState(history.state, "", "/flows/" + r.id); } me.saved = g; me.data.name = name; me.bad = r.problems; if (E === me) { dirty(); draw(); } saved("Đã lưu"); return true; } catch (e) { toast(e.message, true); return false; }
  }
  function dlg(h, b, f) { const d = $("#fx-dlg"); d.innerHTML = `<div class="dlg-h"><h2>${esc(h)}</h2><button class="btn sm ghost icon x" type="button" data-close aria-label="Đóng">${svg(I.x)}</button></div><div class="dlg-b">${b}</div>${f ? `<div class="dlg-f">${f}</div>` : ""}`; d.showModal(); return d; }
  async function versions() {
    if (!E.id) { toast("Quy trình chưa lưu lần nào", true); return; } const l = await api(`/flows/${E.id}/versions`), d = dlg("Bản đã lưu trước đây", l.length ? `<div class="fx-list">${l.map(v => `<button type="button" data-ver="${v.id}"><span>${esc(v.name)}</span><span>${v.when}</span></button>`).join("")}</div>` : "<p>Chưa có bản nào trước bản đang mở.</p>");
    d.onclick = async e => { const b = e.target.closest("[data-ver]"); if (!b) return; const g = await api(`/flows/${E.id}/versions/${b.dataset.ver}`); d.close(); change(() => { E.G = g; E.sel.clear(); }); fit(); toast("Đã mở bản cũ. Bấm Lưu để dùng, Ctrl Z để quay lại"); };
  }
  async function runmany() {
    if (!E.id || window.n1bDirty()) { if (!await save()) return; } const ps = E.data.profiles; if (!ps.length) { toast("Chưa có hồ sơ dùng được với quy trình", true); return; }
    const d = dlg("Chạy quy trình", `<div class="fx-pl"><label><input type="checkbox" class="chk" id="fx-pa">Chọn tất cả</label>${ps.map(p => `<label><input type="checkbox" class="chk" name="p" value="${p.id}">${esc(p.name)}</label>`).join("")}</div><div class="bar" style="margin-top:14px;gap:20px"><label class="bar">Chạy cùng lúc <input type="number" id="fx-par" value="1" min="1" max="10" style="width:64px"></label><label class="sw"><input type="checkbox" id="fx-cl" checked><i></i>Đóng hồ sơ khi xong</label></div>`, `<button class="btn" type="button" data-close>Huỷ</button><button class="btn pri" type="button" id="fx-go" disabled>Chạy</button>`);
    const bx = $$("[name=p]", d), up = () => { const n = bx.filter(b => b.checked).length; $("#fx-go").disabled = !n; $("#fx-go").textContent = n ? `Chạy ${n} hồ sơ` : "Chạy"; $("#fx-pa").checked = n === bx.length; }; d.onclick = null; d.onchange = e => { if (e.target.id === "fx-pa") bx.forEach(b => { b.checked = e.target.checked; }); up(); };
    $("#fx-go").onclick = async () => { const f = new FormData(); f.set("ids", bx.filter(b => b.checked).map(b => b.value).join(",")); f.set("parallel", $("#fx-par").value || 1); if ($("#fx-cl").checked) f.set("close_after", 1); const r = await fetch(`/flows/${E.id}/run`, { method: "POST", body: f }); if (!r.ok) { toast(await r.text(), true); return; } d.close(); tab("runs"); };
  }
  function keys() { const k = [["Tab", "Thêm khối"], ["Enter", "Mở cài đặt khối"], ["Ctrl Enter", "Chạy thử"], ["Ctrl S", "Lưu"], ["Ctrl Z", "Hoàn tác"], ["Ctrl Shift Z", "Làm lại"], ["Ctrl C, Ctrl X, Ctrl V", "Chép, cắt, dán khối"], ["Ctrl D", "Nhân đôi"], ["Ctrl A", "Chọn tất cả"], ["D", "Bật, tắt khối"], ["P", "Ghim kết quả"], ["F2", "Đổi tên"], ["Delete", "Xoá"], ["Shift S", "Thêm ghi chú"], ["Shift A", "Sắp xếp lại"], ["Cách + kéo", "Dời khung nhìn"], ["Ctrl + lăn chuột", "Phóng to, thu nhỏ"], ["1", "Vừa màn hình"], ["0", "Về 100%"]]; dlg("Phím tắt", `<dl class="fx-keys">${k.map(x => `<dt>${x[0].split(", ").map(y => `<kbd>${y}</kbd>`).join(" ")}</dt><dd>${x[1]}</dd>`).join("")}</dl>`).onclick = null; }

  /* ---------- chạy thử, xem lần chạy ---------- */
  function msg(t, c) { const m = $("#fx-msg"); m.hidden = !t; m.textContent = t || ""; m.className = "fx-msg " + (c || ""); }
  async function test(o) {
    const pid = $("#fx-prof").value; if (!pid) { toast("Tạo hồ sơ trước khi chạy thử", true); return; } if (E.run && E.run.live) { toast("Đang chạy thử", true); return; }
    const me = E, old = o.node && E.run ? E.run : null; msg(""); let r; try { r = await api("/flows/test", { id: E.id, graph: E.G, profile: pid, ...o }); } catch (e) { toast(e.message, true); return; }
    me.run = { id: r.run, key: r.key, rec: [], by: old ? { ...old.by } : {}, live: true, rev: 0, one: !!o.node }; busy(true); draw(); poll(me);
  }
  const stop = () => { const r = E.run; if (r && r.live) htmx.ajax("POST", `/flows/${r.key || E.id}/stop`, { swap: "none" }); };
  function busy(on) { const b = $("#fx-test"); if (!b) return; $("span", b).textContent = on ? "Dừng" : "Chạy thử"; $("svg", b).outerHTML = svg(on ? I.stop : I.play); b.classList.toggle("pri", !on); E.root.classList.toggle("busy", on); }
  function merge(run, d) {
    d.rec.forEach(r => { run.rec[r.n] = r; if (r.rev || r.at) run.rev = Math.max(run.rev, r.rev || 0); });
    const by = run.one ? run.by : {}; if (!run.one) run.by = by; const seen = new Set(); run.rec.forEach(r => { if (!r || r.depth) return; if (!seen.has(r.id)) { by[r.id] = []; seen.add(r.id); } by[r.id].push(r); });
  }
  async function poll(me) {
    const run = me.run; if (E !== me || !run.live) return; let d; try { d = await api(`/flows/runs/${run.id}?since=${run.rev}`); } catch (e) { d = null; }
    if (E !== me || me.run !== run) return; if (d) {
      merge(run, d); if (d.status !== "running") { run.live = false; run.status = d.status; if (!me.ro) busy(false); const s = Math.max(0, d.ended - d.started); msg(d.status === "error" ? d.msg : d.status === "stop" ? "Đã dừng" : (d.msg || `Xong sau ${s.toFixed(1).replace(".", ",")} giây`), d.status === "error" ? "err" : d.status === "ok" ? "ok" : ""); if (me.ro) runs(); }
      draw(); $("#fx-halt").hidden = !(me.ro && run.live); if ($("#fx-nd").open) sides();
    } if (run.live) setTimeout(() => poll(me), 500);
  }
  async function tab(v) {
    const ro = v === "runs"; if (ro && !E.id) { toast("Lưu quy trình trước để xem các lần chạy", true); return; } if (ro === E.ro) { if (ro) await runs(); return; }
    $$(".fx-tabs [data-fx=tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.v === v)); palette(false); msg("");
    if (ro) { E.keep = { G: E.G, run: E.run, v: { ...E.v } }; E.ro = true; E.sel.clear(); E.run = null; } else { const k = E.keep; E.ro = false; E.G = k.G; E.run = k.run; E.v = k.v; E.sel.clear(); }
    E.root.classList.toggle("ro", ro); $("#fx-runs").hidden = !ro; $("[data-save]").disabled = ro; $("#fx-name").disabled = ro; draw(); view(); busy(!!(E.run && E.run.live) && !ro); if (ro) await runs(true); else if (E.run && E.run.live) poll(E);
  }
  async function runs(first) {
    const me = E, l = await api(`/flows/${E.id}/runs`); if (E !== me || !E.ro) return; const cur = E.run && E.run.id;
    $("#fx-runs").innerHTML = l.length ? l.map(r => `<button type="button" data-run="${r.id}" class="${r.id === cur ? "on" : ""}" ${r.kept ? "" : 'disabled title="Dữ liệu lần này đã được dọn"'}>${r.status === "running" ? '<i class="spin"></i>' : `<span class="dot ${{ ok: "ok", error: "err", stop: "warn" }[r.status] || ""}"></span>`}<span>${r.when}</span><span class="muted">${r.ended ? (r.ended - r.started).toFixed(1).replace(".", ",") + " s" : ""}</span><small class="${r.status === "error" ? "err-t" : ""}" title="${esc(r.msg)}">${esc(r.pname || "Hồ sơ đã xoá")}${r.test ? " (chạy thử)" : ""}${r.msg ? ": " + esc(r.msg) : ""}</small></button>`).join("") : '<div class="none">Chưa chạy lần nào</div>';
    if (first) { const r = l.find(x => x.kept); if (r) showRun(r.id); }
    clearTimeout(E.rt); if (l.some(r => r.status === "running")) E.rt = setTimeout(() => { if (E === me && E.ro) runs(); }, 2000);
  }
  async function showRun(id) {
    const me = E; let d; try { d = await api("/flows/runs/" + id); } catch (e) { toast(e.message, true); return; } if (E !== me || !E.ro) return;
    if (d.graph) E.G = d.graph; else E.G = copy(E.keep.G); E.run = { id, rec: [], by: {}, live: d.status === "running", rev: 0, status: d.status, key: E.id }; merge(E.run, d); $$("#fx-runs [data-run]").forEach(b => b.classList.toggle("on", +b.dataset.run === id));
    msg(d.status === "error" ? d.msg : "", "err"); $("#fx-halt").hidden = !E.run.live; draw(); fit(true); if (E.run.live) poll(me);
  }

  /* ---------- cài đặt 1 khối ---------- */
  let ND = null;                                            // {id, tab, src, view, ri}
  const parents = id => [...new Set(E.G.edges.filter(e => e.to === id).map(e => e.from))];
  function ancestors(id) { const out = [], todo = parents(id), seen = new Set([id]); while (todo.length) { const i = todo.shift(); if (seen.has(i)) continue; seen.add(i); out.push(i); todo.push(...parents(i)); } return out; }
  async function openNode(id) { const n = node(id); if (!n || n.type === "sticky") return; if (def(n).params.length === 0 && 0) return; ND = { id, tab: "p", src: null, view: "tree", ri: -1 }; const d = $("#fx-nd"); drawNode(); if (!d.open) d.showModal(); const f = $(".nd-c.p input[type=text], .nd-c.p textarea", d); if (f && !E.ro) f.focus({ preventScroll: true }); else d.focus(); }
  function drawNode() {
    const n = node(ND.id), d = $("#fx-nd"), D = def(n); d.style.cssText = colr(D.group);
    d.innerHTML = `<div class="nd-h">${svg(D.icon, 22)}<input type="text" class="quiet" id="nd-name" value="${esc(n.name)}" maxlength="80" aria-label="Tên khối" ${E.ro ? "disabled" : ""}><span class="muted">${n.name.startsWith(D.name) ? "" : esc(D.name)}</span>
      <button class="btn sm" type="button" data-nd="run" title="Ctrl Enter" ${E.ro ? "hidden" : ""}>${svg(I.play)}Chạy tới đây</button><button class="btn sm" type="button" data-nd="one" ${E.ro || /start|loop|break|continue/.test(n.type) ? "hidden" : ""}>Chạy riêng khối này</button><button class="btn sm ghost icon" type="button" data-close aria-label="Đóng">${svg(I.x)}</button></div>
      <div class="nd-b"><section class="nd-c" id="nd-in"></section><section class="nd-c p"><div class="nd-ch"><div class="fx-tabs"><button type="button" data-nd="tab" data-v="p" aria-selected="${ND.tab === "p"}">Tham số</button><button type="button" data-nd="tab" data-v="s" aria-selected="${ND.tab === "s"}">Khi lỗi, ghi chú</button></div></div><div class="nd-s" id="nd-p"></div></section><section class="nd-c" id="nd-out"></section></div>`;
    params(); sides();
  }
  const isEx = v => typeof v === "string" && v.includes("{{");
  function params() {
    const n = node(ND.id), p = $("#nd-p"), D = def(n); if (ND.tab === "s") {
      const e = n.onError || "stop", r = n.retry || { n: 0, wait: 2 }, act = outs(n).length > 0; p.innerHTML = (n.type === "start" ? "" : `<div class="fld"><label>Khi khối này lỗi</label><select data-s="onError"><option value="stop">Dừng quy trình, báo lỗi</option><option value="continue" ${e === "continue" ? "selected" : ""}>Bỏ qua, chạy tiếp</option>${act ? `<option value="branch" ${e === "branch" ? "selected" : ""}>Đi theo nhánh Lỗi</option>` : ""}</select></div><div class="bar" style="gap:20px"><label class="bar">Thử lại <input type="number" data-s="n" min="0" max="10" value="${r.n}" style="width:64px">lần</label><label class="bar">cách nhau <input type="number" data-s="wait" min="0" max="600" value="${r.wait}" style="width:72px">giây</label></div><label class="sw"><input type="checkbox" data-s="disabled" ${n.disabled ? "" : "checked"}><i></i>Bật khối này</label>`) + `<div class="fld"><label>Ghi chú</label><textarea data-s="note">${esc(n.note)}</textarea></div>`; ro(); return; }
    const show = q => !q.show || Object.entries(q.show).every(([k, v]) => v.includes(n.params[k])), main = D.params.filter(q => show(q) && !q.adv), adv = D.params.filter(q => show(q) && q.adv), open = $("#nd-adv") && $("#nd-adv").open;
    p.innerHTML = (main.map(q => field(n, q)).join("") || (adv.length ? "" : '<div class="nd-none">Khối này không cần cài đặt</div>')) + (adv.length ? `<details class="adv" id="nd-adv" ${open || adv.some(q => n.params[q.k] !== q.d) ? "open" : ""}><summary>Thêm tuỳ chọn</summary><div style="display:grid;gap:14px;margin-top:12px">${adv.map(q => field(n, q)).join("")}</div></details>` : ""); $$("[data-pv]", p).forEach(preview); ro();
  }
  const ro = () => { if (E.ro) $$("#nd-p input, #nd-p select, #nd-p textarea, #nd-p button").forEach(x => { x.disabled = true; }); };
  function inp(path, v, ph, o) { o = o || {}; const c = `${isEx(v) ? "ex" : ""} ${o.code ? "code" : ""}`; return o.area ? `<textarea data-p="${path}" class="${c}" placeholder="${esc(ph)}" spellcheck="false" ${o.rows ? `rows="${o.rows}"` : ""} aria-label="${esc(o.label || ph)}">${esc(v)}</textarea>` : `<input type="${o.pw ? "password" : "text"}" data-p="${path}" class="${c}" value="${esc(v)}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false" aria-label="${esc(o.label || ph)}">`; }
  const pv = path => `<div class="pv" data-pv="${path}" hidden></div>`;
  function ops(path, v) { return `<select data-p="${path}" aria-label="Phép so sánh">${Object.entries(E.data.defs.ops).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${t}</option>`).join("")}</select>`; }
  function field(n, q) {
    const v = n.params[q.k], un = E.data.defs.unary, x = (k, i) => `<button class="btn sm ghost icon" type="button" data-nd="row-del" data-k="${k}" data-i="${i}" title="Bỏ dòng" aria-label="Bỏ dòng">${svg(I.x)}</button>`, L = `<label>${esc(q.label)}</label>`;
    if (q.t === "bool") return `<label class="sw"><input type="checkbox" data-p="${q.k}" ${v === "1" ? "checked" : ""}><i></i>${esc(q.label)}</label>`;
    if (q.t === "select") return `<div class="fld">${L}<select data-p="${q.k}" data-re="1">${Object.entries(q.opts).map(([k, t]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
    if (q.t === "flow") return `<div class="fld">${L}<select data-p="${q.k}"><option value="">Chọn quy trình</option>${E.data.flows.map(f => `<option value="${f.id}" ${f.id === v ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></div>`;
    if (q.t === "sel") return `<div class="fld">${L}<div class="sl">${inp(q.k, v, q.ph, { label: q.label })}<button class="btn" type="button" data-nd="pick" data-k="${q.k}">${svg(I.target)}Chọn trên trang</button></div><div class="sl-p" data-picks="${q.k}" hidden></div>${pv(q.k)}</div>`;
    if (q.t === "area" || q.t === "code") return `<div class="fld">${L}${inp(q.k, v, q.ph, { area: 1, code: q.t === "code", label: q.label })}${pv(q.k)}</div>`;
    if (/pairs|vars|fields|conds|cases/.test(q.t)) {
      const rows = (v || []).map((r, i) => { const P = f => `${q.k}.${i}.${f}`; let h = "";
        if (q.t === "pairs") h = inp(P("k"), r.k, "tên") + inp(P("v"), r.v, "giá trị", { area: 1 }) + x(q.k, i) + pv(P("v"));
        if (q.t === "vars") h = inp(P("k"), r.k, "tên_biến") + (r.secret ? inp(P("v"), r.v, "giá trị", { pw: 1 }) : inp(P("v"), r.v, "giá trị", { area: 1 })) + `<button class="btn icon${r.secret ? " on" : ""}" type="button" data-nd="secret" data-i="${i}" title="Giá trị bí mật: che trong lần chạy, không xuất ra file" aria-label="Giá trị bí mật" aria-pressed="${!!r.secret}">${svg(I.lock)}</button>` + x(q.k, i) + (r.secret ? "" : pv(P("v")));
        if (q.t === "fields") h = inp(P("k"), r.k, "tên cột") + inp(P("sel"), r.sel, ".gia") + inp(P("attr"), r.attr, "href") + x(q.k, i);
        if (q.t === "conds") h = inp(P("l"), r.l, /exists/.test(r.op) ? "#phan-tu" : "{{ $json.gia }}") + ops(P("op"), r.op) + (un.includes(r.op) ? "<span></span>" : inp(P("r"), r.r, "giá trị")) + x(q.k, i) + pv(P("l"));
        if (q.t === "cases") h = inp(P("name"), r.name, "Nhánh " + (i + 1)) + inp(P("l"), r.l, "{{ $json.gia }}") + ops(P("op"), r.op) + (un.includes(r.op) ? "<span></span>" : inp(P("r"), r.r, "giá trị")) + x(q.k, i) + pv(P("l"));
        return `<div class="rw ${q.t}">${h}</div>`; }).join("");
      return `<div class="fld"><span class="lb">${esc(q.label)}</span>${q.t === "fields" && rows ? '<div class="rw fields rw-h"><span>Tên</span><span>Phần tử con</span><span>Thuộc tính</span><span></span></div>' : ""}<div>${rows}</div><div><button class="btn sm" type="button" data-nd="row-add" data-k="${q.k}">${svg(I.plus)}${{ conds: "Thêm điều kiện", cases: "Thêm nhánh", vars: "Thêm biến", fields: "Thêm cột" }[q.t] || "Thêm dòng"}</button></div></div>`;
    }
    return `<div class="fld">${L}${inp(q.k, v, q.ph, { label: q.label })}${pv(q.k)}</div>`;
  }
  const getP = (n, path) => path.split(".").reduce((o, k) => o == null ? o : o[k], n.params);
  function setP(n, path, v) { const a = path.split("."), l = a.pop(); a.reduce((o, k) => o[k], n.params)[l] = v; }
  /* dữ liệu lần chạy gần nhất dùng cho cột Đầu vào và xem trước */
  const runsOf = id => { const n = node(id); if (n && "pin" in n && !E.ro) return [{ out: n.pin, status: "ok", pinned: true }]; return state(id) || []; };
  function input() { const rs = runsOf(ND.id), me = rs[ND.ri < 0 ? rs.length - 1 : ND.ri]; if (me && "in" in me) return { json: me.in, item: me.item }; const p = parents(ND.id).map(i => runsOf(i)).find(r => r.length), l = p && p[p.length - 1]; return l ? { json: l.out, item: l.item } : { json: null }; }
  let pvT = {}; function preview(el) {
    const path = el.dataset.pv, n = node(ND.id), v = getP(n, path); clearTimeout(pvT[path]); if (!isEx(v)) { el.hidden = true; return; }
    pvT[path] = setTimeout(async () => { if (!ND || !el.isConnected) return; const i = input(), out = {}, vs = {}; ancestors(ND.id).forEach(a => { const r = runsOf(a); if (r.length) out[node(a).name] = r[r.length - 1].out; }); (E.G.nodes.find(x => x.type === "start").params.vars || []).forEach(x => { if (!isEx(x.v)) vs[x.k] = x.secret ? "••••" : x.v; });
      let r; try { r = await api("/flows/expr", { id: E.id, text: v, json: i.json, item: i.item, out, vars: vs, profile: $("#fx-prof").value }); } catch (e) { return; } if (!el.isConnected) return; const none = i.json == null && !Object.keys(out).length;
      el.hidden = false; el.className = "pv" + (r.error ? none && !/Viết|hàm|hỗ trợ/.test(r.error) ? " nil" : " bad" : ""); el.textContent = r.error ? (none && el.className.includes("nil") ? "Chạy thử để xem giá trị" : r.error) : r.value === "" ? "(trống)" : "= " + r.value; }, 180);
  }
  function tree(v, ex, k, depth) {
    const key = k === null ? "" : `<span class="k" draggable="true" data-ex="${esc(ex)}" role="button" title="Kéo vào ô, hoặc bấm để chèn">${esc(k)}</span>`;
    if (v && typeof v === "object") { const a = Array.isArray(v), en = a ? v.slice(0, 100).map((x, i) => [i, x]) : Object.entries(v); if (!en.length) return `<div class="lf">${key}<span class="t">${a ? "danh sách trống" : "trống"}</span></div>`;
      return (k === null ? "" : `<details ${depth < 2 && !(a && depth > 0) ? "open" : ""}><summary>${key}<span class="t">${a ? v.length + " mục" : ""}</span></summary>`) + en.map(([i, x]) => tree(x, a ? `${ex}[${i}]` : /^[A-Za-z_]\w*$/.test(i) ? `${ex}.${i}` : `${ex}["${i}"]`, a ? String(i) : i, depth + 1)).join("") + (k === null ? "" : "</details>"); }
    return `<div class="lf">${key}<span class="v ${typeof v === "string" ? "s" : "n"}">${esc(v === null ? "trống" : String(v).slice(0, 300))}</span></div>`;
  }
  const rows = v => Array.isArray(v) && v.length && v.every(x => x && typeof x === "object" && !Array.isArray(x));
  function show(v, ex, view) {
    if (view === "json") return `<pre class="nd-js">${esc(JSON.stringify(v, null, 2))}</pre>`;
    if (view === "table" && rows(v)) { const c = [...new Set(v.slice(0, 200).flatMap(Object.keys))].slice(0, 30); return `<table class="nd-tb"><thead><tr>${c.map(k => `<th draggable="true" data-ex="$json[0].${esc(k)}">${esc(k)}</th>`).join("")}</tr></thead><tbody>${v.slice(0, 200).map(r => `<tr>${c.map(k => `<td>${esc(r[k] !== null && typeof r[k] === "object" ? JSON.stringify(r[k]) : r[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`; }
    return `<div class="tr">${v !== null && typeof v === "object" ? tree(v, ex, null, 0) : tree(v, ex, "kết quả", 0)}</div>`;
  }
  function sides() {
    if (!ND || !node(ND.id)) return; const n = node(ND.id), I0 = $("#nd-in"), O = $("#nd-out"), an = ancestors(ND.id), pa = parents(ND.id), y = [$(".nd-s", I0)?.scrollTop, $(".nd-s", O)?.scrollTop];
    if (n.type === "start") I0.innerHTML = '<div class="nd-ch"><b>Đầu vào</b></div><div class="nd-s"><div class="nd-none">Khối đầu tiên</div></div>';
    else {
      const src = ND.src && an.includes(ND.src) ? ND.src : null, inn = input(), val = src ? (r => r.length ? r[r.length - 1].out : undefined)(runsOf(src)) : inn.json ?? undefined, ex = src ? `$node["${node(src).name}"]` : "$json";
      const loop = an.some(i => node(i).type === "loop"), vs = (E.G.nodes.find(x => x.type === "start").params.vars || []).filter(x => x.k), made = an.map(node).flatMap(a => a.type === "set" ? a.params.vars.map(x => x.k) : a.params.name && /get|scrape|eval|http|read_file/.test(a.type) ? [a.params.name] : []).filter(Boolean), names = [...new Set(vs.map(x => x.k).concat(made))];
      const chip = (e, t) => `<span class="k" draggable="true" data-ex="${esc(e)}" role="button">${esc(t)}</span>`;
      I0.innerHTML = `<div class="nd-ch"><b>Đầu vào</b><span class="sp"></span>${an.length ? `<select id="nd-src" aria-label="Lấy dữ liệu từ khối"><option value="">Khối ngay trước</option>${an.filter(i => !(pa.length === 1 && pa[0] === i)).map(i => `<option value="${i}" ${i === src ? "selected" : ""}>${esc(node(i).name)}</option>`).join("")}</select>` : ""}</div>
        <div class="nd-s">${val === undefined ? (E.ro ? "" : `<div style="display:grid;justify-items:center;gap:10px;padding:26px 0;color:var(--t3)">Chưa có dữ liệu${an.length ? '<button class="btn sm" type="button" data-nd="before">Chạy các khối trước</button>' : ""}</div>`) : show(val, ex, "tree")}
        <div class="nd-sec">Dùng được ở khối này</div><div class="tr" style="display:flex;flex-wrap:wrap;gap:5px">${names.map(k => chip(`$vars.${k}`, k)).join("")}${loop ? chip("$item", "mục đang lặp") + chip("$index", "thứ tự lượt") : ""}${chip("$profile.name", "tên hồ sơ")}${chip("$profile.notes", "ghi chú hồ sơ")}${chip("$run.index", "thứ tự hồ sơ")}${chip("now() | date", "ngày giờ")}${chip("random(1, 100)", "số ngẫu nhiên")}</div></div>`;
    }
    const rs = runsOf(ND.id), i = ND.ri < 0 || ND.ri >= rs.length ? rs.length - 1 : ND.ri, r = rs[i], pinned = "pin" in n && !E.ro, tbl = r && rows(r.out), vw = ND.view === "table" && !tbl ? "tree" : ND.view, img = r && r.out && r.out.name && /\.png$/i.test(r.out.name) && n.type === "screenshot";
    O.innerHTML = `<div class="nd-ch"><b>Kết quả</b>${rs.length > 1 ? `<select id="nd-ri" aria-label="Lượt chạy">${rs.map((_, j) => `<option value="${j}" ${j === i ? "selected" : ""}>Lượt ${j + 1} / ${rs.length}</option>`).join("")}</select>` : ""}<span class="sp"></span>${r && !ND.edit ? `<span class="seg">${[["tree", "Cây"], ...(tbl ? [["table", "Bảng"]] : []), ["json", "JSON"]].map(([k, t]) => `<label><input type="radio" name="nd-view" value="${k}" ${k === vw ? "checked" : ""}><span>${t}</span></label>`).join("")}</span>` : ""}${r && !E.ro && !pinned && n.type !== "start" && r.status === "ok" ? `<button class="btn sm ghost icon" type="button" data-nd="pin" title="Ghim: các lần chạy thử sau dùng luôn kết quả này" aria-label="Ghim kết quả">${svg(I.pin)}</button>` : ""}</div>
      ${pinned ? `<div class="nd-bar pin">${svg(I.pin)}Đang dùng kết quả đã ghim<span class="sp"></span>${ND.edit ? '<button class="btn sm pri" type="button" data-nd="pin-ok">Xong</button>' : '<button class="btn sm" type="button" data-nd="pin-edit">Sửa</button><button class="btn sm" type="button" data-nd="unpin">Bỏ ghim</button>'}</div>` : ""}
      ${r && r.status === "error" ? `<div class="nd-bar err">${esc(r.msg)}</div>` : ""}<div class="nd-s">${ND.edit ? `<textarea class="nd-ed" id="nd-ed" spellcheck="false">${esc(JSON.stringify(n.pin, null, 2))}</textarea>` : !r ? `<div class="nd-none">${E.ro ? "Khối này không chạy trong lần đó" : 'Chưa chạy<button class="btn sm" type="button" data-nd="run">Chạy tới đây</button>'}</div>` : r.status === "running" ? '<div class="nd-none"><i class="spin"></i>Đang chạy</div>' : (r.shot ? `<img class="nd-im" src="/flows/file/runs/${esc(r.shot)}" alt="Trang lúc lỗi">` : "") + (img ? `<img class="nd-im" src="/flows/file/files/${encodeURIComponent(r.out.name)}" alt="Ảnh đã chụp">` : "") + show(r.out, "$json", vw) + (r.ms !== undefined ? `<div class="nd-sec">${(r.ms / 1000).toFixed(2).replace(".", ",")} giây${r.tries ? `, thử lại ${r.tries} lần` : ""}</div>` : "")}</div>`;
    if (y[0]) $(".nd-s", I0).scrollTop = y[0]; if (y[1]) $(".nd-s", O).scrollTop = y[1];
  }
  const nodeRun = () => { if (ND) test({ until: ND.id }); };
  let lastField = null;
  document.addEventListener("focusin", ev => { if (ev.target.matches && ev.target.matches("#nd-p [data-p]")) lastField = ev.target; });
  function insert(el, ex) { if (!el || !el.isConnected || el.disabled || !/INPUT|TEXTAREA/.test(el.tagName) || el.type === "checkbox") return; const t = `{{ ${ex} }}`, a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a; el.value = el.value.trim() ? el.value.slice(0, a) + t + el.value.slice(b) : t; el.focus(); el.dispatchEvent(new Event("input", { bubbles: true })); }
  document.addEventListener("dragover", ev => { const f = ev.target.closest && ev.target.closest("#nd-p input[data-p], #nd-p textarea[data-p]"); $$("#nd-p .drag").forEach(x => { if (x !== f) x.classList.remove("drag"); }); if (f && [...ev.dataTransfer.types].includes("n1b/ex")) { ev.preventDefault(); f.classList.add("drag"); } });
  document.addEventListener("drop", ev => { const f = ev.target.closest && ev.target.closest("#nd-p [data-p]"), x = ev.dataTransfer && ev.dataTransfer.getData("n1b/ex"); if (f && x) { ev.preventDefault(); f.classList.remove("drag"); insert(f, x); } });
  function rename(n, name) { name = uniq(name.trim().replace(/"/g, "'") || def(n).name, n.id); if (name === n.name) return; const a = `$node["${n.name}"]`, b = `$node["${name}"]`; change(() => { E.G.nodes.forEach(m => { const s = JSON.stringify(m.params), t = s.split(JSON.stringify(a).slice(1, -1)).join(JSON.stringify(b).slice(1, -1)); if (s !== t) m.params = JSON.parse(t); }); n.name = name; }); }
  document.addEventListener("input", ev => {
    if (!E || !ND || !ev.target.closest("#fx-nd")) return; const el = ev.target, n = node(ND.id); if (!n || E.ro) return; const key = ND.id + (el.dataset.p || el.dataset.s || "");
    if (el.dataset.p) { const v = el.type === "checkbox" ? (el.checked ? "1" : "") : el.value; change(() => { setP(n, el.dataset.p, v); prune(); }, key); el.classList.toggle("ex", isEx(v)); const q = $(`[data-pv="${el.dataset.p}"]`); if (q) preview(q); if (el.dataset.re || /\.op$/.test(el.dataset.p)) params(); }
    if (el.dataset.s) change(() => { const k = el.dataset.s; if (k === "onError") { if (el.value === "stop") delete n.onError; else n.onError = el.value; prune(); } else if (k === "disabled") { if (el.checked) delete n.disabled; else n.disabled = true; } else if (k === "note") n.note = el.value; else { const c = +$('[data-s="n"]').value || 0; if (c > 0) n.retry = { n: c, wait: +$('[data-s="wait"]').value || 0 }; else delete n.retry; } }, key);
  });
  document.addEventListener("change", ev => { if (!E || !ND) return; const el = ev.target; if (el.id === "nd-src") { ND.src = el.value || null; sides(); } if (el.id === "nd-ri") { ND.ri = +el.value; sides(); } if (el.name === "nd-view") { ND.view = el.value; sides(); } if (el.id === "nd-name" && node(ND.id)) { rename(node(ND.id), el.value); el.value = node(ND.id).name; } });
  document.addEventListener("click", ev => {
    if (!E || !ND) return; const ch = ev.target.closest("#fx-nd [data-ex]"); if (ch) { ev.preventDefault(); if (!E.ro) insert(lastField, ch.dataset.ex); return; }
    const pk = ev.target.closest("[data-usesel]"); if (pk) { const k = pk.closest("[data-picks]").dataset.picks, f = $(`#nd-p [data-p="${k}"]`); f.value = pk.dataset.usesel; f.dispatchEvent(new Event("input", { bubbles: true })); pk.closest("[data-picks]").hidden = true; return; }
    const b = ev.target.closest("[data-nd]"); if (!b) return; const n = node(ND.id), a = b.dataset.nd, k = b.dataset.k;
    if (a === "run") nodeRun(); if (a === "one") test({ node: ND.id }); if (a === "before") { const p = parents(ND.id)[0]; if (p) test({ until: p }); }
    if (a === "tab") { ND.tab = b.dataset.v; $$("#fx-nd [data-nd=tab]").forEach(x => x.setAttribute("aria-selected", x === b)); params(); }
    if (a === "row-add") { const t = def(n).params.find(q => q.k === k).t; change(() => n.params[k].push({ pairs: { k: "", v: "" }, vars: { k: "", v: "" }, fields: { k: "", sel: "", attr: "" }, conds: { l: "", op: "eq", r: "" }, cases: { name: "", l: (n.params[k][0] || {}).l || "", op: "eq", r: "" } }[t])); params(); const f = $$(`#nd-p [data-p^="${k}."]`).filter(x => x.dataset.p.startsWith(`${k}.${n.params[k].length - 1}.`))[0]; if (f) f.focus(); }
    if (a === "row-del") { const i = +b.dataset.i; change(() => { n.params[k].splice(i, 1); if (n.type === "switch") E.G.edges = E.G.edges.filter(e => !(e.from === n.id && e.out === "c" + i)).map(e => { const m = e.from === n.id && /^c(\d+)$/.exec(e.out); return m && +m[1] > i ? { ...e, out: "c" + (m[1] - 1) } : e; }); prune(); }); params(); }
    if (a === "secret") { const r = n.params.vars[+b.dataset.i]; change(() => { r.secret = r.secret ? "" : "1"; }); params(); }
    if (a === "pin") { A2pin(n); } if (a === "unpin") { change(() => { delete n.pin; }); ND.edit = false; sides(); } if (a === "pin-edit") { ND.edit = true; sides(); $("#nd-ed").focus(); }
    if (a === "pin-ok") { let v; try { v = JSON.parse($("#nd-ed").value); } catch (e) { toast("JSON chưa đúng: " + e.message, true); return; } change(() => { n.pin = v; }); ND.edit = false; sides(); }
    if (a === "pick") pick(b, k);
  });
  function A2pin(n) { const rs = state(n.id), r = rs && rs[ND.ri < 0 ? rs.length - 1 : ND.ri]; if (r) { change(() => { n.pin = copy(r.out ?? null); }); sides(); } }
  async function pick(b, k) {
    const pid = $("#fx-prof").value, d = $("#fx-nd"), m = E; if (!pid) { toast("Tạo hồ sơ trước", true); return; } if (b.classList.contains("on")) { fetch("/flows/pick/stop", { method: "POST" }); return; }
    const was = b.innerHTML; b.classList.add("on"); b.innerHTML = svg(I.x) + "Huỷ chọn"; let r; try { r = await api("/flows/pick", { profile: pid }); } catch (e) { toast(e.message, true); } if (E !== m) return; if (b.isConnected) { b.classList.remove("on"); b.innerHTML = was; } if (!r || !r.picks || !r.picks.length || !d.open) return;
    const f = $(`#nd-p [data-p="${k}"]`); if (!f) return; f.value = r.picks[0].sel; f.dispatchEvent(new Event("input", { bubbles: true })); const n = node(ND.id); if ("frame" in n.params && (r.frame || "") !== n.params.frame) { change(() => { n.params.frame = r.frame || ""; }); params(); }
    const x = $(`[data-picks="${k}"]`); x.hidden = r.picks.length < 2; x.innerHTML = r.picks.map(p => `<button type="button" data-usesel="${esc(p.sel)}">${esc(p.sel)}<span>${p.n > 1 ? p.n + " phần tử" : "đúng 1"}</span></button>`).join("");
  }
  /* ---------- ghi thao tác trên trang thành khối ---------- */
  let R = null;
  async function rec() {
    if (R || E.ro) return; const pid = $("#fx-prof").value, me = E; if (!pid) { toast("Tạo hồ sơ trước", true); return; }
    const b = $("#fx-rec"); b.disabled = true; b.classList.add("busy");
    try { await api("/flows/rec/start", { profile: pid }); } catch (e) { toast(e.message, true); return; } finally { b.disabled = false; b.classList.remove("busy"); }
    if (E !== me) { fetch(`/flows/rec/${pid}/stop`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"drop":true}' }); return; }
    R = { pid, me, n: -1 }; palette(false); E.root.classList.add("recing"); $("#fx-recp").hidden = false; $("#fx-rec-l").innerHTML = ""; recPoll();
  }
  async function recPoll() {
    const r = R; if (!r) return; if (E !== r.me) { R = null; fetch(`/flows/rec/${r.pid}/stop`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"drop":true}' }); return; }
    let d; try { d = await api("/flows/rec/" + r.pid); } catch (e) { d = null; }
    if (R !== r) return;
    if (d) {
      const k = JSON.stringify(d.steps); $("#fx-rec-t").textContent = d.on ? "Đang ghi" : "Trình duyệt đã đóng"; $("#fx-recp").classList.toggle("off", !d.on); $("#fx-rec-n").textContent = d.steps.length + " bước"; $("#fx-rec-ok").disabled = !d.steps.length;
      const w = $("#fx-rec-w"); w.hidden = !d.warn.length; w.textContent = d.warn[0] || "";
      if (k !== r.k) { r.k = k; const l = $("#fx-rec-l"), low = l.scrollTop + l.clientHeight > l.scrollHeight - 30;
        l.innerHTML = d.steps.map(s => `<li>${svg(E.defs[s.type].icon, 18)}<span title="${esc(s.text)}">${esc(s.text)}</span><button class="btn sm ghost icon" type="button" data-fx="recx" data-i="${s.i}" title="Bỏ bước này" aria-label="Bỏ bước này">${svg(I.x, 14)}</button></li>`).join(""); if (low) l.scrollTop = l.scrollHeight; }
    }
    setTimeout(recPoll, 600);
  }
  async function recEnd(drop) {
    const r = R; if (!r) return; R = null; let d = null; try { d = await api(`/flows/rec/${r.pid}/stop`, { drop }); } catch (e) { toast(e.message, true); }
    if (E !== r.me) return; E.root.classList.remove("recing"); $("#fx-recp").hidden = true; if (!d || drop || !d.nodes.length) return;
    /* nối tiếp khối đang chọn nếu còn cổng trống, không thì nối vào cuối nhánh chính */
    const open1 = n => n && n.type !== "sticky" && outs(n).find(q => q[0] !== "error" && !E.G.edges.some(e => e.from === n.id && e.out === q[0]));
    let from = open1(one()) ? one() : null; if (!from) { const seen = new Set(); from = E.G.nodes.find(n => n.type === "start"); while (from && !open1(from) && !seen.has(from.id)) { seen.add(from.id); const o = outs(from).slice(-1)[0], e = o && E.G.edges.find(q => q.from === from.id && q.out === o[0]); from = e && node(e.to); } if (from && !open1(from)) from = null; }
    const max = from || E.G.nodes.filter(n => n.type !== "sticky").reduce((a, n) => !a || n.y > a.y ? n : a, null), ids = [];
    change(() => {
      let prev = from, x = from ? from.x + STEP : max.x, y = from ? from.y + (height(from) - W) / 2 : max.y + ROW; const x0 = x, hit1 = (a, b) => E.G.nodes.some(o => o.type !== "sticky" && Math.abs(o.x - a) < 100 && Math.abs(o.y - b) < 120);
      d.nodes.forEach((s, i) => { if (i && i % 8 === 0) { x = x0; y += ROW; } while (hit1(x, y)) y += ROW; const n = make(s.type, x, y, s.params); if (s.name) n.name = uniq(s.name); E.G.nodes.push(n); if (prev) link(prev.id, open1(prev)[0], n.id); prev = n; ids.push(n.id); x += STEP; });
      E.sel = new Set(ids);
    });
    fit(); toast(d.need ? `Đã thêm ${ids.length} khối. Lưu tài khoản ${d.need} ở trang Tài khoản để quy trình nhập được mật khẩu` : `Đã thêm ${ids.length} khối`);
  }

  document.addEventListener("close", ev => { if (ev.target.id === "fx-nd") { ND = null; fetch("/flows/pick/stop", { method: "POST" }); const c = $("#fx-cv"); if (c) c.focus({ preventScroll: true }); } }, true);
  document.addEventListener("htmx:afterSettle", () => { if (!$("#fx")) E = null; });
  addEventListener("beforeunload", ev => { if (E && $("#fx") && window.n1bDirty() && !/n1b-app/.test(navigator.userAgent) && !window.pywebview) ev.preventDefault(); });
  mount();
})();
