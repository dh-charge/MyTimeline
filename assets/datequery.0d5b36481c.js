// Reads dates and date ranges typed in the search box, UK style (day first).
// "28 June 2013", "28th Jun 2013", "June 28 2013", "2013-06-28", "28/6/2013", "28.6.13", "June 2013", "2013-06", "2013",
// "28-30 June 2013", "28 June - 2 July 2013", "1/6/2013 - 5/7/2013", "June to August 2013", "2012 - 2014".
// Returns { d0, d1, single } in days since 1970 (UTC), or null when it isn't a date.
window.MTDateQuery = (function () {
  const DAY = 86400000;
  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const monthOf = (w) => { w = w.toLowerCase(); for (const k of Object.keys(MON)) if (w.startsWith(k) && ('january february march april may june july august september october november december'.split(' ').some((f) => f.startsWith(w)) || w === k)) return MON[k]; return undefined; };
  const yearOf = (s) => { const n = +s; if (s.length === 2) return n + (n > (new Date().getFullYear() % 100) + 1 ? 1900 : 2000); return n >= 1900 && n <= 2100 ? n : undefined; };
  // one side of a range: any of {y, m, d}, possibly missing pieces
  function part(s) {
    s = s.trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ').replace(/(\d)(st|nd|rd|th)\b/g, '$1');
    if (!s) return null;
    let m;
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s))) return { y: +m[1], m: +m[2] - 1, d: +m[3] };
    if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(s))) return { y: +m[1], m: +m[2] - 1 };
    if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/.exec(s)) || (m = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/.exec(s))) { const y = yearOf(m[3]); return y ? { y, m: +m[2] - 1, d: +m[1] } : null; }
    if ((m = /^(\d{1,2})[/.](\d{1,2})$/.exec(s))) return { m: +m[2] - 1, d: +m[1] };
    if ((m = /^(\d{1,2})[/.](\d{4})$/.exec(s))) return { y: +m[2], m: +m[1] - 1 };
    const w = s.split(' ');
    let y, mo, d;
    for (const t of w) {
      if (/^\d{4}$/.test(t) && y === undefined) { y = yearOf(t); if (y === undefined) return null; }
      else if (/^\d{1,2}$/.test(t) && d === undefined) d = +t;
      else if (/^'\d{2}$/.test(t) && y === undefined) y = yearOf(t.slice(1));
      else if (/^[a-z]+$/.test(t) && mo === undefined && monthOf(t) !== undefined && t.length >= 3) mo = monthOf(t);
      else if (t === 'of' || t === 'the') continue;
      else return null;
    }
    if (y === undefined && mo === undefined && d === undefined) return null;
    if (d !== undefined && mo === undefined) return w.length === 1 ? { d } : null; // a bare day number only as the start of "28-30 June"
    return { y, m: mo, d };
  }
  const ok = (p) => p && (p.m === undefined || (p.m >= 0 && p.m < 12)) && (p.d === undefined || (p.d >= 1 && p.d <= 31));
  const start = (p) => Date.UTC(p.y, p.m ?? 0, p.d ?? 1) / DAY;
  const end = (p) => (p.d !== undefined ? Date.UTC(p.y, p.m, p.d) / DAY : p.m !== undefined ? Date.UTC(p.y, p.m + 1, 1) / DAY - 1 : Date.UTC(p.y + 1, 0, 1) / DAY - 1);
  function parse(q) {
    if (!q) return null;
    let s = q.trim().toLowerCase().replace(/[–—]/g, ' - ').replace(/\b(to|until|till|through)\b/g, ' - ').replace(/\s+/g, ' ').trim();
    s = s.replace(/^(from|between|in|on)\s+/, '').replace(/\band\b/g, ' - ');
    const one = part(s);
    if (ok(one) && one.y !== undefined && !(one.d !== undefined && one.m === undefined)) {
      // a bare number like "12" isn't a date; a year on its own is
      return { d0: start(one), d1: end(one), single: one.d !== undefined };
    }
    // ranges: try each dash as the split point; the left side borrows a missing year (and month) from the right
    const dashes = [];
    for (let i = 0; i < s.length; i++) if (s[i] === '-') dashes.push(i);
    for (const i of dashes) {
      const a = part(s.slice(0, i)), b = part(s.slice(i + 1));
      if (!a || !b) continue;
      if (b.y === undefined && b.m !== undefined && a.y !== undefined) b.y = a.y; // "June to August 2013" is handled below; "2013 June - August" here
      if (b.y === undefined) continue;
      if (b.d !== undefined && b.m === undefined) continue;
      if (a.y === undefined) a.y = b.y;
      if (a.m === undefined && a.d !== undefined) a.m = b.m;
      if (a.d !== undefined && a.m === undefined) continue;
      if (!ok(a) || !ok(b)) continue;
      let d0 = start(a), d1 = end(b);
      if (d1 < d0 && a.y === b.y && s.slice(0, i).indexOf(String(b.y)) < 0) { a.y--; d0 = start(a); } // "Nov - Feb 2014" → Nov 2013 to Feb 2014
      if (d1 < d0) [d0, d1] = [start(b), end(a)];
      return { d0, d1, single: d0 === d1 };
    }
    return null;
  }
  return { parse };
})();
