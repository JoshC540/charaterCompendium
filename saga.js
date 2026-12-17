/* A hero's saga (the character's ⋯ menu → Hero's saga): the character's story so far, written up from what the site
   already records. Nothing here is typed by hand: it reads
   - the sheet: name, race, class, level, Renown and its title, background;
   - the DM's gifts (character_grants): Marks with their deeds, feats and other honours;
   - legendary items carried, and whether each is bound;
   - contracts marked done that credit the character, and the ones they led;
   - standing changes logged for the character, with the faction and the reason;
   - downtime the DM approved or finished, with the DM's outcome;
   - the character's Adventurers' Guild tier;
   - the Hall of heroes, if they have retired or fallen;
   - nights the table voted one of their moments the moment of the night.
   Players read what they can already see elsewhere (the same row-level rules), so a saga never gives away anything
   hidden. It can be copied as text or printed. */
window.HandbookSaga = function (H) {
  'use strict';
  const { el, Notes, Calendar, Standing } = H;
  const sb = () => Notes && Notes.client && Notes.client();
  const KIND = { craft: 'crafting', train: 'training', work: 'work for pay', research: 'research', faction: 'faction work', carouse: 'carousing', recover: 'rest and recovery' };

  /* ---------- what the database adds, per character ---------- */
  const FN = new Map();  // faction id → name, as far as this reader may see it in the Atlas
  const C = new Map();   // character id → { at, contracts, log, plans, guild, hero } (null while loading)
  async function load(id, camp, force) {
    if (!id || !sb()) return;
    if (C.has(id) && !force) return;
    C.set(id, null);
    const q = p => p.then(r => (r && !r.error ? r.data : null), () => null);
    const [contracts, log, plans, guild, hero, factions, moments] = await Promise.all([
      camp ? q(sb().from('contracts').select('id, title, client, closed_at, credited, led_by').eq('campaign_id', camp).eq('status', 'done')) : null,
      q(sb().from('standing_log').select('faction_id, delta, after, reason, game_day, created_at').eq('character_id', id).order('id', { ascending: true })),
      q(sb().from('downtime_plans').select('kind, days, status, outcome, updated_at').eq('character_id', id).in('status', ['approved', 'done']).order('created_at', { ascending: true })),
      q(sb().from('guild_members').select('tier, leader').eq('character_id', id).maybeSingle()),
      q(sb().from('heroes').select('fate, note, at').eq('character_id', id).order('at', { ascending: false }).limit(1)),
      q(sb().from('atlas').select('id, name').eq('kind', 'faction')),
      camp ? q(sb().from('moment_polls').select('winner, closed_at').eq('campaign_id', camp).eq('status', 'closed').order('closed_at', { ascending: true })) : null,
    ]);
    for (const f of factions || []) FN.set(f.id, f.name);
    C.set(id, {
      at: Date.now(),
      contracts: (contracts || []).filter(k => (Array.isArray(k.credited) && k.credited.includes(id)) || k.led_by === id)
        .sort((a, b) => String(a.closed_at || '').localeCompare(String(b.closed_at || ''))),
      log: log || [], plans: plans || [], guild: guild || null, hero: (hero || [])[0] || null,
      moments: (moments || []).filter(m => m.winner && m.winner.text && m.winner.character_id === id),
    });
    if (H.render) H.render();
  }
  const loaded = id => C.get(id) || null;

  /* ---------- small words ---------- */
  const signed = n => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
  const dayText = n => {
    if (n == null) return '';
    try { return Calendar && Calendar.dateText ? Calendar.dateText(n, false) : `day ${n}`; } catch (e) { return `day ${n}`; }
  };
  const realDate = s => { const t = s ? new Date(s) : null; return t && !isNaN(t) ? t.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
  const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const an = w => (/^[aeiou]/i.test(w || '') ? 'an' : 'a');
  const stop = s => { s = String(s || '').trim(); return !s ? '' : /[.!?…’”"')]$/.test(s) ? s : s + '.'; };
  const cap = s => String(s || '').replace(/^./, x => x.toUpperCase());
  const factionName = f => FN.get(f) || (Standing && Standing.factionName ? Standing.factionName(f) : 'A faction');
  const stepName = n => { try { return Standing && Standing.nameOf ? Standing.nameOf(n) : ''; } catch (e) { return ''; } };
  const tierTitle = t => (Standing && Standing.TIERS && Standing.TIERS[t] ? Standing.TIERS[t].title : `Tier ${t}`);

  /* ---------- the story: chapters of paragraphs ----------
     f (from creator.js): { id, name, race, classes[], level, renown, title, background, marks[], feats[], other[],
     legend[{name, bound}] } */
  function chapters(f) {
    const N = f.name || 'This hero', X = loaded(f.id) || {}, out = [];
    const who = [f.race, list(f.classes || [])].filter(Boolean).join(' ');
    // where it began
    const open = [];
    open.push(who ? `${N} set out as ${an(who)} ${who}.` : `${N} set out with little to their name.`);
    if (f.background) open.push(stop(f.background));
    out.push({ h: 'Where it began', p: open });

    // the road so far: level and Renown
    const road = [];
    if (f.level > 0) road.push(`${f.level === 1 ? 'One level' : `${f.level} levels`} of hard road have passed since then.`);
    else road.push('The road has barely begun.');
    road.push(f.renown > 1 ? `The world now knows ${N} as ${an(f.title)} ${f.title.toLowerCase()} (Renown ${f.renown}).` : `For now ${N} is ${an(f.title)} ${f.title.toLowerCase()}, known to few (Renown ${f.renown}).`);
    if (X.guild) road.push(`The Adventurers’ Guild counts ${N} a ${tierTitle(X.guild.tier)}${X.guild.leader ? ', and the party’s leader' : ''}.`);
    out.push({ h: 'The road so far', p: road });

    // deeds that left a Mark
    if ((f.marks || []).length) out.push({
      h: 'Marks of their deeds',
      p: f.marks.map(m => [`${m.name}.`, m.deed ? cap(stop(m.deed)) : '', m.at ? `(${m.at})` : ''].filter(Boolean).join(' ')),
      quotes: f.marks.map(m => m.text || ''),
    });

    // nights the table voted their moment the best (moment.js)
    if ((X.moments || []).length) out.push({
      h: 'Moments of the night',
      p: X.moments.map(m => `${m.closed_at ? `On ${realDate(m.closed_at)}` : 'One night'} the table named it the moment of the night: ${stop(m.winner.text)}`),
    });

    // honours: the DM's feats and other gifts
    const hon = [...(f.feats || []).map(x => x.name), ...(f.other || []).map(x => x.name)];
    if (hon.length) out.push({ h: 'Honours and gifts', p: [`Along the way ${N} was given ${list(hon)}.`] });

    // legendary items
    if ((f.legend || []).length) {
      const b = f.legend.filter(x => x.bound).map(x => x.name), u = f.legend.filter(x => !x.bound).map(x => x.name);
      const p = [];
      if (b.length) p.push(`${list(b)} ${b.length > 1 ? 'are' : 'is'} bound to ${N}, and answer${b.length > 1 ? '' : 's'} to no one else while that lasts.`);
      if (u.length) p.push(`${N} also carries ${list(u)}, not yet bound.`);
      out.push({ h: 'Things of legend', p });
    }

    // contracts done
    if ((X.contracts || []).length) out.push({
      h: 'Contracts honoured',
      p: X.contracts.map(k => `${k.title}${k.client ? `, for ${k.client}` : ''}${k.led_by === f.id ? `, with ${N} leading` : ''}${k.closed_at ? ` (${realDate(k.closed_at)})` : ''}.`),
    });

    // standing with the powers of the world
    if ((X.log || []).length) out.push({
      h: 'Among the powers of the world',
      p: X.log.map(r => {
        const when = r.game_day != null ? dayText(r.game_day) : '', step = stepName(r.after);
        return `${factionName(r.faction_id)}: ${r.reason ? stop(cap(r.reason)) : r.delta > 0 ? `They came to think better of ${N}.` : `They came to think worse of ${N}.`} (${signed(r.delta)}${step ? `, now ${step}` : ''}${when ? `; ${when}` : ''})`;
      }),
    });

    // downtime
    const plans = (X.plans || []).filter(p => p.status === 'done' || p.outcome);
    if (plans.length) out.push({
      h: 'Between adventures',
      p: plans.map(p => `${cap(KIND[p.kind] || p.kind)}, ${+p.days} day${+p.days === 1 ? '' : 's'}${p.outcome ? `: ${stop(p.outcome)}` : '.'}`),
    });

    // the end of the road, or not yet
    if (X.hero) out.push({
      h: X.hero.fate === 'fallen' ? 'The fall' : 'The last chapter',
      p: [X.hero.fate === 'fallen' ? `${N} fell, and has a place in the Hall of heroes.` : `${N} laid down the road and retired, and has a place in the Hall of heroes.`, X.hero.note ? stop(X.hero.note) : ''].filter(Boolean),
    });
    else out.push({ h: 'To be continued', p: [`The saga of ${N} is not finished.`] });
    return out;
  }

  /* ---------- as text, to copy and share ---------- */
  function text(f) {
    const L = [`THE SAGA OF ${String(f.name || 'a hero').toUpperCase()}`, subtitle(f), ''];
    for (const ch of chapters(f)) {
      L.push(ch.h, '');
      ch.p.forEach((p, i) => { L.push(p); if (ch.quotes && ch.quotes[i]) L.push(`  “${ch.quotes[i]}”`); });
      L.push('');
    }
    return L.join('\n').trim() + '\n';
  }
  const subtitle = f => [[f.race, list(f.classes || [])].filter(Boolean).join(' '), `level ${f.level}`, f.title].filter(Boolean).join(' · ');

  /* ---------- on the page ---------- */
  let note = '';
  function article(f) {
    return el('article', { class: 'sg-saga', 'aria-labelledby': 'sg-title' },
      el('header', { class: 'sg-head' },
        el('p', { class: 'sg-kick' }, 'A hero’s saga'),
        el('h2', { class: 'sg-title', id: 'sg-title' }, f.name || 'A hero'),
        el('p', { class: 'sg-sub' }, subtitle(f))),
      ...chapters(f).map(ch => el('section', { class: 'sg-ch' },
        el('h3', {}, ch.h),
        ...ch.p.map((p, i) => [el('p', {}, p), ch.quotes && ch.quotes[i] ? el('blockquote', { class: 'sg-q' }, ch.quotes[i]) : null]).flat().filter(Boolean))));
  }
  function view(f, back) {
    if (f.id && !C.has(f.id)) load(f.id, f.camp);
    const busy = f.id && C.has(f.id) && C.get(f.id) === null;
    return el('div', { class: 'sg-wrap' },
      el('div', { class: 'sg-bar' },
        back ? el('button', { type: 'button', class: 'btn small ghost', onclick: back }, '← Back to the sheet') : null,
        el('button', { type: 'button', class: 'btn small', onclick: async () => {
          try { await navigator.clipboard.writeText(text(f)); note = 'Copied. Paste it anywhere to share it.'; } catch (e) { note = 'Your browser wouldn’t copy it. Select the text and copy it instead.'; }
          if (H.render) H.render();
        } }, 'Copy the saga'),
        el('button', { type: 'button', class: 'btn small', onclick: () => print(f) }, 'Print'),
        f.id ? el('button', { type: 'button', class: 'btn small ghost', onclick: () => { note = ''; load(f.id, f.camp, true); } }, 'Refresh') : null),
      note ? el('p', { class: 'notes-msg ok', role: 'status' }, note) : null,
      busy ? el('p', { class: 'd-note', role: 'status' }, 'Gathering their deeds…') : null,
      article(f),
      el('p', { class: 'd-note sg-how' }, 'Written from what the site records: Marks, honours and legendary items from the sheet, contracts marked done, standing changes, downtime and the Guild. It grows as the character does.'));
  }
  function print(f) {
    let root = document.getElementById('print-root');
    if (!root) { root = el('div', { id: 'print-root' }); document.body.append(root); }
    root.replaceChildren(article(f));
    const title = document.title;
    document.title = (f.name || 'Hero').replace(/[^\w\- ]+/g, '') + ' – saga';
    document.body.classList.add('printing');
    const done = () => { document.body.classList.remove('printing'); document.title = title; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { window.print(); setTimeout(done, 500); }, 50);
  }
  const clearNote = () => { note = ''; };
  return { view, text, chapters, load, clearNote };
};
