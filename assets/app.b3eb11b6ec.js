/* MyTimeline app. Everything runs locally; the only network calls are the optional Google ones in G below. */
(() => {
  const { DAY, km, localDay } = Core;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const fmtDay = (d) => { const x = new Date(d * DAY); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
  const fmtDayLong = (d) => { const x = new Date(d * DAY); return `${WD[x.getUTCDay()]} ${fmtDay(d)}`; };
  const fmtMonth = (d) => { const x = new Date(d * DAY); return `${MONTHS[x.getUTCMonth()]} ${x.getUTCFullYear()}`; };
  const isoDay = (d) => new Date(d * DAY).toISOString().slice(0, 10);
  const dayFromIso = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
  const fmtTime = (ms, o) => { const x = new Date(ms + o * 60000); return String(x.getUTCHours()).padStart(2, '0') + ':' + String(x.getUTCMinutes()).padStart(2, '0'); };
  const fmtDur = (ms) => { const m = Math.round(ms / 60000); if (m < 60) return m + ' min'; const h = Math.floor(m / 60); if (h < 48) return h + ' h ' + (m % 60 ? (m % 60) + ' min' : ''); return Math.round(h / 24) + ' days'; };
  const fmtSpan = (d0, d1) => {
    const days = d1 - d0 + 1;
    if (days < 60) return days + (days === 1 ? ' day' : ' days');
    const mo = Math.round(days / 30.44);
    if (mo < 12) return mo + ' months';
    const y = Math.floor(mo / 12), r = mo % 12;
    return y + (y === 1 ? ' year' : ' years') + (r ? ` ${r} mo` : '');
  };
  // the sample timeline: inline in the single-file version, its own file on the website
  const demoUrl = () => { const m = document.querySelector('meta[name="mt-demo"]'); return m ? m.content : ''; };
  const hasDemo = () => !!(window.MT_DEMO || demoUrl());
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const MODE = { IN_PASSENGER_VEHICLE: ['🚗', 'Driving'], IN_VEHICLE: ['🚗', 'Driving'], WALKING: ['🚶', 'Walking'], IN_TRAIN: ['🚆', 'Train'], IN_SUBWAY: ['🚇', 'Underground'], IN_BUS: ['🚌', 'Bus'], CYCLING: ['🚲', 'Cycling'], FLYING: ['✈️', 'Flight'], IN_TRAM: ['🚊', 'Tram'], IN_FERRY: ['⛴️', 'Ferry'], RUNNING: ['🏃', 'Running'], MOTORCYCLING: ['🏍️', 'Motorcycle'], SAILING: ['⛵', 'Sailing'], SKIING: ['⛷️', 'Skiing'] };
  // what kind of device this is, for wording ("this phone" or "this computer", tap or click) and the theme button
  const UA = navigator.userAgent || '';
  const ON_IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(UA));
  const ON_PHONE = ON_IOS || /Android|Mobile/i.test(UA);
  const ON_WINDOWS = /Windows/.test(UA);
  const DEVICE = ON_PHONE ? (/iPad/.test(UA) || (ON_IOS && !/iPhone|iPod/.test(UA)) ? 'tablet' : 'phone') : 'computer';
  const THEME_AUTO = ON_WINDOWS ? 'Follow Windows' : 'Follow device';
  const modeOf = (m) => MODE[m] || ['➜', 'Moving'];
  const CAT = { abroad: ['Abroad', 'var(--abroad)'], holiday: ['Away 2+ nights', 'var(--holiday)'], overnight: ['Overnight', 'var(--overnight)'], day: ['Day trip', 'var(--day)'] };

  // ---------------- storage ----------------
  // Some ways of opening a local file (e.g. from an Android file manager) block browser storage; fall back to memory.
  // Demo mode: sample data in its own database; the person's own data, settings and save file are never touched.
  const DEMO = (() => { try { return sessionStorage.getItem('mt.demo') === '1'; } catch { return false; } })();
  const DEMO_DB = 'mytimeline-demo';
  const LS = (() => {
    if (DEMO) { const m = new Map(); try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); m.set(k, localStorage.getItem(k)); } } catch {} return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }
    try { const k = '__mt'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return localStorage; }
    catch { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }
  })();
  const DB = {
    db: null,
    memory: null,
    async open() {
      try {
        await new Promise((res, rej) => {
          const r = indexedDB.open(DEMO ? DEMO_DB : 'mytimeline', 1);
          r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('gplaces'); };
          r.onsuccess = () => { this.db = r.result; res(); };
          r.onerror = () => rej(r.error);
        });
      } catch (e) {
        // No persistent storage here: keep everything in memory for this session.
        this.memory = { kv: new Map(), gplaces: new Map() };
        const fake = (store) => ({ get: (k) => ({ result: this.memory[store].get(k) }), put: (v, k) => { this.memory[store].set(k, v); }, delete: (k) => { this.memory[store].delete(k); }, clear: () => this.memory[store].clear() });
        this.req = async (store, mode, fn) => { const q = fn(fake(store)); return q && q.result; };
        this.all = async (store) => new Map(this.memory[store]);
      }
    },
    req(store, mode, fn) {
      return new Promise((res, rej) => {
        const tx = this.db.transaction(store, mode);
        const q = fn(tx.objectStore(store));
        tx.oncomplete = () => res(q && q.result);
        tx.onerror = () => rej(tx.error);
      });
    },
    get(store, k) { return this.req(store, 'readonly', (s) => s.get(k)); },
    put(store, k, v) { const r = this.req(store, 'readwrite', (s) => s.put(v, k)); if (k !== 'saveHandle') SaveFile.changed(); return r; },
    del(store, k) { return this.req(store, 'readwrite', (s) => s.delete(k)); },
    all(store) {
      return new Promise((res, rej) => {
        const out = new Map();
        const tx = this.db.transaction(store, 'readonly');
        const c = tx.objectStore(store).openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { out.set(cur.key, cur.value); cur.continue(); } };
        tx.oncomplete = () => res(out);
        tx.onerror = () => rej(tx.error);
      });
    },
  };
  const settings = Object.assign({ key: '', mapType: 'roadmap', autoName: true, topN: 150 }, JSON.parse(LS.getItem('mt.settings') || '{}'));
  if (settings.tiles === false) { settings.mapType = 'offline'; } delete settings.tiles;
  if (DEMO) { settings.key = ''; settings.mapType = 'offline'; } // the sample places are made up, so there's nothing to look up
  // Google key: the one typed in Settings wins; otherwise the key built into this copy of the app.
  // settings.key reads the key in use; settings.ownKey is only what was typed (and is what gets saved).
  // Google's place photos cost a request each (GetPhotoMediaRequest): switched off for now; place names and details stay
  const PLACE_PHOTOS = false;
  const BUILTIN_KEY = (window.MT_CONFIG && window.MT_CONFIG.googleKey) || ''; // set in config.js
  settings.ownKey = (settings.key || settings.ownKey || '').trim();
  delete settings.key;
  Object.defineProperty(settings, 'key', { get() { return DEMO ? '' : this.ownKey || BUILTIN_KEY; }, set(v) { this.ownKey = (v || '').trim(); }, enumerable: false });
  const saveSettings = () => LS.setItem('mt.settings', JSON.stringify(settings));

  // ---------------- save file (.mtl on disk, kept up to date) ----------------
  // The browser's own storage can be wiped (clearing browsing data, cleanup tools, a different browser profile).
  // A save file chosen by you is written a few seconds after every change and can always be reopened.
  const SaveFile = {
    handle: null, timer: 0, busy: false, dirty: false, lastSaved: 0, error: '', ready: false,
    supported: () => !!(window.showSaveFilePicker && window.showOpenFilePicker),
    async init() {
      if (DEMO) { this.handle = null; this.ready = false; return this.show(); }
      try { this.handle = window.__mtTestSaveHandle || (await DB.get('kv', 'saveHandle')) || null; } catch { this.handle = null; }
      this.ready = true;
      this.show();
    },
    async perm(ask) {
      if (!this.handle) return 'none';
      try {
        let p = await this.handle.queryPermission({ mode: 'readwrite' });
        if (p !== 'granted' && ask) p = await this.handle.requestPermission({ mode: 'readwrite' });
        return p;
      } catch { return 'denied'; }
    },
    changed() {
      if (!this.ready || !S.data) return;
      this.dirty = true;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.write(false), 3000);
      this.show();
    },
    async write(ask) {
      if (!this.handle || !S.data) return this.show();
      if (this.busy) { this.changed(); return; }
      if ((await this.perm(ask)) !== 'granted') return this.show();
      this.busy = true;
      try {
        const blob = await X.buildPack();
        const w = await this.handle.createWritable();
        await w.write(blob); await w.truncate(blob.size); await w.close(); // cut off anything left from a longer earlier save
        this.dirty = false; this.lastSaved = Date.now(); this.error = ''; this.moved = false;
      } catch (e) { this.error = e.message || String(e); this.moved = e.name === 'NotFoundError'; }
      this.busy = false;
      this.show();
    },
    async choose() {
      const h = await window.showSaveFilePicker({ suggestedName: fileBase() + '.mtl', id: 'mytimeline-save', types: [{ description: 'MyTimeline save file', accept: { 'application/octet-stream': ['.mtl'] } }] });
      this.handle = h;
      await DB.put('kv', 'saveHandle', h).catch(() => {});
      await this.write(true);
    },
    async show() {
      const el = $('#savestat');
      if (!el) return;
      if (DEMO || !this.supported() || !S.data) { el.hidden = true; return; }
      el.hidden = false;
      const p = await this.perm(false);
      const t = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      el.className = 'savestat';
      if (!this.handle) { el.textContent = '💾 Save to file…'; el.title = 'Choose a file to keep everything in, updated after every change'; el.classList.add('warn'); }
      else if (p !== 'granted') { el.textContent = '💾 Click to keep saving'; el.title = `Allow MyTimeline to keep saving to ${this.handle.name}`; el.classList.add('warn'); }
      else if (this.moved) { el.textContent = '💾 Save file moved: find it'; el.title = `${this.handle.name} isn't where it was (moved or renamed). Click to pick it in its new place, for example in OneDrive.`; el.classList.add('warn'); }
      else if (this.error) { el.textContent = '💾 Save failed'; el.title = this.error; el.classList.add('warn'); }
      else if (this.dirty || this.busy) { el.textContent = '💾 Saving…'; el.title = this.handle.name; }
      else { el.textContent = this.lastSaved ? `💾 Saved ${t(this.lastSaved)}` : `💾 ${this.handle.name}`; el.title = `Everything is saved to ${this.handle.name}`; }
    },
  };

  // ---------------- state ----------------
  let X, M, Sv; const galleries = {};
  const S = { merges: {}, mergedInto: new Map(), data: null, A: null, geo: null, info: [], names: {}, gc: new Map(), byId: new Map(), cats: { abroad: true, holiday: true, overnight: true, day: false } };

  // ---------------- merged places ----------------
  // S.merges: { placeKey: placeKey } — "this place is really that one". Visits keep their original place in v.p0,
  // so a merge can always be undone; nothing in the imported data is lost.
  const placeKey = (i) => { const pl = S.data.places[i]; return pl.id || `${pl.lat.toFixed(5)},${pl.lng.toFixed(5)}`; };
  function applyMerges(data) {
    const byKey = new Map(data.places.map((_, i) => [placeKey(i), i]));
    const to = (i) => { for (let k = 0, cur = i; k < 20; k++) { const nx = S.merges[placeKey(cur)]; const j = nx === undefined ? undefined : byKey.get(nx); if (j === undefined || j === cur) return cur; cur = j; } return i; };
    S.mergedInto = new Map();
    for (const v of data.visits) { if (v.p0 === undefined) v.p0 = v.p; v.p = to(v.p0); }
    data.places.forEach((_, i) => { const t = to(i); if (t !== i) S.mergedInto.set(i, t); });
  }
  async function mergePlace(from, into) {
    for (const f of [].concat(from)) S.merges[placeKey(f)] = placeKey(into);
    await DB.put('kv', 'merges', S.merges);
    prepare(S.data); S.searchIdx = null;
  }
  async function unmergePlace(from) {
    delete S.merges[placeKey(from)];
    await DB.put('kv', 'merges', S.merges);
    prepare(S.data); S.searchIdx = null;
  }
  // Other places within 300 m, closest first, with a hint when they're probably the same spot
  function nearbyPlaces(p, maxKm = 0.3) {
    const pl = S.data.places[p], out = [];
    S.data.places.forEach((q, i) => {
      if (i === p || S.mergedInto.has(i)) return;
      if (Math.abs(q.lat - pl.lat) > 0.005 || Math.abs(q.lng - pl.lng) > 0.008) return;
      const d = km(pl.lat, pl.lng, q.lat, q.lng);
      if (d <= maxKm && S.A.stats[i] && S.A.stats[i].n) out.push({ i, d });
    });
    return out.sort((a, b) => a.d - b.d);
  }

  function prepare(data) {
    S.data = data;
    applyMerges(data);
    S.dupVisits = markDuplicateVisits(data);
    S.A = Core.analyse(data.visits.some((v) => v.dup) ? Object.assign({}, data, { visits: data.visits.filter((v) => !v.dup) }) : data);
    S.geo = S.geo || Core.makeGeocoder(window.GEO);
    S.info = data.places.map((p) => S.geo(p.lat, p.lng));
    S.byId = new Map();
    S.vfix = null;
    data.places.forEach((p, i) => p.id && S.byId.set(p.id, i));
    const homeCc = (S.A.homes.at(-1) && S.info[S.A.homes.at(-1).p].cc) || '';
    // trip categories + regular destinations
    // dates you changed on a found trip (kept under its original key, like its name)
    for (const t of S.A.trips) {
      if (t.k == null) t.k = t.d0;
      t.fd0 = t.d0; t.fd1 = t.d1;
      const o = S.names['pd:t:' + t.k];
      if (o) { const [a, b] = o.split(',').map(Number); if (isFinite(a) && isFinite(b) && b >= a) { t.d0 = a; t.d1 = b; t.edited = true; } }
    }
    S.A.trips.sort((a, b) => a.d0 - b.d0);
    const townCount = new Map();
    for (const t of S.A.trips) { const k = S.info[t.main].town; townCount.set(k, (townCount.get(k) || 0) + 1); }
    S.A.trips.forEach((t, i) => {
      t.i = i;
      const hcc = t.homeP != null ? S.info[t.homeP].cc : homeCc;
      t.countries = [...new Set(t.places.map((p) => S.info[p].cc).filter(Boolean))];
      t.abroad = t.countries.some((c) => c !== hcc);
      t.cat = t.abroad ? 'abroad' : t.nights >= 2 ? 'holiday' : t.nights === 1 ? 'overnight' : 'day';
      t.regular = townCount.get(S.info[t.main].town) >= 4;
    });
    // dates you changed on a found home or job (kept under its original start day, so its name and settings stay with it)
    for (const [kind, arr] of [['h', S.A.homes], ['w', S.A.works]]) for (const x of arr) {
      x.k = x.d0; x.fd0 = x.d0; x.fd1 = x.d1;
      const o = S.names['pd:' + kind + ':' + x.k];
      if (o) { const [a, b] = o.split(',').map(Number); if (isFinite(a) && isFinite(b) && b >= a) { x.d0 = a; x.d1 = b; x.edited = true; } }
    }
    S.A.homes.sort((a, b) => a.d0 - b.d0); S.A.works.sort((a, b) => a.d0 - b.d0);
    S.A.homes.forEach((h, i) => (h.i = i));
    S.A.works.forEach((w, i) => (w.i = i));
    // visits per month for the activity row
    const vm = new Map();
    for (const v of data.visits) { const m = Math.floor(localDay(v.s, v.o) / 30.44); vm.set(m, (vm.get(m) || 0) + 1); }
    S.visitMonths = vm;
    S.d0 = Math.min(...data.visits.slice(0, 1).map((v) => localDay(v.s, v.o)));
    S.d1 = localDay(data.visits.at(-1).e, data.visits.at(-1).o);
    S.searchIdx = null;
    if (Sv) Sv.link();
  }

  // ---------------- naming ----------------
  const gOf = (p) => { const id = S.data.places[p].id; return id ? S.gc.get(id) : null; };
  function placeName(p) {
    const pl = S.data.places[p];
    const custom = S.names['p:' + (pl.id || p)];
    if (custom) return custom;
    const g = gOf(p);
    if (g && g.displayName) return g.displayName.text;
    const lab = pl.labels;
    if ((lab.HOME || 0) + (lab.INFERRED_HOME || 0) > (lab.UNKNOWN || 0)) return 'Home, ' + S.info[p].town;
    if ((lab.WORK || 0) + (lab.INFERRED_WORK || 0) > (lab.UNKNOWN || 0) / 2) return 'Work, ' + S.info[p].town;
    return 'Place in ' + S.info[p].town;
  }
  const where = (p) => { const i = S.info[p]; return [i.town, i.region, i.country].filter(Boolean).join(', '); };
  const townCountry = (p) => { const i = S.info[p]; return `${i.town}, ${i.country} ${i.flag}`; };
  const isSchool = (x) => S.names['ws:' + (x.k ?? x.d0)] === '1'; // a found workplace the person marked as school / study
  function periodTitle(kind, x) {
    const custom = S.names[kind[0] + ':' + (x.k ?? x.d0)];
    if (custom) return custom;
    if (kind === 'home') return 'Home in ' + S.info[x.p].town;
    if (kind === 'work' && isSchool(x)) return 'Studying in ' + S.info[x.p].town;
    if (kind === 'work') { const g = gOf(x.p); return g && g.displayName && !/^\d/.test(g.displayName.text) ? g.displayName.text : 'Work in ' + S.info[x.p].town; }
    const g = gOf(x.main);
    const i = S.info[x.main];
    if (x.abroad) return `${i.town}, ${i.country} ${i.flag}`;
    return i.town + (g && g.displayName && x.nights === 0 && S.info[x.main].town !== g.displayName.text ? ' · ' + g.displayName.text : '');
  }

  // ---------------- Google (opt-in; only sends place IDs / map tile requests) ----------------
  class QuotaError extends Error { constructor() { super('Google daily limit reached'); this.quota = true; } }
  // Google's daily quotas reset at midnight US Pacific time.
  const nextPacificMidnight = () => {
    const now = new Date();
    const pt = new Date(now.toLocaleString('en-US', { timeZone: 'America/Los_Angeles' }));
    const diff = now - pt; // local clock minus Pacific clock
    const m = new Date(pt); m.setHours(24, 5, 0, 0); // 00:05 Pacific, a little margin
    return m.getTime() + diff;
  };
  const G = {
    paused() { return (+LS.getItem('mt.quotaUntil') || 0) > Date.now(); },
    pauseForQuota(msg) {
      LS.setItem('mt.quotaUntil', String(nextPacificMidnight()));
      this.quotaMsg = msg || '';
      this.scheduleResume();
    },
    scheduleResume() {
      clearTimeout(this.resumeTimer);
      const until = +LS.getItem('mt.quotaUntil') || 0;
      if (until > Date.now()) this.resumeTimer = setTimeout(() => this.autoName(), Math.min(until - Date.now() + 1000, 2 ** 31 - 1));
    },
    resumeNow() { LS.removeItem('mt.quotaUntil'); this.error = ''; this.autoName(); },
    queue: [], running: false, done: 0, total: 0, error: '',
    fields: 'id,displayName,formattedAddress,primaryTypeDisplayName,googleMapsUri,websiteUri,rating,userRatingCount,editorialSummary,businessStatus',
    async details(id, force) {
      if (!settings.key || !id) return null;
      if (!force && S.gc.has(id)) return S.gc.get(id);
      if (this.paused()) throw new QuotaError();
      const r = await fetch('https://places.googleapis.com/v1/places/' + encodeURIComponent(id), { headers: { 'X-Goog-Api-Key': settings.key, 'X-Goog-FieldMask': this.fields } });
      const j = await r.json().catch(() => ({}));
      let rec;
      if (r.ok) rec = j;
      else if (r.status === 404 || (j.error && j.error.status === 'NOT_FOUND') || (j.error && j.error.status === 'INVALID_ARGUMENT')) rec = { notFound: true };
      else if (r.status === 429 || (j.error && j.error.status === 'RESOURCE_EXHAUSTED')) { this.pauseForQuota(j.error && j.error.message); throw new QuotaError(); }
      else throw new Error((j.error && j.error.message) || 'Google returned ' + r.status);
      rec.fetchedAt = Date.now();
      S.gc.set(id, rec);
      await DB.put('gplaces', id, rec);
      return rec;
    },
    // Place search for manual entries (Places API Text Search)
    async textSearch(q) {
      if (!settings.key || !q) return [];
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': settings.key, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location' }, body: JSON.stringify({ textQuery: q, pageSize: 6 }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429 || (j.error && j.error.status === 'RESOURCE_EXHAUSTED')) throw new Error("Google's daily limit for your key has been reached");
      if (!r.ok) throw new Error((j.error && j.error.message) || 'Google returned ' + r.status);
      return (j.places || []).filter((p) => p.location).map((p) => ({ name: (p.displayName && p.displayName.text) || '', desc: p.formattedAddress || '', lat: p.location.latitude, lng: p.location.longitude, gid: p.id }));
    },
    async photoUrl(id, photo, w = 800) {
      const rec = S.gc.get(id);
      rec.photoUris = rec.photoUris || {};
      const k = photo.name + '@' + w;
      if (rec.photoUris[k]) return rec.photoUris[k];
      const r = await fetch(`https://places.googleapis.com/v1/${photo.name}/media?maxWidthPx=${w}&skipHttpRedirect=true&key=${encodeURIComponent(settings.key)}`);
      const j = await r.json();
      if (!j.photoUri) throw new Error('No photo');
      rec.photoUris[k] = j.photoUri;
      DB.put('gplaces', id, rec);
      return j.photoUri;
    },
    // Which places get named automatically: homes, workplaces, trip destinations, then the most-visited places.
    importantPlaces() {
      const A = S.A, st = A.stats;
      const set = new Set();
      A.homes.forEach((h) => set.add(h.p));
      A.works.forEach((w) => set.add(w.p));
      A.trips.forEach((t) => { set.add(t.main); (t.dest || []).forEach((p) => set.add(p)); });
      const top = st.map((s, i) => i).sort((a, b) => st[b].ms - st[a].ms).slice(0, settings.topN);
      top.forEach((p) => set.add(p));
      return [...set].filter((p) => S.data.places[p].id);
    },
    pending() { return this.importantPlaces().filter((p) => !S.gc.has(S.data.places[p].id)); },
    async autoName() {
      if (this.running || !settings.key || !settings.autoName || !S.data) return;
      if (this.paused()) { this.scheduleResume(); return status(); }
      const todo = this.pending();
      if (!todo.length) return status();
      this.running = true; this.done = 0; this.total = todo.length; this.error = '';
      status();
      for (const p of todo) {
        if (!settings.key || !settings.autoName) break;
        try { await this.details(S.data.places[p].id); }
        catch (e) { if (!e.quota) this.error = e.message; break; }
        this.done++;
        if (this.done % 10 === 0) { status(); S.searchIdx = null; }
      }
      this.running = false;
      S.searchIdx = null;
      status();
      render();
      drawStrip();
    },
    // Map Tiles API sessions, one per map style. Satellite+labels = satellite with a roadmap overlay.
    async tileSession(type, fresh) {
      const ck = 'mt.tiles.' + type;
      const c = JSON.parse(LS.getItem(ck) || 'null');
      if (!fresh && c && c.key === settings.key && c.expiry * 1000 > Date.now() + 3600000) return c.session;
      const bodies = [{ mapType: type === 'roadmap' ? 'roadmap' : 'satellite', language: 'en-GB', region: 'GB' }];
      if (type === 'hybrid') bodies[0].layerTypes = ['layerRoadmap'];
      bodies.push({ ...bodies[0], language: 'en-US', region: 'US' }); // fallback with Google's documented example values
      let j, r, lastErr = '';
      for (const body of bodies) {
        try { r = await fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(settings.key.trim()), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
        catch { throw new Error('Could not reach Google (check your internet connection).'); }
        j = await r.json().catch(() => ({}));
        if (j.session) break;
        lastErr = `starting a ${type} map session: ${(j.error && j.error.message) || 'no session'} (HTTP ${r.status}${j.error && j.error.status ? ', ' + j.error.status : ''})`;
      }
      if (!j.session) throw new Error(lastErr);
      LS.setItem(ck, JSON.stringify({ key: settings.key, session: j.session, expiry: +j.expiry }));
      return j.session;
    },
  };
  function status() {
    const el = $('#gstatus');
    if (!settings.key) el.textContent = 'Google: off';
    else if (G.paused()) { const n = S.data ? G.pending().length : 0; const t = new Date(+LS.getItem('mt.quotaUntil')); el.textContent = `Google daily limit reached · ${S.gc.size} named${n ? `, ${n} more from ${t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${t.toDateString() !== new Date().toDateString() ? ' tomorrow' : ''}` : ''}`; el.title = G.quotaMsg || 'Raise the limit in Google Cloud Console, then use Settings → Resume naming now.'; }
    else if (G.running) el.textContent = `Naming places with Google… ${G.done}/${G.total}`;
    else if (G.error) { el.innerHTML = `<button class="link gerr" title="What this means">⚠ Google error: ${esc(G.error.slice(0, 40))}…</button>`; el.querySelector('.gerr').onclick = () => showMapMsg(`<b>Google place names couldn't be fetched.</b> ${googleWhy(G.error)}<div class="small muted" style="margin-top:4px">Google said: ${esc(G.error)}</div>`); }
    else el.textContent = `Google: on · ${S.gc.size} places named`;
  }

  // ---------------- map ----------------
  let map, layer, baseG, base;
  // ---- offline base map (Natural Earth, bundled): land, water, borders, roads, towns ----
  const PAL = {
    light: { water: '#aecfe6', land: '#f4f1ea', urban: '#e6ddd0', border: '#8f86a8', admin1: '#b8aec9', river: '#8dbbe0', road1: '#e0a33e', road2: '#d4b27a', road3: '#cdbfa6', label: '#2b3242', halo: 'rgba(255,255,255,.85)' },
    dark: { water: '#0b1220', land: '#1a2333', urban: '#253046', border: '#5d6c8a', admin1: '#3a4862', river: '#1f3d63', road1: '#8a7243', road2: '#5f6b80', road3: '#4a5568', label: '#cfd7e6', halo: 'rgba(11,18,32,.85)' },
  };
  const pal = () => PAL[document.body.classList.contains('dark') ? 'dark' : 'light'];
  function initBase() {
    const B = window.BASEMAP;
    map.createPane('base').style.zIndex = 150;
    map.createPane('baselabels').style.zIndex = 420;
    map.getPane('baselabels').style.pointerEvents = 'none';
    const rnd = L.canvas({ pane: 'base', padding: 0.3 });
    const fc = (arr, kind) => ({ type: 'FeatureCollection', features: arr.map(([p, multi, c]) => ({ type: 'Feature', properties: p || {}, geometry: { type: (multi ? 'Multi' : '') + kind, coordinates: c } })) });
    const mk = (key, kind, style, minZ = 0, maxZ = 30) => ({ layer: L.geoJSON(fc(B[key], kind), { renderer: rnd, interactive: false, style }), minZ, maxZ });
    const P = () => pal();
    base = {
      layers: [
        mk('land50', 'Polygon', () => ({ stroke: false, fillColor: P().land, fillOpacity: 1 })),
        mk('land10', 'Polygon', () => ({ stroke: false, fillColor: P().land, fillOpacity: 1 })),
        mk('urban', 'Polygon', () => ({ stroke: false, fillColor: P().urban, fillOpacity: 1 }), 6),
        mk('lakes50', 'Polygon', () => ({ stroke: false, fillColor: P().water, fillOpacity: 1 }), 0, 5),
        mk('lakes10', 'Polygon', () => ({ stroke: false, fillColor: P().water, fillOpacity: 1 }), 5),
        mk('rivers50', 'LineString', () => ({ color: P().river, weight: 1, opacity: 0.9 }), 3, 5),
        mk('rivers10', 'LineString', () => ({ color: P().river, weight: 1.4, opacity: 0.9 }), 5),
        mk('admin1', 'LineString', () => ({ color: P().admin1, weight: 1, dashArray: '4 4', opacity: 0.9 }), 6),
        mk('border50', 'LineString', () => ({ color: P().border, weight: 1.2, opacity: 0.9 }), 0, 5),
        mk('border10', 'LineString', () => ({ color: P().border, weight: 1.4, opacity: 0.9 }), 5),
        { layer: L.geoJSON(fc(B.roads, 'LineString'), { renderer: rnd, interactive: false, style: (f) => roadStyle(f.properties.r) }), minZ: 5, roads: true },
      ],
    };
    map.on('zoomend', syncBase);
    let blT; map.on('moveend', () => { clearTimeout(blT); blT = setTimeout(drawBaseLabels, 150); });
    syncBase();
  }
  function roadStyle(r) {
    const z = map.getZoom(), P = pal();
    const show = (r === 1 && z >= 5) || (r === 2 && z >= 7) || (r === 3 && z >= 8);
    const w = Math.max(0.8, (r === 1 ? 1.6 : r === 2 ? 1.2 : 0.9) * (1 + (z - 6) * 0.35));
    return { color: P['road' + r], weight: w, opacity: show ? 0.95 : 0, lineCap: 'round' };
  }
  function syncBase() {
    if (!base) return;
    const z = map.getZoom();
    for (const l of base.layers) {
      const on = z >= l.minZ && z <= (l.maxZ ?? 30);
      if (on && !map.hasLayer(l.layer)) l.layer.addTo(map);
      if (!on && map.hasLayer(l.layer)) map.removeLayer(l.layer);
      if (on && l.roads) l.layer.setStyle((f) => roadStyle(f.properties.r));
    }
  }
  function restyleBase() {
    if (!base) return;
    for (const l of base.layers) l.layer.setStyle(l.roads ? (f) => roadStyle(f.properties.r) : l.layer.options.style);
    map.getContainer().style.background = pal().water;
    drawBaseLabels();
  }
  let labelLayer;
  function drawBaseLabels() {
    if (!base) return;
    if (!labelLayer) labelLayer = L.layerGroup().addTo(map);
    labelLayer.clearLayers();
    if (map.getPane('base').style.display === 'none') return;
    const z = map.getZoom(), b = map.getBounds(), P = pal();
    const cands = [];
    for (const [p, , c] of window.BASEMAP.places) {
      if (p.r > z * 1.25 - 1.5) continue;
      if (c[1] < b.getSouth() || c[1] > b.getNorth() || c[0] < b.getWest() || c[0] > b.getEast()) continue;
      cands.push({ n: p.n, ll: [c[1], c[0]], r: p.r });
    }
    if (z >= 10 && S.geo && S.geo.inBounds) for (const c of S.geo.inBounds(b.getSouth(), b.getWest(), b.getNorth(), b.getEast(), 600)) cands.push({ n: c.n, ll: [c.lat, c.lng], r: 11 });
    cands.sort((a, c) => a.r - c.r);
    const placed = [];
    let n = 0;
    for (const c of cands) {
      if (n > 120) break;
      const pt = map.latLngToContainerPoint(c.ll);
      const size = c.r <= 2 ? 14 : c.r <= 5 ? 12.5 : 11.5;
      const w = c.n.length * size * 0.55 + 6, h = size + 4;
      const r = { x: pt.x - w / 2, y: pt.y - h / 2, w, h };
      if (placed.some((q) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h)) continue;
      placed.push(r); n++;
      L.marker(c.ll, { pane: 'baselabels', interactive: false, keyboard: false, icon: L.divIcon({ className: 'blabel-wrap', html: `<span class="blabel" style="font-size:${size}px;font-weight:${c.r <= 4 ? 600 : 500};color:${P.label};text-shadow:0 0 3px ${P.halo},0 0 3px ${P.halo},0 0 2px ${P.halo}">${esc(c.n)}</span>`, iconSize: [0, 0] }) }).addTo(labelLayer);
    }
  }
  function applyTheme() {
    const t = settings.theme || 'auto';
    const dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    document.body.classList.toggle('dark', dark);
    // accent: your colour, a little lighter on the dark theme so it stays readable
    const acc = /^#[0-9a-f]{6}$/i.test(settings.accent || '') ? settings.accent : '';
    if (acc) document.body.style.setProperty('--accent', dark ? `color-mix(in srgb, ${acc} 70%, #fff)` : acc);
    else document.body.style.removeProperty('--accent');
    color.other = dark ? '#a9b4c6' : '#475569';
    const b = document.getElementById('btnTheme');
    if (b) { b.textContent = dark ? '☀' : '🌙'; b.title = `Theme: ${t === 'auto' ? THEME_AUTO.toLowerCase().replace('follow', 'follows') : t} (${ON_PHONE ? 'tap' : 'click'} to change)`; }
    restyleBase();
  }
  function initMap() {
    map = L.map('map', { preferCanvas: true, worldCopyJump: true, zoomControl: true }).setView([52, 0], 5);
    initBase();
    map.getContainer().style.background = pal().water;
    map.attributionControl.setPrefix('');
    map.attributionControl.addAttribution('Offline map: Natural Earth · Towns: GeoNames');
    layer = L.layerGroup().addTo(map);
    map.createPane('tags').style.zIndex = 620;
    tagLayer = L.layerGroup().addTo(map);
    let tgT; map.on('moveend zoomend', () => { clearTimeout(tgT); tgT = setTimeout(drawTags, 150); });
    // the overview (no date picked): zoomed in on an area, every place you've ever been there shows as a small grey dot
    map.createPane('ever').style.zIndex = 390;
    everLayer = L.layerGroup().addTo(map);
    let evT; map.on('moveend zoomend', () => { clearTimeout(evT); evT = setTimeout(drawEver, 120); });
    mapControls();
    setBase();
  }
  const MAPTYPES = [['roadmap', 'Map'], ['satellite', 'Satellite'], ['hybrid', 'Satellite + labels'], ['offline', 'Offline']];
  let mapCtl, mapMsg;
  function mapControls() {
    const Ctl = L.Control.extend({
      onAdd() {
        const d = L.DomUtil.create('div', 'maptype');
        L.DomEvent.disableClickPropagation(d);
        d.addEventListener('click', (e) => {
          // phones: the types fold into one Layers button that opens the list
          if (e.target.closest('.mtlayers')) { d.classList.toggle('open'); return; }
          if (e.target.dataset.mt) d.classList.remove('open');
          if (e.target.dataset.saved !== undefined) { e.target.classList.toggle('on', Sv.toggle()); return; }
          if (e.target.dataset.tags !== undefined) { settings.tags = !settings.tags; saveSettings(); e.target.classList.toggle('on', settings.tags); drawTags(); return; }
          const t = e.target.dataset.mt; if (!t) return; settings.mapType = t; saveSettings(); setBase(); });
        return d;
      },
    });
    mapCtl = new Ctl({ position: 'topright' }).addTo(map);
    map.on('click movestart', () => mapCtl.getContainer().classList.remove('open'));
    // phones: one tap to make the map bigger or give the list more room
    const Size = L.Control.extend({ onAdd() { const b = L.DomUtil.create('button', 'mapsize'); b.id = 'mapsize'; b.title = 'Make the map bigger or smaller'; b.textContent = '⤢ Bigger map'; L.DomEvent.disableClickPropagation(b); b.onclick = () => { const on = document.body.classList.toggle('mapbig'); b.textContent = on ? '⤡ Smaller map' : '⤢ Bigger map'; setTimeout(() => map.invalidateSize(), 60); }; return b; } });
    new Size({ position: 'bottomright' }).addTo(map);
    // Clear: back to the overview, but the map stays exactly where it is
    const Clear = L.Control.extend({ onAdd() { const b = L.DomUtil.create('button', 'mapclear'); b.id = 'mapclear'; b.title = 'Clear what\'s shown (search, day, trip, place) and keep the map where it is'; b.textContent = '✕ Clear'; L.DomEvent.disableClickPropagation(b); b.onclick = clearKeepMap; return b; } });
    new Clear({ position: 'topleft' }).addTo(map);
    const Msg = L.Control.extend({ onAdd() { const d = L.DomUtil.create('div', 'mapmsg hidden'); L.DomEvent.disableClickPropagation(d); return d; } });
    mapMsg = new Msg({ position: 'bottomleft' }).addTo(map);
  }
  function showMapMsg(html) {
    const el = mapMsg.getContainer();
    el.innerHTML = html ? html + ' <button class="link" data-close>✕</button>' : '';
    el.classList.toggle('hidden', !html);
    const c = el.querySelector('[data-close]'); if (c) c.onclick = () => showMapMsg('');
  }
  // What a Google error means in plain words, and what to change in Google Cloud Console
  function googleWhy(msg) {
    const m = String(msg || '');
    const cc = 'In <b>Google Cloud Console</b> (the project the key belongs to) go to <b>APIs &amp; Services → Credentials</b> and click the key.';
    if (/quota|RESOURCE_EXHAUSTED|HTTP 429/i.test(m)) return `Google's daily limit for this key has been used up. It resets at midnight Pacific time (8 am UK). The limit is shared by everyone using the key, and can be raised in Google Cloud Console → <b>APIs &amp; Services</b> → the API → <b>Quotas</b>.`;
    if (/referer|referrer/i.test(m)) return `The key is limited to certain <b>websites</b>. MyTimeline runs from a file on your computer, so it has no website address and Google refuses it. ${cc} Under <b>Application restrictions</b> choose <b>None</b> and Save (keep the API restrictions below so the key can only be used for maps and places).`;
    if (/IP address|ip address restrictions|client ip/i.test(m)) return `The key is limited to certain <b>IP addresses</b>, and this internet connection isn't one of them. ${cc} Under <b>Application restrictions</b> choose <b>None</b>, or add this connection's IP address.`;
    if (/android|ios app|bundle/i.test(m)) return `The key is limited to an Android or iPhone app, so a browser can't use it. ${cc} Under <b>Application restrictions</b> choose <b>None</b>.`;
    if (/API key not valid|API_KEY_INVALID|key expired|API_KEY_EXPIRED/i.test(m)) return `Google doesn't recognise this key. Check it was copied in full (it starts with <b>AIza</b> and is 39 characters), with no spaces, and that it hasn't been deleted in Google Cloud Console.`;
    if (/billing/i.test(m)) return `The Google Cloud project behind this key has no billing account. In Google Cloud Console open <b>Billing</b> and link one (the free monthly allowance still applies).`;
    if (/has not been used|SERVICE_DISABLED|is disabled|it is disabled/i.test(m)) return `The API isn't switched on for this key's project. In Google Cloud Console go to <b>APIs &amp; Services → Library</b>, then search for and <b>Enable</b> both <b>Map Tiles API</b> and <b>Places API (New)</b>.`;
    if (/not authorized|PERMISSION_DENIED|API_KEY_SERVICE_BLOCKED|blocked/i.test(m)) return `The key isn't allowed to use this API. ${cc} Under <b>API restrictions</b>, tick <b>Map Tiles API</b> and <b>Places API (New)</b> (or choose Don't restrict key) and Save.`;
    if (/could not reach|failed to fetch|network/i.test(m)) return `Google couldn't be reached. Check the internet connection.`;
    return 'Open <b>⚙ Settings → Test Google connection</b> for a step-by-step check.';
  }
  const tileHelp = (msg) => `<b>Google map couldn't load, so the built-in map is shown instead.</b> ${googleWhy(msg)}<div class="small muted" style="margin-top:4px">Google said, when ${esc(msg)}</div>`;
  // ---- Google map tiles: kept on this computer once loaded, so panning back, zooming and replays reuse them ----
  // Stored in their own IndexedDB database for as long as Google's Cache-Control header allows (a day if it gives none),
  // keyed by map style and tile position (not the session), with the least recently used thrown out past ~6,000 tiles.
  const TileCache = (() => {
    let dbp = null, puts = 0;
    const open = () => dbp || (dbp = new Promise((res) => {
      try {
        const q = indexedDB.open('mytimeline-tiles', 1);
        q.onupgradeneeded = () => { const st = q.result.createObjectStore('t'); st.createIndex('used', 'used'); };
        q.onsuccess = () => res(q.result); q.onerror = () => res(null); q.onblocked = () => res(null);
      } catch { res(null); }
    }));
    const tx = async (mode, fn) => { const db = await open(); if (!db) return null; return new Promise((res) => { try { const t = db.transaction('t', mode); const r = fn(t.objectStore('t')); t.oncomplete = () => res(r && r.result); t.onerror = () => res(null); t.onabort = () => res(null); } catch { res(null); } }); };
    const stat = { hit: 0, miss: 0 };
    async function prune() {
      const db = await open(); if (!db) return;
      const n = await tx('readonly', (st) => st.count());
      if (!(n > 6000)) return;
      let drop = n - 5000;
      await tx('readwrite', (st) => { st.index('used').openCursor().onsuccess = (e) => { const c = e.target.result; if (c && drop-- > 0) { c.delete(); c.continue(); } }; });
    }
    return {
      stat,
      async get(k) { const r = await tx('readonly', (st) => st.get(k)); if (r && r.exp > Date.now()) { stat.hit++; if (Date.now() - r.used > 3600000) { r.used = Date.now(); tx('readwrite', (st) => st.put(r, k)); } return r.blob; } stat.miss++; return null; },
      put(k, blob, exp) { tx('readwrite', (st) => st.put({ blob, exp, used: Date.now() }, k)); if (++puts % 200 === 0) prune(); },
      count: () => tx('readonly', (st) => st.count()),
      clear: () => new Promise((res) => { dbp = null; const q = indexedDB.deleteDatabase('mytimeline-tiles'); q.onsuccess = q.onerror = q.onblocked = () => res(); }),
    };
  })();
  const CachedTiles = L.TileLayer.extend({
    createTile(coords, done) {
      const img = document.createElement('img');
      img.alt = ''; img.setAttribute('role', 'presentation');
      const k = this.options.ck + '/' + coords.z + '/' + coords.x + '/' + coords.y;
      const url = this.getTileUrl(coords);
      (async () => {
        let blob = await TileCache.get(k);
        if (!blob) {
          if (tilesPausedUntil() > Date.now()) throw Object.assign(new Error('daily limit reached'), { status: 429 });
          const r = await fetch(url);
          if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new Error((j && j.error && j.error.message) || 'tile failed to load'), { status: r.status }); }
          blob = await r.blob();
          const cc = r.headers.get('Cache-Control') || '';
          if (!/no-store/i.test(cc)) { const m = /max-age=(\d+)/i.exec(cc); TileCache.put(k, blob, Date.now() + (m ? Math.min(+m[1] * 1000, 30 * DAY) : DAY)); }
        }
        const u = URL.createObjectURL(blob);
        img.onload = () => { URL.revokeObjectURL(u); done(null, img); };
        img.onerror = () => { URL.revokeObjectURL(u); done(new Error('bad tile image'), img); };
        img.src = u;
      })().catch((e) => done(e, img));
      return img;
    },
  });
  // Google's daily tile limit: stop asking until it resets (midnight Pacific time) and say so plainly
  const tilesPausedUntil = () => +LS.getItem('mt.tilesQuotaUntil') || 0;
  const quotaMsg = () => `<b>Google's map has reached its daily limit</b>, so the built-in map is shown. Map tiles you've already seen still come from this computer. Google's map comes back at about ${new Date(tilesPausedUntil()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. <button class="link" data-tilesretry>Try now</button><div class="small muted" style="margin-top:4px">The limit is shared by everyone using the same key. It can be raised in Google Cloud Console → APIs &amp; Services → Map Tiles API → Quotas.</div>`;
  function tilesQuotaHit(msg) {
    if (tilesPausedUntil() < Date.now()) LS.setItem('mt.tilesQuotaUntil', nextPacificMidnight());
    console.warn('Google map tiles: daily limit', msg || '');
    if (baseG) { map.removeLayer(baseG); baseG = null; }
    map.getPane('base').style.display = ''; map.getPane('baselabels').style.display = '';
    showMapMsg(quotaMsg()); markOffline();
  }
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-tilesretry]')) { LS.removeItem('mt.tilesQuotaUntil'); setBase(); } });
  // Google failed: the built-in map stays on screen, so show that button as the one in use (the choice is kept for next time)
  function markOffline() { mapCtl.getContainer().querySelectorAll('button[data-mt]').forEach((b) => b.classList.toggle('on', b.dataset.mt === 'offline')); const l = mapCtl.getContainer().querySelector('.mtlayers'); if (l) l.textContent = '🗺 Offline ▾'; }
  async function setBase() {
    const el = mapCtl.getContainer();
    const type = settings.key ? settings.mapType : 'offline';
    el.innerHTML = `<button class="mtlayers" title="Map type and labels">🗺 ${(MAPTYPES.find(([k]) => k === type) || MAPTYPES[3])[1]} ▾</button>` + MAPTYPES.map(([k, n]) => `<button data-mt="${k}" class="${k === type ? 'on' : ''}" ${!settings.key && k !== 'offline' ? 'disabled title="Add a Google API key in Settings"' : ''}>${n}</button>`).join('') + `<button data-tags class="tagbtn ${settings.tags ? 'on' : ''}" title="Show name tags on known places">🏷 Names</button>` + (Sv && Sv.all().length ? `<button data-saved class="tagbtn ${Sv.on() ? 'on' : ''}" title="Show your saved and starred places from Google Maps">★ Saved</button>` : '');
    if (baseG) { map.removeLayer(baseG); baseG = null; }
    showMapMsg('');
    map.getPane('base').style.display = ''; map.getPane('baselabels').style.display = '';
    if (type === 'offline') return;
    if (tilesPausedUntil() > Date.now()) { showMapMsg(quotaMsg()); markOffline(); return; }
    const want = type;
    let s;
    try { s = await G.tileSession(type); }
    catch (e) { if (settings.mapType === want) { showMapMsg(tileHelp(e.message)); markOffline(); } return; }
    if (settings.mapType !== want) return; // user switched meanwhile
    let errors = 0, loaded = false;
    const retried = setBase.retried || (setBase.retried = new Set());
    baseG = new CachedTiles(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${s}&key=${encodeURIComponent(settings.key)}`, { maxZoom: type === 'roadmap' ? 21 : 20, attribution: 'Map data ©Google', ck: type, updateWhenIdle: true, updateWhenZooming: false, keepBuffer: 4 });
    baseG.on('tileload', () => { if (!loaded) { loaded = true; map.getPane('base').style.display = 'none'; map.getPane('baselabels').style.display = 'none'; } });
    baseG.on('tileerror', async (ev) => {
      const err = ev.error || {};
      if (err.status === 429 || /quota|RESOURCE_EXHAUSTED/i.test(err.message || '')) return tilesQuotaHit(err.message);
      if (loaded || ++errors < 3) return;
      if (!retried.has(type)) { retried.add(type); LS.removeItem('mt.tiles.' + type); return setBase(); } // session may have expired
      showMapMsg(tileHelp(`loading map tiles: ${err.message || 'tiles failed to load'}${err.status ? ` (HTTP ${err.status})` : ''}`));
      if (baseG) { map.removeLayer(baseG); baseG = null; }
      map.getPane('base').style.display = ''; map.getPane('baselabels').style.display = ''; markOffline();
    });
    baseG.addTo(map);
  }
  const ACCENTS = [['', 'Blue (default)'], ['#0d9488', 'Teal'], ['#16a34a', 'Green'], ['#7c3aed', 'Purple'], ['#db2777', 'Pink'], ['#e11d48', 'Red'], ['#ea580c', 'Orange'], ['#ca8a04', 'Gold'], ['#475569', 'Slate']];
  const color = { school: '#7c3aed', life: '#e11d48', home: '#1f9d6b', work: '#3b6fd8', abroad: '#ef5b2a', holiday: '#f0a30a', overnight: '#8b5cf6', day: '#9aa5b4', other: '#475569' };
  const LEGEND = [
    ['home', 'Home', 'Where you lived (the place you slept most nights)'],
    ['work', 'Work', 'Your regular weekday daytime place'],
    ['school', 'School / study', 'A school, college or university (a workplace you marked as study, or one you added)'],
    ['abroad', 'Abroad', 'A trip that left your home country'],
    ['holiday', 'Away 2+ nights', 'Two or more nights more than 50 km from home'],
    ['overnight', 'Overnight', 'One night away from home'],
    ['day', 'Day trip', "Google spotted a trip but you didn't stay overnight (hidden until switched on)"],
    ['life', 'Life event', 'Birthdays, weddings and other big days you added, on the Life row'],
  ];
  function drawLegend() {
    $('#legend').innerHTML = LEGEND.map(([k, n, d]) => {
      const isCat = k in CAT;
      return `<span class="lg ${isCat && !S.cats[k] ? 'off' : ''}" ${isCat ? `data-cat="${k}"` : ''} title="${esc(d)}${isCat ? ' · click to show/hide' : ''}"><i style="background:${color[k]}"></i>${n}</span>`;
    }).join('') + `<span class="lg"><i class="manual-sw"></i>Added by you</span><span class="lg" title="Green where the day starts, red where it ends"><i class="line" style="background:linear-gradient(90deg,hsl(130,78%,42%),hsl(65,78%,48%),hsl(0,78%,42%))"></i>Route (start → end)</span><span class="lg"><i class="line dash" style="color:#ef5b2a"></i>Flight</span><span class="lg" title="Your phone wasn't logging here; the road taken is unknown"><i class="line dash" style="color:#9ca3af"></i>Not recorded</span><span class="lg"><i style="background:#db2777"></i>Photo</span><span class="lg"><i style="background:#cbd5e1;border-radius:2px"></i>Activity (visits per month)</span>${X && X.P.items.length ? '<span class="lg"><i style="background:#f472b6;border-radius:2px"></i>Photos taken</span>' : ''}`;
  }
  function legendDialog() {
    const m = modal(`<h2>What the colours mean</h2><div class="legend-list">${LEGEND.map(([k, n, d]) => `<div><i style="background:${color[k]}"></i><b>${n}</b><span>${esc(d)}</span></div>`).join('')}
      <div><i class="manual-sw"></i><b>Striped bars ✎</b><span>Homes, jobs, schools, holidays and events you added yourself, in the same colour as their type (events are teal)</span></div>
      <div><i style="background:#fff;border:2px solid #e11d48;border-radius:50%;width:14px;height:14px"></i><b>Life row 🎂</b><span>Birthdays, weddings and other life events you added. Ones remembered every year show faintly on each anniversary.</span></div>
      <div><i style="background:linear-gradient(90deg,hsl(130,78%,42%),hsl(65,78%,48%),hsl(0,78%,42%));height:4px;border-radius:2px"></i><b>Route line</b><span>Your recorded route on a day, journey or trip, coloured by time: green where it starts, through amber, to red where it ends</span></div>
      <div><i style="background:repeating-linear-gradient(90deg,#ef5b2a 0 6px,transparent 6px 10px);height:3px"></i><b>Orange dashes</b><span>A flight that Google recorded. Gaps in your route are left as gaps, never joined up with a guessed line.</span></div>
      <div><i style="background:repeating-linear-gradient(90deg,#9ca3af 0 3px,transparent 3px 8px);height:3px"></i><b>Grey dots</b><span>A stretch where your phone wasn't logging its location. It joins the last and next known positions so you can see the gap; it isn't the road you took.</span></div>
      <div><i style="background:#9ca3af;border-radius:50%;width:14px;height:14px"></i><b>Grey replay dot</b><span>During a replay: your phone lost its position here, so the dot waits until the next real position</span></div>
      <div><i style="background:#475569"></i><b>Grey dots</b><span>Other places you visited; bigger dots mean more time spent there</span></div>
      <div><i style="background:#db2777"></i><b>Pink dots</b><span>Where your photos were taken</span></div>
      <div><i style="background:rgba(37,99,235,.45)"></i><b>Calendar shading</b><span>Darker blue means more places visited that day; tinted days are trips</span></div>
      <div><i style="background:#cbd5e1"></i><b>Activity bars</b><span>How many visits Google recorded each month (gaps mean no tracking)</span></div>
      <div><i style="background:#f472b6"></i><b>Photo bars</b><span>How many photos you took each month, or each day when zoomed in. They show even where there's no location history; click one to open that day</span></div></div>
      <p class="small muted">Trip colours can be switched on and off by clicking them in the legend under the timeline.</p><div style="display:flex;justify-content:space-between;align-items:center"><button class="link" data-lg="about">About MyTimeline, features and how-to →</button><button class="primary" data-lg="close">Got it</button></div>`);
    m.addEventListener('click', (e) => { const a = e.target.dataset && e.target.dataset.lg; if (!a) return; m.remove(); if (a === 'about') MT.about(); });
  }
  // ---- name tags for known hotspots, de-cluttered by screen space; more appear as you zoom in ----
  let tagLayer, tagCands = new Map();
  settings.tags = settings.tags !== false;
  function clearMap() { layer.clearLayers(); tagCands = new Map(); everOn = false; if (everLayer) everLayer.clearLayers(); }
  let everLayer = null, everOn = false, everKey = '';
  const EVER_ZOOM = 9, EVER_MAX = 3000; // from about county level in
  function placeVisitCounts() {
    const vs = S.data.visits;
    if (S.placeN && S.placeN.of === vs && S.placeN.len === vs.length) return S.placeN.n;
    const n = new Uint32Array(S.data.places.length);
    for (const v of vs) if (!v.dup && v.p < n.length) n[v.p]++;
    S.placeN = { of: vs, len: vs.length, n };
    return n;
  }
  function drawEver() {
    if (!everLayer) return;
    if (!everOn || !S.data || map.getZoom() < EVER_ZOOM) { if (everKey) { everLayer.clearLayers(); everKey = ''; } return; }
    const b = map.getBounds().pad(0.25), key = b.toBBoxString() + '|' + map.getZoom();
    if (key === everKey) return;
    everKey = key;
    everLayer.clearLayers();
    const n = placeVisitCounts(), pls = S.data.places, idx = [];
    for (let i = 0; i < pls.length; i++) if (n[i] && b.contains([pls[i].lat, pls[i].lng])) idx.push(i);
    if (idx.length > EVER_MAX) idx.sort((a, c) => n[c] - n[a]).length = EVER_MAX;
    for (const i of idx) L.circleMarker([pls[i].lat, pls[i].lng], { radius: 4.5, color: '#fff', weight: 1, fillColor: '#6b7280', fillOpacity: 0.9, className: 'everdot' })
      .bindTooltip(`${esc(placeName(i))} · ${n[i]} visit${n[i] === 1 ? '' : 's'}`).on('click', () => go('place/' + i)).addTo(everLayer).bringToBack();
  }
  const isNamed = (p) => { const pl = S.data.places[p]; return !!(S.names['p:' + (pl.id || p)] || (gOf(p) && gOf(p).displayName)); };
  function keyPlaces() {
    if (S.keyPlacesFor === S.A) return S.keyPlaces;
    S.keyPlacesFor = S.A;
    return (S.keyPlaces = new Set([...S.A.homes.map((h) => h.p), ...S.A.works.map((w) => w.p)]));
  }
  // own: a name the person gave (renamed place, trip, home or job, or an entry they added); always shown as is
  function addTag(p, boost = 0, label, own) {
    const kp = keyPlaces().has(p);
    if (!boost && !kp && !own && !isNamed(p)) return; // only "known" places: named ones, homes and workplaces
    const score = S.A.stats[p].ms / 3600000 + (kp ? 1e7 : 0) + (own ? 5e6 : 0) + boost;
    const cur = tagCands.get(p);
    if (cur && cur.own && !own) { cur.score = Math.max(cur.score, score); return; }
    if (!cur || cur.score < score || own) tagCands.set(p, { score: Math.max(score, cur ? cur.score : 0), label: label || (cur && cur.label), own: own || (cur && cur.own) });
  }
  // a tag at a spot that isn't one of the timeline's places (entries you added)
  const addTagAt = (key, lat, lng, label, goPath) => tagCands.set(key, { score: 6e6, label, own: true, ll: [lat, lng], go: goPath });
  // the name to tag a period's place with: your name for the period, else your/Google's name for the place
  const periodTag = (kind, x) => { const c = S.names[kind[0] + ':' + (x.k ?? x.d0)]; return c ? [c, true] : isNamed(x.p) ? [placeName(x.p), true] : [null, false]; };
  function drawTags() {
    if (!tagLayer) return;
    tagLayer.clearLayers();
    if (!settings.tags || !S.data) return;
    const b = map.getBounds().pad(0.05), placed = [];
    const list = [...tagCands.entries()].sort((a, c) => c[1].score - a[1].score);
    let n = 0;
    for (const [p, cand] of list) {
      if (n >= 60) break;
      const ll = cand.ll || [S.data.places[p].lat, S.data.places[p].lng];
      if (!b.contains(ll)) continue;
      const name = cand.own || cand.ll ? cand.label : cand.label && (map.getZoom() < 10 || !isNamed(p)) ? cand.label : placeName(p);
      const label = name.length > 28 ? name.slice(0, 27) + '…' : name;
      const pt = map.latLngToContainerPoint(ll);
      const w = label.length * 6.3 + 12, h = 18;
      const r = { x: pt.x + 8, y: pt.y - h / 2, w, h };
      if (placed.some((q) => r.x < q.x + q.w + 4 && q.x < r.x + r.w + 4 && r.y < q.y + q.h + 2 && q.y < r.y + r.h + 2)) continue;
      placed.push(r); n++;
      L.marker(ll, { pane: 'tags', interactive: true, keyboard: false, icon: L.divIcon({ className: 'ptag-wrap', html: `<div class="ptag${cand.ll ? ' mine' : ''}">${esc(label)}</div>`, iconSize: [0, 0], iconAnchor: [-8, 9] }) })
        .on('click', () => go(cand.go || 'place/' + p)).addTo(tagLayer);
    }
  }

  function dot(p, opts = {}) {
    addTag(p, opts.tag || 0, opts.label, opts.own);
    const pl = S.data.places[p];
    const m = L.circleMarker([pl.lat, pl.lng], { radius: opts.r || 5, color: opts.stroke || '#fff', weight: opts.w || 1, fillColor: opts.c || color.other, fillOpacity: opts.op || 0.9 });
    m.bindTooltip(esc(placeName(p)) + (opts.tip ? '<br>' + opts.tip : ''));
    m.on('click', () => go('place/' + p));
    return m.addTo(layer);
  }
  // Bold route line with a contrasting casing so it stands out on any map
  const routeCasing = () => (document.body.classList.contains('dark') && (!settings.key || settings.mapType === 'offline') ? '#0b1220' : '#ffffff');
  function routeLine(segs, w) {
    L.polyline(segs, { color: routeCasing(), weight: w + 4, opacity: 0.9, interactive: false }).addTo(layer);
    return L.polyline(segs, { color: '#2563eb', weight: w, opacity: 0.95, lineJoin: 'round', lineCap: 'round' }).addTo(layer);
  }
  // Route coloured from green at the start of the day (or journey), through amber, to red at the end.
  const BANDS = 32;
  const routeHue = (f) => `hsl(${Math.round(130 * (1 - f))}, 78%, ${42 + Math.round(6 * Math.sin(Math.PI * f))}%)`;
  function gradientLine(route, w) {
    if (!route.length) return;
    // colour by distance travelled (not clock time), so long stops don't use up the colours
    const pos = [0];
    for (let i = 1; i < route.length; i++) pos.push(pos[i - 1] + (Core.isGap(route[i - 1], route[i]) ? 0 : Core.km(route[i - 1][0], route[i - 1][1], route[i][0], route[i][1])));
    const total = pos.at(-1) || 1;
    route = route.map((q, i) => [q[0], q[1], q[2], pos[i] / total]);
    const segs = [];
    let cur = [];
    route.forEach((q, i) => { if (i && Core.isGap(route[i - 1], q)) { if (cur.length > 1) segs.push(cur); cur = []; } cur.push(q); });
    if (cur.length > 1) segs.push(cur);
    for (const sg of segs) L.polyline(sg.map((q) => [q[0], q[1]]), { color: routeCasing(), weight: w + 4, opacity: 0.9, interactive: false }).addTo(layer);
    for (const sg of segs) {
      let band = -1, pts = [];
      const flush = () => { if (pts.length > 1) L.polyline(pts, { color: routeHue((band + 0.5) / BANDS), weight: w, opacity: 0.95, lineJoin: 'round', lineCap: 'round', interactive: false }).addTo(layer); };
      for (const q of sg) {
        const b = Math.min(BANDS - 1, Math.floor(q[3] * BANDS));
        if (b !== band) { const last = pts.at(-1); flush(); band = b; pts = last ? [last] : []; }
        pts.push([q[0], q[1]]);
      }
      flush();
    }
  }
  // Every home in date order, linked by a dotted line coloured like a route: green at the first, red at the latest.
  function homesList() {
    const out = S.A.homes.map((h) => ({ key: 'h' + h.i, lat: S.data.places[h.p].lat, lng: S.data.places[h.p].lng, d0: h.d0, d1: h.d1, title: periodTitle('home', h), go: 'home/' + h.i }));
    for (const e of M.ofKind('home')) if (e.lat != null) out.push({ key: 'm:' + e.id, lat: e.lat, lng: e.lng, d0: e.d0, d1: e.d1, title: e.title, go: 'manual/' + e.id });
    return out.sort((a, b) => a.d0 - b.d0);
  }
  function homesChain(curKey) {
    const hs = homesList();
    if (!hs.length) return [];
    const n = hs.length, hue = (i) => routeHue(n > 1 ? i / (n - 1) : 1);
    for (let i = 1; i < n; i++) {
      const a = hs[i - 1], b = hs[i];
      if (Core.km(a.lat, a.lng, b.lat, b.lng) < 0.2) continue;
      L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: routeCasing(), weight: 6, opacity: 0.7, interactive: false }).addTo(layer);
      L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: hue(i - 0.5), weight: 3.5, opacity: 0.95, dashArray: '1 9', lineCap: 'round', interactive: false }).addTo(layer);
    }
    hs.forEach((h, i) => {
      const cur = h.key === curKey;
      L.marker([h.lat, h.lng], { zIndexOffset: cur ? 1000 : 0, icon: L.divIcon({ className: '', html: `<div class="hpin${cur ? ' cur' : ''}" style="--hc:${hue(i)}">${i + 1}</div>`, iconSize: cur ? [30, 30] : [22, 22], iconAnchor: cur ? [15, 15] : [11, 11] }) })
        .bindTooltip(`<b>${esc(h.title)}</b><br>${fmtMonth(h.d0)} – ${fmtMonth(h.d1)}`).on('click', () => go(h.go)).addTo(layer);
      addTagAt('hc:' + h.key, h.lat, h.lng, h.title, h.go);
      if (cur) tagCands.get('hc:' + h.key).score = 3e7;
    });
    return hs.map((h) => [h.lat, h.lng]);
  }
  // Where the phone stopped logging during a journey: a faint grey dotted link between the last and next
  // real positions (like the grey dot in a replay). It marks the gap; it isn't the route taken.
  const LOST = { color: '#9ca3af', weight: 3, opacity: 0.9, dashArray: '1 7', lineCap: 'round' };
  function lostLinks(route, moves) {
    const flying = moves.filter((m) => m.m === 'FLYING' && !m.bad);
    const tip = (a, b, t0, t1, o) => `No location recorded ${fmtTime(t0, o)}–${fmtTime(t1, o)} (${Math.round(km(a[0], a[1], b[0], b[1]))} km in a straight line).<br>Your phone wasn't logging, so the road taken is unknown.`;
    const o = moves[0] ? moves[0].o : 0;
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i];
      if (!Core.isGap(a, b) || km(a[0], a[1], b[0], b[1]) < 2) continue;
      if (flying.some((m) => m.s < b[2] && m.e > a[2])) continue; // a flight: drawn as the dashed flight line
      L.polyline([[a[0], a[1]], [b[0], b[1]]], LOST).bindTooltip(tip(a, b, a[2], b[2], o), { sticky: true }).addTo(layer);
    }
    for (const m of moves) {
      if (m.m === 'FLYING' || m.bad || !m.a || !m.b || km(m.a[0], m.a[1], m.b[0], m.b[1]) < 2) continue;
      if (routeRaw(m.s, m.e + 1).length) continue;
      L.polyline([m.a, m.b], LOST).bindTooltip(tip(m.a, m.b, m.s, m.e, m.o), { sticky: true }).addTo(layer);
    }
  }
  // How much of a journey's distance the recorded points actually cover (0–1)
  function coverage(m) {
    if (m.m === 'FLYING' || !(m.d > 5000)) return 1;
    const r = routeRaw(m.s, m.e + 1);
    let d = 0;
    for (let i = 1; i < r.length; i++) if (!Core.isGap(r[i - 1], r[i])) d += km(r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]);
    return Math.min(1, d / (m.d / 1000));
  }
  // centre the map on a point, in the part of the map a phone's panel doesn't cover
  function viewAt(ll, z) { map.setView(ll, z, { animate: false }); const c = sheetCover(); if (c) map.panBy([0, c / 2], { animate: false }); }
  function fit(latlngs, maxZoom = 15) {
    if (!latlngs.length) return;
    map.stop(); // cancel any zoom still animating from the previous view
    const cover = sheetCover(); // phones: the panel covers the bottom of the map, so frame things in the part above it
    if (latlngs.length === 1) { map.setView(latlngs[0], Math.min(maxZoom, 16), { animate: false }); if (cover) map.panBy([0, cover / 2], { animate: false }); return; }
    map.fitBounds(L.latLngBounds(latlngs), { paddingTopLeft: [30, 30], paddingBottomRight: [30, 30 + cover], maxZoom, animate: false });
  }
  const radiusFor = (ms) => Math.max(3, Math.min(14, 2 + Math.sqrt(ms / 3600000)));

  // ---------------- data queries ----------------
  function visitsInDays(d0, d1) {
    const vs = S.data.visits;
    let lo = 0, hi = vs.length, t = (d0 - 30) * DAY;
    while (lo < hi) { const m = (lo + hi) >> 1; if (vs[m].s < t) lo = m + 1; else hi = m; }
    const out = [];
    for (let i = lo; i < vs.length; i++) {
      const v = vs[i];
      if (localDay(v.s, v.o) > d1) break;
      if (localDay(v.e, v.o) >= d0 && !v.dup) out.push(v);
    }
    return out;
  }
  function movesInDay(d) {
    const ms = S.data.moves;
    let lo = 0, hi = ms.length, t = (d - 2) * DAY;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ms[m].s < t) lo = m + 1; else hi = m; }
    const out = [];
    for (let i = lo; i < ms.length && ms[i].s < (d + 2) * DAY; i++) if (localDay(ms[i].s, ms[i].o) === d) out.push(ms[i]);
    return out;
  }
  function routeInRange(t0, t1) {
    const out = routeRaw(t0, t1);
    return settings.smooth === false ? out : Core.smoothRoute(out);
  }
  // A stop whose Google place is far from where your phone actually was during the stay
  // (Google sometimes matches the wrong place). Then the stop is drawn where the phone was.
  function visitFix(v) {
    if (!S.vfix) S.vfix = new WeakMap();
    if (S.vfix.has(v)) return S.vfix.get(v);
    let fix = null;
    const pad = Math.min(5 * 60000, (v.e - v.s) / 4);
    const pts = routeRaw(v.s + pad, v.e - pad);
    if (pts.length >= 2) {
      const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
      const lat = med(pts.map((q) => q[0])), lng = med(pts.map((q) => q[1]));
      const pl = S.data.places[v.p];
      const off = km(lat, lng, pl.lat, pl.lng);
      const tight = pts.filter((q) => km(q[0], q[1], lat, lng) < 1).length >= pts.length * 0.6;
      if (off > 2 && tight) { const i = S.geo(lat, lng); fix = { lat, lng, km: off, town: i.town || 'your trail' }; }
    }
    S.vfix.set(v, fix);
    return fix;
  }
  const visitLL = (v) => { const f = visitFix(v); if (f) return [f.lat, f.lng]; const pl = S.data.places[v.p]; return [pl.lat, pl.lng]; };
  const visitName = (v) => { const f = visitFix(v); return f ? 'Near ' + f.town : placeName(v.p); };
  // Google sometimes exports two overlapping visits for one stop (its first and second guess at the place).
  // Keep the one that agrees with your location trail; the other is hidden (not deleted).
  function markDuplicateVisits(data) {
    const vs = data.visits;
    let n = 0;
    for (const v of vs) delete v.dup;
    const off = (v, a, b) => {
      const pts = routeRaw(a, b), pl = data.places[v.p];
      if (!pts.length) return null;
      const med = (x) => x.slice().sort((p, q) => p - q)[x.length >> 1];
      return km(med(pts.map((q) => q[0])), med(pts.map((q) => q[1])), pl.lat, pl.lng);
    };
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      if (a.dup) continue;
      for (let j = i + 1; j < vs.length && vs[j].s < a.e; j++) {
        const b = vs[j];
        if (b.dup) continue;
        const ov = Math.min(a.e, b.e) - Math.max(a.s, b.s);
        if (ov <= 0.5 * Math.min(a.e - a.s, b.e - b.s)) continue;
        const pa = data.places[a.p], pb = data.places[b.p];
        const apart = a.p === b.p ? 0 : km(pa.lat, pa.lng, pb.lat, pb.lng);
        let loser;
        if (apart < 0.3) loser = b.e - b.s > a.e - a.s ? a : b; // same spot twice: keep the longer
        else {
          const s0 = Math.max(a.s, b.s), e0 = Math.min(a.e, b.e);
          const da = off(a, s0, e0), db = off(b, s0, e0);
          if (da === null || db === null) continue; // no trail to tell them apart: show both
          loser = da <= db ? b : a;
        }
        loser.dup = true; n++;
        if (loser === a) break;
      }
    }
    return n;
  }
  function routeRaw(t0, t1) {
    const { pathStart, off, pts } = S.data.routes;
    const out = [];
    let lo = 0, hi = pathStart.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pathStart[m] < t0 - 3 * 3600000) lo = m + 1; else hi = m; }
    for (let i = lo; i < pathStart.length && pathStart[i] < t1; i++) {
      for (let k = off[i]; k < off[i + 1]; k++) { const t = pts[k * 3 + 2]; if (t >= t0 && t < t1) out.push([pts[k * 3], pts[k * 3 + 1], t]); }
    }
    return out.sort((a, b) => a[2] - b[2]);
  }
  function daysWithData() {
    if (S.dayCounts) return S.dayCounts;
    const m = new Map();
    for (const v of S.data.visits) { const d = localDay(v.s, v.o); m.set(d, (m.get(d) || 0) + 1); }
    return (S.dayCounts = m);
  }
  const periodAt = (list, d) => list.find((x) => d >= x.d0 && d <= x.d1);

  // ---------------- search ----------------
  function buildSearch() {
    const idx = [];
    S.data.places.forEach((pl, p) => {
      const g = gOf(p);
      idx.push(fold([placeName(p), g && g.formattedAddress, g && g.primaryTypeDisplayName && g.primaryTypeDisplayName.text, where(p), S.info[p].cc].join(' | ')));
    });
    S.searchIdx = idx;
  }
  function search(q) {
    if (!S.searchIdx) buildSearch();
    const terms = fold(q).split(/\s+/).filter(Boolean);
    if (!terms.length) return { places: [], towns: [], trips: [] };
    const hit = [];
    S.searchIdx.forEach((s, p) => { if (!S.mergedInto.has(p) && terms.every((t) => s.includes(t))) hit.push(p); });
    const st = S.A.stats;
    hit.sort((a, b) => st[b].ms - st[a].ms);
    const towns = new Map();
    for (const p of hit) {
      const i = S.info[p];
      const tk = fold(i.town + ' ' + i.region + ' ' + i.country);
      if (!terms.every((t) => tk.includes(t))) continue;
      const k = i.cc + '|' + i.region + '|' + i.town;
      const t = towns.get(k) || { k, i, places: [], n: 0, first: Infinity, last: 0 };
      t.places.push(p); t.n += st[p].n; t.first = Math.min(t.first, st[p].first); t.last = Math.max(t.last, st[p].last);
      towns.set(k, t);
    }
    const trips = S.A.trips.filter((t) => { const s = fold(periodTitle('trip', t) + ' ' + where(t.main) + ' ' + placeName(t.main)); return terms.every((x) => s.includes(x)); });
    return { places: hit, towns: [...towns.values()].sort((a, b) => b.n - a.n), trips };
  }

  // ---------------- life strip ----------------
  let ppd = 0; // pixels per day
  function drawStrip() {
    if (!S.data) return;
    const sc = $('#strip .scroll'), inner = $('#strip .inner');
    const [m0, m1] = M.extent();
    const d0 = Math.floor(Math.min(S.d0, m0) / 365.25) * 365.25 | 0, d1 = Math.max(S.d1, m1) + 10;
    S.stripD1 = d1;
    const W0 = sc.clientWidth || 800;
    if (!ppd) ppd = W0 / (d1 - d0);
    const W = Math.max(W0, (d1 - d0) * ppd);
    inner.style.width = W + 'px';
    const x = (d) => (d - d0) * ppd;
    const parts = [];
    const y0 = new Date(d0 * DAY).getUTCFullYear(), y1 = new Date(d1 * DAY).getUTCFullYear();
    for (let y = y0; y <= y1; y++) {
      const dy = Date.UTC(y, 0, 1) / DAY;
      const step = ppd * 365 < 22 ? 5 : ppd * 365 < 42 ? 2 : 1;
      if (dy >= d0) parts.push(`<div class="yr" style="left:${x(dy)}px"></div>`);
      // the year's label: click anywhere along the top of a year to pick it
      const ya = Math.max(dy, d0), yb = Math.min(Date.UTC(y + 1, 0, 1) / DAY, d1);
      // zoomed in far enough to name the months: the year label takes just its own width and each month gets a label you can click
      const showMonths = ppd * 30 > 60, YW = 46;
      const ylW = showMonths && dy >= d0 ? Math.min(YW, (yb - ya) * ppd) : (yb - ya) * ppd;
      const yOn = S.yearSel && S.yearSel[0] === dy && S.selKind !== 'month';
      if (yb > ya) parts.push(`<div class="ylab${yOn ? ' on' : ''}" data-go="year/${y}" title="Show ${y}: its homes, jobs and trips" style="left:${x(ya)}px;width:${ylW}px">${dy >= d0 && y % step === 0 ? (ppd * 365 < 42 ? "'" + String(y).slice(2) : y) : ''}</div>`);
      if (ppd * 30 > 34) for (let m = 1; m < 12; m++) { const dm = Date.UTC(y, m, 1) / DAY; if (dm > d0 && dm < d1) parts.push(`<div class="mo" style="left:${x(dm)}px"></div>`); }
      if (showMonths) for (let m = 0; m < 12; m++) {
        const a = Math.max(Date.UTC(y, m, 1) / DAY, d0), b2 = Math.min(Date.UTC(y, m + 1, 1) / DAY, d1);
        if (b2 <= a) continue;
        const off = m === 0 && dy >= d0 ? YW : 0, w = (b2 - a) * ppd - off;
        if (w < 14) continue;
        const key = y + '-' + String(m + 1).padStart(2, '0');
        const on = S.selKind === 'month' && S.yearSel && S.yearSel[0] === Date.UTC(y, m, 1) / DAY;
        parts.push(`<div class="molab${on ? ' on' : ''}" data-go="month/${key}" title="Show ${MONTHS[m]} ${y}: its trips, places and photos" style="left:${x(a) + off}px;width:${w}px">${MONTHS[m]}</div>`);
      }
    }
    const bar = (cls, kind, item, top, label) => {
      const l = x(item.d0), w = Math.max(3, (item.d1 - item.d0 + 1) * ppd);
      parts.push(`<div class="bar ${cls}" data-go="${kind}/${item.i}" data-d0="${item.d0}" data-d1="${item.d1}" style="left:${l}px;width:${w}px;top:${top}px" title="${esc(label)} · ${fmtDay(item.d0)} – ${fmtDay(item.d1)}">${w > 40 ? esc(label) : ''}</div>`);
    };
    S.A.homes.forEach((h) => bar('home', 'home', h, 18, periodTitle('home', h)));
    S.A.works.forEach((w) => bar(isSchool(w) ? 'work school' : 'work', 'work', w, 40, periodTitle('work', w)));
    S.A.trips.forEach((t) => { if (S.cats[t.cat]) bar(t.cat, 'trip', t, 62, periodTitle('trip', t)); });
    let max = 1;
    for (const n of S.visitMonths.values()) max = Math.max(max, n);
    for (const [m, n] of S.visitMonths) {
      const d = Math.round(m * 30.44);
      parts.push(`<div class="act" data-day="${d}" style="left:${x(d)}px;width:${Math.max(1, 30.44 * ppd - 1)}px;height:${Math.round((n / max) * 38)}px"></div>`);
    }
    // photos: their own graph in pink beside the visits, per month, or per day once zoomed in
    const items = X.P.items;
    if (items.length) {
      const byDay = ppd >= 2, buckets = new Map();
      for (const it of items) {
        if (it.hidden || it.approx === 'year') continue; // only a rough year from a folder name
        const d = Math.floor(it.t / DAY), dt = new Date(it.t);
        const k = byDay ? d : dt.getUTCFullYear() * 12 + dt.getUTCMonth();
        const b = buckets.get(k);
        if (b) { b.n++; if (d < b.first) b.first = d; } else buckets.set(k, { n: 1, first: d });
      }
      let pmax = 1;
      for (const b of buckets.values()) pmax = Math.max(pmax, b.n);
      for (const [k, b] of buckets) {
        const a = byDay ? k : Date.UTC(Math.floor(k / 12), k % 12, 1) / DAY, e = byDay ? k + 1 : Date.UTC(Math.floor(k / 12), k % 12 + 1, 1) / DAY;
        if (e < d0 || a > d1) continue;
        const w = (e - a) * ppd;
        const pw = byDay ? Math.max(1, w * 0.6) : Math.max(1, w * 0.45);
        parts.push(`<div class="pact" data-pd="${b.first}" style="left:${x(a) + (byDay ? (w - pw) / 2 : w - pw - 0.5)}px;width:${pw}px;height:${Math.max(2, Math.round(Math.sqrt(b.n / pmax) * 38))}px"></div>`);
      }
    }
    M.stripBars(parts, x, d0, d1);
    if (S.sel) parts.push(`<div class="selrange" style="left:${x(S.sel[0])}px;width:${Math.max(2, (S.sel[1] - S.sel[0] + 1) * ppd)}px"></div>`);
    inner.innerHTML = parts.join('');
    S.stripX = x; S.stripD0 = d0;
    // a year picked: its bars stay bright, the rest fade
    inner.classList.toggle('yrsel', !!S.yearSel);
    if (S.yearSel) inner.querySelectorAll('.bar').forEach((b) => { const a = +b.dataset.d0, e = +b.dataset.d1; b.classList.toggle('inyr', !(e < S.yearSel[0] || a > S.yearSel[1])); });
    // zoomed in far enough: faint line at each day, a stronger one at each Monday
    if (ppd >= 4) {
      const mon = ((((4 - d0) % 7) + 7) % 7) * ppd; // day 0 (1 Jan 1970) was a Thursday; Mondays are days where (d + 3) % 7 == 0
      inner.style.backgroundImage = `linear-gradient(to right, var(--dayline-wk) 1px, transparent 1px), linear-gradient(to right, var(--dayline) 1px, transparent 1px)`;
      inner.style.backgroundSize = `${7 * ppd}px 100%, ${ppd}px 100%`;
      inner.style.backgroundPosition = `${mon}px 14px, 0 14px`;
      inner.style.backgroundRepeat = 'repeat-x';
      inner.classList.add('days');
    } else { inner.style.backgroundImage = ''; inner.classList.remove('days'); }
  }
  function zoomStrip(f, cx) {
    const sc = $('#strip .scroll');
    const anchor = cx ?? sc.clientWidth / 2;
    const day = (sc.scrollLeft + anchor) / ppd;
    const minP = sc.clientWidth / ((S.stripD1 || S.d1 + 10) - S.stripD0);
    ppd = Math.min(40, Math.max(minP, ppd * f));
    drawStrip();
    sc.scrollLeft = day * ppd - anchor;
  }
  function revealInStrip(d0, d1) {
    const sc = $('#strip .scroll');
    if (!S.stripX) return;
    const a = S.stripX(d0), b = S.stripX(d1);
    if (a < sc.scrollLeft || b > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = (a + b) / 2 - sc.clientWidth / 2;
  }

  // ---------------- questions in the search box ----------------
  // "last visit to Bristol", "how many holidays in 2025", "nights away this year"… (read by MTAsk in ask.js).
  // Answered here from the timeline on this device; nothing is sent anywhere.
  const todayDay = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / DAY);
  const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many || one + 's'}`;
  function agoText(d) {
    const n = todayDay() - d;
    if (n <= 0) return 'today';
    if (n === 1) return 'yesterday';
    if (n < 45) return n + ' days ago';
    if (n < 600) return Math.round(n / 30.44) + ' months ago';
    const y = n / 365.25;
    return (y < 10 ? Math.round(y * 2) / 2 : Math.round(y)) + ' years ago';
  }
  const hoursText = (ms) => { const h = ms / 3600000; return h < 1 ? Math.round(ms / 60000) + ' min' : h < 48 ? (Math.round(h * 10) / 10).toLocaleString() + ' hours' : Math.round(h).toLocaleString() + ' hours'; };
  const tripDates = (t) => (t.d1 > t.d0 ? `${fmtDay(t.d0)} – ${fmtDay(t.d1)}` : fmtDay(t.d0));

  // the place a question names: a town, region or country (every place there), else places whose name or address match
  function askPlace(text) {
    const t = fold(text).trim();
    if (!t) return null;
    const live = (p) => !S.mergedInto.has(p) && S.A.stats[p] && S.A.stats[p].n;
    // "home" and "work": every home or workplace the app found (and the places right next to them)
    const hw = /^(my )?(home|house|flat|apartment)s?$/.test(t) ? ['home', S.A.homes] : /^(my )?(work|job|office|workplace)s?$/.test(t) ? ['work', S.A.works] : /^(school|uni|university|college)$/.test(t) ? ['school', S.A.works.filter(isSchool)] : null;
    if (hw && hw[1].length) {
      const locs = new Set(hw[1].map((x) => S.A.loc[x.p]));
      const ps = []; S.data.places.forEach((_, p) => { if (live(p) && locs.has(S.A.loc[p])) ps.push(p); });
      return { ps: new Set(ps), label: hw[0], at: true, sub: hw[1].length > 1 ? `${hw[1].length} ${hw[0] === 'home' ? 'homes' : 'places'}` : periodTitle(hw[0] === 'home' ? 'home' : 'work', hw[1][0]), go: (hw[0] === 'home' ? 'home/' : 'work/') + hw[1].at(-1).i };
    }
    const cn = (cc) => (window.GEO.countries[cc] || [cc]).map(fold);
    const alias = { uk: 'GB', 'united kingdom': 'GB', britain: 'GB', 'great britain': 'GB', england: 'GB', usa: 'US', us: 'US', america: 'US', 'united states': 'US', holland: 'NL' };
    for (const [kind, f] of [['town', (i) => fold(i.town) === t], ['region', (i) => fold(i.region) === t], ['country', (i) => i.cc && (cn(i.cc).includes(t) || alias[t] === i.cc)]]) {
      const ps = [];
      S.info.forEach((i, p) => { if (live(p) && f(i)) ps.push(p); });
      if (!ps.length) continue;
      // one town name in several places: keep the one you spent most time in
      const groups = new Map();
      for (const p of ps) { const i = S.info[p], k = kind === 'country' ? i.cc : kind === 'region' ? i.cc + '|' + i.region : i.cc + '|' + i.region + '|' + i.town; const g = groups.get(k) || { ps: [], ms: 0 }; g.ps.push(p); g.ms += S.A.stats[p].ms; groups.set(k, g); }
      const [k, g] = [...groups.entries()].sort((a, b) => b[1].ms - a[1].ms)[0];
      // a town's name only covers the places GeoNames puts nearest to it: add the rest of the town (within 6 km, same region)
      if (kind === 'town') {
        let la = 0, ln = 0, w = 0;
        for (const p of g.ps) { const x = S.data.places[p], m = S.A.stats[p].ms + 1; la += x.lat * m; ln += x.lng * m; w += m; }
        la /= w; ln /= w;
        const i0 = S.info[g.ps[0]], have = new Set(g.ps);
        S.data.places.forEach((x, p) => { if (!have.has(p) && live(p) && S.info[p].region === i0.region && S.info[p].cc === i0.cc && Math.abs(x.lat - la) < 0.06 && km(x.lat, x.lng, la, ln) <= 6) g.ps.push(p); });
      }
      const i = S.info[g.ps[0]];
      const label = kind === 'country' ? i.country : kind === 'region' ? i.region : i.town;
      const sub = kind === 'country' ? '' : kind === 'region' ? i.country : [i.region, i.country].filter(Boolean).join(', ');
      return { ps: new Set(g.ps), label, sub, flag: i.flag, go: kind === 'town' ? 'area/' + encodeURIComponent(k) : null };
    }
    // England wasn't a GeoNames country but people say it: a UK region beginning with the word is handled above as UK
    const hits = search(text).places.filter(live);
    if (!hits.length) return null;
    if (hits.length === 1) return { ps: new Set(hits), label: placeName(hits[0]), sub: where(hits[0]), go: 'place/' + hits[0] };
    return { ps: new Set(hits), label: `“${text}”`, sub: `${hits.length} places match`, go: 'search/' + text };
  }
  const inPeriod = (pr, d) => !pr || (d >= pr.d0 && d <= pr.d1);
  const spanOf = (v) => [localDay(v.s, v.o), localDay(v.e, v.o)];
  // the days you were somewhere in the set (and the visits), oldest first
  function daysAt(set, pr) {
    const days = new Map(), vs = [];
    for (const v of S.data.visits) {
      if (v.dup || !set.has(v.p)) continue;
      const [a, b] = spanOf(v);
      let hit = false;
      for (let d = a; d <= b; d++) if (inPeriod(pr, d)) { hit = true; const x = days.get(d) || { d, ms: 0, ps: new Map() }; x.ms += v.e - v.s; x.ps.set(v.p, (x.ps.get(v.p) || 0) + (v.e - v.s)); days.set(d, x); }
      if (hit) vs.push(v);
    }
    return { days: [...days.values()].sort((x, y) => x.d - y.d), vs };
  }
  const topOf = (x) => [...x.ps.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const dayRow = (x, extra) => rowHtml({ go: 'day/' + isoDay(x.d), t: fmtDayLong(x.d), s: esc(placeName(topOf(x)) + (x.ps.size > 1 ? ` + ${x.ps.size - 1} more` : '')) + (extra ? ' · ' + extra : ''), r: agoText(x.d) });
  const tripRow = (t) => rowHtml({ go: 'trip/' + t.i, dot: color[t.cat], t: esc(periodTitle('trip', t)) + (t.flights ? ' ✈️' : ''), s: tripDates(t) + ' · ' + agoText(t.d0), r: t.nights ? t.nights + ' n' : 'day' });

  const TRIPCAT = {
    holiday: { one: 'holiday', many: 'holidays', test: (t) => t.nights >= 2, note: 'Holidays here are trips away from home of 2 nights or more, plus holidays you added yourself.' },
    abroad: { one: 'trip abroad', many: 'trips abroad', test: (t) => t.abroad, note: '' },
    overnight: { one: 'short trip away', many: 'short trips away', test: (t) => t.nights >= 1 && t.nights <= 3 && !t.abroad, note: 'Short trips are 1 to 3 nights away in your own country.' },
    day: { one: 'day trip', many: 'day trips', test: (t) => t.nights === 0 && !t.abroad, note: 'Day trips are days out with no night away.' },
    trip: { one: 'trip', many: 'trips', test: (t) => t.nights >= 1 || t.abroad, note: 'Counting trips with at least one night away (and every trip abroad); day trips are left out.' },
  };
  function tripsFor(a, pl) {
    const C = TRIPCAT[a.cat] || TRIPCAT.trip;
    const ts = S.A.trips.filter((t) => C.test(t) && inPeriod(a.period, t.d0) && (!pl || t.places.some((p) => pl.ps.has(p)) || pl.ps.has(t.main)));
    // holidays you added yourself that no found trip covers
    let mine = [];
    if (!pl && (a.cat === 'holiday' || a.cat === 'trip')) mine = M.list().filter((e) => e.kind === 'holiday' && inPeriod(a.period, e.d0) && !S.A.trips.some((t) => t.d1 >= e.d0 && t.d0 <= e.d1));
    return { C, ts, mine };
  }
  const outside = (pr) => pr && S.d1 != null && (pr.d1 < S.d0 || pr.d0 > S.d1) ? `<div class="small muted">Your timeline runs from ${fmtDay(S.d0)} to ${fmtDay(S.d1)}.</div>` : '';
  const yearChips = (counts, q) => {
    const ys = [...counts.entries()].sort((a, b) => a[0] - b[0]);
    if (ys.length < 2) return '';
    return `<div class="chips askyears">${ys.map(([y, n]) => `<span class="chip" data-go="search/${esc(q(y))}">${y}: ${n.toLocaleString()}</span>`).join('')}</div>`;
  };
  const card = (big, sub, more = '') => `<div class="answer"><div class="ans-big">${big}</div>${sub ? `<div class="ans-sub">${sub}</div>` : ''}${more}</div>`;
  const notFound = (text) => card(`I couldn't find “${esc(text)}” in your timeline`, `Questions work with town, region and country names${settings.key ? ', and the Google names and addresses of places looked up so far' : ''}. Try the town's name.`);

  // Returns { html, draw() } for a question, or null when q isn't one
  function answerQuestion(q) {
    const a = MTAsk.parse(q, todayDay());
    if (!a || !S.A) return null;
    const pr = a.period, prl = pr ? ' ' + esc(pr.label) : '';
    const tag = pr ? `<span class="pill" style="background:var(--accent)">${esc(pr.label.replace(/^(in|on) /, ''))}</span> ` : '';
    let h = '', draw = () => {};
    const pl = a.place ? askPlace(a.place) : null;
    const plName = pl ? esc(pl.label) + (pl.flag ? ' ' + pl.flag : '') : '';
    const inPl = pl ? (pl.at ? 'at ' : 'in ') + plName : '';
    const plLink = pl && pl.go ? `<div class="small"><button class="link" data-go="${esc(pl.go)}">All about ${esc(pl.label)} →</button></div>` : '';
    const dotsFor = (ps, c = '#e11d48') => { clearMap(); const ll = []; for (const p of ps) { dot(p, { r: Math.max(6, radiusFor(S.A.stats[p].ms) + 1), c, w: 2, op: 1 }); const x = S.data.places[p]; ll.push([x.lat, x.lng]); } fit(ll); };
    const tripsOnMap = (ts) => { clearMap(); const ll = []; for (const t of ts) { dot(t.main, { r: 8, c: color[t.cat], w: 2, op: 1, tip: esc(periodTitle('trip', t)) + ' · ' + tripDates(t) }); const x = S.data.places[t.main]; ll.push([x.lat, x.lng]); } fit(ll, 12); };

    if ((a.kind === 'last' || a.kind === 'first') && a.trip) {
      const { C, ts } = tripsFor(a, a.place ? pl : null);
      if (a.place && !pl) return { html: notFound(a.place), draw };
      const t = a.kind === 'last' ? ts.at(-1) : ts[0];
      const what = `${a.kind === 'last' ? 'Last' : 'First'} ${C.one}${pl ? ' to ' + plName : ''}`;
      if (!t) h = card(`No ${C.many}${pl ? ' to ' + plName : ''}${prl}`, C.note) + outside(pr);
      else {
        h = card(`${what}: ${esc(periodTitle('trip', t))}`, `${tripDates(t)} · ${t.nights ? plural(t.nights, 'night') : 'a day out'} · ${agoText(t.d0)}`, `<div class="list">${tripRow(t)}</div>`);
        const others = (a.kind === 'last' ? ts.slice(0, -1).reverse() : ts.slice(1)).slice(0, 8);
        if (others.length) h += `<h3>${a.kind === 'last' ? 'Before that' : 'After that'}</h3><div class="list">${others.map(tripRow).join('')}</div>`;
        draw = () => tripsOnMap([t]);
      }
    } else if (a.kind === 'last' || a.kind === 'first' || a.kind === 'count' || a.kind === 'time') {
      if (!pl) return { html: notFound(a.place), draw };
      const { days, vs } = daysAt(pl.ps, pr);
      if (!days.length) h = card(`${a.kind === 'count' && /^(have|did|was|were) /.test(fold(q)) ? 'No, ' : ''}no visits to ${plName}${prl}`, pr ? '' : esc(pl.sub)) + outside(pr) + plLink;
      else if (a.kind === 'last' || a.kind === 'first') {
        const x = a.kind === 'last' ? days.at(-1) : days[0];
        h = card(`${a.kind === 'last' ? 'Last' : 'First'} ${inPl}: ${fmtDayLong(x.d)}`, `${agoText(x.d)} · ${esc(placeName(topOf(x)))}${pr ? ' · looking only' + prl : ''}`, `<div class="list">${dayRow(x)}</div>`);
        const others = (a.kind === 'last' ? days.slice(0, -1).reverse() : days.slice(1)).slice(0, 10);
        if (others.length) h += `<h3>${a.kind === 'last' ? 'The times before' : 'The times after'}</h3><div class="list">${others.map((y) => dayRow(y)).join('')}</div>`;
        h += `<div class="small muted">${plural(days.length, 'day')} in ${plName} ${pr ? esc(pr.label) : 'in all'}.</div>` + plLink;
        draw = () => dotsFor([...x.ps.keys()]);
      } else if (a.kind === 'count') {
        const yes = /^(have|did|was|were) /.test(fold(q)) ? 'Yes: ' : '';
        const byYear = new Map(); for (const x of days) { const y = new Date(x.d * DAY).getUTCFullYear(); byYear.set(y, (byYear.get(y) || 0) + 1); }
        h = card(`${yes}${plural(days.length, 'day')} ${inPl}${prl}`, `${plural(vs.length, 'visit')} · first ${fmtDay(days[0].d)} · last ${fmtDay(days.at(-1).d)} (${agoText(days.at(-1).d)})`,
          pr ? '' : yearChips(byYear, (y) => `${q.replace(/\s*\?+\s*$/, '')} in ${y}`));
        h += `<h3>Days</h3><div class="list">${days.slice().reverse().slice(0, 60).map((y) => dayRow(y)).join('')}</div>` + (days.length > 60 ? `<div class="small muted">+ ${days.length - 60} earlier days</div>` : '') + plLink;
        draw = () => dotsFor([...new Set(vs.map((v) => v.p))]);
      } else {
        // time spent: visits cut to the period
        let ms = 0; const per = [];
        const t0 = pr ? pr.d0 * DAY : -Infinity, t1 = pr ? (pr.d1 + 1) * DAY : Infinity;
        for (const v of vs) { const o = v.o * 60000; const s = Math.max(v.s + o, t0), e = Math.min(v.e + o, t1); if (e > s) { ms += e - s; per.push({ p: v.p, s: s - o, e: e - o }); } }
        let nights = 0; for (const [d, p] of S.A.nightLoc) if (pl.ps.has(p) && inPeriod(pr, d)) nights++;
        const pt = placesTable(per, 15);
        h = card(`${hoursText(ms)} ${inPl}${prl}`, `${ms >= 48 * 3600000 ? `about ${(Math.round(ms / DAY * 10) / 10).toLocaleString()} days in all · ` : ''}on ${plural(days.length, 'day')}${nights ? ` · ${plural(nights, 'night')} slept there` : ''}`);
        h += `<h3>Where the time went</h3>` + pt.html + plLink;
        draw = () => dotsFor(pt.arr.map((x) => x.p));
      }
    } else if (a.kind === 'trips') {
      if (a.place && !pl) return { html: notFound(a.place), draw };
      const { C, ts, mine } = tripsFor(a, pl);
      const n = ts.length + mine.length, nights = ts.reduce((s, t) => s + t.nights, 0) + mine.reduce((s, e) => s + (e.d1 - e.d0), 0);
      const abroad = ts.filter((t) => t.abroad).length;
      const byYear = new Map(); for (const t of ts) { const y = new Date(t.d0 * DAY).getUTCFullYear(); byYear.set(y, (byYear.get(y) || 0) + 1); }
      h = card(`${plural(n, C.one, C.many)}${pl ? ' to ' + plName : ''}${prl}`, n ? [a.cat !== 'day' ? plural(nights, 'night') + ' away' : '', abroad && a.cat !== 'abroad' ? abroad + ' abroad' : ''].filter(Boolean).join(' · ') : '',
        (pr ? '' : yearChips(byYear, (y) => `${q.replace(/\s*\?+\s*$/, '')} in ${y}`)) + (C.note ? `<div class="small muted">${C.note}</div>` : ''));
      h += outside(pr);
      const rows = ts.map((t) => ({ d0: t.d0, html: tripRow(t) })).concat(mine.map((e) => ({ d0: e.d0, html: M.rowFor(e) }))).sort((x, y) => y.d0 - x.d0);
      if (rows.length) h += `<div class="list">${rows.slice(0, 80).map((r) => r.html).join('')}</div>` + (rows.length > 80 ? `<div class="small muted">+ ${rows.length - 80} more</div>` : '');
      draw = () => tripsOnMap(ts);
    } else if (a.kind === 'away') {
      // night by night: where you slept against where home was then
      const p0 = pr ? Math.max(pr.d0, S.d0) : S.d0, p1 = pr ? Math.min(pr.d1, S.d1, todayDay()) : S.d1;
      let away = 0, abroad = 0, none = 0;
      for (let d = p0; d <= p1; d++) {
        const p = S.A.nightLoc.get(d);
        if (p === undefined) { none++; continue; }
        const hm = periodAt(S.A.homes, d);
        if (!hm || S.A.loc[p] === S.A.loc[hm.p]) continue;
        away++;
        if (S.info[p].cc && S.info[hm.p].cc && S.info[p].cc !== S.info[hm.p].cc) abroad++;
      }
      const ts = S.A.trips.filter((t) => t.nights && t.d1 >= p0 && t.d0 <= p1 && (a.cat !== 'abroad' || t.abroad));
      const big = a.cat === 'abroad' ? `${plural(abroad, 'night')} abroad${prl}` : `${plural(away, 'night')} away from home${prl}`;
      h = card(big, [a.cat !== 'abroad' && abroad ? abroad + ' of them abroad' : '', ts.length ? `on ${plural(ts.length, 'trip')}` : '', p1 >= p0 ? `out of ${plural(p1 - p0 + 1, 'night')}` : ''].filter(Boolean).join(' · '),
        none ? `<div class="small muted">${plural(none, 'night')} in this time have no location history, so the real number may be higher.</div>` : '') + outside(pr);
      if (ts.length) h += `<div class="list">${ts.slice().reverse().slice(0, 80).map(tripRow).join('')}</div>`;
      draw = () => tripsOnMap(ts);
    } else if (a.kind === 'countries') {
      const by = new Map();
      for (const v of S.data.visits) {
        if (v.dup) continue;
        const d = localDay(v.s, v.o);
        if (!inPeriod(pr, d)) continue;
        const i = S.info[v.p]; if (!i.cc) continue;
        const c = by.get(i.cc) || { i, days: new Set(), first: d, last: d, p: v.p };
        c.days.add(d); c.last = Math.max(c.last, d); c.first = Math.min(c.first, d); by.set(i.cc, c);
      }
      const cs = [...by.values()].sort((x, y) => x.first - y.first);
      const home = S.A.homes.length ? S.info[S.A.homes.at(-1).p].cc : '';
      const others = cs.filter((c) => c.i.cc !== home).length;
      h = card(`${plural(cs.length, 'country', 'countries')}${prl}`, cs.length ? cs.map((c) => c.i.flag).join(' ') + (home && by.has(home) ? ` · ${plural(others, 'country', 'countries')} besides ${esc(by.get(home).i.country)}` : '') : '') + outside(pr);
      if (cs.length) h += `<div class="list">${cs.map((c) => rowHtml({ go: 'day/' + isoDay(c.first), t: `${c.i.flag} ${esc(c.i.country)}`, s: `first ${fmtDay(c.first)}${c.last > c.first ? ' · last ' + fmtDay(c.last) : ''}`, r: plural(c.days.size, 'day') })).join('')}</div>`;
      draw = () => dotsFor(cs.map((c) => c.p), '#ef5b2a');
    } else if (a.kind === 'top') {
      if (a.place && !pl) return { html: notFound(a.place), draw };
      const vs = S.data.visits.filter((v) => !v.dup && inPeriod(pr, localDay(v.s, v.o)) && (!pl || pl.ps.has(v.p)));
      const pt = placesTable(vs, 25);
      h = card(`Most visited places${pl ? ' in ' + plName : ''}${prl}`, vs.length ? `${plural(pt.arr.length, 'place')} · ${plural(vs.length, 'visit')}` : 'No visits') + outside(pr) + (vs.length ? pt.html : '');
      draw = () => dotsFor(pt.arr.slice(0, 25).map((x) => x.p));
    } else if (a.kind === 'longest' || a.kind === 'furthest') {
      const C = TRIPCAT[a.cat] || TRIPCAT.trip;
      const key = a.kind === 'longest' ? (t) => t.nights * 1000 + (t.d1 - t.d0) : (t) => t.maxKm || 0;
      const ts = S.A.trips.filter((t) => (a.cat === 'trip' ? true : C.test(t)) && inPeriod(pr, t.d0)).sort((x, y) => key(y) - key(x));
      const t = ts[0];
      const how = (x) => (a.kind === 'longest' ? (x.nights ? plural(x.nights, 'night') : 'a day out') : Math.round(x.maxKm || 0).toLocaleString() + ' km from home');
      if (!t) h = card(`No ${C.many}${prl}`, '') + outside(pr);
      else {
        h = card(`${a.kind === 'longest' ? 'Longest' : 'Furthest'} ${a.cat === 'trip' ? 'trip' : C.one}${prl}: ${esc(periodTitle('trip', t))}`, `${how(t)} · ${tripDates(t)}`);
        h += `<h3>Top ${Math.min(10, ts.length)}</h3><div class="list">${ts.slice(0, 10).map((x) => rowHtml({ go: 'trip/' + x.i, dot: color[x.cat], t: esc(periodTitle('trip', x)), s: tripDates(x), r: how(x) })).join('')}</div>`;
        draw = () => tripsOnMap(ts.slice(0, 10));
      }
    } else if (a.kind === 'where') {
      const vs = visitsInDays(pr.d0, pr.d1), pt = placesTable(vs, 10);
      const route = pr.d0 === pr.d1 ? 'day/' + isoDay(pr.d0) : 'dates/' + isoDay(pr.d0) + '/' + isoDay(pr.d1);
      const ts = S.A.trips.filter((t) => t.d1 >= pr.d0 && t.d0 <= pr.d1);
      const top = pt.arr[0];
      h = card(top ? `${esc(placeName(top.p))}` : 'No location history' + prl, top ? `${esc(where(top.p))}${pt.arr.length > 1 ? ` · and ${plural(pt.arr.length - 1, 'other place')}` : ''}` : '',
        `<div class="list"><div class="row datehit" data-go="${route}"><span class="dot" style="background:var(--accent)"></span><div class="main"><div class="t">📅 ${esc(pr.d0 === pr.d1 ? fmtDayLong(pr.d0) : fmtDay(pr.d0) + ' – ' + fmtDay(pr.d1))}</div><div class="s">Open ${pr.d0 === pr.d1 ? 'the day' : 'these days'} on the map</div></div><div class="r">→</div></div></div>`) + outside(pr);
      if (ts.length) h += `<h3>Trips</h3><div class="list">${ts.map(tripRow).join('')}</div>`;
      if (pt.arr.length > 1) h += `<h3>Places</h3>` + pt.html;
      draw = () => showVisitsOnMap(vs, true, 'hit');
    } else return null;
    return { html: tag + h, draw, a };
  }
  // example questions, filled in from the timeline (your most visited town that isn't home, the latest full year)
  function askExamples() {
    if (!S.A) return [];
    const homeTowns = new Set(S.A.homes.map((x) => S.info[x.p].town));
    const towns = new Map();
    S.A.trips.forEach((t) => { const tw = S.info[t.main].town; if (tw && !homeTowns.has(tw)) towns.set(tw, (towns.get(tw) || 0) + 1); });
    const town = [...towns.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0])[0] || (S.info[S.A.homes.at(-1)?.p] || {}).town || 'London';
    const far = S.A.trips.filter((t) => t.abroad).at(-1) || S.A.trips.filter((t) => t.nights >= 2).at(-1);
    const town2 = (far && (far.abroad ? S.info[far.main].country : S.info[far.main].town)) || town;
    const last = new Date(S.d1 * DAY), year = last.getUTCMonth() >= 10 ? last.getUTCFullYear() : last.getUTCFullYear() - 1;
    const thisYear = last.getUTCFullYear() === new Date().getFullYear() ? 'this year' : 'in ' + last.getUTCFullYear();
    return MTAsk.EXAMPLES.map((x) => x.replace('{town}', town).replace('{town2}', town2).replace('{year}', year).replace('{thisyear}', thisYear));
  }
  const askChips = () => `<div class="chips askex">${askExamples().map((x) => `<span class="chip" data-go="search/${esc(x)}">${esc(x)}</span>`).join('')}</div>`;
  // ---------------- views ----------------
  const side = () => $('#side');
  function rowHtml({ go, dot: c, t, s, r }) {
    return `<div class="row" data-go="${go}">${c ? `<span class="dot" style="background:${c}"></span>` : ''}<div class="main"><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ''}</div>${r ? `<div class="r">${r}</div>` : ''}</div>`;
  }
  const backBar = () => `<div class="crumbs"><button class="link" data-act="back">← Back</button><button class="link" data-go="">Overview</button></div>`;
  const editBtn = (key, cur) => `<button class="link edit" data-act="rename" data-key="${esc(key)}" data-cur="${esc(cur)}">rename</button>`;

  function gCardHtml(p) {
    const pl = S.data.places[p];
    if (!pl.id) return '';
    const mapsLink = `https://www.google.com/maps/search/?api=1&query=${pl.lat},${pl.lng}&query_place_id=${encodeURIComponent(pl.id)}`;
    const g = S.gc.get(pl.id);
    if (!settings.key) return `<div class="gcard"><div class="muted small">Add a Google API key in Settings to see this place's name, details and photos.</div><a href="${mapsLink}" target="_blank" rel="noopener">Open in Google Maps ↗</a></div>`;
    if (!g) return `<div class="gcard" data-gload="${p}"><div class="muted small">Looking up on Google…</div></div>`;
    if (g.notFound) return `<div class="gcard"><div class="muted small">Google no longer has details for this place ID.</div><a href="${mapsLink}" target="_blank" rel="noopener">Open location in Google Maps ↗</a> · <button class="link" data-act="grefresh" data-p="${p}">retry</button></div>`;
    const photos = PLACE_PHOTOS ? (g.photos || []).slice(0, 6) : [];
    return `<div class="gcard">
      <div class="name">${esc(g.displayName ? g.displayName.text : '')}</div>
      <div class="small muted">${esc(g.primaryTypeDisplayName ? g.primaryTypeDisplayName.text : '')}${g.rating ? ` · ★ ${g.rating} (${g.userRatingCount || 0})` : ''}${g.businessStatus && g.businessStatus !== 'OPERATIONAL' ? ' · ' + esc(g.businessStatus.replace(/_/g, ' ').toLowerCase()) : ''}</div>
      <div class="small">${esc(g.formattedAddress || '')}</div>
      ${g.editorialSummary ? `<div class="small" style="margin-top:4px">${esc(g.editorialSummary.text)}</div>` : ''}
      <div class="small" style="margin-top:4px"><a href="${esc(g.googleMapsUri || mapsLink)}" target="_blank" rel="noopener">Open in Google Maps ↗</a>${g.websiteUri ? ` · <a href="${esc(g.websiteUri)}" target="_blank" rel="noopener">Website ↗</a>` : ''} · <button class="link" data-act="grefresh" data-p="${p}">refresh</button></div>
      ${photos.length ? `<div class="photos">${photos.map((ph, i) => `<img data-photo="${p}:${i}" alt="">`).join('')}</div><div class="attr">Photos: ${[...new Set(photos.flatMap((ph) => (ph.authorAttributions || []).map((a) => `<a href="${esc(a.uri)}" target="_blank" rel="noopener">${esc(a.displayName)}</a>`)))].slice(0, 6).join(', ')} via Google</div>` : ''}
    </div>`;
  }
  function hydrateG(root) {
    root.querySelectorAll('[data-gload]').forEach(async (el) => {
      const p = +el.dataset.gload;
      try { await G.details(S.data.places[p].id); S.searchIdx = null; el.outerHTML = gCardHtml(p); hydrateG(root); }
      catch (e) {
        el.innerHTML = e.quota
          ? `<div class="small muted">Google's daily lookup limit for your key has been reached, so this place will be named automatically after the limit resets. You can raise the limit in Google Cloud Console.</div>`
          : `<div class="small" style="color:#b91c1c">Google lookup failed: ${esc(e.message)}</div>`;
      }
    });
    root.querySelectorAll('img[data-photo]').forEach(async (img) => {
      const [p, i] = img.dataset.photo.split(':').map(Number);
      const id = S.data.places[p].id;
      const ph = S.gc.get(id).photos[i];
      try {
        img.src = await G.photoUrl(id, ph, 400); img.dataset.big = ph.name; img.dataset.pid = id;
        img.onerror = async () => { // cached photo links can expire: fetch a fresh one once
          img.onerror = () => img.remove();
          delete S.gc.get(id).photoUris[ph.name + '@400'];
          try { img.src = await G.photoUrl(id, ph, 400); } catch { img.remove(); }
        };
      } catch { img.remove(); }
    });
  }

  function clearKeepMap() {
    S.keepCam = { c: map.getCenter(), z: map.getZoom() };
    X.stopReplay();
    const lb = document.getElementById('lightbox'); if (lb) lb.remove();
    if (location.hash === '#/' || location.hash === '' || location.hash === '#') render(); else go('');
  }
  function viewOverview() {
    const A = S.A, D = S.data;
    const countries = new Set(S.info.map((i) => i.cc).filter(Boolean));
    let h = `<div class="view"><h2>Your timeline</h2><div class="sub">${fmtDay(S.d0)} – ${fmtDay(S.d1)}</div>
      <div class="kpis"><div class="kpi"><b>${D.visits.length.toLocaleString()}</b><span>visits</span></div><div class="kpi"><b>${D.places.length.toLocaleString()}</b><span>places</span></div><div class="kpi"><b>${countries.size}</b><span>countries</span></div>
      <div class="kpi"><b>${A.homes.length}</b><span>homes</span></div><div class="kpi"><b>${A.works.length}</b><span>workplaces</span></div><div class="kpi"><b>${A.trips.filter((t) => t.nights > 0).length}</b><span>trips with nights away</span></div></div>
      <button class="link" data-go="stats">Miles, flights and countries by year and by home →</button>${Sv.overviewLink()}`;
    h += X.onThisDayHtml();
    h += M.overviewHtml();
    const withManual = (rows, kinds) => rows.concat(M.ofKind(...kinds).map((e) => ({ d0: e.d0, html: M.rowFor(e) }))).sort((a, b) => b.d0 - a.d0).map((r) => r.html).join('');
    h += `<h3>Where you lived</h3><div class="list">` + withManual(A.homes.map((x) => ({ d0: x.d0, html: rowHtml({ go: 'home/' + x.i, dot: color.home, t: esc(periodTitle('home', x)), s: `${fmtMonth(x.d0)} – ${fmtMonth(x.d1)} · ${fmtSpan(x.d0, x.d1)}`, r: '' }) })), ['home']) + `</div>`;
    const studied = M.ofKind('school').length || A.works.some(isSchool);
    h += `<h3>Where you worked${studied ? ' and studied' : ''}</h3><div class="list">` + (A.works.length || M.ofKind('work', 'school').length ? withManual(A.works.map((x) => ({ d0: x.d0, html: rowHtml({ go: 'work/' + x.i, dot: isSchool(x) ? color.school : color.work, t: esc(periodTitle('work', x)), s: `${fmtMonth(x.d0)} – ${fmtMonth(x.d1)} · ${fmtSpan(x.d0, x.d1)}`, r: '' }) })), ['work', 'school']) : '<div class="muted small">No regular workplace found.</div>') + `</div>`;
    const life = M.ofKind('life');
    if (life.length) h += `<h3>Life events</h3><div class="list">${life.slice().sort((a, b) => b.d0 - a.d0).map(M.rowFor).join('')}</div>`;
    h += `<h3>Trips &amp; holidays</h3><div class="chips">${Object.entries(CAT).map(([k, [n, c]]) => `<span class="chip ${S.cats[k] ? 'on' : ''}" data-cat="${k}"><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${c};margin-right:5px"></span>${n}</span>`).join('')}</div>`;
    const byYear = new Map();
    for (const t of A.trips) { if (!S.cats[t.cat]) continue; const y = new Date(t.d0 * DAY).getUTCFullYear(); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(t); }
    for (const e of M.ofKind('holiday', 'event')) { const y = new Date(e.d0 * DAY).getUTCFullYear(); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push({ d0: e.d0, manual: e }); }
    const years = [...byYear.keys()].sort((a, b) => b - a);
    years.forEach((y, yi) => {
      h += `<details class="year" ${yi < 2 ? 'open' : ''}><summary>${y} <span class="muted small">· ${byYear.get(y).length}</span></summary><div class="list">` +
        byYear.get(y).sort((a, b) => b.d0 - a.d0).map((t) => t.manual ? M.rowFor(t.manual) : rowHtml({ go: 'trip/' + t.i, dot: color[t.cat], t: esc(periodTitle('trip', t)) + (t.flights ? ' ✈️' : ''), s: `${fmtDay(t.d0)}${t.d1 > t.d0 ? ' – ' + fmtDay(t.d1) : ''}${t.regular && !t.abroad ? ' · regular destination' : ''}`, r: t.nights ? t.nights + (t.nights === 1 ? ' night' : ' nights') : 'day' })).join('') + `</div></details>`;
    });
    if (!years.length) h += `<div class="muted small">No trips match the filters.</div>`;
    h += `</div>`;
    side().innerHTML = h;
    // map: homes, works, trip destinations
    clearMap();
    const ll = [];
    for (const t of A.trips) if (S.cats[t.cat]) { const c = S.names['t:' + (t.k ?? t.d0)]; dot(t.main, { c: color[t.cat], r: 5, tip: periodTitle('trip', t), tag: 1, label: c || (isNamed(t.main) ? placeName(t.main) : S.info[t.main].town), own: !!c || isNamed(t.main) }); }
    for (const x of A.works) { const [lb, own] = periodTag('work', x); dot(x.p, { c: color.work, r: 8, tip: periodTitle('work', x), label: lb, own }); }
    for (const x of A.homes) { const pl = D.places[x.p]; ll.push([pl.lat, pl.lng]); const [lb, own] = periodTag('home', x); dot(x.p, { c: color.home, r: 9, tip: periodTitle('home', x), label: lb, own }); }
    for (const e of M.list()) if (e.lat != null) { L.circleMarker([e.lat, e.lng], { radius: 7, color: '#fff', weight: 2, dashArray: '2 2', fillColor: M.KINDS[e.kind][1], fillOpacity: 0.85 }).bindTooltip('✎ ' + esc(e.title)).on('click', () => go('manual/' + e.id)).addTo(layer); addTagAt('m:' + e.id, e.lat, e.lng, (e.kind === 'life' ? M.icon(e) : '✎') + ' ' + e.title, 'manual/' + e.id); }
    for (const t of A.trips) if (S.cats[t.cat]) { const pl = D.places[t.main]; ll.push([pl.lat, pl.lng]); }
    fit(ll, 8);
    S.sel = null;
    everOn = true; everKey = ''; drawEver();
  }

  function placesTable(vs, limit = 25) {
    const agg = new Map();
    for (const v of vs) { const a = agg.get(v.p) || { p: v.p, n: 0, ms: 0 }; a.n++; a.ms += v.e - v.s; agg.set(v.p, a); }
    const arr = [...agg.values()].sort((a, b) => b.ms - a.ms);
    return { arr, html: `<div class="list">` + arr.slice(0, limit).map((a) => rowHtml({ go: 'place/' + a.p, t: esc(placeName(a.p)), s: esc(where(a.p)), r: `${a.n}× · ${fmtDur(a.ms)}` })).join('') + `</div>` + (arr.length > limit ? `<div class="small muted">+ ${arr.length - limit} more places</div>` : '') };
  }
  function showVisitsOnMap(vs, fitIt = true, c) {
    clearMap();
    const agg = new Map();
    for (const v of vs) agg.set(v.p, (agg.get(v.p) || 0) + (v.e - v.s));
    const ll = [];
    for (const [p, ms] of agg) { dot(p, c === 'hit' ? { r: Math.max(6, radiusFor(ms) + 1), c: '#e11d48', w: 2, op: 1, tip: fmtDur(ms) } : { r: radiusFor(ms), c: c || color.other, tip: fmtDur(ms) }); const pl = S.data.places[p]; ll.push([pl.lat, pl.lng]); }
    if (fitIt) fit(ll);
  }

  function viewPeriod(kind, i) {
    const list = kind === 'home' ? S.A.homes : kind === 'work' ? S.A.works : S.A.trips;
    const x = list[i];
    if (!x) return viewOverview();
    const p = kind === 'trip' ? x.main : x.p;
    const vs = visitsInDays(x.d0, x.d1);
    let h = `<div class="view">${backBar()}`;
    const pill = kind === 'home' ? ['Home', color.home] : kind === 'work' ? (isSchool(x) ? ['School / study', color.school] : ['Work', color.work]) : [CAT[x.cat][0], color[x.cat]];
    h += `<span class="pill" style="background:${pill[1]}">${pill[0]}</span><h2>${esc(periodTitle(kind, x))}${editBtn(kind[0] + ':' + (x.k ?? x.d0), periodTitle(kind, x))}</h2>`;
    h += `<div class="sub">${fmtDayLong(x.d0)} – ${fmtDayLong(x.d1)} · ${fmtSpan(x.d0, x.d1)}${x.edited ? ' <span class="muted small">(dates changed by you)</span>' : ''}<br>${esc(where(p))}</div>`;
    h += `<details class="pdates"${x.edited ? ' open' : ''}><summary>✎ Change dates</summary><div class="small muted">Found from your location history as ${fmtDay(x.fd0)} – ${fmtDay(x.fd1)}. ${kind === 'trip' ? 'Set the real first and last days of the trip if they were missed or run on.' : 'Set the real dates if you moved in, started or left at another time.'}</div><div class="pdrow"><label>From <input type="date" id="pd0" value="${isoDay(x.d0)}"></label><label>To <input type="date" id="pd1" value="${isoDay(x.d1)}"></label><button class="primary" data-act="pd-save" data-key="${kind[0]}:${x.k}">Save dates</button>${x.edited ? `<button data-act="pd-reset" data-key="${kind[0]}:${x.k}">Back to found dates</button>` : ''}<span id="pdmsg" class="small"></span></div></details>`;
    if (kind === 'home') {
      h += `<div class="kpis"><div class="kpi"><b>${x.nights}</b><span>nights here</span></div><div class="kpi"><b>${S.A.trips.filter((t) => t.d0 >= x.d0 && t.d0 <= x.d1 && t.nights).length}</b><span>trips away</span></div><div class="kpi"><b>${new Set(vs.map((v) => v.p)).size}</b><span>places visited</span></div></div>`;
      h += X.statsKpis(X.statsFor(x.d0, x.d1));
      h += `<button data-go="place/${p}">The house: ${esc(placeName(p))}</button>`;
      h += gCardHtml(p);
      const ws = S.A.works.filter((w) => w.d1 >= x.d0 && w.d0 <= x.d1);
      if (ws.length) h += `<h3>Working or studying at</h3><div class="list">${ws.map((w) => rowHtml({ go: 'work/' + w.i, dot: isSchool(w) ? color.school : color.work, t: esc(periodTitle('work', w)), s: `${fmtMonth(w.d0)} – ${fmtMonth(w.d1)}` })).join('')}</div>`;
      const ts = S.A.trips.filter((t) => t.d0 >= x.d0 && t.d0 <= x.d1 && t.nights > 0);
      if (ts.length) h += `<h3>Trips while living here</h3><div class="list">${ts.slice().reverse().map((t) => rowHtml({ go: 'trip/' + t.i, dot: color[t.cat], t: esc(periodTitle('trip', t)), s: fmtDay(t.d0), r: t.nights + ' n' })).join('')}</div>`;
      h += `<h3>Most visited places in this period</h3>` + placesTable(vs, 20).html;
    } else if (kind === 'work') {
      const days = new Set(vs.filter((v) => S.A.loc[v.p] === x.loc).map((v) => localDay(v.s, v.o)));
      h += `<div class="kpis"><div class="kpi"><b>${days.size}</b><span>days here</span></div><div class="kpi"><b>${x.hours.toLocaleString()}</b><span>weekday hours</span></div><div class="kpi"><b>${fmtSpan(x.d0, x.d1)}</b><span>span</span></div></div>`;
      h += `<div style="display:flex;gap:8px;flex-wrap:wrap"><button data-go="place/${p}">All visits to this place</button><button data-act="ws-toggle" data-d0="${x.k ?? x.d0}" title="Changes how this period is labelled and coloured">${isSchool(x) ? '💼 This was work, not study' : '🎓 This was school or study'}</button></div>`;
      h += gCardHtml(p);
    } else {
      h += `<div class="kpis"><div class="kpi"><b>${x.nights}</b><span>nights away</span></div><div class="kpi"><b>${Math.round(x.maxKm / 1.609344).toLocaleString()} mi</b><span>from home</span></div><div class="kpi"><b>${x.flights}</b><span>flights</span></div></div>`;
      h += `<div class="tripnav"><button data-act="day" data-d="${x.d0 - 1}" title="The day before this trip (←)">◀ ${fmtDay(x.d0 - 1)}</button><button data-act="replay" data-t0="${x.d0 * DAY - 6 * 3600000}" data-t1="${(x.d1 + 1) * DAY + 6 * 3600000}" data-sec="120">▶ Replay this trip</button><button data-act="day" data-d="${x.d1 + 1}" title="The day after this trip (→)">${fmtDay(x.d1 + 1)} ▶</button></div>`;
      h += gCardHtml(p);
      h += `<h3>Day by day</h3><div class="list">`;
      const edgeRow = (d, what) => { const np = X.photosInDay(d).length; return `<div class="row edgeday" data-go="day/${isoDay(d)}"><div class="main"><div class="t">${fmtDayLong(d)}</div><div class="s">${what}</div></div><div class="r">${np ? `📷 ${np}` : ''}</div></div>`; };
      h += edgeRow(x.d0 - 1, 'Day before the trip');
      for (let d = x.d0; d <= x.d1; d++) {
        const dv = visitsInDays(d, d).filter((v) => localDay(v.s, v.o) === d);
        const top = placesTable(dv, 0).arr.filter((a) => x.places.includes(a.p)).slice(0, 3).map((a) => placeName(a.p));
        const np = X.photosInDay(d).length;
        h += rowHtml({ go: 'day/' + isoDay(d), t: fmtDayLong(d), s: esc(top.join(' · ') || '—'), r: np ? `📷 ${np}` : '' });
      }
      h += edgeRow(x.d1 + 1, 'Day after the trip');
      h += `</div>`;
      h += X.galleryHtml(X.photosBetween(x.d0 * DAY, (x.d1 + 1) * DAY), 'Photos from this trip');
      h += `<h3>Places on this trip</h3>` + placesTable(vs.filter((v) => x.places.includes(v.p)), 30).html;
    }
    h += `</div>`;
    side().innerHTML = h;
    hydrateG(side());
    if (kind === 'trip') {
      showVisitsOnMap(vs.filter((v) => x.places.includes(v.p)), true, color[x.cat]);
      const r = routeInRange(x.d0 * DAY - 12 * 3600000, (x.d1 + 1) * DAY + 12 * 3600000);
      if (r.length) gradientLine(r, 4);
      for (const mm of S.data.moves) if (mm.m === 'FLYING' && !mm.bad && mm.a && mm.b && localDay(mm.s, mm.o) >= x.d0 - 1 && localDay(mm.s, mm.o) <= x.d1 + 1) L.polyline([mm.a, mm.b], { color: color.abroad, weight: 2, dashArray: '4 6', opacity: 0.9 }).addTo(layer);
    } else if (kind === 'home' && homesList().length > 1) {
      showVisitsOnMap(vs, false);
      homesChain('h' + i); // all homes stay linked on the map; zoom in on this one
      const pl = S.data.places[p];
      map.stop(); viewAt([pl.lat, pl.lng], 13);
    } else {
      showVisitsOnMap(vs, false);
      const pl = S.data.places[p];
      dot(p, { r: 11, c: color[kind] });
      map.stop(); viewAt([pl.lat, pl.lng], 13);
    }
    S.sel = [x.d0, x.d1];
    revealInStrip(x.d0, x.d1);
  }

  function viewPlace(p) {
    const pl = S.data.places[p];
    if (!pl) return viewOverview();
    if (S.mergedInto.has(p)) return location.replace('#/place/' + S.mergedInto.get(p));
    const st = S.A.stats[p];
    const vs = S.data.visits.filter((v) => v.p === p && !v.dup);
    let h = `<div class="view">${backBar()}<h2>${esc(placeName(p))}${editBtn('p:' + (pl.id || p), placeName(p))}</h2><div class="sub">${esc(where(p))}</div>`;
    h += `<div class="kpis"><div class="kpi"><b>${st.n}</b><span>visits</span></div><div class="kpi"><b>${fmtDur(st.ms)}</b><span>total time</span></div><div class="kpi"><b>${st.nights}</b><span>nights</span></div></div>`;
    h += `<div class="small muted">First visit ${fmtDay(localDay(st.first, 0))} · last visit ${fmtDay(localDay(st.last, 0))}</div>`;
    h += Sv.placeNote(p);
    h += gCardHtml(p);
    // merged places: undo, and nearby places that may be the same one
    const merged = [...S.mergedInto].filter(([, t]) => t === p).map(([i]) => i);
    if (merged.length) h += `<div class="note small">Combined with ${merged.map((i) => `<b>${esc(placeName(i))}</b> (${Math.round(km(pl.lat, pl.lng, S.data.places[i].lat, S.data.places[i].lng) * 1000)} m away) <button class="link" data-act="unmerge" data-p="${i}">undo</button>`).join(', ')}. Its visits are counted here.</div>`;
    const near = nearbyPlaces(p);
    const likely = near.filter((n) => n.d < 0.08);
    h += `<details class="merge" ${likely.length ? 'open' : ''}><summary>${likely.length ? `⚠ ${likely.length === 1 ? 'A place' : likely.length + ' places'} within 80 m may be the same as this one` : `Same place as one nearby? <span class="muted small">(${near.length} within 300 m)</span>`}</summary>` +
      (near.length ? `<div class="small muted">Combine a duplicate into this place: its visits move here and this place's name is kept. You can undo it.</div>${likely.length > 1 ? `<button data-act="merge" data-from="${likely.map((n) => n.i).join(',')}" data-into="${p}" style="margin:6px 0">Combine all ${likely.length} within 80 m</button>` : ''}<div class="list">` + near.slice(0, 15).map((n) => `<div class="row mrow" data-go="place/${n.i}"><span class="dot" style="background:${n.d < 0.08 ? '#f59e0b' : color.other}"></span><div class="main"><div class="t">${esc(placeName(n.i))}</div><div class="s">${Math.round(n.d * 1000)} m away · ${S.A.stats[n.i].n} visit${S.A.stats[n.i].n === 1 ? '' : 's'} · last ${fmtDay(localDay(S.A.stats[n.i].last, 0))}</div></div><div class="r"><button data-act="merge" data-from="${n.i}" data-into="${p}">Same place → combine</button></div></div>`).join('') + `</div>` : `<div class="small muted">No other places with visits within 300 m.</div>`) + `</details>`;
    h += X.galleryHtml(X.photosAtPlace(p), 'Your photos here');
    h += `<h3>Visits</h3>`;
    // One row per day (most recent first), grouped by year; click a day to see everything you did that day
    const byDay = new Map();
    for (const v of vs) {
      const d = localDay(v.s, v.o);
      let r = byDay.get(d);
      if (!r) byDay.set(d, (r = { d, n: 0, ms: 0, s: v.s, e: v.e, o: v.o }));
      r.n++; r.ms += v.e - v.s; r.e = Math.max(r.e, v.e);
    }
    const byYear = new Map();
    for (const r of byDay.values()) { const y = new Date(r.d * DAY).getUTCFullYear(); if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(r); }
    [...byYear.keys()].sort((a, b) => b - a).forEach((y, yi) => {
      const list = byYear.get(y).sort((a, b) => b.d - a.d);
      const nv = list.reduce((a, r) => a + r.n, 0);
      h += `<details class="year" ${yi === 0 ? 'open' : ''}><summary>${y} <span class="muted small">· ${list.length} day${list.length === 1 ? '' : 's'}${nv !== list.length ? `, ${nv} visits` : ''}</span></summary><div class="list">` +
        list.slice(0, 400).map((r) => rowHtml({ go: 'day/' + isoDay(r.d), t: fmtDayLong(r.d), s: (r.n > 1 ? `${r.n} visits · ` : '') + `${fmtTime(r.s, r.o)}–${fmtTime(r.e, r.o)}` + (localDay(r.e, r.o) > r.d ? ` (+${localDay(r.e, r.o) - r.d} day${localDay(r.e, r.o) - r.d > 1 ? 's' : ''})` : ''), r: fmtDur(r.ms) })).join('') +
        (list.length > 400 ? `<div class="small muted">+ ${list.length - 400} more days</div>` : '') + `</div></details>`;
    });
    h += `</div>`;
    side().innerHTML = h;
    hydrateG(side());
    clearMap();
    for (const n of near.slice(0, 15)) { const q = S.data.places[n.i]; L.circleMarker([q.lat, q.lng], { radius: 6, color: '#fff', weight: 2, fillColor: n.d < 0.08 ? '#f59e0b' : '#94a3b8', fillOpacity: 0.95 }).bindTooltip(`${esc(placeName(n.i))} · ${Math.round(n.d * 1000)} m`).on('click', () => go('place/' + n.i)).addTo(layer); }
    dot(p, { r: 10, c: color.other });
    map.stop(); viewAt([pl.lat, pl.lng], 17);
    S.sel = vs.length ? [localDay(vs[0].s, vs[0].o), localDay(vs.at(-1).e, vs.at(-1).o)] : null;
  }

  function viewArea(key) {
    const [cc, region, town] = key.split('|');
    const ps = S.data.places.map((_, p) => p).filter((p) => S.info[p].cc === cc && S.info[p].region === region && S.info[p].town === town);
    const set = new Set(ps);
    const vs = S.data.visits.filter((v) => set.has(v.p));
    const days = [...new Set(vs.map((v) => localDay(v.s, v.o)))].sort((a, b) => b - a);
    let h = `<div class="view">${backBar()}<h2>${esc(town)}</h2><div class="sub">${esc([region, (window.GEO.countries[cc] || [cc])[0]].filter(Boolean).join(', '))}</div>`;
    h += `<div class="kpis"><div class="kpi"><b>${days.length}</b><span>days here</span></div><div class="kpi"><b>${vs.length}</b><span>visits</span></div><div class="kpi"><b>${ps.length}</b><span>places</span></div></div>`;
    h += `<h3>Places</h3>` + placesTable(vs, 30).html;
    h += `<h3>Days you were here</h3><div class="list">` + days.slice(0, 300).map((d) => rowHtml({ go: 'day/' + isoDay(d), t: fmtDayLong(d) })).join('') + `</div>` + (days.length > 300 ? `<div class="small muted">+ ${days.length - 300} earlier days</div>` : '') + `</div>`;
    side().innerHTML = h;
    showVisitsOnMap(vs, true, 'hit');
    S.sel = null;
  }

  const dateRoute = (dq) => (dq.single ? 'day/' + isoDay(dq.d0) : 'dates/' + isoDay(dq.d0) + '/' + isoDay(dq.d1));
  const spanText = (d0, d1) => (d0 === d1 ? fmtDayLong(d0) : `${fmtDayLong(d0)} – ${fmtDayLong(d1)}`);
  function viewSearch(q) {
    const ans = answerQuestion(q);
    const qb = $('#q'); if (qb && document.activeElement !== qb && qb.value.trim() !== q) qb.value = q; // a tapped example shows in the box
    if (ans) {
      side().innerHTML = `<div class="view askview">${backBar()}<h2>“${esc(q)}”</h2>${ans.html}<div class="small muted askfoot">Worked out on this device from your timeline. <button class="link" data-act="ask-help">More questions you can ask</button></div></div>`;
      clearMap(); ans.draw();
      S.sel = null;
      return;
    }
    const r = search(q);
    let h = `<div class="view">${backBar()}<h2>“${esc(q)}”</h2>`;
    const dq = MTDateQuery.parse(q);
    if (dq) h += `<div class="list"><div class="row datehit" data-go="${dateRoute(dq)}"><span class="dot" style="background:var(--accent)"></span><div class="main"><div class="t">📅 ${esc(spanText(dq.d0, dq.d1))}</div><div class="s">${dq.single ? 'Open this day' : `See this period · ${fmtSpan(dq.d0, dq.d1)}`} (or press Enter)</div></div><div class="r">→</div></div></div>`;
    const mh = M.searchHtml(q) + Sv.searchHtml(q);
    h += mh;
    if (!dq && !r.places.length && !r.trips.length && !mh) h += `<div class="muted">Nothing found. Search works on town, region and country names${settings.key ? ', and on Google names and addresses of places looked up so far' : '. Add a Google key in Settings to also search place names and addresses'}.</div><h3>Or ask a question</h3>${askChips()}`;
    if (r.towns.length) h += `<h3>Towns &amp; areas</h3><div class="list">` + r.towns.slice(0, 15).map((t) => rowHtml({ go: 'area/' + encodeURIComponent(t.k), t: esc(t.i.town) + ' ' + t.i.flag, s: esc([t.i.region, t.i.country].filter(Boolean).join(', ')), r: `${t.n} visits<br>${new Date(t.first).getUTCFullYear()}–${new Date(t.last).getUTCFullYear()}` })).join('') + `</div>`;
    if (r.trips.length) h += `<h3>Trips</h3><div class="list">` + r.trips.slice().reverse().slice(0, 40).map((t) => rowHtml({ go: 'trip/' + t.i, dot: color[t.cat], t: esc(periodTitle('trip', t)), s: fmtDay(t.d0), r: t.nights ? t.nights + ' n' : 'day' })).join('') + `</div>`;
    if (r.places.length) h += `<h3>Places</h3><div class="list">` + r.places.slice(0, 100).map((p) => rowHtml({ go: 'place/' + p, t: esc(placeName(p)), s: esc(where(p)), r: `${S.A.stats[p].n} visits` })).join('') + `</div>`;
    h += `</div>`;
    side().innerHTML = h;
    clearMap();
    const ll = [];
    for (const p of r.places.slice(0, 2000)) { dot(p, { r: Math.max(6, radiusFor(S.A.stats[p].ms) + 1), c: '#e11d48', w: 2, op: 1 }); const pl = S.data.places[p]; ll.push([pl.lat, pl.lng]); }
    fit(ll);
    S.sel = null;
  }

  // A date range typed in the search box: what was going on, where you went, and the photos
  function viewDates(d0, d1, compact) { // compact (a month): just its trips and photos
    if (!isFinite(d0) || !isFinite(d1)) return viewOverview();
    if (d1 < d0) [d0, d1] = [d1, d0];
    const vs = visitsInDays(d0, d1), dc = daysWithData();
    let tracked = 0; for (let d = d0; d <= d1; d++) if (dc.get(d)) tracked++;
    const photos = X.photosBetween(d0 * DAY, (d1 + 1) * DAY);
    const over = (x) => x.d1 >= d0 && x.d0 <= d1;
    let h = `<div class="view">${backBar()}<span class="pill" style="background:var(--accent)">📅 Dates</span><h2>${esc(spanText(d0, d1))}</h2><div class="sub">${fmtSpan(d0, d1)}</div>`;
    h += `<div class="kpis"><div class="kpi"><b>${tracked.toLocaleString()}</b><span>days with location history</span></div><div class="kpi"><b>${new Set(vs.map((v) => v.p)).size.toLocaleString()}</b><span>places</span></div><div class="kpi"><b>${photos.length.toLocaleString()}</b><span>photos</span></div></div>`;
    if (d1 - d0 <= 21 && tracked) h += `<div class="tripnav"><button data-act="replay" data-t0="${d0 * DAY - 6 * 3600000}" data-t1="${(d1 + 1) * DAY + 6 * 3600000}" data-sec="120">▶ Replay these days</button></div>`;
    const ctx = [];
    if (!compact) for (const x of S.A.homes.filter(over)) ctx.push({ d0: x.d0, html: rowHtml({ go: 'home/' + x.i, dot: color.home, t: esc(periodTitle('home', x)), s: `Home · ${fmtMonth(x.d0)} – ${fmtMonth(x.d1)}` }) });
    if (!compact) for (const x of S.A.works.filter(over)) ctx.push({ d0: x.d0, html: rowHtml({ go: 'work/' + x.i, dot: isSchool(x) ? color.school : color.work, t: esc(periodTitle('work', x)), s: `${isSchool(x) ? 'School / study' : 'Work'} · ${fmtMonth(x.d0)} – ${fmtMonth(x.d1)}` }) });
    for (const t of S.A.trips.filter(over)) ctx.push({ d0: t.d0, html: rowHtml({ go: 'trip/' + t.i, dot: color[t.cat], t: esc(periodTitle('trip', t)) + (t.flights ? ' ✈️' : ''), s: `${fmtDay(t.d0)}${t.d1 > t.d0 ? ' – ' + fmtDay(t.d1) : ''}`, r: t.nights ? t.nights + ' n' : 'day' }) });
    for (const e of M.list().filter(over)) if (!compact || e.kind === 'holiday') ctx.push({ d0: e.d0, html: M.rowFor(e) });
    if (ctx.length) h += `<h3>${compact ? 'Trips' : 'Going on at the time'}</h3><div class="list">${ctx.sort((a, b) => a.d0 - b.d0).slice(0, 60).map((r) => r.html).join('')}</div>`;
    if (d1 - d0 <= 62 && !compact) {
      h += `<h3>Day by day</h3><div class="list">`;
      for (let d = d0; d <= d1; d++) {
        const dv = vs.filter((v) => localDay(v.s, v.o) === d);
        const top = placesTable(dv, 0).arr.slice(0, 3).map((a) => placeName(a.p));
        const np = X.photosInDay(d).length;
        h += rowHtml({ go: 'day/' + isoDay(d), t: fmtDayLong(d), s: esc(top.join(' · ') || (dc.get(d) ? '' : 'No location history')), r: np ? `📷 ${np}` : '' });
      }
      h += `</div>`;
    }
    h += X.galleryHtml(photos, 'Photos from these dates');
    if (vs.length && !compact) h += `<h3>Most visited places</h3>` + placesTable(vs, 25).html;
    if (!tracked && !photos.length && !ctx.length) h += `<div class="muted">Nothing recorded for these dates.</div>`;
    h += `</div>`;
    side().innerHTML = h;
    showVisitsOnMap(vs);
    X.photoMarkers(photos.filter((p) => p.g).slice(0, 2000));
    S.sel = [d0, d1];
    setTimeout(() => revealInStrip(d0, d1), 0);
  }
  function viewYear(y) {
    if (!(y > 1900 && y < 3000)) return viewOverview();
    const d0 = Date.UTC(y, 0, 1) / DAY, d1 = Date.UTC(y, 11, 31) / DAY;
    viewDates(d0, d1);
    S.yearSel = [d0, d1];
    const v = side().querySelector('.view');
    const pill = v.querySelector('.pill'); if (pill) pill.textContent = '📅 Year';
    const h2 = v.querySelector('h2');
    if (h2) { h2.textContent = y; h2.insertAdjacentHTML('beforebegin', `<div class="daynav small yearnav"><button class="link" data-go="year/${y - 1}">‹ ${y - 1}</button><span style="flex:1"></span><button class="link" data-go="year/${y + 1}">${y + 1} ›</button></div>`); }
    // the map: that year's homes, jobs and trips, zoomed to fit them all
    const over = (x) => x.d1 >= d0 && x.d0 <= d1;
    const homes = S.A.homes.filter(over), works = S.A.works.filter(over), trips = S.A.trips.filter((t) => over(t) && S.cats[t.cat]);
    const mine = M.list().filter((e) => e.lat != null && !e.yearly && over(e));
    if (!homes.length && !works.length && !trips.length && !mine.length) return;
    clearMap();
    const ll = [], when = (x) => (x.d1 > x.d0 ? `${fmtDay(x.d0)} – ${fmtDay(x.d1)}` : fmtDay(x.d0));
    for (const e of mine) { L.circleMarker([e.lat, e.lng], { radius: e.kind === 'home' || e.kind === 'work' ? 10 : 7, color: '#fff', weight: 2, dashArray: '2 2', fillColor: M.KINDS[e.kind][1], fillOpacity: 0.85 }).bindTooltip('✎ ' + esc(e.title) + ' · ' + when(e)).on('click', () => go('manual/' + e.id)).addTo(layer); addTagAt('m:' + e.id, e.lat, e.lng, (e.kind === 'life' ? M.icon(e) : '✎') + ' ' + e.title, 'manual/' + e.id); ll.push([e.lat, e.lng]); }
    const add = (p, o) => { dot(p, o); const pl = S.data.places[p]; ll.push([pl.lat, pl.lng]); };
    for (const t of trips) add(t.main, { r: 7, c: color[t.cat], tip: esc(periodTitle('trip', t)) + ' · ' + when(t) });
    for (const w of works) add(w.p, { r: 9, c: isSchool(w) ? color.school : color.work, tip: esc(periodTitle('work', w)) + ' · ' + when(w) });
    for (const h of homes) add(h.p, { r: 10, c: color.home, tip: esc(periodTitle('home', h)) + ' · ' + when(h) });
    fit(ll, 12);
  }
  function viewMonth(arg) {
    const [y, m] = String(arg || '').split('-').map(Number);
    if (!(y > 1900 && y < 3000 && m >= 1 && m <= 12)) return viewOverview();
    const d0 = Date.UTC(y, m - 1, 1) / DAY, d1 = Date.UTC(y, m, 0) / DAY;
    viewDates(d0, d1, true);
    S.yearSel = [d0, d1]; S.selKind = 'month';
    const v = side().querySelector('.view');
    const pill = v.querySelector('.pill'); if (pill) pill.textContent = '📅 Month';
    const h2 = v.querySelector('h2');
    const key = (yy, mm) => { const t = new Date(Date.UTC(yy, mm - 1, 1)); return [t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0'), MONTHS[t.getUTCMonth()] + ' ' + t.getUTCFullYear()]; };
    const [pk, pn] = key(y, m - 1), [nk, nn] = key(y, m + 1);
    if (h2) { h2.textContent = MONTHS[m - 1] + ' ' + y; h2.insertAdjacentHTML('beforebegin', `<div class="daynav small yearnav"><button class="link" data-go="month/${pk}">‹ ${pn}</button><button class="link" data-go="year/${y}" style="flex:1">All of ${y}</button><button class="link" data-go="month/${nk}">${nn} ›</button></div>`); }
    // the map keeps that month's places (from Dates) and adds its trips on top, all in view
    const trips = S.A.trips.filter((t) => t.d1 >= d0 && t.d0 <= d1 && S.cats[t.cat]);
    for (const t of trips) dot(t.main, { r: 8, c: color[t.cat], w: 2, op: 1, tip: esc(periodTitle('trip', t)) + ' · ' + fmtDay(t.d0) + (t.d1 > t.d0 ? ' – ' + fmtDay(t.d1) : '') });
  }
  function viewDay(d) {
    if (!isFinite(d)) d = S.d1;
    const vs = visitsInDays(d, d);
    const mv = movesInDay(d);
    const items = [...vs.map((v) => ({ k: 'v', s: Math.max(v.s, d * DAY - v.o * 60000), v })), ...mv.map((m) => ({ k: 'm', s: m.s, m }))].sort((a, b) => a.s - b.s);
    const dc = daysWithData();
    const home = periodAt(S.A.homes, d), work = periodAt(S.A.works, d), trip = S.A.trips.find((t) => d >= t.d0 && d <= t.d1);
    let h = `<div class="view">${backBar()}<div class="daynav"><button data-act="day" data-d="${d - 1}">◀</button><input type="date" id="daypick" value="${isoDay(d)}"><button data-act="day" data-d="${d + 1}">▶</button></div><h2>${fmtDayLong(d)}</h2>`;
    // living / working / trip lines and the replay button go below the calendar, so the calendar never moves
    let ctxHtml = '<div class="sub daywhere">';
    const ctx = [];
    if (home) ctx.push(`Living: <a href="#/home/${home.i}">${esc(periodTitle('home', home))}</a>`);
    if (work) ctx.push(`${isSchool(work) ? 'Studying' : 'Working'}: <a href="#/work/${work.i}">${esc(periodTitle('work', work))}</a>`);
    if (trip) ctx.push(`On a trip: <a href="#/trip/${trip.i}">${esc(periodTitle('trip', trip))}</a>`);
    ctx.push(...M.dayContext(d));
    ctxHtml += ctx.join('<br>') + `</div>`;
    const dayPhotos = X.photosInDay(d);
    if (items.length) ctxHtml += `<button data-act="replay" data-t0="${d * DAY - (vs[0] ? vs[0].o : 0) * 60000}" data-t1="${(d + 1) * DAY - (vs[0] ? vs[0].o : 0) * 60000}" data-sec="70">▶ Replay this day</button>`;
    ctxHtml += ` <button data-act="grab" data-d="${d}" title="Take a picture of the map, your tracks, photos and this panel to share">📸 Share this day</button>`;
    // month calendar
    const x = new Date(d * DAY), y = x.getUTCFullYear(), m = x.getUTCMonth();
    const first = Date.UTC(y, m, 1) / DAY, last = Date.UTC(y, m + 1, 0) / DAY;
    let maxC = 1; for (let k = first; k <= last; k++) maxC = Math.max(maxC, dc.get(k) || 0);
    h += `<div class="daynav small"><button class="link" data-act="day" data-d="${Date.UTC(y, m - 1, 1) / DAY}">‹ ${MONTHS[(m + 11) % 12]}</button><b style="flex:1;text-align:center">${MONTHS[m]} ${y}</b><button class="link" data-act="day" data-d="${Date.UTC(y, m + 1, 1) / DAY}">${MONTHS[(m + 1) % 12]} ›</button></div><div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => `<div class="muted">${w}</div>`).join('')}`;
    for (let k = 0; k < (new Date(first * DAY).getUTCDay() + 6) % 7; k++) h += '<div></div>';
    for (let k = first; k <= last; k++) {
      const n = dc.get(k) || 0;
      const tr = S.A.trips.find((t) => k >= t.d0 && k <= t.d1 && S.cats[t.cat]);
      const bg = n ? (tr ? color[tr.cat] + '55' : `rgba(37,99,235,${0.12 + 0.5 * (n / maxC)})`) : '#f3f4f6';
      h += `<div class="d ${k === d ? 'cur' : ''}" data-act="day" data-d="${k}" style="background:${bg}">${k - first + 1}</div>`;
    }
    h += `</div>` + ctxHtml + X.galleryHtml(dayPhotos, 'Photos') + `<h3 class="tlhead">Timeline <button class="link small" data-act="dayall" id="dayall" hidden>Show whole day</button></h3><div class="small muted">Click a journey to see it on its own, or a stop to pick it out on the day's path. Click a place name for every visit there.</div><div id="evnote" class="small muted"></div><div class="list timeline-day">`;
    if (!items.length) h += `<div class="muted">No location history for this day. <button class="link" data-act="m-add" data-d="${d}">✎ Add something for this day</button></div>`;
    let n = 0;
    const markers = [];
    items.forEach((it, i) => {
      if (it.k === 'v') {
        const v = it.v; n++; it.n = n;
        markers.push([v, n]);
        const fx = visitFix(v);
        const cont0 = localDay(v.s, v.o) < d, cont1 = localDay(v.e, v.o) > d;
        h += `<div class="row visit ev" data-act="ev" data-i="${i}"><div class="time">${cont0 ? '…' : fmtTime(v.s, v.o)} – ${cont1 ? '…' : fmtTime(v.e, v.o)}</div><div class="main"><div class="t"><b>${n}.</b> ${fx ? esc(visitName(v)) : `<span class="plink" data-go="place/${v.p}" title="Every visit to this place">${esc(placeName(v.p))}</span>`}</div>${fx ? `<div class="s warn">⚠ Google matched this stop to <span class="plink" data-go="place/${v.p}">${esc(placeName(v.p))}</span>, but your location trail puts you ${Math.round(fx.km)} km away, so it's shown where your phone was.</div>` : ''}<div class="s">${fx ? '' : esc(where(v.p)) + ' · '}${fmtDur(v.e - v.s)}${(() => { const n = X.photosBetween(v.s + v.o * 60000, v.e + v.o * 60000).length; return n ? ` · 📷 ${n}` : ''; })()}</div></div></div>`;
      } else {
        const mm = it.m, md = modeOf(mm.m);
        h += `<div class="move ev" data-act="ev" data-i="${i}" title="Show this journey on its own">${md[0]} ${md[1]} · ${mm.d >= 1000 ? (mm.d / 1000).toFixed(1) + ' km' : Math.round(mm.d) + ' m'} · ${fmtDur(mm.e - mm.s)} <span class="muted">${fmtTime(mm.s, mm.o)}–${fmtTime(mm.e, mm.o)}</span>${coverage(mm) < 0.5 ? `<div class="lostnote">┈ Route not recorded for ${coverage(mm) < 0.05 ? 'this journey' : 'most of this journey'}: your phone wasn't logging, so only where it started and ended is known.</div>` : ''}</div>`;
      }
    });
    h += `</div></div>`;
    side().innerHTML = h;
    const t0 = d * DAY - (vs[0] ? vs[0].o : 0) * 60000;
    const numIcon = (k, cls = '') => L.divIcon({ className: '', html: `<div class="num-icon ${cls}">${k}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
    const pinPlace = (v, k, cls) => {
      const p = v.p, ll = visitLL(v), fx = visitFix(v);
      if (cls !== 'hl' && !fx) addTag(p, 1e9);
      const mk = L.marker(ll, { icon: numIcon(k, cls), zIndexOffset: cls === 'hl' ? 1000 : 0 }).on('click', () => go('place/' + p)).addTo(layer);
      mk.bindTooltip(esc(visitName(v)), cls === 'hl' ? { permanent: true, direction: 'right', offset: [12, 0], className: 'stopname hl' } : {});
      return ll;
    };
    const markRows = (i, note = '') => {
      side().querySelectorAll('.timeline-day .ev').forEach((r) => r.classList.toggle('sel', +r.dataset.i === i));
      const b = $('#dayall'); if (b) b.hidden = i < 0;
      const nt = $('#evnote'); if (nt) nt.textContent = note;
    };
    // hl: index of a stop to highlight on the whole day's path (or -1)
    const drawAll = (hl = -1) => {
      clearMap(); markRows(hl);
      const ll = [];
      const route = routeInRange(t0, t0 + DAY);
      if (route.length) gradientLine(route, 5);
      lostLinks(route, mv);
      for (const mm of mv) {
        // Only flights Google recorded get a straight line; other journeys without route points aren't guessed.
        if (mm.a && mm.b && !mm.bad) { ll.push(mm.a, mm.b); if (mm.m === 'FLYING') L.polyline([mm.a, mm.b], { color: color.abroad, weight: 2, dashArray: '4 6', opacity: 0.9 }).addTo(layer); }
      }
      const hk = hl >= 0 ? items[hl].n : -1;
      for (const [v, k] of markers) ll.push(pinPlace(v, k, k === hk ? 'hl' : ''));
      X.photoMarkers(dayPhotos);
      if (hl >= 0) {
        // keep the whole day's path drawn, but frame the picked stop with the journeys in and out of it
        const pm = items.slice(0, hl).reverse().find((x) => x.k === 'm'), nm = items.slice(hl + 1).find((x) => x.k === 'm');
        const [plat, plng] = visitLL(items[hl].v), pl = { lat: plat, lng: plng };
        const a = pm ? pm.m.s : items[hl].v.s, b = nm ? nm.m.e : items[hl].v.e;
        const near = route.filter((q) => q[2] >= a && q[2] <= b && Core.km(q[0], q[1], pl.lat, pl.lng) < 3).map((q) => [q[0], q[1]]);
        fit(near.concat([[pl.lat, pl.lng]]), 16);
      } else fit(ll.concat(route.map((q) => [q[0], q[1]])), 16);
      setTimeout(drawTags, 0);
    };
    const isolate = (i) => {
      const it = items[i];
      if (!it) return;
      if (it.k !== 'v') clearMap();
      const ll = [];
      let note = '';
      if (it.k === 'v') return drawAll(i); // a stop: the whole day's path, with this stop picked out
      {
        const mm = it.m;
        const route = routeInRange(mm.s, mm.e + 1);
        const flown = mm.m === 'FLYING' && mm.a && mm.b && !mm.bad;
        if (route.length) gradientLine(route, 6);
        lostLinks(route.length ? [[mm.a ? mm.a[0] : route[0][0], mm.a ? mm.a[1] : route[0][1], mm.s], ...route, [mm.b ? mm.b[0] : route.at(-1)[0], mm.b ? mm.b[1] : route.at(-1)[1], mm.e]].filter((q) => !mm.bad || q[2] !== mm.s && q[2] !== mm.e) : [], [mm]);
        if (flown) L.polyline([mm.a, mm.b], { color: color.abroad, weight: 3, dashArray: '4 6', opacity: 0.9 }).addTo(layer);
        // Start and end: the stops either side of the journey, else its first and last recorded points
        const prev = items.slice(0, i).reverse().find((x) => x.k === 'v'), next = items.slice(i + 1).find((x) => x.k === 'v');
        const endMark = (q, k, cls) => { if (q) { ll.push([q[0], q[1]]); L.marker([q[0], q[1]], { icon: numIcon(k, cls) }).addTo(layer); } };
        if (prev) ll.push(pinPlace(prev.v, prev.n, 'from')); else endMark(route[0] || (!mm.bad && mm.a), 'A', 'from');
        if (next) ll.push(pinPlace(next.v, next.n, 'to')); else endMark(route.at(-1) || (!mm.bad && mm.b), 'B', 'to');
        for (const q of route) ll.push([q[0], q[1]]);
        if (mm.a && mm.b && !mm.bad) ll.push(mm.a, mm.b);
        X.photoMarkers(X.photosBetween(mm.s + mm.o * 60000, mm.e + mm.o * 60000));
        fit(ll, 16);
        if (!route.length && !flown) note = 'No route points were recorded for this journey, so only where it started and ended is shown.';
      }
      markRows(i, note);
      setTimeout(drawTags, 0);
    };
    S.dayCtx = { drawAll, isolate };
    drawAll();
    S.sel = [d, d];
    revealInStrip(d, d);
    const dp = $('#daypick');
    dp.onchange = () => dp.value && go('day/' + dp.value);
  }

  // ---------------- router ----------------
  function go(path) {
    if (path.startsWith('search/') && location.hash.startsWith('#/search/')) location.replace('#/' + path);
    else location.hash = '#/' + path;
  }
  function render() {
    $('#btnAdd').hidden = !S.data;
    const sb = $('#btnSuggest'), np = S.data && X.P.items.length ? M.suggestions().length : -1;
    sb.hidden = np < 0;
    if (np >= 0) sb.innerHTML = `📷<span class="lbl"> Suggestions</span>${np ? ` <span class="badge">${np}</span>` : ''}`;
    applyTitle();
    if (!S.data) return;
    X.stopReplay(); X.revokeAll();
    document.querySelector('main').classList.remove('wide');
    const [kind, arg] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split(/\/(.*)/s);
    document.querySelector('main').classList.toggle('full', kind === 'suggest');
    S.yearSel = null; S.selKind = null;
    if (kind === 'home' || kind === 'work' || kind === 'trip') viewPeriod(kind, +arg);
    else if (kind === 'place') viewPlace(+arg);
    else if (kind === 'day') viewDay(dayFromIso(arg));
    else if (kind === 'area') viewArea(arg);
    else if (kind === 'search') viewSearch(arg);
    else if (kind === 'dates') { const [a, b] = arg.split('/'); viewDates(dayFromIso(a), dayFromIso(b || a)); }
    else if (kind === 'year') viewYear(+arg);
    else if (kind === 'month') viewMonth(arg);
    else if (kind === 'stats') X.viewStats();
    else if (kind === 'manual') M.view(arg);
    else if (kind === 'suggest') M.viewSuggest();
    else if (kind === 'saved') Sv.view(arg);
    else viewOverview();
    if (S.keepCam) { map.stop(); map.setView(S.keepCam.c, S.keepCam.z, { animate: false }); S.keepCam = null; }
    const cb = document.getElementById('mapclear'); if (cb) cb.hidden = !kind;
    side().scrollTop = 0;
    X.hydratePhotos(side());
    setTimeout(() => { map.invalidateSize({ pan: false }); placeSizer(); }, 0);
    drawStrip();
    drawLegend();
    setTimeout(drawTags, 0);
    Sv.draw();
    phoneSync();
  }
  window.addEventListener('hashchange', render);

  // ---------------- resizable sidebar: drag its edge, or click ⟷ to widen ----------------
  function placeSizer() { const z = $('#sizer'); if (z) z.style.left = side().offsetWidth - 5 + 'px'; }
  function wireSizer() {
    const mainEl = document.querySelector('main');
    const z = document.createElement('div');
    z.id = 'sizer'; z.title = 'Drag to resize the side panel (double-click to reset)';
    z.innerHTML = '<span class="grip"></span><button id="sizebtn" title="Click to widen or narrow · drag to any width">⟷</button>';
    mainEl.appendChild(z);
    const setW = (w) => { if (w) mainEl.style.setProperty('--usw', w + 'px'); else mainEl.style.removeProperty('--usw'); placeSizer(); map.invalidateSize({ pan: false }); };
    const saved = +LS.getItem('mt.sidew'); if (saved) setW(saved);
    const clamp = (w) => Math.round(Math.max(220, Math.min(w, mainEl.clientWidth - 80)));
    // drag the edge (or the ⟷ tab) to any width; a click on the tab without moving toggles wide / normal
    let dragged = false;
    z.addEventListener('pointerdown', (e) => {
      e.preventDefault(); z.setPointerCapture(e.pointerId); z.classList.add('drag'); document.body.classList.add('sizing');
      const x0 = mainEl.getBoundingClientRect().left, sx = e.clientX, onBtn = e.target.id === 'sizebtn';
      dragged = false;
      let raf = 0;
      const mv = (ev) => { if (Math.abs(ev.clientX - sx) > 3) dragged = true; if (!dragged) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setW(clamp(ev.clientX - x0))); };
      const up = () => { z.removeEventListener('pointermove', mv); z.removeEventListener('pointerup', up); z.removeEventListener('pointercancel', up); z.classList.remove('drag'); document.body.classList.remove('sizing'); if (dragged) { LS.setItem('mt.sidew', side().offsetWidth); setTimeout(drawTags, 0); } else if (onBtn) toggleW(); };
      z.addEventListener('pointermove', mv); z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    });
    z.addEventListener('dblclick', () => { LS.removeItem('mt.sidew'); setW(0); });
    const toggleW = () => { const wide = side().offsetWidth < mainEl.clientWidth * 0.45; const w = wide ? clamp(mainEl.clientWidth * 0.6) : 420; setW(w); LS.setItem('mt.sidew', w); setTimeout(drawTags, 0); };
    window.addEventListener('resize', placeSizer);
  }

  // ---------------- share a day as a picture, drawn by the app (phones and tablets) ----------------
  // Phones can't photograph a web page, so this paints one: what the map shows (built-in map or Google tiles, the
  // day's tracks, numbered stops, name tags and photo dots) and, underneath, the date, where you were and the day's
  // stops with their times, plus a few of the day's photos. Everything is drawn on this device; nothing is uploaded.
  const isClear = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  function boxPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (r > 0 && ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
  }
  // paints a marker, label or tooltip from the page: its box (background, border, rounded corners), its own text,
  // then whatever is inside it
  function paintEl(ctx, el, ox, oy) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
    const r = el.getBoundingClientRect(), x = r.left - ox, y = r.top - oy;
    ctx.save();
    ctx.globalAlpha *= +cs.opacity || 1;
    if (el.tagName === 'IMG' || el.tagName === 'CANVAS') {
      try { if (el.tagName === 'CANVAS' || (el.complete && el.naturalWidth)) ctx.drawImage(el, x, y, r.width, r.height); } catch {}
      ctx.restore(); return;
    }
    const bw = parseFloat(cs.borderTopWidth) || 0, rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
    if (r.width > 0 && r.height > 0) {
      if (!isClear(cs.backgroundColor)) {
        if (cs.boxShadow && cs.boxShadow !== 'none') { ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1; }
        boxPath(ctx, x, y, r.width, r.height, rad); ctx.fillStyle = cs.backgroundColor; ctx.fill();
        ctx.shadowColor = 'transparent';
      }
      if (bw && !isClear(cs.borderTopColor) && cs.borderTopStyle !== 'none') {
        ctx.lineWidth = bw; ctx.strokeStyle = cs.borderTopColor;
        if (cs.borderTopStyle === 'dashed') ctx.setLineDash([4, 3]);
        boxPath(ctx, x + bw / 2, y + bw / 2, r.width - bw, r.height - bw, Math.max(0, rad - bw / 2)); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    const txt = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
    if (txt) {
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.fillStyle = cs.color; ctx.textBaseline = 'middle';
      const center = cs.textAlign === 'center';
      ctx.textAlign = center ? 'center' : 'left';
      ctx.fillText(txt, center ? x + r.width / 2 : x + bw + (parseFloat(cs.paddingLeft) || 0), y + r.height / 2 + 0.5);
    }
    for (const c of el.children) paintEl(ctx, c, ox, oy);
    ctx.restore();
  }
  // the map as it is now: each pane in stacking order, its canvases and tiles, then its markers and labels
  function paintMap(ctx, W, H) {
    const mc = map.getContainer(), mr = mc.getBoundingClientRect();
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    ctx.fillStyle = mc.style.background || getComputedStyle(mc).backgroundColor || '#cfe0ee'; ctx.fillRect(0, 0, W, H);
    const panes = [...mc.querySelectorAll('.leaflet-pane')].filter((p) => !p.querySelector('.leaflet-pane'))
      .map((p) => ({ p, z: +getComputedStyle(p).zIndex || 0 })).sort((a, b) => a.z - b.z);
    for (const { p } of panes) {
      if (getComputedStyle(p).display === 'none') continue;
      const els = [...p.querySelectorAll('canvas, img.leaflet-tile, .leaflet-marker-icon, .leaflet-tooltip')];
      els.sort((a, b) => (+a.style.zIndex || 0) - (+b.style.zIndex || 0));
      for (const el of els) {
        if (el.matches('.leaflet-marker-icon img, .leaflet-tooltip *')) continue; // drawn with their marker
        const r = el.getBoundingClientRect();
        if (r.right < mr.left || r.bottom < mr.top || r.left > mr.left + W || r.top > mr.top + H) {
          if (!el.classList.contains('ptag-wrap')) continue; // name tags have a 0×0 wrapper; the label pokes out of it
        }
        if (el.tagName === 'CANVAS' || el.tagName === 'IMG') {
          const t = el.closest('.leaflet-tile-container, .leaflet-layer');
          ctx.save(); if (t) ctx.globalAlpha = +getComputedStyle(t).opacity || 1;
          try { if (el.tagName === 'CANVAS' || (el.complete && el.naturalWidth)) ctx.drawImage(el, r.left - mr.left, r.top - mr.top, r.width, r.height); } catch {}
          ctx.restore();
        } else paintEl(ctx, el, mr.left, mr.top);
      }
    }
    // credit the map, as the map itself does
    const at = mc.querySelector('.leaflet-control-attribution');
    const credit = at ? at.textContent.replace(/\s+/g, ' ').trim() : '';
    if (credit) {
      ctx.font = '10px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(credit).width;
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillRect(W - tw - 10, H - 15, tw + 10, 15);
      ctx.fillStyle = '#333'; ctx.fillText(credit, W - 5, H - 2);
    }
    ctx.restore();
  }
  // what the day panel says, read from the page: title, living / working / trip lines, stops and journeys, photos
  function dayInfo() {
    const sd = side();
    const lines = (el) => (el ? el.innerText.split('\n').map((s) => s.trim()).filter(Boolean) : []);
    const rows = [...sd.querySelectorAll('.timeline-day > .row.visit, .timeline-day > .move')].map((r) => {
      if (r.classList.contains('move')) return { move: [...r.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains('lostnote'))).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim() };
      const q = (s) => { const e = r.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
      // "where · how long · photos": put how long first, so a long address doesn't push it off the edge
      const parts = q('.s:not(.warn)').split(' · ');
      return { time: q('.time'), name: q('.t'), sub: parts.length > 1 ? [...parts.slice(1), parts[0]].join(' · ') : parts[0] };
    });
    const photos = [...sd.querySelectorAll('.pcell img, .photos img')].filter((i) => i.complete && i.naturalWidth).slice(0, 6);
    return { title: (sd.querySelector('h2') || {}).textContent || '', where: lines(sd.querySelector('.daywhere')), rows, photos };
  }
  const clip = (ctx, s, w) => { if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
  async function drawDayPicture(d) {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const mc = map.getContainer(), mr = mc.getBoundingClientRect();
    const W = Math.round(Math.max(320, Math.min(mr.width, 720)));
    // on a phone the panel covers the bottom of the map; the day is framed above it, so use that part if it's big enough
    let MH = mr.height - sheetCover(); if (MH < W * 0.6) MH = Math.min(mr.height, W * 1.1);
    MH = Math.round(MH);
    const info = dayInfo(), cs = getComputedStyle(document.body);
    const v = (k, f) => cs.getPropertyValue(k).trim() || f;
    const C = { panel: v('--panel', '#fff'), ink: v('--ink', '#1b2333'), muted: v('--muted', '#6b7486'), line: v('--line', '#e4e8ef'), accent: v('--accent', '#3b6fd8') };
    const FONT = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
    const P = 16, MAXROWS = 14;
    const rows = info.rows.length > MAXROWS ? info.rows.slice(0, MAXROWS - 1) : info.rows;
    const more = info.rows.length - rows.length;
    const thumb = info.photos.length ? Math.floor((W - 2 * P - 5 * 6) / 6) : 0;
    let IH = P + 28 + info.where.length * 19 + (info.where.length ? 6 : 0);
    if (thumb) IH += thumb + 12;
    for (const r of rows) IH += r.move ? 20 : r.sub ? 40 : 24;
    if (more) IH += 20;
    if (!info.rows.length) IH += 20;
    IH += 34;
    const K = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    const c = document.createElement('canvas'); c.width = Math.round(W * K); c.height = Math.round((MH + IH) * K);
    const ctx = c.getContext('2d'); ctx.scale(K, K);
    paintMap(ctx, W, MH);
    // the panel
    ctx.fillStyle = C.panel; ctx.fillRect(0, MH, W, IH);
    ctx.fillStyle = C.line; ctx.fillRect(0, MH, W, 1);
    let y = MH + P;
    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.fillStyle = C.ink; ctx.font = `700 21px ${FONT}`; ctx.fillText(clip(ctx, info.title || fmtDayLong(d), W - 2 * P), P, y); y += 30;
    ctx.font = `13.5px ${FONT}`; ctx.fillStyle = C.muted;
    for (const l of info.where) { ctx.fillText(clip(ctx, l, W - 2 * P), P, y); y += 19; }
    if (info.where.length) y += 6;
    if (thumb) {
      info.photos.forEach((im, i) => {
        const x = P + i * (thumb + 6), s = Math.min(im.naturalWidth, im.naturalHeight);
        ctx.save(); boxPath(ctx, x, y, thumb, thumb, 6); ctx.clip();
        try { ctx.drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, x, y, thumb, thumb); } catch {}
        ctx.restore();
      });
      y += thumb + 12;
    }
    if (!info.rows.length) { ctx.fillStyle = C.muted; ctx.font = `13px ${FONT}`; ctx.fillText('No location history for this day.', P, y); y += 20; }
    const TW = 96;
    for (const r of rows) {
      if (r.move) { ctx.font = `12.5px ${FONT}`; ctx.fillStyle = C.muted; ctx.fillText(clip(ctx, r.move, W - 2 * P - TW), P + TW, y + 2); y += 20; continue; }
      ctx.font = `12.5px ${FONT}`; ctx.fillStyle = C.muted; ctx.fillText(r.time, P, y + 2);
      ctx.font = `600 14.5px ${FONT}`; ctx.fillStyle = C.ink; ctx.fillText(clip(ctx, r.name, W - 2 * P - TW), P + TW, y);
      if (r.sub) { ctx.font = `12.5px ${FONT}`; ctx.fillStyle = C.muted; ctx.fillText(clip(ctx, r.sub, W - 2 * P - TW), P + TW, y + 19); y += 40; } else y += 24;
    }
    if (more) { ctx.font = `12.5px ${FONT}`; ctx.fillStyle = C.muted; ctx.fillText(`and ${more} more`, P + TW, y); y += 20; }
    // a small footer
    ctx.fillStyle = C.line; ctx.fillRect(P, MH + IH - 30, W - 2 * P, 1);
    ctx.font = `600 11.5px ${FONT}`; ctx.fillStyle = C.accent; ctx.textBaseline = 'middle';
    ctx.fillText('◉ MyTimeline', P, MH + IH - 15);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return { blob, w: c.width, h: c.height };
  }
  // ---------------- dialogs ----------------
  // ---------------- share a day as a picture ----------------
  // The browser takes a picture of this tab (it asks first); it's cropped to everything below the timeline:
  // the panel on the left and the map with its tracks and photos. Nothing is uploaded: copy, save or share it yourself.
  async function grabScreen(d) {
    const md = navigator.mediaDevices;
    // phones and tablets can't take a picture of a page, so the app draws one itself: the map with the day's tracks,
    // pins and photos, then the day's stops underneath
    if (!md || !md.getDisplayMedia || (window.matchMedia && matchMedia('(pointer: coarse)').matches)) {
      let r = null;
      try { r = await drawDayPicture(d); } catch (err) { console.warn(err); }
      if (!r || !r.blob) { toast('Couldn’t make the picture. Use your device’s own screenshot instead (on a phone, usually the power and volume-up buttons together).'); return; }
      return showPicture(d, r.blob, r.w, r.h);
    }
    let stream;
    try {
      stream = await md.getDisplayMedia({ video: { displaySurface: 'browser', frameRate: 5, width: { ideal: Math.round(window.innerWidth * (window.devicePixelRatio || 1)) }, height: { ideal: Math.round(window.innerHeight * (window.devicePixelRatio || 1)) } }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' });
    } catch { return; } // cancelled
    document.body.classList.add('grabbing');
    let blob = null, w = 0, h = 0;
    try {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.srcObject = stream;
      await v.play();
      await new Promise((r) => setTimeout(r, 450)); // let the page settle after the "sharing this tab" bar appears
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const vw = v.videoWidth, vh = v.videoHeight;
      const tr = stream.getVideoTracks()[0], surf = tr && tr.getSettings ? tr.getSettings().displaySurface : '';
      let sx = 0, sy = 0, sw = vw, sh = vh;
      if (!surf || surf === 'browser') { // this tab: crop to below the timeline
        const k = vw / window.innerWidth, r = document.querySelector('main').getBoundingClientRect();
        sx = Math.max(0, Math.round(r.left * k)); sy = Math.max(0, Math.round(r.top * k));
        sw = Math.min(vw - sx, Math.round(r.width * k)); sh = Math.min(vh - sy, Math.round(r.height * k));
      }
      const c = document.createElement('canvas'); c.width = w = sw; c.height = h = sh;
      c.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, sw, sh);
      blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    } catch (err) { console.warn(err); }
    finally { stream.getTracks().forEach((t) => t.stop()); document.body.classList.remove('grabbing'); }
    if (!blob) { toast('Couldn’t take the picture. Try again, or use your device’s own screenshot.'); return; }
    showPicture(d, blob, w, h);
  }
  function showPicture(d, blob, w, h) {
    const name = `${fileBase()} ${isoDay(d)}.png`, url = URL.createObjectURL(blob);
    const file = new File([blob], name, { type: 'image/png' });
    const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    const canCopy = !!(navigator.clipboard && window.ClipboardItem);
    const m = modal(`<h3 style="margin-top:0">📸 ${esc(fmtDayLong(d))}</h3>
      <img src="${url}" alt="" id="grabimg" style="display:block;max-width:100%;max-height:60vh;border-radius:8px;border:1px solid var(--line,#e5e7eb);margin:0 auto">
      <div class="small muted" style="margin:6px 0">${w} × ${h} picture, kept on this device until you copy, save or share it.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">${canCopy && !(canShare && ON_PHONE) ? '<button data-g="copy">Copy</button>' : ''}<button data-g="save" class="${canShare && ON_PHONE ? '' : 'primary'}">Save picture</button>${canShare ? `<button data-g="share" class="${ON_PHONE ? 'primary' : ''}">Share…</button>` : ''}<button data-g="close">Close</button></div>`);
    m.querySelector('.dialog').style.maxWidth = 'min(960px, 94vw)';
    const done = () => { m.remove(); URL.revokeObjectURL(url); };
    m.onclick = async (e) => {
      const g = e.target.dataset && e.target.dataset.g; if (!g) return;
      if (g === 'close') return done();
      if (g === 'save') { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); e.target.textContent = 'Saved ✓'; }
      if (g === 'copy') { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); e.target.textContent = 'Copied ✓'; } catch { e.target.textContent = 'Couldn’t copy'; } }
      if (g === 'share') { try { await navigator.share({ files: [file], title: fmtDayLong(d) }); } catch {} }
    };
  }
  function modal(html) {
    const m = document.createElement('div');
    m.id = 'modal';
    m.innerHTML = `<div class="dialog">${html}</div>`;
    m.addEventListener('mousedown', (e) => { if (e.target === m) m.remove(); });
    document.body.appendChild(m);
    return m;
  }
  // ---------------- the timeline's own name ("Sue's timeline"): logo, browser tab, save file name ----------------
  // Kept with the names (S.names['app:title']) so it travels in the .mtl save file.
  const appTitle = () => (S.names && S.names['app:title']) || '';
  const fileBase = () => (appTitle() || 'MyTimeline').replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'MyTimeline';
  // "Sue" → "Sue's timeline", "James" → "James' timeline"; anything longer is kept as typed
  const titleFrom = (v) => { v = (v || '').replace(/\s+/g, ' ').trim().slice(0, 50); if (!v) return ''; return /timeline|life|story|map|history/i.test(v) || v.split(' ').length > 2 ? v : v + (/s$/i.test(v) ? "'" : "'s") + ' timeline'; };
  function applyTitle() {
    const t = DEMO ? '' : appTitle();
    const el = document.getElementById('apptitle');
    if (el) el.textContent = t || 'MyTimeline';
    document.title = t ? t + ' · MyTimeline' : 'MyTimeline';
  }
  async function setTitle(v) {
    const t = titleFrom(v);
    if (t) S.names['app:title'] = t; else delete S.names['app:title'];
    LS.setItem('mt.askedTitle', '1');
    await DB.put('kv', 'names', S.names);
    applyTitle();
  }
  function askTitle() {
    return new Promise((done) => {
      const m = modal(`<h2>Whose timeline is this?</h2>
        <p>Give it a name. It shows at the top of the page, in the browser tab and on your save file.</p>
        <div class="field"><input type="text" id="ttitle" style="width:100%" maxlength="50" placeholder="Your name, such as Sue" autocomplete="off"><div class="small muted" id="tprev" style="margin-top:4px">Type a name, like <b>Sue</b>, and it becomes <b>Sue's timeline</b>. Or type the whole title.</div></div>
        <div style="display:flex;gap:8px;justify-content:flex-end"><button data-act="tskip">Skip</button><button class="primary" data-act="tok">Save name</button></div>`);
      const inp = $('#ttitle', m), prev = $('#tprev', m);
      inp.oninput = () => { const t = titleFrom(inp.value); prev.innerHTML = t ? `It will be called <b>${esc(t)}</b>.` : 'Type a name, like <b>Sue</b>, and it becomes <b>Sue\'s timeline</b>. Or type the whole title.'; };
      const finish = async (v) => { m.remove(); if (v != null) await setTitle(v); else LS.setItem('mt.askedTitle', '1'); done(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter' && inp.value.trim()) finish(inp.value); };
      m.addEventListener('click', (e) => { const a = e.target.dataset.act; if (a === 'tok') finish(inp.value.trim() ? inp.value : null); if (a === 'tskip') finish(null); });
      setTimeout(() => inp.focus(), 0);
    });
  }
  function openSettings(first) {
    const m = modal(`<h2>${first ? 'Connect Google (optional)' : 'Settings'}</h2>
      ${first || !S.data ? '' : `<div class="field"><label>Timeline name</label><input type="text" id="stitle" style="width:100%" maxlength="50" value="${esc(appTitle())}" placeholder="Such as Sue's timeline"><div class="small muted" style="margin-top:4px">Shown at the top of the page, in the browser tab and on your save file. A name on its own, like Sue, becomes Sue's timeline.</div></div>`}
      ${first ? '' : `<div class="field"><label>Appearance</label>
        <div class="seg" id="stheme">${[['auto', (ON_PHONE ? '📱 ' : '🖥 ') + THEME_AUTO], ['light', '☀ Light'], ['dark', '🌙 Dark']].map(([k, n]) => `<button data-theme="${k}" class="${(settings.theme || 'auto') === k ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="small muted" style="margin:10px 0 4px">Accent colour (buttons, links and highlights)</div>
        <div class="swatches" id="saccent">${ACCENTS.map(([c, n]) => `<button data-accent="${c}" title="${n}" class="${(settings.accent || '') === c ? 'on' : ''}" style="--sw:${c || '#2563eb'}"></button>`).join('')}<label class="swcustom" title="Pick any colour"><input type="color" id="saccentc" value="${settings.accent && !ACCENTS.some(([c]) => c === settings.accent) ? settings.accent : '#2563eb'}"> Custom</label></div>
        <div class="small muted" style="margin-top:4px">Changes show straight away and are remembered on this ${DEVICE}.</div></div>
      <div class="field"><label>Date order</label><div class="seg" id="sdord">${[['uk', 'UK · 29/11/2026'], ['us', 'US · 11/29/2026']].map(([k, n]) => `<button data-dord="${k}" class="${(settings.dateOrder || 'uk') === k ? 'on' : ''}">${n}</button>`).join('')}</div><div class="small muted" style="margin-top:4px">How dates are typed in the date boxes (day first, or month first).</div></div>`}
      ${first ? '' : '<div class="small muted" style="margin:4px 0 2px;font-weight:600;text-transform:uppercase;letter-spacing:.04em">Google (optional)</div>'}
      <div class="note">Your timeline stays on this ${DEVICE}. With a Google Maps Platform API key, MyTimeline looks up names and addresses for your places and can show Google's map. Those requests send Google <b>place IDs</b> (and, for the map, the areas you view), not your timeline file. Results are saved locally so each place is looked up only once.</div>
      <div class="field"><label>Google Maps Platform API key</label><input type="password" id="skey" style="width:100%" value="${esc(settings.ownKey)}" placeholder="${BUILTIN_KEY ? 'Using the key built into this app (leave empty), or paste your own' : 'AIza…'}">
      <div class="small muted" style="margin-top:4px">Create one at console.cloud.google.com → APIs &amp; Services → Credentials, and enable <b>Places API (New)</b> and <b>Map Tiles API</b>. Google's monthly free allowance covers typical use; setting a quota cap on the key is a good idea.</div></div>
      <div class="field"><label><input type="checkbox" id="sauto" ${settings.autoName ? 'checked' : ''}> Name important places automatically</label><div class="small muted">Homes, workplaces, trip destinations and your <input type="number" id="stop" value="${settings.topN}" min="0" max="2000" style="width:70px;padding:2px 5px"> most visited places. <span id="spend"></span></div>${G.paused() ? `<div class="note" style="margin-top:6px">Google's daily lookup limit was reached, so naming is paused until it resets. If you've raised the limit in Google Cloud Console, <button class="link" data-act="resume">resume naming now</button>.</div>` : ''}</div>
      <div class="field"><label><input type="checkbox" id="ssmooth" ${settings.smooth !== false ? 'checked' : ''}> Tidy up route lines</label><div class="small muted">Removes the zig-zags from jumpy GPS points (common on trains and indoors) when drawing. Your Timeline.json and saved data aren't changed; untick to see the raw points.</div></div>
      <div class="field"><button data-act="gtest">Test Google connection</button><pre id="gtestout" class="small" style="white-space:pre-wrap;margin:6px 0 0"></pre></div>
      <div class="field small muted">Switch between Google's map, satellite view and the offline map with the buttons at the top right of the map. Those need the <b>Map Tiles API</b> enabled for your key.</div>
      ${S.data ? X.photoSettingsHtml() : ''}
      ${S.data && !DEMO ? Sv.settingsHtml() : ''}
      ${S.data ? `<div class="field"><label>Save file</label><div class="small muted">Everything (timeline, names, merges, your entries, Google details and photo dates) is kept in this browser's storage${SaveFile.supported() ? ', and also in a save file on disk that\'s updated a few seconds after every change. If the app ever opens empty, reopen the save file' : '. This browser can\'t keep a file updated, so back up now and then'}.</div>${SaveFile.supported() ? '' : `<div style="margin-top:6px"><button data-act="phone-backup">📦 Back up now</button> <span class="small muted">${lastBackupText()}</span></div>`}${SaveFile.supported() ? `<div style="margin-top:6px">${SaveFile.handle ? `Saving to <b>${esc(SaveFile.handle.name)}</b> ` : '<b>No save file yet.</b> '}<button data-act="savefile-choose">${SaveFile.handle ? 'Change file…' : 'Choose save file…'}</button>${SaveFile.handle ? ' <button data-act="savefile-now">Save now</button>' : ''}</div>` : ''}</div>` : ''}
      ${S.data ? `<div class="field"><label>Backup</label><div class="small muted">Saves your renames, the entries you added yourself, and the place names, addresses and photo references from Google into one file, so you can restore them on another PC or after clearing the app. Re-importing a new Timeline.json keeps them anyway. Your API key isn't included.</div><div style="margin-top:6px"><button data-act="backup-export">Export names backup</button> <button data-act="backup-import">Restore from backup…</button></div><div style="margin-top:6px"><button data-act="pack-export">Export phone pack</button> <span class="small muted">Your whole timeline plus names in one small file (.mtl) to open on your phone or another PC.</span> <span id="bkmsg" class="small muted"></span></div></div>` : ''}
      <div style="display:flex;gap:8px;justify-content:space-between;margin-top:18px;flex-wrap:wrap">
        <div style="display:flex;gap:8px">${S.data ? '<button data-act="reimport">Import a new file…</button><button data-act="forget">Forget my data</button>' : ''}</div>
        <div style="display:flex;gap:8px"><button data-act="close">${first ? 'Skip for now' : 'Cancel'}</button><button class="primary" data-act="save">Save</button></div>
      </div>`);
    const upd = () => { if (!S.data) return; const prev = settings.topN; settings.topN = +$('#stop', m).value || 0; const n = G.pending().length; settings.topN = prev; $('#spend', m).textContent = n ? `${n} places still to look up.` : 'All named.'; };
    upd();
    $('#stop', m).oninput = upd;
    if ($('#sdord', m)) $('#sdord', m).onclick = (e) => {
      const b = e.target.closest('[data-dord]'); if (!b) return;
      settings.dateOrder = b.dataset.dord; saveSettings(); SaveFile.changed();
      m.querySelectorAll('#sdord button').forEach((x) => x.classList.toggle('on', x === b));
      if (S.data) render(); // date boxes are rebuilt in the new order
    };
    if ($('#stheme', m)) {
      const mark = () => { m.querySelectorAll('#stheme button').forEach((b) => b.classList.toggle('on', b.dataset.theme === (settings.theme || 'auto'))); m.querySelectorAll('#saccent button').forEach((b) => b.classList.toggle('on', b.dataset.accent === (settings.accent || ''))); };
      $('#stheme', m).onclick = (e) => { const b = e.target.closest('[data-theme]'); if (!b) return; settings.theme = b.dataset.theme; saveSettings(); applyTheme(); if (S.data) render(); mark(); };
      $('#saccent', m).onclick = (e) => { const b = e.target.closest('[data-accent]'); if (!b) return; settings.accent = b.dataset.accent; saveSettings(); applyTheme(); mark(); };
      $('#saccentc', m).oninput = (e) => { settings.accent = e.target.value; saveSettings(); applyTheme(); mark(); };
    }
    m.addEventListener('click', async (e) => {
      const a = e.target.dataset.act;
      if (a === 'close') m.remove();
      if (a === 'save') {
        if ($('#stitle', m) && $('#stitle', m).value.trim() !== appTitle()) await setTitle($('#stitle', m).value);
        const keyChanged = settings.ownKey !== $('#skey', m).value.trim();
        settings.key = $('#skey', m).value.trim();
        settings.autoName = $('#sauto', m).checked;
        settings.smooth = $('#ssmooth', m).checked;
        settings.topN = Math.max(0, +$('#stop', m).value || 0);
        saveSettings();
        if (keyChanged) { MAPTYPES.forEach(([k]) => LS.removeItem('mt.tiles.' + k)); G.error = ''; }
        m.remove();
        status(); setBase(); render();
        G.autoName();
      }
      if (a === 'resume') { m.remove(); G.resumeNow(); status(); return; }
      if (a === 'savefile-choose') { try { await SaveFile.choose(); m.remove(); openSettings(false); } catch (err) { if (err.name !== 'AbortError') alert(err.message); } return; }
      if (a === 'savefile-now') { await SaveFile.write(true); e.target.textContent = SaveFile.error ? 'Failed: ' + SaveFile.error : 'Saved ✓'; return; }
      if (a === 'reimport') { m.remove(); showWelcome(true); }
      if (a === 'photo-folder') {
        const pr = $('#photoprog', m);
        try {
          const r = await X.chooseFolder((t) => (pr.textContent = t));
          if (r) { pr.textContent = `Done: ${r.items.length.toLocaleString()} photos (dated by: ${r.fromExif.toLocaleString()} photo data, ${r.fromVideo.toLocaleString()} video data, ${r.fromTakeout.toLocaleString()} Google Takeout, ${r.fromName.toLocaleString()} file name, ${(r.fromFolder || 0).toLocaleString()} folder name (approximate), ${r.fromFile.toLocaleString()} file date).`; render(); }
        } catch (err) { if (err.name !== 'AbortError') pr.textContent = 'Could not read the folder: ' + err.message; else pr.textContent = ''; }
      }
      if (a === 'sv-import') { Sv.pick((r) => { $('#svmsg', m).innerHTML = Sv.summary(r); setBase(); Sv.draw(); if (location.hash.startsWith('#/saved') || !location.hash || location.hash === '#/') render(); }, (msg) => { $('#svmsg', m).textContent = msg; }); return; }
      if (a === 'sv-open') { m.remove(); go('saved'); return; }
      if (a === 'sv-clear') { if (!confirmInline(e.target, (ON_PHONE ? 'Tap' : 'Click') + ' again to remove all imported saved places')) return; await Sv.setAll([]); m.remove(); setBase(); render(); return; }
      if (a === 'photo-dups') { settings.showDups = !settings.showDups; saveSettings(); X.applyFix(); S.suggest = null; m.remove(); openSettings(false); render(); drawStrip(); return; }
      if (a === 'photo-unhide') { await X.unhideAll(); e.target.parentElement.textContent = 'All photos are showing again.'; render(); return; }
      if (a === 'photo-forget') { await DB.del('kv', 'photos'); await DB.del('kv', 'photoDir'); await X.loadPhotos(); m.remove(); render(); }
      if (a === 'gtest') {
        const out = $('#gtestout', m);
        const key = $('#skey', m).value.trim() || BUILTIN_KEY;
        const lines = [];
        const show = (t) => { lines.push(t); out.textContent = lines.join('\n'); };
        if (!key) return show('Enter an API key first.');
        show(`Key: ${key.slice(0, 6)}…${key.slice(-4)} (${key.length} characters${/\s/.test($('#skey', m).value) ? ', had spaces which were removed' : ''})`);
        const call = async (label, url, opts) => {
          try {
            const r = await fetch(url, opts);
            const j = await r.json().catch(() => ({}));
            show(`${r.ok ? '✓' : '✗'} ${label}: HTTP ${r.status}${j.error ? ' · ' + (j.error.status || '') + ' · ' + j.error.message : ''}`);
            return r.ok ? j : null;
          } catch (err) { show(`✗ ${label}: could not connect (${err.message})`); return null; }
        };
        const anyId = S.data && (S.data.places.find((p) => p.id && S.gc.has(p.id)) || S.data.places.find((p) => p.id));
        if (anyId) await call('Places API (New), place details', 'https://places.googleapis.com/v1/places/' + encodeURIComponent(anyId.id), { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'id,displayName' } });
        for (const [label, body] of [['Map Tiles, road map session', { mapType: 'roadmap', language: 'en-GB', region: 'GB' }], ['Map Tiles, satellite session', { mapType: 'satellite', language: 'en-GB', region: 'GB' }]]) {
          const j = await call(label, 'https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          if (j && j.session) {
            try {
              const r = await fetch(`https://tile.googleapis.com/v1/2dtiles/1/1/0?session=${j.session}&key=${encodeURIComponent(key)}`);
              const e = r.ok ? null : await r.json().catch(() => null);
              show(`${r.ok ? '✓' : '✗'}   one map tile: HTTP ${r.status}${e && e.error ? ' · ' + e.error.message : ''}`);
            } catch (err) { show('✗   one map tile: could not connect'); }
          }
        }
        const bad = lines.find((l) => l.startsWith('✗'));
        const old = m.querySelector('#gtesthelp'); if (old) old.outerHTML = '';
        if (bad) { const d = document.createElement('div'); d.id = 'gtesthelp'; d.className = 'small'; d.style.marginTop = '6px'; d.innerHTML = '<b>What to do:</b> ' + googleWhy(bad); out.after(d); }
        show(bad ? 'Done. Something failed: see What to do below.' : 'Done. Everything works.');
        return;
      }
      if (a === 'phone-backup') { m.remove(); return backupNow(); }
      if (a === 'pack-export') { $('#bkmsg', m).textContent = 'Packing…'; try { const r = await X.exportPack(); $('#bkmsg', m).textContent = `Saved ${r.file} (${(r.bytes / 1e6).toFixed(1)} MB) to your Downloads.`; } catch (err) { $('#bkmsg', m).textContent = err.message; } }
      if (a === 'backup-export') { const r = X.exportBackup(); $('#bkmsg', m).textContent = `Saved ${r.names} renames, ${r.manual} entries you added and ${r.google} Google places to your Downloads.`; }
      if (a === 'backup-import') {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
        inp.onchange = async () => { try { const r = await X.importBackup(inp.files[0]); $('#bkmsg', m).textContent = `Restored ${r.names} renames, ${r.manual} entries you added and ${r.google} Google places.`; render(); drawStrip(); status(); } catch (err) { $('#bkmsg', m).textContent = err.message; } };
        inp.click();
      }
      if (a === 'forget') {
        if (!confirmInline(e.target, (ON_PHONE ? 'Tap' : 'Click') + ' again to delete everything this app has stored: timeline, names, merges, entries you added, photo dates, Google details and the link to your save file (the file itself stays on disk)')) return;
        if (DEMO) return exitDemo();
        await forgetAll();
        location.hash = ''; location.reload();
      }
    });
  }
  async function forgetAll() {
    clearTimeout(SaveFile.timer); SaveFile.ready = false; SaveFile.handle = null;
    await DB.req('kv', 'readwrite', (st) => st.clear());
    await DB.req('gplaces', 'readwrite', (st) => st.clear());
    try { indexedDB.deleteDatabase('mytimeline-thumbs'); indexedDB.deleteDatabase('mytimeline-tiles'); } catch {}
  }
  function confirmInline(btn, msg) {
    if (btn.dataset.armed) return true;
    btn.dataset.armed = 1; btn.textContent = (ON_PHONE ? 'Tap' : 'Click') + ' again to confirm'; btn.title = msg; btn.style.color = '#b91c1c';
    return false;
  }

  function offerSaveFile() {
    const m = modal(`<h2>Keep a save file?</h2><p>MyTimeline keeps your timeline and changes in this browser's storage, which can be wiped (clearing browsing data, cleanup tools, a different browser). Choose a file, for example in Documents or OneDrive, and everything is also saved there a few seconds after each change. If the app ever opens empty, reopen that file.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button data-act="close">Not now</button><button class="primary" data-act="choose">Choose save file…</button></div>`);
    m.addEventListener('click', async (e) => {
      const a = e.target.dataset.act;
      if (a === 'close') m.remove();
      if (a === 'choose') { try { await SaveFile.choose(); m.remove(); } catch (err) { if (err.name !== 'AbortError') alert(err.message); } }
    });
  }
  function showWelcome(again, problem, about) {
    document.getElementById('welcome')?.remove();
    const w = document.createElement('div');
    w.id = 'welcome';
    const notes = `${DB.memory ? '<div class="note">This browser isn\'t letting MyTimeline save anything when opened this way, so you\'ll need to open your file each time. A save file (.mtl) opens much faster than Timeline.json.</div>' : ''}
      ${problem ? `<div class="note" style="color:#b91c1c">${esc(problem)} Open your save file or Timeline.json to carry on.</div>` : ''}
      ${!again && SaveFile.handle ? `<div class="note"><b>Your save file:</b> ${esc(SaveFile.handle.name)} <button class="primary" id="reopen">Reopen it</button><div class="small muted">Everything you'd done is in it: timeline, names, merges, entries and photo dates.</div></div>` : ''}`;
    const dropHtml = `<div class="drop" id="drop"><div style="font-size:28px">📂</div><p>${ON_PHONE ? 'Pick your Timeline.json or a MyTimeline save file (.mtl)' : 'Drop Timeline.json or a MyTimeline save file (.mtl) here, or'}</p>${again ? '<p class="small muted" style="margin-top:-6px">Saved places from Google Takeout (Saved Places.json and your saved lists as .csv) can be dropped here too.</p>' : ''}<button class="primary" id="pick">Choose file…</button>${SaveFile.supported() ? ' <button id="opensave">Open save file (.mtl)…</button>' : ''}<input type="file" id="file" class="hidden"><p id="prog" class="small muted"></p></div>`;
    if (again && !about) {
      w.innerHTML = `<div class="dialog"><h2>Open a timeline</h2>
        <p>Open a new <b>Timeline.json</b> exported from Google Maps, or a <b>MyTimeline save file</b> (.mtl). A save file replaces everything with what's in it. With a Timeline.json, your names, merges and entries are kept unless you tick below.</p>${notes}${dropHtml}
        <label class="small" style="display:block;margin:4px 0 4px"><input type="checkbox" id="mergein"> <b>Add to my current timeline</b> instead of replacing it: for a second export, such as one from an iPhone alongside your Android one. Days in the new file replace the same days in the old.</label>
        <label class="small" style="display:block;margin:4px 0 10px"><input type="checkbox" id="fresh"> Start fresh: forget the current timeline, names, merges, entries and save file link first (for someone else's timeline)</label>
        <div style="text-align:right"><button id="wclose">Cancel</button></div></div>`;
    } else {
      w.classList.add('landing');
      const feat = (i, t, d) => `<div class="feat"><div class="fi">${i}</div><b>${t}</b><p>${d}</p></div>`;
      w.innerHTML = `<div class="lp">
        ${about && S.data ? '<button class="lpclose" id="wclose" title="Close">✕</button>' : ''}
        <section class="hero">
          <div class="logo-big">◉</div>
          <h1>Your life on a map, kept on your ${DEVICE}</h1>
          <p class="lead">MyTimeline turns the location history Google Maps saved on your phone into an explorable story: where you lived, where you worked, every trip and holiday, and each day's journeys. It runs entirely on this ${DEVICE}, with no account and no upload.</p>
          ${notes}
          <div id="how" class="getstarted">
          <h2>Get started</h2>
          <ol class="steps">
            <li><b>Export your timeline on your phone.</b> In Google Maps, tap your profile picture → <b>Settings</b> → <b>Location &amp; privacy</b> (on iPhone: <b>Personal content</b>) → <b>Export Timeline data</b>. ${ON_PHONE ? `Save the <b>Timeline.json</b> to your ${DEVICE} (for example in Files or Downloads).</li>
            <li><b>Open it here.</b> Tap <b>Choose file…</b> below and pick it. A big file takes up to a minute the first time.</li>
            <li><b>Keep it safe.</b> Add MyTimeline to your home screen, and now and then use <b>⋯ More → Back up now</b> to keep a copy of everything in Files or Drive.</li>
            <li><b>Optional:</b> in <b>⋯ More → Settings</b>, add your photos to see them on the days and places they were taken.</li>
          </ol>
          <p class="small muted">Tips: pinch the timeline to zoom, tap any bar to open that home, job or trip, drag the panel up or down over the map, and swipe it left or right to move between days.</p>` : `Save the <b>Timeline.json</b> and copy it to this computer.</li>
            <li><b>Open it here.</b> Drop it on the box below or click <b>Choose file…</b>. A big file takes up to a minute the first time.</li>
            <li><b>Choose a save file.</b> Click <b>💾 Save to file</b> in the top bar so your work is always kept on disk.</li>
            <li><b>Optional:</b> in <b>⚙ Settings</b>, add your photos folder to see your pictures on the days and places they were taken.</li>
          </ol>
          <p class="small muted">Tips: scroll the mouse wheel over the timeline to zoom, click any bar to open that home, job or trip, press <b>/</b> to search, and use ← → to move between days. The <b>?</b> button explains the colours.</p>`}
          </div>
          ${dropHtml}
          ${hasDemo() ? `<div class="demotry"><button id="trydemo">▶ Try it with sample data</button><span class="small muted">Explore three made-up years of someone's life to see how it works. Your own data isn't touched.</span></div>` : ''}
        </section>
        <section>
          <h2>What you can do</h2>
          <div class="feats">
            ${feat('🏠', 'Homes, jobs and trips found for you', 'It works out where you lived and worked over the years and picks out every trip, from day trips to holidays abroad, shown as coloured bars on a scrollable timeline.')}
            ${feat('🗓️', 'Every day, stop by stop', 'Open any day to see where you went and how: driving, walking, train or flights, with the route drawn green at the start of the day to red at the end.')}
            ${feat('▶️', 'Replay a day or trip', 'Watch your journey play back on the map, with stops named and your photos popping up where and when you took them.')}
            ${feat('🔎', 'Search anywhere', 'Find every visit to a town, country or place, and see how often and when you were there.')}
            ${feat('📷', 'Your photos in context', 'Point it at a folder of photos (such as a Google Photos Takeout) and they appear on the days, trips and places they were taken.')}
            ${feat('📊', 'Stats and memories', 'Miles travelled, flights, countries by year, and an "on this day" look back at past years.')}
            ${feat('✏️', 'Fill in the gaps', 'Add homes, jobs, holidays and events from before your tracking started, rename places, and combine duplicates.')}
            ${feat('🗺️', 'Maps that work offline', 'Google\'s map and satellite view when you\'re online, and a built-in map that works with no internet at all.')}
          </div>
        </section>
        <section class="split">
          <div>
            <h2>🔒 Private and offline</h2>
            <ul>
              <li>Your timeline is read and stored <b>only on this ${DEVICE}</b>. Nothing is uploaded and there's no account.</li>
              <li>It works with <b>no internet</b>, using the built-in map and town names.</li>
              <li>Google's map and place names only receive place IDs and the map areas you view, never your timeline.</li>
              <li>Your photos are read from your folder and never leave it.</li>
            </ul>
          </div>
          <div>
            <h2>💾 Never lose your work</h2>
            <ul>${ON_PHONE ? `
              <li>Add MyTimeline to your <b>home screen</b>: it opens like an app, works with no signal, and your ${DEVICE} keeps its data.</li>
              <li>Use <b>⋯ More → Back up now</b> to keep a copy of everything (timeline, renames, entries you added, photo dates) in Files, Drive or an email to yourself. MyTimeline reminds you once a month.</li>
              <li>To restore, or to carry on on a computer, open that file with <b>Choose file…</b>.</li>
            ` : `
              <li>Use <b>💾 Save to file</b> (top bar) to choose a save file (.mtl), for example in Documents or OneDrive.</li>
              <li>Everything is written to it a few seconds after each change: your timeline, renames, merges, added entries, Google details and photo dates.</li>
              <li>If the app ever opens empty, open that file and you're back where you left off. The same file opens on your phone.</li>
            `}</ul>
          </div>
        </section>
      </div>`;
    }
    document.body.appendChild(w);
    w.load = (f) => load(f);
    if ($('#howlink', w)) $('#howlink', w).onclick = (e) => { e.preventDefault(); $('#how', w).scrollIntoView({ behavior: 'smooth' }); };
    if ($('#totop', w)) $('#totop', w).onclick = () => $('#file', w).click();
    if ($('#trydemo', w)) $('#trydemo', w).onclick = () => (DEMO ? (w.remove(), go('')) : startDemo());
    const fileIn = $('#file', w);
    $('#pick', w).onclick = () => fileIn.click();
    if ($('#wclose', w)) $('#wclose', w).onclick = () => w.remove();
    fileIn.multiple = true;
    if ($('#mergein', w) && $('#fresh', w)) { $('#mergein', w).onchange = () => { if ($('#mergein', w).checked) $('#fresh', w).checked = false; }; $('#fresh', w).onchange = () => { if ($('#fresh', w).checked) $('#mergein', w).checked = false; }; }
    fileIn.onchange = () => { const fs = [...fileIn.files]; if (fs.length > 1 || (fs[0] && /\.csv$/i.test(fs[0].name))) return loadSaved(fs); fs[0] && load(fs[0]); };
    // opening a save file through the file picker also makes it the file that keeps being saved to
    const fromHandle = async (h) => {
      if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') await h.requestPermission({ mode: 'readwrite' }).catch(() => {});
      SaveFile.handle = h; await DB.put('kv', 'saveHandle', h).catch(() => {});
      await load(await h.getFile(), true);
    };
    if ($('#opensave', w)) $('#opensave', w).onclick = async () => { try { const [h] = await window.showOpenFilePicker({ id: 'mytimeline-save', types: [{ description: 'MyTimeline save file', accept: { 'application/octet-stream': ['.mtl'] } }] }); await fromHandle(h); } catch (e) { if (e.name !== 'AbortError') $('#prog', w).textContent = e.message; } };
    if ($('#reopen', w)) $('#reopen', w).onclick = async () => { try { await fromHandle(SaveFile.handle); } catch (e) { $('#prog', w).textContent = e.message; } };
    const drop = $('#drop', w);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const fs = [...e.dataTransfer.files]; if (fs.length > 1 || (fs[0] && /\.csv$/i.test(fs[0].name))) return loadSaved(fs); fs[0] && load(fs[0]); };
    // Saved places from Takeout (Saved Places.json, lists as .csv): added to the current timeline
    async function loadSaved(files) {
      const prog = $('#prog', w);
      if (!S.data) { prog.innerHTML = '<span style="color:#b91c1c">Those are saved places from Google Maps. Open your Timeline.json (or save file) first, then add them here or in Settings.</span>'; return; }
      try {
        const r = await Sv.importFiles(files);
        prog.innerHTML = Sv.summary(r);
        setBase(); Sv.link();
        setTimeout(() => { w.remove(); go('saved'); }, 1500);
      } catch (e) { prog.innerHTML = `<span style="color:#b91c1c">${esc(e.message)}</span>`; }
    }
    async function load(f, isSaveFile) {
      const prog = $('#prog', w);
      clearTimeout(SaveFile.timer);
      if (DEMO) {
        // the demo has its own storage; take the file across to the real app and open it there
        prog.textContent = 'Leaving the demo…';
        await new Promise((res) => { const q = indexedDB.open('mytimeline', 1); q.onupgradeneeded = () => { q.result.createObjectStore('kv'); q.result.createObjectStore('gplaces'); }; q.onsuccess = () => { const tx = q.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(f, 'pendingImport'); tx.oncomplete = tx.onerror = () => { q.result.close(); res(); }; }; q.onerror = res; });
        return exitDemo();
      }
      try {
        if ($('#fresh', w) && $('#fresh', w).checked) {
          prog.textContent = 'Clearing the old timeline…';
          await forgetAll();
          S.names = {}; S.merges = {}; S.gc = new Map(); await M.load(); await Sv.load(); await X.loadPhotos().catch(() => {});
          SaveFile.ready = true; S.data = null;
        }
        if (/\.csv$/i.test(f.name || '')) return loadSaved([f]);
        prog.textContent = `Reading ${(f.size / 1e6).toFixed(0)} MB…`;
        const head = new Uint8Array(await f.slice(0, 2).arrayBuffer());
        let data;
        if (head[0] === 0x1f && head[1] === 0x8b) {
          prog.textContent = 'Unpacking…';
          const r = await X.importPack(f);
          data = r.data;
        } else {
          const text = await f.text();
          prog.textContent = 'Parsing…';
          await new Promise((r) => setTimeout(r, 30));
          const j = JSON.parse(text);
          if (Sv.isSavedJson(j)) return loadSaved([f]);
          if (j && j.app === 'MyTimeline') {
            if (!S.data) throw new Error('That is a names backup. Open your Timeline.json (or a phone pack) first, then restore the backup in Settings.');
            await X.importBackup(f); w.remove(); render(); return;
          }
          data = Core.parse(j);
          if (S.data && $('#mergein', w) && $('#mergein', w).checked) {
            prog.textContent = 'Adding it to your timeline…';
            await new Promise((r) => setTimeout(r, 30));
            const before = S.data.visits.length;
            data = Core.merge(S.data, data);
            prog.textContent = `Added: ${data.addedDays.toLocaleString()} days from the new file, ${(data.visits.length - before).toLocaleString()} more visits in total.`;
          }
        }
        prog.textContent = 'Finding homes, workplaces and trips…';
        await new Promise((r) => setTimeout(r, 30));
        prepare(data);
        await DB.put('kv', 'data', data);
        w.remove();
        location.hash = '#/';
        render();
        status();
        SaveFile.show();
        if (isSaveFile) SaveFile.write(false);
        if (!DEMO && !isSaveFile && !appTitle()) await askTitle();
        if (!settings.key && !isSaveFile) openSettings(true); // its Save file section offers the same choice
        else { G.autoName(); if (!SaveFile.handle && SaveFile.supported() && !isSaveFile) offerSaveFile(); }
      } catch (e) {
        prog.innerHTML = `<span style="color:#b91c1c">${esc(e.message)}</span>`;
      }
    }
  }

  // ---------------- events ----------------
  let pAnchor = null, pAnchorPath = ''; // the photo a shift-click selects from
  // From / To date pairs (adding or editing an entry, changing a home, job or trip's dates): the To picker opens on
  // the From date and won't go before it, and moving From past To brings To along
  const TO_FROM = { md1: 'md0', pd1: 'pd0' };
  // ---- Date boxes you can scroll: day / month / year parts that you click to highlight ----
  // The browser's own date box doesn't say which part is highlighted, so on a computer with a mouse each date box
  // is shown as three parts of our own. Click a part (or Tab / ← → to it) to highlight it; the mouse wheel and the
  // ↑ ↓ keys change only that part; typing numbers fills it; 📅 opens the usual calendar. The real date input stays
  // underneath, so everything that reads or watches it works as before.
  // date order for the date boxes: UK (day first, the default) or US (month first), set in Settings
  const dparts = () => (settings.dateOrder === 'us' ? ['month', 'day', 'year'] : ['day', 'month', 'year']).flatMap((t, k) => (k ? [{ lit: '/' }, { t }] : [{ t }]));
  const valueDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const todayIso = () => { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())).toISOString().slice(0, 10); };
  function stepIso(iso, part, dir) {
    const [y, m, d] = iso.split('-').map(Number);
    let t;
    if (part === 'year') t = Date.UTC(y + dir, m - 1, Math.min(d, new Date(Date.UTC(y + dir, m, 0)).getUTCDate()));
    else if (part === 'month') { const nm = m - 1 + dir; t = Date.UTC(y, nm, Math.min(d, new Date(Date.UTC(y, nm + 1, 0)).getUTCDate())); }
    else t = Date.UTC(y, m - 1, d + dir);
    return new Date(t).toISOString().slice(0, 10);
  }
  function enhanceDate(inp) {
    if (inp.dataset.dbox || matchMedia('(pointer: coarse)').matches) return; // phones keep their own date wheels
    inp.dataset.dbox = '1';
    const box = document.createElement('span');
    box.className = 'dbox'; box.tabIndex = -1;
    box.innerHTML = dparts().map((p) => (p.lit ? `<span class="dlit">${esc(p.lit)}</span>` : `<span class="dseg" data-seg="${p.t}" tabindex="0" title="Click, then scroll or use ↑ ↓"></span>`)).join('') + '<button type="button" class="dcal" tabindex="-1" title="Open the calendar">📅</button>';
    inp.parentNode.insertBefore(box, inp);
    box.appendChild(inp);
    inp.classList.add('dhidden'); inp.tabIndex = -1;
    const segs = [...box.querySelectorAll('.dseg')];
    let cur = null, typed = '';
    const show = () => {
      const v = valueDesc.get.call(inp), [y, m, d] = v ? v.split('-') : [];
      for (const sg of segs) { const t = sg.dataset.seg; sg.textContent = v ? (t === 'year' ? y : t === 'month' ? m : d) : t === 'year' ? 'yyyy' : t === 'month' ? 'mm' : 'dd'; sg.classList.toggle('empty', !v); }
    };
    // code that sets .value on the input (pre-filling, the To-after-From rules) updates the parts too
    Object.defineProperty(inp, 'value', { configurable: true, get() { return valueDesc.get.call(this); }, set(v) { valueDesc.set.call(this, v); show(); } });
    const pick = (sg) => { cur = sg ? sg.dataset.seg : null; typed = ''; segs.forEach((x) => x.classList.toggle('on', x === sg)); if (sg && document.activeElement !== sg) sg.focus({ preventScroll: true }); };
    const commit = (v) => {
      if (inp.min && v < inp.min) v = inp.min;
      if (inp.max && v > inp.max) v = inp.max;
      if (v === valueDesc.get.call(inp)) return;
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const start = () => { if (TO_FROM[inp.id]) primeTo(inp); const fr = fromFor(inp); return valueDesc.get.call(inp) || (fr && fr.value) || inp.min || todayIso(); };
    const step = (dir) => { if (!cur) return; const had = valueDesc.get.call(inp); const base = start(); commit(had ? stepIso(base, cur, dir) : base); };
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.dcal')) return;
      e.preventDefault();
      if (TO_FROM[inp.id]) primeTo(inp);
      pick(e.target.closest('.dseg') || segs.find((x) => x.dataset.seg === cur) || segs[0]);
    });
    box.querySelector('.dcal').onclick = (e) => { e.preventDefault(); if (TO_FROM[inp.id]) primeTo(inp); try { inp.showPicker(); } catch { inp.focus(); } };
    // the wheel changes the highlighted part only (or, if none is highlighted yet, the part under the pointer, which then stays highlighted)
    box.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!cur) pick(e.target.closest('.dseg') || segs[0]);
      box.acc = (box.acc || 0) + (e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY);
      if (Math.abs(box.acc) < 40) return; // trackpads send many tiny steps
      const dir = box.acc < 0 ? 1 : -1; box.acc = 0;
      step(dir);
    }, { passive: false });
    box.addEventListener('focusin', (e) => { const sg = e.target.closest('.dseg'); if (sg && cur !== sg.dataset.seg) pick(sg); });
    box.addEventListener('focusout', () => setTimeout(() => { if (!box.contains(document.activeElement)) { segs.forEach((x) => x.classList.remove('on')); cur = null; typed = ''; } }, 0));
    box.addEventListener('keydown', (e) => {
      const sg = e.target.closest('.dseg'); if (!sg) return;
      const k = segs.indexOf(sg);
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); }
      else if (e.key === 'ArrowLeft' && k > 0) { e.preventDefault(); pick(segs[k - 1]); }
      else if ((e.key === 'ArrowRight' || e.key === '/' || e.key === '-') && k < segs.length - 1) { e.preventDefault(); pick(segs[k + 1]); }
      else if (/^\d$/.test(e.key)) {
        e.preventDefault();
        typed += e.key;
        const n = cur === 'year' ? 4 : 2, [y, m, d] = start().split('-');
        const val = +typed;
        let ny = +y, nm = +m, nd = +d;
        if (cur === 'year') { if (typed.length < 4) { sg.textContent = typed.padStart(4, '·'); return; } ny = val; }
        else if (cur === 'month') { if (typed.length < n && val <= 1) { sg.textContent = typed; return; } nm = Math.min(12, Math.max(1, val)); }
        else { if (typed.length < n && val <= 3) { sg.textContent = typed; return; } nd = Math.max(1, val); }
        nd = Math.min(nd, new Date(Date.UTC(ny, nm, 0)).getUTCDate());
        commit(new Date(Date.UTC(ny, nm - 1, nd)).toISOString().slice(0, 10)); show();
        typed = ''; if (k < segs.length - 1) pick(segs[k + 1]);
      } else if (e.key === 'Enter') { e.preventDefault(); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
    });
    inp.addEventListener('change', show);
    show();
  }
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches && n.matches('input[type=date]')) enhanceDate(n); else if (n.querySelectorAll) n.querySelectorAll('input[type=date]').forEach(enhanceDate); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  const fromFor = (el) => el && el.id && TO_FROM[el.id] ? document.getElementById(TO_FROM[el.id]) : null;
  const primeTo = (to) => { const fr = fromFor(to); if (!fr || !fr.value) return; to.min = fr.value; if (!to.value || to.value < fr.value) to.value = fr.value; };
  for (const ev of ['pointerdown', 'focusin']) document.addEventListener(ev, (e) => { if (e.target && e.target.id && TO_FROM[e.target.id]) primeTo(e.target); }, true);
  document.addEventListener('change', (e) => {
    const id = e.target && e.target.id, toId = id && Object.keys(TO_FROM).find((k) => TO_FROM[k] === id);
    if (!toId) return;
    const to = document.getElementById(toId); if (!to || !e.target.value) return;
    to.min = e.target.value;
    if (to.value && to.value < e.target.value) to.value = e.target.value;
  }, true);
  document.addEventListener('click', async (e) => {
    const cell = e.target.closest('.pcell');
    if (cell && longPressed) { longPressed = false; return; } // the press-and-hold menu is open
    if (cell && (e.target.closest('.pchk') || e.ctrlKey || e.metaKey || e.shiftKey || cell.closest('.pgal.has-sel'))) {
      // Shift-click: everything between the last photo clicked and this one takes the state of that first photo.
      // The first photo is remembered by its file, so it still works after the grid redraws (thumbnails, Show all)
      // and across the day-by-day galleries on a trip or dates page.
      const g = cell.closest('.pgal');
      const all = e.shiftKey ? [...(cell.closest('#side') || document).querySelectorAll('.pcell')] : [];
      const anchor = e.shiftKey && pAnchor ? (pAnchor.isConnected ? pAnchor : all.find((c) => c.dataset.path && c.dataset.path === pAnchorPath)) : null;
      const i = all.indexOf(cell), a0 = anchor ? all.indexOf(anchor) : -1;
      const touched = new Set([g]);
      if (e.shiftKey && a0 >= 0 && a0 !== i) { const on = anchor.classList.contains('sel'); for (let k = Math.min(a0, i); k <= Math.max(a0, i); k++) { all[k].classList.toggle('sel', on); touched.add(all[k].closest('.pgal')); } }
      else cell.classList.toggle('sel');
      if (!e.shiftKey || a0 < 0) { pAnchor = cell; pAnchorPath = cell.dataset.path || ''; }
      if (e.shiftKey && window.getSelection) window.getSelection().empty();
      for (const t of touched) if (t) { t.allSel = false; pselCount(t); }
      return;
    }
    if (cell) { X.openLightbox(galleries[cell.dataset.gal], +cell.dataset.i); return; }
    const t = e.target.closest('[data-go],[data-act],[data-cat],img[data-big]');
    if (!t) return;
    if (t.closest('#modal')) return; // the settings dialog handles its own buttons
    if (t.matches('img[data-big]')) {
      const lb = document.createElement('div');
      lb.id = 'lightbox';
      lb.innerHTML = '<img>';
      lb.onclick = () => lb.remove();
      document.body.appendChild(lb);
      const rec = S.gc.get(t.dataset.pid);
      const ph = rec.photos.find((x) => x.name === t.dataset.big);
      G.photoUrl(t.dataset.pid, ph, 1600).then((u) => ($('img', lb).src = u)).catch(() => ($('img', lb).src = t.src));
      return;
    }
    if (t.dataset.cat) { S.cats[t.dataset.cat] = !S.cats[t.dataset.cat]; LS.setItem('mt.cats', JSON.stringify(S.cats)); drawLegend(); render(); return; }
    if (t.dataset.go !== undefined && !t.dataset.act) { go(t.dataset.go); return; }
    const a = t.dataset.act;
    if (a === 'back') history.back();
    if (a === 'ask-help') { t.closest('.askfoot').insertAdjacentHTML('afterend', `<h3>Questions you can ask</h3>${askChips()}<div class="small muted">Add a year or “this year”, “last month”, “since 2020” to most of them. Everything is worked out on this device.</div>`); t.remove(); return; }
    if (a === 'grab') { grabScreen(+t.dataset.d); return; }
    if (a === 'replay') { if (!X.replay(+t.dataset.t0, +t.dataset.t1, +t.dataset.sec)) alertInline(t, 'Not enough location points to replay.'); }
    if (a === 'photo-reconnect') { if (await X.reconnect()) render(); }
    if (a === 'photo-folder') openSettings(false);
    if (a === 'pz') { stepThumb(+t.dataset.z); return; }
    if (a === 'pm-all' || a === 'pm-clear') { const g = t.closest('.pgal'); g.allSel = a === 'pm-all'; g.querySelectorAll('.pcell').forEach((c) => c.classList.toggle('sel', a === 'pm-all')); pselCount(g); return; }
    if (a === 'pm-move' || a === 'pm-hide') { const g = t.closest('.pgal'); const r = t.getBoundingClientRect(); if (a === 'pm-hide') return photoHide(g); return photoMenu(g, r.left, r.bottom + 4, true); }
    if (a === 'photo-undo') { await X.undoMove(lastPhotoMove); lastPhotoMove = null; $('#toast') && $('#toast').remove(); rerenderKeep(); return; }
    if (a === 'photo-goto') { $('#toast') && $('#toast').remove(); go('day/' + isoDay(+t.dataset.d)); return; }
    if (a === 'psort') {
      LS.setItem('mt.psort', LS.getItem('mt.psort') === 'desc' ? 'asc' : 'desc');
      const sc = side(), top = sc.scrollTop;
      document.querySelectorAll('.pgal').forEach((g) => {
        const list = galleries[g.dataset.gal]; if (!list) return;
        const shown = g.querySelector('[data-act="gal-more"]') ? +g.dataset.limit : 100000;
        const wrap = document.createElement('div'); wrap.innerHTML = X.galleryHtml(list, g.dataset.title, shown);
        const ng = wrap.firstElementChild; if (!ng) return; g.replaceWith(ng); X.hydratePhotos(ng);
      });
      sc.scrollTop = top; return;
    }
    if (a === 'gal-more') { const list = galleries[t.dataset.gal]; const wrap = document.createElement('div'); wrap.innerHTML = X.galleryHtml(list, 'All photos', 100000); const grid = wrap.querySelector('.pgrid'); const old = t.previousElementSibling; const sc = side(), top = sc.scrollTop; old.replaceWith(grid); t.remove(); sc.scrollTop = top; requestAnimationFrame(() => { sc.scrollTop = top; }); X.hydratePhotos(grid.parentElement); }
    if (a && a.startsWith('m-')) return M.act(a, t);
    if (a && a.startsWith('sv-')) return Sv.act(a, t);
    if (a === 'merge') { await mergePlace(t.dataset.from.split(',').map(Number), +t.dataset.into); render(); return; }
    if (a === 'pd-save' || a === 'pd-reset') {
      const k = 'pd:' + t.dataset.key, [kind, orig] = t.dataset.key.split(':');
      if (a === 'pd-reset') delete S.names[k];
      else {
        const v0 = dayFromIso($('#pd0').value), v1 = dayFromIso($('#pd1').value);
        if (!isFinite(v0) || !isFinite(v1) || v1 < v0) { $('#pdmsg').textContent = 'The end date needs to be on or after the start.'; $('#pdmsg').style.color = '#b91c1c'; return; }
        S.names[k] = v0 + ',' + v1;
      }
      await DB.put('kv', 'names', S.names);
      prepare(S.data);
      const arr = kind === 'h' ? S.A.homes : kind === 't' ? S.A.trips : S.A.works, x = arr.find((y) => y.k === +orig);
      S.suggest = null; drawStrip();
      if (x) { location.replace('#/' + (kind === 'h' ? 'home' : kind === 't' ? 'trip' : 'work') + '/' + x.i); render(); } else render();
      return;
    }
    if (a === 'ws-toggle') { const k = 'ws:' + t.dataset.d0; if (S.names[k] === '1') delete S.names[k]; else S.names[k] = '1'; await DB.put('kv', 'names', S.names); S.searchIdx = null; render(); drawStrip(); return; }
    if (a === 'unmerge') { await unmergePlace(+t.dataset.p); render(); return; }
    if (a === 'day') go('day/' + isoDay(+t.dataset.d));
    if (a === 'ev' && S.dayCtx) S.dayCtx.isolate(+t.dataset.i);
    if (a === 'dayall' && S.dayCtx) S.dayCtx.drawAll();
    if (a === 'grefresh') {
      const p = +t.dataset.p;
      try { if (G.paused()) throw new QuotaError(); await G.details(S.data.places[p].id, true); } catch (err) { alertInline(t, err.message); return; }
      S.searchIdx = null; render();
    }
    if (a === 'rename') {
      const key = t.dataset.key;
      const span = document.createElement('span');
      span.innerHTML = `<input type="text" value="${esc(t.dataset.cur)}" style="width:70%"> <button class="primary">Save</button> <button>Reset</button>`;
      t.replaceWith(span);
      const inp = $('input', span); inp.focus(); inp.select();
      const save = async (v) => { if (v) S.names[key] = v; else delete S.names[key]; await DB.put('kv', 'names', S.names); S.searchIdx = null; render(); };
      span.querySelectorAll('button')[0].onclick = () => save(inp.value.trim());
      span.querySelectorAll('button')[1].onclick = () => save('');
      inp.onkeydown = (ev) => { if (ev.key === 'Enter') save(inp.value.trim()); if (ev.key === 'Escape') render(); };
    }
  });
  function alertInline(el, msg) { const s = document.createElement('div'); s.className = 'small'; s.style.color = '#b91c1c'; s.textContent = msg; el.after(s); }

  function wireStrip() {
    const sc = $('#strip .scroll');
    sc.addEventListener('wheel', (e) => {
      // scroll wheel zooms around the mouse; Shift + wheel (or a sideways trackpad swipe) scrolls along
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // native sideways scroll
      e.preventDefault();
      if (e.shiftKey) { sc.scrollLeft += e.deltaY; return; }
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomStrip(Math.max(0.5, Math.min(2, Math.exp(-dy * 0.0018))), e.clientX - sc.getBoundingClientRect().left);
    }, { passive: false });
    // click and hold, then drag, to pan the timeline left and right (a plain click still opens things)
    let pan = null, justPanned = false;
    sc.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0 || sc.scrollWidth <= sc.clientWidth + 1) return;
      pan = { x: e.clientX, left: sc.scrollLeft, id: e.pointerId, moved: false };
    });
    sc.addEventListener('pointermove', (e) => {
      if (!pan || e.pointerId !== pan.id) return;
      const dx = e.clientX - pan.x;
      if (!pan.moved && Math.abs(dx) < 5) return;
      if (!pan.moved) { pan.moved = true; sc.setPointerCapture(pan.id); sc.classList.add('panning'); }
      sc.scrollLeft = pan.left - dx;
    });
    const endPan = () => { if (!pan) return; if (pan.moved) { justPanned = true; setTimeout(() => (justPanned = false), 0); } sc.classList.remove('panning'); pan = null; };
    sc.addEventListener('pointerup', endPan);
    sc.addEventListener('pointercancel', endPan);
    sc.addEventListener('click', (e) => { if (justPanned) { e.stopPropagation(); e.preventDefault(); } }, true);
    const grabbable = () => sc.classList.toggle('grab', sc.scrollWidth > sc.clientWidth + 1);
    new ResizeObserver(grabbable).observe($('#strip .inner'));
    // the first or last few pixels of a bar jump to its first or last day (handy for starting the next entry there)
    const EDGE = 8;
    const edgeOf = (bar, e) => { if (!bar || bar.dataset.d0 == null) return ''; const r = bar.getBoundingClientRect(); if (r.width < EDGE * 3) return ''; const x = e.clientX - r.left; return x <= EDGE ? 'l' : x >= r.width - EDGE ? 'r' : ''; };
    const inner = $('#strip .inner');
    let edgeBar = null;
    inner.addEventListener('mousemove', (e) => {
      const bar = e.target.closest('.bar'), side = edgeOf(bar, e);
      if (edgeBar && (edgeBar !== bar || !side)) { edgeBar.classList.remove('edge-l', 'edge-r'); edgeBar.title = edgeBar.dataset.tip || edgeBar.title; edgeBar = null; }
      if (bar && side) {
        if (!bar.dataset.tip) bar.dataset.tip = bar.title;
        bar.classList.toggle('edge-l', side === 'l'); bar.classList.toggle('edge-r', side === 'r');
        bar.title = `Go to its ${side === 'l' ? 'first' : 'last'} day: ${fmtDay(+bar.dataset[side === 'l' ? 'd0' : 'd1'])}`;
        edgeBar = bar;
      }
    });
    inner.addEventListener('mouseleave', () => { if (edgeBar) { edgeBar.classList.remove('edge-l', 'edge-r'); edgeBar = null; } });
    // instant date tooltip and highlight under the cursor: whole months when zoomed out, single days when zoomed in
    const DAY_MODE_PPD = 4;
    let tip = null;
    const monthCount = (y, mo) => { let n = 0; const dc = daysWithData(); for (let d = Date.UTC(y, mo, 1) / DAY, e = Date.UTC(y, mo + 1, 1) / DAY; d < e; d++) n += dc.get(d) || 0; return n; };
    const hideHover = () => { if (tip) tip.hidden = true; const h = $('#hovhl'); if (h) h.remove(); };
    inner.addEventListener('mousemove', (e) => {
      if (!S.data || !S.stripX || e.buttons || e.target.closest('.bar, .lifemk')) return hideHover();
      const x = e.clientX - inner.getBoundingClientRect().left;
      const d = Math.floor(x / ppd + S.stripD0);
      const dt = new Date(d * DAY), y = dt.getUTCFullYear(), mo = dt.getUTCMonth();
      const dayMode = ppd >= DAY_MODE_PPD;
      const a = dayMode ? d : Date.UTC(y, mo, 1) / DAY, b = dayMode ? d + 1 : Date.UTC(y, mo + 1, 1) / DAY;
      let h = $('#hovhl');
      if (!h) { h = document.createElement('div'); h.id = 'hovhl'; inner.appendChild(h); }
      h.style.left = S.stripX(a) + 'px'; h.style.width = Math.max(1, S.stripX(b) - S.stripX(a)) + 'px';
      const n = dayMode ? daysWithData().get(d) || 0 : monthCount(y, mo);
      const np = dayMode ? X.photosInDay(d).length : X.photosBetween(Date.UTC(y, mo, 1), Date.UTC(y, mo + 1, 1)).filter((p) => p.approx !== 'year').length;
      if (!tip) { tip = document.createElement('div'); tip.id = 'striptip'; document.body.appendChild(tip); }
      tip.innerHTML = `<b>${dayMode ? fmtDayLong(d) : MONTHS[mo] + ' ' + y}</b><span>${n ? `${n.toLocaleString()} visit${n === 1 ? '' : 's'}` : 'No location history'}${np ? ` · <span class="tipph">📷 ${np.toLocaleString()} photo${np === 1 ? '' : 's'}</span>` : ''}</span>`;
      tip.hidden = false;
      const r = $('#strip').getBoundingClientRect();
      tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 6, Math.max(6, e.clientX - tip.offsetWidth / 2)) + 'px';
      tip.style.top = r.bottom + 4 + 'px';
    });
    inner.addEventListener('mouseleave', hideHover);
    inner.addEventListener('click', (e) => {
      const bar = e.target.closest('.bar');
      const side = edgeOf(bar, e);
      if (side) { e.stopPropagation(); return go('day/' + isoDay(+bar.dataset[side === 'l' ? 'd0' : 'd1'])); }
      if (bar) return go(bar.dataset.go);
      const pa = e.target.closest('.pact');
      if (pa && ppd < DAY_MODE_PPD) { hideHover(); return go('day/' + isoDay(+pa.dataset.pd)); } // the first day with photos in that month
      if (ppd >= DAY_MODE_PPD) { hideHover(); return go('day/' + isoDay(Math.floor((e.clientX - inner.getBoundingClientRect().left) / ppd + S.stripD0))); } // zoomed in: exactly the day under the cursor
      const x = e.clientX - $('#strip .inner').getBoundingClientRect().left;
      let d = Math.round(x / ppd + S.stripD0);
      const dc = daysWithData();
      for (let k = 0; k < 400 && !dc.has(d); k++) d = dc.has(d + k) ? d + k : dc.has(d - k) ? d - k : d;
      go('day/' + isoDay(d));
    });
    $('#zin').onclick = () => zoomStrip(1.6);
    $('#zout').onclick = () => zoomStrip(0.625);
    $('#zfit').onclick = () => { ppd = 0; drawStrip(); };
    window.addEventListener('resize', () => { const old = ppd; ppd = 0; drawStrip(); ppd = Math.max(ppd, old); drawStrip(); });
  }

  // ---------------- boot ----------------
  // If anything stops the app loading, still show the open screen (never a blank page with no way in)
  const rescue = (why) => { if (!S.data && !document.getElementById('welcome')) { try { showWelcome(false, why); } catch (e) { console.error(e); } } };
  window.addEventListener('error', (e) => setTimeout(() => rescue('Something went wrong while loading (' + (e.message || 'error') + ').'), 500));
  window.addEventListener('unhandledrejection', (e) => setTimeout(() => rescue('Something went wrong while loading (' + ((e.reason && e.reason.message) || e.reason || 'error') + ').'), 500));
  setTimeout(() => rescue("MyTimeline didn't finish loading your saved data."), 8000);
  // photo grid size: thumbnails at least this wide; more fit per row as the panel widens (up to 10)
  const THUMBS = [48, 64, 80, 110, 150, 210];
  const thumbPx = () => { const v = +LS.getItem('mt.thumb'); return THUMBS.includes(v) ? v : 80; };
  const applyThumb = () => document.documentElement.style.setProperty('--thumb', thumbPx() + 'px');
  const stepThumb = (z) => { const i = Math.max(0, Math.min(THUMBS.length - 1, THUMBS.indexOf(thumbPx()) + z)); LS.setItem('mt.thumb', THUMBS[i]); applyThumb(); };
  // ---------------- phones ----------------
  // body.phone: narrow screens, and phones held sideways. Upright (body.sheet) there's no top bar: a tab bar along the
  // bottom, a slim timeline strip you tap open, and the panel is a sheet you drag up and down over a full-height map.
  // Sideways (body.land) the panel and the map sit side by side. Desktop windows wider than 820px are untouched.
  const PHONE_Q = '(max-width: 820px), (pointer: coarse) and (max-height: 520px)';
  const isPhone = () => document.body.classList.contains('phone');
  const isSheet = () => document.body.classList.contains('sheet');
  const SNAPS = [0.3, 0.55, 0.92]; // sheet heights, as a share of the space between the strip and the tab bar
  const GRIP = 26;
  let sheetF = SNAPS.includes(+LS.getItem('mt.sheet')) ? +LS.getItem('mt.sheet') : 0.55;
  // how much of the map the sheet covers, in pixels (capped, so framing a day never squeezes the map to nothing)
  function sheetCover() {
    const m = document.querySelector('main');
    if (!isSheet() || !m || m.classList.contains('full')) return 0;
    return Math.round(Math.min(m.clientHeight * sheetF + GRIP, m.clientHeight * 0.62));
  }
  function setSheet(f, keep) {
    sheetF = Math.max(0.12, Math.min(0.92, f));
    const m = document.querySelector('main');
    m.style.setProperty('--sheet-h', (sheetF * 100).toFixed(2) + '%');
    m.style.setProperty('--sheet-cover', (isSheet() && !m.classList.contains('full') ? Math.round(m.clientHeight * sheetF + GRIP) : 0) + 'px');
    if (keep) LS.setItem('mt.sheet', sheetF);
    const b = $('#mapsize');
    if (b && isSheet()) b.textContent = sheetF > 0.35 ? '⤢ Bigger map' : '☰ Show list';
    else if (b) b.textContent = document.body.classList.contains('mapbig') ? '⤡ Smaller map' : '⤢ Bigger map';
  }
  const nearestSnap = (f, v) => {
    if (v > 0.9) return SNAPS.find((s) => s > f + 0.02) || SNAPS.at(-1); // a quick flick goes on to the next stop
    if (v < -0.9) return [...SNAPS].reverse().find((s) => s < f - 0.02) || SNAPS[0];
    return SNAPS.reduce((a, s) => (Math.abs(s - f) < Math.abs(a - f) ? s : a));
  };

  function applyPhone() {
    const b = document.body, was = b.className;
    const on = matchMedia(PHONE_Q).matches, land = on && innerWidth > innerHeight && innerHeight <= 520;
    b.classList.toggle('phone', on); b.classList.toggle('land', land); b.classList.toggle('sheet', on && !land);
    if (!on) b.classList.remove('searching');
    $('#q').placeholder = on ? 'Search, or ask “last visit to…”' : 'Search a place or date, or ask a question…  ( / )';
    setSheet(sheetF);
    if (b.className !== was && map) setTimeout(() => map.invalidateSize({ pan: false }), 60);
  }

  function wirePhone() {
    const body = document.body, mainEl = document.querySelector('main'), sideEl = side();
    let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(applyPhone, 80); });
    matchMedia(PHONE_Q).addEventListener('change', applyPhone);
    // ---- the sheet: drag its handle (or tap it to step through the heights) ----
    const grip = document.createElement('div'); grip.id = 'sheetgrip'; grip.title = 'Drag up or down';
    mainEl.appendChild(grip);
    let drag = null;
    const startDrag = (y) => { drag = { y0: y, f0: sheetF, last: y, t: performance.now(), v: 0, moved: false }; body.classList.add('sheetmove'); };
    const moveDrag = (y) => {
      const h = mainEl.clientHeight, now = performance.now();
      if (Math.abs(y - drag.y0) > 5) drag.moved = true;
      drag.v = ((drag.last - y) / h) / Math.max(1, now - drag.t) * 1000; drag.last = y; drag.t = now;
      setSheet(drag.f0 + (drag.y0 - y) / h);
    };
    const endDrag = () => {
      body.classList.remove('sheetmove');
      if (!drag.moved) { const i = SNAPS.findIndex((s) => s >= sheetF - 0.02); setSheet(SNAPS[(i + 1) % SNAPS.length] || SNAPS[0], true); }
      else setSheet(nearestSnap(sheetF, drag.v), true);
      drag = null;
    };
    grip.addEventListener('pointerdown', (e) => { e.preventDefault(); grip.setPointerCapture(e.pointerId); startDrag(e.clientY); });
    grip.addEventListener('pointermove', (e) => { if (drag) moveDrag(e.clientY); });
    grip.addEventListener('pointerup', () => drag && endDrag());
    grip.addEventListener('pointercancel', () => drag && endDrag());
    // pulling down on the panel when it's scrolled to the top drags the sheet down too
    let pull = null;
    sideEl.addEventListener('touchstart', (e) => { pull = isSheet() && e.touches.length === 1 && sideEl.scrollTop <= 0 ? { y: e.touches[0].clientY, x: e.touches[0].clientX, on: false } : null; }, { passive: true });
    sideEl.addEventListener('touchmove', (e) => {
      if (!pull) return;
      const t = e.touches[0], dy = t.clientY - pull.y, dx = t.clientX - pull.x;
      if (!pull.on) {
        if (dy > 10 && dy > Math.abs(dx) * 1.5 && sideEl.scrollTop <= 0) { pull.on = true; startDrag(pull.y); }
        else if (Math.abs(dx) > 10 || dy < -6) { pull = null; return; }
      }
      if (pull && pull.on) { e.preventDefault(); moveDrag(t.clientY); }
    }, { passive: false });
    const endPull = () => { if (pull && pull.on && drag) endDrag(); pull = null; };
    sideEl.addEventListener('touchend', endPull, { passive: true });
    sideEl.addEventListener('touchcancel', endPull, { passive: true });
    // the map's "Bigger map" button lowers the sheet, and raises it again
    const ms = $('#mapsize');
    if (ms) { const orig = ms.onclick; ms.onclick = (e) => { if (!isSheet()) return orig(e); setSheet(sheetF > 0.35 ? SNAPS[0] : SNAPS[1], true); }; }

    // ---- the slim timeline strip: tap the labels on the left to open it ----
    const lab = $('#strip .lanes-label');
    const chev = document.createElement('div'); chev.className = 'stripchev'; chev.textContent = '▾';
    lab.appendChild(chev);
    lab.addEventListener('click', (e) => {
      if (!isPhone()) return;
      e.stopPropagation(); e.preventDefault();
      const open = $('#strip').classList.toggle('open');
      chev.textContent = open ? '▴' : '▾';
      setTimeout(() => { map.invalidateSize({ pan: false }); setSheet(sheetF); }, 230);
    }, true);

    // ---- the tab bar ----
    const tb = $('#tabbar');
    tb.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]'); if (!b) return;
      const t = b.dataset.tab;
      if (t !== 'more') closeMore();
      if (t === 'home') { body.classList.remove('searching'); go(''); }
      else if (t === 'stats') { body.classList.remove('searching'); if (S.data) go('stats'); }
      else if (t === 'search') { body.classList.add('searching'); const q = $('#q'); q.focus(); q.select(); phoneSync(); }
      else if (t === 'add') $('#btnAdd').click();
      else if (t === 'more') (document.getElementById('moremenu') ? closeMore() : openMore());
    });
    $('#qcancel').onclick = () => { const q = $('#q'); q.value = ''; q.blur(); body.classList.remove('searching'); if (location.hash.startsWith('#/search')) go(''); phoneSync(); };
    $('#q').addEventListener('blur', () => setTimeout(() => { if (!location.hash.startsWith('#/search') && !$('#q').value.trim()) { body.classList.remove('searching'); phoneSync(); } }, 150));

    // ---- swipe the panel left or right: next / previous day (or trip, home or job) ----
    let sw = null;
    const scrollsSideways = (el) => { for (; el && el !== sideEl; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };
    const swipeTarget = (dir) => { // dir +1: next, -1: previous
      const m = location.hash.match(/^#\/day\/(\d{4}-\d\d-\d\d)/);
      if (m) return () => go('day/' + isoDay(dayFromIso(m[1]) + dir));
      const b = document.querySelector(`#side .tripnav button[data-act="day"]:${dir < 0 ? 'first-child' : 'last-child'}`);
      return b && !b.disabled ? () => b.click() : null;
    };
    sideEl.addEventListener('touchstart', (e) => {
      sw = null;
      if (!isPhone() || e.touches.length !== 1) return;
      const t = e.target;
      if (t.closest && t.closest('.pgrid, .pgal, input, select, textarea, .replayctl, #pmenu')) return;
      if (scrollsSideways(t)) return;
      if (!swipeTarget(1) && !swipeTarget(-1)) return;
      sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, dx: 0, t: performance.now() };
    }, { passive: true });
    sideEl.addEventListener('touchmove', (e) => {
      if (!sw || (pull && pull.on)) return;
      const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (!sw.on) {
        if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) sw.on = true;
        else if (Math.abs(dy) > 10) { sw = null; return; }
      }
      if (sw.on) { e.preventDefault(); sw.dx = dx; sideEl.classList.add('swiping'); sideEl.style.transform = `translateX(${dx * 0.55}px)`; sideEl.style.opacity = String(1 - Math.min(0.35, Math.abs(dx) / 600)); }
    }, { passive: false });
    const endSwipe = () => {
      if (!sw) return;
      const s = sw; sw = null;
      sideEl.classList.remove('swiping'); sideEl.style.transform = ''; sideEl.style.opacity = '';
      if (!s.on) return;
      const fast = Math.abs(s.dx) / Math.max(1, performance.now() - s.t) > 0.5;
      if (Math.abs(s.dx) < 70 && !(fast && Math.abs(s.dx) > 35)) return;
      const f = swipeTarget(s.dx < 0 ? 1 : -1); if (f) f();
    };
    sideEl.addEventListener('touchend', endSwipe, { passive: true });
    sideEl.addEventListener('touchcancel', endSwipe, { passive: true });

    addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
    applyPhone();
  }

  // called after every render: which tab is lit, whether Add shows, the Suggestions count, the search bar
  function phoneSync() {
    const tb = $('#tabbar'); if (!tb) return;
    const h = location.hash.replace(/^#\/?/, ''), body = document.body;
    if (h.startsWith('search/')) body.classList.add('searching');
    else if (document.activeElement !== $('#q')) body.classList.remove('searching');
    const searching = body.classList.contains('searching');
    tb.querySelector('[data-tab=home]').classList.toggle('on', !h && !searching);
    tb.querySelector('[data-tab=stats]').classList.toggle('on', h.startsWith('stats') && !searching);
    tb.querySelector('[data-tab=search]').classList.toggle('on', searching);
    tb.querySelector('[data-tab=add]').hidden = $('#btnAdd').hidden;
    const sb = $('#btnSuggest .badge'), badge = tb.querySelector('[data-tab=more] .badge');
    badge.hidden = !sb || $('#btnSuggest').hidden; badge.textContent = sb ? sb.textContent : '';
    setSheet(sheetF);
    if (S.data && !phoneSync.nudged) { phoneSync.nudged = true; setTimeout(phoneNudge, 4000); }
  }

  // ---- the More menu: everything that was in the top bar ----
  function closeMore() { const m = document.getElementById('moremenu'); if (m) { m.remove(); document.removeEventListener('pointerdown', closeMore.away, true); } }
  function openMore() {
    closeMore();
    const vis = (id) => { const b = $('#' + id); return b && !b.hidden; };
    const t = settings.theme || 'auto';
    const items = [
      ['📅', 'Latest day', () => $('#btnToday').click(), !!S.data],
      ['📷', 'Suggestions' + ($('#btnSuggest .badge') ? `<span class="badge">${esc($('#btnSuggest .badge').textContent)}</span>` : ''), () => go('suggest'), vis('btnSuggest')],
      ['💾', esc($('#savestat').textContent.replace(/^💾\s*/, '')), () => $('#savestat').click(), vis('savestat')],
      ['📦', 'Back up now', () => backupNow(), !!S.data && !DEMO],
      ['📂', DEMO ? 'Use my own timeline' : 'Open a timeline or save file', () => $('#btnOpen').click(), true],
      [t === 'dark' ? '🌙' : t === 'light' ? '☀' : '📱', `Theme: ${t === 'auto' ? THEME_AUTO.replace('Follow', 'follow') : t}`, () => { $('#btnTheme').click(); openMore(); }, true],
      ['🎨', 'What the colours mean', () => $('#btnLegend').click(), true],
      ['⚙', 'Settings', () => $('#btnSettings').click(), true],
      ['📲', 'Add to home screen', () => installCard(true), /^https?:$/.test(location.protocol) && !standalone()],
      ['ℹ', 'About MyTimeline', () => showWelcome(true, null, true), true],
    ].filter((x) => x[3]);
    const m = document.createElement('div'); m.id = 'moremenu'; m.setAttribute('role', 'menu');
    m.innerHTML = items.map(([i, l], k) => `<button data-k="${k}"><span class="mi">${i}</span><span>${l}</span></button>`).join('');
    document.body.appendChild(m);
    m.onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; closeMore(); items[+b.dataset.k][2](); };
    closeMore.away = (e) => { if (!m.contains(e.target) && !e.target.closest('[data-tab=more]')) closeMore(); };
    setTimeout(() => document.addEventListener('pointerdown', closeMore.away, true), 0);
  }

  // ---------------- keeping your data safe on a phone ----------------
  // Phones can't keep a save file updated, so everything lives in the browser's storage. Safari can clear a website's
  // storage after a week without a visit, but not a home-screen app's; so offer the home screen, and a monthly backup.
  let installEvt = null;
  const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const snoozed = (k) => +LS.getItem(k) > Date.now();
  const snooze = (k, days) => LS.setItem(k, Date.now() + days * DAY);
  function phoneCard(html, buttons) {
    document.querySelectorAll('.phonecard').forEach((c) => c.remove());
    const c = document.createElement('div'); c.className = 'phonecard'; c.setAttribute('role', 'dialog');
    c.innerHTML = `<div>${html}</div><div class="pcbtns">${buttons.map(([k, l, cls]) => `<button data-pc="${k}" class="${cls || ''}">${l}</button>`).join('')}</div>`;
    document.body.appendChild(c);
    return new Promise((res) => { c.onclick = (e) => { const b = e.target.closest('[data-pc]'); if (!b) return; c.remove(); res(b.dataset.pc); }; });
  }
  async function installCard(force) {
    if (!/^https?:$/.test(location.protocol) || standalone()) return false;
    if (!force && (!ON_PHONE || snoozed('mt.installSnooze'))) return false;
    const how = installEvt ? '' : ON_IOS ? ` Tap <span class="share-ico">⬆</span> <b>Share</b> in Safari, then <b>Add to Home Screen</b>.` : ' Open the browser menu (⋮) and choose <b>Add to Home screen</b> or <b>Install app</b>.';
    const r = await phoneCard(`<b>Keep MyTimeline on your home screen.</b> It opens like an app and works with no signal, and your ${DEVICE} won't clear your timeline the way it can for a website you haven't opened for a while.${how}`,
      installEvt ? [['later', 'Not now'], ['install', 'Install', 'primary']] : [['later', 'Not now'], ['ok', 'OK', 'primary']]);
    if (r === 'install' && installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch {} installEvt = null; }
    snooze('mt.installSnooze', r === 'later' ? 21 : 90);
    return true;
  }
  function lastBackupText() {
    const t = +LS.getItem('mt.lastBackup');
    if (!t) return 'No backup yet.';
    const d = Math.floor((Date.now() - t) / DAY);
    return 'Last backup ' + (d < 1 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : d < 60 ? Math.round(d / 7) + ' weeks ago' : Math.round(d / 30.4) + ' months ago') + '.';
  }
  // Packs everything into one .mtl file, then offers it to the phone's share sheet (Save to Files, Drive, email) or
  // saves it to Downloads. The pack is made first so the Share tap is fresh: phones only share straight after a tap.
  async function backupNow() {
    if (!S.data) return;
    toast('Packing your timeline…');
    let out;
    try { out = await X.buildPack(); } catch (e) { toast('Couldn’t make the backup: ' + esc(e.message || e)); return; }
    $('#toast') && $('#toast').remove();
    const name = `${fileBase()} ${new Date().toISOString().slice(0, 10)}.mtl`;
    const file = new File([out], name, { type: 'application/octet-stream' });
    const canShare = !!(navigator.canShare && (() => { try { return navigator.canShare({ files: [file] }); } catch { return false; } })());
    const mb = (out.size / 1e6).toFixed(1);
    const r = await phoneCard(`<b>Your backup is ready</b> (${esc(name)}, ${mb} MB). It holds everything: your timeline, renames, entries you added, Google details and photo dates. ${canShare ? 'Share it to Files, Drive or an email to yourself.' : 'It goes to your Downloads.'} To restore it, open it with <b>Choose file…</b>.`,
      [['cancel', 'Cancel'], ...(canShare ? [['share', 'Share…', 'primary'], ['save', 'Download']] : [['save', 'Download', 'primary']])]);
    if (r === 'cancel') return;
    if (r === 'share') { try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name === 'AbortError') return; toast('Couldn’t share it, so it was downloaded instead.'); r === 'share' && dl(); } }
    else dl();
    function dl() { const a = document.createElement('a'); a.href = URL.createObjectURL(out); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
    LS.setItem('mt.lastBackup', Date.now());
  }
  // a few seconds after the app opens on a phone: one card at most, the home screen first, then a backup reminder
  async function phoneNudge() {
    if (DEMO || !S.data) return;
    // wait until nothing else is on screen (the import summary, a dialog), checking again for a few minutes
    if (document.getElementById('modal') || document.getElementById('welcome') || document.getElementById('lightbox')) { phoneNudge.tries = (phoneNudge.tries || 0) + 1; if (phoneNudge.tries < 40) setTimeout(phoneNudge, 5000); return; }
    if (!LS.getItem('mt.firstSeen')) LS.setItem('mt.firstSeen', Date.now());
    if (await installCard(false)) return;
    if (SaveFile.handle || !(ON_PHONE || !SaveFile.supported()) || snoozed('mt.backupSnooze')) return;
    const last = +LS.getItem('mt.lastBackup'), first = +LS.getItem('mt.firstSeen');
    const due = last ? Date.now() - last > 30 * DAY : Date.now() - first > 3 * DAY;
    if (!due) return;
    const r = await phoneCard(`<b>Time for a backup?</b> On a ${DEVICE}, your timeline and everything you've changed live only in this browser. ${lastBackupText()}`, [['later', 'Later'], ['go', 'Back up now', 'primary']]);
    if (r === 'go') backupNow(); else snooze('mt.backupSnooze', 7);
  }
  // ---------- touch: no zooming the whole page; pinch works on the map, the timeline strip, photo grids and the photo viewer ----------
  let lastPhotoMove = null;
  const pselPicked = (g) => { const list = galleries[g.dataset.gal] || []; return g.allSel ? list : [...g.querySelectorAll('.pcell.sel')].map((c) => galleries[c.dataset.gal][+c.dataset.i]).filter(Boolean); };
  function pselCount(g) {
    const n = g.allSel ? (galleries[g.dataset.gal] || []).length : g.querySelectorAll('.pcell.sel').length;
    g.classList.toggle('has-sel', n > 0);
  }
  // right-click (or press and hold) on photos: move them to another day, or hide them
  let longPressed = false;
  function photoMenu(g, x, y, moveNow) {
    $('#pmenu') && $('#pmenu').remove();
    const picked = pselPicked(g), n = picked.length;
    if (!n) return;
    const m = document.createElement('div'); m.id = 'pmenu';
    const what = n === 1 ? 'this photo' : `${n.toLocaleString()} photos`;
    const items = () => `<button data-pm="move">📅 Move ${what} to another day…</button><button data-pm="hide">🙈 Hide ${what}</button>${n === 1 ? '<button data-pm="open">🔍 Open</button>' : ''}<hr><button data-pm="all">Select all in this section</button><button data-pm="clear">Clear selection</button>`;
    const form = () => `<div class="pmform"><b>Move ${what} to</b><input type="date" class="pmday" value="${isoDay(Math.floor(picked[0].t / DAY))}">${new Set(picked.map((p) => Math.floor(p.t / DAY))).size > 1 ? '<label><input type="checkbox" class="pmkeep" checked> keep the gaps between days</label><div class="small muted">Ticked: the earliest goes to this day and the rest keep their spacing. Unticked: all go on this day.</div>' : ''}<div style="display:flex;gap:6px;justify-content:flex-end"><button data-pm="cancel">Cancel</button><button class="primary" data-pm="go">Move</button></div></div>`;
    m.innerHTML = moveNow ? form() : items();
    document.body.appendChild(m);
    const place = () => { m.style.left = Math.max(6, Math.min(window.innerWidth - m.offsetWidth - 6, x)) + 'px'; m.style.top = Math.max(6, Math.min(window.innerHeight - m.offsetHeight - 6, y)) + 'px'; };
    place();
    const close = () => { m.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc_); };
    const away = (e) => { if (!m.contains(e.target)) close(); };
    const esc_ = (e) => { if (e.key === 'Escape') close(); };
    setTimeout(() => { document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc_); }, 0);
    m.onclick = async (e) => {
      const b = e.target.closest('[data-pm]'); if (!b) return;
      const k = b.dataset.pm;
      if (k === 'move') { m.innerHTML = form(); place(); $('.pmday', m).focus(); return; }
      if (k === 'cancel') return close();
      if (k === 'open') { close(); return X.openLightbox(galleries[g.dataset.gal], galleries[g.dataset.gal].indexOf(picked[0])); }
      if (k === 'all' || k === 'clear') { close(); g.allSel = k === 'all'; g.querySelectorAll('.pcell').forEach((c) => c.classList.toggle('sel', k === 'all')); return pselCount(g); }
      if (k === 'hide') { close(); return photoHide(g); }
      if (k === 'go') {
        const day = dayFromIso($('.pmday', m).value); if (!isFinite(day)) return;
        const keep = $('.pmkeep', m) ? $('.pmkeep', m).checked : true;
        close();
        const r = await X.movePhotos(picked.map((p) => p.path), day, keep);
        lastPhotoMove = r; rerenderKeep();
        toast(`Moved ${r.n.toLocaleString()} photo${r.n === 1 ? '' : 's'} to ${fmtDay(day)}.`, '<button class="link" data-act="photo-undo">Undo</button> <button class="link" data-act="photo-goto" data-d="' + day + '">Go to that day</button>');
      }
    };
  }
  async function photoHide(g) {
    const picked = pselPicked(g); if (!picked.length) return;
    const r = await X.hidePhotos(picked.map((p) => p.path));
    lastPhotoMove = r; rerenderKeep();
    toast(`Hid ${r.n.toLocaleString()} photo${r.n === 1 ? '' : 's'}. Settings → Photos can show them again.`, '<button class="link" data-act="photo-undo">Undo</button>');
  }
  const rerenderKeep = () => { const sc = side(), top = sc.scrollTop; render(); sc.scrollTop = top; };
  function wirePhotoMenu() {
    document.addEventListener('contextmenu', (e) => {
      const cell = e.target.closest && e.target.closest('.pcell'); if (!cell || !cell.closest('.pgal')) return;
      e.preventDefault();
      const g = cell.closest('.pgal');
      if (!cell.classList.contains('sel')) { if (!g.classList.contains('has-sel')) g.querySelectorAll('.pcell.sel').forEach((c) => c.classList.remove('sel')); cell.classList.add('sel'); g.allSel = false; pselCount(g); }
      photoMenu(g, e.clientX, e.clientY);
    });
    let lp = null;
    document.addEventListener('touchstart', (e) => {
      const cell = e.touches.length === 1 && e.target.closest && e.target.closest('.pcell'); if (!cell) return;
      const t = e.touches[0], x = t.clientX, y = t.clientY;
      lp = { x, y, timer: setTimeout(() => { longPressed = true; lp = null; const g = cell.closest('.pgal'); if (!cell.classList.contains('sel')) { cell.classList.add('sel'); g.allSel = false; pselCount(g); } photoMenu(g, x, y); }, 550) };
    }, { passive: true });
    const cancel = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
    document.addEventListener('touchmove', (e) => { if (lp && Math.hypot(e.touches[0].clientX - lp.x, e.touches[0].clientY - lp.y) > 10) cancel(); }, { passive: true });
    document.addEventListener('touchend', () => { cancel(); setTimeout(() => (longPressed = false), 400); }, { passive: true });
  }
  function toast(msg, actions) {
    $('#toast') && $('#toast').remove();
    const d = document.createElement('div'); d.id = 'toast'; d.innerHTML = `<span>${msg}</span> ${actions || ''} <button class="link" data-close>✕</button>`;
    d.querySelector('[data-close]').onclick = () => d.remove();
    document.body.appendChild(d);
    setTimeout(() => d.isConnected && d.remove(), 20000);
  }
  const tdist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  function wireTouch() {
    // iPhone Safari ignores user-scalable=no, so stop its page-zoom gestures outside the map and the photo viewer
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => { if (!e.target.closest || !e.target.closest('#map, #lightbox')) e.preventDefault(); }, { passive: false });
    // timeline strip: pinch to zoom around the fingers. While the fingers are down the strip is only stretched
    // (redrawing it would remove the element being touched, which stops the touch events); it's redrawn when they lift.
    const sc = $('#strip .scroll'), inner = $('#strip .inner');
    let p0 = 0, pf = 1, pcx = 0;
    sc.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { p0 = tdist(e.touches); pf = 1; const r = sc.getBoundingClientRect(); pcx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left; inner.style.transformOrigin = (sc.scrollLeft + pcx) + 'px 0'; } }, { passive: true });
    sc.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !p0) return;
      e.preventDefault();
      pf = tdist(e.touches) / p0;
      inner.style.transform = `scaleX(${pf})`;
    }, { passive: false });
    const endPinch = () => { if (!p0) return; p0 = 0; inner.style.transform = ''; if (Math.abs(pf - 1) > 0.03) zoomStrip(pf, pcx); };
    sc.addEventListener('touchend', (e) => { if (e.touches.length < 2) endPinch(); }, { passive: true });
    sc.addEventListener('touchcancel', endPinch, { passive: true });
    // photo grids: pinch out for bigger photos (fewer per row), in for smaller
    let g0 = 0;
    document.addEventListener('touchstart', (e) => { if (e.touches.length === 2 && e.target.closest && e.target.closest('.pgrid')) g0 = tdist(e.touches); }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!g0 || e.touches.length !== 2) return;
      e.preventDefault();
      const f = tdist(e.touches) / g0;
      if (f > 1.3) { stepThumb(1); g0 = tdist(e.touches); } else if (f < 0.77) { stepThumb(-1); g0 = tdist(e.touches); }
    }, { passive: false });
    document.addEventListener('touchend', (e) => { if (e.touches.length < 2) g0 = 0; }, { passive: true });
  }
  function startDemo() {
    try { sessionStorage.setItem('mt.demo', '1'); } catch { alert('This browser won\'t open the demo when the file is opened this way.'); return; }
    const del = indexedDB.deleteDatabase(DEMO_DB); // always start from a fresh copy
    del.onsuccess = del.onerror = del.onblocked = () => { location.hash = '#/'; location.reload(); };
  }
  function exitDemo() {
    try { sessionStorage.removeItem('mt.demo'); } catch {}
    if (DB.db) DB.db.close();
    const del = indexedDB.deleteDatabase(DEMO_DB);
    del.onsuccess = del.onerror = del.onblocked = () => { location.hash = ''; location.reload(); };
  }
  async function loadDemo() {
    // the single-file version carries the sample inline; the website fetches it as its own file
    const blob = window.MT_DEMO ? new Blob([Uint8Array.from(atob(window.MT_DEMO), (c) => c.charCodeAt(0))]) : await (await fetch(demoUrl())).blob();
    const { data } = await X.importPack(blob);
    await DB.put('kv', 'data', data);
    return data;
  }
  function demoBar() {
    const b = document.createElement('div');
    b.id = 'demobar';
    document.body.classList.add('demo');
    b.innerHTML = `<span class="dlong">👀 <b>Sample data.</b> You're exploring a made-up timeline for "Sam" (Manchester, then Edinburgh, 2023 to 2025, plus entries added by hand back to 2017). Try anything: changes vanish when you leave.</span><span class="dshort">👀 <b>Sample data</b> (made up). Changes vanish when you leave.</span><button id="demoexit" class="primary"><span class="lbl">Leave demo and use my own timeline</span><span class="dshort">Use my own</span></button>`;
    $('#app').insertBefore(b, $('#strip'));
    $('#demoexit').onclick = exitDemo;
  }
  async function boot() {
    try { initMap(); } catch (e) { console.error('map', e); }
    X = MTExtras({ S, DB, LS, Core, prepare, routeCasing, esc, DAY, localDay, km, settings, saveSettings, galleries, color, MONTHS,
      map: () => map, layer: () => layer, clearMap, render, go, side, backBar, rowHtml, placeName, periodTitle, where,
      visitsInDays, routeInRange, visitLL, placeKey, visitName, daysWithData, fmtDay, fmtDayLong, fmtMonth, fmtTime, isoDay, fileBase: () => fileBase(), M: () => M, Sv: () => Sv });
    M = MTManual({ homesChain: (k) => homesChain(k), periodTitle, S, DB, esc, DAY, fold, settings, G, modal, go, render, side, backBar, rowHtml, clearMap, fit, revealInStrip, daysWithData,
      fmtDay, fmtDayLong, fmtSpan, isoDay, dayFromIso, visitsInDays, visitName, visitLL, X: () => X, map: () => map, layer: () => layer });
    Sv = MTSaved({ S, DB, esc, settings, saveSettings, go, km, fold, G, backBar, side, clearMap, fit, map: () => map, setBase: () => setBase(), redrawMap: () => { setBase(); Sv.draw(); } });
    wireStrip();
    wireTouch();
    wirePhone();
    wirePhotoMenu();
    wireSizer();
    applyThumb();
    const hl = document.querySelector('#strip .lanes-label div');
    if (hl) { hl.classList.add('lanelink'); hl.title = 'All your homes, linked in date order'; hl.onclick = () => { const hs = S.data && homesList(); if (hs && hs.length) go(hs.at(-1).go); }; }
    let tmr;
    $('#q').addEventListener('input', (e) => { clearTimeout(tmr); tmr = setTimeout(() => { const v = e.target.value.trim(); if (v) go('search/' + v); }, 250); });
    $('#q').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.target.value.trim()) return;
      clearTimeout(tmr);
      const dq = MTDateQuery.parse(e.target.value);
      if (dq) { e.target.blur(); return go(dateRoute(dq)); } // a date goes straight there
      if (MTAsk.parse(e.target.value)) e.target.blur(); // a question: put the phone keyboard away so the answer shows
      go('search/' + e.target.value.trim());
    });
    $('#btnSettings').onclick = () => openSettings(false);
    $('#btnAdd').onclick = () => { if (!S.data) return; const m = location.hash.match(/^#\/day\/(\d{4}-\d\d-\d\d)/); const d = m && dayFromIso(m[1]); M.openEditor(null, d != null ? { d0: d, d1: d, kind: 'event' } : null); };
    $('#btnOpen').onclick = () => (DEMO ? exitDemo() : showWelcome(!!S.data));
    if (DEMO) demoBar();
    $('#savestat').onclick = async () => { if (SaveFile.moved) return showWelcome(true, `Your save file ${SaveFile.handle ? SaveFile.handle.name : ''} has moved (for example into OneDrive). Click “Open save file (.mtl)…” and pick it in its new place; the app opens it and keeps saving there.`); try { if (!SaveFile.handle) await SaveFile.choose(); else await SaveFile.write(true); } catch (e) { if (e.name !== 'AbortError') alert(e.message); } };
    $('#btnLegend').onclick = legendDialog;
    $('#btnTheme').onclick = () => { const order = ['auto', 'light', 'dark']; settings.theme = order[(order.indexOf(settings.theme || 'auto') + 1) % 3]; saveSettings(); applyTheme(); if (S.data) render(); };
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); if (S.data) render(); });
    applyTheme();
    drawLegend();
    $('#btnToday').onclick = () => S.data && go('day/' + isoDay(S.d1));
    document.addEventListener('keydown', (e) => {
      if (document.getElementById("lightbox") || document.getElementById("modal")) return; // the photo viewer and dialogs use their own keys
      if (e.target.matches('input')) return;
      const m = location.hash.match(/^#\/day\/(.+)/);
      if (m && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) go('day/' + isoDay(dayFromIso(m[1]) + (e.key === 'ArrowLeft' ? -1 : 1)));
      if (!m && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { const b = document.querySelector(`#side .tripnav button[data-act="day"]:${e.key === 'ArrowLeft' ? 'first-child' : 'last-child'}`); if (b) b.click(); }
      if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
    });
    try { S.cats = Object.assign(S.cats, JSON.parse(LS.getItem('mt.cats') || '{}')); } catch {}
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
    let data = null;
    try {
      await DB.open();
      await SaveFile.init();
      await M.load();
      await Sv.load();
      S.gc = await DB.all('gplaces');
      S.names = (await DB.get('kv', 'names')) || {};
      S.merges = (await DB.get('kv', 'merges')) || {};
      data = await DB.get('kv', 'data');
      if (DEMO && !data && hasDemo()) data = await loadDemo();
      if (!DEMO) { const pend = await DB.get('kv', 'pendingImport').catch(() => null); if (pend) { await DB.del('kv', 'pendingImport'); status(); showWelcome(!!data); return document.getElementById('welcome').load(pend); } }
      try { await X.loadPhotos(); if (X.P.stale && X.P.access === 'ok') X.redate().then(() => S.data && render()).catch(() => {}); } catch (e) { console.warn('photos', e); }
    } catch (e) {
      console.error(e);
      return showWelcome(false, 'Your saved data couldn\'t be read (' + (e.message || e) + ').');
    }
    status();
    if (!data) return showWelcome(false);
    try {
      if (Core.upgrade(data)) await DB.put('kv', 'data', data);
      prepare(data);
      render();
    } catch (e) {
      console.error(e);
      S.data = null;
      return showWelcome(false, 'Your saved timeline couldn\'t be opened (' + (e.message || e) + ').');
    }
    SaveFile.show();
    if (!DEMO) G.autoName();
    if (!DEMO && !appTitle() && !LS.getItem('mt.askedTitle')) setTimeout(() => { if (!document.getElementById('modal')) askTitle(); }, 800);
  }
  window.MT = { addTagAt: (...a) => addTagAt(...a), drawTags: () => drawTags(), demo: DEMO, startDemo, exitDemo, about: () => showWelcome(true, null, true), SaveFile, S, G, go, settings, get X() { return X; }, get M() { return M; }, get Sv() { return Sv; }, get map() { return map; }, everDots: () => (everLayer ? everLayer.getLayers() : []) };
  boot();
})();
