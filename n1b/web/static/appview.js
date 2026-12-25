/* Hồ sơ mở trong app: khung bên phải có tab + thanh địa chỉ. Trang web là cửa sổ trình duyệt thật ghim đúng ô .bv-scr (native_pane.py);
   ở đây chỉ vẽ khung, báo ô ở đâu, chỗ nào bị menu / hộp của app đè. Khung nằm ngoài <body> nên chuyển trang (hx-boost) vẫn còn. */
(() => {
  "use strict";
  const H = document.documentElement, T = [], DL = {};      // T: tab { k, pid, name, el, scr, msg, ws, url, title, back, fwd, nat }
  let box, cur = null, n = 0, dg = null;                     // dg: đang kéo gì
  const ls = { get: (k) => localStorage.getItem("n1b-" + k), set: (k, v) => localStorage.setItem("n1b-" + k, v) };
  const toast = (m, ok) => window.n1bToast?.(m, !ok);
  const send = (s, m) => { if (s?.ws?.readyState === 1) s.ws.send(JSON.stringify(m)); };
  const shown = () => !!cur && !H.classList.contains("bv-hide");
  const active = () => (shown() ? cur : null);
  const ic = (d, w = 16) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${d}"/></svg>`;
  const I = { back: "M15 6l-6 6 6 6", fwd: "M9 6l6 6-6 6", reload: "M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5", stop: "M6 6l12 12M18 6 6 18", plus: "M12 5v14M5 12h14", dl: "M12 4v12M7 11l5 5 5-5M4 20h16",
    out: "M9 5H5v14h14v-4M13 4h7v7M20 4l-9 9", max: "M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6", min: "M10 4v6H4M14 20v-6h6M10 10 4 4M14 14l6 6", hide: "M4 5h16v14H4zM15 5v14M8 9l3 3-3 3", grid: "M4 4h16v16H4zM12 4v16M4 12h16", x: "M6 6l12 12M18 6 6 18", info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 7.500v.500" };

  // ---------- khung ----------
  const b = (k, name, act) => `<button type="button" class="bvb" data-bv="${act || k}" title="${name}" aria-label="${name}">${ic(I[k])}</button>`;
  // mỗi tab có thanh địa chỉ riêng: chia ô thì ô nào dùng thanh của ô đó, chữ gõ dở ở tab nào còn ở tab đó
  const ADDR = `<div class="bv-addr">${b("back", "Trang trước")}${b("fwd", "Trang sau")}${b("reload", "Tải lại")}
        <button type="button" class="bv-prof" data-bv="prof" aria-haspopup="menu"><i class="pv"></i><span></span><em class="cc" hidden></em>${ic("M7 10l5 5 5-5", 12)}</button>
        <form class="bv-form"><input class="bv-in" type="text" spellcheck="false" autocomplete="off" aria-label="Địa chỉ trang" placeholder="Tìm hoặc nhập địa chỉ"></form>
        <button type="button" class="bvb bv-dlb" data-bv="dl" title="Tải xuống" aria-label="Tải xuống" aria-expanded="false" hidden>${ic(I.dl)}</button>
        ${b("info", "Thông tin hồ sơ")}${b("out", "Tách ra cửa sổ riêng")}<button type="button" class="bvb bv-dots" data-bv="menu" title="Tuỳ chọn trình duyệt" aria-label="Tuỳ chọn trình duyệt" aria-haspopup="menu"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="3.200" r="1.400"/><circle cx="8" cy="8" r="1.400"/><circle cx="8" cy="12.800" r="1.400"/></svg></button></div>`;
  const build = () => {
    if (box) return;
    box = document.createElement("section"); box.id = "bv"; box.setAttribute("aria-label", "Trình duyệt trong app");
    box.innerHTML = `<div class="bv-tabs"><div class="bv-tl" role="tablist" aria-label="Tab trình duyệt"></div><button type="button" class="bvb bv-more" data-bv="more" title="Tab khác" aria-label="Tab khác" hidden></button>${b("plus", "Tab mới (Ctrl T)", "new")}<span class="bv-drag"></span>${b("min", "Trở lại xem nhiều hồ sơ (F11)", "max")}${b("grid", "Xem nhiều hồ sơ cùng lúc")}</div>
      <div class="bv-body"><div class="bv-none" hidden><button type="button" class="btn" data-bv="pick">Chọn hồ sơ</button></div></div><aside class="bv-info" id="bv-info" aria-label="Thông tin hồ sơ" hidden></aside>`;
    H.append(box);
  };
  const sideW = () => document.querySelector(".side")?.offsetWidth || 0, area = () => innerWidth - sideW();
  const onMain = () => !!document.querySelector(".side.main-b");
  const INFO = 340; let infoOn = false, infoAt = "";
  const infoLoad = (force) => {               // thông tin của hồ sơ ở ô đang bấm vào
    const e = box?.querySelector("#bv-info"), id = cur?.pid; if (!e || !id || (!force && infoAt === id)) return; infoAt = id;
    fetch("/profiles/" + id + "/pane?part=bv").then(r => (r.ok ? r.text() : null)).then(t => { if (t === null || cur?.pid !== id || (e.dataset.id === id && e.contains(document.activeElement) && document.activeElement.matches("input, textarea, select")) || e.querySelector("details[open]")) return;
      const y = e.dataset.id === id ? e.querySelector(".pane-b")?.scrollTop || 0 : 0; e.innerHTML = t; e.dataset.id = id; window.htmx.process(e); const q = e.querySelector(".pane-b"); if (q) q.scrollTop = y; document.dispatchEvent(new Event("n1b-otp")); }).catch(() => {});
  };
  const infoShow = (on) => { infoOn = on; infoAt = ""; layout(); natSoon(); };
  document.addEventListener("n1b-pane", () => setTimeout(() => infoOn && shown() && infoLoad(true), 300)); setInterval(() => { if (infoOn && shown() && !document.hidden) infoLoad(true); }, 5000);
  document.addEventListener("click", (e) => { if (e.target.closest?.("#bv-info [data-pane-x]")) infoShow(false); });
  // trình duyệt đang hiện: chiếm hết vùng trang
  const layout = () => {
    const on = shown(); H.classList.toggle("bv-on", on); if (on && !H.classList.contains("bv-full")) setTimeout(listLoad); H.classList.toggle("bv-full", on); 
    if (!box) return; const a = area();
    if (on) H.style.setProperty("--bv-w", a + "px"); else H.style.removeProperty("--bv-w");
    // bảng thông tin: đẩy các ô sang trái; đẩy mà mất bớt ô thì nằm đè lên mép phải
    const n = np(), need = (w) => Math.min(solo ? 1 : want || 6, cap(w), n), inf = on && infoOn; box.classList.toggle("info", inf); box.classList.toggle("over", inf && (need(a) > 2 || need(a - INFO) < need(a)));
    box.querySelector("#bv-info").hidden = !inf; box.querySelectorAll("[data-bv=info]").forEach(x => x.setAttribute("aria-pressed", String(inf && T.find(y => y.el.contains(x)) === cur))); if (inf) infoLoad();
    const sig = a + "|" + box.className; if (on && box.__lw !== sig) { box.__lw = sig; render(); }
    cells(); natSoon();
  };
  // ---------- xem nhiều hồ sơ cùng lúc: mỗi hồ sơ 1 ô (các tab của 1 hồ sơ chung 1 cửa sổ nên mỗi ô hiện 1 tab) ----------
  let want = 0, solo = false, slot = '', G = [], vis = [];           // want: số ô người dùng chọn, 0 = tự chia theo số hồ sơ đang mở; G: hồ sơ ở từng ô; vis: tab đang hiện
  // Chromium không thu trang hẹp hơn 500px: ô hẹp hơn thì mép phải bị cắt. Khung hẹp mà cao thì 2 hồ sơ xếp trên / dưới.
  const MINW = 503, MINH = 220, GAP = 3;
  // cỡ ô người dùng kéo, nhớ riêng theo kiểu chia ("2x2"): { m, a, b }. m = "r": các hàng cao a, trong hàng i các ô rộng b[i] (mỗi hàng chia riêng);
  // m = "c": các cột rộng a, trong cột i các ô cao b[i]. Hai chiều cùng riêng hết thì ô phải chồng hoặc hở, nên chỉ đổi kiểu được khi các vạch đang thẳng hàng.
  let FR = {}; try { FR = JSON.parse(ls.get("bv-fr")) || {}; } catch (e) {}
  const sizes = (total, n, fr, min) => {      // -> điểm ảnh từng cột; cột nào hẹp quá mức thì nới ra, bớt của cột rộng
    const free = total - GAP * (n - 1); if (free < min * n) return Array(n).fill(free / n);
    let a = (fr?.length === n ? fr : Array(n).fill(1 / n)).map(x => x * free); const low = a.map(x => x < min);
    if (low.some(Boolean)) { const rest = free - low.filter(Boolean).length * min, sum = a.reduce((t, x, i) => t + (low[i] ? 0 : x), 0); a = a.map((x, i) => (low[i] ? min : x / sum * rest)); if (a.some(x => x < min - .5)) a = Array(n).fill(free / n); }
    return a;
  };
  let LO = null;                               // bố cục đang vẽ: { c, r, W, Hh, st, a, b } (a, b: điểm ảnh)
  const eq = (L) => L.every(x => x.every((v, k) => Math.abs(v - L[0][k]) < 1.5)), sum = (a, n) => a.slice(0, n).reduce((x, y) => x + y, 0) + GAP * n, even = (n) => Array(n).fill(1 / n), fr = (a) => { const t = a.reduce((x, y) => x + y, 0); return a.map(x => x / t); };
  const grid = (body, c, r) => {
    const k = c + "x" + r; let st = FR[k]; if (!st || !st.a || st.b?.length !== (st.m === "r" ? r : c)) st = { m: "r", a: even(r), b: Array.from({ length: r }, () => even(c)) };
    const W = body.clientWidth, Hh = body.clientHeight, row = st.m === "r", a = row ? sizes(Hh, r, st.a, MINH) : sizes(W, c, st.a, MINW), b = st.b.map(x => (row ? sizes(W, c, x, MINW) : sizes(Hh, r, x, MINH)));
    LO = { k, c, r, st, row, a, b, al: eq(b) };
    const L = new Map(), put = (v, seg, i, x, y, len) => L.set((v ? "v" : "h") + ":" + seg + ":" + i, [v, x, y, len]);
    // vạch dọc / ngang: từng đoạn nếu chỉnh riêng được, không thì 1 vạch dài
    for (let i = 0; i < c - 1; i++) { if (row) for (let q = 0; q < r; q++) put(1, q, i, sum(b[q], i + 1) - GAP, sum(a, q), a[q]); else if (LO.al) for (let q = 0; q < r; q++) put(1, q, i, sum(a, i + 1) - GAP, sum(b[0], q), b[0][q]); else put(1, "*", i, sum(a, i + 1) - GAP, 0, Hh); }
    for (let i = 0; i < r - 1; i++) { if (!row) for (let q = 0; q < c; q++) put(0, q, i, sum(a, q), sum(b[q], i + 1) - GAP, a[q]); else if (LO.al) for (let q = 0; q < c; q++) put(0, q, i, sum(b[0], q), sum(a, i + 1) - GAP, b[0][q]); else put(0, "*", i, 0, sum(a, i + 1) - GAP, W); }
    body.querySelectorAll(".bv-sp").forEach(e => { if (!L.has(e.dataset.k)) e.remove(); });
    L.forEach(([v, x, y, len], key) => { let e = body.querySelector('.bv-sp[data-k="' + key + '"]');
      if (!e) { e = document.createElement("div"); e.className = "bv-sp " + (v ? "v" : "h"); e.dataset.k = key; e.tabIndex = 0; e.setAttribute("role", "separator"); e.setAttribute("aria-orientation", v ? "vertical" : "horizontal"); e.setAttribute("aria-label", v ? "Độ rộng ô" : "Độ cao ô"); body.append(e); }
      Object.assign(e.style, { left: x + "px", top: y + "px", [v ? "height" : "width"]: len + "px" }); });
  };
  const at = (i) => { const { c, row, a, b } = LO, x = i % c, y = Math.floor(i / c); return row ? [sum(b[y], x), sum(a, y), b[y][x], a[y]] : [sum(a, x), sum(b[x], y), a[x], b[x][y]]; };
  const setAt = (e, i) => { if (i < 0) return; const q = at(i); Object.assign(e.style, { left: q[0] + "px", top: q[1] + "px", width: q[2] + "px", height: q[3] + "px" }); };
  const resize = (e, d) => {                   // dời vạch e đi d điểm ảnh, chỉ 2 ô hai bên đổi cỡ
    let [t, q, i] = e.dataset.k.split(":"); i = +i; const v = t === "v", min = v ? MINW : MINH; let { row, a, b, r, c, k } = LO;
    if (q !== "*" && v !== row) { const na = b[0], nb = Array.from({ length: v ? r : c }, () => a); a = na; b = nb; row = v; }      // các vạch đang thẳng hàng: đổi kiểu chia để chỉnh riêng
    a = [...a]; b = b.map(x => [...x]); const A = q === "*" ? a : b[+q]; if (min * 2 > A[i] + A[i + 1] + .5) return;
    d = Math.max(min - A[i], Math.min(A[i + 1] - min, d));
    if (q !== "*") { const to = sum(A, i + 1) + d, near = b.filter((x, n) => n !== +q).map(x => sum(x, i + 1) - to).find(x => Math.abs(x) < 8); if (near !== undefined && sp && d + near >= min - A[i] && d + near <= A[i + 1] - min) d += near; }      // hít vào vạch của hàng / cột bên cạnh
    A[i] += d; A[i + 1] -= d; FR[k] = { m: row ? "r" : "c", a: fr(a), b: b.map(fr) }; cells(); natSoon();
  };
  const spKeep = () => { ls.set("bv-fr", JSON.stringify(FR)); render(); };
  let sp = null;
  document.addEventListener("pointerdown", (e) => { const t = e.target.closest?.("#bv .bv-sp"); if (!t || e.button) return; e.preventDefault(); try { t.setPointerCapture(e.pointerId); } catch (x) {} t.classList.add("on"); const v = t.classList.contains("v"); H.classList.add(v ? "bv-rx" : "bv-ry"); sp = { t, v, at: v ? e.clientX : e.clientY }; });
  document.addEventListener("pointermove", (e) => { if (!sp) return; if (!e.buttons) return spEnd(); const p = sp.v ? e.clientX : e.clientY, q = sp.t.getBoundingClientRect(), b0 = sp.v ? q.left : q.top; sp.off ??= sp.at - b0; const d = p - sp.off - b0; if (d) resize(sp.t, d); });
  const spEnd = () => { if (!sp) return; sp.t.classList.remove("on"); H.classList.remove("bv-rx", "bv-ry"); sp = null; spKeep(); };
  ["pointerup", "pointercancel"].forEach(k => document.addEventListener(k, () => spEnd()));
  document.addEventListener("dblclick", (e) => { const t = e.target.closest?.("#bv .bv-sp"); if (!t) return; delete FR[LO.k]; cells(); spKeep(); natSoon(); });
  document.addEventListener("keydown", (e) => { const t = e.target.closest?.("#bv .bv-sp"); if (!t) return; const v = t.classList.contains("v"), d = e.key === (v ? "ArrowLeft" : "ArrowUp") ? -20 : e.key === (v ? "ArrowRight" : "ArrowDown") ? 20 : 0; if (d) { e.preventDefault(); resize(t, d); spKeep(); } });
  const shape = (n, w) => (n < 2 ? [1, 1] : n < 3 ? (w < 2 * MINW + GAP ? [1, 2] : [2, 1]) : n < 5 ? [2, 2] : [3, 2]);
  const fits = (n, w) => { const [c, r] = shape(n, w), b = box.querySelector(".bv-body"); return n < 2 || ((w - GAP * (c - 1)) / c >= MINW && (b.clientHeight || innerHeight - 38) / r >= 300); };
  const cap = (w) => [6, 4, 2].find(n => fits(n, w)) || 1;
  const cells = () => {
    if (!shown()) return;                      // đang ở trang khác: khung không có bề rộng, tính lúc này là xáo thứ tự các ô
    const body = box.querySelector(".bv-body"), pids = [...new Set(T.map(x => x.pid))], none = body.querySelector(".bv-none");
    const n = Math.min(solo ? 1 : want || 6, cap(body.clientWidth));
    const num = n < 2 ? 1 : want ? Math.min(n, Math.max(2, pids.length)) : Math.max(1, Math.min(n, pids.length)), [c, r] = shape(num, body.clientWidth);
    G = G.filter(p => pids.includes(p) || p === slot);
    if (cur) { if (!G.includes(cur.pid)) { if (G.length < num) G.push(cur.pid); else G[Math.max(0, Math.min(num - 1, G.indexOf(cells.last)))] = cur.pid; }
      if (G.indexOf(cur.pid) >= num) { G.splice(G.indexOf(cur.pid), 1); G.splice(num - 1, 0, cur.pid); } cells.last = cur.pid; }
    pids.forEach(p => { if (G.length < num && !G.includes(p)) G.push(p); });
    if (G.length && T.length) ls.set("bv-g", G.join(","));           // tải lại trang vẫn đúng ô
    const here = G.slice(0, num); vis = here.map(p => (cur && cur.pid === p ? cur : T.filter(x => x.pid === p).sort((x, y) => y.at - x.at)[0]));
    H.classList.toggle("bv-grid", num > 1); grid(body, c, r);
    T.forEach(x => { const i = vis.indexOf(x); x.el.hidden = i < 0; x.el.style.order = i; setAt(x.el, i); x.el.classList.toggle("on", num > 1 && x === cur); x.el.classList.toggle("cur", x === cur); x.el.classList.toggle("r1", i >= 0 && i < c); x.el.classList.toggle("tr", i === c - 1); x.el.classList.toggle("tl", i === 0); });
    const mb = box.querySelector(".bv-tabs [data-bv=max]"); mb.hidden = !solo || np() < 2;
    none.hidden = !cur || num < 2 || here.length >= c * r; none.style.order = 9; if (!none.hidden) setAt(none, here.length);
  };
  const np = () => new Set(T.map(x => x.pid)).size;
  const choose = (n) => { want = n; solo = false; H.classList.remove("bv-hide"); layout(); render(); if (cur) takeFocus(cur); };
  const layMenu = (b) => {
    if (document.getElementById("bv-more")) return moreShut();
    const e = document.createElement("div"); e.id = "bv-more"; e.className = "lay"; e.setAttribute("role", "menu"); e.setAttribute("aria-label", "Số hồ sơ xem cùng lúc");
    [0, 1, 2, 4, 6].forEach(k => { const x = document.createElement("button"), [c, r] = shape(k || 4, 2000); x.type = "button"; x.className = "dpm-i"; x.setAttribute("role", "menuitemradio"); x.setAttribute("aria-checked", String(!solo && want === k || solo && k === 1)); x.disabled = !fits(k, area());
      let d = "M2.500 3.500h15v13h-15z"; for (let i = 1; i < c; i++) d += "M" + (2.5 + 15 / c * i) + " 3.500v13"; if (r > 1) d += "M2.500 10h15";
      x.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="' + d + '"/></svg><span></span>'; x.lastChild.textContent = k ? k + " hồ sơ" : "Tự chia"; if (x.disabled) x.title = "Cửa sổ app chưa đủ rộng";
      x.addEventListener("click", () => { moreShut(); choose(k); }); e.append(x); });
    popAt(e, b);
  };
  const popAt = (e, b) => { document.body.append(e); const r = b.getBoundingClientRect(); e.style.top = r.bottom + 4 + "px"; e.style.left = Math.max(8, Math.min(r.left, innerWidth - e.offsetWidth - 8)) + "px"; (e.querySelector("[aria-checked=true]") || e.firstChild)?.focus(); natSoon(); };
  const label = (s) => { let h = ""; try { h = new URL(s.url).hostname.replace(/^www\./, ""); } catch (e) {} return (s.title && s.title !== s.url ? s.title : h) || "Tab mới"; };
  const GLOBE = '<svg class="ti" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="5.8"/><path d="M2.200 8h11.600M8 2.200c-1.900 2-1.900 9.600 0 11.600M8 2.200c1.900 2 1.900 9.600 0 11.600"/></svg>';
  // tab của hồ sơ nào nằm ở hồ sơ đó: xem 1 hồ sơ = hàng tab trên cùng chỉ có tab của nó, chia ô = mỗi ô có hàng tab riêng
  const mine = (s) => T.filter(x => x.pid === s.pid);
  const row = (L, A, on, from, max) => {
    A.forEach((s, i) => {
      if (!s.tab) { const t = s.tab = document.createElement("div"); t.className = "bv-t"; t.dataset.k = s.k;
        t.innerHTML = '<button type="button" class="go" role="tab">' + GLOBE + '<b></b></button><button type="button" class="cl" aria-label="Đóng tab" title="Đóng tab (Ctrl W)">' + ic(I.x, 12) + "</button>"; }
      if (L.children[i] !== s.tab) L.insertBefore(s.tab, L.children[i] || null);
      const g = s.tab.firstChild, o = s === on; s.tab.hidden = i < from || i >= from + max; s.tab.classList.toggle("on", o); g.setAttribute("aria-selected", String(o)); g.tabIndex = o ? 0 : -1;
      g.lastChild.textContent = label(s); g.title = label(s);
    });
    while (L.children.length > A.length) L.lastChild.remove();
  };
  const render = () => {
    if (!box || !cur) return; cells();
    const bar = box.querySelector(".bv-tabs"), L = bar.querySelector(".bv-tl"), more = bar.querySelector(".bv-more"), grid = vis.length > 1 || H.classList.contains("bv-grid");
    if (grid) { row(L, [], null, 0, 0); more.hidden = true;
      vis.forEach(v => { const A = mine(v), w = v.el.clientWidth - (v.el.classList.contains("tr") ? 300 : 100) - (v.el.classList.contains("tl") ? 84 : 0), m = Math.max(1, Math.floor(w / 100)), c = A.indexOf(v), f = Math.max(0, Math.min(c - Math.floor(m / 2), A.length - m)), h = v.el.firstChild;
        row(h.children[0], A, v, f, m); const x = h.children[1]; x.hidden = A.length <= m; x.textContent = "+" + (A.length - m); }); }
    else {
      // không đủ chỗ thì gom vào nút +N: giữ các tab quanh tab đang xem
      const A = mine(cur), cs = getComputedStyle(bar), room = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 162;      // nút +, chia ô, mở rộng, ẩn, khoảng kéo cửa sổ
      let max = Math.max(1, Math.floor(room / 130)); if (A.length > max) max = Math.max(1, Math.floor((room - 46) / 130));
      const c = A.indexOf(cur), from = Math.max(0, Math.min(c - Math.floor(max / 2), A.length - max));
      row(L, A, cur, from, max); more.hidden = A.length <= max; more.textContent = "+" + (A.length - max);
    }
    if (box.__n !== T.length) { box.__n = T.length; const e = document.getElementById("bv-more"); if (e && !e.classList.contains("lay")) moreShut(); }
    (vis.length ? vis : [cur]).forEach(addr);
  };
  // danh sách tab bị gom
  const moreShut = () => { const e = document.getElementById("bv-more"); if (e) { e.remove(); natSoon(); } };
  const moreOpen = (b) => {
    if (document.getElementById("bv-more")) return moreShut();
    const e = document.createElement("div"); e.id = "bv-more"; e.setAttribute("role", "menu"); e.setAttribute("aria-label", "Tab khác");
    const own = b.closest(".bv"), at = own ? T.find(y => y.el === own) : cur;
    mine(at).filter(s => s.tab.hidden).forEach(s => { const x = document.createElement("button"); x.type = "button"; x.className = "dpm-i"; x.setAttribute("role", "menuitem"); x.innerHTML = GLOBE + "<span></span>";
      x.children[1].textContent = label(s); x.addEventListener("click", () => { moreShut(); s.at = Date.now(); activate(s); }); e.append(x); });
    popAt(e, b);
  };
  // ---------- nút ba chấm: tuỳ chọn của tab đang xem, như trình duyệt thật ----------
  const items = (e, L) => L.forEach(it => {
    if (!it) { const h = document.createElement("div"); h.className = "dpm-sep"; h.setAttribute("role", "separator"); e.append(h); return; }
    if (it instanceof Node) return e.append(it);
    const x = document.createElement("button"); x.type = "button"; x.className = "dpm-i"; x.setAttribute("role", "menuitem"); x.disabled = !!it[3]; x.innerHTML = "<span></span>"; x.firstChild.textContent = it[0];
    if (it[2]) { const k = document.createElement("kbd"); k.textContent = it[2]; x.append(k); }
    x.addEventListener("click", () => { moreShut(); it[1](); }); e.append(x); });
  let stay = 0;                                // bấm + / −: phím đi vào trang, trang giành con trỏ một nhịp, menu vẫn mở
  const dots = (s, b) => {
    if (document.getElementById("bv-more")) return moreShut();
    const e = document.createElement("div"), fox = P.find(y => y.id === s.pid)?.eng === "firefox", web = /^https?:/i.test(s.url), go = (act) => () => send(s, { t: "ctx", act }), tab = (u) => () => open(s.pid, s.name, { url: u, fresh: true });
    e.id = "bv-more"; e.className = "dots"; e.setAttribute("role", "menu"); e.setAttribute("aria-label", "Tuỳ chọn trình duyệt");
    const z = document.createElement("div"); z.className = "bv-z"; z.innerHTML = '<span>Thu phóng</span><button type="button" data-z="zout" title="Thu nhỏ" aria-label="Thu nhỏ">−</button><button type="button" data-z="z0" title="Về 100%" aria-label="Về 100%"><b>…</b></button><button type="button" data-z="zin" title="Phóng to" aria-label="Phóng to">+</button>';
    z.addEventListener("click", (ev) => { const a = ev.target.closest("[data-z]")?.dataset.z; if (a) { stay = Date.now() + 900; send(s, { t: "ctx", act: a }); } });
    items(e, [["Tab mới", () => key(s, "new"), "Ctrl T"], ["Mở lại tab vừa đóng", go("reopen"), "Ctrl Shift T"], null, z, null,
      ["Tìm trong trang", () => findOpen(s), "Ctrl F"], ["In…", go("print"), "Ctrl P"], ["Lưu trang…", go("save"), "Ctrl S"], ["Chép địa chỉ trang", () => navigator.clipboard?.writeText(s.url).then(() => toast("Đã chép", true)), "", !s.url], null,
      ...(fox ? [["Tiện ích", tab("about:addons")], ["Cài đặt trình duyệt", tab("about:preferences")]]
        : [["Lịch sử", tab("chrome://history")], ["Dấu trang", tab("chrome://bookmarks")], ["Tải xuống", tab("chrome://downloads")], ["Tiện ích", tab("chrome://extensions")], ["Quyền của trang này", tab("chrome://settings/content/siteDetails?site=" + encodeURIComponent(web ? new URL(s.url).origin : "")), "", !web], ["Cài đặt trình duyệt", tab("chrome://settings")]]),
      null, ["Xoá dữ liệu của trang này…", () => { const h = new URL(s.url).hostname; window.n1bAsk("Xoá dữ liệu của " + h + "?", "Cookie và dữ liệu đã lưu sẽ mất, bạn sẽ bị đăng xuất khỏi trang này.", "Xoá dữ liệu", () => send(s, { t: "wipe" })); }, "", !web],
      ["Cài đặt hồ sơ", () => page(s.pid)]]);
    popAt(e, b); send(s, { t: "zoom" });
  };
  // chuột phải vào tab
  document.addEventListener("contextmenu", (ev) => { const t = ev.target.closest?.("#bv .bv-t"); if (!t) return; ev.preventDefault(); moreShut();
    const s = T.find(y => y.k === +t.dataset.k), A = mine(s), i = A.indexOf(s), e = document.createElement("div"); e.id = "bv-more"; e.className = "dots"; e.setAttribute("role", "menu"); e.setAttribute("aria-label", "Tab");
    items(e, [["Tải lại", () => send(s, { t: "reload" }), "Ctrl R"], ["Nhân đôi tab", () => open(s.pid, s.name, { url: s.url, fresh: true }), "", !s.url], null,
      ["Đóng tab", () => close(s), "Ctrl W"], ["Đóng các tab khác", () => { A.filter(x => x !== s).forEach(close); activate(s); }, "", A.length < 2], ["Đóng các tab bên phải", () => A.slice(i + 1).forEach(close), "", i === A.length - 1], null,
      ["Mở lại tab vừa đóng", () => { activate(s); send(s, { t: "ctx", act: "reopen" }); }, "Ctrl Shift T"]]);
    popAt(e, t); });
  // các hồ sơ đang mở trong app
  const profMenu = (b) => {
    if (document.getElementById("bv-more")) return moreShut();
    const e = document.createElement("div"); e.id = "bv-more"; e.setAttribute("role", "menu"); e.setAttribute("aria-label", "Hồ sơ đang mở");
    const add = (t, fn, on) => { const x = document.createElement("button"); x.type = "button"; x.className = "dpm-i"; x.setAttribute("role", on === undefined ? "menuitem" : "menuitemradio"); if (on !== undefined) x.setAttribute("aria-checked", String(on));
      x.innerHTML = "<span></span>"; x.firstChild.textContent = t; x.addEventListener("click", () => { moreShut(); fn(); }); e.append(x); };
    [...new Set(T.map(x => x.pid))].forEach(p => { const s = T.filter(x => x.pid === p).sort((x, y) => y.at - x.at)[0]; add(s.name, () => { s.at = Date.now(); activate(s); }, p === cur.pid); });
    const h = document.createElement("div"); h.className = "dpm-sep"; e.append(h);
    add("Mở hồ sơ khác…", pick); add("Thông tin hồ sơ này", () => infoShow(true)); add("Sửa hồ sơ này", () => page(cur.pid));
    popAt(e, b);
  };
  // ---------- danh sách hồ sơ (nút Hồ sơ) ----------
  let P = [];
  const pick = () => { window.n1bPick = true; document.querySelector(".side [data-cmd]")?.click(); };
  const fold = new Set((ls.get("pl-shut") || "").split("\n").filter(Boolean));      // nhóm đang thu gọn
  const listSee = () => shown() || onMain();
  const listLoad = () => fetch("/appview/list").then(r => r.json()).then(L => { P = L; listDraw(); }).catch(() => {});
  // ô nhận diện (máy chủ vẽ sẵn: số / biểu tượng / chữ / ảnh, màu) + góc ô: xanh = đang chạy, đỏ = không mở được, vòng quay = đang mở
  const face = (e, x, st) => { const h = (x?.av || "") + ({ run: '<i class="dot run"></i>', err: '<i class="dot err"></i>', busy: '<i class="spin"></i>' }[st] || ""); if (e.__h !== h) { e.__h = h; e.innerHTML = h; } };
  const state = (x) => { const A = T.filter(y => y.pid === x.id); return x.run || A.some(y => y.nat) ? "run" : A.some(y => y.bad) ? "err" : A.length ? "busy" : ""; };
  // đang ra mạng từ đâu: mã nước của proxy, "IP máy" khi không proxy, "Lỗi proxy" khi proxy hỏng
  const chip = (s) => { const x = P.find(y => y.id === s.pid); if (!x) return; const pf = s.el.querySelector(".bv-prof"), c = pf.children[2];
    const [t, k] = x.net === "bad" || s.px !== undefined ? ["Lỗi proxy", "bad"] : x.net === "none" ? ["IP máy", "warn"] : [x.cc || "Proxy", ""];
    c.textContent = t; c.className = "cc " + k; c.hidden = false; pf.title = s.name + "\n" + x.tip; pf.setAttribute("aria-label", "Hồ sơ " + s.name + ", " + x.tip + ". Chuyển hồ sơ"); };
  const listDraw = () => {
    T.forEach(s => { const x = P.find(y => y.id === s.pid); if (!x || !s.el) return; face(s.el.querySelector(".bv-prof .pv"), x); chip(s); });
    if (!listSee() || dg) return; const L = document.getElementById("plist"); if (!L) return;
    const F = P.slice(0, 500), fav = F.filter(x => x.fav), rest = F.filter(x => !x.fav);
    // Yêu thích trên cùng, rồi từng nhóm theo tên, chưa chia nhóm ở cuối. Bật / tắt hồ sơ không làm đổi chỗ
    const gs = [...new Set(rest.map(x => x.group))].sort((a, b) => (!a) - (!b) || a.localeCompare(b, "vi", { numeric: true }));
    const S_ = [...(fav.length ? [["fav", "Yêu thích", "", fav]] : []), ...gs.map(g => { const m = rest.filter(x => x.group === g); return g ? ["g:" + g, g, m[0].gc, m] : ["none", gs.length > 1 ? "Chưa chia nhóm" : fav.length ? "Hồ sơ khác" : "Tất cả hồ sơ", "", m]; })];
    // nhóm thu gọn vẫn chừa lại hồ sơ đang chạy
    const A = S_.flatMap(([k, t, gc, m]) => [{ h: k, t, gc, n: m.length }, ...(fold.has(k) ? m.filter(state) : m)]);
    A.forEach((x, i) => { let e = x.h ? [...L.children].find(y => y.dataset.h === x.h) : L.querySelector('[data-pid="' + x.id + '"]');
      if (!e) { e = document.createElement(x.h ? "button" : "div"); if (x.h) { e.type = "button"; e.className = "bvl-h"; e.dataset.h = x.h; e.innerHTML = '<i class="gdot"></i><b></b><small></small>' + ic("M6 9l6 6 6-6", 14); }
        else { e.className = "bvl-r"; e.dataset.pid = x.id; e.innerHTML = '<button type="button" class="go"><i class="pv"></i><b></b><small></small></button><button type="button" class="fv">' + ic("M12 4l2.400 5 5.600.700-4 3.800 1 5.500-5-2.700-5 2.700 1-5.500-4-3.800 5.600-.700z", 14) + '</button><button type="button" class="pl" title="Mở"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg></button><button type="button" class="cl">' + ic(I.x, 12) + '</button>'; } }
      if (L.children[i] !== e) L.insertBefore(e, L.children[i] || null);
      if (x.h) { const [d, b, n] = e.children; d.hidden = !x.gc; d.style.setProperty("--g", x.gc || ""); b.textContent = x.t; n.textContent = x.n; e.setAttribute("aria-expanded", String(!fold.has(x.h))); e.title = (fold.has(x.h) ? "Mở " : "Thu gọn ") + x.t; return; }
      const st = state(x), inn = T.find(y => y.pid === x.id), [g, v, o, c] = e.children; face(g.children[0], x, st); g.children[1].textContent = x.name; g.dataset.tip = x.name; g.setAttribute("aria-label", x.name + ({ run: ", đang chạy", err: ", không mở được", busy: ", đang mở" }[st] || "")); g.title = st === "err" ? inn.msg.querySelector("span").textContent : "";
      c.hidden = !st; o.hidden = st === "run" || st === "busy"; o.title = st === "err" ? "Mở lại" : "Mở"; o.setAttribute("aria-label", o.title + " " + x.name); c.title = st === "err" ? "Đóng ô này" : "Đóng hồ sơ"; c.setAttribute("aria-label", "Đóng " + x.name); const w = st === "run" && x.net === "bad" ? "Lỗi proxy" : x.by ? x.by : st === "run" && !inn ? "Cửa sổ riêng" : ""; g.children[2].textContent = w; g.children[2].title = x.by ? x.by + " đang dùng hồ sơ này" : ""; g.children[2].classList.toggle("err-t", w === "Lỗi proxy"); e.classList.toggle("run", !!st); v.classList.toggle("on", !!x.fav); v.title = x.fav ? "Bỏ yêu thích" : "Yêu thích"; v.setAttribute("aria-label", v.title + " " + x.name); v.setAttribute("aria-pressed", String(!!x.fav)); const me = shown() ? cur.pid === x.id : document.querySelector(".app")?.dataset.sel === x.id; e.classList.toggle("on", me); if (me) g.setAttribute("aria-current", "true"); else g.removeAttribute("aria-current"); });
    while (L.children.length > A.length) L.lastChild.remove();
    if (!A.length) { const e = document.createElement("p"); e.className = "bvl-0"; e.textContent = "Không có hồ sơ nào"; L.append(e); }
  };
  setInterval(() => { if (listSee() && !document.hidden) listLoad(); }, 3000);
  document.addEventListener("n1b-note", () => setTimeout(() => listSee() && listLoad(), 150));      // vừa làm xong 1 việc: cập nhật ngay
  document.addEventListener("n1b-look", () => { listLoad(); if (infoOn && shown()) infoLoad(true); });
  document.addEventListener("contextmenu", (e) => { const x = e.target.closest?.(".bvl-r"); if (x) { e.preventDefault(); window.n1bLook(x.dataset.pid); } });
  // trang thông tin + sửa của 1 hồ sơ (không mở trình duyệt)
  const visit = (u) => { const a = document.createElement("a"); a.href = u; document.body.append(a); window.htmx.process(a); a.click(); a.remove(); };
  const page = (pid) => { const u = "/profiles/" + pid; if (location.pathname === u) { leave(); listDraw(); } else visit(u); };
  // bấm tên: đang mở trong app thì tới trình duyệt của nó, còn lại chỉ hiện thông tin
  const pickRow = (pid, name) => { if (T.some(y => y.pid === pid)) goTo(pid, name); else page(pid); };
  // mở / chuyển tới hồ sơ; at: ô người dùng thả vào
  const goTo = (pid, name, at) => {
    const s = T.filter(x => x.pid === pid).sort((x, y) => y.at - x.at)[0], x = P.find(y => y.id === pid);
    if (at !== undefined && (s || !x || x.app)) { solo = false; const old = G.indexOf(pid), full = vis.length >= Math.min(want || 6, cap(box.querySelector(".bv-body").clientWidth));
      if (old >= 0 && old < vis.length && at < vis.length) [G[old], G[at]] = [G[at], G[old]];
      else { if (old >= 0) G.splice(old, 1); if (full) G[at] = pid; else G.splice(at, 0, pid); slot = s ? "" : pid; } }
    if (s) { s.at = Date.now(); if (at === undefined && !vis.includes(s)) solo = false; activate(s); }
    else if (x && !x.app) window.htmx.ajax("POST", "/profiles/" + pid + (x.run ? "/focus" : "/open"), { swap: "none" });
    else open(pid, name);
    listDraw();
  };
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.("#bv-more, .bv-more, .bv-prof, [data-bv=grid], [data-bv=menu]")) moreShut(); }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.getElementById("bv-more")) { e.stopPropagation(); moreShut(); } }, true);
  const addr = (s) => {
    s.el.querySelector(".bv-prof").children[1].textContent = s.name; chip(s);
    const inp = s.el.querySelector(".bv-in");
    let u = s.url && !/^(about:|chrome:\/\/(newtab|new-tab-page|no1td))/.test(s.url) ? s.url : ""; try { u = decodeURI(u); } catch (e) {}
    if (document.activeElement !== inp && inp.value !== u) inp.value = u;
    s.el.querySelector("[data-bv=back]").disabled = !s.back; s.el.querySelector("[data-bv=fwd]").disabled = !s.fwd;
    const r = s.el.querySelector("[data-bv=reload]"), st = s.loading ? "Dừng tải" : "Tải lại"; if (r.title !== st) { r.title = st; r.setAttribute("aria-label", st); r.innerHTML = ic(s.loading ? I.stop : I.reload); }
    s.el.querySelector(".bv-addr").classList.toggle("load", !!s.loading || (!s.nat && !s.bad)); dlBtn(s);
  };
  // px: mã proxy làm hồ sơ không mở được ("" = proxy đã bị xoá), undefined = lỗi khác
  const setMsg = (s, txt, err, px) => {
    s.msg.hidden = !txt; s.msg.classList.toggle("err", !!err); s.bad = !!err; s.px = err ? px : undefined; s.msg.querySelector("span").textContent = txt || ""; s.msg.querySelector("i").hidden = !!err;
    const f = s.msg.querySelector(".bvm-f"), again = btn("Mở lại", "btn sm", () => connect(s, s.url)); f.hidden = !err;
    if (err) f.replaceChildren(...(px === undefined ? [again] : [btn("Đổi proxy", "btn sm pri", () => pxOpen(s)), again, ...(px ? [btn("Kiểm tra proxy", "btn sm", (e) => pxTest(s, e.currentTarget))] : [])]));
  };
  // đổi proxy ngay trong ô: hộp nằm trong ô nên các trình duyệt bên cạnh vẫn thấy
  const pxShut = (s) => s.scr.querySelector(".bv-px")?.remove();
  const pxOpen = (s) => fetch("/profiles/" + s.pid + "/px").then(r => r.text().then(t => { if (!r.ok) return toast(t); if (!s.bad || s.gone) return; pxShut(s); s.scr.insertAdjacentHTML("beforeend", t);
    const f = s.scr.querySelector(".bv-px"); window.htmx.process(f); f.addEventListener("click", (e) => { if (e.target.closest("[data-px-x]")) pxShut(s); }); f.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); pxShut(s); } }); f.querySelector(".pxl input, input[type=text]")?.focus(); })).catch(() => toast("Mất kết nối với app"));
  const pxTest = (s, b) => { const id = s.px; b.classList.add("busy"); fetch("/proxies/" + id + "/test", { method: "POST" }).then(r => r.json()).then(m => { if (s.px !== id) return;
    s.msg.querySelector("span").textContent = m.msg; s.msg.classList.toggle("err", !m.ok); if (m.ok) { s.px = undefined; s.msg.querySelector(".bvm-f").replaceChildren(btn("Mở lại", "btn sm pri", () => connect(s, s.url))); } listLoad(); }).catch(() => toast("Mất kết nối với app")).finally(() => b.classList.remove("busy")); };

  // ---------- tab ----------
  const activate = (s, keep) => {
    cur = s; if (!keep) H.classList.remove("bv-hide");
    layout(); render();
    if (!keep) setTimeout(() => { if (active() === s && !document.activeElement?.matches?.(".bv-in, .bv-card input")) takeFocus(s); }, 60);
  };
  const drop = (s) => {
    const i = T.indexOf(s); if (i < 0) return; T.splice(i, 1); s.el.remove();
    if (cur === s) { cur = null; const A = T.filter(y => y.pid === s.pid), x = A.find(y => T.indexOf(y) >= i) || A[A.length - 1] || T[i] || T[i - 1]; if (x) activate(x, true); }
    if (!T.length) { H.classList.remove("bv-hide"); want = 0; solo = false; G = []; }
    render(); layout();
  };
  const close = (s) => { send(s, { t: "bye" }); s.gone = true; const w = s.ws; setTimeout(() => { try { w?.close(); } catch (e) {} }, 400); drop(s); };
  const open = window.n1bView = (pid, name, o = {}) => {
    build();
    if (!o.fresh && !o.target) { const s = T.filter(x => x.pid === pid).sort((a, b) => b.at - a.at)[0];
      if (s) { if (s.bad) connect(s, s.url); if (o.url) send(s, { t: "go", url: o.url }); activate(s); return s; } }
    const el = document.createElement("div"); el.className = "bv"; el.hidden = true;
    el.innerHTML = '<div class="bv-h"><div class="bv-hl" role="tablist" aria-label="Tab của hồ sơ này"></div><button type="button" class="bvb bv-more" data-bv="more" title="Tab khác" aria-label="Tab khác" hidden></button><button type="button" class="bvb" data-bv="new" title="Tab mới" aria-label="Tab mới">' + ic(I.plus, 14) + '</button><i></i><button type="button" class="bvb" data-bv="solo" title="Xem riêng hồ sơ này (F11)" aria-label="Xem riêng hồ sơ này">' + ic(I.max, 14) + '</button></div>' + ADDR + '<div class="bv-notes"></div><div class="bv-scr"><div class="bv-msg" role="status"><i class="spin"></i><span></span><div class="bvm-f" hidden></div></div></div>';
    const s = { k: ++n, pid, name, el, scr: el.querySelector(".bv-scr"), msg: el.querySelector(".bv-msg"), url: "", title: "", at: Date.now(), target: o.target || "", then: o.then };
    const same = T.map(x => x.pid).lastIndexOf(pid); T.splice(same < 0 ? T.length : same + 1, 0, s);      // tab cùng hồ sơ đứng cạnh nhau
    box.querySelector(".bv-body").append(el); connect(s, o.url); if (o.addr) s.wantAddr = true;
    if (same < 0) solo = false; if (slot === pid) slot = "";
    if (o.bg && cur) { layout(); render(); } else activate(s, o.bg);
    return s;
  };
  // dải thông báo app khác gửi tới hồ sơ này: nằm giữa thanh địa chỉ và trang, đẩy trang xuống chứ không đè lên
  const noticeBar = (s, rows) => {
    const h = s.el.querySelector(".bv-notes"), sig = JSON.stringify(rows); if (h.__s === sig) return; h.__s = sig;
    h.replaceChildren(...rows.map(r => { const d = document.createElement("div"), t = document.createElement("div"), f = document.createElement("div"); d.className = "bv-note " + r.level; d.setAttribute("role", r.level === "err" ? "alert" : "status"); t.className = "bvn-t"; f.className = "bvn-f";
      const add = (tag, v) => { if (v) { const e = document.createElement(tag); e.textContent = v; t.append(e); } }; add("small", r.app); add("b", r.text); add("p", r.detail);
      const tap = (id, b) => { b?.classList.add("busy"); fetch("/appview/" + s.pid + "/notice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, button: id, rev: r.rev }) }).then(x => x.json()).then(x => { if (!x.ok) toast("Thông báo này vừa đổi, xem lại rồi bấm"); }).catch(() => toast("Mất kết nối với app")).finally(() => setTimeout(() => b?.classList.remove("busy"), 600)); };
      r.buttons.forEach((b, i) => f.append(btn(b.label, "btn sm" + (i ? "" : " pri"), (e) => tap(b.id, e.currentTarget))));
      const x = btn("", "bvb", () => tap("close")); x.innerHTML = ic(I.x, 14); x.title = "Ẩn thông báo"; x.setAttribute("aria-label", "Ẩn thông báo"); f.append(x); d.append(t, f); return d; }));
    natSoon();
  };
  const connect = (s, url) => {
    try { s.ws?.close(); } catch (e) {}
    s.loading = false; pxShut(s); setMsg(s, "Đang mở " + s.name + "…"); setTimeout(listDraw);
    const ws = s.ws = new WebSocket("ws://" + location.host + "/appview/" + s.pid + "?target=" + s.target + (url ? "&url=" + encodeURIComponent(url) : "")); s.target = "";
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data); if (s.ws !== ws || s.gone) return;
      if (m.t === "state") { Object.assign(s, { url: m.url, title: m.title, back: m.back, fwd: m.fwd }); render(); if (s.then) { const u = s.then; s.then = ""; setTimeout(() => window.htmx.ajax("POST", u, { swap: "none" }), 300); } }
      else if (m.t === "loading") { s.loading = m.on; render(); if (!m.on) findRun(s); }
      else if (m.t === "native") { s.nat = m.on; s.sig = ""; render(); natSoon(); listDraw(); setTimeout(listLoad, 2500); }
      else if (m.t === "status") { setMsg(s, m.msg && "Đang mở " + s.name + "…"); natSoon(); }
      else if (m.t === "error") { s.nat = s.loading = false; setMsg(s, m.msg, true, m.px); render(); layout(); listLoad(); }
      else if (m.t === "newtab") open(s.pid, s.name, { target: m.tid, bg: m.bg || s !== active() });
      else if (m.t === "raise") { if (!T.some(x => x.pid === s.pid && x.at > s.at)) activate(s); else open(s.pid, s.name); }
      else if (m.t === "detached") { s.gone = true; ws.close(); drop(s); if (m.msg) toast(m.msg); }
      else if (m.t === "closed" || m.t === "ended") { s.gone = true; ws.close(); drop(s); }
      else if (m.t === "key") key(s, m.k);
      else if (m.t === "find") findCard(s, m);
      else if (m.t === "ask") askCard(s, m);
      else if (m.t === "dialog") dlgCard(s, m);
      else if (m.t === "dialog-at") { s.dlgAt = m; dlgPlace(s); }
      else if (m.t === "dl") dlGot(s, m);
      else if (m.t === "ctx") ctxMenu(s, m);
      else if (m.t === "zoom") { const q = document.querySelector("#bv-more .bv-z b"); if (q && s === cur) q.textContent = m.p + "%"; }
      else if (m.t === "front") { if (cur !== s && vis.includes(s)) { s.at = Date.now(); activate(s, true); } outside(s); }
      else if (m.t === "toast") toast(m.msg, m.ok);
      else if (m.t === "notice") noticeBar(s, m.rows);
    };
    ws.onclose = () => { if (s.ws !== ws || s.gone) return; s.nat = false; s.scr.querySelectorAll(".bv-card").forEach(x => x.remove()); if (!s.bad) setMsg(s, "Mất kết nối với hồ sơ này", true); render(); layout(); };
  };
  const takeFocus = (s) => send(s, { t: "focus" });

  // ---------- báo ô trang ở đâu ----------
  const holesOf = (s, r) => {
    const out = [], STEP = 24, bx = (e) => { const q = e.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; };
    for (let y = r.top + 4; y < r.bottom; y += STEP) for (let x = r.left + 4; x < r.right; x += STEP) {
      if (out.some(h => x >= h[0] && x < h[2] && y >= h[1] && y < h[3])) continue;
      const top = document.elementFromPoint(x, y); if (!top || s.el.contains(top) || top.contains(s.el)) continue;
      // khối nổi đang đè ở điểm này = khối ngoài cùng có vị trí riêng mà CHỨA điểm đó (ô chi tiết nằm trong thanh trạng thái, menu nằm
      // trong menu trái: khối cha không phủ tới đây, lấy khối cha thì khoét sai chỗ)
      let hit = null, any = top;
      for (let e = top; e && !e.contains(s.el); e = e.parentElement) {
        const q = bx(e); if (x < q[0] || x >= q[2] || y < q[1] || y >= q[3]) continue;
        any = e; if (e.matches('dialog') || /fixed|absolute/.test(getComputedStyle(e).position)) hit = e;
      }
      const q = bx(hit || any);
      // nền mờ / hộp hỏi lại phủ cả trang -> ẩn hẳn trang
      if (hit?.matches('dialog:modal') || (q[0] <= r.left && q[1] <= r.top && q[2] >= r.right && q[3] >= r.bottom)) return null;
      out.push(q); if (out.length > 20) return null;
    }
    // hộp dytool nằm trong chính ô trang (tìm trong trang, xin quyền, hộp nhắc)
    s.scr.querySelectorAll('.bv-card:not([hidden])').forEach(e => out.push(bx(e)));
    // thông báo nổi, nhãn tên mục: không nhận chuột nên elementFromPoint không thấy
    document.querySelectorAll('#toasts .toast').forEach(e => { const q = bx(e);
      if (e.checkVisibility?.({ visibilityProperty: true }) !== false && q[2] > r.left && q[0] < r.right && q[3] > r.top && q[1] < r.bottom) out.push(q); });
    const tp = document.querySelector('#side-tip:not([hidden])'); if (tp) { const q = bx(tp); if (q[2] > r.left && q[0] < r.right && q[3] > r.top && q[1] < r.bottom) out.push(q); }
    return out;
  };
  const natSync = () => {
    const a = shown() ? vis : [];
    T.forEach(s => {
      if (!s.nat) return;
      let m = { show: false };
      if (a.includes(s) && dg?.to !== s.el && s.msg.hidden && !document.hidden && s.scr.offsetParent && s.scr.checkVisibility?.({ visibilityProperty: true }) !== false) {
        const r = s.scr.getBoundingClientRect(), k = devicePixelRatio, hs = r.width > 40 ? holesOf(s, r) : null;
        if (hs) { const X = Math.round(r.left * k), Y = Math.round(r.top * k);
          m = { show: true, x: X, y: Y, w: Math.round(r.right * k) - X, h: Math.round(r.bottom * k) - Y,
            holes: hs.map(h => [Math.floor(h[0] * k) - X, Math.floor(h[1] * k) - Y, Math.ceil(h[2] * k) - X, Math.ceil(h[3] * k) - Y]) }; }
      }
      const sig = JSON.stringify(m); if (sig === s.sig) return;
      s.sig = sig; if (m.show && s.wantAddr) { m.addr = 1; s.wantAddr = false; }
      send(s, { t: 'rect', ...m });
    });
  };
  // soi khi có gì đổi (kéo vạch, mở menu, đổi tab, cửa sổ đổi cỡ) + 0,6 giây / lần phòng sót; không tab nào ghim thì không làm gì
  let natF = 0;
  const anyNat = () => T.some(s => s.nat);
  const natSoon = () => { if (natF || !anyNat()) return; natF = requestAnimationFrame(() => { natF = 0; natSync(); }); };
  ['resize', 'scroll', 'pointermove', 'pointerup', 'keyup', 'toggle', 'transitionend'].forEach(n =>
    addEventListener(n, (e) => { if (n !== 'pointermove' || e.buttons) natSoon(); }, { capture: true, passive: true }));
  new MutationObserver(natSoon).observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'open'] });
  setInterval(() => { if (anyNat() && !document.hidden) natSync(); }, 600);
  // bấm vào trang của trình duyệt thật: trang dytool không nhận được cú bấm, chỉ mất tiêu điểm -> đóng menu đang mở như bấm ra ngoài
  // chờ 1 nhịp: lúc máy chủ đưa con trỏ về dytool, Windows báo mất tiêu điểm rồi có lại ngay
  const outside = (s) => { if (Date.now() < stay) return; if (s === active() && s.nat) ['pointerdown', 'mousedown', 'click'].forEach(n => s.scr.dispatchEvent(new MouseEvent(n, { bubbles: true, cancelable: true }))); };
  addEventListener('blur', () => setTimeout(() => { const s = active(); if (s && !document.hasFocus()) outside(s); }, 60));

  // HỘP CỦA TRÌNH DUYỆT VẼ THEO APP (native_ui.py, người dùng 2026-12-15): hộp gốc vẫn mở phía sau, khung khoét chỗ của nó ra
  const svg = (d) => '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="' + d + '"/></svg>';
  const card = (s, cls, role) => { let e = s.scr.querySelector('.' + cls); if (e) return e;
    e = document.createElement('div'); e.className = 'bv-card ' + cls; e.setAttribute('role', role); e.hidden = true; s.scr.appendChild(e); return e; };
  const btn = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; b.addEventListener('click', fn); return b; };
  const line = (cls, txt) => { const p = document.createElement('p'); p.className = cls; p.textContent = txt; return p; };
  // tìm trong trang: app tự tìm (page_find.py), không mở thanh của nhân
  const findRun = (s, act) => { const e = s.scr.querySelector('.bv-find'); if (e && !e.hidden) send(s, { t: 'find', act: act || 'run', q: e.querySelector('input').value }); };
  const findShut = (s) => { const e = s.scr.querySelector('.bv-find'); if (!e || e.hidden) return; e.hidden = true; send(s, { t: 'find', act: 'close' }); natSoon(); takeFocus(s); };
  const findOpen = (s) => {
    if (P.find(y => y.id === s.pid)?.eng === "firefox") return send(s, { t: "ctx", act: "find" });      // thanh tìm của Firefox, ở đáy trang
    const e = card(s, 'bv-find', 'search');
    if (!e.firstChild) {
      e.setAttribute('aria-label', 'Tìm trong trang');
      e.innerHTML = '<input type="text" aria-label="Tìm trong trang" placeholder="Tìm trong trang" spellcheck="false" autocomplete="off"><span class="bvf-n" aria-live="polite"></span>';
      const inp = e.firstChild; let t = 0;
      inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => findRun(s), 90); });
      inp.addEventListener('keydown', (ev) => { if (ev.isComposing) return;
        if (ev.key === 'Enter' || ev.key === 'F3') { ev.preventDefault(); ev.stopPropagation(); clearTimeout(t); findRun(s, inp.value !== e.dataset.q ? 'run' : ev.shiftKey ? 'prev' : 'next'); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); findShut(s); } });
      [['prev', 'Kết quả trước', 'M3.5 10 8 5.5l4.5 4.5'], ['next', 'Kết quả sau', 'M3.5 6 8 10.5 12.5 6'], ['close', 'Đóng', 'M4 4l8 8M12 4l-8 8']].forEach(([act, n, d]) => {
        const b = btn('', 'bvb', () => { if (act === 'close') findShut(s); else { findRun(s, act); inp.focus(); } });
        b.innerHTML = svg(d); b.title = n; b.setAttribute('aria-label', n); b.dataset.find = act; if (act !== 'close') b.disabled = true; e.appendChild(b); });
    }
    e.hidden = false; natSoon(); const inp = e.firstChild; inp.focus(); inp.select(); if (inp.value) findRun(s);
  };
  const findCard = (s, m) => {
    const e = s.scr.querySelector('.bv-find'); if (!e || e.hidden) return;
    const v = e.firstChild.value, n = e.querySelector('.bvf-n'), none = !!v && !m.n; e.dataset.q = m.q;
    n.textContent = !v ? '' : none ? 'Không thấy' : m.i + '/' + m.n + (m.more ? '+' : ''); n.classList.toggle('no', none);
    e.querySelectorAll('[data-find=prev], [data-find=next]').forEach(b => { b.disabled = !m.n; });
  };
  // xin quyền + hộp chỉ có chữ và nút
  const askCard = (s, m) => {
    const e = card(s, 'bv-ask', 'alertdialog');
    if (!m.on) { if (+e.dataset.id === m.id) { e.hidden = true; natSoon(); } return; }
    const ans = (i) => () => { send(s, { t: 'ask', id: m.id, i }); e.hidden = true; natSoon(); takeFocus(s); };
    e.dataset.id = m.id; e.setAttribute('aria-label', m.title);
    const x = btn('', 'bvb bvc-x', ans(-1)); x.innerHTML = svg('M4 4l8 8M12 4l-8 8'); x.title = 'Để sau'; x.setAttribute('aria-label', 'Để sau');
    const f = document.createElement('div'); f.className = 'bvc-f';
    f.append(...m.btn.map((n, i) => btn(n, 'btn sm' + (i ? '' : ' pri'), ans(i))));
    e.replaceChildren(line('bvc-h', m.title), x, ...m.lines.map(l => line('bvc-m', l)), f);
    e.hidden = false; natSoon();
  };
  // alert / confirm / prompt / rời trang
  const dlgPlace = (s) => { const e = s.scr.querySelector('.bv-dlg'), r = s.dlgAt, k = devicePixelRatio; if (!e) return;
    const W = s.scr.clientWidth, w = r ? r.w / k : Math.min(482, W);
    Object.assign(e.style, { left: (r ? r.x / k : (W - w) / 2) + 'px', top: '0px', width: w + 'px', minHeight: r ? (r.y + r.h) / k + 'px' : '140px' });
    // Firefox vẽ hộp của nó ở giữa trang -> đặt thẻ của app che đúng chỗ đó
    if (P.find(y => y.id === s.pid)?.eng === 'firefox') { e.style.minHeight = '190px'; e.style.top = Math.max(0, (s.scr.clientHeight - e.offsetHeight) / 2) + 'px'; }
    natSoon(); };
  const dlgCard = (s, m) => {
    const e = card(s, 'bv-dlg', 'alertdialog');
    if (!m.on) { e.hidden = true; s.dlgAt = null; natSoon(); return; }
    const bu = m.kind === 'beforeunload', inp = m.kind === 'prompt' ? document.createElement('input') : null;
    const ans = (ok) => () => { send(s, { t: 'dialog', ok, text: inp ? inp.value : '' }); e.hidden = true; natSoon(); takeFocus(s); };
    const f = document.createElement('div'); f.className = 'bvc-f';
    f.append(btn(bu ? 'Rời trang' : m.kind === 'alert' ? 'Đã hiểu' : 'Đồng ý', 'btn sm pri', ans(true)));
    if (m.kind !== 'alert') f.append(btn(bu ? 'Ở lại' : 'Huỷ', 'btn sm', ans(false)));
    const h = bu ? 'Rời trang này?' : (m.host || 'Trang này') + (m.kind === 'prompt' ? ' hỏi' : ' nhắn');
    e.replaceChildren(line('bvc-h', h), line('bvc-m', bu ? 'Những gì bạn vừa sửa có thể chưa được lưu.' : m.msg), ...(inp ? [inp] : []), f);
    e.setAttribute('aria-label', h);
    if (inp) { inp.type = 'text'; inp.value = m.text; inp.setAttribute('aria-label', m.msg || h);
      inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') ans(true)(); else if (ev.key === 'Escape') { ev.stopPropagation(); ans(false)(); } }); }
    e.hidden = false; dlgPlace(s);
    if (inp) { send(s, { t: 'host' }); setTimeout(() => { inp.focus(); inp.select(); }, 150); } else if (!s.nat) f.firstChild.focus();
  };
  // MENU CHUỘT PHẢI (page_menu.py): menu gốc mở ra là bị giấu, máy chủ báo chỗ bấm là liên kết / ảnh / chữ / ô nhập
  const ctxShut = () => { const e = document.getElementById('bv-ctx'); if (!e) return false; e.remove(); natSoon(); return true; };
  const ctxMenu = (s, m) => {
    ctxShut(); if (active() !== s) return;
    const go = (act, url) => () => send(s, { t: 'ctx', act, url }), tab = (u) => () => open(s.pid, s.name, { url: u, fresh: true });
    const copy = (t) => () => navigator.clipboard?.writeText(t).then(() => toast('Đã chép', true)), web = /^https?:/i;
    const q = m.sel.replace(/\s+/g, ' ').trim(), L = [];
    if (m.link) { if (web.test(m.link)) L.push(['Mở ở tab mới', tab(m.link)]); L.push(['Chép địa chỉ liên kết', copy(m.link.replace(/^mailto:/i, ''))], null); }
    if (m.img) { const v = m.kind === 'video', n = v ? 'video' : 'ảnh';
      if (web.test(m.img)) L.push(['Mở ' + n + ' ở tab mới', tab(m.img)]);
      if (!v) L.push(['Lưu ảnh', go('img-save', m.img)], ['Chép ảnh', go('img-copy', m.img)]);
      if (web.test(m.img)) L.push(['Chép địa chỉ ' + n, copy(m.img)]); L.push(null); }
    if (m.edit) L.push(['Hoàn tác', go('undo'), 'Ctrl+Z'], null, ['Cắt', go('cut'), 'Ctrl+X', !m.sel], ['Chép', go('copy'), 'Ctrl+C', !m.sel], ['Dán', go('paste'), 'Ctrl+V'], ['Dán chữ thường', go('plain'), 'Ctrl+Shift+V'], ['Chọn tất cả', go('all'), 'Ctrl+A'], null);
    else if (q) L.push(['Chép', go('copy'), 'Ctrl+C']);
    if (q) L.push(['Tìm “' + (q.length > 24 ? q.slice(0, 24) + '…' : q) + '” trên Google', tab('https://www.google.com/search?q=' + encodeURIComponent(q.slice(0, 300)))], null);
    if (!m.link && !m.img && !m.edit && !q) L.push(['Quay lại', () => send(s, { t: 'back' }), 'Alt+←', !s.back], ['Tới', () => send(s, { t: 'fwd' }), 'Alt+→', !s.fwd], ['Tải lại', () => send(s, { t: 'reload' }), 'Ctrl+R'], null,
      ['Tìm trong trang', () => findOpen(s), 'Ctrl+F'], ['Chép địa chỉ trang', copy(m.page)], ['Lưu trang…', go('save'), 'Ctrl+S'], ['In…', go('print'), 'Ctrl+P'], null);
    L.push(['Menu đầy đủ', go('native')]);
    const e = document.createElement('div'); e.id = 'bv-ctx'; e.setAttribute('role', 'menu'); e.setAttribute('aria-label', 'Menu chuột phải');
    L.forEach(it => {
      if (!it) { const h = document.createElement('div'); h.className = 'dpm-sep'; h.setAttribute('role', 'separator'); e.append(h); return; }
      const b = btn(it[0], 'dpm-i', () => { ctxShut(); it[1](); if (document.activeElement === document.body) takeFocus(s); }); b.setAttribute('role', 'menuitem'); b.disabled = !!it[3];
      if (it[2]) { const k = document.createElement('kbd'); k.textContent = it[2]; b.append(k); }
      b.addEventListener('pointermove', () => b.focus({ preventScroll: true })); e.append(b); });
    e.addEventListener('contextmenu', (ev) => ev.preventDefault());
    document.body.append(e);
    const r = s.scr.getBoundingClientRect(), k = devicePixelRatio, x = r.left + m.x / k, y = r.top + m.y / k;
    e.style.left = Math.max(4, Math.min(x, innerWidth - e.offsetWidth - 4)) + 'px';
    e.style.top = Math.max(4, y + e.offsetHeight > innerHeight - 4 ? y - e.offsetHeight : y) + 'px';
    e.style.zIndex = String(61);
    e.tabIndex = -1; e.focus({ preventScroll: true }); natSoon();
  };
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#bv-ctx')) ctxShut(); }, true);
  document.addEventListener('keydown', (e) => {
    const m = document.getElementById('bv-ctx'); if (!m) return;
    const L = [...m.querySelectorAll('.dpm-i:not(:disabled)')], i = L.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') L[(i < 0 ? (e.key === 'ArrowDown' ? 0 : L.length - 1) : i + (e.key === 'ArrowDown' ? 1 : L.length - 1)) % L.length].focus();
    else if (e.key === 'Escape' || e.key === 'Tab') { ctxShut(); const s = active(); if (s) takeFocus(s); }
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  // TẢI XUỐNG: nút ở thanh địa chỉ + danh sách file của lần mở này
  const mb = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(1).replace('.', ',') + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' byte';
  const dlPop = () => document.getElementById('bv-dl');
  let dlT = 0;
  const dlBtn = (s) => {
    const b = s?.el.querySelector('.bv-dlb'); if (!b) return;
    const L = Object.values(s && DL[s.pid] || {}), run = L.filter(x => x.state === 'inProgress');
    b.hidden = !L.length; b.classList.toggle('run', !!run.length); b.setAttribute('aria-expanded', String(s === cur && !!dlPop() && !dlPop().hidden));
    const tot = run.reduce((a, x) => a + x.total, 0); b.style.setProperty('--p', tot ? run.reduce((a, x) => a + x.got, 0) / tot : 0);
    if (s === cur && b.hidden && dlPop()) dlPop().hidden = true;
  };
  const dlDraw = () => {
    const p = dlPop(), s = active(); if (!p || p.hidden || !s) return;
    const L = Object.values(DL[s.pid] || {}).reverse(), box = p.querySelector('.dld-l');
    L.forEach((x, i) => {
      let r = box.querySelector('[data-id="' + CSS.escape(x.id) + '"]');
      if (!r) { r = document.createElement('div'); r.className = 'dld-r'; r.dataset.id = x.id; r.innerHTML = '<div class="dld-n"></div><div class="dld-s"></div><div class="dld-b"><i></i></div><div class="dld-a"></div>'; }
      if (box.children[i] !== r) box.insertBefore(r, box.children[i] || null);
      const run = x.state === 'inProgress', ok = x.state === 'completed';
      r.querySelector('.dld-n').textContent = x.name; r.querySelector('.dld-n').title = x.path || x.name;
      r.querySelector('.dld-s').textContent = run ? (x.total ? mb(x.got) + ' / ' + mb(x.total) : mb(x.got)) : ok ? mb(x.total || x.got) : 'Đã dừng';
      r.querySelector('.dld-b').hidden = !run; r.querySelector('.dld-b i').style.transform = 'scaleX(' + (x.total ? x.got / x.total : 0) + ')';
      if (r.dataset.st !== x.state) { r.dataset.st = x.state; const go = (act) => () => send(active() || s, { t: 'dl', act, id: x.id });
        r.querySelector('.dld-a').replaceChildren(...(run ? [btn('Dừng', 'btn sm', go('cancel'))] : ok ? [btn('Mở', 'btn sm', go('open')), btn('Mở thư mục', 'btn sm', go('folder'))] : [])); }
    });
    [...box.children].forEach(r => { if (!L.some(x => x.id === r.dataset.id)) r.remove(); });
  };
  const dlShow = (on) => {
    let p = dlPop(); const b = cur?.el.querySelector('.bv-dlb');
    if (on && b && !b.hidden) {
      if (!p) { p = document.createElement('div'); p.id = 'bv-dl'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Tải xuống'); p.innerHTML = '<div class="dld-h">Tải xuống</div><div class="dld-l"></div>'; document.body.appendChild(p); }
      const r = b.getBoundingClientRect(); p.hidden = false; p.style.top = r.bottom + 4 + 'px'; p.style.right = Math.max(4, innerWidth - r.right) + 'px';
      p.style.zIndex = String(61); dlDraw();
    } else if (p) p.hidden = true;
    clearTimeout(dlT); dlBtn(cur); natSoon();
  };
  document.addEventListener('pointerdown', (e) => { if (dlPop() && !dlPop().hidden && !e.target.closest?.('#bv-dl, .bv-dlb')) dlShow(false); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlPop() && !dlPop().hidden) { e.stopPropagation(); dlShow(false); } }, true);
  const dlGot = (s, m) => {
    const L = DL[s.pid] = DL[s.pid] || {}, was = L[m.d.id]; L[m.d.id] = m.d;
    if (vis.includes(s)) dlBtn(s);
    if (active() !== s) return;
    if (m.old) return;
    if (!was || (was.state === 'inProgress' && m.d.state === 'completed')) dlShow(true);
    dlDraw();
    if (m.d.state !== 'inProgress') { clearTimeout(dlT); dlT = setTimeout(() => { if (dlPop() && !dlPop().matches(':hover')) dlShow(false); }, 5000); }
  };

  // ---------- phím tắt, nút, cập nhật từ máy chủ ----------
  const addrFocus = () => { const i = cur.el.querySelector(".bv-in"); i.focus(); i.select(); };
  const key = (s, k) => {
    const A = mine(s), m = /^tab(\d)$/.exec(k), i = A.indexOf(s);
    if (k === "new") { open(s.pid, s.name, { fresh: true, addr: true }); addrFocus(); return; }
    if (k === "addr") return addrFocus();
    if (k === "find") return findOpen(s);
    if (["back", "fwd", "reload"].includes(k)) return send(s, { t: k === "reload" && s.loading ? "stop" : k });
    if (k === "max") { solo = !solo; layout(); return render(); }
    if (k === "close") return close(s);
    const to = k === "next" ? A[(i + 1) % A.length] : k === "prev" ? A[(i + A.length - 1) % A.length] : k === "last" ? A[A.length - 1] : m ? A[+m[1] - 1] : null;
    if (to) { to.at = Date.now(); activate(to); }
  };
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("#bv .bv-t"), b = e.target.closest?.("#bv [data-bv]"); let s = cur;
    if (t) { const x = T.find(y => y.k === +t.dataset.k); if (e.target.closest(".cl")) close(x); else { x.at = Date.now(); activate(x); } return; }
    const cell = e.target.closest?.("#bv .bv"), cs = cell && T.find(y => y.el === cell);
    if (b?.dataset.bv === "solo") { cs.at = Date.now(); cur = cs; solo = true; layout(); render(); takeFocus(cs); return; }
    const infoWas = cs && cs !== s;           // ⓘ ở ô khác: đổi sang hồ sơ đó chứ không đóng
    if (cs && cs !== s) { cs.at = Date.now(); activate(cs); s = cs; }
    if (!b || !s) return; const a = b.dataset.bv; if (cs && a === "new") return key(cs, a);
    if (a === "dl") dlShow(!dlPop() || dlPop().hidden);
    else if (a === "more") moreOpen(b);
    else if (a === "menu") dots(s, b);
    else if (a === "grid") layMenu(b);
    else if (a === "pick") pick();
    else if (a === "info") infoShow(!(infoOn && !infoWas));
    else if (a === "prof") profMenu(b);
    else if (a === "out") window.htmx.ajax("POST", "/profiles/" + s.pid + "/place", { swap: "none", values: { to: "window" } });
    else key(s, a);
  });
  document.addEventListener("click", (e) => { const x = e.target.closest?.(".bvl-r"); if (!x) return;
    if (e.target.closest(".fv")) { const q = P.find(y => y.id === x.dataset.pid); if (q) { q.fav = !q.fav; listDraw(); } window.htmx.ajax("POST", "/profiles/" + x.dataset.pid + "/pin", { swap: "none" }).then(listLoad); return; }
    const id = x.dataset.pid, name = x.querySelector("b").textContent;
    if (e.target.closest(".cl")) { const A = T.filter(y => y.pid === id), run = A.some(y => y.nat) || P.find(y => y.id === id)?.run;
      A.filter(y => !y.nat).forEach(close); if (run) window.htmx.ajax("POST", "/profiles/" + id + "/close", { swap: "none" }).then(listLoad); else listDraw(); }      // chưa mở được thì chỉ đóng ô
    else if (e.target.closest(".pl")) play(id, name); else pickRow(id, name); });
  // nút mở ở danh sách. Hồ sơ đó đang sửa dở ở trang bên dưới thì hỏi trước, không lẳng lặng mở bằng cài đặt cũ
  const play = (pid, name, asked) => {
    if (!asked && location.pathname === "/profiles/" + pid && window.n1bDirty()) return window.n1bAsk("Lưu thay đổi của " + name + " trước khi mở?", "", "Lưu và mở", () => window.n1bSaveOpen(), { safe: true, alt: ["Mở bản đã lưu", () => play(pid, name, 1)] });
    const s = T.find(y => y.pid === pid && y.bad); if (s) { s.at = Date.now(); connect(s, s.url); activate(s); } else goTo(pid, name);
  };
  // sang trang khác của app (menu trái, hộp Tìm…): nhường chỗ cho trang đó
  const leave = () => { if (shown()) { H.classList.add("bv-hide"); layout(); } };
  const back = () => { if (cur && !shown()) { H.classList.remove("bv-hide"); layout(); render(); } };
  // khung nằm ngoài <body hx-boost>: liên kết trong bảng thông tin đi theo kiểu của app, không thì nạp lại cả app. Trang đó đang ở ngay bên dưới thì chỉ mở khung ra
  addEventListener("click", (e) => { const a = e.target.closest?.("#bv a[href^='/']"); if (!a || e.ctrlKey || a.getAttribute("href") !== location.pathname) return; e.preventDefault(); e.stopPropagation(); leave(); listDraw(); }, true);
  document.addEventListener("click", (e) => { const a = e.target.closest?.("#bv a[href^='/']"); if (!a || e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); visit(a.getAttribute("href")); leave(); }, true);
  // bấm lại mục của trang nằm dưới = về trang đó y nguyên (lọc, chỗ cuộn), không tải lại
  document.addEventListener("click", (e) => { const a = e.target.closest?.(".side a.nav-i"); if (!a || e.ctrlKey || e.shiftKey || !shown() || !a.classList.contains("on")) return; e.preventDefault(); e.stopPropagation(); leave(); listDraw(); }, true);
  // bấm tên nhóm (Đang mở, Chưa mở, nhóm riêng) = thu gọn / mở nhóm đó
  document.addEventListener("click", (e) => { const h = e.target.closest?.(".bvl-h")?.dataset.h; if (!h) return; if (!fold.delete(h)) fold.add(h); ls.set("pl-shut", [...fold].join("\n")); listDraw(); });
  document.addEventListener("htmx:afterSettle", () => { listDraw(); });
  document.addEventListener("click", (e) => { if (e.target.closest?.(".side a[href], .dock a[href]") && !e.ctrlKey) leave(); });
  let path = location.pathname;      // lọc / tìm trong cùng trang cũng ghi lịch sử: không phải sang trang khác
  document.addEventListener("htmx:pushedIntoHistory", () => { if (location.pathname !== path) (location.pathname === "/browser" ? back : leave)(); path = location.pathname; });
  addEventListener("popstate", () => { path = location.pathname; });
  // ---------- KÉO THẢ: tên hồ sơ sang ô khác = đổi chỗ; hồ sơ ở danh sách vào ô = mở ở đó; tab = đổi thứ tự ----------
  // dùng pointer + giữ chuột (không dùng kéo thả HTML5): con trỏ đi ngang qua cửa sổ trình duyệt thật, cửa sổ đó nuốt mất sự kiện
  const dgFrom = (e) => {
    const t = e.target.closest?.("#bv .bv-t"); if (t && !e.target.closest(".cl")) return { tab: T.find(y => y.k === +t.dataset.k) };
    const l = e.target.closest?.(".bvl-r"); if (l) return e.target.closest(".cl, .pl, .fv") ? null : { pid: l.dataset.pid, name: l.querySelector("b").textContent };
    const c = e.target.closest?.("#bv .bv-prof, #bv .bv:not(.r1) .bv-h > i"), s = c && vis.length > 1 && T.find(y => y.el.contains(c)); return s ? { pid: s.pid, name: s.name } : null;
  };
  const dgEnd = (ok) => {
    const d = dg; if (!d) return; dg = null; H.classList.remove("bv-drag"); d.ghost?.remove(); box?.querySelectorAll(".bv-dz").forEach(x => x.remove());
    if (d.on) { dgAt = Date.now(); try { box.releasePointerCapture(d.id); } catch (e) {}
      if (ok && d.pid && d.to) { const i = vis.findIndex(v => v.el === d.to); goTo(d.pid, d.name, i < 0 ? vis.length : i); }
      layout(); render(); listDraw(); }
  };
  let dgAt = 0;
  document.addEventListener("pointerdown", (e) => { if (e.button || !e.isPrimary || !box) return; const d = dgFrom(e); if (d && (d.tab || d.pid)) dg = { ...d, x: e.clientX, y: e.clientY, id: e.pointerId }; }, true);
  document.addEventListener("pointermove", (e) => {
    const d = dg; if (!d || e.pointerId !== d.id) return; if (!e.buttons) return dgEnd(false);
    if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      d.on = true; try { box.setPointerCapture(d.id); } catch (x) {} H.classList.add("bv-drag"); getSelection()?.removeAllRanges();
      if (d.pid) { d.ghost = document.createElement("div"); d.ghost.className = "bv-ghost"; d.ghost.textContent = d.name; H.append(d.ghost); } }
    if (d.tab) { const A = mine(d.tab).filter(x => !x.tab.hidden), i = A.indexOf(d.tab), over = A.findIndex(x => { const q = x.tab.getBoundingClientRect(), m = (q.left + q.right) / 2; return x !== d.tab && (A.indexOf(x) < i ? e.clientX < m : e.clientX > m && e.clientX < q.right + 40); });
      if (over >= 0) { const to = T.indexOf(A[over]); T.splice(T.indexOf(d.tab), 1); T.splice(to, 0, d.tab); render(); } return; }
    d.ghost.style.transform = "translate(" + (e.clientX + 12) + "px," + (e.clientY + 14) + "px)";
    const inList = e.clientX < sideW();
    const to = inList ? null : [...vis.map(v => v.el), box.querySelector(".bv-none")].find(x => { if (x.hidden) return false; const q = x.getBoundingClientRect(); return e.clientX >= q.left && e.clientX < q.right && e.clientY >= q.top && e.clientY < q.bottom; });
    const v = vis.find(x => x.el === to), T2 = v?.pid === d.pid ? null : to || null; if (T2 === d.to) return;
    d.to = T2; box.querySelectorAll(".bv-dz").forEach(x => x.remove());
    if (T2) { const z = document.createElement("div"), here = vis.some(x => x.pid === d.pid), full = vis.length >= Math.min(want || 6, cap(box.querySelector(".bv-body").clientWidth)); z.className = "bv-dz";
      z.textContent = !v ? "Mở " + d.name + " ở đây" : here ? "Đổi chỗ với " + v.name : full ? "Mở " + d.name + ", thay " + v.name : "Thêm " + d.name + " vào đây"; T2.append(z); }
    natSync();
  }, true);
  document.addEventListener("pointerup", (e) => { if (dg?.id === e.pointerId) dgEnd(true); }, true);
  ["pointercancel"].forEach(k => document.addEventListener(k, (e) => { if (dg?.on && dg.id === e.pointerId) dgEnd(false); }, true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && dg?.on) { e.preventDefault(); e.stopPropagation(); dgEnd(false); } }, true);
  document.addEventListener("click", (e) => { if (Date.now() - dgAt < 80) { e.preventDefault(); e.stopPropagation(); } }, true);      // cú nhả chuột sau khi kéo không phải cú bấm
  document.addEventListener("auxclick", (e) => { const t = e.target.closest?.("#bv .bv-t"); if (t && e.button === 1) { e.preventDefault(); close(T.find(y => y.k === +t.dataset.k)); } });
  document.addEventListener("submit", (e) => { if (!e.target.matches?.(".bv-form")) return; e.preventDefault(); e.stopPropagation(); const i = e.target.querySelector("input"), s = T.find(y => y.el.contains(i));
    if (s && i.value.trim()) { send(s, { t: "go", url: i.value.trim() }); i.blur(); takeFocus(s); } }, true);
  document.addEventListener("focusin", (e) => { if (e.target.matches?.(".bv-in")) e.target.select(); });
  document.addEventListener("keydown", (e) => {
    const s = T.find(y => y.el.contains(e.target)) || active(); if (!s || !shown() || !e.target.closest?.("#bv")) return;
    const c = e.ctrlKey && !e.altKey, k = e.key.toLowerCase();
    if (e.target.closest(".bv-tl, .bv-hl") && (k === "arrowleft" || k === "arrowright")) { e.preventDefault(); key(s, k === "arrowleft" ? "prev" : "next"); return; }
    const a = c && k === "tab" ? (e.shiftKey ? "prev" : "next") : c && (k === "t" || k === "n") ? "new" : c && k === "w" ? "close" : c && k === "l" ? "addr" : c && k === "f" ? "find" : c && /^[1-8]$/.test(k) ? "tab" + k
      : c && k === "9" ? "last" : k === "f11" ? "max" : k === "f5" || (c && k === "r") ? "reload" : e.altKey && k === "arrowleft" ? "back" : e.altKey && k === "arrowright" ? "fwd" : "";
    if (k === "escape" && e.target.matches(".bv-in")) { e.preventDefault(); e.stopPropagation(); e.target.blur(); addr(s); takeFocus(s); return; }
    if (a) { e.preventDefault(); e.stopPropagation(); key(s, a); }
  }, true);
  document.addEventListener("n1b-bv", (e) => { const v = e.detail.value || e.detail; const L = (Array.isArray(v) ? v : [v]).filter(x => x && x.id);

    L.forEach((x, i) => open(x.id, x.name, { bg: i > 0, then: x.then })); });
  addEventListener("resize", layout);
  new MutationObserver(() => { const w = sideW(); if (box && w !== box.__w) { box.__w = w; layout(); } }).observe(H, { attributes: true, attributeFilter: ["class"] });
  // giao diện vừa tải lại mà trình duyệt vẫn còn trong app -> gắn lại
  document.addEventListener("DOMContentLoaded", () => { if (onMain()) listLoad(); });
  // người dùng đang ở trang khác thì gắn ngầm: không đè trình duyệt lên trang họ đang xem
  addEventListener("pagehide", () => sessionStorage.setItem("n1b-bv", shown() ? "1" : ""));
  document.addEventListener("DOMContentLoaded", () => fetch("/appview").then(r => r.json()).then(L => { const o = (ls.get("bv-g") || "").split(","), n = (x) => (o.indexOf(x.id) + 1) || 99, away = location.pathname !== "/browser" && !sessionStorage.getItem("n1b-bv");
    if (away && L.length) H.classList.add("bv-hide"); L.sort((a, b) => n(a) - n(b)).forEach((x, i) => open(x.id, x.name, { bg: away || i > 0 })); }).catch(() => {}).finally(() => window.n1bWant()));
  // app khác nhờ đưa hồ sơ lên cho người dùng xem
  window.n1bWant = () => fetch("/appview/want", { method: "POST" }).then(r => r.json()).then(L => L.forEach(x => open(x.id, x.name))).catch(() => {});
})();
