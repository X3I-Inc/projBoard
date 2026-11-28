// The viewer page's controller (browser only): loads the state, draws the views
// from viewer-render.js, and sends the few writes. Mirrors the mockup's actions.
(function () {
  'use strict';
  var cfg = window.PB_CONFIG;
  var TOKEN = cfg.token;
  var $ = function (s) { return document.querySelector(s); };
  var S = {
    board: null, seen: null, proposal: null, projects: [], project: null, rev: '', now: Date.now(),
    ui: { view: 'overview', task: null, part: null, drafts: {}, draftQ: {}, lastSaved: null, errors: {}, other: null, map: null, pos: {}, fold: {}, allCommits: false },
  };
  var shown = '';
  var failed = false;
  var VIEWS = ['overview', 'decisions', 'timeline', 'structure', 'task', 'mapped', 'file', 'empty'];

  function toast(m) {
    var t = $('#toast');
    t.textContent = m;
    t.classList.add('on');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('on'); }, 2600);
  }

  function readHash() {
    var h = decodeURIComponent(location.hash.replace(/^#/, ''));
    var parts = h.split('/');
    var v = VIEWS.indexOf(parts[0]) >= 0 ? parts[0] : 'overview';
    if (v === 'task') S.ui.task = parts[1] || null;
    if (v === 'empty' && !S.ui.other) v = 'overview';
    S.ui.view = v;
  }
  // Draw the new view now, in the same frame as the scroll, so the old view
  // never flashes at the top; the hashchange that follows finds nothing to do.
  var drawnHash = null;
  function go(v, extra) {
    for (var k in (extra || {})) S.ui[k] = extra[k];
    $('#sw').open = false;
    var h = v === 'task' ? 'task/' + encodeURIComponent(S.ui.task) : v;
    if (location.hash !== '#' + h) { drawnHash = '#' + h; location.hash = h; }
    readHash(); render(true);
    window.scrollTo(0, 0);
  }

  // Motion. Each click redraws #view, so CSS transitions can't run on the new
  // elements. Instead, elements marked data-ak keep their look across a redraw:
  // what changed (highlight, chevron, dimming) eases from the old look to the
  // new, and rows that appear fade in. Only within one view, never on a switch.
  var calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var LOOK = ['opacity', 'transform', 'boxShadow', 'color', 'backgroundColor', 'stroke', 'strokeOpacity', 'strokeWidth'];
  var EASE = { duration: 160, easing: 'ease-out' };
  function looks(view) {
    var m = {};
    view.querySelectorAll('[data-ak]').forEach(function (el) {
      var cs = getComputedStyle(el);
      m[el.dataset.ak] = LOOK.map(function (p) { return cs[p]; });
    });
    return m;
  }
  // Boxes marked data-flip (task columns) ease from their old size to the new one,
  // so folding a column slides instead of jumping.
  function boxes(view) {
    var m = {};
    view.querySelectorAll('[data-flip]').forEach(function (el) {
      var r = el.getBoundingClientRect();
      m[el.dataset.flip] = { w: r.width, h: r.height, shut: el.classList.contains('shut'), html: el.innerHTML };
    });
    return m;
  }
  function resize(view, was) {
    view.querySelectorAll('[data-flip]').forEach(function (el) {
      var a = was[el.dataset.flip];
      if (!a) return;
      var r = el.getBoundingClientRect();
      if (Math.abs(a.w - r.width) < 1 && Math.abs(a.h - r.height) < 1) return;
      var fix = { flexGrow: 0, flexShrink: 0, overflow: 'hidden' };
      // Rolling up: keep the old cards in view while the box closes over them.
      var rollUp = !a.shut && el.classList.contains('shut');
      var keep = rollUp ? el.innerHTML : null;
      if (rollUp) el.innerHTML = a.html;
      var anim = el.animate([
        Object.assign({ flexBasis: a.w + 'px', height: a.h + 'px' }, fix),
        Object.assign({ flexBasis: r.width + 'px', height: r.height + 'px' }, fix),
      ], { duration: 200, easing: 'ease-out' });
      if (rollUp) {
        // The timer backs up onfinish, which can lag in a background tab.
        var done = false;
        var back = function () { if (!done && el.isConnected) { done = true; el.innerHTML = keep; } };
        anim.onfinish = anim.oncancel = back;
        setTimeout(back, 240);
      }
    });
  }
  var paintedView = null;
  function paint(html) {
    var view = $('#view');
    var same = paintedView === S.ui.view && !calm.matches && view.animate;
    var before = same ? looks(view) : null;
    var sizes = same ? boxes(view) : null;
    view.innerHTML = html;
    paintedView = S.ui.view;
    if (!before) return;
    resize(view, sizes);
    view.querySelectorAll('[data-ak]').forEach(function (el) {
      var was = before[el.dataset.ak];
      var cs = getComputedStyle(el);
      if (!was) { el.animate([{ opacity: 0 }, { opacity: cs.opacity }], EASE); return; }
      var from = {}, to = {}, changed = false;
      LOOK.forEach(function (p, i) {
        if (was[i] !== cs[p]) { from[p] = was[i]; to[p] = cs[p]; changed = true; }
      });
      if (changed) el.animate([from, to], EASE);
    });
  }

  // Map positions and folded phases: the founder's view, saved in view.json by the viewer.
  var keptFor = null;
  function keepLoad(view) {
    var g = S.project && S.project.gitDir;
    if (!g || g === keptFor) return;
    keptFor = g;
    S.ui.pos = (view && view.pos) || {};
    S.ui.fold = (view && view.fold) || {};
    if (view && typeof view.dark === 'boolean') setTheme(view.dark);
  }
  function keepSave() {
    post('/api/view', { pos: S.ui.pos, fold: S.ui.fold, dark: root.classList.contains('dark') }).catch(function (e) { toast(e.message); });
  }

  function render(force) {
    if (drag && (drag.moved || !force)) return; // a redraw mid-drag would drop the card
    if (!S.board) {
      $('#view').innerHTML = '<div class="inner">' + (failed
        ? '<div class="err">Can\'t reach the viewer. It may have stopped; ask Claude to open the board again.</div>'
        : '<p class="muted">Loading the board…</p>') + '</div>';
      shown = '';
      return;
    }
    S.now = Date.now();
    var html = PB.render(S);
    if (failed) html = '<div class="inner" style="margin-bottom:16px"><div class="err">Can\'t reach the viewer. It may have stopped; ask Claude to open the board again.</div></div>' + html;
    if (force || html !== shown) {
      var ae = document.activeElement, fid = ae && ae.id, s0 = ae && ae.selectionStart, s1 = ae && ae.selectionEnd;
      paint(html);
      shown = html;
      if (fid) {
        var el = document.getElementById(fid);
        if (el) { el.focus(); if (s0 != null && el.setSelectionRange) el.setSelectionRange(s0, s1); }
      }
    }
    var nav = S.ui.view === 'empty' ? '' : S.ui.view;
    document.querySelectorAll('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.dataset.nav === nav); });
    var w = PB.openQuestions(S.board).length;
    $('#nav-badge').textContent = w;
    $('#nav-badge').style.display = w ? 'grid' : 'none';
    var mg = PB.mappedBadge(S);
    $('#mapped-badge').textContent = mg;
    $('#mapped-badge').style.display = mg ? 'grid' : 'none';
    var name = S.board.project || 'This project';
    $('#pname').textContent = name;
    $('#pj').textContent = name.trim().charAt(0).toUpperCase() || 'P';
    $('#pj').style.background = PB.projectColor(name);
    var menu = PB.projectMenu(S);
    if ($('#menu-list').innerHTML !== menu) $('#menu-list').innerHTML = menu;
    $('#updated').textContent = failed ? 'Not connected' : PB.footerText(S.board, S.now);
    $('#live').style.background = failed ? 'var(--you)' : 'var(--done)';
    document.title = 'ProjBoard · ' + PB.title(S);
    tourPlace(false);
  }

  function load() {
    return fetch('/api/state?t=' + encodeURIComponent(TOKEN), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        failed = false;
        S.board = d.board || { project: d.project && d.project.name, tasks: [], otherWork: [] };
        S.seen = d.seen; S.proposal = d.proposal; S.proposalRev = d.proposalRev; S.projects = d.projects || []; S.project = d.project; S.rev = d.rev;
        keepLoad(d.view);
        // The founder's edits to a waiting map live here until they save it.
        if (!S.proposal) S.ui.map = null;
        else if (!S.ui.map || S.ui.map.rev !== S.proposalRev) S.ui.map = PB.mapState(S.proposal, S.proposalRev);
        render();
        // The tour shows once per install (the flag is in ~/.projboard), on the
        // first board that has something to look at.
        if (!tourAsked && d.tour && !d.tour.seen && (S.proposal || PB.live(S.board).length)) {
          tourAsked = true;
          post('/api/tour', { seen: true }).catch(function () {});
          tourShow(0);
        }
      })
      .catch(function () { failed = true; render(); });
  }

  // A write: JSON, the token in a header, same origin. Rejects with the server's message.
  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-ProjBoard-Token': TOKEN },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || 'Couldn\'t save, try again.');
        return d;
      });
    }, function () { throw new Error('Couldn\'t save, try again.'); });
  }
  function fail(key) {
    return function (e) { S.ui.errors[key] = e.message; toast(e.message); load().then(function () { render(true); }); };
  }
  var task = function (id) { return PB.findTask(S.board, id); };
  function mapFlag(k) { return S.ui.map.f[k] || (S.ui.map.f[k] = { ok: false }); }
  // An edited field of the waiting map: launch, p<i>, t<i>, s:<id> or c:<id>.
  function mapItem(k) {
    var p = S.ui.map.p, st = p.structure || { parts: [], connections: [] };
    if (k === 'launch') return p.launch;
    if (k[0] === 'p') return p.phases[+k.slice(1)];
    if (k[0] === 't') return p.tasks[+k.slice(1)];
    if (k.indexOf('s:') === 0) return st.parts.filter(function (x) { return x.id === k.slice(2); })[0];
    if (k.indexOf('c:') === 0) return st.connections.filter(function (x) { return x.id === k.slice(2); })[0];
    return null;
  }
  // Remember which question a draft answers, when the founder starts it.
  function noteQuestion(id) {
    var t = task(id);
    if (t && !S.ui.draftQ[id]) S.ui.draftQ[id] = t.question;
  }

  var ACT = {
    gotit: function () {
      post('/api/seen', { rev: S.rev }).then(function () { delete S.ui.errors.seen; toast('Marked as seen'); return load(); }, fail('seen'));
    },
    quick: function (el) {
      noteQuestion(el.dataset.id);
      S.ui.drafts[el.dataset.id] = el.dataset.v;
      render(true);
      var ta = document.getElementById('ans-' + el.dataset.id);
      if (ta) ta.focus();
    },
    save: function (el) {
      var id = el.dataset.id, t = task(id), v = (S.ui.drafts[id] || '').trim();
      if (!v || !t) return;
      el.disabled = true;
      // Send the question the founder was answering. If Claude changed it meanwhile,
      // the helper refuses, the text stays, and the next Save answers the new one.
      var seenQ = S.ui.draftQ[id] || t.question;
      post('/api/answer', { id: id, question: seenQ, answer: v }).then(function () {
        delete S.ui.drafts[id]; delete S.ui.draftQ[id]; delete S.ui.errors['ans-' + id]; S.ui.lastSaved = id;
        return load();
      }, function (e) {
        S.ui.errors['ans-' + id] = e.message; toast(e.message);
        load().then(function () { var n = task(id); if (n) S.ui.draftQ[id] = n.question; render(true); });
      });
    },
    undo: function () {
      var t = task(S.ui.lastSaved);
      if (!t || !t.answer) return;
      post('/api/unanswer', { id: t.id, answer: t.answer }).then(function () {
        S.ui.drafts[t.id] = t.answer; S.ui.draftQ[t.id] = t.question; S.ui.lastSaved = null; delete S.ui.errors.undo;
        return load();
      }, fail('undo'));
    },
    confirm: function (el) {
      post('/api/confirm', { items: [{ kind: el.dataset.kind, id: el.dataset.id, date: el.dataset.date }] })
        .then(function () { delete S.ui.errors.confirm; toast('Date confirmed'); return load(); }, fail('confirm'));
    },
    confirmall: function () {
      var items = PB.guesses(S.board);
      post('/api/confirm', { items: items })
        .then(function () { delete S.ui.errors.confirm; toast('All dates confirmed'); return load(); }, fail('confirm'));
    },
    // Every open guess on "What Claude mapped": the dates in one write, then each connection.
    confirmeverything: function (el) {
      el.disabled = true;
      var items = PB.guesses(S.board);
      var conns = PB.connGuesses(S.board);
      var chain = items.length ? post('/api/confirm', { items: items }) : Promise.resolve();
      conns.forEach(function (c) {
        chain = chain.then(function () { return post('/api/confirm-connection', { id: c.id, from: c.from, to: c.to, verb: c.verb }); });
      });
      chain.then(function () { delete S.ui.errors.confirm; toast('All guesses confirmed'); return load(); }, fail('confirm'));
    },
    confirmconn: function (el) {
      var c = PB.connections(S.board).filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!c) return;
      post('/api/confirm-connection', { id: c.id, from: c.from, to: c.to, verb: c.verb })
        .then(function () { delete S.ui.errors.conn; toast('Connection confirmed'); return load(); }, fail('conn'));
    },
    part: function (el) {
      if (justDragged) { justDragged = false; return; }
      S.ui.part = el.dataset.id; render(true);
    },
    mapreset: function () { S.ui.pos = {}; keepSave(); render(true); },
    fold: function (el) {
      var k = el.dataset.id;
      S.ui.fold[k] = el.getAttribute('aria-expanded') === 'true';
      keepSave(); render(true);
    },
    foldall: function (el) {
      var shut = el.dataset.v === '1';
      PB.phasesOf(S.board).forEach(function (p) { S.ui.fold[p.key] = shut; });
      keepSave(); render(true);
    },
    colfold: function (el) {
      var k = '@col-' + el.dataset.id;
      S.ui.fold[k] = el.getAttribute('aria-expanded') === 'true';
      keepSave(); render(true);
    },
    colmore: function (el) {
      var k = '@more-' + el.dataset.id;
      S.ui.fold[k] = !S.ui.fold[k];
      keepSave(); render(true);
    },
    morecommits: function () { S.ui.allCommits = !S.ui.allCommits; render(true); },
    project: function (el) {
      var g = el.dataset.gitdir;
      if (S.project && g === S.project.gitDir) { go('overview'); return; }
      var p = S.projects.filter(function (x) { return x.gitDir === g; })[0];
      if (!p) return;
      if (!p.hasBoard || !p.tasks) { go('empty', { other: p }); return; }
      toast('Opening ' + p.name + '…');
      post('/api/switch', { gitDir: g }).then(function (d) { location.href = d.url; }, function (e) { toast(e.message); });
    },
    mapedit: function (el) { var f = mapFlag(el.dataset.k); f.editing = !f.editing; render(true); },
    mapdrop: function (el) { var f = mapFlag(el.dataset.k); f.drop = true; f.editing = false; render(true); },
    mapundrop: function (el) { mapFlag(el.dataset.k).drop = false; render(true); },
    mapsave: function (el) {
      if (!S.ui.map) return;
      var body = PB.mapPayload(S.ui.map, { keepGuesses: !!el.dataset.keep });
      el.disabled = true;
      post('/api/apply-map', { proposal: body, proposalRev: S.ui.map.rev }).then(function () {
        delete S.ui.errors.map; toast('Saved to the board'); S.ui.map = null; return load();
      }, fail('map'));
    },
    tourstart: function () { tourShow(0); },
    tournext: function () {
      if (!tour) return;
      if (tour.i >= PB.tourSteps(S).length - 1) tourEnd(); else tourShow(tour.i + 1);
    },
    tourback: function () { if (tour && tour.i > 0) tourShow(tour.i - 1); },
    tourskip: function () { tourEnd(); },
    copy: function (el) {
      try { navigator.clipboard && navigator.clipboard.writeText('/projboard').catch(function () {}); } catch (_) {}
      el.textContent = 'Copied';
      setTimeout(function () { el.textContent = 'Copy'; }, 1600);
    },
  };
  // ---------- first-run tour ----------
  // One step at a time: open its view, ring the first thing on it we can see,
  // and put the card beside it. Clicks outside the card do nothing.
  var tour = null, tourAsked = false;
  function tourShow(i) {
    var steps = PB.tourSteps(S);
    tour = { i: Math.max(0, Math.min(steps.length - 1, i)) };
    var st = steps[tour.i];
    $('#sw').open = false;
    $('#tour').hidden = false;
    $('#tour-box').innerHTML = PB.tourCard(S, tour.i);
    if (st.view && S.ui.view !== st.view) go(st.view);
    tourPlace(true);
    setTimeout(function () { tourPlace(true); }, 80);
    var b = $('#tour-next');
    if (b) b.focus({ preventScroll: true });
  }
  function tourEnd() {
    tour = null;
    $('#tour').hidden = true;
    $('#tour-box').innerHTML = '';
    var a = $('#tour-again');
    if (a && a.offsetParent) a.focus({ preventScroll: true });
  }
  function tourTarget(st) {
    for (var i = 0; i < st.at.length; i++) {
      var els = document.querySelectorAll(st.at[i]);
      for (var j = 0; j < els.length; j++) {
        var r = els[j].getBoundingClientRect();
        if (r.width && r.height) return els[j];
      }
    }
    return null;
  }
  function tourPlace(scroll) {
    if (!tour) return;
    var st = PB.tourSteps(S)[tour.i], card = $('#tour-box .tour-card');
    if (!st || !card) return;
    var el = tourTarget(st), ring = $('#tour-ring');
    var vw = window.innerWidth, vh = window.innerHeight, cw = card.offsetWidth, ch = card.offsetHeight, M = 12;
    var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    if (el && scroll) {
      var r0 = el.getBoundingClientRect();
      if (r0.top < 0 || r0.bottom > vh) el.scrollIntoView({ block: r0.height < vh - ch - 40 ? 'center' : 'start' });
    }
    var r = el && el.getBoundingClientRect(), pad = 6;
    // Scrolled away from it: no ring, the card waits in the middle.
    if (r && (r.bottom < 8 || r.top > vh - 8)) el = null;
    $('#tour').classList.toggle('no-target', !el);
    if (!el) {
      card.style.left = Math.max(M, (vw - cw) / 2) + 'px';
      card.style.top = Math.max(M, (vh - ch) / 2) + 'px';
      return;
    }
    var top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    var bottom = Math.min(vh - 4, r.bottom + pad), right = Math.min(vw - 4, r.right + pad);
    ring.style.top = top + 'px'; ring.style.left = left + 'px';
    ring.style.width = Math.max(0, right - left) + 'px'; ring.style.height = Math.max(0, bottom - top) + 'px';
    var x, y;
    if (r.width < vw / 2 && right + M + cw <= vw - M) { x = right + M; y = clamp(top, M, vh - ch - M); }
    else if (bottom + M + ch <= vh - M) { y = bottom + M; x = clamp(left, M, vw - cw - M); }
    else if (top - M - ch >= M) { y = top - M - ch; x = clamp(left, M, vw - cw - M); }
    else { y = vh - ch - M; x = Math.max(M, (vw - cw) / 2); }
    card.style.left = x + 'px'; card.style.top = y + 'px';
  }
  document.addEventListener('keydown', function (e) {
    if (!tour) return;
    if (e.key === 'Escape') { e.preventDefault(); tourEnd(); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); ACT.tournext(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); ACT.tourback(); return; }
    if (e.key === 'Tab') {
      // Keep focus inside the card while the tour is open.
      var bs = Array.prototype.slice.call(document.querySelectorAll('#tour-box button'));
      if (!bs.length) return;
      var k = bs.indexOf(document.activeElement);
      e.preventDefault();
      bs[(k + (e.shiftKey ? bs.length - 1 : 1)) % bs.length].focus();
    }
  });
  window.addEventListener('resize', function () { tourPlace(false); });
  window.addEventListener('scroll', function () { tourPlace(false); }, { passive: true });

  // The mapping review adds its own actions.
  window.PB_ACT = ACT;
  window.PB_STATE = S;
  window.PB_UI = { render: render, load: load, post: post, toast: toast, go: go };

  // Dragging a part on the structure map. A press that barely moves is a click.
  var drag = null, justDragged = false;
  document.addEventListener('pointerdown', function (e) {
    var el = e.target.closest('.part');
    var map = el && $('#map');
    if (!map || e.button !== 0) return;
    e.preventDefault(); // no text selection or native drag while moving a card
    var g = PB.mapGeo(S), p = g.pos[el.dataset.id], r = map.getBoundingClientRect();
    drag = { el: el, id: el.dataset.id, map: map, sx: e.clientX, sy: e.clientY, x: p.x, y: p.y, w: r.width, W: g.W, moved: false };
    justDragged = false;
  });
  document.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    if (!drag.moved) { drag.moved = true; drag.el.classList.add('dragging'); try { drag.el.setPointerCapture(e.pointerId); } catch (_) {} }
    var half = drag.W / 2;
    var x = Math.min(100 - half, Math.max(half, drag.x + dx / drag.w * 100));
    var y = Math.max(0, drag.y + dy);
    // Saved rounded, and drawn from the same numbers, so letting go doesn't nudge it.
    S.ui.pos[drag.id] = { x: Math.round(x * 10) / 10, y: Math.round(y) };
    if (!drag.frame) drag.frame = requestAnimationFrame(dragDraw);
  });
  // Card, lines and labels move together, once per frame.
  function dragDraw() {
    if (!drag) return;
    drag.frame = 0;
    var p = S.ui.pos[drag.id], half = drag.W / 2;
    drag.el.style.left = (p.x - half) + '%';
    drag.el.style.top = p.y + 'px';
    var g = PB.mapGeo(S), E = PB.mapEdges(g);
    drag.map.style.height = g.H + 'px';
    $('#map-lines').setAttribute('viewBox', '0 0 100 ' + g.H);
    $('#map-lines').innerHTML = E.svg;
    $('#map-labels').innerHTML = E.labels;
  }
  function dragEnd() {
    if (!drag) return;
    var was = drag.moved;
    if (drag.frame) { cancelAnimationFrame(drag.frame); dragDraw(); }
    drag = null;
    if (was) {
      justDragged = true;
      setTimeout(function () { justDragged = false; }, 0);
      keepSave();
      render(true);
    }
  }
  document.addEventListener('pointerup', dragEnd);
  document.addEventListener('pointercancel', dragEnd);

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-go],[data-task],[data-act]');
    if (!el) return;
    if (el.dataset.act && ACT[el.dataset.act]) { e.preventDefault(); ACT[el.dataset.act](el, e); return; }
    if (el.dataset.task) { go('task', { task: el.dataset.task }); return; }
    if (el.dataset.go) { go(el.dataset.go, el.dataset.part ? { part: el.dataset.part } : {}); }
  });
  function mapEdit(e) {
    var k = e.target.dataset.mapf, field = e.target.dataset.field;
    if (!k || !S.ui.map) return false;
    var item = mapItem(k), v = e.target.value;
    if (!item) return true;
    if (field === 'name' && k[0] === 'p') {
      // Renaming a phase moves its tasks with it.
      var old = item.name;
      S.ui.map.p.tasks.forEach(function (t) { if (t.phase === old) t.phase = v; });
    }
    if (v === '' && field !== 'title' && field !== 'name') delete item[field];
    else item[field] = v;
    return true;
  }
  document.addEventListener('change', function (e) {
    if (e.target.dataset.mapk && S.ui.map) { mapFlag(e.target.dataset.mapk).ok = e.target.checked; render(true); return; }
    // A text field's change fires on blur, often from a click on Done or Drop:
    // re-drawing now would swallow that click, so text waits for the next draw.
    if (mapEdit(e) && e.target.type !== 'text') render(true);
  });
  document.addEventListener('input', function (e) {
    if (e.target.dataset.mapf) { mapEdit(e); return; }
    var id = e.target.dataset.draft;
    if (id) {
      noteQuestion(id);
      S.ui.drafts[id] = e.target.value;
      var b = document.querySelector('[data-act="save"][data-id="' + CSS.escape(id) + '"]');
      if (b) b.disabled = !e.target.value.trim();
    }
  });

  var root = $('#root');
  // The switch cross-fades the whole page at once (where the browser can), with
  // the hover easing paused so nothing trails behind in the old colours.
  function setTheme(dark, fade) {
    if (fade && document.startViewTransition && !calm.matches) {
      document.startViewTransition(function () { setTheme(dark); });
      return;
    }
    root.classList.add('still');
    root.classList.toggle('dark', dark);
    void root.offsetWidth;
    root.classList.remove('still');
    $('#dark-label').textContent = dark ? 'Light mode' : 'Dark mode';
    try { localStorage.setItem('projboard-theme', dark ? 'dark' : 'light'); } catch (_) {}
  }
  var saved = null;
  try { saved = localStorage.getItem('projboard-theme'); } catch (_) {}
  setTheme(saved === 'dark');
  $('#dark').addEventListener('click', function () { setTheme(!root.classList.contains('dark'), true); keepSave(); });

  window.addEventListener('hashchange', function () {
    if (location.hash === drawnHash) { drawnHash = null; tourPlace(true); return; } // go() drew it already
    drawnHash = null;
    readHash(); render(true); window.scrollTo(0, 0); tourPlace(true);
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  // Re-read only while the tab is visible, so a forgotten tab lets the server stop.
  setInterval(function () { if (!document.hidden) load(); }, cfg.pollMs);
  readHash();
  load();
}());
