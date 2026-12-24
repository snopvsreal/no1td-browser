/* no1tdBrowser — toàn bộ hành vi chung. Nạp 1 lần ở <head>; hx-boost thay <body> nên mọi sự kiện gắn vào document. */
(function () {
  "use strict";
  var D = document, H = D.documentElement;
  var $ = function (s, r) { return (r || D).querySelector(s); }, $$ = function (s, r) { return Array.from((r || D).querySelectorAll(s)); };
  var ls = { get: function (k, d) { var v = localStorage.getItem("n1b-" + k); return v === null ? d : v; }, set: function (k, v) { localStorage.setItem("n1b-" + k, v); } };
  var post = function (url, values) { return htmx.ajax("POST", url, { swap: "none", values: values || {} }); };
  var svg = function (d) { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var S = window.n1bSel = new Set();

  /* ---------- thông báo: xếp chồng, có Hoàn tác, sống qua chuyển trang ---------- */
  function toast(msg, err, undo) {
    var box = $("#toasts"); if (!box || !msg) return;
    var t = D.createElement("div"); t.className = "toast" + (err ? " err" : "");
    t.innerHTML = svg(err ? "M12 7v6M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" : "M5 12l5 5 9-10") + "<span></span>";
    t.children[1].textContent = msg;
    if (undo) { var u = D.createElement("button"); u.type = "button"; u.textContent = "Hoàn tác";
      u.onclick = function () { t.remove(); post("/trash/restore", { ids: undo, quiet: 1 }); }; t.append(u); }
    var x = D.createElement("button"); x.type = "button"; x.innerHTML = svg("M6 6l12 12M18 6 6 18"); x.setAttribute("aria-label", "Đóng thông báo");
    x.onclick = function () { t.remove(); }; t.append(x);
    while (box.children.length > 2) box.firstChild.remove();
    box.append(t); lift();
    toast.last = { msg: msg, err: err, undo: undo, at: Date.now() };
    var life = undo ? 9000 : err ? 9000 : 3500, h = setTimeout(done, life);
    function done() { t.remove(); }
    t.onmouseenter = function () { clearTimeout(h); }; t.onmouseleave = function () { h = setTimeout(done, 2000); };
  }
  /* hộp thoại nằm ở lớp trên cùng: đưa thông báo lên theo */
  function lift() { var b = $("#toasts"); if (b && b.showPopover) { try { if (b.matches(":popover-open")) b.hidePopover(); b.showPopover(); } catch (e) { /* cũ */ } } }
  window.n1bToast = toast;
  addEventListener("pagehide", function () { if (toast.last && Date.now() - toast.last.at < 900) sessionStorage.setItem("n1b-toast", JSON.stringify(toast.last)); });
  var val = function (e) { return e.detail && e.detail.value !== undefined ? e.detail.value : e.detail; };
  var undoNext = null;
  D.addEventListener("n1b-undo", function (e) { undoNext = val(e); });
  D.addEventListener("n1b-note", function (e) { var m = val(e); setTimeout(function () { toast(m, false, undoNext); undoNext = null; }); toast.last = { msg: m, at: Date.now() }; });
  D.addEventListener("n1b-err", function (e) { toast(val(e), true); });
  D.addEventListener("htmx:responseError", function (e) {
    var el = e.detail.elt; if (el && el.closest && el.closest("[hx-trigger*=every], [data-live]") && e.detail.requestConfig.verb === "get") return;
    toast((e.detail.xhr.responseText || "").slice(0, 300) || "Lỗi " + e.detail.xhr.status, true);
  });
  D.addEventListener("htmx:sendError", function () { toast("Mất kết nối với app", true); });
  D.addEventListener("n1b-unsel", function () { S.clear(); sync(); });
  D.addEventListener("n1b-live", live);
  D.addEventListener("n1b-pane", function () { setTimeout(function () { loadPane(); }, 250); });

  /* ---------- nút đang chờ ---------- */
  D.addEventListener("htmx:beforeRequest", function (e) {
    var el = e.detail.elt, b = e.detail.requestConfig.triggeringEvent && e.detail.requestConfig.triggeringEvent.submitter || (el.matches && el.matches(".btn") ? el : null);
    if (b && b.classList && b.classList.contains("btn")) { e.detail.xhr.__b = b; b.__h = setTimeout(function () { b.classList.add("busy"); }, 140); }
  });
  D.addEventListener("htmx:afterRequest", function (e) { var b = e.detail.xhr && e.detail.xhr.__b; if (b) { clearTimeout(b.__h); b.classList.remove("busy"); } });

  /* ---------- hỏi lại trước việc khó quay lại ---------- */
  D.addEventListener("htmx:confirm", function (e) {
    // hx-confirm trên nút trong form: htmx chỉ đọc thuộc tính của form -> tự đọc ở nút vừa bấm
    var ev = e.detail.triggeringEvent, sb = ev && ev.submitter, own = sb && sb.getAttribute("hx-confirm");
    if (own && sb.__ok) { sb.__ok = false; return; }
    var q = own || e.detail.question; if (!q) return; e.preventDefault();
    q = q.replace("các hồ sơ đã chọn", ($$(".rowchk").length ? window.n1bSel.size : $$("tbody .chk:checked").length) + " hồ sơ đã chọn").replace("các proxy đã chọn", $$(".xchk:checked").length + " proxy đã chọn");
    var d = $("#ask"), src = own ? sb : e.detail.elt, i = q.indexOf("? ");
    $("h2", d).textContent = i > 0 ? q.slice(0, i + 1) : q; var p = $("p", d); p.textContent = i > 0 ? q.slice(i + 2) : ""; p.parentNode.hidden = i < 0;
    var ok = $("[data-ok]", d); ok.textContent = src.dataset.ok || src.textContent.trim() || "Tiếp tục"; ok.classList.toggle("danger", src.classList.contains("danger"));
    ok.onclick = function () { d.close(); if (own) { sb.__ok = true; sb.click(); } else e.detail.issueRequest(true); };
    d.showModal(); $("[data-no]", d).focus();
  });

  /* ---------- menu nổi ---------- */
  function place(d, at) {
    var p = $(".pop", d), r = at || $("summary", d).getBoundingClientRect(); p.style.left = "-9999px"; p.style.top = "0";
    requestAnimationFrame(function () {
      var w = p.offsetWidth, h = p.offsetHeight, x = at || d.dataset.align === "left" ? r.left : r.right - w, y = r.bottom + 4;
      if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 4);
      p.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px"; p.style.top = y + "px";
    });
  }
  D.addEventListener("toggle", function (e) {
    var d = e.target; if (!d.matches || !d.matches("details.menu")) return;
    if (!d.open) { d.__at = null; return; }
    $$("details.menu[open]").forEach(function (o) { if (o !== d) o.open = false; }); place(d, d.__at);
  }, true);
  D.addEventListener("click", function (e) {
    $$("details.menu[open]").forEach(function (d) { if (!d.contains(e.target) || e.target.closest(".pop > button, .pop > a, [data-shut]")) d.open = false; });
  });
  D.addEventListener("contextmenu", function (e) {
    var r = e.target.closest("[data-pid]"); if (!r || e.target.closest("input, textarea")) return;
    var d = $("details.menu", r); if (!d) return; e.preventDefault();
    d.__at = { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY - 4 }; if (d.open) place(d, d.__at); else d.open = true;
  });

  /* ---------- chọn nhiều hồ sơ ---------- */
  function sync() {
    var root = $("#ptable"); if (!root) return;
    var boxes = $$("input.rowchk", root), all = $("#chkall", root), bar = $(".selbar", root), tabs = $(".tabs", root), cur = ls.get("pane", "");
    boxes.forEach(function (b) { b.checked = S.has(b.value); var r = b.closest("[data-pid]"); r.classList.toggle("sel", b.checked);
      r.classList.toggle("open", H.classList.contains("pane-on") && r.dataset.pid === cur); });
    if (bar) { bar.hidden = !S.size; tabs.hidden = !!S.size; $(".cnt b", bar).textContent = S.size; }
    if (all) { var on = boxes.filter(function (b) { return b.checked; }).length; all.checked = on && on === boxes.length; all.indeterminate = on > 0 && on < boxes.length; }
    $$("input[name=ids]", root).forEach(function (h) { h.value = Array.from(S).join(","); });
  }
  var last = null;
  D.addEventListener("click", function (e) {
    var b = e.target.closest("input.rowchk");
    if (b) {
      if (e.shiftKey && last) { var bx = $$("input.rowchk"), v = bx.map(function (x) { return x.value; }), i = v.indexOf(last), j = v.indexOf(b.value);
        if (i >= 0) bx.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(function (x) { b.checked ? S.add(x.value) : S.delete(x.value); }); }
      b.checked ? S.add(b.value) : S.delete(b.value); last = b.value; sync(); return;
    }
    if (e.target.id === "chkall") { $$("input.rowchk").forEach(function (x) { e.target.checked ? S.add(x.value) : S.delete(x.value); }); sync(); return; }
    if (e.target.closest("[data-unsel]")) { S.clear(); sync(); }
  });
  window.n1bDlg = function (url) {
    var d = $("#dlg"); htmx.ajax("GET", url + "?ids=" + Array.from(S).join(","), { target: d, swap: "innerHTML" }).then(function () { d.showModal(); });
  };

  /* ---------- khung chi tiết ---------- */
  function loadPane() {
    var box = $("#pane"); if (!box) return;
    if (localStorage.getItem("n1b-pane") === null && innerWidth >= 1500 && $("tr[data-pid]")) ls.set("pane", $("tr[data-pid]").dataset.pid);   // lần đầu, cửa sổ rộng
    var id = ls.get("pane", "");
    if (!id) { H.classList.remove("pane-on"); box.innerHTML = ""; return; }
    fetch("/profiles/" + id + "/pane").then(function (r) { return r.ok ? r.text() : null; }).then(function (t) {
      if (ls.get("pane", "") !== id || !$("#pane")) return;
      if (t === null) { closePane(); return; }
      if (box.contains(D.activeElement) && /INPUT|TEXTAREA|SELECT/.test(D.activeElement.tagName) && box.dataset.id === id) return;
      var y = box.dataset.id === id && $(".pane-b", box) ? $(".pane-b", box).scrollTop : 0;
      box.innerHTML = t; box.dataset.id = id; htmx.process(box); if ($(".pane-b", box)) $(".pane-b", box).scrollTop = y;
      H.classList.add("pane-on"); shots(); sync();
    }).catch(function () {});
  }
  function openPane(id) { ls.set("pane", id); loadPane(); sync(); }
  function closePane() { var r = $('[data-pid="' + ls.get("pane", "") + '"]'); ls.set("pane", ""); H.classList.remove("pane-on"); var b = $("#pane"); if (b) b.innerHTML = ""; sync(); if (r) r.focus({ preventScroll: true }); }
  var openRow = function (id) { post("/profiles/" + id + "/open"); };
  D.addEventListener("click", function (e) {
    if (e.target.closest("[data-pane-x]")) { closePane(); return; }
    var r = e.target.closest("#ptable [data-pid]"); if (!r || e.target.closest("button, a, input, summary, .pop, label")) return;
    if (ls.get("pane", "") === r.dataset.pid && H.classList.contains("pane-on")) return; openPane(r.dataset.pid);
  });
  D.addEventListener("dblclick", function (e) {
    var r = e.target.closest("#ptable [data-pid]"); if (!r || e.target.closest("button, a, input, summary, .pop, label")) return;
    r.classList.contains("run") ? post("/profiles/" + r.dataset.pid + "/focus") : openRow(r.dataset.pid);
  });

  /* ---------- ảnh cửa sổ thật ---------- */
  function shots() {
    if (D.hidden) return;
    $$("img[data-shot]").forEach(function (im) {
      var b = im.getBoundingClientRect(); if (!b.width || b.bottom < 0 || b.top > innerHeight || im.__busy) return;
      im.__busy = true;
      fetch(im.dataset.shot).then(function (r) { return r.status === 200 ? r.blob() : null; }).then(function (bl) {
        im.__busy = false; if (!bl || !im.isConnected) return; var u = URL.createObjectURL(bl), old = im.__u;
        im.onload = function () { im.classList.add("ok"); if (old) URL.revokeObjectURL(old); }; im.__u = u; im.src = u;
      }).catch(function () { im.__busy = false; });
    });
  }
  setInterval(shots, 15000);

  /* ---------- tự làm mới khi dữ liệu đổi ---------- */
  function live() { $$("[data-live]").forEach(function (z) { htmx.trigger(z, "live"); }); if ($("#pane") && ls.get("pane", "")) loadPane(); }
  window.n1bLive = live;
  function tick() {
    if (D.hidden || !$("[data-live]") || $("details.menu[open], dialog[open]")) return;
    var a = $(".app"), el = D.activeElement; if (!a || (el && el.offsetParent && /INPUT|TEXTAREA|SELECT/.test(el.tagName) && !/checkbox|radio/.test(el.type) && el.closest("[data-live], #pane"))) return;
    fetch("/partials/rev").then(function (r) { return r.text(); }).then(function (v) {
      if (!v || v === a.dataset.rev) return; a.dataset.rev = v; live();
      fetch("/partials/errors").then(function (r) { return r.json(); }).then(function (o) { Object.keys(o).forEach(function (k) { toast(k + ": " + o[k], true); }); });
    }).catch(function () {});
  }
  setInterval(tick, 2000);
  D.addEventListener("n1b-note", function () { setTimeout(tick, 60); });   // vừa làm xong 1 việc -> cập nhật ngay

  /* ---------- bảng lệnh ---------- */
  var fold = function (s) { return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d"); };
  var cmd = { items: [], shown: [], i: 0 };
  function openCmd() {
    var d = $("#cmd"); if (!d || d.open) return;
    var pages = $$(".side .nav-i").map(function (a) { return { g: "Trang", t: a.title, go: a.getAttribute("href") }; });
    var acts = [["Tạo hồ sơ", "/profiles/new"], ["Tạo hồ sơ hàng loạt", "/profiles/new?bulk=1"], ["Nhập hồ sơ từ file", "/profiles/import"], ["Tạo quy trình", "/flows/new"], ["Tạo nhiệm vụ", "/tasks?edit=new"]]
      .map(function (x) { return { g: "Lệnh", t: x[0], go: x[1] }; });
    acts.push({ g: "Lệnh", t: "Đổi giao diện sáng / tối", fn: function () { theme(isDark() ? "light" : "dark"); } }, { g: "Lệnh", t: "Đổi mật độ bảng", fn: function () { density(H.dataset.density === "compact" ? "normal" : "compact"); } },
      { g: "Lệnh", t: "Kiểm tra tất cả proxy", fn: function () { post("/proxies/bulk", { act: "check_all" }); } }, { g: "Lệnh", t: "Phím tắt", go: "/settings?tab=keys" });
    cmd.items = acts.concat(pages); var q = $("input", d); q.value = ""; drawCmd(); d.showModal(); q.focus();
    fetch("/partials/palette").then(function (r) { return r.json(); }).then(function (rows) {
      cmd.items = rows.map(function (r) { return { g: "Hồ sơ", t: r.name, s: r.sub, id: r.id, run: r.run }; }).concat(acts, pages); drawCmd(); });
  }
  function drawCmd() {
    var d = $("#cmd"), q = fold($("input", d).value.trim()), ul = $("ul", d), g = "", words = q.split(/\s+/);
    var hit = cmd.items.filter(function (x) { var h = fold(x.t + " " + (x.s || "")); return words.every(function (w) { return h.indexOf(w) >= 0; }); });
    var pro = hit.filter(function (x) { return x.g === "Hồ sơ"; }).slice(0, q ? 30 : 6); cmd.shown = pro.concat(hit.filter(function (x) { return x.g !== "Hồ sơ"; })); cmd.i = 0;
    ul.innerHTML = cmd.shown.length ? "" : '<div class="none">Không tìm thấy</div>';
    cmd.shown.forEach(function (x, i) {
      if (x.g !== g) { g = x.g; var h = D.createElement("li"); h.className = "g"; h.setAttribute("role", "presentation"); h.textContent = g; ul.append(h); }
      var li = D.createElement("li"); li.setAttribute("role", "option"); li.id = "cmd-" + i; li.dataset.i = i;
      li.innerHTML = (x.id ? '<span class="dot' + (x.run ? " run" : "") + '"></span>' : "") + '<span class="tt"></span><small></small><span class="r">' + (x.id ? (x.run ? "Tới cửa sổ" : "Mở") : "") + "</span>";
      $(".tt", li).textContent = x.t; $("small", li).textContent = x.s || ""; ul.append(li);
    }); mark();
  }
  function mark() { $$("#cmd li[role=option]").forEach(function (l) { var on = +l.dataset.i === cmd.i; l.setAttribute("aria-selected", on); if (on) l.scrollIntoView({ block: "nearest" }); }); $("#cmd input").setAttribute("aria-activedescendant", "cmd-" + cmd.i); }
  function runCmd(detail) {
    var x = cmd.shown[cmd.i]; if (!x) return; $("#cmd").close();
    if (x.fn) x.fn(); else if (x.go) go(x.go); else if (detail) { ls.set("pane", x.id); $("#ptable") ? openPane(x.id) : go("/"); } else post("/profiles/" + x.id + (x.run ? "/focus" : "/open"));
  }
  function go(u) { var a = D.createElement("a"); a.href = u; D.body.append(a); htmx.process(a); a.click(); a.remove(); }
  D.addEventListener("input", function (e) { if (e.target.closest("#cmd")) drawCmd(); });
  D.addEventListener("click", function (e) {
    if (e.target.closest("[data-cmd]")) openCmd();
    var li = e.target.closest("#cmd li[role=option]"); if (li) { cmd.i = +li.dataset.i; runCmd(); }
    if (e.target.tagName === "DIALOG" && e.target.open) { var r = e.target.getBoundingClientRect(); if ((e.clientX || e.clientY) && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) e.target.close(); }
    var x = e.target.closest("[data-close]"); if (x) x.closest("dialog").close();
  });

  /* ---------- phím ---------- */
  D.addEventListener("keydown", function (e) {
    var k = e.key, el = D.activeElement, typing = el && /INPUT|TEXTAREA|SELECT/.test(el.tagName) && !/checkbox|radio/.test(el.type), mod = e.ctrlKey || e.metaKey;
    if (mod && k.toLowerCase() === "k") { e.preventDefault(); openCmd(); return; }
    if (mod && k.toLowerCase() === "s") { var sv = $("[data-save]"); if (sv) { e.preventDefault(); sv.click(); } return; }
    if ($("#cmd") && $("#cmd").open) {
      if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); var n = cmd.shown.length; if (n) { cmd.i = (cmd.i + (k === "ArrowDown" ? 1 : n - 1)) % n; mark(); } }
      if (k === "Enter") { e.preventDefault(); runCmd(e.shiftKey); } return;
    }
    if ($("dialog[open]")) return;
    if (k === "Escape") {
      var m = $("details.menu[open]"); if (m) { m.open = false; $("summary", m).focus(); return; }
      if (typing) { el.blur(); return; } if (S.size) { S.clear(); sync(); return; } if (H.classList.contains("pane-on")) closePane(); return;
    }
    if (typing || mod || e.altKey) return;
    if (k === "/") { var s = $("[data-search]"); if (s) { e.preventDefault(); s.focus(); s.select(); } return; }
    if (k === "?") { go("/settings?tab=keys"); return; }
    if (k.toLowerCase() === "n" && $("#ptable")) { go("/profiles/new"); return; }
    var row = el && el.closest && el.closest("#ptable [data-pid]"), rows = $$("#ptable [data-pid]");
    if ((k === "ArrowDown" || k === "ArrowUp") && rows.length && (!el || el === D.body || (row && el === row))) {
      e.preventDefault(); var i = rows.indexOf(row), nx = rows[row ? Math.max(0, Math.min(rows.length - 1, i + (k === "ArrowDown" ? 1 : -1))) : 0];
      nx.focus(); nx.scrollIntoView({ block: "nearest" }); if (H.classList.contains("pane-on")) { ls.set("pane", nx.dataset.pid); clearTimeout(loadPane.h); loadPane.h = setTimeout(loadPane, 120); sync(); }
    }
    if (row && el === row) {
      if (k === "Enter") { e.preventDefault(); row.classList.contains("run") ? post("/profiles/" + row.dataset.pid + "/focus") : openRow(row.dataset.pid); }
      if (k === "i") openPane(row.dataset.pid);
      if (k === " ") { e.preventDefault(); $("input.rowchk", row).click(); row.focus(); }
    }
  });

  /* ---------- giao diện: màu, mật độ, cột, menu ---------- */
  var isDark = function () { return H.dataset.theme ? H.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };
  function theme(v) { if (v === "auto") { localStorage.removeItem("n1b-theme"); delete H.dataset.theme; } else { ls.set("theme", v); H.dataset.theme = v; } }
  function density(v) { ls.set("density", v); H.dataset.density = v; prefs(); }
  function prefs() {
    $$("[name=theme]").forEach(function (r) { r.checked = r.value === ls.get("theme", "auto"); });
    $$("[name=density]").forEach(function (r) { r.checked = r.value === ls.get("density", "normal"); });
    var hid = (H.dataset.hide || "").split(" "); $$("[data-col]").forEach(function (c) { c.checked = hid.indexOf(c.dataset.col) < 0; });
  }
  D.addEventListener("change", function (e) {
    var t = e.target; if (t.name === "theme") theme(t.value); if (t.name === "density") density(t.value);
    if (t.dataset && t.dataset.col) { var h = (H.dataset.hide || "").split(" ").filter(function (x) { return x && x !== t.dataset.col; }); if (!t.checked) h.push(t.dataset.col); H.dataset.hide = h.join(" "); ls.set("hide", h.join(" ")); }
  });
  D.addEventListener("click", function (e) {
    var b = e.target.closest("[data-win]"); if (b && window.pywebview) window.pywebview.api.win(b.dataset.win);
    if (e.target.closest("[data-side-fold]")) ls.set("side-min", H.classList.toggle("side-min") ? "1" : "0");
    var c = e.target.closest("[data-copy]"); if (c) navigator.clipboard.writeText(c.dataset.copy).then(function () { toast("Đã chép"); }, function () { toast("Không chép được", true); });
    if (e.target.closest("[data-reload]")) live();
  });
  addEventListener("pywebviewready", function () { H.classList.add("in-app"); });

  /* ---------- form hồ sơ: nhắc khi chưa lưu ---------- */
  var dirty = false;
  function setDirty(v) { dirty = v; var m = $("[data-dirty]"); if (m) m.hidden = !v; }
  D.addEventListener("input", function (e) { if (e.target.closest("[data-guard]")) setDirty(true); });
  D.addEventListener("htmx:afterRequest", function (e) { if (e.detail.successful && e.detail.elt.matches && e.detail.elt.matches("[data-guard]")) setDirty(false); });
  D.addEventListener("click", function (e) {
    var a = e.target.closest("a[href]"); if (!dirty || !$("[data-guard]") || !a || a.closest("[data-guard] .ed-tabs") || a.target === "_blank" || a.getAttribute("hx-boost") === "false") return;
    e.preventDefault(); e.stopImmediatePropagation(); var d = $("#ask"); $("h2", d).textContent = "Bỏ các thay đổi chưa lưu?"; $("p", d).parentNode.hidden = true;
    var ok = $("[data-ok]", d); ok.textContent = "Bỏ thay đổi"; ok.classList.add("danger"); ok.onclick = function () { setDirty(false); d.close(); a.click(); if (!a.isConnected) go(a.getAttribute("href")); }; d.showModal(); $("[data-no]", d).focus();
  }, true);

  /* ---------- mỗi lần có nội dung mới ---------- */
  function ready() { if (!$("[data-guard]")) dirty = false; sync(); prefs(); shots(); $$(".nav-i.on").forEach(function (a) { a.setAttribute("aria-current", "page"); }); }
  D.addEventListener("htmx:afterSettle", function (e) { ready(); if (e.detail.target === D.body && $("#pane")) loadPane(); });
  D.addEventListener("DOMContentLoaded", function () {
    ready(); if ($("#pane")) loadPane();
    var t = sessionStorage.getItem("n1b-toast"); if (t) { sessionStorage.removeItem("n1b-toast"); t = JSON.parse(t); toast(t.msg, t.err, t.undo); }
  });
})();
