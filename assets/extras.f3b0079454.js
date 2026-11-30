/* MyTimeline extras: On this day, stats, local photos (incl. Google Takeout), journey replay, backup.
   Everything here is offline. */
window.MTExtras = (C) => {
  const { S, DB, esc, DAY, localDay, km } = C;
  const MI = 1.609344;
  const miles = (k) => Math.round(k / MI).toLocaleString();

  // ======================= Stats =======================
  const GROUP = {
    IN_PASSENGER_VEHICLE: 'drive', IN_VEHICLE: 'drive', MOTORCYCLING: 'drive', IN_TAXI: 'drive',
    WALKING: 'walk', RUNNING: 'walk', HIKING: 'walk', CYCLING: 'cycle',
    IN_TRAIN: 'rail', IN_SUBWAY: 'rail', IN_TRAM: 'rail', IN_BUS: 'bus', FLYING: 'flight', IN_FERRY: 'boat', SAILING: 'boat',
  };
  const moveKm = (m) => (m.d > 0 ? m.d / 1000 : m.a && m.b ? km(m.a[0], m.a[1], m.b[0], m.b[1]) : 0);
  function statsFor(d0, d1) {
    const out = { total: 0, drive: 0, walk: 0, cycle: 0, rail: 0, bus: 0, flight: 0, boat: 0, other: 0, flights: 0, countries: new Set(), nightsAway: 0, trips: 0, places: new Set() };
    for (const m of S.data.moves) {
      const d = localDay(m.s, m.o);
      if (d < d0 || d > d1) continue;
      if (m.bad) continue;
      const k = moveKm(m);
      if (!(k < 20000)) continue;
      const g = GROUP[m.m] || 'other';
      out[g] += k; out.total += k;
      if (g === 'flight') out.flights++;
    }
    for (const v of C.visitsInDays(d0, d1)) { out.countries.add(S.info[v.p].cc); out.places.add(v.p); }
    out.countries.delete('');
    for (const t of S.A.trips) if (t.d0 >= d0 && t.d0 <= d1) { out.nightsAway += t.nights; if (t.nights) out.trips++; }
    return out;
  }
  const flags = (set) => [...set].map((cc) => (window.GEO.countries[cc] || ['', ''])[1] || cc).join(' ');
  const flagTitle = (set) => [...set].map((cc) => (window.GEO.countries[cc] || [cc])[0]).join(', ');
  function statsKpis(st) {
    return `<div class="kpis"><div class="kpi"><b>${miles(st.total)}</b><span>miles travelled</span></div><div class="kpi"><b>${st.flights}</b><span>flights (${miles(st.flight)} mi)</span></div><div class="kpi" title="${esc(flagTitle(st.countries))}"><b>${st.countries.size}</b><span>countries ${flags(st.countries)}</span></div></div>`;
  }
  function viewStats() {
    const years = [];
    const y0 = new Date(S.d0 * DAY).getUTCFullYear(), y1 = new Date(S.d1 * DAY).getUTCFullYear();
    for (let y = y1; y >= y0; y--) years.push([y, statsFor(Date.UTC(y, 0, 1) / DAY, Date.UTC(y, 11, 31) / DAY)]);
    const all = statsFor(S.d0, S.d1);
    const firstSeen = new Map();
    for (const v of S.data.visits) if (!firstSeen.has(v.p)) firstSeen.set(v.p, new Date(v.s).getUTCFullYear());
    const newPlaces = new Map();
    for (const y of firstSeen.values()) newPlaces.set(y, (newPlaces.get(y) || 0) + 1);
    const maxT = Math.max(1, ...years.map(([, s]) => s.total));
    const th = (t, title = '') => `<th title="${title}">${t}</th>`;
    const row = (label, go, s, extra = '') => `<tr ${go ? `data-go="${go}"` : ''}><td><b>${label}</b>${extra}</td><td class="num"><div class="mbar" style="width:${Math.round((s.total / maxT) * 60)}px"></div>${miles(s.total)}</td><td class="num">${miles(s.drive)}</td><td class="num">${miles(s.walk + s.cycle)}</td><td class="num">${miles(s.rail + s.bus)}</td><td class="num">${s.flights}</td><td title="${esc(flagTitle(s.countries))}">${s.countries.size} <span class="flags">${flags(s.countries)}</span></td><td class="num">${s.nightsAway}</td></tr>`;
    const head = `<tr>${th('')}${th('Miles')}${th('🚗')}${th('🚶 🚲', 'Walking and cycling')}${th('🚆 🚌', 'Train, underground, tram and bus')}${th('✈️', 'Flights')}${th('Countries')}${th('Nights away')}</tr>`;
    let h = `<div class="view">${C.backBar()}<h2>Your stats</h2><div class="sub">${C.fmtDay(S.d0)} – ${C.fmtDay(S.d1)}</div>${statsKpis(all)}
      <div class="small muted">Miles come from the journeys Google recorded, so gaps in tracking mean real totals are higher.</div>
      <h3>By year</h3><table class="stats">${head}${years.map(([y, s]) => row(y, '', s, `<div class="small muted">${newPlaces.get(y) || 0} new places</div>`)).join('')}</table>
      <h3>By home</h3><table class="stats">${head}${S.A.homes.slice().reverse().map((x) => row(esc(C.periodTitle('home', x)), 'home/' + x.i, statsFor(x.d0, x.d1), `<div class="small muted">${C.fmtMonth(x.d0)} – ${C.fmtMonth(x.d1)}</div>`)).join('')}</table></div>`;
    document.querySelector('main').classList.add('wide');
    C.side().innerHTML = h;
    C.side().querySelectorAll('tr[data-go]').forEach((tr) => (tr.onclick = () => C.go(tr.dataset.go)));
    C.clearMap();
    S.sel = null;
  }

  // ======================= On this day =======================
  function onThisDayHtml() {
    const now = new Date();
    const m = now.getMonth(), dd = now.getDate();
    const dc = C.daysWithData();
    const rows = [];
    const M = C.M();
    for (const { e, n } of M.lifeToday(Date.UTC(now.getFullYear(), m, dd) / DAY)) rows.push(`<div class="row" data-go="manual/${e.id}${e.yearly ? '/' + Date.UTC(now.getFullYear(), m, dd) / DAY : ''}"><span class="otd-year life">${M.icon(e)}</span><div class="main"><div class="t"><b>${esc(e.title)}</b></div><div class="s">${e.yearly ? M.annivText(e, n) + ' today' : n + ' year' + (n > 1 ? 's' : '') + ' ago today'} · ${new Date(e.d0 * DAY).getUTCFullYear()}</div></div></div>`);
    for (let y = now.getFullYear() - 1; y >= new Date(S.d0 * DAY).getUTCFullYear(); y--) {
      const d = Date.UTC(y, m, dd) / DAY;
      if (!dc.has(d) && !photosInDay(d).length) continue;
      const trip = S.A.trips.find((t) => d >= t.d0 && d <= t.d1);
      const home = S.A.homes.find((x) => d >= x.d0 && d <= x.d1);
      const vs = C.visitsInDays(d, d).filter((v) => localDay(v.s, v.o) === d || localDay(v.e, v.o) === d);
      const agg = new Map();
      for (const v of vs) if (!home || S.A.loc[v.p] !== home.loc) agg.set(v.p, (agg.get(v.p) || 0) + (v.e - v.s));
      const top = [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => C.placeName(p));
      const ph = photosInDay(d);
      const ago = now.getFullYear() - y;
      rows.push(`<div class="row" data-go="day/${C.isoDay(d)}">${ph.length && ph.some((q) => q.kind !== 'heic') ? thumbTag(ph.find((q) => q.kind === 'img') || ph.find((q) => q.kind === 'vid'), 'otd-thumb') : `<span class="otd-year">${ago}y</span>`}<div class="main"><div class="t"><b>${y}</b> · ${ago} year${ago > 1 ? 's' : ''} ago${trip ? ` · <span style="color:${C.color[trip.cat]}">${esc(C.periodTitle('trip', trip))}</span>` : ''}</div><div class="s">${esc(top.join(' · ') || (home ? 'At home' : ''))}${ph.length ? ` · 📷 ${ph.length}` : ''}</div></div></div>`);
    }
    if (!rows.length) return '';
    return `<h3>On this day · ${now.getDate()} ${C.MONTHS[m]}</h3><div class="list">${rows.join('')}</div>`;
  }

  // ======================= Photos =======================
  const IMG = /\.(jpe?g|png|gif|webp|avif|bmp)$/i, HEIC = /\.(heic|heif)$/i, VID = /\.(mp4|mov|m4v|3gp|webm)$/i;
  const PHOTO_INDEX_V = 3; // bump when photo dating changes, so existing indexes are re-read
  const P = { items: [], byPath: new Map(), dirHandle: null, files: null, access: 'none', name: '', fix: {}, hide: {} };
  // ---------- photo dates you corrected (kv 'photoFix': path → taken time); kept through re-scans and in save files ----------
  function applyFix() {
    for (const x of P.items) {
      const f = P.fix[x.path];
      if (f) { if (x.src !== 'manual') { x.was = x.t; x.wasSrc = x.src; } x.t = f; x.src = 'manual'; }
      else if (x.src === 'manual') { x.t = x.was ?? x.t; x.src = x.wasSrc || 'file'; delete x.was; delete x.wasSrc; }
      if (P.hide[x.path]) x.hidden = true; else delete x.hidden;
      delete x.dup;
    }
    P.items.sort((a, b) => a.t - b.t);
    markDups();
    P.byPath = new Map(P.items.map((x) => [x.path, x]));
  }
  // Duplicates: the same photo more than once (Takeout puts a copy in every album, "IMG_1(1).jpg", "-edited" copies,
  // a HEIC beside its JPG). Same kind, same moment to the second, and the same name once copy marks are taken off,
  // or the same file size. One of each set stays (a JPG over a HEIC, then an edited copy, then the bigger file);
  // the rest are hidden like photos you hid, unless Settings → Photos says to show them. Nothing is deleted.
  const baseName = (p) => p.split('/').pop().toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/(\(\d+\)|~\d+|[ _-]copy( \d+)?| - copy( \(\d+\))?|[-_ ]edited|[-_ ]edit|[-_ ]bearbeitet|[-_ ]modifié|\.mp)+$/g, '').trim();
  function markDups() {
    P.dupCount = 0;
    const groups = new Map();
    for (const x of P.items) {
      if (x.approx || x.hidden) continue; // folder-name dates are shared by whole folders: no telling copies apart
      const sec = Math.round(x.t / 1000), kind = x.kind === 'vid' ? 'v' : 'i';
      for (const k of [kind + sec + '|n|' + baseName(x.path), x.sz ? kind + sec + '|s|' + x.sz : null]) {
        if (!k) continue;
        const g = groups.get(k); if (g) g.push(x); else groups.set(k, [x]);
      }
    }
    const score = (x) => (x.kind === 'heic' ? 0 : 4) + (/edit|bearbeitet|modifi/i.test(x.path) ? 2 : 0) + (x.g ? 1 : 0);
    const seen = new Set();
    for (const g of groups.values()) {
      const live = g.filter((x) => !x.dup && !seen.has(x));
      if (live.length < 2) continue;
      live.sort((a, b) => score(b) - score(a) || (b.sz || 0) - (a.sz || 0) || a.path.length - b.path.length);
      const keep = live[0];
      if (!keep.g) { const withG = live.find((x) => x.g); if (withG) keep.g = withG.g; } // keep the location if only a copy had it
      for (const x of live.slice(1)) { x.dup = keep.path; seen.add(x); P.dupCount++; if (!C.settings.showDups) x.hidden = true; }
    }
  }
  async function saveFix() {
    applyFix();
    await DB.put('kv', 'photoFix', P.fix);
    await DB.put('kv', 'photoHide', P.hide);
    await DB.put('kv', 'photos', { name: P.name, items: P.items, indexedAt: Date.now(), v: PHOTO_INDEX_V });
  }
  // Move photos to another day. keepGaps: shift them all by the same number of days (so a 3-day trip stays 3 days);
  // otherwise each lands on that day at its own time of day. Returns what's needed to undo it.
  // a photo's hidden duplicate copies go wherever it goes: otherwise, once moved apart, the copies stop matching
  // it and pop up as extra photos where it used to be
  function withCopies(paths) {
    const set = new Set(paths);
    for (const x of P.items) if (x.dup && set.has(x.dup)) set.add(x.path);
    return [...set];
  }
  async function movePhotos(paths, day, keepGaps) {
    const xs = withCopies(paths).map((p) => P.byPath.get(p)).filter(Boolean);
    const shown = paths.length;
    if (!xs.length) return null;
    const undo = xs.map((x) => [x.path, P.fix[x.path] ?? null]);
    const first = Math.min(...xs.map((x) => Math.floor(x.t / DAY)));
    for (const x of xs) P.fix[x.path] = keepGaps ? x.t + (day - first) * DAY : day * DAY + (((x.t % DAY) + DAY) % DAY);
    await saveFix();
    return { undo, n: shown };
  }
  async function undoMove(u) {
    if (!u) return;
    for (const [p, f] of u.undo || []) { if (f == null) delete P.fix[p]; else P.fix[p] = f; }
    for (const [p, was] of u.hide || []) { if (was) P.hide[p] = 1; else delete P.hide[p]; }
    await saveFix();
  }
  // hidden photos stay indexed but don't show anywhere; Settings can bring them back
  async function hidePhotos(paths) { const all = withCopies(paths); const undo = all.map((p) => [p, !!P.hide[p]]); for (const p of all) P.hide[p] = 1; await saveFix(); return { hide: undo, n: paths.length }; }
  async function unhideAll() { P.hide = {}; await saveFix(); }
  async function resetPhoto(path) { for (const p of withCopies([path])) delete P.fix[p]; await saveFix(); }
  // items: {path, t: local wall-clock ms, g: [lat,lng] | null, src: 'takeout'|'exif'|'file', kind: 'img'|'heic'|'vid'}

  async function loadPhotos() {
    const rec = await DB.get('kv', 'photos');
    if (rec) { P.items = rec.items; P.name = rec.name; P.stale = rec.v !== PHOTO_INDEX_V && P.items.length > 0; } else { P.items = []; P.name = ''; P.stale = false; }
    P.dirHandle = (await DB.get('kv', 'photoDir')) || null;
    P.fix = (await DB.get('kv', 'photoFix')) || {};
    P.hide = (await DB.get('kv', 'photoHide')) || {};
    applyFix();
    if (P.dirHandle) {
      try { P.access = (await P.dirHandle.queryPermission({ mode: 'read' })) === 'granted' ? 'ok' : 'ask'; } catch { P.access = 'ask'; }
    } else P.access = P.items.length ? 'lost' : 'none';
  }
  const offsetNear = (utc) => {
    const vs = S.data.visits;
    let lo = 0, hi = vs.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (vs[m].s < utc) lo = m + 1; else hi = m; }
    return vs.length ? vs[Math.max(0, Math.min(lo, vs.length - 1))].o : 0;
  };

  // --- minimal EXIF reader (JPEG): DateTimeOriginal + GPS ---
  function readExif(buf) {
    const dv = new DataView(buf);
    if (dv.byteLength < 4 || dv.getUint16(0) !== 0xffd8) return null;
    let off = 2;
    while (off + 4 < dv.byteLength) {
      const mk = dv.getUint16(off);
      if ((mk & 0xff00) !== 0xff00) return null;
      const len = dv.getUint16(off + 2);
      if (mk === 0xffe1 && dv.getUint32(off + 4) === 0x45786966) return parseTiff(dv, off + 10);
      if (mk === 0xffda) return null;
      off += 2 + len;
    }
    return null;
  }
  function parseTiff(dv, t) {
    const T0 = t; // where the TIFF data starts in the file
    const le = dv.getUint16(t) === 0x4949;
    const u16 = (o) => dv.getUint16(t + o, le), u32 = (o) => dv.getUint32(t + o, le);
    const str = (o, n) => { let s = ''; for (let i = 0; i < n - 1 && t + o + i < dv.byteLength; i++) s += String.fromCharCode(dv.getUint8(t + o + i)); return s; };
    const ifd = (o) => {
      const tags = {};
      if (t + o + 2 > dv.byteLength) return tags;
      const n = u16(o);
      for (let i = 0; i < n; i++) {
        const e = o + 2 + i * 12;
        if (t + e + 12 > dv.byteLength) break;
        const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
        const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
        const bytes = (sizes[type] || 1) * cnt;
        const vo = bytes > 4 ? u32(e + 8) : e + 8;
        if (type === 2) tags[tag] = str(vo, cnt);
        else if (type === 3) tags[tag] = u16(vo);
        else if (type === 4) tags[tag] = u32(vo);
        else if (type === 5) { const a = []; for (let k = 0; k < cnt; k++) a.push(u32(vo + k * 8) / (u32(vo + k * 8 + 4) || 1)); tags[tag] = a; }
      }
      return tags;
    };
    try {
      const i0 = ifd(u32(4));
      const ex = i0[0x8769] ? ifd(i0[0x8769]) : {};
      const gp = i0[0x8825] ? ifd(i0[0x8825]) : {};
      const dt = ex[0x9003] || ex[0x9004] || i0[0x0132];
      let t = null;
      const m = dt && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(dt);
      if (m && +m[1] > 1990) t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
      let g = null;
      if (gp[2] && gp[4]) {
        const dms = (a) => a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600;
        const lat = dms(gp[2]) * (gp[1] === 'S' ? -1 : 1), lng = dms(gp[4]) * (gp[3] === 'W' ? -1 : 1);
        if (isFinite(lat) && isFinite(lng) && (lat || lng)) g = [lat, lng];
      }
      // the small preview most cameras and phones store inside the photo (IFD1), and which way up the photo is
      let th = null;
      try {
        const o0 = u32(4), n0 = u16(o0), nx = u32(o0 + 2 + n0 * 12);
        if (nx) { const i1 = ifd(nx); if (i1[0x0201] && i1[0x0202]) th = [T0 + i1[0x0201], i1[0x0202]]; }
      } catch {}
      // the rest, for the photo's info panel
      const num = (v) => (Array.isArray(v) ? v[0] : v);
      const info = { make: (i0[0x010f] || '').trim(), model: (i0[0x0110] || '').trim(), lens: (ex[0xa434] || '').trim(), soft: (i0[0x0131] || '').trim(),
        dt: dt || '', off: ex[0x9011] || ex[0x9010] || '', exp: num(ex[0x829a]), f: num(ex[0x829d]), iso: num(ex[0x8827]), mm: num(ex[0x920a]), mm35: num(ex[0xa405]),
        w: num(ex[0xa002]), h: num(ex[0xa003]), alt: gp[6] != null ? num(gp[6]) * (gp[5] === 1 ? -1 : 1) : null, flash: ex[0x9209] };
      return { t, g, orient: i0[0x0112] || 1, th, info };
    } catch { return null; }
  }

  // EXIF inside other containers (HEIC/HEIF, PNG eXIf, WebP EXIF): find the TIFF header and read it
  function findExif(buf) {
    const b = new Uint8Array(buf);
    const at = (i, str) => { for (let k = 0; k < str.length; k++) if (b[i + k] !== str.charCodeAt(k)) return false; return true; };
    const isTiff = (i) => (b[i] === 0x49 && b[i + 1] === 0x49 && b[i + 2] === 0x2a && b[i + 3] === 0) || (b[i] === 0x4d && b[i + 1] === 0x4d && b[i + 2] === 0 && b[i + 3] === 0x2a);
    for (let i = 0; i < b.length - 10; i++) {
      if (b[i] === 0x45 && at(i, 'Exif\0\0') && isTiff(i + 6)) return parseTiff(new DataView(buf), i + 6);
      if ((b[i] === 0x65 && at(i, 'eXIf')) || (b[i] === 0x45 && at(i, 'EXIF'))) { for (const o of [4, 8]) if (isTiff(i + o)) return parseTiff(new DataView(buf), i + o); }
    }
    return null;
  }
  // MP4 / MOV / 3GP: creation time in moov/mvhd (seconds since 1904, UTC). moov can be at the start or the end.
  async function videoTime(file) {
    const rd = async (o, n) => new DataView(await file.slice(o, o + n).arrayBuffer());
    let off = 0;
    for (let guard = 0; guard < 64 && off + 8 <= file.size; guard++) {
      const h = await rd(off, 16);
      let size = h.getUint32(0);
      const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
      if (size === 1) size = h.getUint32(8) * 4294967296 + h.getUint32(12);
      else if (size === 0) size = file.size - off;
      if (size < 8) return null;
      if (type === 'moov') {
        const m = new Uint8Array(await file.slice(off, off + Math.min(size, 4 * 1024 * 1024)).arrayBuffer());
        for (let i = 8; i < m.length - 24; i++) {
          if (m[i] === 0x6d && m[i + 1] === 0x76 && m[i + 2] === 0x68 && m[i + 3] === 0x64) { // 'mvhd'
            const dv = new DataView(m.buffer, i + 4);
            const secs = dv.getUint8(0) === 1 ? dv.getUint32(4) * 4294967296 + dv.getUint32(8) : dv.getUint32(4);
            const utc = (secs - 2082844800) * 1000;
            return utc > Date.UTC(1995, 0, 1) && utc < Date.now() + DAY ? utc : null;
          }
        }
        return null;
      }
      off += size;
    }
    return null;
  }
  // Dates in file names: IMG_20170422_153012, VID_20170422_153012, PXL_20170422_153012345, 20170422_153012,
  // Screenshot_2017-04-22-15-30-12, IMG-20170422-WA0001 (date only), "2017-04-22 15.30.12", 1492873812345 (ms)
  function nameTime(path) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    const m = /(?<!\d)((?:19|20)\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[ _T.-]?([01]\d|2[0-3])[-_.:h]?([0-5]\d)[-_.:m]?([0-5]\d)\d{0,3})?(?!\d)/.exec(name);
    if (m) {
      const t = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0, m[6] ? +m[6] : 0);
      if (t < Date.now() + DAY) return { t, local: true, exact: !!m[4] };
    }
    const ms = /(?<!\d)(1[2-9]\d{11})(?!\d)/.exec(name);
    if (ms && +ms[1] < Date.now() + DAY) return { t: +ms[1], local: false, exact: true };
    return null;
  }

  // A date in a folder name, deepest folder first: "2015-07-21 Wales", "2015-07 Wales", "July 2015", "America Holiday 2008", "2019".
  // Returns the period it names: { t0, t1 } in local wall-clock ms, the folder's name, and how precise it is.
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function folderDate(path) {
    const dirs = path.split('/').slice(0, -1).reverse();
    const thisYear = new Date().getUTCFullYear();
    for (const dir of dirs) {
      const name = dir.toLowerCase();
      let m = /(?<!\d)((?:19|20)\d\d)[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])(?!\d)/.exec(name);
      if (m && +m[1] <= thisYear) { const t0 = Date.UTC(+m[1], +m[2] - 1, +m[3]); return { t0, t1: t0 + DAY, dir, approx: 'day' }; }
      m = /(?<!\d)((?:19|20)\d\d)[-_. ](0[1-9]|1[0-2])(?!\d)/.exec(name);
      let y, mo;
      if (m) { y = +m[1]; mo = +m[2] - 1; }
      else {
        const mn = /(?<![a-z])(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ ,_.-]*((?:19|20)\d\d)(?!\d)/.exec(name) || /(?<!\d)((?:19|20)\d\d)[ ,_.-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?![a-z]{0,6}\d)/.exec(name);
        if (mn) { const a = /\d/.test(mn[1]) ? mn[1] : mn[2], b = /\d/.test(mn[1]) ? mn[2] : mn[1]; y = +a; mo = MONTHS.indexOf(b); }
      }
      if (y && y <= thisYear) return { t0: Date.UTC(y, mo, 1), t1: Date.UTC(y, mo + 1, 1), dir, approx: 'month' };
      m = /(?<!\d)((?:19|20)\d\d)(?!\d)/.exec(name);
      if (m && +m[1] <= thisYear) return { t0: Date.UTC(+m[1], 0, 1), t1: Date.UTC(+m[1] + 1, 0, 1), dir, approx: 'year' };
    }
    return null;
  }

  // --- Google Takeout sidecars: IMG.jpg.json, IMG.jpg.supplemental-metadata.json (often truncated), IMG.jpg(1).json ---
  function sidecarIndex(jsonFiles) {
    const byDir = new Map();
    for (const f of jsonFiles) {
      const i = f.path.lastIndexOf('/');
      const dir = f.path.slice(0, i), name = f.path.slice(i + 1);
      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir).push({ name, base: name.replace(/\.json$/i, ''), f });
    }
    return byDir;
  }
  function findSidecar(byDir, path) {
    const i = path.lastIndexOf('/');
    const dir = path.slice(0, i), name = path.slice(i + 1);
    const list = byDir.get(dir);
    if (!list) return null;
    const cands = [name, name.replace(/-(edited|bearbeitet|modifié)(\.\w+)$/i, '$2')];
    const dup = /^(.*)\((\d+)\)(\.\w+)$/.exec(name);
    if (dup) cands.push(dup[1] + dup[3] + '(' + dup[2] + ')');
    for (const c of cands) {
      let hit = list.find((j) => j.base === c || j.base === c + '.supplemental-metadata');
      if (hit) return hit.f;
      // Takeout truncates long sidecar names (to 46-51 characters)
      hit = list.find((j) => j.base.length >= 20 && (c + '.supplemental-metadata').startsWith(j.base) && j.base.length > c.length * 0.6);
      if (hit) return hit.f;
      if (dup) { hit = list.find((j) => j.base.startsWith(c.replace(/\(\d+\)$/, '')) && j.base.endsWith('(' + dup[2] + ')')); if (hit) return hit.f; }
    }
    // Truncated media name: sidecar base is a prefix of the media name
    const stem = name.replace(/\.\w+$/, '');
    const hit = list.find((j) => j.base.length >= 30 && name.startsWith(j.base.replace(/\.(supplemental-metadata|suppl.*)$/i, '')) && stem.length >= 30);
    return hit ? hit.f : null;
  }

  async function* walk(dir, prefix) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'file') yield { path: prefix + name, handle: h };
      else if (!name.startsWith('.')) yield* walk(h, prefix + name + '/');
    }
  }

  // entries: [{path, getFile: () => Promise<File>}]
  async function indexEntries(entries, progress) {
    const media = entries.filter((e) => IMG.test(e.path) || HEIC.test(e.path) || VID.test(e.path));
    const jsons = entries.filter((e) => /\.json$/i.test(e.path));
    const byDir = sidecarIndex(jsons);
    const items = [];
    let n = 0, fromTakeout = 0, fromExif = 0, fromFile = 0, fromVideo = 0, fromName = 0, fromFolder = 0;
    for (const e of media) {
      if (++n % 50 === 0) { progress(`Reading photos… ${n.toLocaleString()} / ${media.length.toLocaleString()}`); await new Promise((r) => setTimeout(r)); }
      const kind = VID.test(e.path) ? 'vid' : HEIC.test(e.path) ? 'heic' : 'img';
      // When it was taken, best source first: the photo's own data (EXIF), the video's own data,
      // Google Takeout's photoTakenTime, a date in the file name, and only then the file's date.
      let t = null, g = null, src = '', file = null, upload = null;
      const getFile = async () => (file = file || (await e.getFile()));
      if (kind !== 'vid') {
        try {
          const buf = await (await getFile()).slice(0, 512 * 1024).arrayBuffer();
          const ex = readExif(buf) || findExif(buf);
          if (ex) { if (ex.t) { t = ex.t; src = 'exif'; } if (ex.g) g = ex.g; }
        } catch {}
      } else {
        try { const utc = await videoTime(await getFile()); if (utc) { t = utc + offsetNear(utc) * 60000; src = 'video'; } } catch {}
      }
      const sc = findSidecar(byDir, e.path);
      if (sc) {
        try {
          const j = JSON.parse(await (await sc.getFile()).text());
          const ts = +((j.photoTakenTime && j.photoTakenTime.timestamp) || 0);
          if (!t && ts > 0) { const utc = ts * 1000; t = utc + offsetNear(utc) * 60000; src = 'takeout'; }
          if (j.creationTime && +j.creationTime.timestamp) upload = +j.creationTime.timestamp * 1000; // when it was uploaded: last resort
          const geo = (j.geoData && (j.geoData.latitude || j.geoData.longitude) && j.geoData) || (j.geoDataExif && (j.geoDataExif.latitude || j.geoDataExif.longitude) && j.geoDataExif);
          if (!g && geo) g = [geo.latitude, geo.longitude];
        } catch {}
      }
      if (!t) {
        const nt = nameTime(e.path);
        if (nt) { t = nt.local ? nt.t : nt.t + offsetNear(nt.t) * 60000; src = 'name'; }
      }
      let approx, fdir;
      if (!t) {
        let ft = null;
        try { const f = await getFile(); const utc = Math.min(f.lastModified || Infinity, upload || Infinity); if (isFinite(utc)) ft = utc + offsetNear(utc) * 60000; } catch {}
        // nothing in the photo itself: a date or year in its folder's name beats the file's date (copies reset that),
        // unless the file's date falls inside the folder's period, which makes it the more precise of the two
        const fd = folderDate(e.path);
        if (fd && !(ft != null && ft >= fd.t0 && ft < fd.t1)) {
          t = fd.approx === 'day' ? fd.t0 + DAY / 2 : fd.approx === 'month' ? fd.t0 + 14 * DAY + DAY / 2 : Date.UTC(new Date(fd.t0).getUTCFullYear(), 6, 1, 12);
          src = 'folder'; approx = fd.approx; fdir = fd.dir;
        } else if (ft != null) { t = ft; src = 'file'; if (fd) fdir = fd.dir; }
        else continue;
      }
      if (src === 'takeout') fromTakeout++; else if (src === 'exif') fromExif++; else if (src === 'video') fromVideo++; else if (src === 'name') fromName++; else if (src === 'folder') fromFolder++; else fromFile++;
      const it = { path: e.path, t, g: g ? [Math.round(g[0] * 1e5) / 1e5, Math.round(g[1] * 1e5) / 1e5] : null, src, kind };
      if (approx) it.approx = approx;
      if (fdir) it.fdir = fdir;
      if (file && file.size) it.sz = file.size;
      items.push(it);
    }
    items.sort((a, b) => a.t - b.t);
    return { items, fromTakeout, fromExif, fromFile, fromVideo, fromName, fromFolder };
  }

  // Reading photos shows in the top bar too, so it's clear it carries on with Settings closed
  function busy(t) {
    const el = document.getElementById('photobusy');
    if (!el) return;
    el.hidden = !t;
    el.textContent = t ? '📷 ' + t : '';
  }
  const withBusy = (progress = () => {}) => (t) => { try { progress(t); } catch {} busy(t); };
  async function chooseFolder(progress) {
    try { return await chooseFolder0(withBusy(progress)); } finally { busy(''); }
  }
  async function chooseFolder0(progress) {
    let entries, name, handle = null;
    if (window.showDirectoryPicker) {
      handle = await window.showDirectoryPicker({ id: 'mytimeline-photos', mode: 'read' });
      name = handle.name;
      entries = [];
      progress('Listing files…');
      for await (const f of walk(handle, '')) { entries.push({ path: f.path, getFile: () => f.handle.getFile() }); if (entries.length % 500 === 0) progress(`Listing files… ${entries.length.toLocaleString()}`); }
    } else {
      const files = await new Promise((res) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.multiple = true;
        if (!/Android|iPhone|iPad/i.test(navigator.userAgent)) inp.webkitdirectory = true; else inp.accept = 'image/*,video/*,.json';
        inp.onchange = () => res([...inp.files]);
        inp.click();
      });
      if (!files.length) return null;
      name = files[0].webkitRelativePath ? files[0].webkitRelativePath.split('/')[0] : 'Selected photos';
      entries = files.map((f) => ({ path: f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name, getFile: async () => f }));
      P.files = new Map(entries.map((e, i) => [e.path, files[i]]));
    }
    return finishIndex(entries, name, handle, progress);
  }
  async function finishIndex(entries, name, handle, progress) {
    let r;
    try { r = await indexEntries(entries, withBusy(progress)); } finally { busy(''); }
    P.items = r.items; P.name = name; P.dirHandle = handle;
    applyFix();
    P.byPath = new Map(P.items.map((x) => [x.path, x]));
    P.access = handle || P.files ? 'ok' : 'lost';
    await DB.put('kv', 'photos', { name, items: P.items, indexedAt: Date.now(), v: PHOTO_INDEX_V });
    P.stale = false;
    if (handle) await DB.put('kv', 'photoDir', handle); else await DB.del('kv', 'photoDir');
    return r;
  }
  async function reconnect() {
    if (!P.dirHandle) return false;
    try { P.access = (await P.dirHandle.requestPermission({ mode: 'read' })) === 'granted' ? 'ok' : 'ask'; } catch { P.access = 'ask'; }
    if (P.access === 'ok' && P.stale) await redate();
    return P.access === 'ok';
  }
  // Re-read an existing photo folder with the current dating rules (keeps the same folder).
  async function redate(progress = () => {}) {
    if (!P.dirHandle || P.access !== 'ok') return null;
    const entries = [];
    busy('Checking photo dates…');
    try { for await (const f of walk(P.dirHandle, '')) entries.push({ path: f.path, getFile: () => f.handle.getFile() }); } catch (e) { busy(''); throw e; }
    return finishIndex(entries, P.name, P.dirHandle, progress);
  }
  async function fileFor(path) {
    if (P.files && P.files.has(path)) return P.files.get(path);
    if (!P.dirHandle || P.access !== 'ok') throw new Error('no access');
    const parts = path.split('/');
    let d = P.dirHandle;
    for (const seg of parts.slice(0, -1)) d = await d.getDirectoryHandle(seg);
    return (await d.getFileHandle(parts.at(-1))).getFile();
  }

  function lowerBound(t) { const a = P.items; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m].t < t) lo = m + 1; else hi = m; } return lo; }
  function photosBetween(t0, t1) { const out = []; for (let i = lowerBound(t0); i < P.items.length && P.items[i].t < t1; i++) if (!P.items[i].hidden) out.push(P.items[i]); return out; }
  function photosInDay(d) { return P.items.length ? photosBetween(d * DAY, (d + 1) * DAY) : []; }
  function photosAtPlace(p) {
    const pl = S.data.places[p];
    const set = new Set();
    for (const v of S.data.visits) if (v.p === p) for (const x of photosBetween(v.s + v.o * 60000, v.e + v.o * 60000)) if (!x.g || km(x.g[0], x.g[1], pl.lat, pl.lng) < 1) set.add(x);
    for (const x of P.items) if (!x.hidden && x.g && km(x.g[0], x.g[1], pl.lat, pl.lng) < 0.12) set.add(x);
    return [...set].sort((a, b) => a.t - b.t);
  }

  let urls = [];
  function revokeAll() { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; }
  // when a photo was taken, as text, saying how sure we are
  function whenText(x) {
    const d = new Date(x.t), iso = d.toISOString();
    if (x.src === 'manual') return `${iso.slice(0, 16).replace('T', ' ')} (date set by you${x.was != null ? ', was ' + new Date(x.was).toISOString().slice(0, 10) : ''})`;
    if (x.src === 'folder') {
      const when = x.approx === 'year' ? 'Some time in ' + d.getUTCFullYear() : x.approx === 'month' ? 'Some time in ' + d.toLocaleString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) : iso.slice(0, 10);
      return `${when} (approximate: from the folder name “${esc(x.fdir || '')}”)`;
    }
    return iso.slice(0, 16).replace('T', ' ') + (x.src === 'file' ? (x.fdir ? ` (date from file, matches folder “${esc(x.fdir)}”)` : ' (date from file, may be off)') : '');
  }
  function galleryHtml(list, title = 'Photos', limit = 60) {
    if (!P.items.length) return '';
    if (!list.length) return '';
    const access = P.access === 'ok' ? '' : P.access === 'ask'
      ? `<div class="note small">${list.length} photos from “${esc(P.name)}”. <button class="link" data-act="photo-reconnect">Allow access to show them</button></div>`
      : `<div class="note small">${list.length} photos from “${esc(P.name)}”. <button class="link" data-act="photo-folder">Choose the folder again</button> to show them.</div>`;
    const gid = 'g' + Math.random().toString(36).slice(2, 8);
    const newest = C.LS.getItem('mt.psort') === 'desc';
    list = [...list].sort((a, b) => newest ? b.t - a.t : a.t - b.t);
    C.galleries[gid] = list;
    return `<div class="pgal" data-gal="${gid}" data-title="${esc(title)}" data-limit="${limit}"><h3 class="phead">${title} <span class="muted small">· ${list.length}</span>${access ? '' : `<span class="pzoom"><button class="psort" data-act="psort" title="Change the order of the photos">${newest ? '↓ Newest first' : '↑ Oldest first'}</button><button data-act="pz" data-z="-1" title="Smaller photos, more per row">−</button><button data-act="pz" data-z="1" title="Bigger photos, fewer per row">+</button></span>`}</h3>${access || `<div class="pgrid">${list.slice(0, limit).map((x, i) => `<div class="pcell" data-gal="${gid}" data-i="${i}" data-path="${esc(x.path)}" title="${esc(x.path)}\n${whenText(x)}"><span class="pchk" title="Select. Then right-click (or press and hold on a phone) to move or hide"></span>${x.approx === 'year' || x.approx === 'month' ? `<span class="papprox">~${x.approx === 'year' ? new Date(x.t).getUTCFullYear() : MONTHS[new Date(x.t).getUTCMonth()][0].toUpperCase() + MONTHS[new Date(x.t).getUTCMonth()].slice(1) + ' ' + new Date(x.t).getUTCFullYear()}</span>` : ''}${x.kind === 'heic' ? '<span class="ptype">HEIC</span>' : thumbTag(x) + (x.kind === 'vid' ? '<span class="vplay">▶</span>' : '')}</div>`).join('')}</div>${list.length > limit ? `<button class="link small" data-act="gal-more" data-gal="${gid}" data-limit="${limit}">Show all ${list.length}</button>` : ''}`}</div>`;
  }
  // A still from a video, made once per video and kept for the session (a small JPEG).
  const vthumbs = new Map();
  let vbusy = 0; const vqueue = [];
  function videoThumb(path) {
    if (vthumbs.has(path)) return vthumbs.get(path);
    const p = new Promise((res, rej) => { vqueue.push([path, res, rej]); pump(); });
    vthumbs.set(path, p);
    p.catch(() => {});
    return p;
  }
  function pump() {
    while (vbusy < 2 && vqueue.length) {
      const [path, res, rej] = vqueue.shift();
      vbusy++;
      grabFrame(path).then(res, rej).finally(() => { vbusy--; pump(); });
    }
  }
  async function grabFrame(path) {
    const f = await fileFor(path);
    const src = URL.createObjectURL(f);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = src;
    try {
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('cannot play')); setTimeout(() => rej(new Error('timeout')), 15000); });
      // a moment in, to skip black first frames
      const at = Math.min(1, (v.duration || 0) * 0.25);
      await new Promise((res, rej) => { v.onseeked = res; v.onerror = () => rej(new Error('cannot seek')); setTimeout(() => rej(new Error('timeout')), 15000); v.currentTime = at || 0.01; });
      if (!v.videoWidth) throw new Error('no picture');
      const sc = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * sc); c.height = Math.round(v.videoHeight * sc);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
      if (!blob) throw new Error('no picture');
      return URL.createObjectURL(blob);
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(src); }
  }
  const thumbTag = (x, cls = '') => (x.kind === 'img' ? `<img${cls ? ` class="${cls}"` : ''} data-pthumb="${esc(x.path)}" alt="" loading="lazy">` : x.kind === 'vid' ? `<img${cls ? ` class="${cls}"` : ''} data-pthumb="${esc(x.path)}" data-vid="1" alt="" loading="lazy">` : '');
  // Small thumbnails (about 400 px), made once per photo and kept for the session. Showing the full photos scaled down
  // made big grids slow: every repaint (ticking a box, scrolling) had to redraw thousands of camera-size images.
  // They're also kept on this computer (a separate browser database, 'mytimeline-thumbs'), so next time they show at once.
  const thumbs = new Map(), thumbDone = new Set(), tq = []; let tBusy = 0;
  const TDB = { db: null, opening: null };
  const tdb = () => TDB.opening || (TDB.opening = new Promise((res) => {
    try { const r = indexedDB.open('mytimeline-thumbs', 1); r.onupgradeneeded = () => r.result.createObjectStore('t'); r.onsuccess = () => res((TDB.db = r.result)); r.onerror = () => res(null); } catch { res(null); }
  }));
  const tget = async (k) => { const db = await tdb(); if (!db) return null; return new Promise((res) => { try { const q = db.transaction('t').objectStore('t').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch { res(null); } }); };
  const tput = async (k, blob) => { const db = await tdb(); if (!db) return; try { db.transaction('t', 'readwrite').objectStore('t').put(blob, k); } catch {} };
  // Straight away: the preview stored inside the photo (read from its first 128 KB, no decoding of the full photo)
  const ROT = { 3: 'rotate(180deg)', 6: 'rotate(90deg)', 8: 'rotate(-90deg)' };
  async function exifThumb(path) {
    const f = await fileFor(path);
    const ex = readExif(await f.slice(0, 131072).arrayBuffer());
    if (!ex || !ex.th || ex.th[1] < 500 || ex.th[0] + ex.th[1] > 131072) return null;
    return { url: URL.createObjectURL(new Blob([f.slice(ex.th[0], ex.th[0] + ex.th[1])], { type: 'image/jpeg' })), rot: ROT[ex.orient] || '' };
  }
  function smallThumb(path) {
    if (thumbs.has(path)) return thumbs.get(path);
    const pr = new Promise((res, rej) => { tq.push({ path, res, rej }); tpump(); });
    thumbs.set(path, pr);
    pr.catch(() => thumbs.delete(path));
    return pr;
  }
  function tpump() {
    while (tBusy < 6 && tq.length) {
      const j = tq.pop(); tBusy++; // newest first: the photos just scrolled to come before ones scrolled past
      (async () => {
        const f = await fileFor(j.path);
        const key = j.path + '|' + f.size + '|' + f.lastModified;
        const hit = await tget(key);
        if (hit) return URL.createObjectURL(hit);
        try {
          const bmp = await createImageBitmap(f, { resizeWidth: 360, resizeQuality: 'medium' });
          const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
          c.getContext('2d').drawImage(bmp, 0, 0); bmp.close && bmp.close();
          const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
          tput(key, b);
          return URL.createObjectURL(b);
        } catch { return URL.createObjectURL(f); } // a format the browser can show but not resize: use the file itself
      })().then(j.res, j.rej).finally(() => { tBusy--; tpump(); });
    }
  }
  function hydratePhotos(root) {
    if (P.access !== 'ok') return;
    const imgs = [...root.querySelectorAll('img[data-pthumb]')];
    const io = new IntersectionObserver((ents) => {
      for (const en of ents) {
        if (!en.isIntersecting) continue;
        io.unobserve(en.target);
        const img = en.target;
        if (img.dataset.vid) { videoThumb(img.dataset.pthumb).then((u) => { img.src = u; }).catch(() => img.replaceWith(Object.assign(document.createElement('span'), { className: 'ptype', textContent: '▶ video' }))); continue; }
        let done = false;
        if (!thumbDone.has(img.dataset.pthumb)) exifThumb(img.dataset.pthumb).then((r) => { if (r && !done) { img.src = r.url; img.style.transform = r.rot; } else if (r) URL.revokeObjectURL(r.url); }).catch(() => {});
        smallThumb(img.dataset.pthumb).then((u) => { done = true; thumbDone.add(img.dataset.pthumb); img.style.transform = ''; img.src = u; }).catch(() => img.replaceWith(Object.assign(document.createElement('span'), { className: 'ptype', textContent: 'missing' })));
      }
    }, { root: null, rootMargin: '600px' });
    imgs.forEach((i) => io.observe(i));
  }
  async function openLightbox(list, i) {
    let lb = document.getElementById('lightbox');
    if (!lb) {
      lb = document.createElement('div');
      lb.id = 'lightbox';
      document.body.appendChild(lb);
    }
    const x = list[i];
    lb.innerHTML = `${i > 0 ? '<button class="lbnav prev" data-lb="prev" title="Previous (←)">‹</button>' : ''}${i < list.length - 1 ? '<button class="lbnav next" data-lb="next" title="Next (→)">›</button>' : ''}<button class="lbnav close" data-lb="close" title="Close (Esc)">✕</button><div class="lbinner"><div class="lbmedia"></div><div class="lbcap">${x.src === 'manual' ? `<b>${esc(C.fmtDayLong(Math.floor(x.t / DAY)))} ${C.fmtTime(x.t, 0)}</b> (date set by you <button class="link" data-lb="reset">put back to ${x.was != null ? esc(C.fmtDay(Math.floor(x.was / DAY))) : 'original'}</button>)` : x.src === 'folder' ? whenText(x) : esc(C.fmtDayLong(Math.floor(x.t / DAY))) + ' ' + C.fmtTime(x.t, 0)} · ${esc(x.path)} · ${i + 1}/${list.length} <button class="link" data-lb="day">Open day</button> <button class="link" data-lb="info">ⓘ Photo info</button> <span class="muted">‹ › or ← → to browse, Esc to close</span></div><div class="lbexif" ${C.LS.getItem('mt.lbinfo') === '0' ? 'hidden' : ''}></div></div>`;
    lb.onclick = (e) => {
      const a = e.target.dataset.lb;
      if (a === 'prev') return key({ key: 'ArrowLeft' });
      if (a === 'next') return key({ key: 'ArrowRight' });
      if (a === 'close') return close();
      if (a === 'info') { const p = lb.querySelector('.lbexif'); p.hidden = !p.hidden; C.LS.setItem('mt.lbinfo', p.hidden ? '0' : '1'); return; }
      if (a === 'map' && x.ex && x.ex.g) { close(); const m = C.map(); m.setView(x.ex.g, 15); window.L.circleMarker(x.ex.g, { radius: 7, color: '#fff', weight: 2, fillColor: '#db2777', fillOpacity: 0.95 }).bindTooltip('📷 ' + esc(x.path.split('/').pop())).addTo(C.layer()).openTooltip(); return; }
      if (e.target.closest('.lbexif')) return;
      if (a === 'reset') { resetPhoto(x.path).then(() => { close(); C.render(); }); return; }
      if (a === 'day') { close(); C.go('day/' + C.isoDay(Math.floor(x.t / DAY))); } else if (e.target === lb || e.target.classList.contains('lbmedia')) close();
    };
    const close = () => { lb.remove(); document.removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight' && i < list.length - 1) { document.removeEventListener('keydown', key); openLightbox(list, i + 1); } if (e.key === 'ArrowLeft' && i > 0) { document.removeEventListener('keydown', key); openLightbox(list, i - 1); } };
    document.addEventListener('keydown', key);
    // touch: swipe for next/previous; pinch (or double-tap) to zoom into the photo, drag to look around while zoomed
    let sx = null, z = { s: 1, x: 0, y: 0 }, pinch = null, drag = null, lastTap = 0;
    const img = () => lb.querySelector('.lbmedia img');
    const applyZ = () => { const im = img(); if (im) im.style.transform = z.s > 1 ? `translate(${z.x}px,${z.y}px) scale(${z.s})` : ''; };
    const zoomAt = (s, cx, cy) => {
      const im = img(); if (!im) return;
      const r = im.getBoundingClientRect(), bx = r.left - z.x, by = r.top - z.y; // where the photo sits unzoomed
      const u = (cx - bx - z.x) / z.s, v = (cy - by - z.y) / z.s; // the point of the photo under the fingers stays put
      s = Math.max(1, Math.min(6, s));
      z.s = s; z.x = s === 1 ? 0 : cx - bx - u * s; z.y = s === 1 ? 0 : cy - by - v * s;
      applyZ();
    };
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    lb.ontouchstart = (e) => {
      if (e.touches.length === 2 && img()) { pinch = { d: dist(e.touches), s: z.s }; sx = null; drag = null; return; }
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (z.s > 1) { drag = { x: t.clientX - z.x, y: t.clientY - z.y }; sx = null; } else sx = t.clientX;
      const now = Date.now();
      if (now - lastTap < 300 && img() && e.target.closest('.lbmedia')) { zoomAt(z.s > 1 ? 1 : 2.5, t.clientX, t.clientY); sx = null; drag = null; }
      lastTap = now;
    };
    lb.ontouchmove = (e) => {
      if (pinch && e.touches.length === 2) { e.preventDefault(); const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2; zoomAt(pinch.s * (dist(e.touches) / pinch.d), cx, cy); return; }
      if (drag && e.touches.length === 1) { e.preventDefault(); z.x = e.touches[0].clientX - drag.x; z.y = e.touches[0].clientY - drag.y; applyZ(); }
    };
    lb.ontouchend = (e) => {
      if (e.touches.length < 2) pinch = null;
      if (!e.touches.length) drag = null;
      if (sx === null || z.s > 1) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 50) key({ key: dx < 0 ? 'ArrowRight' : 'ArrowLeft' });
    };
    try {
      const f = await fileFor(x.path);
      const u = URL.createObjectURL(f); urls.push(u);
      $m(lb).innerHTML = x.kind === 'vid' ? `<video src="${u}" controls autoplay></video>` : `<img src="${u}" alt="">`;
      if (x.kind === 'heic') $m(lb).innerHTML += `<div class="small" style="color:#fff">HEIC photos can only be shown if Windows has the HEIF image extension installed.</div>`;
      exifPanel(lb, x, f);
    } catch { $m(lb).innerHTML = `<div style="color:#fff">Can't open this file.</div>`; }
  }
  const $m = (lb) => lb.querySelector('.lbmedia');
  // What the photo itself says (EXIF): when, where and with what
  async function exifPanel(lb, x, f) {
    const el = lb.querySelector('.lbexif');
    if (!el) return;
    let ex = null;
    if (x.kind !== 'vid') { try { const buf = await f.slice(0, 512 * 1024).arrayBuffer(); ex = readExif(buf) || findExif(buf); } catch {} }
    if (!lb.isConnected || lb.querySelector('.lbexif') !== el) return; // moved on to another photo meanwhile
    x.ex = ex;
    const i = (ex && ex.info) || {}, rows = [];
    const row = (k, v) => v && rows.push(`<div><span>${k}</span><b>${v}</b></div>`);
    if (ex && i.dt) {
      const m = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)(?::(\d\d))?/.exec(i.dt);
      row('Taken', m ? esc(C.fmtDayLong(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY)) + ` ${m[4]}:${m[5]}${m[6] ? ':' + m[6] : ''}${i.off ? ' <span class="muted">(UTC' + esc(i.off) + ')</span>' : ''}` : esc(i.dt));
    }
    if (ex && ex.g) {
      const [la, ln] = ex.g, gi = S.geo ? S.geo(la, ln) : null, place = gi ? [gi.town, gi.region, gi.country].filter(Boolean).join(', ') : '';
      row('Location', `${place ? esc(place) + '<br>' : ''}<span class="muted">${la.toFixed(5)}, ${ln.toFixed(5)}${i.alt != null && isFinite(i.alt) ? ' · ' + Math.round(i.alt) + ' m up' : ''}</span> <button class="link" data-lb="map">Show on map</button>`);
    }
    row('Camera', esc([i.make, i.model && i.make && i.model.toLowerCase().startsWith(i.make.toLowerCase()) ? i.model.slice(i.make.length).trim() : i.model].filter(Boolean).join(' ')));
    row('Lens', esc(i.lens));
    const shot = [i.f ? 'f/' + (+i.f).toFixed(1).replace(/\.0$/, '') : '', i.exp ? (i.exp >= 1 ? (+i.exp).toFixed(1).replace(/\.0$/, '') + ' s' : '1/' + Math.round(1 / i.exp) + ' s') : '', i.iso ? 'ISO ' + i.iso : '', i.mm ? Math.round(i.mm * 10) / 10 + ' mm' + (i.mm35 && i.mm35 !== Math.round(i.mm) ? ` (${i.mm35} mm equiv.)` : '') : '', i.flash != null ? (i.flash & 1 ? 'flash' : 'no flash') : ''].filter(Boolean).join(' · ');
    row('Settings', esc(shot));
    row('Size', i.w && i.h ? `${i.w} × ${i.h} (${((i.w * i.h) / 1e6).toFixed(1)} MP)` : '');
    row('Software', esc(i.soft));
    row('File', `${esc(x.path.split('/').pop())} <span class="muted">· ${(f.size / 1e6).toFixed(1)} MB</span>`);
    el.innerHTML = rows.length > 1 ? rows.join('') : `${rows.join('')}<div class="muted">${x.kind === 'vid' ? 'Videos carry no photo info (EXIF).' : 'This photo has no camera info (EXIF) in it.'}</div>`;
  }

  function photoMarkers(list) {
    const L = window.L;
    for (const x of list) if (x.g) L.circleMarker(x.g, { radius: 4, color: '#fff', weight: 1, fillColor: '#db2777', fillOpacity: 0.9 }).bindTooltip('📷 ' + C.fmtTime(x.t, 0)).on('click', () => openLightbox(list, list.indexOf(x))).addTo(C.layer());
  }

  function photoSettingsHtml() {
    const n = P.items.length;
    return `<div class="field"><label>Photos</label>
      <div class="small muted">Pick a folder of photos, such as an unzipped Google Takeout export of Google Photos. They're matched to your days, trips and places by the date and location in each photo (Takeout's .json files or the photo's own data). Photos are read from the folder and never uploaded.</div>
      ${P.stale ? `<div class="note small" style="margin-top:6px">Photo dates now come from when each photo or video was taken (its own data, Takeout info, file name, or a date or year in its folder name) rather than when it was saved. ${P.access === 'ask' ? 'Allow access to the folder to update them automatically, or' : ''} choose <b>Re-scan</b> to update your ${n.toLocaleString()} photos.</div>` : ''}
      ${Object.keys(P.hide).length ? `<div class="small" style="margin-top:6px">${Object.keys(P.hide).length.toLocaleString()} photo${Object.keys(P.hide).length === 1 ? ' is' : 's are'} hidden. <button class="link" data-act="photo-unhide">Show them again</button></div>` : ''}
      ${P.dupCount ? `<div class="small" style="margin-top:6px" id="pdups">${C.settings.showDups ? `${P.dupCount.toLocaleString()} duplicate cop${P.dupCount === 1 ? 'y is' : 'ies are'} showing (the same photo saved more than once). <button class="link" data-act="photo-dups">Hide duplicates</button>` : `${P.dupCount.toLocaleString()} duplicate cop${P.dupCount === 1 ? 'y' : 'ies'} hidden (the same photo saved more than once, such as Takeout album copies). Nothing is deleted. <button class="link" data-act="photo-dups">Show them</button>`}</div>` : ''}
      <div style="margin-top:6px">${n ? `<b>${n.toLocaleString()}</b> photos indexed from “${esc(P.name)}”. ` : ''}<button data-act="photo-folder">${n ? 'Re-scan / choose another folder' : 'Choose photo folder…'}</button>${n ? ' <button data-act="photo-forget">Remove</button>' : ''} <span id="photoprog" class="small muted"></span></div></div>`;
  }

  // ======================= Journey replay =======================
  let R = null;
  function buildSequence(t0, t1) {
    const pts = [];
    for (const q of C.routeInRange(t0, t1)) pts.push({ ll: [q[0], q[1]], t: q[2] });
    for (const v of S.data.visits) {
      if (v.e < t0 || v.s > t1 || v.dup) continue;
      pts.push({ ll: C.visitLL(v), t: Math.max(v.s, t0), p: v.p, name: C.visitName(v), stay: Math.min(v.e, t1) - Math.max(v.s, t0) });
    }
    for (const m of S.data.moves) {
      if (m.s < t0 || m.s > t1 || !m.a || !m.b || m.bad) continue;
      pts.push({ ll: m.a, t: m.s }); pts.push({ ll: m.b, t: m.e, flight: m.m === 'FLYING' });
    }
    pts.sort((a, b) => a.t - b.t || (a.stay ? 1 : 0) - (b.stay ? 1 : 0)); // arriving comes before staying
    // while you're stopped somewhere, the phone's jittery points just make the dot wobble: leave them out
    const stays = pts.filter((q) => q.stay).map((q) => [q.t, q.t + q.stay]);
    if (stays.length) {
      let si = 0;
      for (let i = pts.length - 1; i >= 0; i--) if (pts[i].p === undefined && !pts[i].flight && stays.some(([a, b]) => pts[i].t > a + 60000 && pts[i].t < b - 60000)) pts.splice(i, 1);
    }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      b.gap = !b.flight && Core.isGap([a.ll[0], a.ll[1], a.t], [b.ll[0], b.ll[1], b.t]);
    }
    return pts;
  }
  function replay(t0, t1, seconds) {
    stopReplay();
    const L = window.L, map = C.map();
    const seq = buildSequence(t0, t1);
    if (seq.length < 2) return false;
    // Timing: the day is split into journeys between stops. Each journey eases in and out (speeds up, cruises,
    // slows into the next stop) and takes time by its length (compressed, so long drives don't drag on);
    // each stop gets a short pause. The camera zooms to suit each journey.
    const stopsIdx = [];
    seq.forEach((q, i) => { if (q.stay && i > 0 && i < seq.length - 1) stopsIdx.push(i); });
    const bounds = [0, ...stopsIdx, seq.length - 1].filter((v, i, a) => i === 0 || v > a[i - 1]);
    const w = new Array(seq.length).fill(0), jOf = new Array(seq.length).fill(0), journeys = [];
    for (let j = 0; j < bounds.length - 1; j++) {
      const a = bounds[j], b = bounds[j + 1];
      const cum = [0];
      for (let k = a + 1; k <= b; k++) { const p = seq[k - 1].ll, q = seq[k].ll; cum.push(cum.at(-1) + km(p[0], p[1], q[0], q[1])); }
      const dist = cum.at(-1);
      const flight = seq.slice(a + 1, b + 1).some((q) => q.flight) || dist > 400;
      const pause = seq[a].stay ? 0.9 + Math.min(1.2, seq[a].stay / 3600000 * 0.12) : 0.2;
      const travel = 0.5 + Math.min(flight ? 6 : 8, Math.sqrt(dist) * 1.1);
      const start = w[a] + pause;
      for (let k = a + 1; k <= b; k++) {
        const s = dist > 0 ? cum[k - a] / dist : (k - a) / (b - a);
        w[k] = start + travel * (Math.acos(1 - 2 * Math.min(1, Math.max(0, s))) / Math.PI); // ease in-out
        jOf[k] = j;
      }
      journeys.push({ a, b, dist, flight, lls: seq.slice(a, b + 1).map((q) => q.ll) });
    }
    for (let k = 1; k < w.length; k++) if (w[k] < w[k - 1]) w[k] = w[k - 1];
    const total = (w.at(-1) || 1) + 0.6;
    const zoomFor = (j) => {
      const J = journeys[j];
      if (!J) return 17;
      // the camera follows the dot, so stay close in; only flights zoom right out to show both ends
      if (J.flight) return Math.max(3, Math.min(10, map.getBoundsZoom(L.latLngBounds(J.lls), false, L.point(120, 120))));
      return J.dist < 1 ? 18 : J.dist < 6 ? 17 : J.dist < 40 ? 16 : J.dist < 200 ? 14 : 12;
    };
    C.clearMap();
    const casing = L.polyline([[]], { color: C.routeCasing(), weight: 9, opacity: 0.9 }).addTo(C.layer());
    const trail = L.polyline([[]], { color: '#2563eb', weight: 5, opacity: 0.95 }).addTo(C.layer());
    const _set = trail.setLatLngs.bind(trail);
    trail.setLatLngs = (ls) => { casing.setLatLngs(ls); return _set(ls); };
    const flown = L.layerGroup().addTo(C.layer());
    const trailAdd = (s, prev) => {
      if (s.flight) { L.polyline([prev.ll, s.ll], { color: '#ef5b2a', weight: 2, dashArray: '4 6' }).addTo(flown); const ls = trail.getLatLngs(); ls.push([s.ll]); trail.setLatLngs(ls); return; }
      if (s.gap) { const ls = trail.getLatLngs(); ls.push([s.ll]); trail.setLatLngs(ls); return; }
      const ls = trail.getLatLngs(); ls[ls.length - 1].push(L.latLng(s.ll)); trail.setLatLngs(ls);
    };
    const resetTrail = () => { trail.setLatLngs([[seq[0].ll]]); flown.clearLayers(); };
    const ghost = L.polyline(Core.splitAtGaps(seq.map((x) => [x.ll[0], x.ll[1], x.t])), { color: '#94a3b8', weight: 2, opacity: 0.35, dashArray: '3 5' }).addTo(C.layer());
    resetTrail();
    const head = L.circleMarker(seq[0].ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#e0561b', fillOpacity: 1 }).addTo(C.layer());
    const seen = new Set(), named = [];
    // photos taken during the replay pop up on the map as the clock reaches them
    const photos = P.items.length ? photosBetween(t0 + offsetNear(t0) * 60000 - 3600000, t1 + offsetNear(t1) * 60000 + 3600000) : [];
    const photoLayer = L.layerGroup().addTo(C.layer());
    let pi = 0;
    // A handful of photos, spread through the day, show as picture thumbnails on the map; the rest stay small pins.
    // At most a few thumbnails are on screen at once: older ones shrink back to pins as new ones appear.
    const FEATURE_MAX = 12, THUMBS_ON_MAP = 4, THUMB_PX = 110;
    const featured = new Set();
    if (P.access === 'ok') {
      const usable = photos.filter((x) => x.kind !== 'heic');
      const gapMs = usable.length ? Math.max(20 * 60000, (usable.at(-1).t - usable[0].t) / FEATURE_MAX) : 0;
      let last = -Infinity, lastLL = null;
      for (const x of usable) {
        if (featured.size >= FEATURE_MAX) break;
        const far = !lastLL || !x.g || km(lastLL[0], lastLL[1], x.g[0], x.g[1]) > 0.3;
        if (x.t - last >= gapMs || (far && x.t - last >= gapMs / 3)) { featured.add(x); last = x.t; lastLL = x.g || lastLL; }
      }
    }
    let onMap = [];
    // opening a photo pauses the replay (press ▶ to carry on)
    const pauseR = () => { if (!R || !R.playing) return; R.playing = false; const b = el && el.querySelector('[data-r=play]'); if (b) b.textContent = '▶'; };
    const resetPhotos = () => { photoLayer.clearLayers(); pi = 0; onMap = []; const pv = el && el.querySelector('.rphoto'); if (pv) pv.innerHTML = ''; };
    const pinIcon = (x) => L.divIcon({ className: '', html: `<div class="rpin">${x.kind === 'vid' ? '🎥' : '📷'}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] });
    const pinPhoto = (x, ll) => {
      const at = x.g || ll;
      const k = photos.indexOf(x);
      const mk = L.marker(at, { icon: pinIcon(x), zIndexOffset: 500 })
        .bindTooltip(`${x.kind === 'vid' ? '🎥 Video' : '📷 Photo'} · ${C.fmtTime(x.t, 0)}${x.g ? '' : '<br><span style="opacity:.7">no location in the file: shown where you were</span>'}`)
        .on('click', () => { pauseR(); openLightbox(photos, k); }).addTo(photoLayer);
      mk.mtPhoto = x;
      if (!featured.has(x)) return;
      const src = x.kind === 'vid' ? videoThumb(x.path) : smallThumb(x.path);
      src.then((u) => {
        if (!R || !photoLayer.hasLayer(mk)) return;
        return new Promise((ok) => { const im = new Image(); im.onload = () => ok([im.naturalWidth, im.naturalHeight]); im.onerror = () => ok([1, 1]); im.src = u; }).then(([nw, nh]) => {
        if (!R || !photoLayer.hasLayer(mk)) return;
        // the frame follows the photo's own shape: its longer side is THUMB_PX, plus the 3px border each side
        const r = nw && nh ? nw / nh : 1, w = Math.round(r >= 1 ? THUMB_PX : THUMB_PX * r) + 6, h = Math.round(r >= 1 ? THUMB_PX / r : THUMB_PX) + 6;
        mk.setIcon(L.divIcon({ className: '', html: `<div class="rthumb" style="width:${w}px;height:${h}px"><img src="${u}" alt="">${x.kind === 'vid' ? '<i>▶</i>' : ''}<span>${C.fmtTime(x.t, 0)}</span></div>`, iconSize: [w, h], iconAnchor: [w / 2, h + 8] }));
        mk.setZIndexOffset(1500 + onMap.length);
        onMap.push(mk);
        while (onMap.length > THUMBS_ON_MAP) { const old = onMap.shift(); old.setIcon(pinIcon(old.mtPhoto)); old.setZIndexOffset(500); }
      }); }).catch(() => {});
    };
    const showPhotoQuiet = pinPhoto;
    const showPhoto = async (x) => {
      const k = photos.indexOf(x);
      const pv = el.querySelector('.rphoto');
      if (!pv) return;
      pv.innerHTML = `<span class="rcap">${x.kind === 'vid' ? '🎥' : '📷'} ${C.fmtTime(x.t, 0)}</span>`;
      pv.dataset.k = k;
      if (P.access === 'ok' && x.kind !== 'heic') {
        try { let u; if (x.kind === 'vid') u = await videoThumb(x.path); else { u = URL.createObjectURL(await fileFor(x.path)); urls.push(u); } if (pv.dataset.k == k) pv.insertAdjacentHTML('afterbegin', `<img src="${u}" alt="">`); } catch {}
      }
    };
    window.__mtReplay = { journeys, zoomFor, jOf };
    map.stop();
    map.setView(seq[0].ll, zoomFor(0), { animate: false });
    const Ctl = L.Control.extend({ onAdd() { const d = L.DomUtil.create('div', 'replayctl'); L.DomEvent.disableClickPropagation(d); return d; } });
    const ctl = new Ctl({ position: 'topleft' }).addTo(map);
    R = { seq, w, total, pos: 0, speed: 1, playing: true, last: performance.now(), ctl, trail, head, ghost, seconds, idx: 0, follow: true, flying: false, j: 0 };
    const el = ctl.getContainer();
    el.innerHTML = `<button data-r="play">⏸</button><button data-r="stop" title="Stop replay">⏹</button><select data-r="speed"><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option></select><span class="rclock"></span><input type="range" min="0" max="1000" value="0" data-r="seek">${photos.length ? `<div class="rphoto" title="Open photo"></div><div class="rphotos small">📷 ${photos.length} ${photos.length === 1 ? 'photo appears' : 'photos appear'} as the replay reaches them</div>` : ''}`;
    el.insertAdjacentHTML('beforeend', '<button data-r="follow" class="rfollow" hidden title="Follow the dot again">🎯 Follow</button>');
    const followBtn = el.querySelector('[data-r=follow]');
    el.onclick = (e) => {
      const a = e.target.dataset.r;
      if (a === 'follow') { R.follow = true; R.recenter = true; followBtn.hidden = true; }
      if (a === 'play') { R.playing = !R.playing; R.last = performance.now(); e.target.textContent = R.playing ? '⏸' : '▶'; if (R.playing && R.pos >= R.total) { R.pos = 0; R.idx = 0; resetTrail(); resetPhotos(); R.follow = true; R.recenter = true; } }
      if (a === 'stop') { stopReplay(); C.render(); }
      const pv = e.target.closest('.rphoto');
      if (pv && pv.dataset.k !== undefined) { pauseR(); openLightbox(photos, +pv.dataset.k); }
    };
    el.querySelector('[data-r=speed]').onchange = (e) => (R.speed = +e.target.value);
    el.querySelector('[data-r=seek]').oninput = (e) => { R.pos = (+e.target.value / 1000) * R.total; R.idx = 0; resetTrail(); resetPhotos(); R.follow = true; R.recenter = true; };
    const onDrag = () => { if (R) { R.follow = false; followBtn.hidden = false; } };
    map.on('dragstart', onDrag);
    R.offDrag = () => map.off('dragstart', onDrag);
    const clock = el.querySelector('.rclock'), seek = el.querySelector('[data-r=seek]');
    const tick = (now) => {
      if (!R) return;
      if (R.playing) R.pos = Math.min(R.total, R.pos + ((now - R.last) / 1000) * (R.total / R.seconds) * R.speed);
      R.last = now;
      while (R.idx < seq.length - 1 && w[R.idx + 1] <= R.pos) {
        R.idx++;
        trailAdd(seq[R.idx], seq[R.idx - 1]);
        const s = seq[R.idx];
        if (s.p !== undefined && !seen.has(s.p)) {
          seen.add(s.p);
          // Name each stop as it's reached; a name already showing close by isn't repeated (hover still shows it)
          const nm = s.name || C.placeName(s.p), dup = named.some((x) => x.nm === nm && km(x.ll[0], x.ll[1], s.ll[0], s.ll[1]) < 3);
          if (!dup) named.push({ nm, ll: s.ll });
          L.circleMarker(s.ll, { radius: 5, color: '#fff', weight: 1, fillColor: '#334155', fillOpacity: 0.9 }).bindTooltip(esc(nm), dup ? {} : { permanent: true, direction: 'right', offset: [6, 0], className: 'stopname' }).addTo(C.layer());
        }
      }
      const i = R.idx, a = seq[i], b = seq[Math.min(i + 1, seq.length - 1)];
      const f = b === a ? 0 : Math.max(0, Math.min(1, (R.pos - w[i]) / (w[i + 1] - w[i] || 1)));
      const lost = b.gap && b !== a;
      // lost position: the dot turns grey and drifts towards the next real fix, without drawing a line
      const ll = [a.ll[0] + (b.ll[0] - a.ll[0]) * f, a.ll[1] + (b.ll[1] - a.ll[1]) * f];
      head.setLatLng(ll);
      const hc = lost ? '#9ca3af' : b.flight && b !== a ? '#ef5b2a' : '#e0561b';
      if (head.options.fillColor !== hc) head.setStyle({ fillColor: hc });
      const t = a.t + (b.t - a.t) * f;
      const o = offsetNearCached(t);
      const here = a.p !== undefined && f < 0.5 ? a.p : b.p !== undefined && f >= 0.5 ? b.p : null;
      clock.innerHTML = `<b>${C.fmtDayLong(Math.floor((t + o * 60000) / DAY))} ${C.fmtTime(t, o)}</b>${lost ? ' · <span style="color:#6b7280">position lost</span>' : b.flight && b !== a ? ' · ✈️ flying' : here !== null ? ' · ' + esc(C.placeName(here)) : ''}`;
      const tl = t + o * 60000; // local clock time, the same clock photos use
      let latest = null;
      while (pi < photos.length && photos[pi].t <= tl) { latest = photos[pi]; showPhotoQuiet(photos[pi], ll); pi++; }
      if (latest) showPhoto(latest, ll);
      seek.value = Math.round((R.pos / R.total) * 1000);
      // camera: glide after the dot; at each stop, ease the zoom to suit the next journey
      const dt = Math.min(0.1, (now - (R.camT || now)) / 1000); R.camT = now;
      const j = jOf[Math.min(R.idx + 1, seq.length - 1)];
      if (R.recenter) { R.recenter = false; R.j = j; R.flying = false; map.stop(); map.setView(ll, zoomFor(j), { animate: false }); }
      else if (R.follow && !R.flying) {
        if (j !== R.j) {
          R.j = j;
          const zt = zoomFor(j);
          if (Math.abs(zt - map.getZoom()) >= 1) { R.flying = true; map.flyTo(ll, zt, { duration: 1.1, easeLinearity: 0.4 }); map.once('moveend', () => { if (R) R.flying = false; }); }
        }
        if (!R.flying) {
          const c = map.getCenter(), k = 1 - Math.exp(-dt * 6);
          const p = map.latLngToContainerPoint(ll), cp = map.latLngToContainerPoint(c);
          if (Math.hypot(p.x - cp.x, p.y - cp.y) > map.getSize().x) map.setView(ll, map.getZoom(), { animate: false });
          else if (Math.hypot(p.x - cp.x, p.y - cp.y) > 0.5) map.setView([c.lat + (ll[0] - c.lat) * k, c.lng + (ll[1] - c.lng) * k], map.getZoom(), { animate: false });
        }
      }
      if (R.pos >= R.total && R.playing) { R.playing = false; el.querySelector('[data-r=play]').textContent = '▶'; if (R.follow) { R.flying = true; map.flyToBounds(L.latLngBounds(seq.map((q) => q.ll)), { padding: [60, 60], maxZoom: 15, duration: 1.4 }); } } // at the end, ease back out to the whole day
      R.raf = requestAnimationFrame(tick);
    };
    R.raf = requestAnimationFrame(tick);
    return true;
  }
  let oc = { t: -1, o: 0 };
  const offsetNearCached = (t) => { if (Math.abs(t - oc.t) > 600000) oc = { t, o: offsetNear(t) }; return oc.o; };
  function stopReplay() {
    if (!R) return;
    cancelAnimationFrame(R.raf);
    if (R.offDrag) R.offDrag();
    C.map().removeControl(R.ctl);
    R = null;
  }

  // ======================= Backup =======================
  function exportBackup() {
    const g = {};
    for (const [id, rec] of S.gc) { const { photoUris, ...rest } = rec; g[id] = rest; }
    const data = { app: 'MyTimeline', version: 1, exportedAt: new Date().toISOString(), names: S.names, merges: S.merges, manual: C.M().list(), manualDismissed: C.M().dismissed(), googlePlaces: g, settings: { mapType: C.settings.mapType, autoName: C.settings.autoName, topN: C.settings.topN, tags: C.settings.tags, dateOrder: C.settings.dateOrder }, categories: S.cats };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `MyTimeline-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return { names: Object.keys(S.names).length, google: Object.keys(g).length, manual: C.M().list().length };
  }
  async function importBackup(file) {
    const j = JSON.parse(await file.text());
    if (j.app !== 'MyTimeline') throw new Error('This is not a MyTimeline backup file.');
    let names = 0, google = 0;
    for (const [k, v] of Object.entries(j.names || {})) { if (S.names[k] !== v) { S.names[k] = v; names++; } }
    await DB.put('kv', 'names', S.names);
    for (const [id, rec] of Object.entries(j.googlePlaces || {})) {
      const cur = S.gc.get(id);
      if (!cur || (rec.fetchedAt || 0) > (cur.fetchedAt || 0)) { S.gc.set(id, rec); await DB.put('gplaces', id, rec); google++; }
    }
    const manual = j.manual ? await C.M().merge(j.manual, j.manualDismissed) : 0;
    if (j.merges) { Object.assign(S.merges, j.merges); await DB.put('kv', 'merges', S.merges); if (S.data) C.prepare(S.data); }
    if (j.settings) { Object.assign(C.settings, j.settings); C.saveSettings(); }
    if (j.categories) { Object.assign(S.cats, j.categories); C.LS.setItem('mt.cats', JSON.stringify(S.cats)); }
    S.searchIdx = null;
    return { names, google, manual };
  }

  // ======================= Phone pack: timeline + names in one gzip file =======================
  const round = (v, f) => Math.round(v * f) / f;
  // The whole timeline plus everything you've changed, as one gzip file (.mtl): phone pack and save file
  async function buildPack() {
    const D = S.data;
    const cols = (arr, keys) => Object.fromEntries(keys.map((k) => [k, arr.map((x) => x[k])]));
    const pack = {
      app: 'MyTimeline', version: 2, kind: 'pack', exportedAt: new Date().toISOString(),
      data: {
        format: D.format, importedAt: D.importedAt, memTrips: D.memTrips, cleaned: D.cleaned,
        places: D.places,
        visits: cols(D.visits.map((v) => (v.p0 !== undefined ? Object.assign({}, v, { p: v.p0 }) : v)), ['p', 's', 'e', 'o', 't']),
        moves: { ...cols(D.moves, ['s', 'e', 'o', 'm', 'bad']), d: D.moves.map((m) => Math.round(m.d)), a: D.moves.map((m) => m.a && [round(m.a[0], 1e5), round(m.a[1], 1e5)]), b: D.moves.map((m) => m.b && [round(m.b[0], 1e5), round(m.b[1], 1e5)]) },
        routes: { pathStart: Array.from(D.routes.pathStart), off: Array.from(D.routes.off), pts: Array.from(D.routes.pts, (v, i) => (i % 3 === 2 ? v : round(v, 1e5))) },
      },
      names: S.names, merges: S.merges, manual: C.M().list(), manualDismissed: C.M().dismissed(),
      googlePlaces: Object.fromEntries([...S.gc].map(([id, r]) => { const { photoUris, ...rest } = r; return [id, rest]; })),
      photos: P.items.length ? { name: P.name, items: P.items, v: PHOTO_INDEX_V, fix: P.fix, hide: P.hide } : null,
      settings: { mapType: C.settings.mapType, autoName: C.settings.autoName, topN: C.settings.topN, tags: C.settings.tags, smooth: C.settings.smooth, theme: C.settings.theme, dateOrder: C.settings.dateOrder },
      categories: S.cats,
      saved: C.Sv && C.Sv() ? C.Sv().all() : [],
    };
    const blob = new Blob([JSON.stringify(pack)]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Response(blob).blob();
  }
  async function exportPack() {
    const out = await buildPack();
    const file = `${C.fileBase ? C.fileBase() : 'MyTimeline'}-${new Date().toISOString().slice(0, 10)}.mtl`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(out); a.download = file;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return { file, bytes: out.size };
  }
  // Unzip a save file. Tolerates a few stray bytes after the end (left behind when a file was saved over a longer one):
  // the browser reports those as an error ("Failed to fetch") after it has already unpacked everything.
  async function gunzipText(file) {
    const bytes = new Uint8Array(await file.arrayBuffer()); // read once, fully, so a sync tool touching the file can't cut it off
    const unzip = async (u8) => new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    try { return await unzip(bytes); } catch (err) {
      // stray bytes after the end: find where the gzip data really ends (its last 4 bytes give the unpacked size) and try there
      const n = bytes.length, dv = new DataView(bytes.buffer);
      for (let end = n - 1; end >= Math.max(18, n - 65536); end--) {
        const size = dv.getUint32(end - 4, true);
        if (size < n || size > n * 200) continue;
        try { const t = await unzip(bytes.subarray(0, end)); JSON.parse(t); return t; } catch {}
      }
      throw new Error('This save file is damaged or incomplete and can\'t be opened (' + (err.message || err) + '). If it is in OneDrive, wait for it to finish syncing and try again.');
    }
  }
  async function importPack(file) {
    const text = await gunzipText(file);
    const j = JSON.parse(text);
    if (j.app !== 'MyTimeline' || !j.data) throw new Error('This is not a MyTimeline phone pack.');
    const d = j.data;
    const rows = (c, keys) => c[keys[0]].map((_, i) => Object.fromEntries(keys.map((k) => [k, c[k][i]])));
    const data = {
      format: d.format, importedAt: d.importedAt, memTrips: d.memTrips, places: d.places, cleaned: d.cleaned,
      visits: rows(d.visits, ['p', 's', 'e', 'o', 't']),
      moves: rows(d.moves, ['s', 'e', 'o', 'm', 'bad', 'd', 'a', 'b']),
      routes: { pathStart: Float64Array.from(d.routes.pathStart), off: Uint32Array.from(d.routes.off), pts: Float64Array.from(d.routes.pts) },
    };
    // a save file is a whole saved state: it replaces names, merges and entries rather than mixing with what was there
    for (const k of Object.keys(S.names)) delete S.names[k];
    Object.assign(S.names, j.names || {});
    await DB.put('kv', 'names', S.names);
    await DB.del('kv', 'manual'); await DB.del('kv', 'manualDismissed'); await C.M().load();
    if (j.manual) await C.M().merge(j.manual, j.manualDismissed);
    for (const k of Object.keys(S.merges)) delete S.merges[k];
    Object.assign(S.merges, j.merges || {}); await DB.put('kv', 'merges', S.merges);
    if (j.photos && j.photos.items && j.photos.items.length && !P.items.length) {
      P.items = j.photos.items; P.name = j.photos.name; P.byPath = new Map(P.items.map((x) => [x.path, x])); P.access = 'lost'; P.stale = j.photos.v !== PHOTO_INDEX_V;
      await DB.put('kv', 'photos', { name: P.name, items: P.items, indexedAt: Date.now(), v: j.photos.v });
    }
    if (P.items.length) { P.fix = (j.photos && j.photos.fix) || {}; P.hide = (j.photos && j.photos.hide) || {}; await DB.put('kv', 'photoFix', P.fix); await DB.put('kv', 'photoHide', P.hide); applyFix(); }
    if (j.settings) { Object.assign(C.settings, j.settings); C.saveSettings(); }
    if (j.categories) Object.assign(S.cats, j.categories);
    for (const [id, rec] of Object.entries(j.googlePlaces || {})) { const cur = S.gc.get(id); if (!cur || (rec.fetchedAt || 0) > (cur.fetchedAt || 0)) { S.gc.set(id, rec); await DB.put('gplaces', id, rec); } }
    if (C.Sv && C.Sv()) await C.Sv().setAll(j.saved || []);
    Core.upgrade(data);
    return { data };
  }

  return { applyFix, dupCount: () => P.dupCount || 0, videoThumb, buildPack, redate, nameTime, videoTime, findExif, exportPack, importPack, statsFor, statsKpis, viewStats, onThisDayHtml, loadPhotos, chooseFolder, finishIndex, indexEntries, reconnect, photosInDay, photosBetween, photosAtPlace, galleryHtml, whenText, folderDate, movePhotos, undoMove, resetPhoto, hidePhotos, unhideAll, hydratePhotos, openLightbox, photoMarkers, photoSettingsHtml, revokeAll, replay, stopReplay, exportBackup, importBackup, P, readExif, findSidecar, sidecarIndex };
};
