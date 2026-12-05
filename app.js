// Donato Plumbing - QA/QC Plumbing Rough-In app
'use strict';

const APP_URL = location.href.split('#')[0].split('?')[0];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TOTAL_UNITS = FLOORS.reduce((n, f) => n + f.units, 0);
const NEW_SECTION = '__new__';
const ANSWERS = [['Y', 'Y', 'Yes'], ['N', 'N', 'No'], ['NA', 'N/A', 'Not applicable']];
const BLANK_A = { answer: null, notes: '', corrective_action: '', responsible: '', due_date: null, corrected_on: null, verified_by: '', fixed_by: '', fixed_on: null, verified_on: null };
const BLANK_U = { inspected_on: null, inspected_by: '', comments: '' };
const PHOTO_MAX = 12;             // photos per error
const DATE_FIELDS = { due_date: 1, corrected_on: 1, inspected_on: 1, fixed_on: 1, verified_on: 1 };
const DEPTH = { home: 0, floor: 1, questions: 1, unit: 2, punch: 2, qnew: 2, qedit: 2, detail: 3, sign: 3 };
const ROLES = [['donato', 'Donato Representative'], ['ccm', 'CCM Representative']];
const BACK = '<svg width="8" height="13" viewBox="0 0 8 13" aria-hidden="true"><path d="M6.4 1.4 1.4 6.5l5 5.1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const sb = new Supa(SB_URL, SB_KEY, 'dq_session', BUCKET);
const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const two = n => String(n).padStart(2, '0');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const akey = (f, u, q) => f + '|' + u + '|' + q;
const ukey = (f, u) => f + '|' + u;
const skey = (f, u, role) => f + '|' + u + '|' + role;
const floorOf = f => FLOORS.find(x => x.floor === f);
const oneLine = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

// "2026-11-10T23:35:12.123456+00:00" -> whole milliseconds, counted the same way the server counts them.
// Done by hand so every browser reads the database's timestamps identically.
function tsMs(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d+))?\s*(Z|[+-]\d\d(?::?\d\d)?)?$/.exec(String(s == null ? '' : s));
  if (!m) { const t = Date.parse(s); return isNaN(t) ? 0 : t; }
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) + +((m[7] || '') + '000').slice(0, 3);
  const o = m[8];
  if (o && o !== 'Z') t -= (o[0] === '-' ? -1 : 1) * (+o.slice(1, 3) * 60 + (o.length > 3 ? +o.slice(-2) : 0)) * 60000;
  return t;
}
function fmtStamp(d) {
  const h = d.getHours();
  return MON[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + '  ' + (h % 12 || 12) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()) + ' ' + (h >= 12 ? 'PM' : 'AM');
}
function localInput(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + 'T' + two(d.getHours()) + ':' + two(d.getMinutes()); }
function fmtISODay(s) { if (!s) return ''; const [y, m, d] = String(s).split('-').map(Number); return MON[m - 1] + ' ' + d + ', ' + y; }
function todayISO() { const d = new Date(); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }

// things kept on this phone (sign-in, a copy of the data for when there is no signal, changes waiting to upload)
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
};

const S = {
  loaded: false,        // the checklist data is here (from the server, or the copy kept on this phone)
  failed: false,        // the first download failed and there is no copy on this phone
  q: {},                // questions by id
  ans: {},              // saved answers by "floor|unit|question"
  units: {},            // saved unit records by "floor|unit"
  project: { project_location: '', t: 0 },
  photos: {},           // saved photos of errors, by id
  sigs: {},             // sign-off signatures by "floor|unit|role"
  pend: {},             // photos still waiting to upload, by their local id
  blob: {},             // previews of photos uploaded from this phone, by file path
  out: store.get('dq_out', {}) || {},   // changes waiting to upload
  dead: {},             // rows deleted while a download was on its way
  editor: false, guest: false, live: false, netDown: false,
  rev: 0,               // goes up whenever anything shown could have changed
  seq: 0,               // goes up whenever data from the server is applied
  redo: null, signDirty: false,
  cacheRev: -1, stale: false, draft: null, ren: null, pf: 'open', detailBack: null, flashQ: null, newSec: null, tap: null,
  day: todayISO()
};

// the back button row sticks just under the header, so it can be reached without scrolling up
(() => {
  const hdr = document.querySelector('header');
  const setH = () => document.documentElement.style.setProperty('--hh', hdr.offsetHeight + 'px');
  if (window.ResizeObserver) new ResizeObserver(setH).observe(hdr);
  window.addEventListener('resize', setH); setH();
  window.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 6), { passive: true });
})();

// ---------------------------------------------------------------- the checklist: questions, answers, results
let qlCache = null;
// Active questions in checklist order, numbered 1, 2, 3 ... and grouped into sections.
function QL() {
  if (qlCache && qlCache.rev === S.rev) return qlCache;
  const all = Object.keys(S.q).map(k => S.q[k]);
  const byPos = (a, b) => a.position - b.position || a.id - b.id;
  const secs = [], byName = {}, list = [], byId = {};
  all.filter(q => !q.removed).sort(byPos).forEach(q => {
    let s = byName[q.section];
    if (!s) { s = byName[q.section] = { name: q.section, i: secs.length, items: [] }; secs.push(s); }
    s.items.push({ id: q.id, n: 0, section: q.section, question: q.question, pa: q.problem_answer, position: q.position, proof: !!q.proof, sec: s });
  });
  let n = 0;
  secs.forEach(s => s.items.forEach(it => { it.n = ++n; list.push(it); byId[it.id] = it; }));
  qlCache = { rev: S.rev, list, secs, byId, removed: all.filter(q => q.removed).sort(byPos) };
  return qlCache;
}

// what is on screen for one answer: the saved row plus any change still waiting to upload
function ansRow(f, u, qid) {
  const k = akey(f, u, qid), s = S.ans[k], o = S.out['a|' + k];
  if (!o) return s || null;
  return Object.assign({}, BLANK_A, s, o.p);
}
function unitRow(f, u) {
  const k = ukey(f, u), s = S.units[k], o = S.out['u|' + k];
  if (!o) return s || BLANK_U;
  return Object.assign({}, BLANK_U, s, o.p);
}

// Same rule as the tracker: N/A is N/A; a Y or N that matches the question's problem answer is a deficiency; otherwise OK.
function resultOf(answer, pa) {
  if (!answer) return '';
  if (answer === 'NA') return 'na';
  return answer === pa ? 'def' : 'ok';
}
// Closed once "Corrected on" has a date; Overdue once the due date has passed; otherwise Open.
function defStatus(r, day) {
  if (r.corrected_on) return 'closed';
  return r.due_date && r.due_date < (day || todayISO()) ? 'overdue' : 'open';
}
function hasDetails(r) { return !!(r.notes || r.corrective_action || r.responsible || r.due_date || r.corrected_on || r.verified_by || r.fixed_by || r.fixed_on || r.verified_on); }
// Fix & Verify: marked fixed (with an after photo) but not checked by an inspector yet. It still counts as open until it is verified.
function isWaiting(r) { return !!(r && r.fixed_on && !r.corrected_on); }
// the label an error shows: Closed, Fixed · waiting for check, Overdue or Open
function shownStatus(r, day) { const st = defStatus(r, day); return st !== 'closed' && isWaiting(r) ? 'fixed' : st; }

let statCache = { rev: -1, day: '', units: {} };
// Not started: nothing answered. Fail: any open or overdue deficiency. Pass: every item answered and none open. Otherwise in progress.
function unitStats(f, u) {
  const day = todayISO();
  if (statCache.rev !== S.rev || statCache.day !== day) statCache = { rev: S.rev, day, units: {} };
  const k = ukey(f, u);
  if (statCache.units[k]) return statCache.units[k];
  const list = QL().list;
  let answered = 0, defs = 0, open = 0, overdue = 0, closed = 0, fixed = 0;
  for (let i = 0; i < list.length; i++) {
    const q = list[i], r = ansRow(f, u, q.id);
    if (!r || !r.answer) continue;
    answered++;
    if (resultOf(r.answer, q.pa) !== 'def') continue;
    defs++;
    const st = defStatus(r, day);
    if (st === 'closed') closed++; else { open++; if (st === 'overdue') overdue++; if (isWaiting(r)) fixed++; }
  }
  const total = list.length;
  const result = answered === 0 ? 'none' : open > 0 ? 'fail' : answered >= total ? 'pass' : 'prog';
  return (statCache.units[k] = { total, answered, defs, open, overdue, closed, fixed, result });
}

function floorStats(fl) {
  const s = { pass: 0, fail: 0, prog: 0, none: 0, answered: 0, total: 0, defs: 0, open: 0, overdue: 0, closed: 0, fixed: 0 };
  for (let u = 1; u <= fl.units; u++) {
    const st = unitStats(fl.floor, u);
    s[st.result]++; s.answered += st.answered; s.total += st.total; s.defs += st.defs; s.open += st.open; s.overdue += st.overdue; s.closed += st.closed; s.fixed += st.fixed;
  }
  return s;
}

// every deficiency on a floor, in unit order then checklist order (the punch list)
function floorDefs(fl) {
  const list = QL().list, out = [], day = todayISO();
  for (let u = 1; u <= fl.units; u++) {
    for (let i = 0; i < list.length; i++) {
      const q = list[i], r = ansRow(fl.floor, u, q.id);
      if (r && resultOf(r.answer, q.pa) === 'def') out.push({ u, q, r, st: defStatus(r, day) });
    }
  }
  return out;
}

const RES = { pass: ['ok', 'Pass'], fail: ['bad', 'Fail'], prog: ['prog', 'In progress'], none: ['todo', 'Not started'] };
const DST = { open: ['warn', 'Open'], overdue: ['bad', 'Overdue'], fixed: ['prog', 'Fixed · waiting for check'], closed: ['ok', 'Closed'] };
const resPill = r => '<span class="pill ' + RES[r][0] + '">' + RES[r][1] + '</span>';
const defPill = s => '<span class="pill ' + DST[s][0] + '">' + DST[s][1] + '</span>';

// ---------------------------------------------------------------- toasts, sheets, busy
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

function openSheet(html, onMount) {
  const wrap = $('#sheetWrap');
  wrap.innerHTML = '<div class="dim"></div><div class="sheet">' + html + '</div>';
  wrap.classList.add('on');
  const close = () => { wrap.classList.remove('on'); wrap.innerHTML = ''; };
  $('.dim', wrap).onclick = close;
  if (onMount) onMount($('.sheet', wrap), close);
  return close;
}

function choose(title, options, text) {          // options: [{label, value, style, sub}]
  return new Promise(res => {
    const close = openSheet('<div class="sh-title">' + esc(title) + '</div>' + (text ? '<div class="sh-text">' + esc(text) + '</div>' : '') +
      options.map((o, i) => '<button type="button" class="sh-btn ' + (o.style || '') + '" data-i="' + i + '">' + esc(o.label) + (o.sub ? '<span class="sh-sub">' + esc(o.sub) + '</span>' : '') + '</button>').join('') +
      '<button type="button" class="sh-btn cancel" data-i="-1">Cancel</button>', (el, done) => {
      el.querySelectorAll('button').forEach(b => b.onclick = () => { done(); const i = +b.dataset.i; res(i < 0 ? null : options[i].value); });
    });
    $('#sheetWrap .dim').onclick = () => { close(); res(null); };
  });
}

function busy(msg) {
  const b = $('#busy');
  if (msg === false) { b.classList.remove('on'); return; }
  b.querySelector('.bmsg').textContent = msg;
  b.classList.add('on');
}

function saveErrorText(e) {
  if (isNetworkError(e)) return 'No signal. Try again when you have signal.';
  if (e.status === 401 || e.status === 403 || e.code === '42501') return 'Your email isn’t on the editor list.';
  return 'Couldn’t save: ' + e.message;
}

// ---------------------------------------------------------------- data from the server
function bump() { S.rev++; }

// Rows as the database sends them (API replies and live updates). A row only replaces an older one.
// Each returns 1 when something changed, 0 when it is the copy we already have, -1 when it is older than ours.
function sameFields(a, b, keys) { return keys.every(k => a[k] === b[k]); }
const A_KEYS = ['answer', 'notes', 'corrective_action', 'responsible', 'due_date', 'corrected_on', 'verified_by', 'fixed_by', 'fixed_on', 'verified_on'];
const U_KEYS = ['inspected_on', 'inspected_by', 'comments'];
const Q_KEYS = ['section', 'question', 'problem_answer', 'position', 'removed', 'proof'];
function putAnswer(r) {
  const k = akey(r.floor, r.unit, r.question_id), t = tsMs(r.updated_at), old = S.ans[k];
  if (old && old.t > t) return -1;
  const row = { floor: r.floor, unit: r.unit, question_id: r.question_id, answer: r.answer || null, notes: r.notes || '', corrective_action: r.corrective_action || '',
    responsible: r.responsible || '', due_date: r.due_date || null, corrected_on: r.corrected_on || null, verified_by: r.verified_by || '',
    fixed_by: r.fixed_by || '', fixed_on: r.fixed_on || null, verified_on: r.verified_on || null, t, s: S.seq + 1 };
  if (old && old.t === t && sameFields(old, row, A_KEYS)) return 0;
  S.ans[k] = row;
  return old && sameFields(old, row, A_KEYS) ? 1 : 2;          // 1: only saved again, nothing on screen changes
}
function putUnit(r) {
  const k = ukey(r.floor, r.unit), t = tsMs(r.updated_at), old = S.units[k];
  if (old && old.t > t) return -1;
  const row = { floor: r.floor, unit: r.unit, inspected_on: r.inspected_on || null, inspected_by: r.inspected_by || '', comments: r.comments || '', t, s: S.seq + 1 };
  if (old && old.t === t && sameFields(old, row, U_KEYS)) return 0;
  S.units[k] = row;
  return old && sameFields(old, row, U_KEYS) ? 1 : 2;
}
function putQuestion(r) {
  const t = tsMs(r.updated_at), old = S.q[r.id];
  if (old && old.t > t) return -1;
  const row = { id: r.id, section: r.section, question: r.question, problem_answer: r.problem_answer, position: +r.position, removed: !!r.removed_at, proof: !!r.proof_photos, t, s: S.seq + 1 };
  if (old && old.t === t && sameFields(old, row, Q_KEYS)) return 0;
  S.q[r.id] = row;
  return 1;
}
function putProject(r) {
  const t = tsMs(r.updated_at), loc = r.project_location || '';
  if (S.project.t > t) return -1;
  if (S.project.t === t && S.project.project_location === loc) return 0;
  S.project = { project_location: loc, t };
  return 1;
}
function putPhoto(r) {                          // a photo only changes if it is moved to another unit or item
  const o = S.photos[r.id];
  if (o && o.floor === r.floor && o.unit === r.unit && o.question_id === r.question_id && o.after === !!r.after) return 0;
  S.photos[r.id] = { id: r.id, floor: r.floor, unit: r.unit, question_id: r.question_id, path: r.path, taken: r.taken_at ? tsMs(r.taken_at) : null, t: tsMs(r.created_at), after: !!r.after, s: S.seq + 1 };
  return 1;
}
function putSig(r) {
  const k = skey(r.floor, r.unit, r.role), t = tsMs(r.updated_at), old = S.sigs[k];
  if (old && old.t >= t) return old.t === t ? 0 : -1;
  S.sigs[k] = { floor: r.floor, unit: r.unit, role: r.role, print_name: r.print_name || '', signed_on: r.signed_on || null, path: r.path, t, s: S.seq + 1 };
  return 1;
}
function signedUnit(f, u) { return !!(S.sigs[skey(f, u, 'donato')] && S.sigs[skey(f, u, 'ccm')]); }
function applied() { S.seq++; bump(); }

// a live update from another phone (or the echo of our own change)
function onLiveChange(table, d) {
  if (d.errors && d.errors.length) { scheduleRefresh(); return; }       // the update came through incomplete: fetch a fresh copy instead
  let res;
  if (d.type === 'DELETE') {
    const o = d.old_record || {};
    if (table === 'roughin_answers' && o.floor != null && o.unit != null && o.question_id != null) { const k = akey(o.floor, o.unit, o.question_id); delete S.ans[k]; S.dead['a|' + k] = S.seq + 1; res = 1; }
    else if (table === 'roughin_units' && o.floor != null && o.unit != null) { const k = ukey(o.floor, o.unit); delete S.units[k]; S.dead['u|' + k] = S.seq + 1; res = 1; }
    else if (table === 'roughin_questions' && o.id != null) { delete S.q[o.id]; S.dead['q|' + o.id] = S.seq + 1; res = 1; }
    else if (table === 'roughin_photos' && o.id != null) { delete S.photos[o.id]; S.dead['ph|' + o.id] = S.seq + 1; res = 1; }
    else if (table === 'roughin_signatures' && o.floor != null && o.unit != null && o.role) { const k = skey(o.floor, o.unit, o.role); delete S.sigs[k]; S.dead['sg|' + k] = S.seq + 1; res = 1; }
  } else if (d.record) {
    const r = d.record, isA = table === 'roughin_answers', isU = table === 'roughin_units';
    const shown = () => (isA ? ansRow(r.floor, r.unit, r.question_id) : unitRow(r.floor, r.unit));
    const before = isA || isU ? shown() : null;
    if (table === 'roughin_answers') res = putAnswer(d.record);
    else if (table === 'roughin_units') res = putUnit(d.record);
    else if (table === 'roughin_questions') res = putQuestion(d.record);
    else if (table === 'roughin_project') { res = putProject(d.record); if (res > 0) showAddress(); }
    else if (table === 'roughin_photos') res = putPhoto(d.record);
    else if (table === 'roughin_signatures') res = putSig(d.record);
    if (res > 0 && before) { const now = shown(); if (now && sameFields(before, now, isA ? A_KEYS : U_KEYS)) res = 1; else res = 2; }
  }
  if (res === undefined) { scheduleRefresh(); return; }                  // a message we can't read: fetch a fresh copy instead
  if (res > 0) {
    applied();
    if (!(res === 1 && (table === 'roughin_answers' || table === 'roughin_units'))) scheduleRender();     // no redraw when the page would look the same
    if (table === 'roughin_photos') refreshPhotos();
  }
  else if (res < 0) scheduleCheck();                                     // older than what we have: make sure we are in step
}

// Put a full download in place. Anything that arrived while it was on its way (seq > seq0) is newer and is kept.
function applySnapshot(s, seq0) {
  const q = {}, ans = {}, units = {}, photos = {};
  (s.photos || []).forEach(a => {
    if (S.dead['ph|' + a[0]] > seq0) return;
    const o = S.photos[a[0]];
    photos[a[0]] = o && o.floor === a[1] && o.unit === a[2] && o.question_id === a[3] && o.after === !!a[7] ? o      // the server's copy wins if the photo was moved
      : { id: a[0], floor: a[1], unit: a[2], question_id: a[3], path: a[4], taken: a[5] == null ? null : a[5], t: a[6] || 0, after: !!a[7], s: 0 };
  });
  Object.keys(S.photos).forEach(k => { if (!photos[k] && S.photos[k].s > seq0) photos[k] = S.photos[k]; });
  (s.questions || []).forEach(r => {
    if (S.dead['q|' + r.id] > seq0) return;
    const row = { id: r.id, section: r.section, question: r.question, problem_answer: r.problem_answer, position: +r.position, removed: !!r.removed, proof: !!r.proof, t: r.t || 0, s: 0 }, old = S.q[r.id];
    q[r.id] = old && old.t > row.t ? old : row;
  });
  (s.answers || []).forEach(a => {
    const k = akey(a[0], a[1], a[2]);
    if (S.dead['a|' + k] > seq0) return;
    const row = { floor: a[0], unit: a[1], question_id: a[2], answer: a[3] || null, t: a[4] || 0, notes: a[5] || '', corrective_action: a[6] || '', responsible: a[7] || '',
      due_date: a[8] || null, corrected_on: a[9] || null, verified_by: a[10] || '', fixed_by: a[11] || '', fixed_on: a[12] || null, verified_on: a[13] || null, s: 0 }, old = S.ans[k];
    ans[k] = old && old.t > row.t ? old : row;
  });
  (s.units || []).forEach(a => {
    const k = ukey(a[0], a[1]);
    if (S.dead['u|' + k] > seq0) return;
    const row = { floor: a[0], unit: a[1], inspected_on: a[2] || null, inspected_by: a[3] || '', comments: a[4] || '', t: a[5] || 0, s: 0 }, old = S.units[k];
    units[k] = old && old.t > row.t ? old : row;
  });
  const sigs = {};
  (s.sigs || []).forEach(a => {
    const k = skey(a[0], a[1], a[2]);
    if (S.dead['sg|' + k] > seq0) return;
    const row = { floor: a[0], unit: a[1], role: a[2], print_name: a[3] || '', signed_on: a[4] || null, path: a[5], t: a[6] || 0, s: 0 }, old = S.sigs[k];
    sigs[k] = old && old.t > row.t ? old : row;
  });
  Object.keys(S.sigs).forEach(k => { if (!sigs[k] && S.sigs[k].s > seq0) sigs[k] = S.sigs[k]; });
  Object.keys(S.q).forEach(k => { if (!q[k] && S.q[k].s > seq0) q[k] = S.q[k]; });
  Object.keys(S.ans).forEach(k => { if (!ans[k] && S.ans[k].s > seq0) ans[k] = S.ans[k]; });
  Object.keys(S.units).forEach(k => { if (!units[k] && S.units[k].s > seq0) units[k] = S.units[k]; });
  S.q = q; S.ans = ans; S.units = units; S.photos = photos; S.sigs = sigs; S.dead = {};
  if (s.project && (s.project.t || 0) >= S.project.t) S.project = { project_location: s.project.project_location || '', t: s.project.t || 0 };
  S.loaded = true; S.failed = false;
  bump();
  showAddress();
}

// the same shape the server sends, built from what this phone has (kept for when there is no signal)
function exportSnapshot() {
  return {
    project: { project_location: S.project.project_location, t: S.project.t },
    questions: Object.keys(S.q).map(k => { const q = S.q[k]; return { id: q.id, section: q.section, question: q.question, problem_answer: q.problem_answer, position: q.position, removed: q.removed, proof: !!q.proof, t: q.t }; }),
    answers: Object.keys(S.ans).map(k => { const a = S.ans[k]; return hasDetails(a) ? [a.floor, a.unit, a.question_id, a.answer, a.t, a.notes, a.corrective_action, a.responsible, a.due_date, a.corrected_on, a.verified_by, a.fixed_by, a.fixed_on, a.verified_on] : [a.floor, a.unit, a.question_id, a.answer, a.t]; }),
    units: Object.keys(S.units).map(k => { const u = S.units[k]; return [u.floor, u.unit, u.inspected_on, u.inspected_by, u.comments, u.t]; }),
    photos: Object.keys(S.photos).map(k => { const p = S.photos[k]; return [p.id, p.floor, p.unit, p.question_id, p.path, p.taken, p.t, !!p.after]; }),
    sigs: Object.keys(S.sigs).map(k => { const g = S.sigs[k]; return [g.floor, g.unit, g.role, g.print_name, g.signed_on, g.path, g.t]; })
  };
}
function saveCache() {
  if (!S.loaded || S.cacheRev === S.rev) return;
  if (store.set('dq_cache', exportSnapshot())) S.cacheRev = S.rev;
}
function loadCache() {
  const c = store.get('dq_cache', null);
  if (!c || !Array.isArray(c.questions) || !c.questions.length) return;
  try { applySnapshot(c, S.seq); S.cacheRev = S.rev; } catch (e) { S.q = {}; S.ans = {}; S.units = {}; S.photos = {}; S.sigs = {}; S.loaded = false; bump(); }
}

let refreshing = false, refreshAgain = false, refreshTimer = 0;
async function refresh() {
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true;
  try {
    const seq0 = S.seq;
    const snap = await sb.rpc('roughin_snapshot');
    if (!snap || !Array.isArray(snap.questions)) throw new Error('unexpected reply');
    applySnapshot(snap, seq0);
    setNet(true);
    saveCache();
    render(); refreshPhotos();
  } catch (e) {
    if (isNetworkError(e)) setNet(false);
    if (!S.loaded) { S.failed = true; render(); }
  }
  refreshing = false;
  if (refreshAgain) { refreshAgain = false; refresh(); }
}
function scheduleRefresh() { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 400); }
let checkTimer = 0;
function scheduleCheck() { clearTimeout(checkTimer); checkTimer = setTimeout(checkVersion, 2500); }

// a cheap check that this phone has exactly what the server has; downloads again only when it does not
function localVersion() {
  const agg = o => { let n = 0, m = 0; for (const k in o) { n++; if (o[k].t > m) m = o[k].t; } return [n, m]; };
  return { q: agg(S.q), a: agg(S.ans), u: agg(S.units), p: [1, S.project.t], ph: agg(S.photos), sg: agg(S.sigs) };
}
let checking = false;
async function checkVersion() {
  if (checking || refreshing) return;
  if (!S.loaded) { refresh(); return; }
  checking = true;
  try {
    const v = await sb.rpc('roughin_version'), l = localVersion();
    setNet(true);
    if (!v || ['q', 'a', 'u', 'p', 'ph', 'sg'].some(k => !v[k] || v[k][0] !== l[k][0] || v[k][1] !== l[k][1])) refresh();
  } catch (e) { if (isNetworkError(e)) setNet(false); }
  checking = false;
}

function setNet(ok) {
  if (ok && S.netDown) photoRetryAt = 0;                   // signal is back: photos can try again at the next check
  if (S.netDown === !ok) return;
  S.netDown = !ok;
  scheduleRender();
}

// ---------------------------------------------------------------- changes made on this phone
function saveOut() { store.set('dq_out', S.out); }
function pendingCount() { return Object.keys(S.out).length; }

// kind 'a' = an answer row, 'u' = a unit record. The change shows right away and is uploaded as soon as possible.
function queue(kind, f, u, qid, patch) {
  const key = kind === 'a' ? 'a|' + akey(f, u, qid) : 'u|' + ukey(f, u);
  let e = S.out[key];
  if (!e) e = S.out[key] = { k: kind, f, u, q: qid || 0, p: {}, v: 0 };
  Object.assign(e.p, patch);
  e.v++;
  saveOut();
  bump();
}

let flushing = false, flushAgain = false;
async function flush() {
  if (flushing) { flushAgain = true; return; }
  if (!S.editor || !sb.session || !pendingCount()) return;
  flushing = true;
  let size = 200, lost = 0, hadDown = S.netDown, changed = false;
  try {
    for (let round = 0; round < 400 && pendingCount(); round++) {
      // rows in one request must all carry the same columns, so group by table and by which fields changed
      const groups = {};
      Object.keys(S.out).forEach(key => { const e = S.out[key], sig = e.k + ':' + Object.keys(e.p).sort().join(','); (groups[sig] = groups[sig] || []).push(key); });
      const keys = groups[Object.keys(groups)[0]].slice(0, size);
      const isA = S.out[keys[0]].k === 'a';
      const sent = keys.map(key => ({ key, v: S.out[key].v }));
      const rows = keys.map(key => { const e = S.out[key]; return Object.assign(isA ? { floor: e.f, unit: e.u, question_id: e.q } : { floor: e.f, unit: e.u }, e.p); });
      let back;
      try {
        back = await sb.upsert(isA ? 'roughin_answers' : 'roughin_units', rows, isA ? 'floor,unit,question_id' : 'floor,unit');
      } catch (err) {
        if (isNetworkError(err)) { setNet(false); break; }                                   // no signal: keep everything and try again later
        if (err.status === 401 || err.status === 403 || err.code === '42501') { flushing = false; await lostAccess(); return; }
        if (keys.length > 1) { size = 1; continue; }                                          // one bad row must not hold up the rest
        delete S.out[keys[0]]; lost++; saveOut(); bump();
        continue;
      }
      setNet(true);
      const shown = r => (isA ? ansRow(r.floor, r.unit, r.question_id) : unitRow(r.floor, r.unit));
      const before = (back || []).map(shown);              // what the page shows now, waiting changes included
      (back || []).forEach(r => (isA ? putAnswer(r) : putUnit(r)));
      applied();
      sent.forEach(x => { const e = S.out[x.key]; if (e && e.v === x.v) delete S.out[x.key]; });
      (back || []).forEach((r, i) => { const now = shown(r); if (!now || !before[i] || !sameFields(before[i], now, isA ? A_KEYS : U_KEYS)) changed = true; });
      saveOut();
    }
  } finally {
    flushing = false;
  }
  if (lost) toast(plural(lost, 'change', 'changes') + ' couldn’t be saved.', 4200);
  if (S.netDown && !hadDown && pendingCount()) toast('No signal. Your changes are saved on this phone and upload when you have signal.', 4200);
  // The page already shows these changes. Redraw only if the server's copy differs, something was lost, or the
  // "saved on this phone" note changed: a full redraw after every tap costs battery for nothing.
  if (changed || lost || pendingNote() !== S.noteShown) scheduleRender();
  if (flushAgain) { flushAgain = false; flush(); }
}

// the server refused a change: signed out somewhere else, or no longer on the editor list
async function lostAccess() {
  await checkEditor();
  if (S.editor) return;
  toast(sb.session ? 'Your email isn’t on the editor list any more.' : 'You’ve been signed out. Sign in again to keep editing.', 4200);
  if (sb.session) await sb.signOut();
  await exitToStart();
}

// Is the signed-in person on the editor list? With no signal, go by the last answer the server gave for this email.
async function checkEditor() {
  if (!sb.session) { S.editor = false; return; }
  try {
    S.editor = (await sb.rpc('is_editor')) === true;
    if (S.editor) store.set('dq_ed', sb.email); else store.del('dq_ed');
  } catch (e) {
    if (isNetworkError(e)) S.editor = !!sb.session && store.get('dq_ed', null) === sb.email;
    else S.editor = false;
  }
}

// ---------------------------------------------------------------- routing
function route() {
  const h = location.hash;
  let m = h.match(/^#\/f\/(\d+)(?:\/(punch)|\/u\/(\d+)(?:\/(d|q)\/(\d+)|\/(sign))?)?\/?$/);
  if (m) {
    const fl = floorOf(+m[1]);
    if (fl) {
      if (m[2]) return { view: 'punch', floor: fl.floor };
      const u = m[3] ? +m[3] : 0;
      if (u >= 1 && u <= fl.units) {
        if (m[4] === 'd' && S.editor) return { view: 'detail', floor: fl.floor, unit: u, q: +m[5] };
        if (m[6]) return { view: 'sign', floor: fl.floor, unit: u };
        return { view: 'unit', floor: fl.floor, unit: u, q: m[4] ? +m[5] : 0 };
      }
      return { view: 'floor', floor: fl.floor };
    }
  }
  if (S.editor) {                                      // the question list is for editors only
    if (/^#\/questions\/?$/.test(h)) return { view: 'questions' };
    if (/^#\/questions\/new\/?$/.test(h)) return { view: 'qnew' };
    m = h.match(/^#\/questions\/e\/(\d+)\/?$/);
    if (m) return { view: 'qedit', id: +m[1] };
  }
  return { view: 'home' };
}

const scrollMem = {};
let curHash = location.hash, curRoute = route();
window.addEventListener('hashchange', () => {
  const prev = curRoute, prevHash = curHash;
  scrollMem[prevHash] = window.scrollY;
  curHash = location.hash; curRoute = route();
  if (curRoute.view === 'detail') S.detailBack = prev.view === 'punch' ? prevHash : null;
  if (curRoute.view !== 'qnew' && curRoute.view !== 'qedit') S.draft = null;
  if (curRoute.view !== 'questions') S.ren = null;
  S.redo = null; S.signDirty = false;
  render({ force: true });
  if (curRoute.view === 'unit' && curRoute.q) scrollToEl('q' + curRoute.q);
  else if (curRoute.view === 'questions' && S.flashQ) scrollToEl('qm' + S.flashQ);
  else window.scrollTo(0, DEPTH[curRoute.view] < DEPTH[prev.view] ? (scrollMem[curHash] || 0) : 0);
  S.flashQ = null;
});

function scrollToEl(id) {
  const el = document.getElementById(id);
  if (!el) { window.scrollTo(0, 0); return; }
  const r = el.getBoundingClientRect();
  window.scrollTo(0, Math.max(0, window.scrollY + r.top + r.height / 2 - window.innerHeight / 2));
  el.classList.add('flash');
}

// ---------------------------------------------------------------- drawing
let renderTimer = 0, pressing = false;
function scheduleRender() { clearTimeout(renderTimer); renderTimer = setTimeout(render, 60); }

// someone is in the middle of typing or picking a date: don't redraw under their fingers
function typing() {
  const a = document.activeElement;
  return !!(a && view.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || (curRoute.view === 'sign' && S.signDirty);      // or signing
}
// A redraw put off while typing happens once the box is left, but never between pressing and letting go of a
// button: that would swap the button out from under the finger (or mouse) and the tap would do nothing.
const catchUp = () => { if (S.stale && !typing() && !pressing) render(); };
document.addEventListener('pointerdown', () => { pressing = true; }, true);
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { pressing = false; setTimeout(catchUp, 150); }, true));
window.addEventListener('blur', () => { pressing = false; });
document.addEventListener('focusout', () => setTimeout(catchUp, 60));

function render(opts) {
  clearTimeout(renderTimer);
  const r = curRoute = route();
  const right = $('#tbRight');
  if (r.view === 'home') {
    let pass = 0;
    if (S.loaded) FLOORS.forEach(fl => { pass += floorStats(fl).pass; });
    right.innerHTML = S.loaded ? '<span class="tb-sub">' + pass + ' of ' + TOTAL_UNITS + ' units passed</span>' : '';
  } else right.textContent = r.view === 'floor' || r.view === 'punch' ? 'FLOOR ' + r.floor : r.view === 'unit' || r.view === 'detail' || r.view === 'sign' ? 'UNIT ' + r.unit : 'QUESTIONS';
  if (!S.loaded) {
    view.innerHTML = S.failed ? '<div class="empty">Can’t reach the server right now.<br>Check your signal and try again.<button type="button" class="btn" data-act="retry">Try again</button></div>' : '<div class="empty">Loading…</div>';
    return;
  }
  if ((typing() || pressing) && !(opts && opts.force)) { S.stale = true; return; }
  S.stale = false;
  S.noteShown = pendingNote();                              // the "saved on this phone" note as drawn now
  const y = window.scrollY;
  view.style.setProperty('--nw', QL().list.length > 99 ? '35px' : '27px');      // room for three-digit item numbers
  view.innerHTML = VIEWS[r.view](r);
  if (r.view === 'sign') view.querySelectorAll('.pad canvas').forEach(setupPad);
  if (window.scrollY !== y) window.scrollTo(0, y);
}

function modeBar() {
  const live = '<span class="live ' + (S.live ? 'up' : '') + '"><i></i>' + (S.live ? 'Live' : 'Connecting') + '</span>';
  if (S.editor) return '<div class="mbar"><span class="pill pe">✓ Editor</span>' + live + '<button type="button" class="link" data-act="signout">Sign out</button></div>';
  return '<div class="mbar"><span class="pill pv">View only</span>' + live + '</div>';     // guests: no sign-in link here
}

function pendingNote() {
  const n = pendingCount();
  if (!n) return '';
  if (!S.editor) return '<div class="note">' + plural(n, 'change is', 'changes are') + ' saved on this phone. Sign in as an editor to upload ' + (n === 1 ? 'it' : 'them') + '.</div>';
  if (S.netDown || navigator.onLine === false) return '<div class="note">No signal. ' + plural(n, 'change is', 'changes are') + ' saved on this phone and will upload when you have signal.</div>';
  return '';
}

function showAddress() { $('.st-addr').textContent = S.project.project_location; }

const VIEWS = {};

// ---------------------------------------------------------------- floors
VIEWS.home = () => {
  let h = modeBar() + pendingNote();
  h += '<div class="flds"><div class="fld"><b>Project / Location:</b>' +
    (S.editor ? '<input class="fin" data-pf="project_location" value="' + esc(S.project.project_location) + '" autocomplete="off" maxlength="200">' : '<span class="fv">' + esc(S.project.project_location) + '</span>') + '</div></div>';
  h += '<div class="sh"><i class="dot on"></i>FLOORS</div>';
  h += '<div class="ul">' + FLOORS.map(fl => {
    const st = floorStats(fl);
    const pill = st.total && st.pass === fl.units ? '<span class="pill ok">Passed</span>' : st.answered ? '<span class="pill prog">In progress</span>' : '<span class="pill todo">Not started</span>';
    return '<a class="uc" href="#/f/' + fl.floor + '"><div class="urw"><span>Floor ' + fl.floor + '</span>' + pill + '</div>' +
      '<div class="bar"><i style="width:' + (st.total ? 100 * st.answered / st.total : 0).toFixed(1) + '%"></i></div>' +
      '<div class="mt">' + st.pass + ' of ' + fl.units + ' units passed' + (st.open ? ' · <span class="red">' + st.open + ' open</span>' : '') + (signedCount(fl) ? ' · ' + signedCount(fl) + ' signed off' : '') + '</div></a>';
  }).join('') + '</div>';
  if (S.editor) {
    const ql = QL();
    h += '<div class="sh"><i class="dot ed"></i>EDITORS ONLY</div>';
    h += '<div class="ul"><a class="uc nb" href="#/questions"><div class="urw"><span>Checklist questions</span><span class="go">›</span></div>' +
      '<div class="mt">' + plural(ql.list.length, 'question', 'questions') + ' in ' + plural(ql.secs.length, 'section', 'sections') + ' · add, edit or remove</div></a></div>';
  }
  return h;
};

VIEWS.floor = r => {
  const fl = floorOf(r.floor), f = fl.floor, st = floorStats(fl);
  let h = '<div class="srow"><a class="bk" href="#/">' + BACK + 'All floors</a><span>' + st.pass + ' of ' + fl.units + ' units passed</span></div>' + pendingNote();
  h += '<div class="kp"><div class="' + (st.pass ? 'g' : 'z') + '"><b>' + st.pass + '</b><span>Passed</span></div><div class="' + (st.fail ? 'r' : 'z') + '"><b>' + st.fail + '</b><span>Failed</span></div>' +
    '<div class="' + (st.prog ? 'n' : 'z') + '"><b>' + st.prog + '</b><span>In progress</span></div><div class="z"><b>' + st.none + '</b><span>Not started</span></div></div>';
  h += '<div class="ul"><a class="uc nb" href="#/f/' + f + '/punch"><div class="urw"><span>Punch list</span>' +
    (st.open ? '<span class="pill warn">' + st.open + ' open</span>' : '<span class="pill todo">None open</span>') + '</div>' +
    '<div class="mt">' + (st.defs ? plural(st.defs, 'error', 'errors') + ' on this floor' + (st.overdue ? ' · <span class="red">' + st.overdue + ' overdue</span>' : '') + (st.fixed ? ' · ' + st.fixed + ' waiting for check' : '') + (st.closed ? ' · ' + st.closed + ' closed' : '')
      : 'No errors on this floor') + '</div></a></div>';
  h += '<div class="sh"><i class="dot on"></i>UNITS</div><div class="ul two">';
  for (let u = 1; u <= fl.units; u++) {
    const us = unitStats(f, u);
    h += '<a class="uc" href="#/f/' + f + '/u/' + u + '"><div class="urw"><span>Unit ' + u + '</span>' + resPill(us.result) + '</div>' +
      '<div class="bar"><i style="width:' + (us.total ? 100 * us.answered / us.total : 0).toFixed(1) + '%"></i></div>' +
      '<div class="mt">' + us.answered + ' of ' + us.total + ' answered' + (us.open ? ' · <span class="red">' + us.open + ' open</span>' : '') + (signedUnit(f, u) ? ' · <span class="okc">Signed ✓</span>' : '') + '</div></a>';
  }
  return h + '</div><div class="actions"><button type="button" class="btn alt" data-act="pdffloor">Export Floor ' + f + ' PDF</button></div>' +
    '<div class="hint" style="margin-top:8px">One PDF: a summary of every unit, the punch list, then the checklist, photos and signatures of each unit that has been started.</div>';
};

// ---------------------------------------------------------------- one unit: the checklist
function signedCount(fl) { let n = 0; for (let u = 1; u <= fl.units; u++) if (signedUnit(fl.floor, u)) n++; return n; }
function unitCount(st) { return st.answered + ' of ' + st.total + ' answered' + (st.total && st.answered >= st.total ? ' ✓' : ''); }

function unitResLine(st) {
  let t;
  if (st.result === 'none') t = 'Nothing answered yet';
  else if (st.result === 'pass') t = 'All ' + st.total + ' items answered, no open errors';
  else if (st.result === 'fail') t = plural(st.open, 'open error', 'open errors') + (st.overdue ? ' · ' + st.overdue + ' overdue' : '') + (st.fixed ? ' · ' + st.fixed + ' waiting for check' : '');
  else t = plural(st.total - st.answered, 'item', 'items') + ' left to answer';
  if (st.closed) t += ' · ' + st.closed + ' closed';
  return resPill(st.result) + '<span>' + t + '</span>';
}

function secCount(f, u, sec) {
  let n = 0;
  sec.items.forEach(q => { const r = ansRow(f, u, q.id); if (r && r.answer) n++; });
  const done = n >= sec.items.length;
  return '<span id="sc' + sec.i + '"' + (done ? ' class="okc"' : '') + '>' + n + ' of ' + sec.items.length + (done ? ' ✓' : '') + '</span>';
}

function defBlock(f, u, q, r) {
  const st = shownStatus(r), ed = S.editor, tag = ed ? 'button' : 'div';
  let h = '<' + tag + (ed ? ' type="button" data-det="' + q.id + '"' : '') + ' class="df ' + st + '"><span class="dh"><b>Error</b>' + defPill(st) +
    (ed ? '<span class="dl">' + (hasDetails(r) || photosOf(f, u, q.id).length ? 'Edit details' : 'Add details') + ' ›</span>' : '') + '</span>';
  h += defDetails(r) + photoStrip(f, u, q.id);
  return h + '</' + tag + '>';
}

// under an error, for editors: "Mark as fixed" while it is open, "Verify & close" once it is fixed
function fixButton(f, u, q, r) {
  if (!S.editor) return '';
  const st = shownStatus(r);
  if (st === 'closed') return '';
  return '<div class="fxa">' + (st === 'fixed'
    ? '<button type="button" class="fxb vfy" data-act="verify" data-q="' + q.id + '">✓ Verify &amp; close</button>'
    : '<button type="button" class="fxb mfx" data-act="markfixed" data-q="' + q.id + '">' + CAM_SM + 'Mark as fixed</button>') + '</div>';
}

// photos that show an OK item was done right (for questions with "Proof photos" turned on, like the shower body measurements)
function proofBlock(f, u, q) {
  const n = photosOf(f, u, q.id).length, ed = S.editor;
  if (!ed && !n) return '';
  const tag = ed ? 'button' : 'div';
  return '<' + tag + (ed ? ' type="button" data-det="' + q.id + '"' : '') + ' class="df pf"><span class="dh"><b>Proof photos</b>' + (n ? '<span class="pfn">' + n + '</span>' : '') +
    (ed ? '<span class="dl">' + (n ? 'Edit photos' : 'Add photos') + ' ›</span>' : '') + '</span>' + photoStrip(f, u, q.id) + '</' + tag + '>';
}

function defDetails(r) {
  let h = '';
  if (r.notes) h += '<span class="dn">' + esc(r.notes) + '</span>';
  const m = [];
  if (r.corrective_action) m.push('<span><b>Fix:</b> ' + esc(r.corrective_action) + '</span>');
  if (r.responsible) m.push('<span><b>Responsible:</b> ' + esc(r.responsible) + '</span>');
  if (r.due_date) m.push('<span><b>Due:</b> ' + esc(fmtISODay(r.due_date)) + '</span>');
  if (r.fixed_on) m.push('<span><b>Fixed by:</b> ' + esc(r.fixed_by || '—') + ' · ' + esc(fmtISODay(r.fixed_on)) + '</span>');
  else if (r.corrected_on) m.push('<span><b>Corrected:</b> ' + esc(fmtISODay(r.corrected_on)) + '</span>');
  if (r.verified_by || r.verified_on) m.push('<span><b>Verified by:</b> ' + esc(r.verified_by || '—') + (r.verified_on ? ' · ' + esc(fmtISODay(r.verified_on)) : '') + '</span>');
  if (m.length) h += '<span class="dm">' + m.join('') + '</span>';
  return h;
}

function rowHtml(f, u, q) {
  const r = ansRow(f, u, q.id), a = r ? r.answer : null, res = resultOf(a, q.pa);
  let h = '<div class="q" id="q' + q.id + '"><div class="qn">' + q.n + '.</div><div class="qt">' + esc(q.question) + '</div><div class="qa">';
  ANSWERS.forEach(o => {
    const on = a === o[0];
    h += '<button type="button" class="ab' + (on ? ' on ' + res : '') + '" data-q="' + q.id + '" data-a="' + o[0] + '" aria-pressed="' + on + '" aria-label="Item ' + q.n + ': ' + o[2] + '"' + (S.editor ? '' : ' disabled') + '>' + o[1] + '</button>';
  });
  h += '</div>';
  if (res === 'def') h += defBlock(f, u, q, r) + fixButton(f, u, q, r);
  else if (res === 'ok' && q.proof) h += proofBlock(f, u, q);
  return h + '</div>';
}

VIEWS.unit = r => {
  const f = r.floor, u = r.unit, fl = floorOf(f), ql = QL(), st = unitStats(f, u), ur = unitRow(f, u), ed = S.editor;
  let h = '<div class="srow"><a class="bk" href="#/f/' + f + '">' + BACK + 'Floor ' + f + '</a><span id="uCount"' + (st.total && st.answered >= st.total ? ' class="okc"' : '') + '>' + unitCount(st) + '</span></div>' + pendingNote();
  h += '<div class="ures" id="uRes">' + unitResLine(st) + '</div>';
  h += '<div class="flds"><div class="fld s"><b>Inspected on:</b>' + (ed ? '<input type="date" class="fin" data-uf="inspected_on" value="' + esc(ur.inspected_on || '') + '">' : '<span class="fv">' + esc(fmtISODay(ur.inspected_on)) + '</span>') + '</div>' +
    '<div class="fld s"><b>Inspected by:</b>' + (ed ? '<input class="fin" data-uf="inspected_by" value="' + esc(ur.inspected_by) + '" autocomplete="name" maxlength="200">' : '<span class="fv">' + esc(ur.inspected_by) + '</span>') + '</div></div>';
  if (!ql.list.length) return h + '<div class="empty">There are no questions on the checklist yet.' + (ed ? '<a class="btn" href="#/questions">Checklist questions</a>' : '') + '</div>';
  if (ed) h += '<div class="hint">Tap Y, N or N/A for each item. Tap the same box again to clear it.</div>';
  ql.secs.forEach(sec => {
    h += '<div class="sec2">' + esc(sec.name) + secCount(f, u, sec) + '</div>';
    sec.items.forEach(q => { h += rowHtml(f, u, q); });
  });
  h += '<div class="cmt"><div class="sec2">Unit comments</div>' +
    (ed ? '<textarea class="inp ta" data-uf="comments" maxlength="4000" placeholder="Anything worth noting about this unit" style="margin-top:12px">' + esc(ur.comments) + '</textarea>'
      : ur.comments ? '<div class="cmt-v" style="margin-top:10px">' + esc(ur.comments) + '</div>' : '<div class="mt" style="margin-top:10px">No comments.</div>') + '</div>';
  if (signedUnit(f, u)) h += '<div class="bn" style="margin-top:22px">✓ Unit ' + u + ' signed off</div>';
  h += '<div class="actions">' + (u < fl.units ? '<a class="btn" href="#/f/' + f + '/u/' + (u + 1) + '">Next: Unit ' + (u + 1) + '</a>' : '') +
    '<button type="button" class="btn alt" data-act="gosign">' + (ed && !signedUnit(f, u) ? 'Sign off Unit ' + u : 'Signatures') + '</button>' +
    '<button type="button" class="btn alt" data-act="pdfunit">Export Unit ' + u + ' PDF</button>' +
    '<a class="btn alt" href="#/f/' + f + '/punch">Floor ' + f + ' punch list</a></div>';
  return h;
};

// after a tap, redraw just that row and the counts (the page does not jump)
function refreshRow(f, u, qid) {
  const el = document.getElementById('q' + qid), q = QL().byId[qid];
  if (!el || !q) { render({ force: true }); return; }
  el.outerHTML = rowHtml(f, u, q);
  const st = unitStats(f, u), c = $('#uCount'), res = $('#uRes'), sc = document.getElementById('sc' + q.sec.i);
  if (c) { c.textContent = unitCount(st); c.className = st.total && st.answered >= st.total ? 'okc' : ''; }
  if (res) res.innerHTML = unitResLine(st);
  if (sc) sc.outerHTML = secCount(f, u, q.sec);
}

function tapAnswer(f, u, qid, val) {
  if (!S.editor || !QL().byId[qid]) return;
  const key = akey(f, u, qid), now = Date.now();
  if (S.tap && S.tap.key === key && S.tap.val === val && now - S.tap.t < 650) return;      // a double tap must not undo the first tap
  S.tap = { key, val, t: now };
  const row = ansRow(f, u, qid), next = row && row.answer === val ? null : val;
  queue('a', f, u, qid, { answer: next });
  if (next) {                                              // first answer in a unit: fill in the date, and the inspector's name if this phone knows it
    const ur = unitRow(f, u), p = {};
    if (!ur.inspected_on) p.inspected_on = todayISO();
    if (!ur.inspected_by) { const name = store.get('dq_name', ''); if (name) p.inspected_by = name; }
    if (Object.keys(p).length) {
      queue('u', f, u, 0, p);
      Object.keys(p).forEach(k => { const el = view.querySelector('[data-uf="' + k + '"]'); if (el && document.activeElement !== el) el.value = p[k]; });
    }
  }
  refreshRow(f, u, qid);
  flush();
}

function saveUnitField(el, f, u) {
  const k = el.dataset.uf, v = DATE_FIELDS[k] ? (el.value || null) : el.value.trim(), cur = unitRow(f, u)[k];
  if (v === (DATE_FIELDS[k] ? (cur || null) : (cur || ''))) return;
  const p = {}; p[k] = v;
  queue('u', f, u, 0, p);
  if (k === 'inspected_by' && v) store.set('dq_name', v);
  savedToast();
  flush();
}

function savedToast() { toast(S.netDown || navigator.onLine === false ? 'Saved on this phone. It uploads when you have signal.' : '✓ Saved', S.netDown ? 3600 : 1600); }

// ---------------------------------------------------------------- deficiency details (editors)
VIEWS.detail = r => {
  const f = r.floor, u = r.unit, q = QL().byId[r.q], row = ansRow(f, u, r.q) || BLANK_A;
  const isDef = !!q && resultOf(row.answer, q.pa) === 'def';
  const back = S.detailBack === '#/f/' + f + '/punch' ? [S.detailBack, 'Punch list'] : ['#/f/' + f + '/u/' + u + '/q/' + r.q, 'Unit ' + u];
  let h = '<div class="srow"><a class="bk" href="' + back[0] + '">' + BACK + back[1] + '</a><span id="dStatus">' + (isDef ? defPill(shownStatus(row)) : '') + '</span></div>' + pendingNote();
  if (!isDef && q && q.proof && resultOf(row.answer, q.pa) === 'ok') {
    return h + '<div class="qsec">' + esc(q.section) + ' · Item ' + q.n + '</div><div class="qq">' + esc(q.question) + '</div>' +
      '<div class="mt">Floor ' + f + ' · Unit ' + u + ' · Answer: ' + (row.answer === 'Y' ? 'Yes' : 'No') + ' · OK</div>' +
      '<div class="lab">Proof photos</div><div class="fnote" style="margin:-2px 0 10px">Photos that show it was done right, for example the tape measure on the shower body.</div>' +
      '<div class="pgrid" id="phBox">' + photoTiles(f, u, r.q) + '</div>' +
      '<div class="actions"><a class="btn" href="' + back[0] + '">Done</a></div>';
  }
  if (!isDef) return h + '<div class="empty">This item isn’t marked as an error any more.</div>';
  h += '<div class="qsec">' + esc(q.section) + ' · Item ' + q.n + '</div><div class="qq">' + esc(q.question) + '</div>' +
    '<div class="mt">Floor ' + f + ' · Unit ' + u + ' · Answer: ' + (row.answer === 'Y' ? 'Yes' : 'No') + '</div>';
  h += '<label class="lab" for="dfNotes">Notes / error</label><textarea class="inp ta" id="dfNotes" data-df="notes" maxlength="2000" placeholder="What is wrong, and where">' + esc(row.notes) + '</textarea>';
  h += '<div class="lab">Before photos</div><div class="pgrid" id="phBox" data-kind="before">' + photoTiles(f, u, r.q, 'before') + '</div>';
  h += '<label class="lab" for="dfFix">Corrective action</label><textarea class="inp ta" id="dfFix" data-df="corrective_action" maxlength="2000" placeholder="What has to be done to fix it" style="min-height:66px">' + esc(row.corrective_action) + '</textarea>';
  h += '<label class="lab" for="dfResp">Responsible</label><input class="inp" id="dfResp" data-df="responsible" maxlength="200" autocomplete="off" placeholder="Who will fix it" value="' + esc(row.responsible) + '">';
  h += '<label class="lab" for="dfDue">Due date</label><div class="row2"><input type="date" class="inp" id="dfDue" data-df="due_date" value="' + esc(row.due_date || '') + '">' +
    '<button type="button" class="mini" data-act="setdate" data-k="due_date" data-v="">Clear</button></div>';
  h += fixSection(f, u, r.q, row);
  h += '<div class="fnote">Changes save by themselves. An error is closed once an inspector verifies the fix, and overdue once its due date has passed.</div>';
  h += '<div class="actions"><a class="btn" href="' + back[0] + '">Done</a></div>';
  return h;
};

// the Fix & verify part of the details page
function fixSection(f, u, qid, row) {
  const st = shownStatus(row), nAfter = photosOf(f, u, qid).filter(p => p.after).length;
  let h = '<div class="sec2" style="margin-top:30px">Fix &amp; verify</div>';
  if (!row.fixed_on && !row.corrected_on) {
    h += '<div class="fxs">Not fixed yet. When the work is done, mark it fixed with a photo of the finished work. An inspector then checks it and closes it.</div>';
    if (nAfter) h += '<div class="lab">After photos <span class="fnn">(from a fix that wasn’t accepted)</span></div><div class="pgrid" id="phAfter" data-kind="after">' + photoTiles(f, u, qid, 'after', true) + '</div>';
    return h + '<div class="actions" style="margin-top:16px"><button type="button" class="btn grn" data-act="markfixed" data-q="' + qid + '">' + CAM_SM + 'Mark as fixed</button></div>';
  }
  if (row.fixed_on) {
    h += '<label class="lab" for="dfFxBy">Fixed by</label><input class="inp" id="dfFxBy" data-df="fixed_by" maxlength="200" autocomplete="off" placeholder="Who did the work" value="' + esc(row.fixed_by) + '">';
    h += '<label class="lab" for="dfFxOn">Date fixed</label><input type="date" class="inp" id="dfFxOn" data-df="fixed_on" value="' + esc(row.fixed_on) + '">';
  } else {
    h += '<label class="lab" for="dfCor">Corrected on</label><input type="date" class="inp" id="dfCor" data-df="corrected_on" value="' + esc(row.corrected_on) + '">';
  }
  h += '<div class="lab">After photos</div><div class="pgrid" id="phAfter" data-kind="after">' + photoTiles(f, u, qid, 'after') + '</div>';
  if (st === 'fixed') {
    return h + '<div class="actions" style="margin-top:16px"><button type="button" class="btn" data-act="verify" data-q="' + qid + '">✓ Verify &amp; close</button></div>';
  }
  h += '<label class="lab" for="dfVer">Verified by</label><input class="inp" id="dfVer" data-df="verified_by" maxlength="200" autocomplete="off" placeholder="Who checked the fix" value="' + esc(row.verified_by) + '">';
  h += '<label class="lab" for="dfVerOn">Date verified</label><input type="date" class="inp" id="dfVerOn" data-df="verified_on" value="' + esc(row.verified_on || '') + '">';
  return h + '<div class="actions" style="margin-top:16px"><button type="button" class="btn alt" data-act="reopen" data-q="' + qid + '">Reopen this error</button></div>';
}

function saveDetailField(k, value, r) {
  const q = QL().byId[r.q], row = ansRow(r.floor, r.unit, r.q) || BLANK_A;
  if (!q || resultOf(row.answer, q.pa) !== 'def') return;
  const v = DATE_FIELDS[k] ? (value || null) : value.trim();
  if (v === (DATE_FIELDS[k] ? (row[k] || null) : (row[k] || ''))) return;
  if (!v && (k === 'fixed_on' || k === 'verified_on' || k === 'corrected_on' || k === 'fixed_by')) {      // emptying these would quietly reopen the error: use the buttons for that
    const el = view.querySelector('[data-df="' + k + '"]');
    if (el) el.value = row[k] || '';
    toast(k === 'fixed_by' ? 'Add who fixed it.' : 'That date can’t be empty. Use “Reopen” to undo a fix.', 3600);
    return;
  }
  const p = {}; p[k] = v;
  if (k === 'fixed_on' && row.corrected_on) p.corrected_on = v;      // a closed error's "corrected on" date is the day it was fixed
  queue('a', r.floor, r.unit, r.q, p);
  const ds = $('#dStatus');
  if (ds) ds.innerHTML = defPill(shownStatus(ansRow(r.floor, r.unit, r.q)));
  savedToast();
  flush();
}

// ---------------------------------------------------------------- photos of a deficiency
const CAM_SM = '<svg width="20" height="16" viewBox="0 0 38 30" aria-hidden="true"><path d="M4 7h7l3-4h10l3 4h7a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V10a3 3 0 0 1 3-3z" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="19" cy="17" r="6.5" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>';
const CAM_SVG = '<svg width="30" height="24" viewBox="0 0 38 30" aria-hidden="true"><path d="M4 7h7l3-4h10l3 4h7a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V10a3 3 0 0 1 3-3z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="19" cy="17" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const thumbOf = path => path.replace(/\.jpg$/, '_t.jpg');
const newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

let phCache = null;
// the photos of one deficiency: saved ones first (oldest first), then the ones still waiting to upload
function photosOf(f, u, qid) {
  if (!phCache || phCache.rev !== S.rev) {
    const by = {};
    Object.keys(S.photos).forEach(id => { const p = S.photos[id], k = akey(p.floor, p.unit, p.question_id); (by[k] = by[k] || []).push(p); });
    Object.keys(by).forEach(k => by[k].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : 1)));
    phCache = { rev: S.rev, by };
  }
  const saved = phCache.by[akey(f, u, qid)] || [], have = {};
  saved.forEach(p => { have[p.path] = 1; });
  const waiting = Object.keys(S.pend).map(id => S.pend[id]).filter(p => p.f === f && p.u === u && p.q === qid && !have[p.path]);
  const all = saved.map(p => ({ id: p.id, src: S.blob[p.path] || sb.publicUrl(thumbOf(p.path)), full: sb.publicUrl(p.path), taken: p.taken, after: !!p.after }))
    .concat(waiting.map(p => ({ id: p.id, src: p.url, pending: p.state, taken: p.taken ? Date.parse(p.taken) : null, after: !!p.after })));
  return all.filter(p => !p.after).concat(all.filter(p => p.after));      // the error's photos first, then the photos of the fix
}

// when a photo was taken, short enough to sit under a small photo: "Nov 20, 10:24 AM"
function fmtShortStamp(ms) {
  if (!ms) return '';
  const d = new Date(ms), h = d.getHours();
  return MON[d.getMonth()] + ' ' + d.getDate() + ', ' + (h % 12 || 12) + ':' + two(d.getMinutes()) + ' ' + (h >= 12 ? 'PM' : 'AM');
}

// every photo of an item, three to a row, each with its date and time (unit page and punch list); tap one to see it large
function photoStrip(f, u, qid) {
  const list = photosOf(f, u, qid);                  // before photos first, then after photos
  if (!list.length) return '';
  return stripOf(list, list.some(p => p.after));     // once there is a fix, each photo says whether it is BEFORE or AFTER
}
function stripOf(list, kinds) {
  return '<span class="dp">' + list.map(p => '<span class="dpi"><img crossorigin="anonymous" src="' + esc(p.src) + '" alt="' + (kinds ? (p.after ? 'After photo' : 'Before photo') : 'Photo') + '" loading="lazy"' + (p.pending ? '' : ' data-ph="' + esc(p.id) + '" data-full="' + esc(p.full) + '"') + '>' +
    (kinds ? '<span class="dpk' + (p.after ? ' af">After' : '">Before') + '</span>' : '') +
    '<span class="dpt">' + (p.pending ? (p.pending === 'queued' ? 'Waiting for<br>signal' : 'Uploading…') : esc(fmtShortStamp(p.taken)).replace(', ', '<br>')) + '</span></span>').join('') + '</span>';
}

// the tiles on the details page: all of the item's photos, or only the "before" or only the "after" ones
function photoTiles(f, u, qid, kind, noAdd) {
  const list = photosOf(f, u, qid).filter(p => !kind || p.after === (kind === 'after'));
  // the date goes under the tile, so it never sits on top of the date stamped on the photo itself
  let h = list.map(p => '<div class="ptw"><button type="button" class="ptile" data-act="viewph" data-id="' + esc(p.id) + '"><img crossorigin="anonymous" src="' + esc(p.src) + '" alt="Photo"' + (p.full ? ' data-full="' + esc(p.full) + '"' : '') + '>' +
    (p.pending ? '<span class="badge">' + (p.pending === 'queued' ? 'Waiting for signal' : 'Uploading…') + '</span>' : '') + '</button>' +
    (!p.pending && p.taken ? '<span class="ptc">' + esc(fmtShortStamp(p.taken)) + '</span>' : '') + '</div>').join('');
  if (list.length < PHOTO_MAX && !noAdd) h += '<div class="ptw"><button type="button" class="ptile add" data-act="addph"' + (kind === 'after' ? ' data-after="1"' : '') + '>' + CAM_SVG + '<span>' + (kind === 'after' ? 'Add after photo' : 'Add photo') + '</span></button></div>';
  return h;
}
// redraw just the photo tiles (works even while a text box has the cursor)
function refreshPhotos() {
  const r = curRoute;
  if (r.view !== 'detail') return;
  const row = ansRow(r.floor, r.unit, r.q) || BLANK_A, fixedOrClosed = !!(row.fixed_on || row.corrected_on);
  const box = $('#phBox'), aft = $('#phAfter');
  if (box) box.innerHTML = photoTiles(r.floor, r.unit, r.q, box.dataset.kind || null);
  if (aft) aft.innerHTML = photoTiles(r.floor, r.unit, r.q, 'after', !fixedOrClosed);      // after photos are added with "Mark as fixed" until then
}
// a thumbnail that fails to load falls back to the full-size photo
view.addEventListener('error', e => {
  const t = e.target;
  if (t && t.tagName === 'IMG' && t.dataset.full && !t.dataset.fb) { t.dataset.fb = '1'; t.src = t.dataset.full; }
}, true);

function viewPhoto(id) {
  const p = S.photos[id];
  if (!p) return;
  const q = QL().byId[p.question_id];
  const all = photosOf(p.floor, p.unit, p.question_id).filter(x => !x.pending), i = all.findIndex(x => x.id === id), n = all.length, kinds = all.some(x => x.after);
  const nav = n > 1 ? '<div class="pv-nav"><button type="button" class="sh-btn" id="phPrev"' + (i <= 0 ? ' disabled' : '') + '>‹ Previous</button><span>' + (i + 1) + ' of ' + n + '</span>' +
    '<button type="button" class="sh-btn" id="phNext"' + (i >= n - 1 ? ' disabled' : '') + '>Next ›</button></div>' : '';
  openSheet('<div class="pv-wrap"><img crossorigin="anonymous" src="' + esc(sb.publicUrl(p.path)) + '" alt="Photo"></div>' +
    '<div class="pv-meta">' + (kinds ? '<b>' + (p.after ? 'After photo' : 'Before photo') + '</b> · ' : '') + 'Floor ' + p.floor + ' · Unit ' + p.unit + (q ? ' · Item ' + q.n : '') + (p.taken ? '<br>taken ' + esc(fmtStamp(new Date(p.taken))) : '') + '</div>' + nav +
    (S.editor ? '<button type="button" class="sh-btn danger" id="phDel">Delete photo</button>' : '') + '<button type="button" class="sh-btn cancel" id="phCls">Close</button>', (el, close) => {
    $('#phCls', el).onclick = close;
    const go = k => { const t = all[k]; if (t) { close(); setTimeout(() => viewPhoto(t.id), 0); } };
    if (n > 1) { $('#phPrev', el).onclick = () => go(i - 1); $('#phNext', el).onclick = () => go(i + 1); }
    if (S.editor) $('#phDel', el).onclick = () => { close(); deletePhoto(id); };
  });
}

async function deletePhoto(id) {
  const p = S.photos[id];
  if (!p) return;
  const ok = await choose('Delete this photo?', [{ label: 'Delete photo', value: true, style: 'danger' }]);
  if (!ok) return;
  busy('Deleting…');
  try {
    mustChange(await sb.remove('roughin_photos', 'id=eq.' + encodeURIComponent(id)));
    delete S.photos[id]; applied();
    sb.removeFiles([p.path, thumbOf(p.path)]).catch(() => {});
    busy(false);
    render(); refreshPhotos();
    toast('Photo deleted');
  } catch (e) {
    busy(false);
    toast(isNetworkError(e) ? 'No signal. Try again when you have signal.' : saveErrorText(e).replace('save', 'delete'), 4200);
  }
}

// a photo that has not uploaded yet: say so, and let the editor take it back
async function pendingPhoto(id) {
  const p = S.pend[id];
  if (!p) return;
  if (p.state !== 'queued') { toast('This photo is uploading…'); return; }
  const ok = await choose('This photo is saved on this phone. It uploads when you have signal.', [{ label: 'Remove photo', value: true, style: 'danger' }]);
  if (!ok || !S.pend[id] || S.pend[id].state !== 'queued') return;
  delete MEM[id];
  await Queue.del(id).catch(() => {});
  dropPending(id);
  render(); refreshPhotos();
}

async function addPhoto(r, after) {
  const how = await choose(after ? 'Add an after photo' : 'Add a photo', [{ label: 'Take Photo', value: 'cam' }, { label: 'Choose from Photos', value: 'lib' }]);
  if (!how) return;
  const inp = $(how === 'cam' ? '#camIn' : '#libIn');
  inp.value = '';
  inp.onchange = () => { const files = Array.prototype.slice.call(inp.files || []); if (files.length) handleFiles(r.floor, r.unit, r.q, files, how, after); };
  inp.click();
}

function parseExifDate(buf) {
  try {
    const v = new DataView(buf);
    if (v.byteLength < 12 || v.getUint16(0) !== 0xFFD8) return null;
    let off = 2;
    while (off + 10 < v.byteLength) {
      const marker = v.getUint16(off), len = v.getUint16(off + 2);
      if (marker === 0xFFE1 && v.getUint32(off + 4) === 0x45786966) {
        const t = off + 10, le = v.getUint16(t) === 0x4949;
        const u16 = o => v.getUint16(t + o, le), u32 = o => v.getUint32(t + o, le);
        const entries = o => { const n = u16(o), m = {}; for (let i = 0; i < n; i++) { const e = o + 2 + i * 12; m[u16(e)] = e; } return m; };
        const ascii = e => { const cnt = u32(e + 4), at = cnt > 4 ? u32(e + 8) : e + 8; let s = ''; for (let i = 0; i < cnt; i++) { const c = v.getUint8(t + at + i); if (!c) break; s += String.fromCharCode(c); } return s; };
        const ifd0 = entries(u32(4));
        let s = null;
        if (ifd0[0x8769]) {
          const ex = entries(u32(ifd0[0x8769] + 8));
          if (ex[0x9003]) s = ascii(ex[0x9003]); else if (ex[0x9004]) s = ascii(ex[0x9004]);
        }
        if (!s && ifd0[0x0132]) s = ascii(ifd0[0x0132]);
        const m = s && s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (!m || m[1] === '0000') return null;
        return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
      }
      if (marker === 0xFFDA || (marker & 0xFF00) !== 0xFF00) break;
      off += 2 + len;
    }
  } catch (e) { /* no usable date */ }
  return null;
}

async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch (e) { URL.revokeObjectURL(url); throw new Error('That photo couldn’t be opened.'); }
  return { img, done: () => URL.revokeObjectURL(url) };
}

const toBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Couldn’t save the photo.'))), type, q));

// Shrink the photo (the whole frame is kept) and burn in the date, time, address, floor and unit.
async function stampPhoto(img, date, f, u, label) {
  const sw = img.naturalWidth, sh = img.naturalHeight, s = Math.min(1, 1600 / Math.max(sw, sh));
  const W = Math.max(1, Math.round(sw * s)), H = Math.max(1, Math.round(sh * s));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, W, H);
  const fs = Math.max(14, Math.round(Math.min(W, H) * 0.042)), pad = Math.round(fs * 0.85), gh = Math.min(H, Math.round(fs * 4.8));
  const g = x.createLinearGradient(0, H - gh, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.62)');
  x.fillStyle = g; x.fillRect(0, H - gh, W, gh);
  x.font = '600 ' + fs + 'px -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif';
  x.fillStyle = '#fff'; x.shadowColor = 'rgba(0,0,0,0.55)'; x.shadowBlur = Math.max(2, Math.round(fs / 8)); x.shadowOffsetY = 2;
  x.fillText(fmtStamp(date), pad, H - pad - Math.round(fs * 1.35), W - 2 * pad);
  x.fillText([S.project.project_location, 'Floor ' + f, 'Unit ' + u, label].filter(Boolean).join(' · '), pad, H - pad, W - 2 * pad);
  const main = await toBlob(c, 'image/jpeg', 0.8);
  const ts = Math.min(1, 400 / Math.max(W, H)), t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(W * ts)); t.height = Math.max(1, Math.round(H * ts));
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const thumb = await toBlob(t, 'image/jpeg', 0.72);
  return { main, thumb };
}

function askDate(fallback) {
  return new Promise(res => {
    openSheet('<div class="sh-title">This photo doesn’t have its date saved. When was it taken?</div>' +
      '<input type="datetime-local" class="dt" id="dt" value="' + localInput(fallback) + '">' +
      '<button type="button" class="sh-btn strong" id="ok">Use this date</button><button type="button" class="sh-btn cancel" id="no">Cancel</button>', (el, close) => {
      $('#ok', el).onclick = () => { const v = $('#dt', el).value, d = v ? new Date(v) : fallback; close(); res(isNaN(d) ? fallback : d); };
      $('#no', el).onclick = () => { close(); res(null); };
      $('#sheetWrap .dim').onclick = () => { close(); res(null); };
    });
  });
}

// returns how many photos were added
async function handleFiles(f, u, qid, files, how, after) {
  after = !!after;
  let added = 0;
  const room = PHOTO_MAX - photosOf(f, u, qid).filter(p => p.after === after).length;
  if (files.length > room) { files = files.slice(0, Math.max(0, room)); toast('An item can have up to ' + PHOTO_MAX + ' photos.', 3600); }
  for (const file of files) {
    let date = null;
    try { date = parseExifDate(await file.slice(0, 256 * 1024).arrayBuffer()); } catch (e) { date = null; }
    if (how === 'cam') date = date || new Date();
    else if (!date) { date = await askDate(new Date(file.lastModified || Date.now())); if (!date) continue; }
    busy('Preparing photo…');
    let out;
    try {
      const { img, done } = await loadImage(file);
      out = await stampPhoto(img, date, f, u, after ? 'After fix' : '');
      done();
    } catch (e) { busy(false); toast(e.message || 'That photo couldn’t be opened.', 3600); continue; }
    busy(false);
    const id = newId();
    const rec = { id, f, u, q: qid, path: 'f' + f + '/u' + u + '/q' + qid + '/' + Date.now() + '-' + id.replace(/[^a-z0-9]/gi, '').slice(0, 8) + '.jpg', taken: date.toISOString(), after, main: out.main, thumb: out.thumb };
    MEM[id] = rec;
    setPending(rec, 'uploading');
    await Queue.put(rec).catch(() => {});                 // kept on the phone until it is safely uploaded
    added++;
    render(); refreshPhotos();
  }
  flushPhotos(true);
  return added;
}

function setPending(rec, state) {
  const old = S.pend[rec.id];
  S.pend[rec.id] = { id: rec.id, f: rec.f, u: rec.u, q: rec.q, path: rec.path, taken: rec.taken, after: !!rec.after, url: old ? old.url : URL.createObjectURL(rec.thumb), state };
  bump();
}
function dropPending(id) {
  const p = S.pend[id];
  if (!p) return;
  URL.revokeObjectURL(p.url);
  delete S.pend[id];
  bump();
}

async function uploadRec(rec) {
  await sb.upload(rec.path, rec.main, 'image/jpeg');
  await sb.upload(thumbOf(rec.path), rec.thumb, 'image/jpeg');
  const rows = await sb.rest('POST', 'roughin_photos?on_conflict=path', [{ floor: rec.f, unit: rec.u, question_id: rec.q, path: rec.path, taken_at: rec.taken, after: !!rec.after }], 'resolution=ignore-duplicates,return=representation');
  if (rows && rows[0]) putPhoto(rows[0]); else scheduleRefresh();          // already recorded by an earlier try
  applied();
}

// photos waiting for signal, kept on the phone (IndexedDB)
const Queue = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('donato-roughin', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('photos', mode), st = t.objectStore('photos'), req = fn(st);
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  put(rec) { return this.tx('readwrite', st => st.put(rec)); },
  del(id) { return this.tx('readwrite', st => st.delete(id)); },
  all() { return this.tx('readonly', st => st.getAll()); }
};

const MEM = {};                                           // this session's photos, in case the phone's storage can't be used
let photoBusy = false, photoAgain = 0;
// After a failed upload the next try waits longer each time (about 30 s, 1, 2, 4, then every 5 minutes), so a weak
// signal on site isn't hit with a big upload every 30 seconds. A new photo, signal coming back, or opening the app
// tries straight away (force).
let photoFails = 0, photoRetryAt = 0;
async function flushPhotos(force) {
  if (photoBusy) { photoAgain = Math.max(photoAgain, force ? 2 : 1); return; }
  if (!S.editor || !sb.session) return;
  if (!force && Date.now() < photoRetryAt) return;
  photoBusy = true;
  let lost = false, tried = false;
  try {
    let recs = [];
    try { recs = (await Queue.all()) || []; } catch (e) { recs = []; }
    Object.keys(MEM).forEach(id => { if (!recs.some(r => r.id === id)) recs.push(MEM[id]); });
    for (const rec of recs) {
      if (!S.pend[rec.id]) continue;                       // taken back while waiting
      tried = true;
      setPending(rec, 'uploading'); refreshPhotos(); scheduleRender();
      try {
        await uploadRec(rec);
        photoFails = 0; photoRetryAt = 0;
        const pn = S.pend[rec.id];
        if (pn) { S.blob[rec.path] = pn.url; delete S.pend[rec.id]; bump(); }      // keep showing the copy we already have
        delete MEM[rec.id];
        await Queue.del(rec.id).catch(() => {});
        setNet(true);
      } catch (e) {
        if (isNetworkError(e)) {
          const knew = S.netDown;
          setPending(rec, 'queued'); setNet(false);
          if (force || !knew) toast('No signal. The photo is saved on this phone and uploads when you have signal.', 4200);
          photoFails++; photoRetryAt = Date.now() + Math.min(295000, 30000 * 2 ** (photoFails - 1) - 5000);
          break;
        }
        if (e.status === 401 || e.status === 403 || e.code === '42501') { setPending(rec, 'queued'); lost = true; break; }
        const gone = e.code === '23503';                   // its question was deleted from the checklist in the meantime
        delete MEM[rec.id];
        await Queue.del(rec.id).catch(() => {});
        dropPending(rec.id);
        if (gone) sb.removeFiles([rec.path, thumbOf(rec.path)]).catch(() => {});
        toast(gone ? 'A photo wasn’t uploaded because its question was deleted from the checklist.' : 'A photo couldn’t be uploaded: ' + e.message, 4200);
      }
    }
  } catch (e) { /* the phone’s storage is unavailable */ }
  photoBusy = false;
  if (tried) { refreshPhotos(); scheduleRender(); }        // nothing was waiting: nothing to redraw
  if (lost) { await lostAccess(); return; }
  if (photoAgain) { const f = photoAgain === 2; photoAgain = 0; flushPhotos(f); }
}

// when the app opens: show the photos that were still waiting, then try to send them
async function restorePhotos() {
  try { (await Queue.all()).forEach(rec => setPending(rec, 'queued')); } catch (e) { /* no storage */ }
  refreshPhotos(); scheduleRender();
  flushPhotos(true);
}

// ---------------------------------------------------------------- Fix & Verify
function fixChanged(f, u, qid, msg) {
  if (curRoute.view === 'unit') refreshRow(f, u, qid); else render({ force: true });
  toast(S.netDown || navigator.onLine === false ? 'Saved on this phone. It uploads when you have signal.' : msg, S.netDown ? 3600 : 2400);
  flush();
}

// Step 1: whoever did the work marks it fixed, with a photo of the finished work (no photo, no fix)
function markFixed(f, u, qid) {
  const q = QL().byId[qid], r = ansRow(f, u, qid);
  if (!S.editor || !q || !r || resultOf(r.answer, q.pa) !== 'def' || r.corrected_on || r.fixed_on) return;
  const name = r.responsible || store.get('dq_fixer', '');
  openSheet('<div class="sh-title">Mark as fixed</div><div class="sh-text">Take a photo of the finished work. It goes next to the error’s photos as the AFTER photo, so the inspector can check the fix.</div>' +
    '<label class="lab" for="fxBy">Fixed by</label><input class="inp" id="fxBy" maxlength="200" autocomplete="off" placeholder="Who did the work" value="' + esc(name) + '">' +
    '<label class="lab" for="fxOn">Date fixed</label><input type="date" class="inp" id="fxOn" value="' + todayISO() + '" max="' + todayISO() + '">' +
    '<div class="ferr" id="fxErr"></div>' +
    '<button type="button" class="sh-btn strong" id="fxCam">Take after photo</button><button type="button" class="sh-btn" id="fxLib">Choose from Photos</button>' +
    '<button type="button" class="sh-btn cancel" id="fxNo">Cancel</button>', (el, close) => {
    const go = how => {
      const by = oneLine($('#fxBy', el).value), on = $('#fxOn', el).value || todayISO();
      const err = $('#fxErr', el);
      if (!by) { err.textContent = 'Add who fixed it.'; $('#fxBy', el).focus(); return; }
      if (on > todayISO()) { err.textContent = 'The date fixed can’t be in the future.'; return; }
      const inp = $(how === 'cam' ? '#camIn' : '#libIn');
      inp.value = '';
      inp.onchange = async () => {
        const files = Array.prototype.slice.call(inp.files || []);
        if (!files.length) return;
        const n = await handleFiles(f, u, qid, files, how, true);
        const now = ansRow(f, u, qid);
        if (!n || !now || now.fixed_on || now.corrected_on) return;             // no photo, no fix
        queue('a', f, u, qid, { fixed_by: by, fixed_on: on });
        store.set('dq_fixer', by);
        fixChanged(f, u, qid, '✓ Marked as fixed. Waiting for check.');
      };
      close();
      inp.click();
    };
    $('#fxCam', el).onclick = () => go('cam');
    $('#fxLib', el).onclick = () => go('lib');
    $('#fxNo', el).onclick = close;
  });
}

// Step 2: an inspector looks at the before and after photos and closes it (or sends it back)
function verifyFix(f, u, qid) {
  const q = QL().byId[qid], r = ansRow(f, u, qid);
  if (!S.editor || !q || !r || !isWaiting(r)) return;
  const name = store.get('dq_name', '') || unitRow(f, u).inspected_by || '';
  const nAfter = photosOf(f, u, qid).filter(p => p.after).length;
  openSheet('<div class="sh-title">Verify the fix</div><div class="sh-text">Fixed by ' + esc(r.fixed_by || '—') + ' on ' + esc(fmtISODay(r.fixed_on)) + ' · ' + plural(nAfter, 'after photo', 'after photos') + '</div>' +
    '<label class="lab" for="vfBy">Verified by</label><input class="inp" id="vfBy" maxlength="200" autocomplete="name" placeholder="Who checked the fix" value="' + esc(name) + '">' +
    '<label class="lab" for="vfOn">Date verified</label><input type="date" class="inp" id="vfOn" value="' + todayISO() + '" max="' + todayISO() + '">' +
    '<div class="ferr" id="vfErr"></div>' +
    '<button type="button" class="sh-btn strong" id="vfOk">Close the error</button><button type="button" class="sh-btn danger" id="vfBad">Not fixed – send it back</button>' +
    '<button type="button" class="sh-btn cancel" id="vfNo">Cancel</button>', (el, close) => {
    $('#vfOk', el).onclick = () => {
      const by = oneLine($('#vfBy', el).value), on = $('#vfOn', el).value || todayISO(), err = $('#vfErr', el);
      if (!by) { err.textContent = 'Add who checked it.'; $('#vfBy', el).focus(); return; }
      if (on > todayISO()) { err.textContent = 'The date can’t be in the future.'; return; }
      const now = ansRow(f, u, qid);
      if (!isWaiting(now)) { close(); render({ force: true }); return; }
      close();
      queue('a', f, u, qid, { verified_by: by, verified_on: on, corrected_on: now.fixed_on });
      store.set('dq_name', by);
      fixChanged(f, u, qid, '✓ Error closed');
    };
    $('#vfBad', el).onclick = () => {
      close();
      if (!isWaiting(ansRow(f, u, qid))) return;
      queue('a', f, u, qid, { fixed_by: '', fixed_on: null });
      fixChanged(f, u, qid, 'Sent back: the error is open again. Its after photos stay with it.');
    };
    $('#vfNo', el).onclick = close;
  });
}

// a closed error that turns out not to be right: back to "waiting for check" (or open, if it was closed the old way)
async function reopenFix(f, u, qid) {
  const r = ansRow(f, u, qid);
  if (!S.editor || !r || !r.corrected_on) return;
  const ok = await choose('Reopen this error?', [{ label: 'Reopen', value: true, style: 'danger' }], r.fixed_on ? 'It goes back to “waiting for check”.' : 'It goes back to open.');
  if (!ok) return;
  queue('a', f, u, qid, { corrected_on: null, verified_by: '', verified_on: null });
  fixChanged(f, u, qid, 'Reopened');
}

// ---------------------------------------------------------------- sign-off (two signatures per unit)
async function goSign(f, u) {
  const st = unitStats(f, u);
  if (S.editor && !signedUnit(f, u) && st.result !== 'pass') {
    const ok = await choose('Unit ' + u + ' hasn’t passed yet', [{ label: 'Sign off anyway', value: true }], notPassedText(st));
    if (!ok) return;
  }
  location.hash = '#/f/' + f + '/u/' + u + '/sign';
}
function notPassedText(st) {
  const bits = [];
  if (st.open) bits.push(plural(st.open, 'open error', 'open errors'));
  if (st.total > st.answered) bits.push(plural(st.total - st.answered, 'item', 'items') + ' not answered');
  return bits.length ? 'It has ' + bits.join(' and ') + '.' : '';
}

// the last time anything in the unit changed (answers, details, photos, the unit's own fields)
function lastChange(f, u) {
  let m = 0;
  QL().list.forEach(q => { const a = S.ans[akey(f, u, q.id)]; if (a && a.t > m) m = a.t; });
  const ur = S.units[ukey(f, u)];
  if (ur && ur.t > m) m = ur.t;
  Object.keys(S.photos).forEach(id => { const p = S.photos[id]; if (p.floor === f && p.unit === u && p.t > m) m = p.t; });
  return m;
}

VIEWS.sign = r => {
  const f = r.floor, u = r.unit, st = unitStats(f, u), rk = f + '-' + u, both = signedUnit(f, u);
  const editing = S.editor && (S.redo === rk || !both);
  let h = '<div class="srow"><a class="bk" href="#/f/' + f + '/u/' + u + '">' + BACK + 'Unit ' + u + '</a><span' + (st.total && st.answered >= st.total ? ' class="okc"' : '') + '>' + unitCount(st) + '</span></div>';
  h += '<div class="ures">' + unitResLine(st) + '</div>';
  if (st.result !== 'pass' && editing) h += '<div class="note">Unit ' + u + ' hasn’t passed yet. ' + esc(notPassedText(st)) + '</div>';
  const sigT = ROLES.map(([role]) => S.sigs[skey(f, u, role)]).filter(Boolean).map(s => s.t);
  if (sigT.length && !editing && lastChange(f, u) > Math.max.apply(null, sigT)) h += '<div class="note">Unit ' + u + ' was changed after it was signed.</div>';
  h += '<div class="sec2">Sign-off</div><div class="hint" style="margin:8px 0 14px">By signing, the representatives confirm that the plumbing rough-in for Floor ' + f + ', Unit ' + u + ' was inspected and that the results are as recorded in the checklist.</div>';
  ROLES.forEach(([role, who]) => {
    const s = S.sigs[skey(f, u, role)];
    h += '<div class="sig"><div class="sgl">' + who + '</div>';
    if (editing && (!s || S.redo === rk)) {
      const ur = unitRow(f, u), name = s ? s.print_name : role === 'donato' ? (ur.inspected_by || store.get('dq_name', '') || '') : '';
      h += '<div class="pad"><canvas data-role="' + role + '"></canvas><span class="hn">Sign here with your finger</span><button type="button" class="clr" data-act="clrsig" data-role="' + role + '">Clear</button></div>' +
        '<div class="fr"><label class="f"><input class="nm" data-role="' + role + '" placeholder=" " autocomplete="name" maxlength="200" value="' + esc(name) + '"><span>Print Name</span></label>' +
        '<label class="f dte"><input type="date" class="dd" data-role="' + role + '" value="' + todayISO() + '"><span>Date</span></label></div>';
    } else if (s) {
      h += '<div class="pad done"><img crossorigin="anonymous" src="' + esc(sb.publicUrl(s.path)) + '" alt="Signature of ' + esc(s.print_name) + '"></div>' +
        '<div class="fr"><div class="f"><div class="v">' + esc(s.print_name) + '</div><span>Print Name</span></div><div class="f dte"><div class="v">' + esc(fmtISODay(s.signed_on)) + '</div><span>Date</span></div></div>';
    } else {
      h += '<div class="pad done"><span class="ns">Not signed yet</span></div>';
    }
    h += '</div>';
  });
  if (both && !editing) h += '<div class="bn">✓ Unit ' + u + ' signed off</div>';
  h += '<div class="actions">';
  if (editing) h += '<button type="button" class="btn" data-act="savesig">Save signatures</button>' + (S.redo === rk ? '<a class="btn alt" href="#/f/' + f + '/u/' + u + '">Cancel</a>' : '');
  else if (S.editor) h += '<button type="button" class="btn alt" data-act="redosig">Redo signatures</button>';
  h += '<button type="button" class="btn alt" data-act="pdfunit">Export Unit ' + u + ' PDF</button></div>';
  return h;
};

function setupPad(c) {
  const r = c.getBoundingClientRect(), dpr = Math.max(2, window.devicePixelRatio || 1);
  c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr));
  const x = c.getContext('2d');
  x.scale(dpr, dpr); x.lineWidth = 2.6; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#13223a'; x.fillStyle = '#13223a';
  let last = null, mid = null;
  c.inked = false;
  const pt = e => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  c.onpointerdown = e => {
    e.preventDefault();
    try { c.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
    last = pt(e); mid = last;
    x.beginPath(); x.arc(last[0], last[1], 1.2, 0, 7); x.fill();
    c.inked = true; S.signDirty = true; c.parentNode.classList.add('inked');
  };
  c.onpointermove = e => {
    if (!last) return;
    const p = pt(e), m = [(last[0] + p[0]) / 2, (last[1] + p[1]) / 2];
    x.beginPath(); x.moveTo(mid[0], mid[1]); x.quadraticCurveTo(last[0], last[1], m[0], m[1]); x.stroke();
    last = p; mid = m;
  };
  c.onpointerup = c.onpointercancel = () => { last = null; };
  c.clear = () => { x.clearRect(0, 0, c.width, c.height); c.inked = false; c.parentNode.classList.remove('inked'); };
}

// the signature without the empty space around it
function trimCanvas(c) {
  const x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let xx = 0; xx < c.width; xx++) {
    if (d[(y * c.width + xx) * 4 + 3] > 10) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return c;
  const pad = Math.round(c.height * 0.06);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.width - 1, x1 + pad); y1 = Math.min(c.height - 1, y1 + pad);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}

async function saveSignatures(f, u) {
  const jobs = [];
  for (const [role, who] of ROLES) {
    const c = view.querySelector('canvas[data-role="' + role + '"]');
    if (!c) continue;
    const name = oneLine(view.querySelector('.nm[data-role="' + role + '"]').value), date = view.querySelector('.dd[data-role="' + role + '"]').value || todayISO();
    if (c.inked && !name) { toast('Add the print name for the ' + who + '.'); return; }
    if (c.inked) jobs.push({ role, name, date, c });
  }
  if (!jobs.length) { toast('Sign in the box first.'); return; }
  busy('Saving signatures…');
  try {
    for (const j of jobs) {
      const blob = await toBlob(trimCanvas(j.c), 'image/png');
      const path = 'sig/f' + f + '/u' + u + '/' + j.role + '-' + Date.now() + '.png';
      await sb.upload(path, blob, 'image/png');
      const old = S.sigs[skey(f, u, j.role)];
      const rows = await sb.upsert('roughin_signatures', [{ floor: f, unit: u, role: j.role, print_name: j.name, signed_on: j.date, path }], 'floor,unit,role');
      if (rows && rows[0]) putSig(rows[0]); else scheduleRefresh();
      applied();
      if (old && old.path !== path) sb.removeFiles([old.path]).catch(() => {});
      if (j.role === 'donato') store.set('dq_name', j.name);
    }
    S.redo = null; S.signDirty = false;
    saveCache();
    busy(false); render({ force: true });
    toast(signedUnit(f, u) ? '✓ Unit ' + u + ' signed off' : '✓ Signature saved');
  } catch (e) {
    busy(false);
    if (e.status === 401 || e.status === 403 || e.code === '42501') { toast(saveErrorText(e), 4200); return; }
    toast(isNetworkError(e) ? 'No signal. The signatures are still on the screen: save again when you have signal.' : 'Couldn’t save: ' + e.message, 4600);
  }
}

// ---------------------------------------------------------------- PDF export
function fmtWhen(ms) {
  const d = new Date(ms), h = d.getHours();
  return MON[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + ' ' + (h % 12 || 12) + ':' + two(d.getMinutes()) + ' ' + (h >= 12 ? 'PM' : 'AM');
}
function fmtShortDay(iso) { if (!iso) return ''; const [y, m, d] = String(iso).split('-'); return m + '/' + d + '/' + y.slice(2); }

// Photos download 6 at a time, and the copies already on the server go into the PDF as they are
// (before, each photo was downloaded, opened and saved again one by one).
const EMAIL_MAX = 19.5e6;                          // "under 20 MB", with room to spare however it is counted
const fmtMB = n => (n / 1e6).toFixed(1) + ' MB';
const wait = ms => new Promise(r => setTimeout(r, ms));

const FETCH_GAPS = [600, 1200, 2500, 4000, 6000, 8000];   // about 20 seconds of tries, enough to ride out a signal drop
async function fetchBlob(url) {
  for (let a = 0; ; a++) {
    let r = null;
    try { r = await fetch(url, { cache: 'force-cache' }); } catch (e) { /* no signal */ }
    if (r && r.ok) { try { return await r.blob(); } catch (e) { /* cut off halfway: try again */ } }
    else if (r && (r.status === 400 || r.status === 404)) { const e = new Error('missing'); e.missing = true; throw e; }
    if (a >= FETCH_GAPS.length || navigator.onLine === false) throw new TypeError('Failed to fetch');     // counts as no signal
    await wait(FETCH_GAPS[a]);
  }
}

async function pool(list, n, fn) {                 // run fn over list, n at a time; stop at the first error
  let next = 0, err = null;
  const run = async () => { while (!err && next < list.length) { const i = next++; try { await fn(list[i], i); } catch (e) { err = err || e; } } };
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, run));
  if (err) throw err;
}

// any picture -> JPEG bytes no bigger than maxW x maxH (on white, so a signature's clear background prints white)
async function asJpeg(blob, maxW, maxH, q = 0.8) {
  const { img, done } = await loadImage(blob);
  try {
    const s = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    const b = await toBlob(c, 'image/jpeg', q);
    return { jpeg: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height };
  } finally { done(); }
}

// A JPEG can go into the PDF untouched when it is plain colour or grey, not too big, and has no Exif block
// (Exif can say "turn this photo", which a phone obeys and a PDF does not). The app's own copies never have one.
function plainJpeg(bytes, maxSide) {
  try {
    const info = jpegInfo(bytes);
    if ((info.comps !== 3 && info.comps !== 1) || Math.max(info.w, info.h) > maxSide) return null;
    for (let i = 2; i + 8 < bytes.length && bytes[i] === 0xFF;) {
      const m = bytes[i + 1];
      if (m === 0xDA) break;
      if (m === 0xE1 && bytes[i + 4] === 0x45 && bytes[i + 5] === 0x78 && bytes[i + 6] === 0x69 && bytes[i + 7] === 0x66) return null;
      i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
    }
    return info;
  } catch (e) { return null; }
}

// photos still waiting to upload on this phone, by id (so they can go in the PDF too)
async function waitingPhotos() {
  const out = {};
  try { ((await Queue.all()) || []).forEach(r => { out[r.id] = r; }); } catch (e) { /* no storage */ }
  Object.keys(MEM).forEach(id => { if (!out[id]) out[id] = MEM[id]; });
  return out;
}

// small (email size): the 400 px copy; otherwise the photo as it was saved (1600 px). If one copy can't be had, the other is used.
// null when the file is not on the server (or, not uploaded yet, not on this phone): its box is left empty.
// With no signal at all, whatever copy this phone already has is used, and a photo it doesn't have is left empty too.
async function photoJpeg(p, waiting, small) {
  const M = small ? 400 : 1600;
  let srcs;
  if (p.pending) {
    const rec = waiting[p.id];
    if (!rec) return null;
    srcs = (small ? [rec.thumb, rec.main] : [rec.main, rec.thumb]).filter(Boolean);
  } else {
    const saved = S.photos[p.id];
    if (!saved) return null;
    srcs = small ? [thumbOf(saved.path), saved.path] : [saved.path, thumbOf(saved.path)];
  }
  let failed = null;
  for (const src of srcs) {
    let blob = src;
    if (typeof src === 'string') { try { blob = await fetchBlob(sb.publicUrl(src)); } catch (e) { if (!e.missing) failed = e; continue; } }
    const bytes = new Uint8Array(await blob.arrayBuffer()), info = plainJpeg(bytes, M * 1.1);
    if (info) return { jpeg: bytes, w: info.w, h: info.h };
    try { return await asJpeg(blob, M, M); } catch (e) { /* not a picture: try the other copy */ }
  }
  if (failed && navigator.onLine !== false) throw failed;      // a weak signal that never came back: stop and say so
  return null;
}

// everything one unit's report shows. The photos and signatures are added to jobs, to be downloaded together.
function unitReportData(f, u, waiting, small, jobs) {
  const ql = QL(), st = unitStats(f, u), ur = unitRow(f, u), day = todayISO();
  let ok = 0, na = 0;
  const sections = ql.secs.map(sec => ({ name: sec.name, items: sec.items.map(q => {
    const r = ansRow(f, u, q.id), a = r && r.answer ? r.answer : null, res = resultOf(a, q.pa);
    if (res === 'ok') ok++; else if (res === 'na') na++;
    return { n: q.n, question: q.question, answer: a, res };
  }) }));
  const pdfPhotos = qid => {
    const list = photosOf(f, u, qid);
    return list.map((p, k) => {
      const saved = S.photos[p.id], taken = saved ? saved.taken : null;
      const nth = list.slice(0, k + 1).filter(x => x.after === p.after).length;      // numbered separately before and after
      const ph = { label: 'Photo ' + nth + (taken ? ' · ' + fmtWhen(taken) : p.pending ? ' · not uploaded yet' : ''), after: p.after, jpeg: null };
      jobs.push(async () => { const j = await photoJpeg(p, waiting, small); if (j) Object.assign(ph, j); });
      return ph;
    });
  };
  const defs = [], proofs = [];
  for (const q of ql.list) {
    const r = ansRow(f, u, q.id), res = r ? resultOf(r.answer, q.pa) : '';
    if (res === 'ok' && q.proof && photosOf(f, u, q.id).length) {
      proofs.push({ ref: 'U' + two(u) + '-' + two(q.n), section: q.section, question: q.question, answer: r.answer === 'Y' ? 'Yes' : 'No', photos: pdfPhotos(q.id) });
      continue;
    }
    if (res !== 'def') continue;
    defs.push({ ref: 'U' + two(u) + '-' + two(q.n), section: q.section, question: q.question, st: shownStatus(r, day), notes: r.notes, corrective: r.corrective_action,
      responsible: r.responsible, due: fmtISODay(r.due_date), fixedBy: r.fixed_by, fixedOn: fmtISODay(r.fixed_on || r.corrected_on), verified: r.verified_by,
      verifiedOn: fmtISODay(r.verified_on), photos: pdfPhotos(q.id) });
  }
  const sigs = {};
  for (const [role] of ROLES) {
    const s = S.sigs[skey(f, u, role)];
    if (!s) continue;
    const sg = sigs[role] = { name: s.print_name, date: fmtISODay(s.signed_on), jpeg: null };
    jobs.push(async () => {
      try { Object.assign(sg, await asJpeg(await fetchBlob(sb.publicUrl(s.path)), 1200, 400)); }
      catch (e) { if (e.name === 'TypeError' && navigator.onLine !== false) throw e; }   // a weak signal stops the PDF; a signature file that is gone leaves the line blank
    });
  }
  return { floor: f, unit: u, project: S.project.project_location, inspectedOn: fmtISODay(ur.inspected_on), inspectedBy: ur.inspected_by, comments: ur.comments,
    stats: Object.assign({ ok, na }, st), sections, defs, proofs, sigs };
}

// the report data for these units, with every photo and signature downloaded, 6 at a time
async function gatherUnits(f, units, small) {
  const waiting = await waitingPhotos(), jobs = [];
  const data = units.map(u => unitReportData(f, u, waiting, small, jobs));
  let k = 0;
  busy('Getting photos… 0 of ' + jobs.length);
  await pool(jobs, 6, async job => { await job(); busy('Getting photos… ' + (++k) + ' of ' + jobs.length); });
  busy('Putting the PDF together…'); await wait(30);
  return data;
}

// the compressor: if an email-size PDF still comes out over 20 MB, every photo is saved smaller, step by step
const SHRINK = [[400, 0.6], [350, 0.5], [300, 0.45], [250, 0.4]];     // longest side in pixels, JPEG quality
async function shrinkPhotos(data, level, progress) {
  const [M, q] = SHRINK[level], list = [];
  data.forEach(d => d.defs.concat(d.proofs).forEach(x => x.photos.forEach(ph => { if (ph.jpeg) list.push(ph); })));
  let k = 0;
  await pool(list, 3, async ph => {
    const src = ph.src || ph.jpeg;                 // always from the first copy, so it is never saved small twice over
    const j = await asJpeg(new Blob([src], { type: 'image/jpeg' }), M, M, q);
    Object.assign(ph, { jpeg: j.jpeg, w: j.w, h: j.h, src });
    progress(++k, list.length);
  });
}

async function makeSmallEnough(data, build) {
  let pdf = await build();
  for (let lv = 0; pdf.size > EMAIL_MAX && lv < SHRINK.length; lv++) {
    await shrinkPhotos(data, lv, (k, n) => busy('Making it smaller… ' + Math.round(k / n * 100) + '%'));
    busy('Putting the PDF together…'); await wait(30);
    pdf = await build();
  }
  return pdf;
}

let letterheadBytes = null;
async function letterheadJpeg() {
  if (!letterheadBytes) letterheadBytes = new Uint8Array(await (await fetchBlob('letterhead.jpg')).arrayBuffer());
  return letterheadBytes;
}

const pdfFailed = e => { busy(false); toast('Couldn’t build the PDF. ' + (isNetworkError(e) ? 'Check your signal and try again.' : e.message), 4200); };

let exporting = false;
async function exportUnit(f, u, small) {
  if (exporting) return;
  exporting = true;
  try {
    busy('Getting photos…');
    const lh = await letterheadJpeg(), data = await gatherUnits(f, [u], !!small);
    const build = async () => buildUnitPdf(data[0], lh, 'Plumbing Rough-In QA/QC - Floor ' + f + ', Unit ' + u, fmtWhen(Date.now()));
    const pdf = small ? await makeSmallEnough(data, build) : await build();
    busy(false);
    pdfReady('Floor ' + f + ', Unit ' + u + ' PDF', 'Floor ' + f + ' Unit ' + u + ' - Plumbing Rough-In QAQC' + (small ? ' (email size)' : '') + '.pdf', pdf,
      small ? null : () => exportUnit(f, u, true));
  } catch (e) { pdfFailed(e); }
  exporting = false;
}

async function exportFloor(f, mode) {
  if (exporting) return;
  mode = mode || await choose('Floor ' + f + ' PDF', [
    { label: 'Email size', sub: 'Under 20 MB · quicker', value: 'small', style: 'strong' },
    { label: 'Full quality', sub: 'Sharpest photos · large file', value: 'full' }]);
  if (!mode || exporting) return;
  const small = mode === 'small';
  exporting = true;
  try {
    busy('Getting photos…');
    const fl = floorOf(f), st = floorStats(fl), ql = QL(), lh = await letterheadJpeg(), now = Date.now();
    const units = [];
    for (let u = 1; u <= fl.units; u++) {
      const us = unitStats(f, u), ur = unitRow(f, u);
      units.push({ unit: u, inspectedOn: fmtISODay(ur.inspected_on), inspectedBy: ur.inspected_by, answered: us.answered, total: us.total, open: us.open, result: us.result, signed: signedUnit(f, u),
        include: us.answered > 0 || ROLES.some(([role]) => S.sigs[skey(f, u, role)]) });
    }
    const all = floorDefs(fl);
    const defs = all.map(d => ({ ref: 'U' + two(d.u) + '-' + two(d.q.n), section: d.q.section, question: d.q.question, notes: d.r.notes, corrective: d.r.corrective_action,
      responsible: d.r.responsible, dueShort: fmtShortDay(d.r.due_date), st: shownStatus(d.r), late: d.st === 'overdue' }));
    const by = {};
    all.forEach(d => { const b = by[d.q.section] || (by[d.q.section] = { total: 0, open: 0 }); b.total++; if (d.st !== 'closed') b.open++; });
    const bySection = ql.secs.map(s => ({ name: s.name, total: (by[s.name] || {}).total || 0, open: (by[s.name] || {}).open || 0 }));
    const day = new Date(now);
    const info = { floor: f, project: S.project.project_location, exported: fmtWhen(now), exportedDay: MON[day.getMonth()] + ' ' + day.getDate() + ', ' + day.getFullYear(),
      stats: Object.assign({ signed: signedCount(fl) }, st), units, defs, bySection };
    const nums = units.filter(x => x.include).map(x => x.unit);
    const data = await gatherUnits(f, nums, small), byUnit = {};
    data.forEach(d => { byUnit[d.unit] = d; });
    const build = () => buildFloorPdf(info, lh, 'Plumbing Rough-In QA/QC - Floor ' + f, i => byUnit[i + 1]);
    const pdf = small ? await makeSmallEnough(data, build) : await build();
    busy(false);
    pdfReady('Floor ' + f + ' PDF', 'Floor ' + f + ' - Plumbing Rough-In QAQC' + (small ? ' (email size)' : '') + '.pdf', pdf, small ? null : () => exportFloor(f, 'small'));
  } catch (e) { pdfFailed(e); }
  exporting = false;
}

function pdfReady(title, name, pdf, smaller) {
  const file = new File([pdf], name, { type: 'application/pdf' });
  const url = URL.createObjectURL(file), fits = file.size <= EMAIL_MAX;
  let canShare = false;
  try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShare = false; }
  window.lastPdf = pdf;                                   // for the tests
  openSheet('<div class="sh-title">' + esc(title) + ' is ready</div>' +
    '<div class="sh-size' + (fits ? ' fits' : '') + '">' + fmtMB(file.size) + (fits ? ' · small enough to email' : ' · too big for most email') + '</div>' +
    (canShare ? '<button type="button" class="sh-btn strong" id="shr">Share or save</button>' : '') +
    '<a class="sh-btn' + (canShare ? '' : ' strong') + '" href="' + url + '" download="' + esc(name) + '" target="_blank" rel="noopener">Open PDF</a>' +
    (!fits && smaller ? '<button type="button" class="sh-btn" id="smaller">Make it under 20 MB</button>' : '') +
    '<button type="button" class="sh-btn cancel" id="cls">Close</button>', (el, close) => {
    const bye = () => { close(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
    $('#cls', el).onclick = bye;
    const b = $('#shr', el);
    if (b) b.onclick = async () => { try { await navigator.share({ files: [file], title: name }); } catch (e) { /* cancelled */ } };
    const sm = $('#smaller', el);
    if (sm) sm.onclick = () => { bye(); smaller(); };
  });
}

// ---------------------------------------------------------------- punch list
VIEWS.punch = r => {
  const fl = floorOf(r.floor), f = fl.floor, ql = QL(), all = floorDefs(fl);
  all.forEach(d => { d.sh = shownStatus(d.r); });
  const nOpen = all.filter(d => d.st !== 'closed').length, nOver = all.filter(d => d.st === 'overdue').length, nClosed = all.length - nOpen, nWait = all.filter(d => d.sh === 'fixed').length;
  const shown = all.filter(d => S.pf === 'all' || (S.pf === 'fixed' ? d.sh === 'fixed' : (S.pf === 'closed') === (d.st === 'closed')));
  let h = '<div class="srow"><a class="bk" href="#/f/' + f + '">' + BACK + 'Floor ' + f + '</a><span>' + nOpen + ' open' + (nOver ? ' · <span class="red">' + nOver + ' overdue</span>' : '') + '</span></div>' + pendingNote();
  h += '<div class="chips">' + [['open', 'Open', nOpen], ['fixed', 'To check', nWait], ['closed', 'Closed', nClosed], ['all', 'All', all.length]].map(c =>
    '<button type="button" class="chip' + (S.pf === c[0] ? ' on' : '') + '" data-act="filter" data-v="' + c[0] + '" aria-pressed="' + (S.pf === c[0]) + '">' + c[1] + ' ' + c[2] + '</button>').join('') + '</div>';
  if (!shown.length) {
    h += '<div class="empty" style="padding:34px 10px">' + (!all.length ? 'No errors on Floor ' + f + '.' : S.pf === 'open' ? 'No open errors on Floor ' + f + '. ✓' : S.pf === 'fixed' ? 'Nothing on Floor ' + f + ' is waiting to be checked.' : 'No closed errors on Floor ' + f + ' yet.') + '</div>';
  }
  let unit = 0;
  shown.forEach(d => {
    if (d.u !== unit) { unit = d.u; h += '<div class="pu"><span>UNIT ' + unit + '</span><a href="#/f/' + f + '/u/' + unit + '">Open unit ›</a></div>'; }
    h += '<a class="pc ' + d.sh + '" href="#/f/' + f + '/u/' + d.u + '/' + (S.editor ? 'd' : 'q') + '/' + d.q.id + '"><span class="pt"><span>U' + two(d.u) + '-' + two(d.q.n) + ' · ' + esc(d.q.section) + '</span>' + defPill(d.sh) + '</span>' +
      '<span class="pq">' + esc(d.q.question) + '</span>' + defDetails(d.r) + photoStrip(f, d.u, d.q.id) + '</a>';
  });
  if (all.length) {
    const by = {};
    all.forEach(d => { const b = by[d.q.section] || (by[d.q.section] = [0, 0]); b[0]++; if (d.st !== 'closed') b[1]++; });
    h += '<div class="sec2" style="margin-bottom:2px">Errors by section</div><table class="bs">' +
      ql.secs.map(s => { const b = by[s.name] || [0, 0]; return '<tr><td>' + esc(s.name) + '</td><td class="n">' + b[0] + ' total</td><td class="n">' + (b[1] ? '<span class="red">' + b[1] + ' open</span>' : '0 open') + '</td></tr>'; }).join('') +
      '<tr class="tot"><td>All sections</td><td class="n">' + all.length + ' total</td><td class="n">' + nOpen + ' open</td></tr></table>';
  }
  return h;
};

// ---------------------------------------------------------------- checklist questions (editors only)
const paChip = pa => pa === 'N' ? '<span class="pa n">Problem: N</span>' : pa === 'Y' ? '<span class="pa y">Problem: Y</span>' : '<span class="pa x">Info only</span>';

VIEWS.questions = () => {
  const ql = QL();
  let h = '<div class="srow"><a class="bk" href="#/">' + BACK + 'All floors</a><span>' + plural(ql.list.length, 'question', 'questions') + '</span></div>';
  h += '<div class="hint" style="margin-bottom:12px">This checklist is used for every unit on every floor, and changes show up everywhere right away. Tap a question to edit it, move it, remove it or change its problem answer.</div>';
  h += '<button type="button" class="btn" data-act="addq" data-s="">Add a question</button>';
  ql.secs.forEach(sec => {
    if (S.ren && S.ren.name === sec.name) {
      h += '<div class="ren"><input class="inp" id="renIn" data-ren="1" maxlength="80" value="' + esc(S.ren.value) + '" aria-label="Section name">' +
        '<button type="button" class="mini" data-act="rensave">Save</button><button type="button" class="mini" data-act="rencancel">Cancel</button></div>';
    } else h += '<div class="sec2">' + esc(sec.name) + '<button type="button" class="link" data-act="ren" data-s="' + sec.i + '">Rename</button></div>';
    sec.items.forEach(q => {
      h += '<button type="button" class="qm" id="qm' + q.id + '" data-act="editq" data-id="' + q.id + '"><span class="qn">' + q.n + '.</span><span class="qt">' + esc(q.question) + (q.proof ? '<span class="pfq">Proof photos</span>' : '') + '</span>' + paChip(q.pa) + '</button>';
    });
    h += '<button type="button" class="addq" data-act="addq" data-s="' + sec.i + '">+ Add a question to this section</button>';
  });
  if (!ql.list.length) h += '<div class="empty" style="padding:34px 10px">No questions yet. Add the first one.</div>';
  if (ql.removed.length) {
    h += '<div class="sec2">Removed<span>' + ql.removed.length + '</span></div>';
    ql.removed.forEach(q => {
      h += '<div class="rm"><div class="qt">' + esc(q.question) + '<div class="mt" style="margin-top:3px">' + esc(q.section) + '</div></div><div class="rb">' +
        '<button type="button" class="link" data-act="putback" data-id="' + q.id + '">Put back</button><button type="button" class="link del" data-act="delq" data-id="' + q.id + '">Delete forever</button></div></div>';
    });
  }
  return h;
};

// what is being typed on the add / edit page, kept here so a redraw never loses it
function ensureDraft(r) {
  if (S.draft && S.draft.h === location.hash) return S.draft;
  const ql = QL();
  if (r.view === 'qedit') {
    const q = S.q[r.id];
    S.draft = q && !q.removed ? { h: location.hash, id: q.id, question: q.question, section: q.section, newSection: '', pa: q.problem_answer, proof: !!q.proof } : null;
  } else {
    const sec = S.newSec != null && ql.secs[S.newSec] ? ql.secs[S.newSec].name : ql.secs.length ? ql.secs[0].name : NEW_SECTION;
    S.draft = { h: location.hash, id: null, question: '', section: sec, newSection: '', pa: 'N', proof: false };
  }
  return S.draft;
}

function qform(r) {
  const d = ensureDraft(r), ql = QL(), isNew = r.view === 'qnew', it = d && d.id != null ? ql.byId[d.id] : null;
  let h = '<div class="srow"><a class="bk" href="#/questions">' + BACK + 'Questions</a><span id="qfPos">' + (isNew ? 'New question' : it ? 'Question ' + it.n + ' of ' + ql.list.length : '') + '</span></div>';
  if (!d || (!isNew && !it)) return h + '<div class="empty">This question isn’t on the checklist any more.</div>';
  if (d.section !== NEW_SECTION && !ql.secs.some(s => s.name === d.section)) { d.newSection = d.section; d.section = NEW_SECTION; }
  h += '<label class="lab" for="qfText" style="margin-top:4px">Question</label><textarea class="inp ta" id="qfText" data-qf="question" maxlength="500" placeholder="Write it as a yes or no question">' + esc(d.question) + '</textarea>';
  h += '<label class="lab" for="qfSec">Section</label><select class="inp" id="qfSec" data-qf="section">' +
    ql.secs.map(s => '<option value="' + esc(s.name) + '"' + (d.section === s.name ? ' selected' : '') + '>' + esc(s.name) + '</option>').join('') +
    '<option value="' + NEW_SECTION + '"' + (d.section === NEW_SECTION ? ' selected' : '') + '>New section…</option></select>';
  h += '<input class="inp" id="qfNew" data-qf="newSection" maxlength="80" autocomplete="off" placeholder="Name of the new section" aria-label="Name of the new section" value="' + esc(d.newSection) + '" style="margin-top:8px' + (d.section === NEW_SECTION ? '' : ';display:none') + '">';
  h += '<div class="lab">Which answer is the problem?</div>' + [
    ['N', 'No', 'A “No” answer is flagged as an error. Most questions work this way.'],
    ['Y', 'Yes', 'A “Yes” answer is flagged. For questions that ask about a problem, like “…obstructed?”'],
    ['None', 'Neither', 'Information only. No answer is ever flagged.']
  ].map(o => '<button type="button" class="opt' + (d.pa === o[0] ? ' on' : '') + '" data-act="opt" data-v="' + o[0] + '" aria-pressed="' + (d.pa === o[0]) + '"><i></i><span><b>' + o[1] + '</b>' + o[2] + '</span></button>').join('');
  h += '<div class="lab">Photos</div><button type="button" class="opt chk' + (d.proof ? ' on' : '') + '" data-act="proof" aria-pressed="' + !!d.proof + '"><i></i><span><b>Proof photos</b>Let inspectors add photos even when the answer is OK, to show it was done right (like the shower body measurements). Photos can always be added to an error.</span></button>';
  h += '<div class="ferr" id="qfErr"></div><div class="actions" style="margin-top:4px"><button type="button" class="btn" data-act="saveq">' + (isNew ? 'Add question' : 'Save changes') + '</button>';
  if (!isNew) {
    const i = it.sec.items.indexOf(it);
    h += '<div class="row2"><button type="button" class="btn alt" data-act="moveq" data-v="-1"' + (i <= 0 ? ' disabled' : '') + '>Move up</button>' +
      '<button type="button" class="btn alt" data-act="moveq" data-v="1"' + (i >= it.sec.items.length - 1 ? ' disabled' : '') + '>Move down</button></div>' +
      '<button type="button" class="btn danger" data-act="removeq">Remove question</button>';
  }
  return h + '<a class="btn alt" href="#/questions">Cancel</a></div>';
}
VIEWS.qnew = qform;
VIEWS.qedit = qform;

function nextPosition() {
  let m = 0;
  for (const k in S.q) if (S.q[k].position > m) m = S.q[k].position;
  return Math.floor(m) + 1;
}
// every question, removed ones too, in checklist order
function allByPosition() {
  return Object.keys(S.q).map(k => S.q[k]).sort((a, b) => a.position - b.position || a.id - b.id);
}
// Where a question goes when it joins a section: straight after that section's last question,
// so every section stays in one piece and the sections keep their order. A new section goes last.
function positionIn(section) {
  const sec = QL().secs.find(s => s.name === section);
  if (!sec) return nextPosition();
  const all = allByPosition(), last = sec.items[sec.items.length - 1], nx = all[all.findIndex(q => q.id === last.id) + 1];
  if (!nx) return last.position + 1;
  const pos = (last.position + nx.position) / 2;
  return pos > last.position && pos < nx.position ? pos : nextPosition();
}

function formError(msg) { const e = $('#qfErr'); if (e) e.textContent = msg; else toast(msg); }

// run one change to the question list; question changes need a connection
async function questionChange(label, work) {
  busy(label);
  try {
    const rows = await work();
    busy(false);
    return rows;
  } catch (e) {
    busy(false);
    const msg = saveErrorText(e);
    if ($('#qfErr')) formError(msg); else toast(msg, 4200);
    return null;
  }
}
function takeQuestions(rows) { (rows || []).forEach(putQuestion); applied(); }
function mustChange(rows) {
  if (!rows || !rows.length) throw new SupaError('nothing was changed. The question may be gone, or your email isn’t on the editor list.', 409);
  return rows;
}

async function saveQuestion() {
  const d = S.draft;
  if (!d) return;
  const text = oneLine(d.question);
  let section = d.section === NEW_SECTION ? oneLine(d.newSection) : d.section;
  if (!text) { formError('Type the question first.'); return; }
  if (!section) { formError('Give the new section a name.'); return; }
  const same = QL().secs.find(s => s.name.toLowerCase() === section.toLowerCase());
  if (same) section = same.name;                                   // same section, typed with different capitals
  formError('');
  let id = d.id;
  if (id == null) {
    const rows = await questionChange('Adding…', async () => mustChange(await sb.insert('roughin_questions', [{ section, question: text, problem_answer: d.pa, position: positionIn(section), proof_photos: !!d.proof }])));
    if (!rows) return;
    takeQuestions(rows); id = rows[0].id;
  } else {
    const q = S.q[id], patch = {};
    if (!q) { formError('This question isn’t on the checklist any more.'); return; }
    if (text !== q.question) patch.question = text;
    if (d.pa !== q.problem_answer) patch.problem_answer = d.pa;
    if (!!d.proof !== !!q.proof) patch.proof_photos = !!d.proof;
    if (section !== q.section) { patch.section = section; patch.position = positionIn(section); }      // goes to the end of its new section
    if (Object.keys(patch).length) {
      const rows = await questionChange('Saving…', async () => mustChange(await sb.update('roughin_questions', 'id=eq.' + id, patch)));
      if (!rows) return;
      takeQuestions(rows);
    }
  }
  S.flashQ = id; S.draft = null;
  toast(d.id == null ? '✓ Question added' : '✓ Saved');
  location.hash = '#/questions';
}

// Swap a question with its neighbour in the same section. One of the two is given a position just past the other,
// between that one and whatever comes next in the whole checklist, so no other question and no section changes place.
async function moveQuestion(dir) {
  const d = S.draft, it = d && QL().byId[d.id];
  if (!it) return;
  const items = it.sec.items, other = items[items.indexOf(it) + dir];
  if (!other) return;
  const first = dir < 0 ? other : it, second = dir < 0 ? it : other;      // the order they are in now
  const all = allByPosition(), at = q => all.findIndex(x => x.id === q.id);
  const before = all[at(first) - 1], after = all[at(second) + 1];
  const up = { id: second.id, lo: before ? before.position : first.position - 2, hi: first.position };       // the lower one goes just above the upper one
  const down = { id: first.id, lo: second.position, hi: after ? after.position : second.position + 2 };      // or the upper one goes just below the lower one
  const gu = up.hi - up.lo, gd = down.hi - down.lo;
  const apart = first === items[0] && at(second) - at(first) > 1;         // other sections' questions sit between the two: moving the section's first one down would move the whole section
  const pick = apart || gu > gd || (gu === gd && dir < 0) ? up : down;    // otherwise whichever leaves more room; when equal, move the one being edited
  const pos = (pick.lo + pick.hi) / 2;
  if (!(pos > pick.lo && pos < pick.hi)) { toast('That question couldn’t be moved. Try again in a moment.', 3600); scheduleRefresh(); return; }
  const rows = await questionChange('Moving…', async () => mustChange(await sb.update('roughin_questions', 'id=eq.' + pick.id, { position: pos })));
  if (!rows) return;
  takeQuestions(rows);
  render({ force: true });
}

async function removeQuestion() {
  const d = S.draft, q = d && S.q[d.id];
  if (!q) return;
  const ok = await choose('Remove this question from every unit?', [{ label: 'Remove question', value: true, style: 'danger' }], 'Answers already recorded for it are kept, and you can put it back from the Removed list.');
  if (!ok) return;
  const rows = await questionChange('Removing…', async () => mustChange(await sb.update('roughin_questions', 'id=eq.' + q.id, { removed_at: new Date().toISOString() })));
  if (!rows) return;
  takeQuestions(rows);
  S.draft = null;
  toast('Question removed. It’s in the Removed list at the bottom.', 3600);
  location.hash = '#/questions';
}

async function putBackQuestion(id) {
  const rows = await questionChange('Putting back…', async () => mustChange(await sb.update('roughin_questions', 'id=eq.' + id, { removed_at: null })));
  if (!rows) return;
  takeQuestions(rows);
  render({ force: true });
  scrollToEl('qm' + id);
  toast('✓ Question is back on the checklist');
}

async function deleteQuestion(id) {
  const q = S.q[id];
  if (!q) return;
  const ok = await choose('Delete this question for good?', [{ label: 'Delete forever', value: true, style: 'danger' }], 'The question and every answer recorded for it will be erased. This can’t be undone.');
  if (!ok) return;
  const rows = await questionChange('Deleting…', async () => mustChange(await sb.remove('roughin_questions', 'id=eq.' + id)));
  if (!rows) return;
  delete S.q[id];
  const files = [];
  Object.keys(S.photos).forEach(k => { const p = S.photos[k]; if (p.question_id === id) { files.push(p.path, thumbOf(p.path)); delete S.photos[k]; } });
  if (files.length) sb.removeFiles(files).catch(() => {});
  Object.keys(S.pend).forEach(pid => { if (S.pend[pid].q === id) { delete MEM[pid]; Queue.del(pid).catch(() => {}); dropPending(pid); } });      // photos still waiting to upload
  Object.keys(S.ans).forEach(k => { if (S.ans[k].question_id === id) delete S.ans[k]; });
  Object.keys(S.out).forEach(k => { if (S.out[k].k === 'a' && S.out[k].q === id) delete S.out[k]; });
  saveOut(); applied();
  render({ force: true });
  toast('Question deleted');
}

async function renameSection() {
  const from = S.ren.name, to = oneLine(S.ren.value);
  if (!to) { toast('Type a name for the section.'); return; }
  if (to === from) { S.ren = null; render({ force: true }); return; }
  if (QL().secs.some(s => s.name !== from && s.name.toLowerCase() === to.toLowerCase())) { toast('There’s already a section with that name.', 3600); return; }
  const ids = Object.keys(S.q).filter(k => S.q[k].section === from).map(k => S.q[k].id);
  const rows = await questionChange('Renaming…', async () => mustChange(await sb.update('roughin_questions', 'id=in.(' + ids.join(',') + ')', { section: to })));
  if (!rows) return;
  takeQuestions(rows);
  S.ren = null;
  render({ force: true });
  toast('✓ Section renamed');
}

async function saveProject(el) {
  const v = el.value.trim();
  if (v === S.project.project_location) return;
  try {
    const rows = mustChange(await sb.update('roughin_project', 'id=eq.1', { project_location: v }));
    putProject(rows[0]); applied(); showAddress();
    toast('✓ Saved');
  } catch (e) {
    el.value = S.project.project_location;
    toast(saveErrorText(e), 4200);
  }
}

// ---------------------------------------------------------------- taps and typing
view.addEventListener('click', e => {
  const r = curRoute, t = e.target;
  const ab = t.closest('.ab');
  if (ab) { if (r.view === 'unit') tapAnswer(r.floor, r.unit, +ab.dataset.q, ab.dataset.a); return; }
  const ph = t.closest('[data-ph]');
  if (ph && !t.closest('[data-det]') && !t.closest('a')) { viewPhoto(ph.dataset.ph); return; }       // guests: tap a thumbnail to see it large
  const det = t.closest('[data-det]');
  if (det) { if (r.view === 'unit') location.hash = '#/f/' + r.floor + '/u/' + r.unit + '/d/' + det.dataset.det; return; }
  const b = t.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'retry') { S.failed = false; render(); refresh(); }
  else if (act === 'signout') signOut();
  else if (act === 'filter') { S.pf = b.dataset.v; render({ force: true }); }
  else if (act === 'viewph') { if (S.pend[b.dataset.id]) pendingPhoto(b.dataset.id); else viewPhoto(b.dataset.id); }
  else if (act === 'addph' && r.view === 'detail' && S.editor) addPhoto(r, b.dataset.after === '1');
  else if (act === 'gosign' && r.view === 'unit') goSign(r.floor, r.unit);
  else if (act === 'pdfunit' && (r.view === 'unit' || r.view === 'sign')) exportUnit(r.floor, r.unit);
  else if (act === 'pdffloor' && r.view === 'floor') exportFloor(r.floor);
  else if (act === 'clrsig') { const c = view.querySelector('canvas[data-role="' + b.dataset.role + '"]'); if (c) c.clear(); }
  else if (act === 'savesig' && r.view === 'sign' && S.editor) saveSignatures(r.floor, r.unit);
  else if (act === 'redosig' && r.view === 'sign' && S.editor) { S.redo = r.floor + '-' + r.unit; render({ force: true }); }
  else if (act === 'setdate' && r.view === 'detail') {
    const k = b.dataset.k, v = b.dataset.v === 'today' ? todayISO() : '', inp = view.querySelector('[data-df="' + k + '"]');
    if (inp) inp.value = v;
    saveDetailField(k, v, r);
  }
  else if (!S.editor) return;
  else if (act === 'markfixed' && (r.view === 'unit' || r.view === 'detail')) markFixed(r.floor, r.unit, +b.dataset.q);
  else if (act === 'verify' && (r.view === 'unit' || r.view === 'detail')) verifyFix(r.floor, r.unit, +b.dataset.q);
  else if (act === 'reopen' && r.view === 'detail') reopenFix(r.floor, r.unit, +b.dataset.q);
  else if (act === 'addq') { S.newSec = b.dataset.s === '' ? null : +b.dataset.s; S.draft = null; location.hash = '#/questions/new'; }
  else if (act === 'editq') location.hash = '#/questions/e/' + b.dataset.id;
  else if (act === 'ren') { const sec = QL().secs[+b.dataset.s]; if (sec) { S.ren = { name: sec.name, value: sec.name }; render({ force: true }); const i = $('#renIn'); if (i) i.focus(); } }
  else if (act === 'rencancel') { S.ren = null; render({ force: true }); }
  else if (act === 'rensave') renameSection();
  else if (act === 'putback') putBackQuestion(+b.dataset.id);
  else if (act === 'delq') deleteQuestion(+b.dataset.id);
  else if (act === 'proof' && S.draft) { S.draft.proof = !S.draft.proof; b.classList.toggle('on', S.draft.proof); b.setAttribute('aria-pressed', S.draft.proof); }
  else if (act === 'opt' && S.draft) { S.draft.pa = b.dataset.v; view.querySelectorAll('.opt:not(.chk)').forEach(o => { const on = o === b; o.classList.toggle('on', on); o.setAttribute('aria-pressed', on); }); }
  else if (act === 'saveq') saveQuestion();
  else if (act === 'moveq') moveQuestion(+b.dataset.v);
  else if (act === 'removeq') removeQuestion();
});

// typing on the add / edit question page and in the rename box goes straight into the draft
function draftInput(el) {
  if (el.dataset.qf && S.draft) {
    const was = S.draft[el.dataset.qf];
    S.draft[el.dataset.qf] = el.value;
    if (el.dataset.qf === 'section' && was !== el.value) {
      const n = $('#qfNew');
      if (n) { n.style.display = el.value === NEW_SECTION ? 'block' : 'none'; if (el.value === NEW_SECTION) n.focus(); }
    }
  } else if (el.dataset.ren && S.ren) S.ren.value = el.value;
}

view.addEventListener('change', e => {
  const r = curRoute, el = e.target;
  if (!S.editor) return;
  if (el.dataset.pf) saveProject(el);
  else if (el.dataset.uf && r.view === 'unit') saveUnitField(el, r.floor, r.unit);
  else if (el.dataset.df && r.view === 'detail') saveDetailField(el.dataset.df, el.value, r);
  else draftInput(el);
});

view.addEventListener('input', e => { if (curRoute.view === 'sign' && e.target.classList.contains('nm')) S.signDirty = true; draftInput(e.target); });

view.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.ren) { e.preventDefault(); renameSection(); }
});

async function signOut() {
  const n = pendingCount();
  if (n) {
    const ok = await choose(plural(n, 'change hasn’t', 'changes haven’t') + ' uploaded yet.', [{ label: 'Sign out anyway', value: true, style: 'danger' }],
      (n === 1 ? 'It stays on this phone and uploads' : 'They stay on this phone and upload') + ' the next time an editor signs in here.');
    if (!ok) return;
  }
  await sb.signOut();
  S.editor = false; store.del('dq_ed');
  await exitToStart();
}

// ---------------------------------------------------------------- start screen
const live = new Live(sb, 'qaqc-roughin', ['roughin_questions', 'roughin_answers', 'roughin_units', 'roughin_project', 'roughin_photos', 'roughin_signatures'], onLiveChange, up => {
  S.live = up;
  const l = $('.live');
  if (l) { l.classList.toggle('up', up); l.lastChild.textContent = up ? 'Live' : 'Connecting'; }
  if (up) checkVersion();                               // catch up on anything missed while disconnected
});
const EASE = 'cubic-bezier(.65,0,.35,1)';
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const box = el => el.getBoundingClientRect();
const brandPairs = () => [[$('.st-lh'), $('header .lh'), 'scale'], [$('.st-dbl'), $('header .dbl'), 'scaleX'], [$('.st-ttl'), $('header .tb .l'), 'scale']];
let startMode = 'in';

function startChoices() {
  const st = $('#start');
  st.classList.remove('form', 'busy');
  $('.st-brand').style.transform = '';
  $('#stErr').textContent = '';
}

function startForm() {
  const st = $('#start');
  startMode = 'in'; drawForm();
  st.classList.add('form');
  requestAnimationFrame(() => {          // lift the logo so it clears the form
    const b = box($('.st-brand .st-flr')), f = box($('#stForm'));
    const lift = Math.max(0, b.bottom + 28 - f.top);
    $('.st-brand').style.transform = lift ? 'translateY(' + (-lift) + 'px)' : '';
  });
}

function drawForm() {
  $('#stFtitle').textContent = startMode === 'in' ? 'Editor sign in' : 'Create your editor password';
  $('#stPw').placeholder = startMode === 'in' ? 'Password' : 'At least 6 characters';
  $('#stPw').autocomplete = startMode === 'in' ? 'current-password' : 'new-password';
  $('#stGo .lbl').textContent = startMode === 'in' ? 'Sign in' : 'Create password';
  $('#stMode').textContent = startMode === 'in' ? 'First time? Create your password' : 'I already have a password';
  $('#stErr').textContent = '';
}

async function submitForm(e) {
  e.preventDefault();
  const em = $('#stEm').value.trim(), pw = $('#stPw').value, err = $('#stErr'), st = $('#start');
  if (st.classList.contains('busy')) return;
  if (!em || !pw) { err.textContent = 'Enter your email and password.'; return; }
  st.classList.add('busy'); err.textContent = ''; $('#stNotice').textContent = '';
  try {
    if (startMode === 'in') await sb.signIn(em, pw);
    else {
      const now = await sb.signUp(em, pw, APP_URL);
      if (!now) { st.classList.remove('busy'); $('#stNotice').textContent = 'We sent a confirmation link to ' + em + '. Tap it, then come back here and sign in.'; startMode = 'in'; drawForm(); return; }
    }
    S.editor = (await sb.rpc('is_editor')) === true;
    if (!S.editor) { await sb.signOut(); st.classList.remove('busy'); err.textContent = 'This email isn’t on the editor list.'; return; }
    store.set('dq_ed', sb.email);
    $('#stPw').value = '';
    S.guest = false;
    await enterApp();
    toast('✓ Signed in as editor');
    flush(); flushPhotos(true);
  } catch (ex) {
    if (sb.session) await sb.signOut();
    S.editor = false;
    st.classList.remove('busy');
    err.textContent = /invalid login/i.test(ex.message) ? 'Wrong email or password.' : /not confirmed/i.test(ex.message) ? 'Confirm your email first: tap the link we sent you.' : isNetworkError(ex) ? 'No signal. Try again when you have signal.' : ex.message;
  }
}

// Slide from the start screen into the app: the letterhead, rule and title glide into the header,
// then the page content rises in.
async function enterApp() {
  const st = $('#start');
  if (!st.classList.contains('on')) { render({ force: true }); return; }
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  window.scrollTo(0, 0);
  render({ force: true });
  const D = reduceMotion() ? 0 : 640;
  st.classList.add('leaving');
  const anims = brandPairs().map(([src, dst, kind]) => {
    const a = box(src), b = box(dst), s = b.width / a.width;
    const to = 'translate(' + (b.left - a.left) + 'px,' + (b.top - a.top) + 'px) ' + (kind === 'scaleX' ? 'scaleX(' + s + ')' : 'scale(' + s + ')');
    return src.animate([{ transform: 'none' }, { transform: to }], { duration: D, delay: D ? 140 : 0, easing: EASE, fill: 'forwards' });
  });
  await Promise.all(anims.map(x => x.finished.catch(() => {})));
  document.body.classList.add('arrive');
  st.classList.add('seen');
  st.classList.remove('on', 'leaving', 'busy');
  anims.forEach(x => x.cancel());
  startChoices();
  setTimeout(() => document.body.classList.remove('arrive'), 1000);
}

// The reverse, after signing out.
async function exitToStart() {
  const st = $('#start');
  if (st.classList.contains('on')) return;
  $('#sheetWrap').classList.remove('on'); $('#sheetWrap').innerHTML = '';
  window.scrollTo(0, 0);
  startChoices();
  st.classList.add('on', 'returning');
  const D = reduceMotion() ? 0 : 600;
  const anims = brandPairs().map(([src, dst, kind]) => {
    const a = box(src), b = box(dst), s = b.width / a.width;
    const from = 'translate(' + (b.left - a.left) + 'px,' + (b.top - a.top) + 'px) ' + (kind === 'scaleX' ? 'scaleX(' + s + ')' : 'scale(' + s + ')');
    return src.animate([{ transform: from }, { transform: 'none' }], { duration: D, easing: EASE, fill: 'backwards' });
  });
  await Promise.all(anims.map(x => x.finished.catch(() => {})));
  st.classList.remove('returning');
  render({ force: true });
}

async function start() {
  const st = $('#start');
  $('.st-flr').textContent = (FLOORS.length === 1 ? 'FLOOR ' : 'FLOORS ') + FLOORS.map(f => f.floor).join(' · ');
  $('#stEditor').onclick = startForm;
  $('#stGuest').onclick = () => { S.guest = true; enterApp(); };
  $('#stAsGuest').onclick = () => { S.guest = true; enterApp(); };
  $('#stMode').onclick = () => { startMode = startMode === 'in' ? 'up' : 'in'; drawForm(); };
  $('#stForm').onsubmit = submitForm;
  $('.st-addr').textContent = DEFAULT_LOCATION;
  loadCache();
  render();
  refresh();
  if (sb.session) {
    st.classList.add('checking');
    await sb.fresh(); await checkEditor();
    if (!S.editor && sb.session) await sb.signOut();
    st.classList.remove('checking');
  }
  if (S.editor) { await sleep(reduceMotion() ? 0 : 650); await enterApp(); }
  live.start();
  flush();
  restorePhotos();
  let ticks = 0;
  setInterval(() => {
    ticks++;
    flush(); flushPhotos();
    if (!S.live || ticks % 10 === 0) checkVersion();                 // every 30 s while not live, every 5 minutes otherwise
    if (S.day !== todayISO()) { S.day = todayISO(); bump(); scheduleRender(); }     // a new day can make an error overdue
  }, 30000);
  window.addEventListener('online', () => { live.kick(); flush(); flushPhotos(true); checkVersion(); });
  window.addEventListener('offline', () => scheduleRender());
  window.addEventListener('pagehide', saveCache);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveCache(); return; }
    live.kick(); flush(); flushPhotos(true); checkVersion();
  });
  const standalone = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const iPad = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);    // iPads say "Mac" in Safari
  if (!standalone && (/iPhone/.test(navigator.userAgent) || iPad) && store.get('dq_a2hs', 0) !== 1) {
    const b = $('#a2hs'); b.classList.add('on'); document.body.classList.add('a2hs-on');
    b.querySelector('button').onclick = () => { b.classList.remove('on'); document.body.classList.remove('a2hs-on'); store.set('dq_a2hs', 1); };
  }
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
