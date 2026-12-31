// Turns a cue list into a Companion page file. No page code here, so it also runs in Node.
(function (root) {
  // Every layout the ATEM can show. macro: the ATEM macro that sets it up. fill: who the macro puts in the box.
  const LAYOUTS = {
    full:   { name: 'Full screen', pick: [1, 2, 3, 'slides'] },
    lower:  { name: 'Camera 2 with lower third', macro: 8, shows: [2] },
    side:   { name: 'Slide, camera at the side', macro: 5, fill: 2, pick: [1, 2, 3] },
    narrow: { name: 'Hymn slide, narrow camera at the side', macro: 21, fill: 1, pick: [1, 2, 3] },
    corner: { name: 'Psalm slide, camera top right', macro: 6, fill: 2, pick: [1, 2, 3] },
    small:  { name: 'Slide, small camera top right', macro: 18, fill: 2, pick: [1, 2, 3] },
    bar:    { name: 'Bottom bar slide, camera above', macro: 14, fill: 2, pick: [1, 2, 3] },
    pip:    { name: 'Camera 2 with slides in the corner', macro: 24, shows: [2] },
  };
  const INPUT = { 1: 1, 2: 2, 3: 5, slides: 3 };
  const MICS = [
    { id: 'cel', name: 'Celebrant', ch: 1 },
    { id: 'dcn', name: 'Deacon', ch: 2 },
    { id: 'ambo', name: 'Ambo', ch: 3 },
    { id: 'choir', name: 'Choir', ch: 4, streamOnly: true },
  ];
  // which cameras are visible once a cue is showing
  const seen = c => LAYOUTS[c.layout].shows || (c.cam === 'slides' ? [] : [+c.cam]);

  function build(base, cues, settings) {
    const S = Object.assign({ start: 2, move: 3.5, fade: 1.5, pageName: 'Sunday NEXT' }, settings);
    const mics = S.mics || MICS, fade = Math.round(S.fade * 1000), focusAt = 1500;
    const settle = Math.max(200, Math.round(S.move * 1000) - focusAt);
    const copy = x => JSON.parse(JSON.stringify(x));
    const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
    const id = () => Array.from(crypto.getRandomValues(new Uint8Array(21)), b => abc[b & 63]).join('');
    const mk = (def, opt = {}, conn) => {
      const a = copy(base.templates[def]); a.id = id();
      if (conn) a.connectionId = base.conn[conn];
      for (const k in opt) a.options[k].value = opt[k];
      return a;
    };
    const wait = ms => mk('wait', { time: ms });
    const set = (n, v) => mk('page_variable_set_value', { name: n, value: String(v) });
    const macro = n => mk('macrorun', { macro: n });
    const preview = i => mk('preview', { input: i });
    const auto = () => mk('auto'), keyOff = () => mk('usk'), keyOn = () => mk('usk_bg');
    const trans = (...s) => mk('transitionSelection', { selection: s });
    const recall = (cam, p) => mk('recallPreset', { presetAsNumber: +p, presetAsText: String(p) }, cam);
    const focus = cam => mk('focusM', {}, cam);
    const when = e => mk('check_expression', { expression: e });
    const iff = (cond, yes, no = []) => {
      const a = mk('logic_if'); a.children.condition = [cond]; a.children.actions = yes; a.children.else_actions = no; return a;
    };
    const has = p => p !== '' && p != null;
    const clean = s => String(s).replace(/\$\(/g, '(').replace(/[\\\n\r]/g, ' ').trim() || 'Untitled';

    const micActions = c => {
      const out = { off: [], on: [] };
      for (const m of mics) {
        const v = (c.mics || {})[m.id]; if (!v) continue;
        const to = v === 'off' ? out.off : out.on, mute = v === 'off' ? 1 : 0;
        if (!m.streamOnly && v !== 'stream') to.push(mk('mutemasterchannel', { channel: +m.ch, mute }));
        to.push(mk('muteauxchannel', { channel: +m.ch, mute }));
      }
      return out.off.concat(out.on);
    };
    const leave = input => [iff(keyOn(), [trans('background', 'key0')], [trans('background')]), preview(input), wait(200), auto()];
    // load a shot in preview, ready for a transition
    const load = c => {
      const L = LAYOUTS[c.layout];
      if (!L.macro) return [trans('background'), preview(INPUT[c.cam])];
      const a = [macro(L.macro)];
      if (L.fill && +c.cam !== L.fill) a.push(wait(300), macro(+c.cam));
      return a;
    };
    // change straight to a shot, whatever is on screen now
    const change = (L, fill) => {
      const f = () => fill ? [wait(300), macro(fill)] : [];
      const fresh = () => [macro(L.macro), ...f(), wait(500), auto(), wait(fade)];
      const via = [trans('background', 'key0'), preview(2), wait(200), auto(), wait(fade), keyOff(), ...fresh()];
      return [iff(keyOn(), [iff(when(`$(page:layout) == ${L.macro}`), fill ? [macro(fill)] : [], via)], fresh()), set('layout', L.macro)];
    };
    const moveCam = (cam, p) => [recall(cam, p), wait(focusAt), focus(cam), wait(settle)];

    const steps = [], show = [];
    const add = (name, body, now, isShow) => {
      const g = mk('action_group'), w = mk('logic_while');
      w.children.condition = [when('$(page:busy) == 1')]; w.children.actions = [wait(100)];
      g.children.default = [w, set('busy', 1), ...(isShow ? [] : [set('loaded', 0)]), set('now', 'WAIT'), ...body, set('now', now), set('busy', 0)];
      steps.push([name, g]); show.push(isShow ? 1 : 0);
    };

    cues.forEach((c, i) => {
      const n = +S.start + i, label = `${n} ${clean(c.name)}`, L = LAYOUTS[c.layout], vis = seen(c);
      const m = L.macro || 0;
      if (c.wide) {
        const b = [...leave(1), ...micActions(c), wait(fade), keyOff(), macro(20), set('layout', 0)];
        const c3 = has(c.p3), c3seen = c3 && vis.includes(3);
        if (c3) b.push(recall('Cam3', c.p3));
        if (has(c.p2)) b.push(recall('Cam2', c.p2));
        if (has(c.p2) || c3seen) {
          b.push(wait(focusAt), ...load(c));
          if (has(c.p2)) b.push(focus('Cam2'));
          if (c3seen) b.push(focus('Cam3'));
          b.push(wait(settle));
        } else b.push(wait(300), ...load(c), wait(800));
        add(`${label}: ready`, [...b, set('loaded', n)], 'Wide', false);
        add(`${label}: SHOW`, [
          iff(when(`$(page:loaded) == ${n}`), [], [iff(keyOn(), [...leave(1), wait(fade), keyOff()]), ...load(c), wait(800)]),
          auto(), set('loaded', 0), set('layout', m), wait(fade)], label, true);
      } else {
        const b = micActions(c);
        // a camera in the box moves while Camera 1 fills in for it
        const cover = L.fill && +c.cam !== 1 && has(c['p' + c.cam]);
        if (L.macro) b.push(...change(L, L.fill ? (cover ? 1 : +c.cam) : 0));
        else b.push(...leave(INPUT[c.cam]), wait(fade), keyOff(), set('layout', 0));
        if (has(c.p2)) b.push(...moveCam('Cam2', c.p2));
        if (has(c.p3)) b.push(...moveCam('Cam3', c.p3));
        if (cover) b.push(macro(+c.cam));
        add(label, b, label, false);
      }
    });

    const file = copy(base.file), C = file.page.controls, next = C[2][1], N = steps.length;
    file.page.name = clean(S.pageName);
    steps.forEach(([name, g], i) => {
      const s = copy(base.step); s.options.name = name; s.action_sets.down = [g]; next.steps[i] = s;
    });
    const at = "[parseVariables(concat('$(internal:b_step_', $(this:page), '_2_1)')) - 1]";
    const up = C[0][1].style.layers.find(l => l.text).text;
    up.value = `concat('UP NEXT\\n', ${JSON.stringify(steps.map(s => s[0]))}${at})`;
    const flags = (row, col, arr) => {
      const a = C[row][col].steps[0].action_sets.down.find(a => a.definitionId === 'logic_if');
      a.children.condition[0].options.expression.value = `${JSON.stringify(arr)}${at} == 1`;
    };
    flags(2, 0, show);
    flags(1, 0, show.map((_, i) => show[(i - 1 + N) % N]));
    flags(1, 1, show.map((_, i) => show[(i + 1) % N]));
    return { text: JSON.stringify(file, null, 1), presses: N, names: steps.map(s => s[0]) };
  }

  // Walk the list and report anything that would look or sound wrong.
  function check(cues, settings) {
    const mics = (settings && settings.mics) || MICS;
    const out = cues.map(() => ({ warn: [], on: {} }));
    let vis = [], cam = { 2: null, 3: null }, on = {};
    cues.forEach((c, i) => {
      const L = LAYOUTS[c.layout], now = seen(c), w = out[i].warn;
      for (const k of [2, 3]) {
        const p = c['p' + k]; if (p === '' || p == null) continue;
        const covered = L.fill && +c.cam === k;
        if (!c.wide && now.includes(k) && !covered && String(cam[k]) !== String(p))
          w.push({ text: `Camera ${k} would move while it is on screen.`, fix: 'wide' });
        cam[k] = p;
      }
      for (const k of now) if (k > 1 && cam[k] == null) w.push({ text: `Nothing before this cue tells Camera ${k} where to point.` });
      if (i === 0 && !c.wide) w.push({ text: 'The first cue works best when it goes wide first.', fix: 'wide' });
      for (const m of mics) { const v = (c.mics || {})[m.id]; if (v) on[m.id] = v === 'off' ? '' : (m.streamOnly || v === 'stream') && on[m.id] !== 'on' ? 'stream' : 'on'; }
      out[i].on = Object.assign({}, on); vis = now;
    });
    return out;
  }

  // One uncompressed file in a zip, because the page can't save a .companionconfig directly.
  function zip(name, text) {
    const te = new TextEncoder(), nm = te.encode(name), data = te.encode(text), t = new Date();
    let crc = ~0; for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1)); } crc = ~crc >>> 0;
    const time = t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, date = (t.getFullYear() - 1980) << 9 | (t.getMonth() + 1) << 5 | t.getDate();
    const common = v => { v.u16(20); v.u16(0x0800); v.u16(0); v.u16(time); v.u16(date); v.u32(crc); v.u32(data.length); v.u32(data.length); v.u16(nm.length); v.u16(0); };
    const w = () => { const a = []; return { a, u16: n => a.push(n & 255, n >> 8 & 255), u32: n => a.push(n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24 & 255) }; };
    const h = w(); h.u32(0x04034b50); common(h);
    const c = w(); c.u32(0x02014b50); c.u16(20); common(c); c.u16(0); c.u16(0); c.u16(0); c.u32(0); c.u32(0);
    const off = h.a.length + nm.length + data.length, e = w();
    e.u32(0x06054b50); e.u16(0); e.u16(0); e.u16(1); e.u16(1); e.u32(c.a.length + nm.length); e.u32(off); e.u16(0);
    const out = new Uint8Array(off + c.a.length + nm.length + e.a.length); let p = 0;
    for (const x of [h.a, nm, data, c.a, nm, e.a]) { out.set(x, p); p += x.length; }
    return out;
  }
  const api = { build, check, zip, seen, LAYOUTS, MICS };
  if (typeof module !== 'undefined') module.exports = api; else root.Cues = api;
})(typeof self !== 'undefined' ? self : this);
