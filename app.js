/* ===== Lexi — Psychometric vocabulary trainer ===== */
(function () {
  "use strict";

  var CARDS = window.CARDS || [];
  var LS = "lexi_v1";

  /* ---------- persisted state ---------- */
  var defaults = {
    prog: {},            // en -> {box:0..5, seen:n, ok:n, star:bool, note:string}
    streak: 0,
    lastDay: null,
    settings: { size: 20, mode: "smart", autoplay: false, us: true, dir: false }
  };
  var state = load();

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(LS));
      if (!s) return clone(defaults);
      s.prog = s.prog || {};
      s.settings = Object.assign(clone(defaults.settings), s.settings || {});
      return s;
    } catch (e) { return clone(defaults); }
  }
  function save() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {} }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function $(id) { return document.getElementById(id); }

  function ensureProg(en) {
    var p = state.prog[en];
    if (!p) { p = { box: 0, seen: 0, ok: 0 }; state.prog[en] = p; }
    if (p.star === undefined) p.star = false;
    if (p.note === undefined) p.note = "";
    return p;
  }

  /* ---------- stats ---------- */
  var TOTAL = CARDS.length;
  function learnedCount() { var n = 0; for (var k in state.prog) if (state.prog[k].box >= 4) n++; return n; }
  function reviewCount() { var n = 0; for (var k in state.prog) { var p = state.prog[k]; if (p.seen && p.box < 4) n++; } return n; }
  function starredCount() { var n = 0; for (var k in state.prog) if (state.prog[k].star) n++; return n; }

  /* ---------- home render ---------- */
  function renderHome() {
    var learned = learnedCount();
    var pct = TOTAL ? Math.round(learned / TOTAL * 100) : 0;
    $("stLearned").textContent = learned;
    $("stReview").textContent = reviewCount();
    $("stStreak").textContent = state.streak;
    $("learnedInline").textContent = learned;
    $("totalInline").textContent = TOTAL.toLocaleString("en-US");
    $("ringPct").textContent = pct + "%";
    var C = 226;
    $("ringFill").style.strokeDashoffset = C - C * pct / 100;
    refreshStarBtn();
    var h = new Date().getHours();
    $("greet").textContent = (h < 12 ? "בוקר טוב" : h < 18 ? "צהריים טובים" : "ערב טוב") + " 👋";
  }

  function refreshStarBtn() {
    var n = starredCount();
    $("starCount").textContent = n;
    var b = $("starPractice");
    b.classList.toggle("empty", n === 0);
    b.querySelector; // no-op
  }

  /* ---------- option chips ---------- */
  function bindChips(container, key) {
    $(container).addEventListener("click", function (e) {
      var b = e.target.closest(".chip"); if (!b) return;
      [].forEach.call(this.querySelectorAll(".chip"), function (c) { c.classList.remove("on"); });
      b.classList.add("on");
      state.settings[key] = key === "size" ? Number(b.dataset.size) : b.dataset.mode;
      save();
    });
  }
  bindChips("sizeOpts", "size");
  bindChips("modeOpts", "mode");
  function restoreChips() {
    [].forEach.call(document.querySelectorAll("#sizeOpts .chip"), function (c) {
      c.classList.toggle("on", Number(c.dataset.size) === state.settings.size);
    });
    [].forEach.call(document.querySelectorAll("#modeOpts .chip"), function (c) {
      c.classList.toggle("on", c.dataset.mode === state.settings.mode);
    });
  }

  /* ---------- session building ---------- */
  var session = { cards: [], i: 0, knew: 0, missed: 0 };
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  function buildSession(mode, size) {
    var idx = CARDS.map(function (c, i) { return i; });
    var pool;
    if (mode === "new") {
      pool = idx.filter(function (i) { return !state.prog[CARDS[i].en]; });
      shuffle(pool);
      if (pool.length < size) pool = pool.concat(shuffle(idx.slice()));
    } else if (mode === "review") {
      pool = idx.filter(function (i) { var p = state.prog[CARDS[i].en]; return p && p.box < 4 && p.seen; });
      pool.sort(function (a, b) {
        var pa = state.prog[CARDS[a].en], pb = state.prog[CARDS[b].en];
        return (pa.box - pb.box) || ((pb.seen - pb.ok) - (pa.seen - pa.ok));
      });
      if (pool.length < size) pool = pool.concat(shuffle(idx.filter(function (i) { return !state.prog[CARDS[i].en]; })));
    } else {
      var due = idx.filter(function (i) { var p = state.prog[CARDS[i].en]; return p && p.box < 4 && p.seen; });
      due.sort(function (a, b) { return state.prog[CARDS[a].en].box - state.prog[CARDS[b].en].box; });
      var fresh = shuffle(idx.filter(function (i) { return !state.prog[CARDS[i].en]; }));
      var reviewN = Math.min(due.length, Math.round(size * 0.5));
      pool = due.slice(0, reviewN).concat(fresh);
    }
    return pool.slice(0, size).map(function (i) { return CARDS[i]; });
  }
  function buildRandom(size) { return shuffle(CARDS.slice()).slice(0, size); }
  function buildStarred() {
    var out = [];
    for (var i = 0; i < CARDS.length; i++) { var p = state.prog[CARDS[i].en]; if (p && p.star) out.push(CARDS[i]); }
    return shuffle(out);
  }

  /* ---------- related words (same deck) ---------- */
  var prefIndex = null;
  function buildPrefIndex() {
    prefIndex = {};
    for (var i = 0; i < CARDS.length; i++) {
      var k = CARDS[i].en.toLowerCase().replace(/[^a-z]/g, "").slice(0, 4);
      if (k.length < 3) continue;
      (prefIndex[k] || (prefIndex[k] = [])).push(i);
    }
  }
  function getRelated(en) {
    if (!prefIndex) buildPrefIndex();
    var w = en.toLowerCase().replace(/[^a-z]/g, "");
    if (w.length < 3) return [];
    var bucket = prefIndex[w.slice(0, 4)] || [];
    var out = [], seen = {}; seen[w] = 1;
    for (var i = 0; i < bucket.length && out.length < 6; i++) {
      var c = CARDS[bucket[i]], cw = c.en.toLowerCase().replace(/[^a-z]/g, "");
      if (seen[cw]) continue; seen[cw] = 1; out.push(c);
    }
    return out;
  }

  /* ---------- rough Hebrew pronunciation hint ---------- */
  function hePhon(en) {
    var w = en.toLowerCase().replace(/[^a-z]/g, "");
    if (!w) return "";
    if (w.length > 3 && w.slice(-1) === "e") w = w.slice(0, -1);
    var di = [
      ["tion", "שן"], ["sion", "ז׳ן"], ["tch", "צ׳"], ["dge", "ג׳"], ["igh", "איי"],
      ["sh", "ש"], ["ch", "צ׳"], ["ph", "פ"], ["th", "ת"], ["wh", "ו"], ["ck", "ק"],
      ["ng", "נג"], ["qu", "קוו"], ["kn", "נ"], ["wr", "ר"], ["gh", ""],
      ["oo", "ו"], ["ee", "י"], ["ea", "י"], ["oa", "ו"], ["ou", "או"], ["ow", "או"],
      ["ai", "יי"], ["ay", "יי"], ["au", "ו"], ["aw", "ו"], ["oi", "וי"], ["oy", "וי"], ["ey", "יי"], ["ie", "י"]
    ];
    var s = { a: "א", e: "א", i: "י", o: "ו", u: "ו", y: "י", b: "ב", c: "ק", d: "ד", f: "פ", g: "ג", h: "ה", j: "ג׳", k: "ק", l: "ל", m: "מ", n: "נ", p: "פ", q: "ק", r: "ר", s: "ס", t: "ט", v: "ב", w: "ו", x: "קס", z: "ז" };
    var out = "";
    for (var i = 0; i < w.length;) {
      var m = false;
      for (var d = 0; d < di.length; d++) { var g = di[d][0]; if (w.substr(i, g.length) === g) { out += di[d][1]; i += g.length; m = true; break; } }
      if (m) continue;
      out += (s[w[i]] !== undefined ? s[w[i]] : ""); i++;
    }
    out = out.replace(/([א-ת])\1+/g, "$1");
    var fin = { "מ": "ם", "נ": "ן", "צ": "ץ", "פ": "ף", "כ": "ך" };
    if (out && fin[out.slice(-1)]) out = out.slice(0, -1) + fin[out.slice(-1)];
    return out;
  }

  /* ---------- speech ---------- */
  var voices = [];
  function loadVoices() { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; }
  if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
  function pickVoice() {
    if (!voices.length) loadVoices();
    var want = state.settings.us ? "en-US" : "en-GB";
    var v = voices.filter(function (x) { return x.lang === want; });
    if (!v.length) v = voices.filter(function (x) { return /^en[-_]/i.test(x.lang); });
    var pref = v.find(function (x) { return /Samantha|Daniel|Karen|Aaron|Google|Natural|Enhanced/i.test(x.name); });
    return pref || v[0] || null;
  }
  var curBtn = null;
  function speak(text, btn, rate) {
    if (!window.speechSynthesis) { toast("המכשיר לא תומך בהקראה"); return; }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    var v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = state.settings.us ? "en-US" : "en-GB"; }
    u.rate = rate || 0.9; u.pitch = 1;
    if (curBtn) curBtn.classList.remove("playing");
    if (btn) { curBtn = btn; btn.classList.add("playing"); u.onend = u.onerror = function () { btn.classList.remove("playing"); if (curBtn === btn) curBtn = null; }; }
    speechSynthesis.speak(u);
  }
  function speakSpelled(text, btn) {
    var letters = text.replace(/[^a-zA-Z]/g, "").split("").join(", ");
    speak(letters, btn, 0.65);
  }

  /* ---------- study flow ---------- */
  var flip = null;
  function startSession(cards) {
    if (!cards.length) { toast("אין כרטיסים זמינים 🎉"); return; }
    session = { cards: cards, i: 0, knew: 0, missed: 0 };
    closeDetail(false);
    go("study");
    showCard();
  }

  function showCard() {
    var c = session.cards[session.i];
    flip.classList.remove("flipped");
    var front = state.settings.dir ? c.he : c.en;
    var frontIsEn = !state.settings.dir;
    var back = state.settings.dir ? c.en : c.he;
    $("frontWord").textContent = front;
    $("frontWord").classList.toggle("en", frontIsEn);
    $("backWord").textContent = back;
    $("backEn").textContent = c.en;
    $("backWord").classList.toggle("en", state.settings.dir);
    $("speakFront").style.visibility = frontIsEn ? "visible" : "hidden";
    updateBackStar(c.en);
    $("countPill").textContent = (session.i + 1) + "/" + session.cards.length;
    $("progFill").style.width = (session.i / session.cards.length * 100) + "%";
    setAnswerBar(false);
    if (state.settings.autoplay) setTimeout(function () { speak(c.en); }, 320);
  }

  function updateBackStar(en) {
    var p = state.prog[en];
    $("backStar").classList.toggle("on", !!(p && p.star));
  }

  function setAnswerBar(revealed) {
    var bar = $("answerBar");
    if (!revealed) {
      bar.innerHTML =
        '<button class="tap-reveal" id="revealBtn">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>' +
        'חשוף תרגום</button>';
      $("revealBtn").addEventListener("click", reveal);
    } else {
      bar.innerHTML =
        '<button class="ans no" id="ansNo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>עוד לא</button>' +
        '<button class="ans yes" id="ansYes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M20 6 9 17l-5-5"/></svg>ידעתי</button>';
      $("ansNo").addEventListener("click", function () { answer(false); });
      $("ansYes").addEventListener("click", function () { answer(true); });
    }
  }

  function reveal() {
    flip.classList.add("flipped");
    setAnswerBar(true);
    if (state.settings.autoplay && state.settings.dir) setTimeout(function () { speak(session.cards[session.i].en); }, 300);
  }

  function answer(knew) {
    var c = session.cards[session.i];
    var p = ensureProg(c.en);
    p.seen++;
    if (knew) { p.ok++; p.box = Math.min(5, p.box + 1); session.knew++; save(); advance(); }
    else { p.box = Math.max(0, p.box - 1); session.missed++; save(); openDetail(c); }
  }

  function advance() {
    session.i++;
    if (session.i >= session.cards.length) finish();
    else showCard();
  }

  /* ---------- word detail (opens on "לא ידעתי") ---------- */
  var detailCard = null, noteTimer = null;
  function openDetail(c) {
    detailCard = c;
    var p = ensureProg(c.en);
    $("dWord").textContent = c.en;
    $("dHe").textContent = c.he;
    var ph = hePhon(c.en);
    $("dPhon").innerHTML = (ph || "—") + '<small>בערך</small>';
    $("starToggle").classList.toggle("on", !!p.star);
    $("dNote").value = p.note || "";
    $("savedFlag").classList.remove("show");
    // related
    var rel = getRelated(c.en), wrap = $("dRelatedWrap"), box = $("dRelated");
    if (!rel.length) { wrap.style.display = "none"; }
    else {
      wrap.style.display = "";
      box.innerHTML = rel.map(function (r) {
        return '<button class="rel-chip" data-en="' + encodeURIComponent(r.en) + '">' +
          '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 10v4a1 1 0 0 0 1 1h3l4 4V5L7 9H4a1 1 0 0 0-1 1z"/></svg>' +
          '<span class="re">' + escapeHtml(r.en) + '</span><span class="rh">' + escapeHtml(r.he) + '</span></button>';
      }).join("");
    }
    $("detailView").classList.add("show");
    $("detailView").querySelector(".detail-scroll").scrollTop = 0;
  }
  function closeDetail(advanceAfter) {
    $("detailView").classList.remove("show");
    if (advanceAfter) advance();
    detailCard = null;
  }
  function escapeHtml(s) { return s.replace(/[&<>"']/g, function (m) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[m]; }); }

  $("detailContinue").addEventListener("click", function () { closeDetail(true); });
  $("detailBack").addEventListener("click", function () { closeDetail(true); });
  $("dSpeak").addEventListener("click", function () { if (detailCard) speak(detailCard.en, this); });
  $("dSlow").addEventListener("click", function () { if (detailCard) speak(detailCard.en, this, 0.5); });
  $("dSpell").addEventListener("click", function () { if (detailCard) speakSpelled(detailCard.en, this); });
  $("dRelated").addEventListener("click", function (e) {
    var b = e.target.closest(".rel-chip"); if (!b) return;
    speak(decodeURIComponent(b.dataset.en), b);
  });
  $("starToggle").addEventListener("click", function () {
    if (!detailCard) return;
    var p = ensureProg(detailCard.en); p.star = !p.star; save();
    this.classList.toggle("on", p.star);
    updateBackStar(detailCard.en);
    toast(p.star ? "נוסף למסומנות ⭐" : "הוסר מהמסומנות");
  });
  $("dNote").addEventListener("input", function () {
    if (!detailCard) return;
    var p = ensureProg(detailCard.en); p.note = this.value;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { save(); var f = $("savedFlag"); f.classList.add("show"); setTimeout(function () { f.classList.remove("show"); }, 1200); }, 350);
  });

  /* ---------- back-face star ---------- */
  $("backStar").addEventListener("click", function (e) {
    e.stopPropagation();
    var c = session.cards[session.i]; if (!c) return;
    var p = ensureProg(c.en); p.star = !p.star; save();
    this.classList.toggle("on", p.star);
    toast(p.star ? "נוסף למסומנות ⭐" : "הוסר מהמסומנות");
  });

  /* ---------- done ---------- */
  function finish() {
    closeDetail(false);
    $("progFill").style.width = "100%";
    var today = new Date().toISOString().slice(0, 10);
    if (state.lastDay !== today) {
      var yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      state.streak = (state.lastDay === yest) ? state.streak + 1 : 1;
      state.lastDay = today; save();
    }
    var total = session.knew + session.missed;
    var pct = total ? Math.round(session.knew / total * 100) : 0;
    $("doneKnew").textContent = session.knew;
    $("doneMissed").textContent = session.missed;
    $("donePct").textContent = pct + "%";
    var t = $("trophyEmoji"), title = $("doneTitle"), sub = $("doneSub");
    if (pct >= 90) { t.textContent = "🏆"; title.textContent = "מדהים!"; sub.textContent = "שליטה כמעט מושלמת בסבב הזה"; }
    else if (pct >= 70) { t.textContent = "🎉"; title.textContent = "כל הכבוד!"; sub.textContent = "התקדמות יפה מאוד, ממשיכים ככה"; }
    else if (pct >= 40) { t.textContent = "💪"; title.textContent = "עבודה טובה"; sub.textContent = "המילים שפספסת יחזרו לתרגול הבא"; }
    else { t.textContent = "🌱"; title.textContent = "התחלה טובה"; sub.textContent = "כל חזרה מקרבת אותך לשליטה"; }
    go("done");
  }

  /* ---------- navigation ---------- */
  function go(name) {
    [].forEach.call(document.querySelectorAll(".screen"), function (s) { s.classList.remove("active"); });
    $("s-" + name).classList.add("active");
    if (name === "home") renderHome();
    window.scrollTo(0, 0);
  }

  /* ---------- toast ---------- */
  var toastT;
  function toast(msg) {
    var el = $("toast"); el.textContent = msg; el.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove("show"); }, 1800);
  }

  /* ---------- settings sheet ---------- */
  function openSheet() { $("sheetBack").classList.add("show"); $("sheet").classList.add("show"); syncSwitches(); }
  function closeSheet() { $("sheetBack").classList.remove("show"); $("sheet").classList.remove("show"); }
  function syncSwitches() {
    $("swAuto").classList.toggle("on", !!state.settings.autoplay);
    $("swAccent").classList.toggle("on", !!state.settings.us);
    $("swDir").classList.toggle("on", !!state.settings.dir);
  }
  function bindSwitch(id, key) {
    $(id).addEventListener("click", function () { state.settings[key] = !state.settings[key]; this.classList.toggle("on", state.settings[key]); save(); });
  }
  bindSwitch("swAuto", "autoplay");
  bindSwitch("swAccent", "us");
  bindSwitch("swDir", "dir");

  /* ---------- event wiring ---------- */
  $("openSettings").addEventListener("click", openSheet);
  $("sheetBack").addEventListener("click", closeSheet);
  $("resetBtn").addEventListener("click", function () {
    if (confirm("לאפס את כל ההתקדמות, המסומנות, ההערות והרצף?")) { state = clone(defaults); save(); closeSheet(); renderHome(); toast("ההתקדמות אופסה"); }
  });

  $("startBtn").addEventListener("click", function () { startSession(buildSession(state.settings.mode, state.settings.size)); });
  $("shuffleBtn").addEventListener("click", function () { startSession(buildRandom(state.settings.size)); });
  $("starPractice").addEventListener("click", function () {
    var cards = buildStarred();
    if (!cards.length) { toast("עדיין לא סימנת מילים ⭐ — סמנו מילים בזמן התרגול"); return; }
    startSession(cards);
  });
  $("exitStudy").addEventListener("click", function () { if (window.speechSynthesis) speechSynthesis.cancel(); closeDetail(false); go("home"); });
  $("againBtn").addEventListener("click", function () { startSession(buildSession(state.settings.mode, state.settings.size)); });
  $("homeBtn").addEventListener("click", function () { go("home"); });

  flip = $("flip");
  flip.addEventListener("click", function (e) {
    if (e.target.closest(".speaker") || e.target.closest(".card-star")) return;
    if (!flip.classList.contains("flipped")) reveal();
  });
  $("speakFront").addEventListener("click", function (e) { e.stopPropagation(); speak(session.cards[session.i].en, this); });
  $("speakBack").addEventListener("click", function (e) { e.stopPropagation(); speak(session.cards[session.i].en, this); });

  (function swipe() {
    var stage = document.querySelector(".card-stage"), x0 = null, y0 = null;
    stage.addEventListener("touchstart", function (e) { var t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; }, { passive: true });
    stage.addEventListener("touchend", function (e) {
      if (x0 === null) return;
      var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0; x0 = null;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy)) return;
      if (!flip.classList.contains("flipped")) { reveal(); return; }
      answer(dx > 0);
    }, { passive: true });
  })();

  document.addEventListener("keydown", function (e) {
    if ($("detailView").classList.contains("show")) { if (e.key === "Enter") closeDetail(true); return; }
    if (!$("s-study").classList.contains("active")) return;
    if (e.code === "Space") { e.preventDefault(); if (!flip.classList.contains("flipped")) reveal(); }
    else if (flip.classList.contains("flipped")) {
      if (e.key === "ArrowRight" || e.key === "1") answer(true);
      else if (e.key === "ArrowLeft" || e.key === "0") answer(false);
    }
    if (e.key.toLowerCase() === "s") speak(session.cards[session.i].en);
  });

  /* ---------- init ---------- */
  restoreChips();
  renderHome();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
