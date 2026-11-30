// Manual entries: homes, jobs, holidays and events you add yourself (for times before tracking, or gaps).
// Stored locally in IndexedDB (kv 'manual'), included in backups and phone packs.
window.MTManual = function (C) {
  const { S, DB, esc, DAY } = C;
  const L = window.L;
  const KINDS = {
    home: ['Home', '#1f9d6b', 'e.g. Flat on King Street'],
    work: ['Job', '#3b6fd8', 'e.g. Barclays, Leeds'],
    school: ['School / study', '#7c3aed', 'e.g. University of Leeds'],
    holiday: ['Holiday / trip', '#f0a30a', 'e.g. Majorca with the family'],
    event: ['Event', '#0d9488', 'e.g. Concert, festival, big day out'],
    life: ['Life event', '#e11d48', 'e.g. Mum\'s birthday'],
  };
  // life events: [icon, label, name hint, remembered every year by default]
  const LIFE = {
    birthday: ['🎂', 'Birthday', "e.g. Mum's birthday", true],
    wedding: ['💍', 'Wedding', 'e.g. Our wedding', true],
    engagement: ['💞', 'Engagement', 'e.g. Engaged!', false],
    anniversary: ['❤️', 'Anniversary', 'e.g. First date', true],
    baby: ['👶', 'New baby', 'e.g. Ella was born', true],
    graduation: ['🎓', 'Graduation', 'e.g. Graduated from Leeds', false],
    pet: ['🐾', 'New pet', 'e.g. Adopted Miso', false],
    move: ['📦', 'Moving day', 'e.g. Moved to Edinburgh', false],
    loss: ['🕯️', 'In memory', 'e.g. Grandad', true],
    other: ['⭐', 'Other', 'e.g. Passed my driving test', false],
  };
  const LANE = { home: 18, work: 40, school: 40, holiday: 62, event: 62, life: 84 };
  const lifeOf = (e) => LIFE[e.life] || LIFE.other;
  const icon = (e) => (e.kind === 'life' ? lifeOf(e)[0] : '✎');
  const md = (d) => { const x = new Date(d * DAY); return [x.getUTCMonth(), x.getUTCDate()]; };
  // whole years since a life event if day d is its anniversary, else 0
  const yearsOn = (e, d) => { const a = md(e.d0), b = md(d); return a[0] === b[0] && a[1] === b[1] && d > e.d0 ? new Date(d * DAY).getUTCFullYear() - new Date(e.d0 * DAY).getUTCFullYear() : 0; };
  const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const annivText = (e, n) => (e.life === 'birthday' || e.life === 'baby' ? `${ord(n)} birthday` : `${n} year${n === 1 ? '' : 's'}`);
  let list = [];
  let dismissed = [];

  async function load() {
    S.manual = list = (await DB.get('kv', 'manual')) || [];
    dismissed = (await DB.get('kv', 'manualDismissed')) || [];
  }
  async function save() {
    list.sort((a, b) => a.d0 - b.d0);
    await DB.put('kv', 'manual', list);
    await DB.put('kv', 'manualDismissed', dismissed);
    S.searchIdx = null; S.suggest = null;
  }

  const byId = (id) => list.find((e) => e.id === id);
  // yearly life events (birthdays etc.) don't stretch the timeline back to the year they started
  const extent = () => list.reduce((r, e) => (e.kind === 'life' && e.yearly ? r : [Math.min(r[0], e.d0), Math.max(r[1], e.d1)]), [Infinity, -Infinity]);
  const kindOf = (e) => KINDS[e.kind] || KINDS.event;
  const dates = (e) => (e.d1 > e.d0 ? `${C.fmtDay(e.d0)} – ${C.fmtDay(e.d1)}` : C.fmtDay(e.d0));
  const placeText = (e) => {
    if (e.label) return e.label;
    if (e.lat == null) return '';
    const i = S.geo(e.lat, e.lng);
    return [i.town, i.country].filter(Boolean).join(', ');
  };
  const covering = (d) => list.filter((e) => d >= e.d0 && d <= e.d1);

  // ---------- timeline strip ----------
  function stripBars(parts, x, s0, s1) {
    for (const e of list) {
      if (e.kind === 'life') {
        const k = kindOf(e), lf = lifeOf(e);
        const mk = (d, rep, n) => parts.push(`<div class="lifemk${rep ? ' rep' : ''}" data-go="manual/${e.id}${e.yearly ? '/' + d : ''}" style="left:${x(d) - 10}px;top:${LANE.life}px;--mc:${k[1]}" title="${esc(lf[0] + ' ' + e.title)} · ${C.fmtDay(d)}${n ? ' · ' + annivText(e, n) : ''}">${lf[0]}</div>`);
        if (e.d1 > e.d0 && !e.yearly) { const l = x(e.d0); parts.push(`<div class="bar manual" data-go="manual/${e.id}" data-d0="${e.d0}" data-d1="${e.d1}" style="left:${l}px;width:${Math.max(4, x(e.d1 + 1) - l)}px;top:${LANE.life}px;--mc:${k[1]}" title="${esc(e.title)} · ${dates(e)}">${esc(lf[0] + ' ' + e.title)}</div>`); continue; }
        if (e.d0 >= s0 && e.d0 <= s1) mk(e.d0, false, 0);
        if (e.yearly && s0 != null) {
          const [m, dd] = md(e.d0);
          for (let y = Math.max(new Date(e.d0 * DAY).getUTCFullYear() + 1, new Date(s0 * DAY).getUTCFullYear()); y <= new Date(s1 * DAY).getUTCFullYear(); y++) {
            const d = Date.UTC(y, m, dd) / DAY;
            if (d >= s0 && d <= s1) mk(d, true, yearsOn(e, d));
          }
        }
        continue;
      }
      const l = x(e.d0), w = Math.max(4, x(e.d1 + 1) - l);
      const k = kindOf(e);
      parts.push(`<div class="bar manual" data-go="manual/${e.id}" data-d0="${e.d0}" data-d1="${e.d1}" style="left:${l}px;width:${w}px;top:${LANE[e.kind] || 62}px;--mc:${k[1]}" title="✎ ${esc(e.title)} · added by you · ${dates(e)}">${w > 40 ? '✎ ' + esc(e.title) : ''}</div>`);
    }
  }

  // ---------- lists ----------
  const rowFor = (e) => C.rowHtml({ go: 'manual/' + e.id, dot: kindOf(e)[1], t: icon(e) + ' ' + esc(e.title), s: esc([dates(e), e.kind === 'life' ? lifeOf(e)[1] + (e.yearly ? ', every year' : '') : '', placeText(e)].filter(Boolean).join(' · ')), r: '<span class="small muted">added by you</span>' });
  const ofKind = (...k) => list.filter((e) => k.includes(e.kind));
  // adding (✎ Add) and photo suggestions (📷 Suggestions) both live in the top bar now
  function overviewHtml() { return ''; }


  // ---------- detail view ----------
  function view(arg) {
    const [id, dArg] = String(arg).split('/');
    const e = byId(id);
    if (!e) return C.go('');
    if (e.kind === 'life' && e.yearly) return viewYearly(e, dArg === undefined || dArg === '' ? null : +dArg);
    const k = kindOf(e);
    const dc = C.daysWithData();
    const tracked = [];
    for (let d = e.d0; d <= e.d1 && tracked.length < 400; d++) if (dc.get(d)) tracked.push(d);
    const photos = C.X().photosBetween(e.d0 * DAY, (e.d1 + 1) * DAY);
    let h = `<div class="view">${C.backBar()}<span class="pill" style="background:${k[1]}">${e.kind === 'life' ? lifeOf(e)[0] + ' ' + lifeOf(e)[1] : k[0]} · added by you</span><h2>${esc(e.title)}</h2>`;
    h += `<div class="sub">${C.fmtDayLong(e.d0)}${e.d1 > e.d0 ? ' – ' + C.fmtDayLong(e.d1) + ' · ' + C.fmtSpan(e.d0, e.d1) : ''}${placeText(e) ? '<br>' + esc(placeText(e)) : ''}</div>`;
    if (e.kind === 'life' && e.yearly) {
      const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY);
      const [m, dd] = md(e.d0); let y = new Date(today * DAY).getUTCFullYear(); let nx = Date.UTC(y, m, dd) / DAY; if (nx < today) nx = Date.UTC(++y, m, dd) / DAY;
      const n = yearsOn(e, nx);
      h += `<div class="note">🔁 Remembered every year${n ? `. Next: <b>${C.fmtDayLong(nx)}</b>${nx === today ? ' (today!)' : ''}, ${annivText(e, n)}` : ''}.</div>`;
    }
    if (e.kind === 'holiday' || e.kind === 'event' || e.kind === 'school' || e.kind === 'work' || e.kind === 'home') h += `<div class="tripnav"><button data-act="day" data-d="${e.d0 - 1}" title="The day before (←)">◀ ${C.fmtDay(e.d0 - 1)}</button><button data-act="day" data-d="${e.d1 + 1}" title="The day after (→)">${C.fmtDay(e.d1 + 1)} ▶</button></div>`;
    if (e.note) h += `<div class="note">${esc(e.note).replace(/\n/g, '<br>')}</div>`;
    h += `<div style="display:flex;gap:8px;margin:8px 0"><button data-act="m-edit" data-id="${e.id}">Edit</button><button data-act="m-del" data-id="${e.id}">Delete</button>${e.kind === 'holiday' && legsOf(e).length > 1 ? `<button data-act="m-split" data-id="${e.id}" title="Your photos from these dates were taken in more than one place">✂ Split by place (${legsOf(e).length})</button>` : ''}${e.splitOf ? `<button data-act="m-join" data-id="${e.id}" title="Put the split parts back together as “${esc(e.splitOf.title)}”">⤺ Join back</button>` : ''}${e.lat != null ? `<a class="small" style="align-self:center" href="https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}${e.gid ? '&query_place_id=' + encodeURIComponent(e.gid) : ''}" target="_blank" rel="noopener">Open in Google Maps ↗</a>` : ''}</div>`;
    h += C.X().galleryHtml(photos, 'Your photos from these dates');
    if (tracked.length) h += `<h3>Days with location history</h3><div class="list">` + tracked.slice().reverse().slice(0, 200).map((d) => C.rowHtml({ go: 'day/' + C.isoDay(d), t: C.fmtDayLong(d), r: `${dc.get(d)} visits` })).join('') + `</div>`;
    else h += `<div class="small muted" style="margin-top:8px">No location history was recorded on these dates.</div>`;
    h += `</div>`;
    C.side().innerHTML = h;
    C.clearMap();
    const ll = [];
    if (e.kind === 'home' && e.lat != null && C.homesChain) { C.homesChain('m:' + e.id); ll.push([e.lat, e.lng]); }
    else if (e.lat != null) { pin(e).addTo(C.layer()); ll.push([e.lat, e.lng]); if (window.MT && MT.addTagAt) MT.addTagAt('m:' + e.id, e.lat, e.lng, e.title, 'manual/' + e.id); }
    C.X().photoMarkers(photos);
    for (const x of photos) if (x.g) ll.push(x.g);
    if (ll.length) C.fit(ll, 13);
    S.sel = [e.d0, e.d1];
    C.revealInStrip(e.d0, e.d1);
  }
  // ---------- a life event remembered every year ----------
  // The chosen year first (where you were and that day's photos), then every other year in date order.
  const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY);
  function occurrences(e) {
    const [m, dd] = md(e.d0), out = [e.d0];
    const end = Math.max(today(), (C.daysWithData && Math.max(0, ...C.daysWithData().keys())) || 0);
    for (let y = new Date(e.d0 * DAY).getUTCFullYear() + 1; ; y++) { const d = Date.UTC(y, m, dd) / DAY; if (d > end) break; out.push(d); }
    return out;
  }
  function dayInfo(d) {
    const vs = C.visitsInDays(d, d), by = new Map();
    for (const v of vs) { const ms = Math.min(v.e, (d + 1) * DAY) - Math.max(v.s, d * DAY); by.set(v.p, (by.get(v.p) || 0) + Math.max(1, ms)); }
    const top = [...by.entries()].sort((a, b) => b[1] - a[1]);
    const name = (p) => { const n = C.visitName(vs.find((v) => v.p === p)); const t = S.info && S.info[p] && S.info[p].town; return t && n !== t && !String(n).includes(t) ? n + ', ' + t : n; };
    const photos = C.X().photosBetween(d * DAY, (d + 1) * DAY);
    let where = top.length ? name(top[0][0]) : '';
    if (!where) { const g = photos.find((x) => x.g); const i = g && S.geo ? S.geo(g.g[0], g.g[1]) : null; if (i && i.town) where = i.town + ' (from your photos)'; }
    return { d, vs, top, photos, where, more: top.length - 1 };
  }
  function viewYearly(e, dSel) {
    const k = kindOf(e), occ = occurrences(e);
    const t = today();
    if (dSel == null || !occ.includes(dSel)) dSel = occ.filter((d) => d <= t).pop() ?? occ[0]; // default: the latest one so far
    const label = (d) => (d === e.d0 ? (e.life === 'birthday' || e.life === 'baby' ? 'Born' : 'The day itself') : annivText(e, yearsOn(e, d)));
    const yr = (d) => new Date(d * DAY).getUTCFullYear();
    const cur = dayInfo(dSel);
    let h = `<div class="view">${C.backBar()}<span class="pill" style="background:${k[1]}">${lifeOf(e)[0] + ' ' + lifeOf(e)[1]} · added by you</span><h2>${esc(e.title)}</h2>`;
    h += `<div class="sub">${C.fmtDayLong(e.d0)}${placeText(e) ? '<br>' + esc(placeText(e)) : ''}</div>`;
    { const [m, dd] = md(e.d0); let y = new Date(t * DAY).getUTCFullYear(); let nx = Date.UTC(y, m, dd) / DAY; if (nx < t) nx = Date.UTC(++y, m, dd) / DAY; const n = yearsOn(e, nx);
      h += `<div class="note">🔁 Remembered every year${n ? `. Next: <b>${C.fmtDayLong(nx)}</b>${nx === t ? ' (today!)' : ''}, ${annivText(e, n)}` : ''}.</div>`; }
    if (e.note) h += `<div class="note">${esc(e.note).replace(/\n/g, '<br>')}</div>`;
    h += `<div style="display:flex;gap:8px;margin:8px 0"><button data-act="m-edit" data-id="${e.id}">Edit</button><button data-act="m-del" data-id="${e.id}">Delete</button></div>`;
    h += `<div class="lifeyear"><h3>${yr(dSel)} · ${label(dSel)}</h3><div class="sub">${C.fmtDayLong(dSel)}${dSel > t ? ' (coming up)' : ''}</div>`;
    h += cur.where ? `<div class="lifewhere">📍 <b>${esc(cur.where)}</b>${cur.more > 0 ? ` <span class="small muted">and ${cur.more} other place${cur.more === 1 ? '' : 's'}</span>` : ''} · <button class="link" data-go="day/${C.isoDay(dSel)}">Open the day</button></div>` : `<div class="small muted">No location history that day.</div>`;
    h += C.X().galleryHtml(cur.photos, 'Photos from that day');
    h += `</div>`;
    const others = occ.filter((d) => d !== dSel);
    if (others.length) {
      h += `<h3>Every other year</h3><div class="list lifeyears">`;
      for (const d of others) {
        const i = dayInfo(d), ph = i.photos.filter((x) => x.kind === 'img' || x.kind === 'vid');
        const thumbs = ph.slice(0, 5).map((x) => `<img class="lythumb" data-pthumb="${esc(x.path)}"${x.kind === 'vid' ? ' data-vid="1"' : ''} alt="" loading="lazy">`).join('');
        h += `<div class="row" data-go="manual/${e.id}/${d}"><div class="main"><div class="t"><b>${yr(d)}</b> · ${label(d)}${d > t ? ' (coming up)' : ''}</div><div class="s">${esc(C.fmtDayLong(d))}${i.where ? ' · 📍 ' + esc(i.where) : ' · no location history'}${i.photos.length ? ` · 📷 ${i.photos.length}` : ''}</div>${thumbs ? `<div class="lythumbs">${thumbs}</div>` : ''}</div></div>`;
      }
      h += `</div>`;
    }
    h += `</div>`;
    C.side().innerHTML = h;
    C.clearMap();
    const ll = [];
    for (const [p] of cur.top) { const v = cur.vs.find((q) => q.p === p); const at = C.visitLL(v); L.circleMarker(at, { radius: 7, color: '#fff', weight: 2, fillColor: k[1], fillOpacity: 0.9 }).bindTooltip(esc(C.visitName(v))).on('click', () => C.go('day/' + C.isoDay(dSel))).addTo(C.layer()); ll.push(at); }
    if (e.lat != null) { pin(e).addTo(C.layer()); if (!ll.length) ll.push([e.lat, e.lng]); if (window.MT && MT.addTagAt) MT.addTagAt('m:' + e.id, e.lat, e.lng, e.title, 'manual/' + e.id); }
    C.X().photoMarkers(cur.photos);
    for (const x of cur.photos) if (x.g) ll.push(x.g);
    if (ll.length) C.fit(ll, 13);
    S.sel = [dSel, dSel];
    C.revealInStrip(dSel, dSel);
  }
  const pin = (e) => L.marker([e.lat, e.lng], { icon: L.divIcon({ className: '', html: `<div class="mpin${e.kind === 'life' ? ' life' : ''}" style="--mc:${kindOf(e)[1]}">${icon(e)}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) })
    .bindTooltip(esc(e.title), { direction: 'right', offset: [12, 0] }).on('click', () => C.go('manual/' + e.id));

  // ---------- add / edit dialog ----------
  function openEditor(e, preset) {
    const cur = Object.assign({ kind: 'holiday', title: '', d0: null, d1: null, lat: null, lng: null, label: '', note: '', life: 'birthday', yearly: null }, preset || {}, e || {});
    const lifeOpts = Object.entries(LIFE).map(([k, v]) => `<option value="${k}" ${k === cur.life ? 'selected' : ''}>${v[0]} ${v[1]}</option>`).join('');
    const hint = () => (cur.kind === 'life' ? LIFE[cur.life][2] : kindOf(cur)[2]);
    const kindOpts = Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === cur.kind ? 'selected' : ''}>${v[0]}</option>`).join('');
    const m = C.modal(`<h2>${e ? 'Edit entry' : 'Add to your timeline'}</h2>
      <div class="field"><label>What</label><select id="mkind">${kindOpts}</select></div>
      <div class="field" id="mlifewrap" ${cur.kind === 'life' ? '' : 'hidden'}><label>Kind of event</label><select id="mlife">${lifeOpts}</select>
        <label class="small" style="display:inline-flex;gap:6px;align-items:center;margin-left:10px"><input type="checkbox" id="myearly" ${(cur.yearly ?? LIFE[cur.life][3]) ? 'checked' : ''}> Remember it every year</label></div>
      <div class="field"><label>Name</label><input type="text" id="mtitle" style="width:100%" value="${esc(cur.title)}" placeholder="${esc(hint())}"></div>
      <div class="field" style="display:flex;gap:10px;flex-wrap:wrap"><div><label>From</label><input type="date" id="md0" value="${cur.d0 != null ? C.isoDay(cur.d0) : ''}"></div><div><label>To <span class="muted small">(leave empty for one day)</span></label><input type="date" id="md1" value="${cur.d1 != null && cur.d1 !== cur.d0 ? C.isoDay(cur.d1) : ''}"></div></div>
      <div class="field"><label>Where</label><div id="mwhere-cur" class="small"></div>
        <div style="display:flex;gap:6px;margin-top:4px"><input type="text" id="mwhere" style="flex:1" placeholder="Search a town${C.settings.key ? ' or a place on Google' : ''}…" autocomplete="off"><button data-act="mpick" title="Click the map to choose the spot">📍 Pick on map</button></div>
        <div id="mres" class="mres"></div></div>
      <div class="field"><label>Notes <span class="muted small">(optional)</span></label><textarea id="mnote" rows="2" style="width:100%">${esc(cur.note || '')}</textarea></div>
      <div id="merr" class="small" style="color:#b91c1c"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button data-act="mcancel">Cancel</button><button class="primary" data-act="msave">${e ? 'Save' : 'Add'}</button></div>`);
    m.classList.add('meditor');
    const $ = (s) => m.querySelector(s);
    const showWhere = () => {
      $('#mwhere-cur').innerHTML = cur.lat != null ? `📍 <b>${esc(placeText(cur))}</b> <button class="link small" data-act="mclear">remove</button>` : '<span class="muted">No place chosen (optional for events)</span>';
    };
    showWhere();
    $('#mkind').onchange = () => { cur.kind = $('#mkind').value; $('#mlifewrap').hidden = cur.kind !== 'life'; $('#mtitle').placeholder = hint(); };
    $('#mlife').onchange = () => { cur.life = $('#mlife').value; $('#mtitle').placeholder = hint(); if (cur.yearly == null) $('#myearly').checked = LIFE[cur.life][3]; };
    $('#myearly').onchange = () => { cur.yearly = $('#myearly').checked; };
    let tmr, results = [];
    const drawResults = (gl) => {
      const q = $('#mwhere').value.trim();
      $('#mres').innerHTML = results.map((r, i) => `<div class="mr" data-i="${i}"><b>${esc(r.name)}</b> <span class="muted small">${esc(r.desc)}</span>${r.gid ? ' <span class="small muted">· Google</span>' : ''}</div>`).join('') +
        (q && C.settings.key && !gl ? `<div class="mr g" data-act="mgoogle">Search Google for “${esc(q)}”</div>` : '') +
        (q && !results.length && !C.settings.key ? '<div class="small muted">No town by that name. Try “Pick on map”.</div>' : '');
    };
    $('#mwhere').oninput = () => {
      clearTimeout(tmr);
      tmr = setTimeout(() => { const q = $('#mwhere').value.trim(); results = q.length >= 2 ? S.geo.search(q, 8, S.ccSet || (S.ccSet = new Set(S.info.map((i) => i.cc)))) : []; drawResults(false); }, 180);
    };
    const choose = (r) => { Object.assign(cur, { lat: r.lat, lng: r.lng, label: r.gid ? r.name + (r.desc ? ', ' + r.desc.split(',').slice(-2).join(',').trim() : '') : r.name + ', ' + r.desc, gid: r.gid || null }); $('#mwhere').value = ''; results = []; drawResults(); showWhere(); };
    m.addEventListener('click', async (ev) => {
      const r = ev.target.closest('.mr[data-i]');
      if (r) return choose(results[+r.dataset.i]);
      const a = ev.target.closest('[data-act]')?.dataset.act;
      if (a === 'mcancel') m.remove();
      if (a === 'mclear') { Object.assign(cur, { lat: null, lng: null, label: '', gid: null }); showWhere(); }
      if (a === 'mgoogle') {
        try { results = results.concat(await C.G.textSearch($('#mwhere').value.trim())); drawResults(true); }
        catch (err) { $('#mres').innerHTML += `<div class="small" style="color:#b91c1c">Google search failed: ${esc(err.message)}</div>`; }
      }
      if (a === 'mpick') pickOnMap(m, (lat, lng) => { const i = S.geo(lat, lng); Object.assign(cur, { lat, lng, gid: null, label: [i.town, i.region, i.country].filter(Boolean).join(', ') }); showWhere(); });
      if (a === 'msave') {
        const kind = $('#mkind').value;
        const title = $('#mtitle').value.trim() || (kind === 'life' ? LIFE[$('#mlife').value][1] : '');
        const d0s = $('#md0').value, d1s = $('#md1').value;
        if (!title) return ($('#merr').textContent = 'Give it a name.');
        if (!d0s) return ($('#merr').textContent = 'Choose the date it started.');
        let d0 = C.dayFromIso(d0s), d1 = d1s ? C.dayFromIso(d1s) : d0;
        if (d1 < d0) [d0, d1] = [d1, d0];
        const rec = { id: (e && e.id) || 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind, title, d0, d1, life: kind === 'life' ? $('#mlife').value : undefined, yearly: kind === 'life' ? $('#myearly').checked : undefined, lat: cur.lat, lng: cur.lng, label: cur.lat != null ? cur.label : '', gid: cur.gid || null, note: $('#mnote').value.trim(), src: cur.src || (e && e.src) || 'manual' };
        if (kind !== 'life') { delete rec.life; delete rec.yearly; if (e) { delete e.life; delete e.yearly; } }
        if (e) Object.assign(e, rec); else list.push(rec);
        if (cur.suggestKey && !dismissed.includes(cur.suggestKey)) dismissed.push(cur.suggestKey);
        await save();
        m.remove();
        if (cur.suggestKey) return afterSuggest(rec);
        if (location.hash === '#/manual/' + rec.id) C.render(); else C.go('manual/' + rec.id);
      }
    });
    setTimeout(() => $(e ? '#mtitle' : '#mtitle').focus(), 0);
  }
  function pickOnMap(m, done) {
    const map = C.map();
    const el = map.getContainer();
    m.style.display = 'none';
    // the Suggestions view hides the map (main.full): show it while picking
    const main = document.querySelector('main.full');
    if (main) { main.classList.remove('full'); setTimeout(() => map.invalidateSize(), 60); }
    el.classList.add('picking');
    const bar = document.createElement('div');
    bar.className = 'pickbar';
    bar.innerHTML = 'Click the map to choose the spot. Zoom and drag as needed. <button>Cancel</button>';
    el.appendChild(bar);
    L.DomEvent.disableClickPropagation(bar);
    el.scrollIntoView({ block: 'center' });
    const end = () => { el.classList.remove('picking'); bar.remove(); map.off('click', onClick); document.removeEventListener('keydown', onKey); m.style.display = ''; if (main) main.classList.add('full'); };
    const onClick = (ev) => { end(); done(+ev.latlng.lat.toFixed(5), +ev.latlng.lng.toFixed(5)); };
    const onKey = (ev) => { if (ev.key === 'Escape') end(); };
    bar.querySelector('button').onclick = end;
    map.on('click', onClick);
    document.addEventListener('keydown', onKey);
  }

  // ---------- suggestions from photos (dates with photos but no location history) ----------
  // Where there's a home or workplace for the date (added by you, or found in your history), photos taken
  // near it are everyday life and skipped; runs of photos well away from it become suggested trips.
  const AWAY_KM = 30;
  const kmBetween = (a, b, c, d) => { const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
  function basesOn(d) {
    const out = [];
    for (const e of list) if ((e.kind === 'home' || e.kind === 'work' || e.kind === 'school') && e.lat != null && d >= e.d0 && d <= e.d1) out.push({ lat: e.lat, lng: e.lng, home: e.kind === 'home', name: e.title });
    const A = S.A, pl = S.data && S.data.places;
    if (A && pl) {
      for (const h of A.homes) if (d >= h.d0 && d <= h.d1) out.push({ lat: pl[h.p].lat, lng: pl[h.p].lng, home: true, name: C.periodTitle ? C.periodTitle('home', h) : 'Home' });
      for (const w of A.works) if (d >= w.d0 && d <= w.d1) out.push({ lat: pl[w.p].lat, lng: pl[w.p].lng, home: false, name: 'Work' });
    }
    return out;
  }
  const dismissedDays = () => { if (dismissedDays.k !== dismissed.length) { dismissedDays.k = dismissed.length; dismissedDays.r = dismissed.map((k) => k.split('-').map(Number)).filter((r) => r.length === 2 && isFinite(r[0]) && isFinite(r[1])); } return dismissedDays.r; };
  const inDismissed = (d) => dismissedDays().some(([a, b]) => d >= a && d <= b);
  function suggestions() {
    if (S.suggest) return S.suggest;
    const items = C.X().P.items;
    const dc = C.daysWithData();
    const days = new Map();
    for (const x of items) {
      if (x.hidden || x.approx === 'year' || x.approx === 'month') continue; // only a rough date from a folder name: can't place a trip by it
      const d = Math.floor(x.t / DAY);
      // skip days with location history, days already covered by a holiday/event (homes and jobs span everyday life),
      // and days inside a suggestion already added or dismissed: photo dates can shift a little between re-reads
      // (a new folder, duplicates hidden), so matching only the exact same dates brought old suggestions back
      if (dc.get(d) || covering(d).some((e) => e.kind === 'holiday' || e.kind === 'event') || inDismissed(d)) continue;
      let r = days.get(d);
      if (!r) days.set(d, (r = { d, photos: [] }));
      r.photos.push(x);
    }
    // classify each day: home (skip), away (with a base to measure from), or unknown (no base: old behaviour)
    const dayRows = [];
    for (const r of [...days.values()].sort((a, b) => a.d - b.d)) {
      const bases = basesOn(r.d);
      const geo = r.photos.filter((x) => x.g);
      if (bases.length) {
        const far = geo.map((x) => ({ x, km: Math.min(...bases.map((b) => kmBetween(b.lat, b.lng, x.g[0], x.g[1]))) })).filter((o) => o.km > AWAY_KM);
        if (!far.length) continue; // everyday photos near home or work, or no location in them
        const home = bases.find((b) => b.home) || bases[0];
        const hInfo = S.geo(home.lat, home.lng);
        dayRows.push({ d: r.d, photos: r.photos, geoPhotos: far.map((o) => o.x), away: true, km: Math.max(...far.map((o) => o.km)), homeCc: hInfo.cc, homeName: home.name });
      } else dayRows.push({ d: r.d, photos: r.photos, geoPhotos: geo, away: false });
    }
    const townOf = (x) => { const i = S.geo(x.g[0], x.g[1]); return i.town + '|' + i.cc; };
    const top = (m) => [...m.entries()].sort((a, b) => b[1] - a[1])[0];
    const out = [];
    let c = null;
    for (const r of dayRows) {
      const towns = new Map();
      for (const x of r.geoPhotos) { const k = townOf(x); towns.set(k, (towns.get(k) || 0) + 1); }
      const t = top(towns), ct = c && top(c.towns);
      // away days stay together as one trip across towns (a road trip), split only by 3+ days without photos;
      // without a home to measure from, a change of town starts a new suggestion as before
      const split = !c || c.away !== r.away || r.d - c.d1 > (r.away ? 3 : 2) || (!r.away && t && ct && t[0] !== ct[0]);
      if (split) { c = { d0: r.d, d1: r.d, photos: [], geoPhotos: [], towns: new Map(), townOrder: [], away: r.away, km: 0, homeCc: r.homeCc, homeName: r.homeName }; out.push(c); }
      c.d1 = r.d;
      c.photos.push(...r.photos);
      c.geoPhotos.push(...r.geoPhotos);
      if (r.away) c.km = Math.max(c.km, r.km);
      for (const [k, n] of towns) { if (!c.towns.has(k)) c.townOrder.push(k); c.towns.set(k, (c.towns.get(k) || 0) + n); }
    }
    S.suggest = out.filter((c) => c.photos.length >= (c.away ? 2 : 3) && !dismissed.includes(c.d0 + '-' + c.d1)).map((c) => {
      const geo = c.geoPhotos;
      const t = top(c.towns);
      let lat = null, lng = null, label = '', town = '', abroad = '', flag = '';
      if (t && geo.length) {
        const [tn, cc] = t[0].split('|');
        const inTown = geo.filter((x) => townOf(x) === t[0]);
        const med = (a) => a.sort((p, q) => p - q)[a.length >> 1];
        lat = med(inTown.map((x) => x.g[0])); lng = med(inTown.map((x) => x.g[1]));
        const i = S.geo(lat, lng); town = i.town; label = [i.town, i.region, i.country].filter(Boolean).join(', ');
        if (c.away && cc && c.homeCc && cc !== c.homeCc) { abroad = i.country; flag = i.flag || ''; }
      }
      const span = c.d1 - c.d0;
      // a long stretch away with no history is more likely a move; otherwise a trip
      const kind = span >= 45 ? 'home' : c.away || span >= 1 ? 'holiday' : 'event';
      const names = c.townOrder.map((k) => k.split('|')[0]).filter(Boolean);
      let title;
      if (!town) title = 'Photos from ' + C.fmtDay(c.d0);
      else if (kind === 'home') title = 'Living in ' + town;
      else if (c.away && names.length > 2) title = 'Trip: ' + names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : '');
      else if (c.away && span === 0) title = 'Day trip to ' + town;
      else if (kind === 'holiday') title = 'Trip to ' + town + (flag ? ' ' + flag : '');
      else title = town;
      const nights = span;
      return { key: c.d0 + '-' + c.d1, d0: c.d0, d1: c.d1, photos: c.photos, lat, lng, label, kind, title, away: c.away, km: Math.round(c.km), abroad, nights, from: c.homeName, towns: names };
    }).reverse();
    return S.suggest;
  }
  // ---------- splitting a holiday into legs, by where its photos were taken ----------
  const LEG_KM = 50;
  const medLL = (ps) => { const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1]; return [med(ps.map((x) => x.g[0])), med(ps.map((x) => x.g[1]))]; };
  function photoDays(photos) {
    const m = new Map();
    for (const x of photos) { const d = Math.floor(x.t / DAY); if (!m.has(d)) m.set(d, []); m.get(d).push(x); }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([d, ps]) => {
      const geo = ps.filter((x) => x.g);
      const ll = geo.length ? medLL(geo) : null;
      const i = ll ? S.geo(ll[0], ll[1]) : null;
      return { d, photos: ps, ll, town: i ? i.town : '', info: i };
    });
  }
  function legsOf(e) {
    const days = photoDays(C.X().photosBetween(e.d0 * DAY, (e.d1 + 1) * DAY)).filter((r) => r.ll);
    const legs = [];
    for (const r of days) {
      const cur = legs.at(-1);
      if (cur && kmBetween(cur.ll[0], cur.ll[1], r.ll[0], r.ll[1]) <= LEG_KM) { cur.days.push(r); cur.n += r.photos.length; continue; }
      legs.push({ ll: r.ll, info: r.info, days: [r], n: r.photos.length });
    }
    legs.forEach((l, i) => { l.d0 = i ? l.days[0].d : e.d0; });
    legs.forEach((l, i) => { l.d1 = i < legs.length - 1 ? legs[i + 1].d0 - 1 : e.d1; });
    return legs;
  }
  function splitDialog(e) {
    const legs = legsOf(e);
    const m = C.modal(`<h2>Split “${esc(e.title)}”</h2><p class="small muted">Your photos from these dates were taken in ${legs.length} different places (more than ${LEG_KM} km apart). Each part becomes its own trip on your timeline, with its own place. You can rename them afterwards, or join them back from any part.</p>
      <div class="list">${legs.map((l, i) => `<div class="row"><span class="dot" style="background:${KINDS.holiday[1]}"></span><div class="main"><div class="t"><input type="text" class="legname" data-i="${i}" style="width:100%" value="${esc(e.title + ' · ' + (l.info.town || 'part ' + (i + 1)))}"></div><div class="s">${dates(l)} · ${esc([l.info.town, l.info.region, l.info.country].filter(Boolean).join(', '))} · ${l.n} photos</div></div></div>`).join('')}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button data-act="mcancel">Cancel</button><button class="primary" data-act="msplit">Split into ${legs.length} trips</button></div>`);
    m.addEventListener('click', async (ev) => {
      const a = ev.target.closest('[data-act]')?.dataset.act;
      if (a === 'mcancel') m.remove();
      if (a !== 'msplit') return;
      const names = [...m.querySelectorAll('.legname')].map((x) => x.value.trim());
      const parts = legs.map((l, i) => ({ id: e.id + '-' + (i + 1) + Math.random().toString(36).slice(2, 5), kind: e.kind, title: names[i] || e.title, d0: l.d0, d1: l.d1, lat: +l.ll[0].toFixed(5), lng: +l.ll[1].toFixed(5), label: [l.info.town, l.info.region, l.info.country].filter(Boolean).join(', '), gid: null, note: e.note || '', src: 'split', splitOf: { id: e.id, title: e.title, lat: e.lat, lng: e.lng, label: e.label, gid: e.gid || null, src: e.src } }));
      list = S.manual = list.filter((x) => x.id !== e.id).concat(parts);
      await save();
      m.remove();
      C.go('manual/' + parts[0].id);
    });
  }
  async function joinBack(e) {
    const parts = list.filter((x) => x.splitOf && x.splitOf.id === e.splitOf.id);
    const o = e.splitOf;
    const rec = { id: o.id, kind: e.kind, title: o.title, d0: Math.min(...parts.map((x) => x.d0)), d1: Math.max(...parts.map((x) => x.d1)), lat: o.lat, lng: o.lng, label: o.label || '', gid: o.gid, note: e.note || '', src: o.src || 'manual' };
    list = S.manual = list.filter((x) => !parts.includes(x)).concat([rec]);
    await save();
    C.go('manual/' + rec.id);
  }

  // ---------- after adding a suggestion: open it, or carry on with the next ----------
  function afterSuggest(rec) {
    const left = suggestions().length;
    const m = C.modal(`<h2>Added to your timeline</h2><p><b>${icon(rec)} ${esc(rec.title)}</b><br><span class="small muted">${dates(rec)}</span></p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button data-act="mdone">Done, show it</button><button class="primary" data-act="mnext">${left ? `Next suggestion (${left} left)` : 'Back to suggestions'}</button></div>`);
    m.addEventListener('click', (ev) => {
      const a = ev.target.closest('[data-act]')?.dataset.act;
      if (a === 'mdone') { m.remove(); C.go('manual/' + rec.id); }
      if (a === 'mnext') { m.remove(); if (location.hash === '#/suggest' && document.querySelector('.sugg-grid')) pruneSuggest(); else C.go('suggest'); }
    });
  }

  // Take finished suggestions off the page without rebuilding it: the rest stay where they are, photos already loaded,
  // and the next one is brought into view.
  function pruneSuggest() {
    const keys = new Set(suggestions().map((x) => x.key));
    let next = null;
    for (const card of [...document.querySelectorAll('.sugg[data-k]')]) {
      if (keys.has(card.dataset.k)) continue;
      next = next || card.nextElementSibling;
      card.remove();
    }
    const n = document.getElementById('suggn'); if (n) n.textContent = '· ' + keys.size;
    const btn = document.getElementById('btnSuggest'); const b = btn && btn.querySelector('.badge'); if (b) b.textContent = keys.size;
    if (next && next.classList.contains('sugg')) { next.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); next.classList.add('flash'); setTimeout(() => next.classList.remove('flash'), 1200); }
    if (!keys.size) viewSuggest();
  }
  function viewSuggest() {
    const X = C.X();
    let h = `<div class="view suggest-full">${C.backBar()}<h2>Suggestions from your photos <span class="muted small" id="suggn">· ${suggestions().length}</span></h2><div class="sub">Dates where you have photos but no location history. Where there's a home or workplace for those dates (one you added, or one found in your history), photos near it are skipped and runs of photos more than ${AWAY_KM} km away are suggested as trips. Add the ones you want; you can change the name, type and dates first.</div>`;
    if (!list.some((e) => e.kind === 'home' && e.lat != null)) h += `<div class="note small">Tip: add the homes you lived in before your location history starts (with a place) and the photos you took away from them will show up here as trips. <button class="link" data-act="m-add-home">Add a home</button></div>`;
    if (!X.P.items.length) h += `<div class="note">Choose your photo folder in Settings to get suggestions. <button class="link" data-act="photo-folder">Choose folder</button></div>`;
    const sg = suggestions();
    if (X.P.items.length && !sg.length) h += `<div class="muted">No suggestions right now. Every group of 3 or more photos falls on dates you already have location history or entries for.</div>`;
    h += '<div class="sugg-grid">';
    sg.slice(0, 150).forEach((s, i) => {
      const pd = photoDays(s.photos);
      const dayLine = pd.slice(0, 14).map((r) => `<span class="sday"><b>${C.fmtDay(r.d)}</b> ${esc(r.town || 'no location')} · ${r.photos.length}</span>`).join('') + (pd.length > 14 ? `<span class="sday muted">+ ${pd.length - 14} more days</span>` : '');
      h += `<div class="sugg" data-k="${s.key}"><div class="t"><span class="dot" style="background:${KINDS[s.kind][1]}"></span> <b>${esc(s.title)}</b></div><div class="small muted">${dates(s)}${s.nights ? ` · ${s.nights} night${s.nights === 1 ? '' : 's'}` : ''} · ${s.photos.length} photos${s.label ? ' · ' + esc(s.label) : ' · no location in the photos'}${s.away ? ` · ${s.km.toLocaleString()} km from ${esc(s.from || 'home')}` : ''}${s.abroad ? ' · abroad' : ''}${s.towns && s.towns.length > 1 ? ' · ' + esc(s.towns.slice(0, 6).join(' → ')) : ''} · looks like: ${KINDS[s.kind][0].toLowerCase()}</div>` +
        `<div class="sdays">${dayLine}</div><div style="display:flex;gap:8px;margin:6px 0 2px"><button class="primary" data-act="m-sugg-add" data-k="${s.key}">Add…</button><button data-act="m-sugg-no" data-k="${s.key}">Not needed</button></div>` + X.galleryHtml(s.photos, 'Photos', 12) + `</div>`;
    });
    h += '</div>';
    if (sg.length > 150) h += `<div class="small muted">+ ${sg.length - 150} more</div>`;
    h += `</div>`;
    C.side().innerHTML = h;
    C.clearMap();
    const ll = [];
    sg.forEach((s, i) => { if (s.lat != null) { ll.push([s.lat, s.lng]); L.circleMarker([s.lat, s.lng], { radius: 7, color: '#fff', weight: 2, fillColor: KINDS[s.kind][1], fillOpacity: 0.9 }).bindTooltip(esc(s.title) + '<br>' + dates(s)).addTo(C.layer()); } });
    if (ll.length) C.fit(ll, 10);
    S.sel = null;
  }

  // ---------- search, day context, backup ----------
  function searchHits(q) {
    const terms = C.fold(q).split(/\s+/).filter(Boolean);
    return list.filter((e) => { const s = C.fold([e.title, placeText(e), e.note, kindOf(e)[0], e.kind === 'life' ? lifeOf(e)[1] : ''].join(' ')); return terms.length && terms.every((t) => s.includes(t)); });
  }
  const searchHtml = (q) => { const r = searchHits(q); return r.length ? `<h3>Added by you</h3><div class="list">${r.map(rowFor).join('')}</div>` : ''; };
  const dayContext = (d) => covering(d).filter((e) => e.kind !== 'life').map((e) => `${kindOf(e)[0]} (added by you): <a href="#/manual/${e.id}">${esc(e.title)}</a>`)
    .concat(lifeOn(d).map(({ e, n }) => `${lifeOf(e)[0]} <a href="#/manual/${e.id}">${esc(e.title)}</a>${n ? ' · ' + (e.yearly ? annivText(e, n) : n + ' year' + (n === 1 ? '' : 's') + ' ago today') : ''}`));
  // life events falling on day d: on the day itself, or on an anniversary (yearly ones)
  const lifeOn = (d) => list.filter((e) => e.kind === 'life').map((e) => ({ e, n: d >= e.d0 && d <= e.d1 ? 0 : e.yearly ? yearsOn(e, d) : 0 })).filter(({ e, n }) => n || (d >= e.d0 && d <= e.d1));
  // for "On this day": every life event whose date (month and day) is today, in an earlier year
  const lifeToday = (d) => list.filter((e) => e.kind === 'life').map((e) => ({ e, n: yearsOn(e, d) })).filter((r) => r.n);
  function merge(arr, dis) {
    let n = 0;
    for (const e of arr || []) { const cur = byId(e.id); if (!cur) { list.push(e); n++; } else if (JSON.stringify(cur) !== JSON.stringify(e)) { Object.assign(cur, e); n++; } }
    for (const k of dis || []) if (!dismissed.includes(k)) dismissed.push(k);
    return save().then(() => n);
  }

  // ---------- side-panel buttons ----------
  async function act(a, t) {
    if (a === 'm-add-home') openEditor(null, { kind: 'home' });
    if (a === 'm-split') splitDialog(byId(t.dataset.id));
    if (a === 'm-join') { if (!t.dataset.sure) { t.dataset.sure = 1; t.textContent = 'Click again to join all parts'; return; } await joinBack(byId(t.dataset.id)); }
    if (a === 'm-add') openEditor(null, t.dataset.d ? { d0: +t.dataset.d, d1: +t.dataset.d, kind: 'event' } : null);
    if (a === 'm-edit') openEditor(byId(t.dataset.id));
    if (a === 'm-del') {
      if (!t.dataset.sure) { t.dataset.sure = 1; t.textContent = 'Click again to delete'; t.classList.add('danger'); return; }
      list = S.manual = list.filter((e) => e.id !== t.dataset.id);
      await save();
      C.go('');
    }
    if (a === 'm-sugg-add') { const s = suggestions().find((x) => x.key === t.dataset.k); if (!s) return; openEditor(null, { kind: s.kind, title: s.title, d0: s.d0, d1: s.d1, lat: s.lat, lng: s.lng, label: s.label, src: 'photos', suggestKey: s.key }); }
    if (a === 'm-sugg-no') { dismissed.push(t.dataset.k); await save(); pruneSuggest(); }
  }

  return { LIFE, icon, annivText, lifeOn, lifeToday, load, save, list: () => list, dismissed: () => dismissed, merge, extent, stripBars, overviewHtml, rowFor, ofKind, view, viewSuggest, openEditor, searchHtml, searchHits, dayContext, act, suggestions, KINDS };
};
