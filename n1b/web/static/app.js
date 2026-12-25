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
  function toast(msg, err, undo, from) {
    var box = $("#toasts"); if (!box || !msg) return;
    var t = D.createElement("div"); t.className = "toast" + (err ? " err" : "");
    t.innerHTML = svg(err ? "M12 7v6M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" : "M5 12l5 5 9-10") + "<span></span>";
    t.children[1].textContent = msg; if (from) t.dataset.from = from;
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
  function upNote() { var n = $("#up-note"); if (n) { n.remove(); toast(n.dataset.msg, !!n.dataset.err); } }
  D.addEventListener("DOMContentLoaded", upNote); D.addEventListener("htmx:afterSettle", upNote);
  addEventListener("pagehide", function () { if (toast.last && Date.now() - toast.last.at < 900) sessionStorage.setItem("n1b-toast", JSON.stringify(toast.last)); });
  var val = function (e) { return e.detail && e.detail.value !== undefined ? e.detail.value : e.detail; };
  var undoNext = null;
  D.addEventListener("n1b-undo", function (e) { undoNext = val(e); });
  D.addEventListener("n1b-note", function (e) { var m = val(e); setTimeout(function () { toast(m, false, undoNext); undoNext = null; }); toast.last = { msg: m, at: Date.now() }; });
  D.addEventListener("n1b-err", function (e) { toast(val(e), true); });
  D.addEventListener("htmx:responseError", function (e) {
    var el = e.detail.elt; if (el && el.closest && el.closest("[hx-trigger*=every], [data-live]") && e.detail.requestConfig.verb === "get") return;
    var msg = (e.detail.xhr.responseText || "").slice(0, 300) || "Lỗi " + e.detail.xhr.status, at = el && el.closest && el.closest("form") && $("[data-err]", el.closest("form"));
    if (at) at.textContent = msg; else toast(msg, true, null, e.detail.requestConfig.path);
    if (el && el.id === "ba") baDraw();       // Tự sao lưu không lưu được: các ô trở về đúng như đang lưu
  });
  D.addEventListener("input", function (e) { var f = e.target.closest && e.target.closest("form"), at = f && $("[data-err]", f); if (at) at.textContent = ""; });
  // máy chủ bảo sang trang khác, hoặc vẽ lại trang này. Chờ 1 nhịp: form vừa lưu còn đang mang dấu "chưa lưu"
  function goTo(u) { if (u && u !== location.pathname + location.search) go(u); else htmx.ajax("GET", location.pathname + location.search, { target: "body" }); }
  window.n1bGo = goTo; D.addEventListener("n1b-go", function (e) { var u = val(e); setTimeout(function () { goTo(u); }); });
  D.addEventListener("htmx:sendError", function () { toast("Mất kết nối với app", true); });
  D.addEventListener("n1b-unsel", function () { S.clear(); sync(); });
  D.addEventListener("n1b-live", live);
  D.addEventListener("n1b-pane", function () { setTimeout(function () { loadPane(); }, 250); });

  /* ---------- nút đang chờ ---------- */
  D.addEventListener("htmx:beforeRequest", function (e) {
    var el = e.detail.elt, b = e.detail.requestConfig.triggeringEvent && e.detail.requestConfig.triggeringEvent.submitter || (el.matches && el.matches(".btn") ? el : null);
    if (b && b.classList && b.classList.contains("btn")) { e.detail.xhr.__b = b; b.__h = setTimeout(function () { b.classList.add("busy"); }, 140); }
  });
  D.addEventListener("htmx:afterRequest", function (e) { var b = e.detail.xhr && e.detail.xhr.__b; if (b) { clearTimeout(b.__h); b.classList.remove("busy"); }
    if (e.detail.successful) $$("#toasts [data-from]").forEach(function (t) { if (t.dataset.from === e.detail.requestConfig.path) t.remove(); }); });      // làm lại được rồi thì bỏ lời báo lỗi cũ

  /* ---------- hỏi lại trước việc khó quay lại ---------- */
  D.addEventListener("htmx:confirm", function (e) {
    // hx-confirm trên nút trong form: htmx chỉ đọc thuộc tính của form -> tự đọc ở nút vừa bấm
    var ev = e.detail.triggeringEvent, sb = ev && ev.submitter, own = sb && sb.getAttribute("hx-confirm");
    if (own && sb.__ok) { sb.__ok = false; return; }
    var q = own || e.detail.question; if (!q) return; e.preventDefault();
    q = q.replace("các hồ sơ đã chọn", ($$(".rowchk").length ? window.n1bSel.size : $$("tbody .chk:checked").length) + " hồ sơ đã chọn").replace(/các (proxy|tài khoản) đã chọn/, function (m, k) { return $$(".xchk:checked").length + " " + k + " đã chọn"; });
    var src = own ? sb : e.detail.elt, i = q.indexOf("? ");
    ask(i > 0 ? q.slice(0, i + 1) : q, i > 0 ? q.slice(i + 2) : "", src.dataset.ok || src.textContent.trim() || "Tiếp tục",
      function () { if (own) { sb.__ok = true; sb.click(); } else e.detail.issueRequest(true); }, { safe: !src.classList.contains("danger") });
  });
  // o.safe: nút chính màu thường (không phải việc mất dữ liệu); o.alt: [tên, việc] thêm một lựa chọn ở giữa
  function ask(h, t, name, fn, o) {
    o = o || {}; var d = $("#ask"), p = $("p", d), ok = $("[data-ok]", d), alt = $("[data-alt]", d);
    $("h2", d).textContent = h; p.textContent = t; p.parentNode.hidden = !t; ok.textContent = name; ok.classList.toggle("danger", !o.safe); ok.onclick = function () { d.close(); fn(); };
    alt.hidden = !o.alt; alt.textContent = o.alt ? o.alt[0] : ""; alt.onclick = function () { d.close(); o.alt[1](); };
    d.showModal(); (o.alt ? ok : $("[data-no]", d)).focus();
  }
  window.n1bAsk = ask;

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

  /* ---------- ảnh đại diện, màu ---------- */
  var look = window.n1bLook = function (pid) { var d = $("#dlg"); return htmx.ajax("GET", "/profiles/" + pid + "/look", { target: d, swap: "innerHTML" }).then(function () { if (!d.open && $(".look", d)) d.showModal(); }); };
  D.addEventListener("click", function (e) { var b = e.target.closest("[data-look]"); if (b) look(b.dataset.look); });
  D.addEventListener("n1b-look", function () { live(); });
  D.addEventListener("change", function (e) {
    var f = e.target.closest("[data-look-file]"), file = f && f.files[0]; if (!file) return; var pid = f.closest("[data-look-pid]").dataset.lookPid;
    // cắt vuông ở giữa, thu còn 96px ngay tại đây: máy chủ chỉ lưu ảnh nhỏ
    createImageBitmap(file).then(function (im) {
      var n = Math.min(im.width, im.height), c = D.createElement("canvas"); c.width = c.height = 96; var g = c.getContext("2d"); g.imageSmoothingQuality = "high";
      g.drawImage(im, (im.width - n) / 2, (im.height - n) / 2, n, n, 0, 0, 96, 96); return new Promise(function (ok) { c.toBlob(ok, "image/webp", .92); });
    }).then(function (b) { var fd = new FormData(); fd.append("file", b, "a.webp"); return fetch("/profiles/" + pid + "/avatar", { method: "POST", body: fd }); })
      .then(function (r) { return r.text().then(function (t) { if (!r.ok) throw t; var d = $("#dlg"); if ($("[data-look-pid]", d)) { d.innerHTML = t; htmx.process(d); } D.dispatchEvent(new CustomEvent("n1b-look")); }); })
      .catch(function (x) { f.value = ""; toast(typeof x === "string" ? x : "Không đọc được ảnh này", true); });
  });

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
      H.classList.add("pane-on"); shots(); otpDraw(); sync();
    }).catch(function () {});
  }
  // cột trái: thu còn biểu tượng (nhớ lại); cửa sổ hẹp thì tự thu, bấm vẫn mở được tới khi đổi cỡ
  var narrow = innerWidth <= 1100; addEventListener("resize", function () { var n = innerWidth <= 1100; if (n !== narrow) { narrow = n; H.classList.toggle("side-min", n || ls.get("side-min") === "1"); } });
  D.addEventListener("click", function (e) { if (!e.target.closest("[data-side-fold]")) return; var on = H.classList.toggle("side-min"); if (!narrow) ls.set("side-min", on ? "1" : "0"); });
  // cột trái thu gọn: rê chuột / Tab tới mục nào thì hiện tên mục đó ngay cạnh
  function tip(e) {
    var t = e && e.target.closest ? e.target.closest(".side [data-tip]") : null, el = D.getElementById("side-tip");
    if (t && (!H.classList.contains("side-min") || t.closest("details[open]"))) t = null;
    if (!t) { if (el) el.hidden = true; return; }
    if (!el) { el = D.createElement("div"); el.id = "side-tip"; el.setAttribute("aria-hidden", "true"); el.append(D.createElement("span"), D.createElement("small")); H.append(el); }
    el.firstChild.textContent = t.dataset.tip; el.lastChild.textContent = t.dataset.tipN || ""; el.lastChild.hidden = !t.dataset.tipN;
    var r = t.getBoundingClientRect(), s = t.closest(".side").getBoundingClientRect(); el.style.left = s.right + 6 + "px"; el.style.top = r.top + r.height / 2 - 15 + "px"; el.hidden = false;
  }
  D.addEventListener("pointerover", tip); var tabAt = 0; D.addEventListener("keydown", function (e) { if (e.key === "Tab") tabAt = Date.now(); }, true);
  D.addEventListener("focusin", function (e) { if (Date.now() - tabAt < 200) tip(e); }); D.addEventListener("focusout", function () { if (Date.now() - tabAt < 200) tip(); });
  D.addEventListener("pointerdown", function () { tabAt = 0; tip(); }, true); D.documentElement.addEventListener("pointerleave", function () { tip(); }); addEventListener("blur", function () { tip(); });
  D.addEventListener("n1b-show", function (e) { ls.set("pane", e.detail); H.classList.remove("bv-nopane"); if ($("#pane")) { loadPane(); sync(); } else go("/"); });
  function openPane(id) { H.classList.remove("bv-nopane"); ls.set("pane", id); loadPane(); sync(); }
  function closePane() { var r = $('[data-pid="' + ls.get("pane", "") + '"]'); ls.set("pane", ""); H.classList.remove("pane-on"); var b = $("#pane"); if (b) b.innerHTML = ""; sync(); if (r) r.focus({ preventScroll: true }); }
  var openRow = function (id) { post("/profiles/" + id + "/open"); };
  D.addEventListener("click", function (e) {
    if (e.target.closest("[data-pane-x]") && !e.target.closest("#bv")) { closePane(); return; }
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
    if (D.hidden || !$("[data-live]") || $("details.menu[open], dialog[open], [data-live] .htmx-request")) return;
    var a = $(".app"), el = D.activeElement; if (!a || (el && el.offsetParent && /INPUT|TEXTAREA|SELECT/.test(el.tagName) && !/checkbox|radio/.test(el.type) && el.closest("[data-live], #pane"))) return;
    fetch("/partials/rev").then(function (r) { return r.text(); }).then(function (v) {
      if (!v || v === a.dataset.rev) return; a.dataset.rev = v; live();
      fetch("/partials/errors").then(function (r) { return r.json(); }).then(function (o) { Object.keys(o).forEach(function (k) { toast(k + ": " + o[k], true); }); });
    }).catch(function () {});
  }
  setInterval(tick, 2000);
  // nút nằm trong bảng đang chờ trả lời: vẽ lại bảng lúc này là mất nút, mất luôn lời báo và việc bỏ chọn. Để lượt sau
  D.addEventListener("htmx:beforeSwap", function (e) { var z = e.detail.elt; if (z.matches && z.matches("[data-live]") && z.querySelector(".htmx-request")) { e.detail.shouldSwap = false; $(".app").dataset.rev = ""; } });
  D.addEventListener("n1b-note", function () { setTimeout(tick, 60); });   // vừa làm xong 1 việc -> cập nhật ngay

  /* ---------- bảng lệnh ---------- */
  var fold = function (s) { return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d"); };
  var cmd = { items: [], shown: [], i: 0 };
  function openCmd() {
    var d = $("#cmd"); if (!d || d.open) return; cmd.open = !!window.n1bPick; window.n1bPick = false;      // mở từ "Chọn hồ sơ": Enter = mở luôn
    $(".cmd-f b", d).textContent = cmd.open ? "Mở" : "Xem"; $(".cmd-s", d).hidden = cmd.open;
    var pages = $$(".side a.nav-i").map(function (a) { return { g: "Trang", t: a.dataset.tip, go: a.getAttribute("href"), fn: function () { a.click(); } }; });
    var acts = [["Tạo hồ sơ", "/profiles/new"], ["Tạo hồ sơ hàng loạt", "/profiles/new?bulk=1"], ["Nhập hồ sơ từ file", "/profiles/import"], ["Kho tài khoản", "/accounts"], ["Tạo quy trình", "/flows/new"], ["Tạo nhiệm vụ", "/tasks?edit=new"]]
      .map(function (x) { return { g: "Lệnh", t: x[0], go: x[1] }; });
    acts.push({ g: "Lệnh", t: "Đổi giao diện sáng / tối", fn: function () { theme(isDark() ? "light" : "dark"); } }, { g: "Lệnh", t: "Đổi mật độ bảng", fn: function () { density(H.dataset.density === "compact" ? "normal" : "compact"); } },
      { g: "Lệnh", t: "Kiểm tra tất cả proxy", fn: function () { post("/proxies/bulk", { act: "check_all" }); } }, { g: "Lệnh", t: "Phím tắt", go: "/settings?tab=keys" });
    cmd.items = acts.concat(pages); var q = $("input", d); q.value = ""; drawCmd(); d.showModal(); q.focus();
    fetch("/partials/palette").then(function (r) { return r.json(); }).then(function (rows) {
      cmd.items = rows.map(function (r) { return { g: "Hồ sơ", t: r.name, s: r.sub, acc: r.acc, id: r.id, run: r.run, av: r.av }; }).concat(acts, pages); drawCmd(); });
  }
  function drawCmd() {
    var d = $("#cmd"), q = fold($("input", d).value.trim()), ul = $("ul", d), g = "", words = q.split(/\s+/);
    var hit = cmd.items.filter(function (x) { var h = fold(x.t + " " + (x.s || "")), has = function (w) { return h.indexOf(w) >= 0; }; x.by = "";
      if (words.every(has)) return true; if (!x.acc) return false; var n = fold(x.acc), who = x.acc.split(", ").filter(function (u) { return words.some(function (w) { return fold(u).indexOf(w) >= 0; }); });
      x.by = who[0] || ""; return words.every(function (w) { return has(w) || n.indexOf(w) >= 0; }); });
    var pro = hit.filter(function (x) { return x.g === "Hồ sơ"; }).slice(0, q ? 30 : 6); cmd.shown = pro.concat(hit.filter(function (x) { return x.g !== "Hồ sơ"; })); cmd.i = 0;
    ul.innerHTML = cmd.shown.length ? "" : '<div class="none">Không tìm thấy</div>';
    cmd.shown.forEach(function (x, i) {
      if (x.g !== g) { g = x.g; var h = D.createElement("li"); h.className = "g"; h.setAttribute("role", "presentation"); h.textContent = g; ul.append(h); }
      var li = D.createElement("li"); li.setAttribute("role", "option"); li.id = "cmd-" + i; li.dataset.i = i;
      li.innerHTML = (x.id ? '<span class="pv">' + x.av + (x.run ? '<span class="dot run"></span>' : "") + "</span>" : "") + '<span class="tt"></span><small></small><span class="r">' + (x.id ? (x.run ? "Tới trình duyệt" : cmd.open ? "Mở" : "Xem") : "") + "</span>";
      $(".tt", li).textContent = x.t; $("small", li).textContent = x.by || x.s || ""; ul.append(li);
    }); mark();
  }
  function mark() { $$("#cmd li[role=option]").forEach(function (l) { var on = +l.dataset.i === cmd.i; l.setAttribute("aria-selected", on); if (on) l.scrollIntoView({ block: "nearest" }); }); $("#cmd input").setAttribute("aria-activedescendant", "cmd-" + cmd.i); }
  function runCmd(detail) {
    var x = cmd.shown[cmd.i]; if (!x) return; $("#cmd").close();
    if (x.fn) x.fn(); else if (x.go) go(x.go); else if (x.run) post("/profiles/" + x.id + "/focus"); else if (detail || cmd.open) post("/profiles/" + x.id + "/open"); else go("/profiles/" + x.id);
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
    if (mod && k.toLowerCase() === "s") { if ($("[data-save]")) { e.preventDefault(); save(false); } return; }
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
    var c = e.target.closest("[data-copy]"); if (c) navigator.clipboard.writeText(c.dataset.copy).then(function () { toast("Đã chép"); }, function () { toast("Không chép được", true); });
    if (e.target.closest("[data-reload]")) live();
  });
  addEventListener("pywebviewready", function () { H.classList.add("in-app"); });

  /* ---------- form hồ sơ: nhắc khi chưa lưu ---------- */
  var dirty = false;
  function setDirty(v) { dirty = v; H.classList.toggle("is-dirty", !!v); var m = $("[data-dirty]"); if (m) m.hidden = !v; }      // is-dirty: nút Mở thành Lưu và mở
  ["input", "change"].forEach(function (n) { D.addEventListener(n, function (e) { if (e.target.closest && e.target.closest("[data-guard]:not([data-guard=hand])") && !e.target.closest("#pinfo, .ed-pre")) setDirty(true); }); });
  window.n1bDirty = function (v) { if (v !== undefined) setDirty(v); return dirty; };
  D.addEventListener("htmx:afterRequest", function (e) { if (e.detail.successful && e.detail.elt.matches && e.detail.elt.matches("[data-guard]")) setDirty(false); });
  D.addEventListener("click", function (e) {
    var a = e.target.closest("a[href]"); if (!dirty || !$("[data-guard]") || !a || a.target === "_blank" || a.getAttribute("hx-boost") === "false") return;
    e.preventDefault(); e.stopImmediatePropagation();
    ask("Bỏ các thay đổi chưa lưu?", "", "Bỏ thay đổi", function () { setDirty(false); a.click(); if (!a.isConnected) go(a.getAttribute("href")); });
  }, true);

  /* ---------- Lưu và mở ---------- */
  // đi đúng đường của nút Lưu (cả câu hỏi khi đổi trình duyệt), chỉ gắn thêm and_open vào lần gửi đó. Không làm nút submit thứ hai:
  // nút submit đứng đầu trang sẽ thành nút mặc định của phím Enter, gõ tên rồi Enter là trình duyệt tự mở
  var andOpen = false;
  function save(open) { var b = $("[data-save]"); if (!b) return; andOpen = !!open; b.click(); }
  window.n1bSaveOpen = function () { save(true); };
  D.addEventListener("click", function (e) { if (e.isTrusted && e.target.closest("[data-save], #ask [data-no]")) andOpen = false; if (e.target.closest("[data-save-open]")) save(true); }, true);
  D.addEventListener("htmx:configRequest", function (e) { if (e.detail.elt.id !== "pform") return; if (andOpen) e.detail.parameters.and_open = "1"; andOpen = false; });

  /* ---------- chọn nhiều dòng: trang Proxy, Tài khoản ---------- */
  function xsync() {
    var root = document.getElementById("xtable"); if (!root) return;
    var on = root.querySelectorAll("input.xchk:checked"), bar = root.querySelector(".selbar"), tabs = root.querySelector(".tabs");
    root.querySelectorAll("input.xchk").forEach(function (b) { b.closest("tr").classList.toggle("sel", b.checked); });
    if (bar) { bar.hidden = !on.length; tabs.hidden = !!on.length; bar.querySelector(".cnt b").textContent = on.length;
      bar.querySelector("[name=ids]").value = Array.from(on).map(function (b) { return b.value; }).join(","); }
  }
  document.addEventListener("change", function (e) {
    if (e.target.id === "xall") document.querySelectorAll("input.xchk").forEach(function (b) { b.checked = e.target.checked; });
    if (e.target.matches("input.xchk, #xall")) xsync();
    if (e.target.name === "kind" && e.target.closest("#dlg-rot")) {
      var k = e.target.value; document.querySelectorAll("#dlg-rot [data-rk]").forEach(function (x) { x.hidden = x.dataset.rk !== (k === "api" ? "api" : "link"); });
      document.querySelector("#dlg-rot [data-rk=link] [name=change_url]").closest(".row").hidden = k === "auto";
    }
  });
  document.addEventListener("click", function (e) { if (e.target.closest("[data-xunsel]")) { document.querySelectorAll("input.xchk, #xall").forEach(function (b) { b.checked = false; }); xsync(); } });
  document.addEventListener("htmx:afterSettle", xsync);
  document.addEventListener("n1b-unsel", function () { document.querySelectorAll("input.xchk, #xall").forEach(function (b) { b.checked = false; }); xsync(); });

  /* ---------- hộp chọn thư mục / file của Windows ---------- */
  D.addEventListener("click", function (e) { var b = e.target.closest("[data-pickdir], [data-pickfile]"); if (!b) return; var dir = "pickdir" in b.dataset, i = $("#" + (dir ? b.dataset.pickdir : b.dataset.pickfile));
    fetch("/backup/pick", { method: "POST", body: new URLSearchParams({ kind: dir ? "dir" : "file", at: i.value }) }).then(function (r) { return r.text().then(function (t) { if (!r.ok) toast(t, true); else if (t && t !== i.value) { i.value = t; i.dispatchEvent(new Event("change", { bubbles: true })); } }); }); });

  /* ---------- Tự sao lưu: chưa có mật khẩu thì đặt trước rồi mới bật ---------- */
  function baDraw() { htmx.ajax("GET", "/settings?tab=backup", { target: "#ba-box", select: "#ba-box", swap: "outerHTML" }); }      // chỉ vẽ lại phần này: ô mật khẩu sao lưu tay, file khôi phục đang gõ còn nguyên
  D.addEventListener("n1b-ba", function () { baDraw(); });
  function baPw(on) { var d = $("#dlg-bapw"); $("form", d).reset(); $("[name=on]", d).value = on ? "1" : ""; $("[data-go]", d).textContent = on ? "Đặt mật khẩu và bật" : "Lưu mật khẩu"; $("[data-err]", d).textContent = ""; d.showModal(); }
  D.addEventListener("change", function (e) { var f = e.target.closest && e.target.closest("#ba"); if (!f || e.target.name !== "on" || !e.target.checked || f.dataset.pw) return; e.stopPropagation(); e.target.checked = false; baPw(true); }, true);
  D.addEventListener("click", function (e) { if (e.target.closest("[data-ba-pw]")) baPw(false); });
  // số ngoài khoảng thì đưa về khoảng cho phép: form tự lưu không có nút Lưu, để nguyên là số đó lặng lẽ không được lưu
  D.addEventListener("change", function (e) { var i = e.target, v; if (i.type !== "number" || !i.closest("#ba")) return; v = Math.round(i.valueAsNumber); i.value = i.defaultValue = isNaN(v) ? i.defaultValue : Math.max(+i.min, Math.min(+i.max, v)); }, true);

  /* ---------- hộp Gán proxy: vừa sửa danh sách thì khoá nút tới khi bảng xem trước khớp lại (nút mới do máy chủ trả) ---------- */
  D.addEventListener("input", function (e) { if (e.target.closest && e.target.closest(".px-dlg") && $("#px-go")) $("#px-go").disabled = true; });

  /* ---------- hộp có 2 nguồn proxy: hiện đúng phần đang chọn ---------- */
  D.addEventListener("change", function (e) { if (e.target.name !== "src" || e.target.type !== "radio") return; $$("[data-src]", e.target.closest("form")).forEach(function (x) { x.hidden = x.dataset.src !== e.target.value; });
    var i = $("[data-src=" + e.target.value + "] input[type=text], textarea[data-src=" + e.target.value + "]", e.target.closest("form")); if (i) i.focus(); });

  /* ---------- liên kết tải file: hỏi máy chủ trước, không được thì báo chứ không rời trang ---------- */
  D.addEventListener("click", function (e) { var a = e.target.closest("a[data-dl]"); if (!a) return; e.preventDefault();
    fetch(a.href, { headers: { "X-Check": "1" } }).then(function (r) { if (r.ok) location.href = a.href; else r.text().then(function (t) { toast(t, true); }); }).catch(function () { toast("Mất kết nối với app", true); }); });
  D.addEventListener("click", function (e) { var a = e.target.closest("[aria-disabled=true]"); if (a) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  /* ---------- tài khoản: form, mã 2FA đếm ngược ---------- */
  D.addEventListener("click", function (e) { var b = e.target.closest("[data-pflow]"); if (!b) return; var d = $("#dlg");
    htmx.ajax("GET", "/profiles/" + b.dataset.pflow + "/flows", { target: d, swap: "innerHTML" }).then(function () { if (!d.open && $("form", d)) d.showModal(); }); });
  D.addEventListener("click", function (e) { var b = e.target.closest("[data-acc]"); if (!b) return; var d = $("#dlg");
    htmx.ajax("GET", "/accounts/form?id=" + b.dataset.acc + "&profile=" + (b.dataset.accPid || ""), { target: d, swap: "innerHTML" }).then(function () { d.showModal(); }); });
  var otp = {}, otpBusy = false;
  function otpDraw() {
    if (D.hidden) return; var now = Date.now(), need = [];
    $$("[data-otp]").forEach(function (b) {
      var o = otp[b.dataset.otp]; if (!o || (o.till && o.till <= now)) { need.push(b.dataset.otp); if (!o) return; }
      if (!o.code) { $("b", b).textContent = "Lỗi khoá"; return; }
      var left = Math.max(0, Math.ceil((o.till - now) / 1000)); $("b", b).textContent = o.code.slice(0, 3) + " " + o.code.slice(3); $("small", b).textContent = left + " s"; b.classList.toggle("low", left <= 5);
    });
    if (!need.length || otpBusy) return; otpBusy = true;
    fetch("/accounts/codes", { method: "POST", body: new URLSearchParams({ ids: need.join(",") }) }).then(function (r) { return r.json(); }).then(function (d) {
      Object.keys(d).forEach(function (k) { otp[k] = d[k] ? { code: d[k].code, till: Date.now() + d[k].left * 1000 } : { till: Date.now() + 30000 }; }); otpBusy = false; if (Object.keys(d).length) otpDraw(); }).catch(function () { otpBusy = false; });
  }
  setInterval(otpDraw, 1000); D.addEventListener("n1b-otp", function () { otpDraw(); });

  /* ---------- mỗi lần có nội dung mới ---------- */
  function ready() { otpDraw(); if (!$("[data-guard]")) setDirty(false); if ($("#toasts > *")) lift(); sync(); prefs(); shots(); $$(".nav-i.on").forEach(function (a) { a.setAttribute("aria-current", "page"); }); }
  D.addEventListener("htmx:afterSettle", function (e) { ready(); if (e.detail.target === D.body && $("#pane")) loadPane(); });
  D.addEventListener("DOMContentLoaded", function () {
    ready(); if ($("#pane")) loadPane();
    var t = sessionStorage.getItem("n1b-toast"); if (t) { sessionStorage.removeItem("n1b-toast"); t = JSON.parse(t); toast(t.msg, t.err, t.undo); }
  });
})();
