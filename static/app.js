var ROOT = new URL("..", document.currentScript ? document.currentScript.src : location.href).href; /* demo: site root */
/* mode40 Home: the only script. Theme toggle, mobile sheet, copy buttons, command palette.
   Everything works without it: the palette trigger is a link to /search, the sheet opens with :target. */
(function () {
  "use strict";
  var root = document.documentElement;
  var isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  document.querySelectorAll("[data-mod]").forEach(function (k) { k.textContent = isMac ? "⌘K" : "Ctrl K"; });

  /* ---------- theme ---------- */
  function effectiveTheme() {
    return root.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  }
  function syncThemeButton() {
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      b.hidden = false;
      b.setAttribute("aria-label", effectiveTheme() === "dark" ? "Switch to light theme" : "Switch to dark theme");
    });
  }
  function toggleTheme() {
    var next = effectiveTheme() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("home-theme", next); } catch (e) { /* private mode: still switches */ }
    syncThemeButton();
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-theme-toggle]")) toggleTheme();
  });
  syncThemeButton();

  /* ---------- mobile sheet ---------- */
  var sheet = document.getElementById("sidebar");
  function openSheet() { sheet.classList.add("is-open"); var f = sheet.querySelector(".nav-item"); if (f) f.focus(); }
  function closeSheet() {
    sheet.classList.remove("is-open");
    if (location.hash === "#sidebar") history.replaceState(null, "", location.pathname + location.search);
  }
  document.addEventListener("click", function (e) {
    if (!sheet) return;
    if (e.target.closest("[data-sheet-open]")) { e.preventDefault(); openSheet(); }
    else if (e.target.closest("[data-sheet-close]")) { e.preventDefault(); closeSheet(); }
  });

  /* ---------- copy buttons: <button data-copy="text" hidden>, shown only when the clipboard works ---------- */
  if (navigator.clipboard) document.querySelectorAll("[data-copy]").forEach(function (b) { b.hidden = false; });
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-copy]");
    if (!b || !navigator.clipboard) return;
    // data-copy-html: rich copy (pastes formatted into Outlook), with data-copy as the plain-text half
    var done = b.dataset.copyHtml && window.ClipboardItem && navigator.clipboard.write
      ? navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([b.dataset.copyHtml], { type: "text/html" }),
          "text/plain": new Blob([b.dataset.copy], { type: "text/plain" }) })])
      : navigator.clipboard.writeText(b.dataset.copy);
    done.then(function () {
      var label = b.querySelector("[data-copy-label]");
      if (!label) return;
      var was = label.textContent;
      label.textContent = "Copied";
      setTimeout(function () { label.textContent = was; }, 1600);
    });
  });

  /* ---------- filter as you type: <input data-filter="#list">; rows [data-filter-item] in [data-filter-group] ---------- */
  document.querySelectorAll("[data-filter]").forEach(function (inp) {
    var scope = document.querySelector(inp.dataset.filter);
    if (!scope) return;
    var form = inp.form, sub = form && form.querySelector("[data-filter-submit]");
    if (sub) sub.hidden = true;  // the form still works without this script
    if (form) form.addEventListener("submit", function (e) { e.preventDefault(); });
    inp.addEventListener("input", function () {
      var t = inp.value.trim().toLowerCase(), any = false;
      scope.querySelectorAll("[data-filter-group]").forEach(function (g) {
        var n = 0;
        g.querySelectorAll("[data-filter-item]").forEach(function (r) {
          var on = !t || (r.dataset.filterText || r.textContent).toLowerCase().indexOf(t) > -1;
          r.hidden = !on; n += on;
        });
        g.hidden = !n; any = any || n > 0;
      });
      var empty = scope.querySelector("[data-filter-empty]");
      if (empty) empty.hidden = any;
    });
  });

  /* ---------- command palette ---------- */
  var dlg = document.querySelector("dialog.palette");
  if (!dlg || typeof dlg.showModal !== "function") return;  // old browser: triggers stay links to /search
  var input = dlg.querySelector("input");
  var list = dlg.querySelector(".palette-list");
  var icons = {};
  var tpl = document.getElementById("palette-icons");
  if (tpl) tpl.content.querySelectorAll("[data-icon]").forEach(function (n) { icons[n.dataset.icon] = n.innerHTML; });
  var items = null, shown = [], active = 0, opener = null;
  var ORDER = ["Pages", "Actions", "People", "Teams", "Projects", "News", "Wiki", "Links"];

  function load() {
    if (items) return Promise.resolve(items);
    return fetch(ROOT + "api/palette.json")
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (d) { items = d; return d; })
      .catch(function () { return []; });
  }
  function score(it, q) {
    if (!q) return it.group === "Pages" || it.group === "Actions" ? 1 : 0;
    var l = it.label.toLowerCase();
    if (it.go && it.go === q) return 120;  // a go name typed in full wins outright
    if (l.indexOf(q) === 0) return 100;
    if (it.go && it.go.indexOf(q) === 0) return 90;
    if (l.split(/\s+/).some(function (w) { return w.indexOf(q) === 0; })) return 80;
    if (l.indexOf(q) > -1) return 60;
    var hay = (it.sub + " " + it.keywords).toLowerCase();
    if (hay.indexOf(q) > -1) return 30;
    var i = 0;  // loose match: the letters appear in order, so "jtup" still finds Jacque Tupua
    for (var c = 0; c < l.length && i < q.length; c++) if (l[c] === q[i]) i++;
    return i === q.length && q.length > 2 ? 10 : 0;
  }
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function hl(label, q) {
    var i = q ? label.toLowerCase().indexOf(q) : -1;
    if (i < 0) return esc(label);
    return esc(label.slice(0, i)) + "<mark>" + esc(label.slice(i, i + q.length)) + "</mark>" + esc(label.slice(i + q.length));
  }
  function render() {
    var q = input.value.trim().toLowerCase();
    var scored = (items || []).map(function (it) { return [score(it, q), it]; })
      .filter(function (p) { return p[0] > 0; })
      .sort(function (a, b) { return b[0] - a[0]; });
    var groups = {};
    scored.forEach(function (p) { (groups[p[1].group] = groups[p[1].group] || []).push(p[1]); });
    shown = [];
    var html = "";
    var order = ORDER.slice();
    if (q) order.sort(function (a, b) { return best(b) - best(a); });  // the group with the strongest match leads
    function best(g) { return groups[g] ? score(groups[g][0], q) : -1; }
    order.forEach(function (g) {
      var arr = (groups[g] || []).slice(0, q ? 6 : 8);
      if (!arr.length) return;
      html += '<li class="palette-group" role="presentation">' + g + "</li>";
      arr.forEach(function (it) {
        var idx = shown.push(it) - 1;
        var lead = it.photo ? '<img class="portrait" src="' + esc(it.photo) + '" alt="">'
          : '<span class="palette-ico">' + (icons[it.icon] || "") + "</span>";
        html += '<li class="palette-item" role="option" id="pal-' + idx + '" data-i="' + idx + '" aria-selected="false">' +
          lead + '<span class="palette-label">' + hl(it.label, q) + "</span>" +
          (it.sub ? '<span class="palette-sub">' + esc(it.sub) + "</span>" : "") + "</li>";
      });
    });
    if (!shown.length) html = '<li class="palette-empty" role="presentation">' + (items ? "No matches. Press Enter to search everything." : "Loading…") + "</li>";
    list.innerHTML = html;
    setActive(0);
  }
  function setActive(i) {
    if (!shown.length) { input.removeAttribute("aria-activedescendant"); return; }
    active = (i + shown.length) % shown.length;
    list.querySelectorAll(".palette-item").forEach(function (el) {
      var on = +el.dataset.i === active;
      el.setAttribute("aria-selected", on ? "true" : "false");
      if (on) el.scrollIntoView({ block: "nearest" });
    });
    input.setAttribute("aria-activedescendant", "pal-" + active);
  }
  function go(it) {
    if (!it) {
      var q = input.value.trim();
      if (q) location.href = ROOT + "search/";
      return;
    }
    if (it.action === "theme") { toggleTheme(); dlg.close(); return; }
    if (it.external) { window.open(it.url, "_blank", "noopener"); dlg.close(); return; }
    location.href = ROOT + it.url;
  }
  function open(e) {
    if (e) e.preventDefault();
    if (dlg.open) return;
    opener = document.activeElement;
    if (sheet) sheet.classList.remove("is-open");
    input.value = "";
    dlg.showModal();
    input.focus();
    render();
    load().then(render);
  }
  dlg.addEventListener("close", function () { if (opener && opener.focus) opener.focus(); });
  dlg.addEventListener("click", function (e) {
    if (e.target === dlg) { dlg.close(); return; }  // backdrop
    var row = e.target.closest(".palette-item");
    if (row) go(shown[+row.dataset.i]);
  });
  dlg.addEventListener("mousemove", function (e) {
    var row = e.target.closest(".palette-item");
    if (row && +row.dataset.i !== active) setActive(+row.dataset.i);
  });
  input.addEventListener("input", render);
  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
    else if (e.key === "Enter") { e.preventDefault(); go(shown[active]); }
    else if (e.key === "Tab") { e.preventDefault(); setActive(active + (e.shiftKey ? -1 : 1)); }  // focus stays in the field
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-palette-open]")) open(e);
  });
  document.addEventListener("keydown", function (e) {
    var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { open(e); return; }
    if (e.key === "/" && !typing && !dlg.open) { open(e); return; }
    if (e.key === "Escape" && sheet && sheet.classList.contains("is-open")) closeSheet();
  });
})();

/* Calendar layers: remember what each person hides (ponytail: per browser, no account setting) */
(function () {
  var boxes = document.querySelectorAll("[data-layer]");
  if (!boxes.length) return;
  var off = JSON.parse(localStorage.getItem("calLayersOff") || "[]");
  boxes.forEach(function (b) {
    b.checked = off.indexOf(b.value) < 0;
    b.addEventListener("change", function () {
      localStorage.setItem("calLayersOff", JSON.stringify([].filter.call(boxes, function (x) { return !x.checked; }).map(function (x) { return x.value; })));
    });
  });
})();
