// Saved places from Google Takeout ("Maps (your places)" → Saved Places.json, and "Saved" → one .csv per list).
// Stored locally (kv 'saved'), shown as their own map layer, linked to your visits, included in save files.
window.MTSaved = function (C) {
  const { S, DB, esc, settings, saveSettings, go } = C;
  const L = window.L;
  let items = []; // {id, name, list, note, addr, lat, lng, url, date, cid, found}
  let layer = null, byP = new Map(), linkOf = new Map(), marks = new Map();
  const COLORS = ['#eab308', '#e11d48', '#10b981', '#8b5cf6', '#0ea5e9', '#f97316', '#14b8a6', '#ec4899', '#84cc16', '#64748b'];
  const lists = () => { const m = new Map(); for (const x of items) m.set(x.list, (m.get(x.list) || 0) + 1); return [...m.entries()]; };
  const colorOf = (list) => { const i = lists().findIndex(([n]) => n === list); return COLORS[(i < 0 ? 0 : i) % COLORS.length]; };

  async function load() { items = (await DB.get('kv', 'saved')) || []; link(); }
  async function store() { if (items.length) await DB.put('kv', 'saved', items); else await DB.del('kv', 'saved'); link(); }
  async function setAll(arr) { items = Array.isArray(arr) ? arr : []; await store(); }

  // ---------- reading Takeout files ----------
  const num = (s) => (s == null || s === '' ? NaN : +s);
  function coordsFromUrl(u) {
    if (!u) return null;
    const pats = [/[?&](?:q|query|ll|center)=(-?\d{1,3}\.\d+)\s*,\s*\+?(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/, /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/, /\/(?:search|place|dir)\/(-?\d{1,3}\.\d+),\+?(-?\d{1,3}\.\d+)/];
    for (const p of pats) { const m = p.exec(decodeURIComponent(u.replace(/\+/g, ' ')).replace(/ /g, '+')) || p.exec(u); if (m) { const lat = +m[1], lng = +m[2]; if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)) return [lat, lng]; } }
    return null;
  }
  function cidFromUrl(u) {
    if (!u) return '';
    let m = /[?&]cid=(\d+)/.exec(u); if (m) return m[1];
    m = /0x[0-9a-f]+:0x([0-9a-f]+)/i.exec(u);
    if (m) { try { return BigInt('0x' + m[1]).toString(); } catch {} }
    return '';
  }
  function parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }
  function fromCsv(text, list) {
    const rows = parseCsv(text);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...names) => head.findIndex((h) => names.includes(h));
    const iT = col('title', 'name'), iN = col('note', 'notes'), iU = col('url', 'google maps url'), iC = col('comment', 'comments'), iTag = col('tags');
    if (iU < 0 && iT < 0) return [];
    const out = [];
    for (let r of rows.slice(1)) {
      // a URL with unquoted commas in it (…/@lat,lng,17z…) spills into the next columns: join it back
      if (iU >= 0 && r.length > head.length) { const extra = r.length - head.length; r = [...r.slice(0, iU), r.slice(iU, iU + extra + 1).join(','), ...r.slice(iU + extra + 1)]; }
      const url = iU >= 0 ? (r[iU] || '').trim() : '';
      const ll = coordsFromUrl(url);
      const name = (iT >= 0 ? r[iT] : '').trim() || (ll ? 'Dropped pin' : '');
      if (!name && !url) continue;
      const note = [iN >= 0 ? r[iN] : '', iC >= 0 ? r[iC] : '', iTag >= 0 && r[iTag] ? 'Tags: ' + r[iTag] : ''].map((s) => (s || '').trim()).filter(Boolean).join(' · ');
      out.push({ name, list, note, addr: '', lat: ll ? ll[0] : null, lng: ll ? ll[1] : null, url, cid: cidFromUrl(url) });
    }
    return out;
  }
  function fromGeoJson(j, list) {
    const out = [];
    for (const f of j.features || []) {
      const pr = f.properties || {}, loc = pr.location || pr.Location || {};
      const url = pr.google_maps_url || pr['Google Maps URL'] || '';
      let lat = null, lng = null;
      const g = f.geometry && f.geometry.coordinates;
      if (g && (num(g[0]) || num(g[1]))) { lng = num(g[0]); lat = num(g[1]); }
      const gc = loc['Geo Coordinates'];
      if (lat == null && gc && (num(gc.Latitude) || num(gc.Longitude))) { lat = num(gc.Latitude); lng = num(gc.Longitude); }
      if (lat == null) { const ll = coordsFromUrl(url); if (ll) [lat, lng] = ll; }
      const addr = loc.address || loc.Address || '';
      const name = loc.name || loc['Business Name'] || pr.Title || pr.name || addr || (lat != null ? 'Dropped pin' : '');
      if (!name && !url) continue;
      const date = pr.date || pr.Published || pr.Updated || '';
      out.push({ name: String(name), list, note: String(pr.Comment || pr.comment || ''), addr: String(addr), lat, lng, url, cid: cidFromUrl(url), date: date ? String(date).slice(0, 10) : '' });
    }
    return out;
  }
  const isSavedJson = (j) => j && j.type === 'FeatureCollection' && Array.isArray(j.features);
  const listName = (fname) => { const n = fname.replace(/\.(csv|json)$/i, '').trim(); return /^saved places$/i.test(n) ? 'Starred places' : n || 'Saved'; };

  // Read Takeout files; each list replaces its earlier import. Returns a summary.
  async function importFiles(files) {
    const got = [];
    for (const f of files) {
      const text = await f.text();
      if (/\.csv$/i.test(f.name)) { const r = fromCsv(text, listName(f.name)); if (r.length) got.push([listName(f.name), r]); continue; }
      let j; try { j = JSON.parse(text); } catch { continue; }
      if (isSavedJson(j)) { const r = fromGeoJson(j, listName(f.name)); if (r.length) got.push([listName(f.name), r]); }
    }
    if (!got.length) throw new Error('No saved places found. Choose “Saved Places.json” from Takeout → Maps (your places), or the .csv lists from Takeout → Saved.');
    const replaced = new Set(got.map(([n]) => n));
    const keep = items.filter((x) => !replaced.has(x.list));
    const prevFound = new Map(items.filter((x) => x.found).map((x) => [x.list + '|' + x.name + '|' + x.url, x]));
    let n = 0;
    for (const [, arr] of got) {
      const seen = new Set();
      for (const x of arr) {
        const k = x.cid || x.url || x.name + '|' + x.lat + '|' + x.lng;
        if (seen.has(k)) continue; seen.add(k);
        const old = prevFound.get(x.list + '|' + x.name + '|' + x.url);
        if (x.lat == null && old) Object.assign(x, { lat: old.lat, lng: old.lng, addr: x.addr || old.addr, found: old.found, gid: old.gid });
        x.id = 's' + Math.random().toString(36).slice(2, 9);
        keep.push(x); n++;
      }
    }
    items = keep;
    await store();
    return { added: n, lists: got.map(([name, arr]) => ({ name, n: arr.length })), noLoc: items.filter((x) => x.lat == null).length };
  }

  // ---------- linking to your timeline places ----------
  function link() {
    byP = new Map(); linkOf = new Map();
    const D = S.data;
    if (!D || !items.length) return;
    const cell = (lat, lng) => Math.floor(lat * 100) + ':' + Math.floor(lng * 100);
    const grid = new Map();
    D.places.forEach((pl, p) => { const k = cell(pl.lat, pl.lng); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); });
    const byGid = new Map(); D.places.forEach((pl, p) => pl.id && byGid.set(pl.id, p));
    for (const x of items) {
      let best = x.gid && byGid.has(x.gid) ? byGid.get(x.gid) : -1, bd = best >= 0 ? 0 : 0.1; // within 100 m
      if (best < 0 && x.lat != null) {
        const cy = Math.floor(x.lat * 100), cx = Math.floor(x.lng * 100);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of grid.get((cy + a) + ':' + (cx + b)) || []) {
          const pl = D.places[p]; const d = C.km(x.lat, x.lng, pl.lat, pl.lng);
          // prefer the most visited place among those very close
          if (d < bd || (best >= 0 && d < 0.1 && (S.A.stats[p] || {}).n > ((S.A.stats[best] || {}).n || 0) && d < bd + 0.03)) { bd = d; best = p; }
        }
      }
      if (best >= 0) {
        if (S.mergedInto && S.mergedInto.has(best)) best = S.mergedInto.get(best);
        linkOf.set(x.id, best);
        if (!byP.has(best)) byP.set(best, []);
        byP.get(best).push(x);
      }
    }
  }
  const visits = (x) => { const p = linkOf.get(x.id); return p == null ? 0 : ((S.A && S.A.stats[p]) || {}).n || 0; };

  // ---------- map layer ----------
  const on = () => settings.saved !== false;
  function popupHtml(x) {
    const p = linkOf.get(x.id), n = visits(x);
    return `<div class="svpop"><b>★ ${esc(x.name)}</b><div class="small" style="color:${colorOf(x.list)}">${esc(x.list)}</div>${x.addr ? `<div class="small">${esc(x.addr)}</div>` : ''}${x.note ? `<div class="small" style="margin-top:3px">“${esc(x.note)}”</div>` : ''}<div class="small" style="margin-top:4px">${p != null ? `<a href="#/place/${p}">Visited ${n} time${n === 1 ? '' : 's'} →</a>` : 'Not in your timeline'}${x.url ? ` · <a href="${esc(x.url)}" target="_blank" rel="noopener">Google Maps ↗</a>` : ''}</div>${x.found ? '<div class="small muted">Location found by Google search</div>' : ''}</div>`;
  }
  function draw() {
    const map = C.map();
    if (!map) return;
    if (!layer) { map.createPane('saved').style.zIndex = 615; layer = L.layerGroup().addTo(map); let t; map.on('moveend zoomend', () => { clearTimeout(t); t = setTimeout(draw, 150); }); }
    layer.clearLayers(); marks.clear();
    // the ★ Saved switch sits with the map buttons once there's something to show
    const ctl = map.getContainer().querySelector('.maptype');
    if (ctl) {
      let btn = ctl.querySelector('[data-saved]');
      if (items.length && !btn) { btn = document.createElement('button'); btn.dataset.saved = ''; btn.className = 'tagbtn'; btn.title = 'Show your saved and starred places from Google Maps'; btn.textContent = '★ Saved'; ctl.appendChild(btn); }
      if (!items.length && btn) btn.remove();
      if (btn) btn.classList.toggle('on', on());
    }
    if (!on() || !items.length || !S.data) return;
    const b = map.getBounds().pad(0.2);
    const vis = items.filter((x) => x.lat != null && b.contains([x.lat, x.lng]));
    vis.sort((a, c) => visits(c) - visits(a));
    for (const x of vis.slice(0, 600)) {
      const m = L.marker([x.lat, x.lng], { pane: 'saved', icon: L.divIcon({ className: 'svstar', html: `<span style="color:${colorOf(x.list)}">★</span>`, iconSize: [18, 18], iconAnchor: [9, 9] }) });
      m.bindTooltip(`★ ${esc(x.name)}<br><span class="small">${esc(x.list)}${visits(x) ? ' · visited ' + visits(x) + '×' : ''}</span>`);
      m.bindPopup(() => popupHtml(x), { maxWidth: 260 });
      m.addTo(layer);
      marks.set(x.id, m);
    }
  }
  function toggle() { settings.saved = !on(); saveSettings(); draw(); return on(); }
  function show(id) {
    const x = items.find((y) => y.id === id); if (!x || x.lat == null) return;
    if (!on()) { settings.saved = true; saveSettings(); C.setBase(); }
    const map = C.map();
    map.once('moveend', () => setTimeout(() => { draw(); const mk = marks.get(x.id); if (mk) mk.openPopup(); }, 200));
    map.flyTo([x.lat, x.lng], Math.max(map.getZoom(), 16), { duration: 0.8 });
  }

  // ---------- sidebar ----------
  function rowHtml(x) {
    const n = visits(x);
    return `<div class="row svrow" data-act="sv-show" data-id="${x.id}"><span class="dot" style="background:${colorOf(x.list)}"></span><div class="main"><div class="t">★ ${esc(x.name)}</div><div class="s">${esc(x.list)}${x.addr ? ' · ' + esc(x.addr) : ''}${x.note ? ' · “' + esc(x.note) + '”' : ''}${x.lat == null ? ' · <span class="warn">no location in the file</span>' : ''}</div></div><div class="r">${n ? `<span class="plink" data-go="place/${linkOf.get(x.id)}">${n} visit${n === 1 ? '' : 's'}</span>` : '<span class="muted small">not visited</span>'}</div></div>`;
  }
  let filt = { list: '', visited: '' }, msg = '';
  function view(arg) {
    if (arg && arg !== 'all') filt.list = arg === '*' ? '' : arg;
    const ls = lists();
    let h = `<div class="view">${C.backBar()}<h2>★ Saved places</h2>`;
    if (!items.length) {
      h += `<p>Bring in the places you've starred or saved in Google Maps. In <b>Google Takeout</b> (takeout.google.com) choose <b>Maps (your places)</b> for <i>Saved Places.json</i>, and <b>Saved</b> for your lists (one .csv each, such as <i>Favourite places.csv</i> and <i>Want to go.csv</i>).</p><button class="primary" data-act="sv-import">Import saved places…</button></div>`;
      C.side().innerHTML = h; draw(); return;
    }
    let list = items.filter((x) => (!filt.list || x.list === filt.list) && (!filt.visited || (filt.visited === 'yes' ? visits(x) > 0 : visits(x) === 0)));
    const visitedN = items.filter((x) => visits(x) > 0).length;
    h += `<div class="sub">${items.length.toLocaleString()} saved in ${ls.length} list${ls.length === 1 ? '' : 's'} · ${visitedN.toLocaleString()} you've been to</div>`;
    h += `<div class="chips">${[['', 'All lists', items.length], ...ls.map(([n, c]) => [n, n, c])].map(([k, n, c]) => `<span class="chip ${filt.list === k ? 'on' : ''}" data-act="sv-list" data-l="${esc(k)}">${k ? `<span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${colorOf(k)};margin-right:5px"></span>` : ''}${esc(n)} <span class="muted">${c}</span></span>`).join('')}</div>`;
    h += `<div class="chips">${[['', 'Any'], ['yes', 'Been there'], ['no', 'Not yet']].map(([k, n]) => `<span class="chip ${filt.visited === k ? 'on' : ''}" data-act="sv-vis" data-v="${k}">${n}</span>`).join('')}</div>`;
    if (msg) { h += `<div class="note small">${msg}</div>`; msg = ''; }
    const noLoc = items.filter((x) => x.lat == null).length;
    if (noLoc) h += `<div class="note small">${noLoc} saved place${noLoc === 1 ? ' has' : 's have'} no location in Google's file (Takeout's lists only give a link). ${settings.key ? `<button class="link" data-act="sv-find">Find ${noLoc === 1 ? 'it' : 'them'} with Google</button> (one place search each, by name).` : 'Add a Google API key in Settings to look them up by name.'}</div>`;
    list.sort((a, b) => visits(b) - visits(a) || a.name.localeCompare(b.name));
    h += `<div class="list">${list.slice(0, 400).map(rowHtml).join('')}</div>${list.length > 400 ? `<div class="small muted">Showing 400 of ${list.length}. Pick a list above to narrow it down.</div>` : ''}`;
    h += `<div style="margin-top:10px"><button data-act="sv-import">Import more…</button></div></div>`;
    C.side().innerHTML = h;
    C.clearMap();
    const ll = list.filter((x) => x.lat != null).map((x) => [x.lat, x.lng]);
    if (ll.length) C.fit(ll, 13);
    draw();
  }
  // a note on a place's own page
  function placeNote(p) {
    const xs = byP.get(p);
    if (!xs || !xs.length) return '';
    return `<div class="note small svnote">${xs.map((x) => `★ Saved in <b style="color:${colorOf(x.list)}">${esc(x.list)}</b>${x.name ? ` as “${esc(x.name)}”` : ''}${x.note ? `: ${esc(x.note)}` : ''}`).join('<br>')}</div>`;
  }
  function searchHtml(q) {
    const f = C.fold(q);
    const hits = items.filter((x) => C.fold(x.name + ' ' + x.note + ' ' + x.addr + ' ' + x.list).includes(f)).slice(0, 40);
    return hits.length ? `<h3>Saved places</h3><div class="list">${hits.map(rowHtml).join('')}</div>` : '';
  }
  function overviewLink() {
    if (!items.length) return '';
    const v = items.filter((x) => visits(x) > 0).length;
    return `<div><button class="link" data-go="saved">★ ${items.length.toLocaleString()} saved places from Google Maps (${v.toLocaleString()} visited) →</button></div>`;
  }
  async function findMissing(progress) {
    const todo = items.filter((x) => x.lat == null);
    let ok = 0, i = 0;
    for (const x of todo) {
      progress(`Looking up ${++i} of ${todo.length}…`);
      try {
        const r = await C.G.textSearch(x.name + (x.addr ? ', ' + x.addr : ''));
        if (r[0]) { Object.assign(x, { lat: r[0].lat, lng: r[0].lng, addr: x.addr || r[0].desc, gid: r[0].gid, found: true }); ok++; }
      } catch (e) { progress(e.message); break; }
    }
    await store();
    return { ok, of: todo.length };
  }
  async function act(a, t) {
    if (a === 'sv-show') { show(t.dataset.id); return; }
    if (a === 'sv-list') { filt.list = t.dataset.l; view(); return; }
    if (a === 'sv-vis') { filt.visited = t.dataset.v; view(); return; }
    if (a === 'sv-import') { pick((r) => { msg = summary(r); C.redrawMap(); view(); }); return; }
    if (a === 'sv-find') { t.disabled = true; const r = await findMissing((s) => (t.textContent = s)); t.textContent = `Found ${r.ok} of ${r.of}.`; setTimeout(view, 1200); }
  }
  function pick(done, fail) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = '.json,.csv,application/json,text/csv';
    inp.onchange = async () => { try { done(await importFiles([...inp.files])); } catch (e) { (fail || alert)(e.message); } };
    inp.click();
  }
  const summary = (r) => `Imported ${r.added.toLocaleString()} saved places: ${r.lists.map((l) => `${esc(l.name)} (${l.n})`).join(', ')}.${r.noLoc ? ` ${r.noLoc} have no location in the file; open ★ Saved places to look them up.` : ''}`;
  function settingsHtml() {
    const ls = lists();
    return `<div class="field"><label>Saved places from Google Maps</label><div class="small muted">Your starred places and saved lists (Favourites, Want to go, your own lists) from <b>Google Takeout</b>: <i>Maps (your places) → Saved Places.json</i> and <i>Saved → *.csv</i>. Choose several files at once. They show as ★ on the map and are linked to the places you've been.</div>
      <div style="margin-top:6px">${items.length ? `<b>${items.length.toLocaleString()}</b> saved in ${ls.map(([n, c]) => `${esc(n)} (${c})`).join(', ')}. <button class="link" data-act="sv-open">Show them</button><br>` : ''}<button data-act="sv-import">Import saved places…</button>${items.length ? ' <button data-act="sv-clear">Remove saved places</button>' : ''} <span id="svmsg" class="small muted"></span></div></div>`;
  }
  return { load, setAll, all: () => items, importFiles, isSavedJson, fromCsv, fromGeoJson, coordsFromUrl, cidFromUrl, link, draw, toggle, on, view, placeNote, searchHtml, overviewLink, act, pick, summary, settingsHtml, findMissing, linkOf: () => linkOf, show };
};
