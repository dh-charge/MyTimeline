// Reads questions typed in the search box: "last visit to Bristol", "how many holidays in 2025", "nights away this year",
// "first time in Paris", "how long have I spent at work in 2024", "which countries in 2023", "longest trip".
// Only works out what is being asked; the app answers it from the timeline on this device (nothing is sent anywhere).
// parse(q, today) returns { kind, place, cat, period: { d0, d1, label } | null } or null when it isn't a question.
//   kind: last | first | count | time | trips | away | countries | top | longest | furthest | where
//   cat (trip questions): holiday | abroad | overnight | day | trip
window.MTAsk = (function () {
  const DAY = 86400000;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const ymd = (y, m, d) => Date.UTC(y, m, d) / DAY;
  const fmt = (d) => { const x = new Date(d * DAY); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()].slice(0, 3)} ${x.getUTCFullYear()}`; };

  // "on 3 Mar 2024", "in 2025", "in March 2024", "1 Jun 2024 – 5 Jun 2024"
  function spanLabel(d0, d1) {
    const a = new Date(d0 * DAY), b = new Date((d1 + 1) * DAY);
    if (d0 === d1) return 'on ' + fmt(d0);
    if (a.getUTCDate() === 1 && b.getUTCDate() === 1) {
      if (a.getUTCMonth() === 0 && b.getUTCMonth() === 0) return 'in ' + a.getUTCFullYear() + (b.getUTCFullYear() - a.getUTCFullYear() > 1 ? '–' + (b.getUTCFullYear() - 1) : '');
      if (b.getUTCFullYear() * 12 + b.getUTCMonth() - a.getUTCFullYear() * 12 - a.getUTCMonth() === 1) return 'in ' + MONTHS[a.getUTCMonth()] + ' ' + a.getUTCFullYear();
    }
    return 'from ' + fmt(d0) + ' to ' + fmt(d1);
  }
  // "this year", "last month", "in 2025", "since March 2020", "in the last 12 months": cut off the end of the question
  function period(s, today) {
    const t = new Date(today * DAY), Y = t.getUTCFullYear(), M = t.getUTCMonth();
    const fixed = [
      [/\b(?:on )?(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (year|month|week|day)s? ago(?: today)?\b/, (m) => {
        const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }[m[1]] || +m[1];
        const d = m[2] === 'day' ? today - n : m[2] === 'week' ? today - 7 * n : m[2] === 'month' ? ymd(Y, M - n, t.getUTCDate()) : ymd(Y - n, M, t.getUTCDate());
        return { d0: d, d1: d, label: 'on ' + fmt(d), single: true };
      }],
      [/\bon this day last year\b|\bthis time last year\b/, () => { const d = ymd(Y - 1, M, t.getUTCDate()); return { d0: d, d1: d, label: 'on ' + fmt(d), single: true }; }],
      [/\b(?:in |during )?this year\b/, () => ({ d0: ymd(Y, 0, 1), d1: today, label: 'this year' })],
      [/\b(?:in |during )?last year\b/, () => ({ d0: ymd(Y - 1, 0, 1), d1: ymd(Y - 1, 11, 31), label: 'in ' + (Y - 1) })],
      [/\b(?:in |during )?this week\b/, () => { const wd = (new Date(today * DAY).getUTCDay() + 6) % 7; return { d0: today - wd, d1: today, label: 'this week' }; }],
      [/\b(?:in |during )?last week\b/, () => { const wd = (new Date(today * DAY).getUTCDay() + 6) % 7; return { d0: today - wd - 7, d1: today - wd - 1, label: 'last week', week: true }; }],
      [/\byesterday\b/, () => ({ d0: today - 1, d1: today - 1, label: 'yesterday', single: true })],
      [/\btoday\b/, () => ({ d0: today, d1: today, label: 'today', single: true })],
      [/\b(?:in |during )?this month\b/, () => ({ d0: ymd(Y, M, 1), d1: today, label: 'this month' })],
      [/\b(?:in |during )?last month\b/, () => ({ d0: ymd(Y, M - 1, 1), d1: ymd(Y, M, 0), label: 'in ' + MONTHS[new Date(ymd(Y, M - 1, 1) * DAY).getUTCMonth()] + ' ' + new Date(ymd(Y, M - 1, 1) * DAY).getUTCFullYear() })],
      [/\b(?:in |during |over )?the (?:last|past) (\d+|twelve|six|three|two) (year|month|week)s?\b/, (m) => {
        const n = { twelve: 12, six: 6, three: 3, two: 2 }[m[1]] || +m[1];
        const d0 = m[2] === 'week' ? today - 7 * n + 1 : m[2] === 'month' ? ymd(Y, M - n, t.getUTCDate()) + 1 : ymd(Y - n, M, t.getUTCDate()) + 1;
        return { d0, d1: today, label: `in the last ${n} ${m[2]}${n === 1 ? '' : 's'}` };
      }],
      [/\b(?:in |during |over )?the (?:last|past) (year|month|week)\b/, (m) => {
        const d0 = m[1] === 'week' ? today - 6 : m[1] === 'month' ? ymd(Y, M - 1, t.getUTCDate()) + 1 : ymd(Y - 1, M, t.getUTCDate()) + 1;
        return { d0, d1: today, label: 'in the last ' + m[1] };
      }],
      [/\b(?:ever|of all time|all time|in total|altogether|so far)\b/, () => null],
    ];
    for (const [re, f] of fixed) {
      const m = re.exec(s);
      if (m) return { rest: (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), period: f(m) };
    }
    // a date at the end: "in 2025", "during summer"… (anything MTDateQuery reads), "since 2020", "before 2019"
    const w = s.split(' ');
    for (let k = Math.min(w.length - 1, 8); k >= 1; k--) {
      let head = w.slice(0, w.length - k), tail = w.slice(w.length - k).join(' ');
      if (/^(in|on|during|for|of|from|since|after|before|until|till|between) /.test(tail)) continue; // the shorter tail, with the word kept in head
      const lead = head.at(-1);
      let mode = 'in';
      if (/^(since|after|from)$/.test(lead)) mode = lead === 'since' || lead === 'from' ? 'since' : 'after';
      else if (/^(before|until|till)$/.test(lead)) mode = 'before';
      const dq = window.MTDateQuery && MTDateQuery.parse(tail);
      if (!dq) continue;
      // a bare number on its own ("top 10") is not a date; a 4-digit year is
      if (/^\d{1,2}$/.test(tail)) continue;
      if (/^(in|during|on|for|of|from|since|after|before|until|till|between)$/.test(lead)) head = head.slice(0, -1);
      let p = { d0: dq.d0, d1: dq.d1, label: spanLabel(dq.d0, dq.d1), single: dq.single };
      if (mode === 'since') p = { d0: dq.d0, d1: today, label: 'since ' + tail };
      if (mode === 'after') p = { d0: dq.d1 + 1, d1: today, label: 'after ' + tail };
      if (mode === 'before') p = { d0: -1e6, d1: dq.d0 - 1, label: 'before ' + tail };
      return { rest: head.join(' '), period: p };
    }
    return { rest: s, period: null };
  }

  // words that make up the question itself rather than the name of the place
  const FILLER = new Set(('when what where which whats was were did do does have has had is are am i we me my our you the a an ' +
    'last first latest earliest most recent recently previous time times visit visits visited visiting go going gone went been be ' +
    'to in at into on of there ever how many much often long spent spend spending stay stayed staying count number total ' +
    'day days night nights hour hours week weeks trip trips back up out over around near since come came').split(' '));
  const stripFiller = (s) => {
    const w = s.split(' ').filter(Boolean);
    while (w.length && FILLER.has(w[0])) w.shift();
    while (w.length && (FILLER.has(w.at(-1)) || /^(please|thanks?)$/.test(w.at(-1)))) w.pop();
    return w.join(' ');
  };
  const TRIPWORD = /\b(holidays?|vacations?|hols|getaways?|breaks?|trips?|journeys?|travels?|travell?ing|weekends? away|day ?trips?|days? out|abroad|overseas|foreign|international)\b/;
  function tripCat(s) {
    if (/\b(abroad|overseas|foreign|international|out of the country)\b/.test(s)) return 'abroad';
    if (/\bday ?trips?\b|\bdays? out\b/.test(s)) return 'day';
    if (/\b(overnight|weekends? away|one night)\b/.test(s)) return 'overnight';
    if (/\b(holidays?|vacations?|hols|getaways?|breaks?)\b/.test(s)) return 'holiday';
    return 'trip';
  }
  // what's left once the trip words are gone: "trips to Spain" → "spain"
  const tripPlace = (s) => stripFiller(s.replace(/\b(how many|how often|number of|count|list|show|my|all|the)\b/g, ' ').replace(new RegExp(TRIPWORD.source, 'g'), ' ')
    .replace(/\b(holidays?|vacations?|trips?|away|overnight|out|of|the|country|i|did|have|go|went|on|take|took|taken|been|had)\b/g, ' ').replace(/\s+/g, ' ').trim());

  function parse(q, today) {
    if (!q) return null;
    if (today == null) today = Math.floor(Date.now() / DAY);
    let s = fold(q).replace(/[’']/g, "'").replace(/\b(i've|ive)\b/g, 'i have').replace(/\b(i'd)\b/g, 'i had').replace(/\bwhat's\b/g, 'what is')
      .replace(/[?!.,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s || s.length > 140) return null;
    const pr = period(s, today);
    const r = pr.rest;
    const out = (kind, extra) => Object.assign({ kind, period: pr.period, place: '' }, extra);
    const hasTrip = TRIPWORD.test(r);

    // "where was I on 3 March 2024" / "where was I last Christmas"
    if (/^where (was|were) (i|we)\b/.test(r) && pr.period && !/\b(last|first)\b/.test(r)) return out('where');
    // nights / days away
    if (/\b(nights?|days?|time|weeks?) (away|abroad|on holiday|travell?ing|overseas)\b|\baway from home\b|\bhow long (was i|have i been|did i spend) (away|abroad|on holiday)/.test(r))
      return out('away', { cat: /\babroad|overseas\b/.test(r) ? 'abroad' : 'trip' });
    // countries
    if (/\bcountr(y|ies)\b/.test(r) && !/\bout of the country\b/.test(r)) return out('countries');
    // most visited places
    if (/\b(most visited|visited most|most time|most often|top places|favourite|favorite|most frequent|go most|went most|been most)\b/.test(r)) return out('top', { place: stripFiller(r.replace(/\b(most visited|visited most|most time|most often|top|places?|favourite|favorite|most frequent(ly)?|go most|went most|been most|spend|spent|where|did|i|the|my|what|are|is|in|which)\b/g, ' ').replace(/\s+/g, ' ').trim()) });
    // longest / furthest trips
    if (/\b(furthest|farthest|longest distance|most distant|far(thest)? away)\b/.test(r)) return out('furthest', { cat: hasTrip ? tripCat(r) : 'trip' });
    if (/\b(longest|biggest)\b/.test(r) && (hasTrip || /\bwas i away\b/.test(r))) return out('longest', { cat: tripCat(r) });
    // last / first: a trip ("my last holiday", "first trip abroad") or a place ("last visit to Bristol")
    const lf = /\b(last|latest|most recent(ly)?|recently|previous)\b/.test(r) ? 'last' : /\b(first|earliest)\b/.test(r) ? 'first' : null;
    if (lf) {
      if (hasTrip) return out(lf, { trip: true, cat: tripCat(r), place: tripPlace(r.replace(/\b(last|latest|most recent(ly)?|recently|previous|first|earliest|when|was|were|is|what|where)\b/g, ' ')) });
      const place = stripFiller(r);
      return place ? out(lf, { place }) : null;
    }
    // how many trips / holidays (or just "holidays in 2025")
    if (hasTrip && (/\b(how many|how often|number of|count|list|show|all)\b/.test(r) || pr.period || /^(my )?(holidays?|trips?|vacations?|day ?trips?|trips? abroad)\b/.test(r)))
      return out('trips', { cat: tripCat(r), place: tripPlace(r) });
    // time spent at a place
    if (/\bhow long\b|\btime (spent|at|in)\b|\bspent (at|in)\b|\bhow much time\b|\bhow many (hours|days|nights|weeks)\b|\bhours (at|in)\b/.test(r)) {
      const place = stripFiller(r.replace(/\b(how long|how much time|time spent|how many (hours|days|nights|weeks))\b/g, ' ').replace(/\s+/g, ' ').trim());
      return place ? out('time', { place }) : null;
    }
    // how many times / how often
    if (/\bhow (many times|often)\b|\bnumber of (visits|times)\b|\bvisits? to\b|\btimes (have i|did i) (been|gone|go|visited)\b/.test(r)) {
      const place = stripFiller(r.replace(/\b(how many times|how often|number of visits|number of times)\b/g, ' ').replace(/\s+/g, ' ').trim());
      return place ? out('count', { place }) : null;
    }
    // "have I been to Rome" / "did I go to Wales in 2019"
    if (/^(have|did|was|were) (i|we) (ever )?(been|go|gone|visit|visited|in|at|to)\b/.test(r)) {
      const place = stripFiller(r);
      return place ? out('count', { place }) : null;
    }
    return null;
  }
  // a few questions to show as examples
  const EXAMPLES = ['Last visit to {town}', 'How many holidays in {year}', 'Nights away {thisyear}', 'First time in {town2}', 'How many times in {town} in {year}', 'Time at work in {year}', 'Countries in {year}', 'Longest trip', 'Furthest trip', 'My last holiday', 'Most visited places in {year}', 'Where was I a year ago']
  return { parse, EXAMPLES, fmt };
})();
