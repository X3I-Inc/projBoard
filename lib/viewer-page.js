'use strict';

const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const CSS = read('viewer.css');
const RENDER_JS = read('viewer-render.js');
const CLIENT_JS = read('viewer-client.js');
const POLL_MS = 3000;

const icon = (body) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

// The page follows docs/designs/projboard-v1-mockup.html: same sidebar, cards and
// views, with the Demo box swapped for a dark mode switch in the sidebar.
function page(token, nonce = '') {
  const n = nonce ? ` nonce="${nonce}"` : '';
  const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ProjBoard</title>
<style>${CSS}</style>
</head>
<body>
<div class="pb" id="root">
<div class="app">
<nav class="side" aria-label="ProjBoard">
  <div class="side-logo" style="display:flex;align-items:center;gap:10px;padding:0 8px">
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="7" fill="#0071E3"/><rect x="7" y="8" width="4" height="12" rx="2" fill="#fff"/><rect x="12.5" y="8" width="4" height="8" rx="2" fill="#fff" opacity="0.85"/><rect x="18" y="8" width="4" height="5" rx="2" fill="#fff" opacity="0.7"/></svg>
    <span style="font-size:15px;font-weight:600;letter-spacing:-0.01em">ProjBoard</span>
  </div>
  <div class="side-main" style="display:flex;flex-direction:column;gap:2px">
    <details class="sw" id="sw">
      <summary aria-label="Switch project"><span class="pj" id="pj" style="background:#0071E3">P</span><span id="pname" style="flex:1;font-size:14px;font-weight:600">…</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text2)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 9 5-5 5 5"/><path d="m7 15 5 5 5-5"/></svg></summary>
      <div class="menu">
        <span style="padding:6px 10px 4px;font-size:11px;font-weight:600;color:var(--text2)">Switch project</span>
        <div id="menu-list" style="display:flex;flex-direction:column;gap:2px"></div>
      </div>
    </details>
    <a class="nav" data-go="overview" data-nav="overview">
      ${icon('<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>')}Overview</a>
    <a class="nav" data-go="decisions" data-nav="decisions">
      ${icon('<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.1A8 8 0 1 1 20 12z"/><path d="M9.8 9.6a2.3 2.3 0 0 1 4.4.9c0 1.5-2.2 1.9-2.2 3.1"/><circle cx="12" cy="16.4" r="0.6" fill="var(--accent)"/>')}
      <span style="flex:1">Decisions</span><span class="badge" id="nav-badge" style="display:none"></span></a>
    <a class="nav" data-go="timeline" data-nav="timeline">
      ${icon('<path d="M4 6h9"/><path d="M8 12h10"/><path d="M12 18h8"/>')}Timeline</a>
    <a class="nav" data-go="structure" data-nav="structure">
      ${icon('<rect x="3" y="3.5" width="7" height="6" rx="1.5"/><rect x="14" y="3.5" width="7" height="6" rx="1.5"/><rect x="8.5" y="14.5" width="7" height="6" rx="1.5"/><path d="M10 6.5h4"/><path d="M6.5 9.5v2.5h5.5v2.5"/>')}Structure</a>
  </div>
  <div class="side-setup" style="display:flex;flex-direction:column;gap:2px">
    <span style="padding:0 10px 6px;font-size:11px;font-weight:600;color:var(--text2)">Setup</span>
    <a class="nav" data-go="mapped" data-nav="mapped">
      ${icon('<path d="M9 4 4 6v14l5-2 6 2 5-2V4l-5 2-6-2z"/><path d="M9 4v14"/><path d="M15 6v14"/>')}<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">What Claude mapped</span><span class="badge" id="mapped-badge" style="display:none" title="Guesses waiting for you to check"></span></a>
    <a class="nav" data-go="file" data-nav="file">
      ${icon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="m10 13-2 2 2 2"/><path d="m14 13 2 2-2 2"/>')}board.json</a>
  </div>
  <div class="side-foot" style="margin-top:auto;display:flex;flex-direction:column;gap:8px">
    <button class="nav" id="dark" type="button">${icon('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>')}<span id="dark-label">Dark mode</span></button>
    <button class="ghost btn" id="tour-again" type="button" data-act="tourstart" style="align-self:flex-start;margin-left:2px;font-size:12px"><span class="tour-again-long">Show the tour again</span><span class="tour-again-short">Tour</span></button>
    <div class="side-status" style="padding:12px 10px 0;border-top:1px solid var(--line);display:flex;align-items:center;gap:8px;font-size:12px;color:var(--text2)">
      <span class="dot" id="live" style="background:var(--done)"></span><span id="updated">Loading…</span>
    </div>
  </div>
</nav>
<main class="view"><nav class="topnav" aria-label="Views"><a class="nav" data-go="overview" data-nav="overview">Overview</a><a class="nav" data-go="decisions" data-nav="decisions">Decisions</a><a class="nav" data-go="timeline" data-nav="timeline">Timeline</a><a class="nav" data-go="structure" data-nav="structure">Structure</a><a class="nav" data-go="mapped" data-nav="mapped">Mapped</a></nav><div id="view"><div class="inner"><p class="muted">Loading the board…</p></div></div></main>
</div>
<div class="toast" id="toast" role="status"></div>
<div class="tour" id="tour" hidden><div class="tour-ring" id="tour-ring"></div><div id="tour-box"></div></div>
</div>
<script${n}>window.PB_CONFIG = ${JSON.stringify({ token, pollMs: POLL_MS })};</script>
<script${n}>${safe(RENDER_JS)}</script>
<script${n}>${safe(CLIENT_JS)}</script>
</body>
</html>`;
}

module.exports = { page, POLL_MS };
