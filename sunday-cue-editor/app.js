{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const copy = x => JSON.parse(JSON.stringify(x));
const { LAYOUTS, MICS } = Cues;
const NAMES = {
  p2: { 0: 'All', 1: 'Rail area', 2: 'Celebrant', 3: 'Ambo', 4: 'Altar', 5: 'Gospel center', 6: 'Big cross', 7: 'Choir', 8: 'Font', 9: 'Front center', 10: 'Guitar', 16: 'Homily, center', 17: 'Prayers of the People', 18: 'After communion', 22: 'Announcements with slides' },
  p3: { 0: 'All', 1: 'Rose window', 2: 'Nave', 3: 'Columbarium', 4: 'Narthex', 5: 'Center rail', 6: 'Rail and congregation', 7: 'Congregation', 8: 'Gospel center', 9: 'Back choir', 10: 'Back celebrant' },
};
let settings = { start: 2, move: 3.5, fade: 1.5, names: NAMES };
let lists = {}, cur = '', sel = 0, db = null, downloads = null, base = null, sunday = [], ready = false;
let past = [], future = [], dirty = new Set(), saving = false, timer = 0, note = '';
const wide = matchMedia('(min-width:900px)');
const list = () => lists[cur], cues = () => list() ? list().cues : [];
const say = t => { $('say').textContent = note = t; };

// ---- saving
function touch(key) { dirty.add(key); say('Saving…'); clearTimeout(timer); timer = setTimeout(flush, 500); }
async function flush() {
  if (saving || !dirty.size) return;
  if (!db) { say('Not saved. Changes will be lost when you close this page.'); return; }
  saving = true;
  const keys = [...dirty]; dirty.clear();
  try {
    for (const k of keys) {
      if (k === 'settings') await db.doc('settings/main').set(copy(settings));
      else if (lists[k]) await db.doc('lists/' + k).set(copy(lists[k]));
      else await db.doc('lists/' + k).delete();
    }
    saving = false; say(dirty.size ? 'Saving…' : 'All changes saved.');
  } catch (e) { keys.forEach(k => dirty.add(k)); saving = false; say('Couldn’t save. Trying again in a few seconds.'); clearTimeout(timer); timer = setTimeout(flush, 5000); return; }
  if (dirty.size) flush();
}
const keep = tag => { // undo point; typing in one field counts once
  const last = past[past.length - 1];
  if (tag && last && last.tag === tag && last.cur === cur) return;
  past.push({ tag, cur, sel, cues: copy(cues()) }); if (past.length > 100) past.shift(); future = [];
};
function step(from, to) {
  const s = from.pop(); if (!s || !lists[s.cur]) return render();
  to.push({ cur: s.cur, sel, cues: copy(lists[s.cur].cues) });
  cur = s.cur; sel = s.sel; lists[cur].cues = s.cues; touch(cur); render();
}
const change = (fn, tag) => { keep(tag); fn(); touch(cur); };

// ---- drawing
function shot(c) {
  const cam = (k, css) => `<i class="c${esc(k)}" style="${css}">${esc(k)}</i>`, paper = '<i class="paper"></i>', full = 'inset:0';
  const box = { side: 'top:0;bottom:0;right:0;width:40%', narrow: 'top:0;bottom:0;right:0;width:28%', corner: 'top:5%;right:4%;width:50%;height:50%', small: 'top:4%;right:3%;width:34%;height:34%', bar: 'top:0;left:5%;right:5%;height:74%' }[c.layout];
  let h = '';
  if (c.layout === 'full') h = c.cam === 'slides' ? paper : cam(c.cam, full);
  else if (c.layout === 'lower') h = cam(2, full) + '<i class="strip"></i>';
  else if (c.layout === 'pip') h = cam(2, full) + '<i class="paper" style="inset:5% 4% auto auto;width:38%;height:38%;border-width:2cqw"></i>';
  else h = paper + cam(c.cam, box);
  return `<span class="shot" aria-hidden="true">${h}</span>`;
}
const presetName = (k, p) => settings.names[k][p] || 'preset ' + p;
function sum(c, on) {
  const a = [c.layout === 'full' ? (c.cam === 'slides' ? 'Slides full screen' : 'Camera ' + c.cam + ' full screen') : LAYOUTS[c.layout].name];
  if (c.p2 !== '') a.push('Camera 2 to ' + presetName('p2', c.p2)); if (c.p3 !== '') a.push('Camera 3 to ' + presetName('p3', c.p3));
  const live = MICS.filter(m => on[m.id]).map(m => m.name + (on[m.id] === 'stream' && !m.streamOnly ? ' (stream)' : ''));
  return `<small>${esc(a.join(' · '))}</small><small>Mics on: ${esc(live.join(', ') || 'none')}</small>`;
}
function rowHtml(c, i, ck) {
  return `<button class="row" id="row${i}" data-i="${i}" draggable="true" aria-expanded="${i === sel}"><span class="num">${+settings.start + i}</span>${shot(c)}<span><b>${esc(c.name || 'Untitled')}</b>${sum(c, ck.on)}</span>${ck.warn.length ? '<span class="flag">Check</span>' : ''}</button>`;
}
function presetMenu(k, c) {
  const names = settings.names[k], ks = Object.keys(names).filter(p => names[p]).map(Number);
  if (c[k] !== '' && !ks.includes(+c[k])) ks.push(+c[k]);
  return `<label for="${k}">Camera ${k[1]} position<select id="${k}"><option value="">Leave it where it is</option>${ks.sort((a, b) => a - b).map(p => `<option value="${p}"${c[k] !== '' && +c[k] === p ? ' selected' : ''}>${p}: ${esc(presetName(k, p))}</option>`).join('')}</select></label>`;
}
function editor(c, ck) {
  const L = LAYOUTS[c.layout];
  const opts = (o, v) => o.map(([k, t]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('');
  return `<div class="edit"><div class="top"><h2 style="flex:1">Cue ${+settings.start + sel}</h2>
  <button id="up" ${sel ? '' : 'disabled'}>Move up</button><button id="down" ${sel < cues().length - 1 ? '' : 'disabled'}>Move down</button></div>
  ${ck.warn.map(w => `<p class="warn"><span>${esc(w.text)}</span>${w.fix ? '<button class="fix">Go wide first</button>' : ''}</p>`).join('')}
  <label for="name">Name<input id="name" value="${esc(c.name)}" maxlength="40" autocomplete="off"></label>
  <fieldset><legend>How it starts</legend><div class="opt">
   <label><input type="radio" name="wide" id="w1" ${c.wide ? 'checked' : ''}>Go wide first (two presses)</label>
   <label><input type="radio" name="wide" id="w0" ${c.wide ? '' : 'checked'}>Change right away (one press)</label></div></fieldset>
  ${shot(c)}
  <div class="two"><label for="layout">Picture<select id="layout">${opts(Object.entries(LAYOUTS).map(([k, l]) => [k, l.name]), c.layout)}</select></label>
  ${L.pick ? `<label for="cam">${c.layout === 'full' ? 'Showing' : 'Camera in the box'}<select id="cam">${opts(L.pick.map(k => [k, k === 'slides' ? 'Slides' : 'Camera ' + k]), c.cam)}</select></label>` : ''}</div>
  <div class="two">${presetMenu('p2', c)}${presetMenu('p3', c)}</div>
  <div class="two">${MICS.map(m => `<label for="mic-${m.id}">${esc(m.name)} mic<select id="mic-${m.id}">${opts(m.streamOnly ? [['', 'No change'], ['on', 'On (stream)'], ['off', 'Off (stream)']] : [['', 'No change'], ['on', 'On'], ['stream', 'On, stream only'], ['off', 'Off']], c.mics[m.id] || '')}</select></label>`).join('')}</div>
  <p class="hint">“On, stream only” leaves the room sound as it was. The choir mic is only ever changed on the stream.</p>
  <div class="top"><button id="after">Add cue after this</button><button id="dup">Duplicate</button><button id="del">Delete cue</button></div></div>`;
}
function render() {
  const a = document.activeElement, fid = a && a.id, C = cues();
  sel = Math.max(0, Math.min(sel, C.length - 1));
  const ck = Cues.check(C, settings), ed = C.length ? editor(C[sel], ck[sel]) : '';
  $('cues').innerHTML = C.map((c, i) => `<li>${rowHtml(c, i, ck[i])}${i === sel && !wide.matches ? ed : ''}</li>`).join('');
  $('side').innerHTML = wide.matches ? ed : '';
  $('none').hidden = !ready || C.length > 0;
  $('lists').innerHTML = Object.entries(lists).sort((x, y) => x[1].name.localeCompare(y[1].name)).map(([k, l]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
  const none = !list();
  for (const k of ['renList', 'delList', 'add', 'lists']) $(k).disabled = none;
  $('newList').disabled = !ready; $('undo').disabled = !past.length; $('redo').disabled = !future.length;
  $('get').disabled = !C.length || !base || !downloads;
  if (fid && $(fid) && document.activeElement !== $(fid)) $(fid).focus({ preventScroll: true });
}
function rowOnly() { const ck = Cues.check(cues(), settings)[sel], r = $('row' + sel); if (r) r.outerHTML = rowHtml(cues()[sel], sel, ck); $('undo').disabled = false; $('redo').disabled = true; }
function renderSettings() {
  for (const k of ['p2', 'p3']) {
    const last = Math.max(...Object.keys(settings.names[k]).map(Number), k === 'p2' ? 23 : 16);
    $('n' + k[1]).innerHTML = Array.from({ length: last + 1 }, (_, p) => `<div><span class="num" style="align-self:center">${p}</span><input id="nm-${k}-${p}" aria-label="Camera ${k[1]} preset ${p} name" maxlength="40" value="${esc(settings.names[k][p] || '')}"></div>`).join('');
  }
  for (const k of ['move', 'fade', 'start']) $(k).value = settings[k];
}

// ---- actions
const fresh = () => ({ name: 'New cue', wide: true, layout: 'full', cam: 2, p2: '', p3: '', mics: {} });
function insert(at, c) { change(() => cues().splice(at, 0, c)); sel = at; render(); $('row' + sel).scrollIntoView({ block: 'nearest' }); const n = $('name'); if (n) { n.focus({ preventScroll: true }); n.select(); } }
function move(from, to) { if (to < 0 || to >= cues().length || from === to) return; change(() => { const [c] = cues().splice(from, 1); cues().splice(to, 0, c); }); sel = to; render(); }
function ask(title, text, opt = {}) {
  $('askT').textContent = title; $('askP').textContent = text; $('askP').hidden = !text;
  $('askL').hidden = opt.name == null; $('askI').required = opt.name != null; $('askI').value = opt.name || ''; $('askS').hidden = !opt.from; $('askOk').textContent = opt.ok || 'OK';
  const d = $('ask'); d.returnValue = ''; d.showModal(); if (opt.name != null) $('askI').select();
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'ok' ? { name: $('askI').value.trim(), from: $('askF').value } : null), { once: true }));
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.classList.contains('row')) { sel = +b.dataset.i; render(); if (!wide.matches) $('row' + sel).scrollIntoView({ block: 'nearest' }); return; }
  if (b.classList.contains('fix')) { change(() => { cues()[sel].wide = true; }); return render(); }
  switch (b.id) {
    case 'up': return move(sel, sel - 1);
    case 'down': return move(sel, sel + 1);
    case 'after': return insert(sel + 1, fresh());
    case 'add': return insert(cues().length, fresh());
    case 'dup': return insert(sel + 1, copy(cues()[sel]));
    case 'del': change(() => cues().splice(sel, 1)); render(); return say('Cue deleted. Undo brings it back.');
    case 'undo': return step(past, future);
    case 'redo': return step(future, past);
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'name') { change(() => { cues()[sel].name = e.target.value; }, 'name' + sel); rowOnly(); }
});
document.addEventListener('change', e => {
  const t = e.target, id = t.id, c = cues()[sel];
  if (id === 'lists') { cur = t.value; sel = 0; return render(); }
  if (id === 'name') { if (past.length) past[past.length - 1].tag = ''; return; }
  if (/^nm-/.test(id)) { const [, k, p] = id.split('-'); settings.names[k][p] = t.value.trim(); touch('settings'); return render(); }
  if (['move', 'fade', 'start'].includes(id)) {
    const v = Math.min(+t.max, Math.max(+t.min, id === 'start' ? Math.round(+t.value) : +t.value)); if (t.value !== '' && !isNaN(v)) settings[id] = v; t.value = settings[id];
    touch('settings'); return render();
  }
  if (!c || !t.closest('.edit')) return;
  change(() => {
    if (id === 'w1' || id === 'w0') c.wide = id === 'w1';
    else if (id === 'layout') { c.layout = t.value; const L = LAYOUTS[c.layout]; c.cam = L.pick ? (L.fill || (L.pick.includes(c.cam) ? c.cam : 2)) : 2; }
    else if (id === 'cam') c.cam = t.value === 'slides' ? 'slides' : +t.value;
    else if (id === 'p2' || id === 'p3') c[id] = t.value === '' ? '' : +t.value;
    else if (/^mic-/.test(id)) { if (t.value) c.mics[id.slice(4)] = t.value; else delete c.mics[id.slice(4)]; }
  });
  render();
});
$('newList').onclick = async () => {
  const r = await ask('New list', 'Keep one list for each season or kind of service.', { name: 'New season', from: true, ok: 'Create list' }); if (!r || !r.name) return;
  const k = 'l' + Date.now().toString(36);
  lists[k] = { name: r.name, cues: r.from === 'copy' ? copy(cues()) : r.from === 'sunday' ? copy(sunday) : [] };
  cur = k; sel = 0; touch(k); render();
};
$('renList').onclick = async () => { const r = await ask('Rename list', '', { name: list().name, ok: 'Rename' }); if (r && r.name) { list().name = r.name; touch(cur); render(); } };
$('delList').onclick = async () => {
  if (!await ask('Delete “' + list().name + '”?', 'This can’t be undone. It doesn’t change anything in Companion.', { ok: 'Delete list' })) return;
  const k = cur; delete lists[k]; cur = Object.keys(lists)[0] || ''; sel = 0; past = past.filter(p => p.cur !== k); future = future.filter(p => p.cur !== k); touch(k); render();
};
$('get').onclick = async () => {
  const n = list().name.replace(/[^\w \-]/g, '').trim() || 'Cues', name = n + ' ' + new Date().toLocaleDateString('en-CA');
  try {
    const r = Cues.build(base, cues(), Object.assign({}, settings, { pageName: n }));
    await downloads.save({ filename: name + '.zip', data: Cues.zip(name + '.companionconfig', r.text) });
    const bad = Cues.check(cues(), settings).filter(c => c.warn.length).length;
    say(`Downloaded ${r.presses} presses.` + (bad ? ` ${bad} ${bad === 1 ? 'cue is' : 'cues are'} marked Check.` : ' Import it onto page 12 in Companion.'));
  } catch (e) { say(e && e.code === 'declined' ? 'Download canceled.' : 'The download didn’t work here. Try opening this page in a browser on a computer.'); }
};
// drag to reorder
let from = -1;
$('cues').addEventListener('dragstart', e => { const r = e.target.closest('.row'); if (r) { from = +r.dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); } });
const clear = () => document.querySelectorAll('li.drop').forEach(x => x.classList.remove('drop'));
$('cues').addEventListener('dragover', e => { const l = e.target.closest('li'); if (from < 0 || !l) return; e.preventDefault(); clear(); l.classList.add('drop'); });
$('cues').addEventListener('drop', e => { const l = e.target.closest('li'); if (from < 0 || !l) return; e.preventDefault(); let to = [...$('cues').children].indexOf(l); if (to > from) to--; clear(); move(from, to); from = -1; });
$('cues').addEventListener('dragend', () => { clear(); from = -1; });
document.addEventListener('keydown', e => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || /^(INPUT)$/.test(e.target.tagName) && e.target.type !== 'radio' || $('ask').open) return;
  e.preventDefault(); e.shiftKey ? step(future, past) : step(past, future);
});
wide.addEventListener('change', render);

// ---- start
async function start(was) {
  render(); renderSettings();
  const use = n => window.claude && claude.use ? claude.use(n).catch(() => null) : Promise.resolve(null);
  use('downloads').then(d => { downloads = d; render(); });
  const get = f => fetch(f).then(r => { if (!r.ok) throw Error(f); return r.json(); });
  try { [base, sunday] = await Promise.all([get('base.json'), get('sunday.json')]); } catch (e) { return say('Part of this page didn’t load. Reload to try again.'); }
  const slow = setTimeout(() => { if (!ready) say('Still loading your lists…'); }, 10000);
  db = await use('db');
  const open = () => { clearTimeout(slow); ready = true; };
  if (was && was.unsaved) { Object.assign(lists, was.unsaved); }
  if (!db) { open(); lists = Object.assign({ demo: { name: 'Normal Sunday', cues: copy(sunday) } }, lists); cur = Object.keys(lists)[0]; render(); return say('Saving isn’t available here, so changes last only until you close this page.'); }
  db.doc('settings/main').onSnapshot(s => {
    if (!s.exists || dirty.has('settings') || saving) return;
    settings = Object.assign({}, settings, copy(s.data())); render(); if (!$('more').contains(document.activeElement)) renderSettings();
  }, () => {});
  db.collection('lists').onSnapshot(q => {
    if (q.metadata && q.metadata.fromCache && !q.docs.length && !ready) return;
    const got = {}; q.docs.forEach(d => { got[d.id] = copy(d.data()); });
    if (saving) return;
    dirty.forEach(k => { if (k !== 'settings') { if (lists[k]) got[k] = lists[k]; else delete got[k]; } });
    const first = !ready, same = JSON.stringify(got) === JSON.stringify(lists); lists = got; open();
    if (first && was && lists[was.cur]) { cur = was.cur; sel = was.sel; }
    if (!lists[cur]) { cur = Object.keys(lists).sort((a, b) => lists[a].name.localeCompare(lists[b].name))[0] || ''; sel = 0; }
    if (first || !same) render();
    if (first) say(cur ? 'Changes save as you make them.' : 'Press New list to start from the normal Sunday.');
    if (first && was && was.unsaved) { Object.keys(was.unsaved).forEach(k => { lists[k] = was.unsaved[k]; touch(k); }); render(); }
  }, () => { open(); say('Couldn’t load your lists. Reload to try again.'); render(); });
}
const hot = window.claude && claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => { const u = {}; dirty.forEach(k => { if (lists[k]) u[k] = lists[k]; }); return { cur, sel, unsaved: Object.keys(u).length ? u : null }; });
if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
}
