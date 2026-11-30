// MyTimeline core: parsing Google Timeline exports and deriving homes, workplaces and trips.
// Runs in the browser and in Node (for tests). No network access here.
const Core = (() => {
  const DAY = 86400000;

  const parseLL = (s) => {
    if (!s) return null;
    if (typeof s === 'object') {
      if ('latitudeE7' in s) return [s.latitudeE7 / 1e7, s.longitudeE7 / 1e7];
      if ('latLng' in s) return parseLL(s.latLng);
      return null;
    }
    const m = String(s).match(/(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)/);
    return m ? [+m[1], +m[2]] : null;
  };

  const offsetFromIso = (iso) => {
    const m = /([+-])(\d\d):?(\d\d)$/.exec(iso);
    if (m) return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]);
    return 0;
  };

  const km = (a, b, c, d) => {
    const r = Math.PI / 180;
    const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
  };

  const norm = (x, def) => (x ? String(x).trim().toUpperCase().replace(/[\s-]+/g, '_') : def);
  const TYPE_CODES = ['UNKNOWN', 'HOME', 'INFERRED_HOME', 'WORK', 'INFERRED_WORK', 'SEARCHED_ADDRESS', 'ALIASED_LOCATION'];

  // ---- Parse --------------------------------------------------------------
  // Supports the on-device Android export ({semanticSegments}) and the iOS export (array root).
  function parse(json) {
    let segs;
    let format;
    if (json && Array.isArray(json.semanticSegments)) { segs = json.semanticSegments; format = 'android'; }
    else if (Array.isArray(json)) { segs = json; format = 'ios'; }
    else if (json && Array.isArray(json.timelineObjects)) {
      throw new Error('This looks like one month of the older Google Takeout "Semantic Location History". This app reads the newer Timeline.json exported from the Google Maps app (Settings > Location & privacy > Export Timeline data).');
    } else throw new Error('Not a recognised Google Timeline export.');

    const placeIdx = new Map();
    const places = [];
    const visits = [];
    const moves = [];
    const paths = [];
    const memTrips = [];

    const getPlace = (id, ll) => {
      const key = id || `${ll[0].toFixed(5)},${ll[1].toFixed(5)}`;
      let i = placeIdx.get(key);
      if (i === undefined) {
        i = places.length;
        placeIdx.set(key, i);
        places.push({ id: id || null, lat: ll[0], lng: ll[1], labels: {} });
      }
      return i;
    };

    for (const sg of segs) {
      const s = Date.parse(sg.startTime);
      const e = Date.parse(sg.endTime);
      if (!isFinite(s) || !isFinite(e)) continue;
      const o = sg.startTimeTimezoneUtcOffsetMinutes ?? offsetFromIso(sg.startTime);
      if (sg.visit) {
        const tc = sg.visit.topCandidate || {};
        const ll = parseLL(tc.placeLocation);
        if (!ll) continue;
        const p = getPlace(tc.placeId || tc.placeID, ll);
        const t = norm(tc.semanticType, 'UNKNOWN');
        places[p].labels[t] = (places[p].labels[t] || 0) + 1;
        let ti = TYPE_CODES.indexOf(t);
        if (ti < 0) ti = 0;
        visits.push({ p, s, e, o, t: ti });
      } else if (sg.activity) {
        const a = parseLL(sg.activity.start);
        const b = parseLL(sg.activity.end);
        const tc = sg.activity.topCandidate || {};
        moves.push({ s, e, o, m: norm(tc.type, 'UNKNOWN'), d: +(sg.activity.distanceMeters || 0), a, b });
      } else if (sg.timelinePath) {
        const pts = [];
        for (const pt of sg.timelinePath) {
          const ll = parseLL(pt.point);
          if (!ll) continue;
          let t = pt.time ? Date.parse(pt.time) : s + (+pt.durationMinutesOffsetFromStartTime || 0) * 60000;
          pts.push([Math.round(ll[0] * 1e5) / 1e5, Math.round(ll[1] * 1e5) / 1e5, t]);
        }
        if (pts.length) paths.push({ s, e, pts });
      } else if (sg.timelineMemory && (sg.timelineMemory.trip || sg.timelineMemory.destinations)) {
        // Android: {trip: {destinations: [{identifier: {placeId}}]}}; iPhone: {destinations: [{identifier: "ChIJ…"}]}
        const tr = sg.timelineMemory.trip || sg.timelineMemory;
        const pid = (d) => d && (typeof d.identifier === 'string' ? d.identifier : d.identifier && (d.identifier.placeId || d.identifier.placeID));
        memTrips.push({ s, e, o, km: +(tr.distanceFromOriginKms || 0), dest: (tr.destinations || []).map(pid).filter(Boolean) });
      }
    }
    visits.sort((a, b) => a.s - b.s);
    moves.sort((a, b) => a.s - b.s);
    paths.sort((a, b) => a.s - b.s);
    const cleaned = cleanPaths(paths, moves);

    const routes = compactPaths(paths);
    return { format, places, visits, moves, routes, memTrips, importedAt: Date.now(), cleaned };
  }

  function cleanPaths(paths, moves) {
    // Remove GPS glitches: lone spikes and jumps faster than any plane, across the whole route in time order.
    let dropped = 0;
    {
      const seq = [];
      for (const p of paths) { p.pts.sort((x, y) => x[2] - y[2]); for (const q of p.pts) seq.push(q); }
      seq.sort((x, y) => x[2] - y[2]);
      const bad = new Set();
      const spd = (a, b) => km(a[0], a[1], b[0], b[1]) / (Math.max(60000, Math.abs(b[2] - a[2])) / 3600000); // km/h, min 1 min
      for (let pass = 0; pass < 2; pass++) {
        let prev = null;
        for (let i = 0; i < seq.length; i++) {
          const q = seq[i];
          if (bad.has(q)) continue;
          let next = null;
          for (let j = i + 1; j < seq.length; j++) if (!bad.has(seq[j])) { next = seq[j]; break; }
          if (prev && next) {
            const dpq = km(prev[0], prev[1], q[0], q[1]), dqn = km(q[0], q[1], next[0], next[1]), dpn = km(prev[0], prev[1], next[0], next[1]);
            // spike: far out and straight back again
            if (dpq > 2 && dqn > 2 && dpq + dqn > 4 * dpn + 3 && (spd(prev, q) > 200 || spd(q, next) > 200)) { bad.add(q); continue; }
          }
          // impossible speed from the last good point (faster than an airliner)
          if (prev && spd(prev, q) > 1100 && (!next || spd(q, next) > 1100 || km(prev[0], prev[1], next[0], next[1]) < km(prev[0], prev[1], q[0], q[1]) / 3)) { bad.add(q); continue; }
          prev = q;
        }
      }
      dropped = bad.size;
      for (const p of paths) p.pts = p.pts.filter((q) => !bad.has(q));
      for (let i = paths.length - 1; i >= 0; i--) if (!paths[i].pts.length) paths.splice(i, 1);
    }
    // Journeys whose start and end imply an impossible speed are glitches too (kept for timing, not drawn or counted).
    for (const m of moves) {
      if (!m.a || !m.b) continue;
      const h = Math.max(1 / 60, (m.e - m.s) / 3600000), dist = km(m.a[0], m.a[1], m.b[0], m.b[1]);
      const v = dist / h;
      if (dist > 5 && (v > 1100 || (m.m !== 'FLYING' && v > 350 && dist < 150))) m.bad = true; // long fast non-flights are probably unlabelled flights
    }

    return { points: dropped, moves: moves.filter((m) => m.bad).length };
  }

  function compactPaths(paths) {
    // Compact route points: one flat Float64Array [lat, lng, time, ...] with per-path offsets.
    let n = 0;
    for (const p of paths) n += p.pts.length;
    const pts = new Float64Array(n * 3), off = new Uint32Array(paths.length + 1), pathStart = new Float64Array(paths.length);
    let k = 0;
    paths.forEach((p, i) => {
      off[i] = k; pathStart[i] = p.s;
      for (const q of p.pts) { pts[k * 3] = q[0]; pts[k * 3 + 1] = q[1]; pts[k * 3 + 2] = q[2]; k++; }
    });
    off[paths.length] = k;
    return { pathStart, off, pts };
  }

  // ---- Merge: add a second export (say from an iPhone) to the timeline you already have --------------------
  // For every day the new file has visits on, its visits, journeys and route points replace what was there (so
  // overlapping exports don't double up); days only in the old data are kept as they were.
  function unpack(routes) {
    const { pathStart, off, pts } = routes, out = [];
    for (let i = 0; i < pathStart.length; i++) { const p = { s: pathStart[i], pts: [] }; for (let k = off[i]; k < off[i + 1]; k++) p.pts.push([pts[k * 3], pts[k * 3 + 1], pts[k * 3 + 2]]); out.push(p); }
    return out;
  }
  function merge(base, add) {
    const places = base.places.map((p) => ({ ...p, labels: { ...p.labels } }));
    const byId = new Map(), byLL = new Map();
    const llKey = (p) => p.lat.toFixed(5) + ',' + p.lng.toFixed(5);
    places.forEach((p, i) => { if (p.id) byId.set(p.id, i); byLL.set(llKey(p), i); });
    const map = add.places.map((p) => {
      let i = p.id ? byId.get(p.id) : undefined;
      if (i === undefined && !p.id) i = byLL.get(llKey(p));
      if (i === undefined) { i = places.length; places.push({ ...p, labels: { ...p.labels } }); if (p.id) byId.set(p.id, i); byLL.set(llKey(p), i); }
      else for (const [k, n] of Object.entries(p.labels || {})) places[i].labels[k] = (places[i].labels[k] || 0) + n;
      return i;
    });
    const newDays = new Set();
    for (const v of add.visits) for (let d = localDay(v.s, v.o); d <= localDay(v.e, v.o); d++) newDays.add(d);
    for (const m of add.moves) newDays.add(localDay(m.s, m.o));
    const keepOld = (s, o) => !newDays.has(localDay(s, o || 0));
    const visits = base.visits.filter((v) => keepOld(v.s, v.o)).map((v) => ({ p: v.p0 ?? v.p, s: v.s, e: v.e, o: v.o, t: v.t }))
      .concat(add.visits.map((v) => ({ p: map[v.p], s: v.s, e: v.e, o: v.o, t: v.t }))).sort((a, b) => a.s - b.s);
    const moves = base.moves.filter((m) => keepOld(m.s, m.o)).concat(add.moves).sort((a, b) => a.s - b.s);
    // route points carry no offset of their own: use the nearest visit's
    const offAt = (t) => { let lo = 0, hi = visits.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (visits[m].s < t) lo = m + 1; else hi = m; } return visits.length ? visits[Math.max(0, lo)].o : 0; };
    const paths = unpack(base.routes).filter((p) => keepOld(p.s, offAt(p.s))).concat(unpack(add.routes)).sort((a, b) => a.s - b.s);
    const seen = new Set(), memTrips = [];
    for (const t of [...(base.memTrips || []), ...(add.memTrips || [])]) { const k = t.s + '|' + t.e; if (!seen.has(k)) { seen.add(k); memTrips.push(t); } }
    const fmts = new Set([...(base.format || '').split('+'), add.format].filter(Boolean));
    return { format: [...fmts].join('+'), places, visits, moves, routes: compactPaths(paths), memTrips, importedAt: Date.now(), cleaned: true, addedDays: newDays.size };
  }

  // Data saved by an older version: apply the glitch filter once.
  function upgrade(data) {
    if (data.cleaned) return false;
    const { pathStart, off, pts } = data.routes;
    const paths = [];
    for (let i = 0; i < pathStart.length; i++) {
      const p = { s: pathStart[i], pts: [] };
      for (let k = off[i]; k < off[i + 1]; k++) p.pts.push([pts[k * 3], pts[k * 3 + 1], pts[k * 3 + 2]]);
      paths.push(p);
    }
    data.cleaned = cleanPaths(paths, data.moves);
    data.routes = compactPaths(paths);
    return true;
  }

  // ---- Reverse geocoding (offline) -----------------------------------------
  function makeGeocoder(GEO) {
    const lines = GEO.cities.split('\n');
    const grid = new Map();
    const cities = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      const [n, la, lo, code] = lines[i].split('\t');
      const lat = +la / 1e4, lng = +lo / 1e4;
      cities[i] = { n, lat, lng, code };
      const k = Math.floor(lat * 2) + ':' + Math.floor(lng * 2);
      let g = grid.get(k);
      if (!g) grid.set(k, (g = []));
      g.push(i);
    }
    const describe = (ci) => {
      const c = cities[ci];
      const cc = c.code.split('.')[0];
      const country = (GEO.countries[cc] || [cc, ''])[0];
      return { town: c.n, region: GEO.admin1[c.code] || '', country, cc, flag: (GEO.countries[cc] || ['', ''])[1] };
    };
    const lookup = function (lat, lng) {
      const gy = Math.floor(lat * 2), gx = Math.floor(lng * 2);
      let best = -1, bd = Infinity;
      for (let r = 0; r <= 2 && (best < 0 || r <= 1); r++) {
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dy), Math.abs(dx)) !== r) continue;
          const g = grid.get(gy + dy + ':' + (gx + dx));
          if (!g) continue;
          for (const i of g) {
            const c = cities[i];
            const d = (c.lat - lat) ** 2 + ((c.lng - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
            if (d < bd) { bd = d; best = i; }
          }
        }
      }
      if (best < 0) return { town: '', region: '', country: '', cc: '', flag: '' };
      return describe(best);
    };
    lookup.inBounds = (s, w, n, e, max = 400) => {
      const out = [];
      for (let y = Math.floor(s * 2); y <= Math.floor(n * 2); y++) for (let x = Math.floor(w * 2); x <= Math.floor(e * 2); x++) {
        for (const i of grid.get(y + ':' + x) || []) { const c = cities[i]; if (c.lat >= s && c.lat <= n && c.lng >= w && c.lng <= e) { out.push(c); if (out.length >= max) return out; } }
      }
      return out;
    };
    // Town search by name ("faro" or "newport, wales"); prefer: country codes to rank first
    let folded = null;
    const fold = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    lookup.search = (q, max = 8, prefer) => {
      if (!folded) folded = cities.map((c) => fold(c.n));
      const [name, ...rest] = fold(q).split(',').map((x) => x.trim());
      if (!name) return [];
      const hits = [];
      for (let i = 0; i < cities.length; i++) {
        const f = folded[i];
        const sc = f === name ? 0 : f.startsWith(name) ? 1 : f.includes(' ' + name) ? 2 : -1;
        if (sc < 0) continue;
        const d = describe(i);
        const desc = [d.region, d.country].filter(Boolean).join(', ');
        if (rest.length && !rest.every((r) => fold(desc).includes(r))) continue;
        hits.push({ sc: sc * 2 + (prefer && prefer.has(d.cc) ? 0 : 1), len: f.length, name: cities[i].n, desc: desc + (d.flag ? ' ' + d.flag : ''), lat: cities[i].lat, lng: cities[i].lng });
      }
      return hits.sort((a, b) => a.sc - b.sc || a.len - b.len).slice(0, max);
    };
    return lookup;
  }

  // ---- Analysis --------------------------------------------------------------
  // Cluster places within ~150 m into "locations" so changing place IDs for one building merge.
  // Greedy, non-chaining: busiest places become centres; others join a centre within 100 m.
  function clusterPlaces(places, weight) {
    const order = places.map((_, i) => i).sort((a, b) => weight[b] - weight[a]);
    const out = new Array(places.length);
    const cell = (v) => Math.floor(v / 0.002);
    const grid = new Map();
    for (const i of order) {
      const p = places[i];
      const cy = cell(p.lat), cx = cell(p.lng);
      let best = -1, bd = 0.1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        for (const c of grid.get(cy + dy + ':' + (cx + dx)) || []) {
          const d = km(p.lat, p.lng, places[c].lat, places[c].lng);
          if (d < bd) { bd = d; best = c; }
        }
      }
      if (best >= 0) out[i] = best;
      else {
        out[i] = i;
        const k = cy + ':' + cx;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
    return out;
  }

  const localDay = (ms, o) => Math.floor((ms + o * 60000) / DAY);
  const monthOf = (day) => { const d = new Date(day * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

  function analyse(data) {
    const { places, visits } = data;
    const P = places.length;

    // place stats
    const stats = places.map(() => ({ n: 0, ms: 0, first: Infinity, last: 0, nights: 0 }));
    for (const v of visits) {
      const st = stats[v.p];
      st.n++; st.ms += v.e - v.s;
      if (v.s < st.first) st.first = v.s;
      if (v.e > st.last) st.last = v.e;
    }

    const loc = clusterPlaces(places, stats.map((s) => s.ms));

    // labels per location
    const locLabel = new Map();
    places.forEach((p, i) => {
      const L = loc[i];
      const cur = locLabel.get(L) || { home: 0, work: 0 };
      cur.home += (p.labels.HOME || 0) + (p.labels.INFERRED_HOME || 0);
      cur.work += (p.labels.WORK || 0) + (p.labels.INFERRED_WORK || 0);
      locLabel.set(L, cur);
    });

    // nights: where were you at 03:00 local each day
    const nightLoc = new Map(); // day -> place index
    // daytime weekday hours per month per loc
    const dayHours = new Map(); // month -> Map(loc -> hours)
    const monthNights = new Map(); // month -> Map(loc -> nights)
    for (const v of visits) {
      const L = loc[v.p];
      const off = v.o * 60000;
      const ls = v.s + off, le = v.e + off;
      // nights
      const d = Math.ceil((ls - 3 * 3600000) / DAY); // first day whose 03:00 >= ls
      for (let t = d * DAY + 3 * 3600000; t <= le; t += DAY) {
        const day = Math.floor(t / DAY);
        if (!nightLoc.has(day)) {
          nightLoc.set(day, v.p);
          stats[v.p].nights++;
          const m = monthOf(day);
          if (!monthNights.has(m)) monthNights.set(m, new Map());
          const mm = monthNights.get(m);
          mm.set(L, (mm.get(L) || 0) + 1);
        }
      }
      // weekday 09:00-17:00 hours
      for (let day = Math.floor(ls / DAY); day * DAY <= le; day++) {
        const wd = new Date(day * DAY).getUTCDay();
        if (wd === 0 || wd === 6) continue;
        const a = Math.max(ls, day * DAY + 9 * 3600000), b = Math.min(le, day * DAY + 17 * 3600000);
        if (b <= a) continue;
        const m = monthOf(day);
        if (!dayHours.has(m)) dayHours.set(m, new Map());
        const mm = dayHours.get(m);
        mm.set(L, (mm.get(L) || 0) + (b - a) / 3600000);
      }
    }

    const months = [...new Set([...monthNights.keys(), ...dayHours.keys()])].sort((a, b) => a - b);

    // Representative place for a location: the member place with most time.
    const locRep = new Map();
    places.forEach((p, i) => {
      const L = loc[i];
      const r = locRep.get(L);
      if (r === undefined || stats[i].ms > stats[r].ms) locRep.set(L, i);
    });

    function runs(perMonth, minScore, maxGap = 3) {
      const out = [];
      let cur = null;
      for (const m of months) {
        const L = perMonth.get(m);
        if (L === undefined) continue;
        if (cur && cur.loc === L && m - cur.m1 <= maxGap) { cur.m1 = m; cur.score += perMonth.score.get(m); }
        else { if (cur) out.push(cur); cur = { loc: L, m0: m, m1: m, score: perMonth.score.get(m) }; }
      }
      if (cur) out.push(cur);
      return out.filter((r) => r.score >= minScore);
    }

    // homes
    const homeOfMonth = new Map(); homeOfMonth.score = new Map();
    for (const [m, mm] of monthNights) {
      let best = null, bn = 0;
      for (const [L, n] of mm) {
        const lab = locLabel.get(L);
        const ok = lab.home > 0 || n >= 15;
        if (ok && n > bn) { bn = n; best = L; }
      }
      if (best !== null && bn >= 6) { homeOfMonth.set(m, best); homeOfMonth.score.set(m, bn); }
    }
    const homeRuns = runs(homeOfMonth, 20);

    // exact start/end from nights
    const nightDays = [...nightLoc.keys()].sort((a, b) => a - b);
    const homes = homeRuns.map((r) => {
      let first = Infinity, last = -Infinity, n = 0;
      for (const d of nightDays) {
        const m = monthOf(d);
        if (m < r.m0 || m > r.m1) continue;
        if (loc[nightLoc.get(d)] === r.loc) { if (d < first) first = d; if (d > last) last = d; n++; }
      }
      return { kind: 'home', loc: r.loc, p: locRep.get(r.loc), d0: first, d1: last, nights: n };
    });
    mergeNear(homes, 0.3, 'nights');
    // Resolve overlaps between consecutive homes (moving house): later home starts after earlier ends.
    for (let i = 1; i < homes.length; i++) if (homes[i].d0 <= homes[i - 1].d1) homes[i - 1].d1 = homes[i].d0 - 1;

    function mergeNear(list, maxKm, sumKey) {
      for (let i = list.length - 1; i > 0; i--) {
        const a = list[i - 1], b = list[i];
        const pa = places[a.p], pb = places[b.p];
        if (b.d0 - a.d1 <= 45 && km(pa.lat, pa.lng, pb.lat, pb.lng) < maxKm) {
          if (b[sumKey] > a[sumKey]) { a.p = b.p; a.loc = b.loc; }
          a.d1 = Math.max(a.d1, b.d1); a[sumKey] += b[sumKey];
          list.splice(i, 1);
        }
      }
    }

    const homeAtDay = (day) => {
      let best = null, bd = Infinity;
      for (const h of homes) {
        if (day >= h.d0 && day <= h.d1) return h;
        const dd = day < h.d0 ? h.d0 - day : day - h.d1;
        if (dd < bd) { bd = dd; best = h; }
      }
      return best;
    };

    // workplaces
    const workOfMonth = new Map(); workOfMonth.score = new Map();
    for (const [m, mm] of dayHours) {
      const home = homeOfMonth.get(m);
      let best = null, bh = 0;
      for (const [L, h] of mm) {
        if (L === home) continue;
        const lab = locLabel.get(L);
        const ok = lab.work > 0 || h >= 50;
        if (ok && h > bh && lab.home === 0) { bh = h; best = L; }
      }
      if (best !== null && bh >= 6) { workOfMonth.set(m, best); workOfMonth.score.set(m, bh); }
    }
    const workRuns = runs(workOfMonth, 30, 6);
    const works = workRuns.map((r) => {
      let first = Infinity, last = -Infinity, hours = r.score;
      for (const v of visits) {
        if (loc[v.p] !== r.loc) continue;
        const d = localDay(v.s, v.o), m = monthOf(d);
        if (m < r.m0 || m > r.m1) continue;
        if (d < first) first = d;
        if (d > last) last = d;
      }
      return { kind: 'work', loc: r.loc, p: locRep.get(r.loc), d0: first, d1: last, hours: Math.round(hours) };
    });

    mergeNear(works, 2, 'hours');

    // trips: consecutive nights > 50 km from that time's home
    const placeById = new Map();
    places.forEach((p, i) => p.id && placeById.set(p.id, i));
    const awayNights = [];
    for (const d of nightDays) {
      const h = homeAtDay(d);
      if (!h) continue;
      const pi = nightLoc.get(d);
      const hp = places[h.p];
      const dist = km(hp.lat, hp.lng, places[pi].lat, places[pi].lng);
      if (dist > 50) awayNights.push({ d, p: pi, dist, h });
    }
    const trips = [];
    let cur = null;
    for (const an of awayNights) {
      if (cur && an.d - cur.lastNight <= 2) { cur.lastNight = an.d; cur.nightPlaces.push(an.p); cur.maxKm = Math.max(cur.maxKm, an.dist); }
      else {
        if (cur) trips.push(cur);
        cur = { kind: 'trip', firstNight: an.d, lastNight: an.d, nightPlaces: [an.p], maxKm: an.dist, home: an.h };
      }
    }
    if (cur) trips.push(cur);
    // A night is where you were at 03:00, so the first night away belongs to the evening before: the trip starts the day
    // you arrived somewhere far from home (usually the day before the first night) and ends the day you left the last
    // far place (usually the morning after the last night). Earlier versions were a day late at both ends.
    let fv = 0;
    for (const t of trips) {
      const hp = places[t.home.p];
      const far = (v) => km(hp.lat, hp.lng, places[v.p].lat, places[v.p].lng) > 30;
      let d0 = t.firstNight, d1 = t.lastNight;
      while (fv < visits.length && localDay(visits[fv].s, visits[fv].o) < t.firstNight - 1) fv++;
      for (let j = fv; j < visits.length; j++) {
        const v = visits[j], sd = localDay(v.s, v.o);
        if (sd > t.lastNight) break;
        if (!far(v)) continue;
        if (sd < d0) d0 = sd; // arrived the evening before (or set off and stopped on the way)
        const ed = localDay(v.e, v.o);
        if (ed > d1 && ed <= t.lastNight + 1 && (v.e + v.o * 60000) % DAY < 3 * 3600000) d1 = ed; // left after midnight
      }
      t.k = t.firstNight; // names you gave the trip are kept under this
      t.d0 = d0; t.d1 = d1; t.nights = t.nightPlaces.length;
      delete t.firstNight; delete t.lastNight;
    }
    // Add Google-detected trips (timelineMemory) that we didn't find (e.g. day trips).
    for (const mt of data.memTrips) {
      const d0 = localDay(mt.s, mt.o), d1 = localDay(mt.e, mt.o);
      const ov = trips.find((t) => t.d0 <= d1 + 1 && t.d1 >= d0 - 1);
      const dest = mt.dest.map((id) => placeById.get(id)).filter((x) => x !== undefined);
      // Google's own trip groupings can span weeks of normal life, so they never stretch our dates;
      // they only add destinations, or a short trip where we found no nights away.
      if (ov) { ov.google = true; ov.dest = [...new Set([...(ov.dest || []), ...dest])]; continue; }
      if (mt.km < 40 || d1 - d0 > 3) continue;
      trips.push({ kind: 'trip', d0, d1, nights: 0, nightPlaces: [], maxKm: mt.km, google: true, dest, home: homeAtDay(d0) });
    }
    trips.sort((a, b) => a.d0 - b.d0);
    // trip visits + flights
    let vi = 0;
    for (const t of trips) {
      const hp = t.home ? places[t.home.p] : null;
      const tv = [];
      while (vi < visits.length && localDay(visits[vi].s, visits[vi].o) < t.d0 - 1) vi++;
      for (let j = vi; j < visits.length; j++) {
        const v = visits[j];
        const d = localDay(v.s, v.o);
        if (d > t.d1) break;
        if (d < t.d0) continue;
        const pl = places[v.p];
        if (!hp || km(hp.lat, hp.lng, pl.lat, pl.lng) > 30) tv.push(v.p);
      }
      t.places = [...new Set([...tv, ...(t.dest || [])])];
      const cnt = new Map();
      for (const p of t.nightPlaces.length ? t.nightPlaces : tv) cnt.set(p, (cnt.get(p) || 0) + 1);
      t.main = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0])[0] ?? (t.dest && t.dest[0]) ?? tv[0];
      t.flights = data.moves.filter((m) => m.m === 'FLYING' && localDay(m.s, m.o) >= t.d0 - 1 && localDay(m.s, m.o) <= t.d1 + 1).length;
      t.homeP = t.home ? t.home.p : null;
      delete t.home;
    }

    return { loc, stats, homes, works, trips: trips.filter((t) => t.main !== undefined), nightLoc };
  }

  // A "gap": the phone lost its position between two fixes, so a straight line between them would be a guess.
  function isGap(a, b) {
    const d = km(a[0], a[1], b[0], b[1]), h = Math.abs(b[2] - a[2]) / 3600000;
    return (d > 2 && h > 1 / 3) || (d > 30 && d / Math.max(h, 1 / 60) > 250);
  }
  // Split [lat, lng, t] points into separate lines wherever there's a gap.
  function splitAtGaps(pts) {
    const out = [];
    let cur = [];
    for (let i = 0; i < pts.length; i++) {
      if (i && isGap(pts[i - 1], pts[i])) { if (cur.length > 1) out.push(cur); cur = []; }
      cur.push([pts[i][0], pts[i][1]]);
    }
    if (cur.length > 1) out.push(cur);
    return out;
  }

  // Display-only clean-up of noisy route points (the stored data is never changed).
  // Phones on trains or indoors report positions that hop sideways by hundreds of metres, and points that share
  // the same minute come in no particular order; drawn as-is that's a zig-zag. Per stretch between gaps:
  //  1. points with the same timestamp are put in the order that makes the shortest path,
  //  2. sharp out-and-back hops are dropped (repeated until none are left),
  //  3. what's left is lightly smoothed. The first and last point of each stretch never move.
  function smoothRoute(pts) {
    const out = [];
    let run = [];
    const flush = () => { if (run.length) out.push(...cleanRun(run)); run = []; };
    for (let i = 0; i < pts.length; i++) {
      if (i && isGap(pts[i - 1], pts[i])) flush();
      run.push(pts[i]);
    }
    flush();
    return out;
  }
  function cleanRun(run) {
    if (run.length < 3) return run;
    // 1. same-minute points: nearest-next ordering
    let a = [];
    for (let i = 0; i < run.length;) {
      let j = i; while (j < run.length && run[j][2] === run[i][2]) j++;
      const grp = run.slice(i, j);
      while (grp.length) {
        const last = a[a.length - 1];
        let bi = 0;
        if (last) { let bd = Infinity; grp.forEach((q, k) => { const d = km(last[0], last[1], q[0], q[1]); if (d < bd) { bd = d; bi = k; } }); }
        a.push(grp.splice(bi, 1)[0]);
      }
      i = j;
    }
    // 2. drop exact repeats and out-and-back hops
    a = a.filter((q, i) => !i || q[0] !== a[i - 1][0] || q[1] !== a[i - 1][1]);
    for (let pass = 0; pass < 6 && a.length > 2; pass++) {
      const keep = [a[0]];
      let changed = false;
      for (let i = 1; i < a.length - 1; i++) {
        const p = keep[keep.length - 1], q = a[i], n = a[i + 1];
        const dpq = km(p[0], p[1], q[0], q[1]), dqn = km(q[0], q[1], n[0], n[1]), dpn = km(p[0], p[1], n[0], n[1]);
        // the hop goes out and comes most of the way back (angle at q under ~60 degrees)
        if (dpq + dqn > 2 * dpn + 0.08) { changed = true; continue; }
        keep.push(q);
      }
      keep.push(a[a.length - 1]);
      a = keep;
      if (!changed) break;
    }
    // 3. light smoothing ([1 2 1] / 4, twice), endpoints fixed
    for (let pass = 0; pass < 2 && a.length > 2; pass++) {
      const b = a.map((q) => q.slice());
      for (let i = 1; i < a.length - 1; i++) {
        b[i][0] = (a[i - 1][0] + 2 * a[i][0] + a[i + 1][0]) / 4;
        b[i][1] = (a[i - 1][1] + 2 * a[i][1] + a[i + 1][1]) / 4;
      }
      a = b;
    }
    return a;
  }

  return { merge, upgrade, isGap, splitAtGaps, smoothRoute, parse, analyse, makeGeocoder, km, DAY, localDay, TYPE_CODES };
})();
if (typeof module !== 'undefined') module.exports = Core;
