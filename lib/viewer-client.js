// The viewer page's controller (browser only): loads the state, draws the views
// from viewer-render.js, and sends the few writes. Mirrors the mockup's actions.
(function () {
  'use strict';
  var cfg = window.PB_CONFIG;
  var TOKEN = cfg.token;
  var $ = function (s) { return document.querySelector(s); };
  var S = {
    board: null, seen: null, proposal: null, projects: [], project: null, rev: '', now: Date.now(),
    ui: { view: 'overview', task: null, part: null, drafts: {}, draftQ: {}, lastSaved: null, errors: {}, other: null, map: null },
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
  function go(v, extra) {
    for (var k in (extra || {})) S.ui[k] = extra[k];
    $('#sw').open = false;
    var h = v === 'task' ? 'task/' + encodeURIComponent(S.ui.task) : v;
    if (location.hash !== '#' + h) location.hash = h;
    else { readHash(); render(true); }
    window.scrollTo(0, 0);
  }

  function render(force) {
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
      $('#view').innerHTML = html;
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
    var name = S.board.project || 'This project';
    $('#pname').textContent = name;
    $('#pj').textContent = name.trim().charAt(0).toUpperCase() || 'P';
    $('#pj').style.background = PB.projectColor(name);
    var menu = PB.projectMenu(S);
    if ($('#menu-list').innerHTML !== menu) $('#menu-list').innerHTML = menu;
    $('#updated').textContent = failed ? 'Not connected' : PB.footerText(S.board, S.now);
    $('#live').style.background = failed ? 'var(--you)' : 'var(--done)';
    document.title = 'ProjBoard · ' + PB.title(S);
  }

  function load() {
    return fetch('/api/state?t=' + encodeURIComponent(TOKEN), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        failed = false;
        S.board = d.board || { project: d.project && d.project.name, tasks: [], otherWork: [] };
        S.seen = d.seen; S.proposal = d.proposal; S.proposalRev = d.proposalRev; S.projects = d.projects || []; S.project = d.project; S.rev = d.rev;
        // The founder's edits to a waiting map live here until they save it.
        if (!S.proposal) S.ui.map = null;
        else if (!S.ui.map || S.ui.map.rev !== S.proposalRev) S.ui.map = PB.mapState(S.proposal, S.proposalRev);
        render();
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
    confirmconn: function (el) {
      var c = PB.connections(S.board).filter(function (x) { return x.id === el.dataset.id; })[0];
      if (!c) return;
      post('/api/confirm-connection', { id: c.id, from: c.from, to: c.to, verb: c.verb })
        .then(function () { delete S.ui.errors.conn; toast('Connection confirmed'); return load(); }, fail('conn'));
    },
    part: function (el) { S.ui.part = el.dataset.id; render(true); },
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
    copy: function (el) {
      try { navigator.clipboard && navigator.clipboard.writeText('/projboard').catch(function () {}); } catch (_) {}
      el.textContent = 'Copied';
      setTimeout(function () { el.textContent = 'Copy'; }, 1600);
    },
  };
  // The mapping review adds its own actions.
  window.PB_ACT = ACT;
  window.PB_STATE = S;
  window.PB_UI = { render: render, load: load, post: post, toast: toast, go: go };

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
  function setTheme(dark) {
    root.classList.toggle('dark', dark);
    $('#dark-label').textContent = dark ? 'Light mode' : 'Dark mode';
    try { localStorage.setItem('projboard-theme', dark ? 'dark' : 'light'); } catch (_) {}
  }
  var saved = null;
  try { saved = localStorage.getItem('projboard-theme'); } catch (_) {}
  setTheme(saved === 'dark');
  $('#dark').addEventListener('click', function () { setTheme(!root.classList.contains('dark')); });

  window.addEventListener('hashchange', function () { readHash(); render(true); window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
  // Re-read only while the tab is visible, so a forgotten tab lets the server stop.
  setInterval(function () { if (!document.hidden) load(); }, cfg.pollMs);
  readHash();
  load();
}());
