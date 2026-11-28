'use strict';

const fs = require('node:fs');
const path = require('node:path');

const RENDER_JS = fs.readFileSync(path.join(__dirname, 'viewer-render.js'), 'utf8');
const POLL_MS = 3000;

// The look follows docs/designs/projboard-v1-mockup.html (Overview and Board only).
const CSS = `
:root{--bg:#F5F5F7;--surface:#FFFFFF;--surface2:#FAFAFC;--side:rgba(236,236,240,0.82);--sel:rgba(0,0,0,0.07);--text:#1D1D1F;--text2:#636366;--line:rgba(0,0,0,0.08);--line2:rgba(0,0,0,0.12);--accent:#0071E3;--accentText:#0066CC;--accentSoft:rgba(0,113,227,0.10);--you:#B25000;--youSoft:#FFF2E3;--youLine:rgba(178,80,0,0.45);--done:#1E7B3A;--doneSoft:#E7F4EA;--ai:#5856D6;--aiSoft:#EEEEFC;--gray:#8E8E93;--graySoft:rgba(0,0,0,0.05);--shadow:0 1px 2px rgba(0,0,0,0.04),0 4px 14px rgba(0,0,0,0.04)}
@media (prefers-color-scheme:dark){:root{--bg:#1C1C1E;--surface:#2C2C2E;--surface2:#323234;--side:rgba(38,38,40,0.86);--sel:rgba(255,255,255,0.10);--text:#F5F5F7;--text2:#A1A1A6;--line:rgba(255,255,255,0.09);--line2:rgba(255,255,255,0.16);--accent:#0B6FD9;--accentText:#5AA9FF;--accentSoft:rgba(10,132,255,0.20);--you:#FFAA4A;--youSoft:rgba(255,159,10,0.15);--youLine:rgba(255,170,74,0.55);--done:#5BD97A;--doneSoft:rgba(48,209,88,0.15);--ai:#A3A1FF;--aiSoft:rgba(125,122,255,0.20);--gray:#98989D;--graySoft:rgba(255,255,255,0.07);--shadow:0 1px 2px rgba(0,0,0,0.35)}}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;-webkit-font-smoothing:antialiased;font-size:14px;line-height:1.4}
a{color:var(--accentText);text-decoration:none;cursor:pointer}a:hover{text-decoration:underline}
:focus-visible{outline:3px solid rgba(0,113,227,0.55);outline-offset:2px}
.app{min-height:100vh;display:flex;align-items:stretch}
nav.side{position:sticky;top:0;height:100vh;flex:0 0 236px;box-sizing:border-box;padding:20px 12px;background:var(--side);backdrop-filter:blur(24px) saturate(180%);border-right:1px solid var(--line);display:flex;flex-direction:column;gap:24px}
.brand{display:flex;align-items:center;gap:10px;padding:0 8px;font-size:15px;font-weight:600}
.proj{display:flex;align-items:center;gap:10px;min-height:44px;padding:0 10px;border-radius:10px;background:var(--surface);box-shadow:var(--shadow);margin-bottom:6px;font-weight:600}
.pj{width:24px;height:24px;flex:none;border-radius:7px;color:#fff;background:var(--accent);display:grid;place-items:center;font-size:12px;font-weight:700}
.nav{display:flex;align-items:center;gap:10px;min-height:36px;padding:0 10px;border-radius:8px;color:var(--text)!important;font-size:14px}
.nav:hover{background:var(--sel);text-decoration:none!important}.nav.on{background:var(--sel);font-weight:600}
[hidden]{display:none!important}
.badge{min-width:20px;height:20px;padding:0 6px;box-sizing:border-box;border-radius:10px;background:var(--you);color:#fff;font-size:12px;font-weight:600;display:grid;place-items:center}
.foot{margin-top:auto;padding:12px 10px 0;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--text2)}
.foot span{display:flex;align-items:center;gap:8px}
main.view{flex:1;min-width:0;box-sizing:border-box;padding:40px 48px 64px}
.inner{max-width:1040px;margin:0 auto;display:flex;flex-direction:column;gap:24px}
.head{display:flex;flex-direction:column;gap:6px}
.eyebrow{font-size:13px;font-weight:600;color:var(--text2)}
h1{margin:0;font-size:34px;line-height:1.12;font-weight:700;letter-spacing:-0.022em}
h2{margin:0;font-size:20px;font-weight:700;letter-spacing:-0.015em}
h3{margin:0;font-size:15px;font-weight:600}
.lead{margin:4px 0 0;font-size:17px;line-height:1.45;color:var(--text2);max-width:680px}
.panel{background:var(--surface);border-radius:16px;box-shadow:var(--shadow)}
.sec{padding:18px 22px;display:flex;flex-direction:column;gap:8px}
.sec>p{margin:4px 0}
.sec.needs{background:var(--youSoft)}
.muted{color:var(--text2)}.light{font-weight:400;font-size:13px}.small{font-size:13px}.grow{flex:1;min-width:0}
.you{color:var(--you);font-weight:600}.ok{color:var(--done);font-weight:600}
.mono{font:500 12px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--text2);white-space:nowrap}
.guess{font-size:12px;font-weight:600;color:var(--you);border:1px dashed var(--youLine);border-radius:6px;padding:0 6px;white-space:nowrap}
.row-between{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px}
.dot{width:8px;height:8px;border-radius:50%;flex:none;display:inline-block}
.av{width:18px;height:18px;border-radius:50%;display:inline-grid;place-items:center;font-size:10px;font-weight:700;vertical-align:middle}
.owner,.status{display:inline-flex;align-items:center;gap:6px;font-size:12px;white-space:nowrap}
.where{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px}
.phase-name{font-size:22px;font-weight:700;letter-spacing:-0.02em;padding:2px 0}
.bar{min-width:160px;height:8px;border-radius:4px;background:var(--graySoft);overflow:hidden}.bar>div{height:100%;background:var(--done);border-radius:4px}
.since-row{display:flex;gap:12px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
.ico{width:26px;height:26px;border-radius:8px;display:grid;place-items:center;flex:none;font-size:13px;font-weight:700}
.q{padding:12px 0;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:6px}
.qtext{margin:0;font-size:18px;line-height:1.4;font-weight:600}
.dec{display:grid;grid-template-columns:88px 1fr;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.trow{display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:8px}
.trow:hover{background:var(--graySoft)}
.phase{display:flex;flex-direction:column;gap:12px}
.cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(200px,100%),1fr));gap:12px;align-items:start}
.col{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:14px;background:var(--graySoft)}
.colhead{display:flex;align-items:center;gap:8px;padding:4px 4px 2px;font-size:13px;font-weight:600}
.tcard{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;background:var(--surface);box-shadow:var(--shadow)}
.ttitle{font-size:14px;font-weight:500;line-height:1.35}
.err{padding:10px 14px;border-radius:10px;background:var(--youSoft);color:var(--you);font-size:13px}
.topnav{display:none}
@media (max-width:860px){nav.side{display:none}main.view{padding:20px 16px 80px}.topnav{display:flex;gap:4px;max-width:1040px;margin:0 auto 16px}.topnav .nav{width:auto}}
`;

function page(token) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ProjBoard</title>
<style>${CSS}</style>
</head>
<body>
<div class="app">
<nav class="side" aria-label="ProjBoard">
  <div class="brand"><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#0071E3"/><rect x="7" y="8" width="4" height="12" rx="2" fill="#fff"/><rect x="12.5" y="8" width="4" height="8" rx="2" fill="#fff" opacity="0.85"/><rect x="18" y="8" width="4" height="5" rx="2" fill="#fff" opacity="0.7"/></svg>ProjBoard</div>
  <div style="display:flex;flex-direction:column;gap:2px">
    <div class="proj"><span class="pj" id="pj">P</span><span id="pname" class="grow">…</span></div>
    <a class="nav" href="#overview" data-nav="overview"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg><span class="grow">Overview</span><span class="badge" id="badge" hidden></span></a>
    <a class="nav" href="#board" data-nav="board"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 4v16"/><path d="M12 4v10"/><path d="M19 4v6"/></svg>Board</a>
  </div>
  <div class="foot"><span><span class="dot" id="live" style="background:var(--done)"></span><span id="updated">Loading…</span></span><span>Read-only view</span></div>
</nav>
<main class="view"><nav class="topnav" aria-label="Views"><a class="nav" href="#overview" data-nav="overview">Overview</a><a class="nav" href="#board" data-nav="board">Board</a></nav><div id="view"><div class="inner"><p class="muted">Loading the board…</p></div></div></main>
</div>
<script>${RENDER_JS}</script>
<script>
(function(){
  var TOKEN = ${JSON.stringify(token)};
  var board = null, failed = false, shown = '';
  function view(){ return location.hash === '#board' ? 'board' : 'overview'; }
  function draw(){
    if (!board) return;
    var now = Date.now();
    var html = (view() === 'board' ? PB.renderBoard(board, now) : PB.renderOverview(board, now));
    if (failed) html = '<div class="inner"><div class="err">Can\\'t reach the viewer. It may have stopped; run <b>projboard open</b> again.</div></div>' + html;
    if (html !== shown) { document.getElementById('view').innerHTML = html; shown = html; }
    var name = board.project || 'This project';
    document.title = name + ' · ProjBoard';
    document.getElementById('pname').textContent = name;
    document.getElementById('pj').textContent = name.charAt(0).toUpperCase();
    var q = PB.openQuestions(board).length, b = document.getElementById('badge');
    b.hidden = !q; b.textContent = q;
    document.getElementById('updated').textContent = failed ? 'Not connected' : PB.footerText(board, now);
    document.getElementById('live').style.background = failed ? 'var(--you)' : 'var(--done)';
    document.querySelectorAll('[data-nav]').forEach(function(a){ a.classList.toggle('on', a.dataset.nav === view()); });
  }
  function load(){
    fetch('/api/board?t=' + encodeURIComponent(TOKEN), { cache: 'no-store' })
      .then(function(r){ if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(data){ board = data.board || { project: data.project, tasks: [] }; failed = false; draw(); })
      .catch(function(){ failed = true; draw(); });
  }
  window.addEventListener('hashchange', function(){ shown = ''; draw(); window.scrollTo(0, 0); });
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) load(); });
  // Re-read only while the tab is visible, so a forgotten tab lets the server stop.
  setInterval(function(){ if (!document.hidden) load(); }, ${POLL_MS});
  load();
})();
</script>
</body>
</html>`;
}

module.exports = { page, POLL_MS };
