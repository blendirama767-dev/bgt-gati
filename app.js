/* BGT Gati — aplikacioni (Supabase) */
{
const C = window.APP_CONFIG || {};
const app = document.getElementById('app');
const GRADES = [10, 11, 12];
const DAYS = ['e diel','e hënë','e martë','e mërkurë','e enjte','e premte','e shtunë'];
const MONTHS = ['janar','shkurt','mars','prill','maj','qershor','korrik','gusht','shtator','tetor','nëntor','dhjetor'];
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFW = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const MAMMOTH = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uidGen = () => 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const spin = '<span class="spin" style="width:14px;height:14px;border-width:2px"></span>';

if (!C.SUPABASE_URL || C.SUPABASE_URL.includes('VENDOS') || !window.supabase) {
  app.innerHTML = '<div class="card empty"><h2>Website-i nuk është konfiguruar ende</h2><p>Plotëso <code>config.js</code> me adresën dhe çelësin e projektit Supabase (shih UDHEZIME.md).</p></div>';
  throw new Error('config');
}
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

const S = {
  session: null, profile: null, subjects: [], admins: [], school: '',
  viewAs: null, view: { name: 'home' }, cc: {}, scores: {}, tab: {},
  draft: null, draftImgs: [], dirty: false, busy: false, quiz: null,
  auth: { tab: 'in', step: 'form', role: 's', grade: null, req: [], email: '', mode: 'in', cooldown: 0, sending: false },
  teachers: null, invites: [], newT: [], copyTo: [], openT: null,
};

/* ---------- helpers ---------- */
function toast(t) { const el = document.getElementById('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, 3600); }
function fmtDate(d) { if (!d) return ''; const x = new Date(d + 'T12:00:00'); if (isNaN(x)) return d; return `${DAYS[x.getDay()]}, ${x.getDate()} ${MONTHS[x.getMonth()]}`; }
function daysTo(d) { if (!d) return null; const x = new Date(d + 'T00:00:00'), n = new Date(); n.setHours(0,0,0,0); return Math.round((x - n) / 864e5); }
function countdown(d) { const n = daysTo(d); if (n === null) return ''; if (n < 0) return '<span class="tag">Testi ka kaluar</span>'; if (n === 0) return '<span class="tag r">Testi është sot</span>'; if (n === 1) return '<span class="tag y">Testi nesër</span>'; return `<span class="tag y">Testi edhe ${n} ditë</span>`; }
const subjects = g => S.subjects.filter(s => g == null || s.grade == g);
const subj = id => S.subjects.find(s => s.id === id);
const fullName = p => [p?.first_name, p?.last_name].filter(Boolean).join(' ') || p?.email || 'Pa emër';
const pct = x => Math.round(x.s / x.n * 100);
function myScores(sid) { return S.scores[sid] || []; }
function fail(error, fallback) { console.error(error); toast((error && error.message) ? `${fallback} (${error.message})` : fallback); }

function role() {
  const p = S.profile;
  if (!p) return { r: 'noprofile' };
  if (p.status === 'blocked') return { r: 'blocked' };
  if (p.role === 'super') return S.viewAs || { r: 'super' };
  if (p.role === 'teacher') {
    const mine = S.admins.filter(a => a.user_id === p.id).map(a => a.subject_id).filter(subj);
    if (mine.length && p.status === 'active') return { r: 'admin', subjects: mine };
    if ((p.requested || []).length || p.status === 'pending') return { r: 'pending' };
    return { r: 'nosubj' };
  }
  return { r: 'student', grade: p.grade };
}

/* ---------- data ---------- */
async function loadPublic() {
  const [s, st] = await Promise.all([
    sb.from('subjects').select('*').order('grade').order('name'),
    sb.from('settings').select('school').eq('id', 1).maybeSingle(),
  ]);
  S.subjects = s.data || [];
  S.school = st.data?.school || 'BGT Gati';
  document.getElementById('school').textContent = S.school || 'BGT Gati';
}
async function loadProfile() {
  const uid = S.session.user.id;
  for (let i = 0; i < 4; i++) {
    const { data } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (data) { S.profile = data; return; }
    await new Promise(r => setTimeout(r, 700));
  }
  S.profile = null;
}
async function afterLogin() {
  app.innerHTML = '<div class="empty"><span class="spin"></span><p>Duke u kyçur…</p></div>';
  await loadPublic();
  await loadProfile();
  const { data: a } = await sb.from('subject_admins').select('*');
  S.admins = a || [];
  await loadScores();
  S.view = { name: 'home' }; S.cc = {};
  render();
}
async function loadScores() {
  S.scores = {};
  if (!S.session) return;
  const { data } = await sb.from('attempts').select('subject_id,score,total,topics,created_at')
    .eq('user_id', S.session.user.id).order('created_at');
  for (const r of data || []) (S.scores[r.subject_id] = S.scores[r.subject_id] || []).push({ s: r.score, n: r.total, t: r.topics || {}, at: Date.parse(r.created_at) });
}
function normalize(d) {
  if (!d) return null;
  const kps = (d.key_points || d.keyPoints || []).map((k, i) => ({ id: k.id || 'kp' + (i + 1), t: k.t || '', x: k.x || '' }));
  const qs = (d.questions || []).map(q => ({ q: q.q || '', o: (q.o || []).slice(0, 4).concat(['', '', '', '']).slice(0, 4), a: Number.isInteger(q.a) ? q.a : 0, e: q.e || '', k: q.k || '' }));
  return { published: !!d.published, testDate: d.test_date || d.testDate || '', docName: d.doc_name || '', docText: d.doc_text || '', notes: d.notes || '', keyPoints: kps, questions: qs, count: 15 };
}
async function loadContent(sid) {
  if (S.cc[sid] !== undefined) return S.cc[sid];
  const { data } = await sb.from('contents').select('*').eq('subject_id', sid).maybeSingle();
  const d = normalize(data);
  return S.cc[sid] = (d && d.published) ? d : null;
}

/* ---------- topics ---------- */
const LV = p => p >= 80 ? { c: 'var(--ok)', t: 'g', l: 'E di mirë' } : p >= 50 ? { c: '#d99a00', t: 'y', l: 'Pothuajse' } : { c: 'var(--bad)', t: 'r', l: 'Mëso më shumë' };
function aggTopics(entries, kps) {
  const m = {};
  for (const e of entries || []) for (const [k, v] of Object.entries(e.t || {})) { m[k] = m[k] || [0, 0]; m[k][0] += v[0]; m[k][1] += v[1]; }
  return Object.entries(m).map(([id, [c, n]]) => { const kp = (kps || []).find(x => x.id === id); return { id, c, n, p: Math.round(c / n * 100), t: kp ? kp.t : 'Temë tjetër', x: kp ? kp.x : '' }; })
    .filter(r => r.n > 0).sort((a, b) => a.p - b.p);
}
function topicRows(rows, withText = true) {
  return rows.map(r => { const L = LV(r.p); return `<div class="tb"><div><strong>${esc(r.t)}</strong><div class="note">${r.c} nga ${r.n} të sakta</div></div><div class="tr"><i style="width:${Math.max(r.p, 3)}%;background:${L.c}"></i></div><span class="tag ${L.t}">${r.p}% · ${L.l}</span>${withText && r.x && r.p < 80 ? `<details><summary>Rilexo këtë pjesë</summary><p style="margin:6px 0 0">${esc(r.x)}</p></details>` : ''}</div>`; }).join('');
}
function strengthBlock(rows) {
  if (!rows.length) return '<p class="note">Ende s\'ka të dhëna sipas temave për këtë lëndë.</p>';
  const weak = rows.filter(r => r.p < 80), strong = rows.filter(r => r.p >= 80).reverse();
  return `<div class="cols" style="margin-bottom:6px">
   <div class="card acc" style="--c:var(--ok)"><h3>Ku je i mirë</h3>${strong.length ? topicRows(strong, false) : '<p class="note">Ende asnjë temë mbi 80%. Vazhdo!</p>'}</div>
   <div class="card acc" style="--c:var(--bad)"><h3>Ku duhet të mësosh më shumë</h3>${weak.length ? topicRows(weak) : '<p class="note">Asnjë temë e dobët. Je gati!</p>'}</div></div>`;
}

/* ---------- subject × grade matrix ---------- */
function subjectNames() { return [...new Set(S.subjects.map(s => s.name))].sort((a, b) => a.localeCompare(b, 'sq')); }
function subjectMatrix(selected, attr, ctx) {
  return `<div class="mx"><div class="mxh"><span>Lënda</span>${GRADES.map(g => `<span>Kl. ${g}</span>`).join('')}</div>${subjectNames().map(n => {
    const ids = GRADES.map(g => S.subjects.find(x => x.name === n && x.grade == g)).filter(Boolean).map(s => s.id);
    return `<div class="mxr"><button type="button" class="mxn" data-act="mxrow" data-ctx="${esc(ctx)}" data-n="${esc(n)}" title="Zgjidh/hiq të gjitha klasat">${esc(n)}${ids.length > 1 ? ' <span class="note">· të gjitha</span>' : ''}</button>${GRADES.map(g => {
      const s = S.subjects.find(x => x.name === n && x.grade == g);
      return s ? `<label class="mxc ${selected.includes(s.id) ? 'on' : ''}"><input type="checkbox" ${attr}="${esc(s.id)}" data-ctx="${esc(ctx)}" ${selected.includes(s.id) ? 'checked' : ''} aria-label="${esc(n)} klasa ${g}"></label>` : '<span></span>';
    }).join('')}</div>`;
  }).join('')}</div>`;
}

/* ---------- header ---------- */
function renderHeader() {
  document.getElementById('school').textContent = S.school || 'BGT Gati';
  const chip = document.getElementById('rolechip'), lo = document.getElementById('logout'), va = document.getElementById('viewas');
  if (!S.session || !S.profile) { chip.hidden = true; va.hidden = true; lo.hidden = !S.session; return; }
  const r = role(); lo.hidden = false;
  const label = { super: 'Super admin', admin: 'Profesor', student: 'Nxënës', pending: 'Në pritje', nosubj: 'Profesor', blocked: 'I bllokuar' }[r.r] || '';
  chip.textContent = r.r === 'student' ? `${label} · Klasa ${r.grade}` : r.r === 'admin' ? (r.subjects.length > 2 ? `${label} · ${r.subjects.length} lëndë` : `${label} · ${r.subjects.map(s => { const x = subj(s); return x ? `${x.name} (${x.grade})` : ''; }).filter(Boolean).join(', ')}`) : label;
  chip.hidden = false;
  if (S.profile.role === 'super') {
    va.hidden = false;
    const cur = S.viewAs ? (S.viewAs.r === 'admin' ? 'a:' + S.viewAs.subjects[0] : 's:' + S.viewAs.grade) : 'super';
    let o = '<option value="super">Testo si: Super admin</option>';
    for (const g of GRADES) o += `<option value="s:${g}">Testo si: Nxënës klasa ${g}</option>`;
    for (const g of GRADES) for (const s of subjects(g)) o += `<option value="a:${esc(s.id)}">Testo si: Profesor ${esc(s.name)} (${g})</option>`;
    va.innerHTML = o; va.value = cur;
  } else va.hidden = true;
}
document.getElementById('viewas').addEventListener('change', e => {
  const v = e.target.value;
  if (S.dirty) { toast('Ke ndryshime të paruajtura — kliko “Ruaj” ose “Hidh ndryshimet”.'); return renderHeader(); }
  S.viewAs = v === 'super' ? null : v.startsWith('a:') ? { r: 'admin', subjects: [v.slice(2)] } : { r: 'student', grade: +v.slice(2) };
  S.view = { name: 'home' }; S.cc = {}; render();
});
document.getElementById('logout').addEventListener('click', async () => {
  if (S.dirty) { toast('Ke ndryshime të paruajtura — ruaji ose hidhi fillimisht.'); return; }
  await sb.auth.signOut();
  S.session = null; S.profile = null; S.viewAs = null; S.auth.step = 'form'; S.auth.tab = 'in'; render();
});

/* ---------- main render ---------- */
function render() {
  renderHeader();
  if (!S.session) return renderAuth();
  const r = role(), v = S.view;
  if (r.r === 'noprofile') return renderMessage('Profili nuk u gjet', 'Llogaria jote u verifikua, por profili ende nuk është krijuar. Rifreskoje faqen pas pak sekondash.');
  if (r.r === 'blocked') return renderMessage('Llogaria është bllokuar', 'Kontakto administratën e shkollës.');
  if (r.r === 'pending') return renderPending();
  if (r.r === 'nosubj') return renderMessage('Ende pa lëndë', 'Super admini ende nuk të ka caktuar asnjë lëndë.');
  if (v.name === 'subject') return renderSubject();
  if (v.name === 'quiz') return renderQuiz();
  if (v.name === 'progress') return renderProgress();
  if (v.name === 'edit') return renderEdit();
  if (r.r === 'student') return renderStudentHome(r.grade);
  if (r.r === 'admin') return renderAdminHome(r.subjects);
  return renderSuper();
}
function renderMessage(t, m) { app.innerHTML = `<div class="card" style="max-width:620px;margin:0 auto;text-align:center;padding:32px 22px"><h1>${esc(t)}</h1><p class="sub">${esc(m)}</p></div>`; }

/* ---------- auth: register / sign in with email code ---------- */
function crestArt() { return `<svg viewBox="0 0 240 240" role="img" aria-label="Stema e shkollës me libër">
  <path d="M120 14 L206 44 V118 C206 170 168 206 120 226 C72 206 34 170 34 118 V44 Z" fill="#fff"/>
  <path d="M120 26 L194 52 V118 C194 162 162 194 120 212 C78 194 46 162 46 118 V52 Z" fill="#0b2559"/>
  <path d="M120 26 V212 M46 112 H194" stroke="#c8102e" stroke-width="16"/><path d="M120 26 V212 M46 112 H194" stroke="#fff" stroke-width="5"/>
  <g transform="translate(70 92)"><path d="M0 8 Q25 -4 50 8 V48 Q25 36 0 48Z" fill="#fff"/><path d="M100 8 Q75 -4 50 8 V48 Q75 36 100 48Z" fill="#e6ebf5"/><path d="M50 8V48" stroke="#0b2559" stroke-width="2"/></g>
  <circle cx="120" cy="170" r="14" fill="#c8102e"/><path d="M113 170l5 5 9-10" stroke="#fff" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`; }

let tsToken = '', tsWidget = null;
function mountTurnstile() {
  if (!C.TURNSTILE_SITE_KEY) return;
  const el = document.getElementById('ts'); if (!el) return;
  const go = () => { try { tsWidget = window.turnstile.render(el, { sitekey: C.TURNSTILE_SITE_KEY, callback: t => tsToken = t, 'expired-callback': () => tsToken = '' }); } catch (e) { console.error(e); } };
  if (window.turnstile) go();
  else if (!document.querySelector('script[data-ts]')) { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.dataset.ts = '1'; s.onload = go; document.head.appendChild(s); }
  else setTimeout(mountTurnstile, 300);
}

function renderAuth() {
  const A = S.auth;
  let form;
  if (A.step === 'code') {
    form = `<h2 style="margin-top:0">Shkruaj kodin</h2>
      <p>Ta dërguam një email në <strong>${esc(A.email)}</strong>. Shkruaj kodin nga emaili këtu, ose kliko linkun në email dhe do të hysh automatikisht. Shiko edhe te <em>Spam</em> nëse nuk e gjen.</p>
      <label class="l" for="otp">Kodi nga emaili</label>
      <input type="text" id="otp" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="••••••">
      <p class="err" id="rerr" role="alert"></p>
      <button class="btn h" data-act="verify" style="width:100%;margin-top:10px">Verifiko dhe hyr</button>
      <div class="row" style="justify-content:space-between;margin-top:10px">
        <button class="linkbtn" data-act="resend" ${A.cooldown > 0 ? 'disabled' : ''}>${A.cooldown > 0 ? `Dërgoje sërish pas ${A.cooldown}s` : 'Dërgoje kodin sërish'}</button>
        <button class="linkbtn" data-act="changeemail">Ndrysho emailin</button></div>`;
  } else if (A.tab === 'in') {
    form = `<h2 style="margin-top:0">Kyçu</h2><p class="note">Shkruaj emailin me të cilin je regjistruar. Do të të vijë një kod verifikimi.</p>
      <label class="l" for="remail">Email</label><input type="email" id="remail" autocomplete="email" inputmode="email" value="${esc(A.email)}" placeholder="p.sh. arta.krasniqi@gmail.com">
      <div id="ts"></div><p class="err" id="rerr" role="alert"></p>
      <button class="btn p" data-act="sendin" style="width:100%;margin-top:12px" ${A.sending ? 'disabled' : ''}>${A.sending ? spin + ' Po dërgohet…' : 'Më dërgo kodin'}</button>
      <p class="note" style="margin-top:14px">S'ke llogari? <button class="linkbtn" data-act="atab" data-t="up">Regjistrohu</button></p>`;
  } else {
    form = `<h2 style="margin-top:0">Krijo llogarinë si nxënës</h2>
    <div class="two"><div><label class="l" for="rfirst">Emri</label><input type="text" id="rfirst" autocomplete="given-name" placeholder="p.sh. Arta"></div>
    <div><label class="l" for="rlast">Mbiemri</label><input type="text" id="rlast" autocomplete="family-name" placeholder="p.sh. Krasniqi"></div></div>
    <label class="l" for="remail">Email <span class="note">(i shkollës ose privat)</span></label><input type="email" id="remail" autocomplete="email" inputmode="email" value="${esc(A.email)}" placeholder="p.sh. arta.krasniqi@gmail.com">
    <label class="l">Në cilën klasë je?</label>
    <div class="gradepick">${GRADES.map(g => `<button data-act="grade" data-g="${g}" class="${A.grade === g ? 'on' : ''}">${g}<small>Klasa e ${g}-të</small></button>`).join('')}</div>
    <div id="ts"></div><p class="err" id="rerr" role="alert"></p>
    <button class="btn h" data-act="sendup" style="width:100%;margin-top:12px" ${A.sending ? 'disabled' : ''}>${A.sending ? spin + ' Po dërgohet…' : 'Regjistrohu — më dërgo kodin'}</button>
    <p class="note" style="margin-top:14px">Ke llogari? <button class="linkbtn" data-act="atab" data-t="in">Kyçu</button></p>
    <p class="note" style="margin-top:4px"><strong>Je profesor?</strong> Nuk ke nevojë të regjistrohesh: super admini të shton me emailin tënd. Pastaj kliko “Kyçu” dhe shkruaj atë email.</p>`;
  }
  app.innerHTML = `<div class="auth"><div class="crest">
    <h1>${esc(S.school || 'BGT Gati')}</h1>
    <p style="color:#fff;font-weight:600;font-size:19px;margin-top:-10px">Gati për çdo test.</p>
    <p>Pjesët kryesore dhe teste praktike para çdo testi, të përgatitura nga profesorët e tu, për klasat 10, 11 dhe 12.</p>
    ${crestArt()}<div class="stripe"></div></div>
    <div class="aform">${A.step === 'code' ? '' : `<div class="seg"><button class="${A.tab === 'in' ? 'on' : ''}" data-act="atab" data-t="in">Kyçu</button><button class="${A.tab === 'up' ? 'on' : ''}" data-act="atab" data-t="up">Regjistrohu</button></div>`}
    ${form}</div></div>`;
  if (A.step === 'code') document.getElementById('otp')?.focus(); else mountTurnstile();
}
const emailOk = em => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em);
function setErr(m) { const e = document.getElementById('rerr'); if (e) e.textContent = m; }
function startCooldown() {
  S.auth.cooldown = 60; clearInterval(startCooldown.t);
  startCooldown.t = setInterval(() => { S.auth.cooldown--; const b = document.querySelector('[data-act=resend]'); if (b) { b.disabled = S.auth.cooldown > 0; b.textContent = S.auth.cooldown > 0 ? `Dërgoje sërish pas ${S.auth.cooldown}s` : 'Dërgoje kodin sërish'; } if (S.auth.cooldown <= 0) clearInterval(startCooldown.t); }, 1000);
}
async function sendCode(mode) {
  const A = S.auth;
  const email = (document.getElementById('remail')?.value || A.email).trim().toLowerCase();
  const options = { shouldCreateUser: mode === 'up', emailRedirectTo: location.origin + location.pathname };
  if (mode === 'up' && A.step !== 'code') {
    const first = document.getElementById('rfirst').value.trim(), last = document.getElementById('rlast').value.trim();
    if (!first) return setErr('Shkruaj emrin.');
    if (!last) return setErr('Shkruaj mbiemrin.');
    if (!emailOk(email)) return setErr('Shkruaj një email të saktë.');
    if (!A.grade) return setErr('Zgjidh klasën.');
    A.meta = { first_name: first.slice(0, 40), last_name: last.slice(0, 40), grade: A.grade };
  } else if (!emailOk(email)) return setErr('Shkruaj një email të saktë.');
  if (mode === 'up') options.data = A.meta;
  if (C.TURNSTILE_SITE_KEY && A.step !== 'code') { if (!tsToken) return setErr('Konfirmo që nuk je robot.'); options.captchaToken = tsToken; }
  A.email = email; A.mode = mode; A.sending = true;
  if (A.step !== 'code') renderAuth();
  let { error } = await sb.auth.signInWithOtp({ email, options });
  if (error && mode === 'in' && /signups? not allowed|not found|user not found/i.test(error.message || '')) {
    // profesor i shtuar nga super admini që kyçet për herë të parë
    const { data: inv } = await sb.rpc('is_invited', { e: email });
    if (inv) { A.mode = 'up'; ({ error } = await sb.auth.signInWithOtp({ email, options: { ...options, shouldCreateUser: true } })); }
  }
  A.sending = false; tsToken = '';
  if (error) {
    const m = error.message || '';
    if (A.step !== 'code') renderAuth();
    if (/signups? not allowed|not found|user not found/i.test(m)) setErr('Ky email nuk ka llogari ende. Nxënësit klikojnë “Regjistrohu”; profesorët i shton super admini.');
    else if (/rate|too many|seconds/i.test(m)) setErr('Shumë kërkesa. Prit pak dhe provo sërish.');
    else if (/captcha/i.test(m)) setErr('Verifikimi “nuk jam robot” dështoi. Provo sërish.');
    else setErr('Kodi nuk u dërgua: ' + m);
    return;
  }
  A.step = 'code'; startCooldown(); renderAuth();
  if (mode === 'up') toast('Kodi u dërgua. Shiko emailin.');
}
async function verifyCode() {
  const token = (document.getElementById('otp').value || '').replace(/\s/g, '');
  if (!/^\d{6,10}$/.test(token)) return setErr('Shkruaj kodin nga emaili (vetëm shifra).');
  const b = document.querySelector('[data-act=verify]'); b.disabled = true; b.innerHTML = spin + ' Po verifikohet…';
  S.verifying = true;
  const { data, error } = await sb.auth.verifyOtp({ email: S.auth.email, token, type: 'email' });
  S.verifying = false;
  if (error) { b.disabled = false; b.textContent = 'Verifiko dhe hyr'; return setErr(/expired|invalid/i.test(error.message) ? 'Kodi është i gabuar ose ka skaduar. Kërko një kod të ri.' : error.message); }
  S.session = data.session; S.auth.step = 'form'; S.justJoined = S.auth.mode === 'up';
  await afterLogin();
}

function renderPending() {
  const req = S.profile?.requested || [];
  app.innerHTML = `<div class="card" style="max-width:640px;margin:0 auto;text-align:center;padding:32px 22px">
  <h1>Kërkesa jote <span class="mark">po pritet</span></h1>
  <p class="sub">Super admini duhet ta miratojë. Pastaj këtu do t'i shohësh lëndët e tua dhe mund të ngarkosh materiale.</p>
  <div class="row" style="justify-content:center;gap:6px">${req.map(id => { const s = subj(id); return s ? `<span class="tag">Klasa ${esc(s.grade)} · ${esc(s.name)}</span>` : ''; }).join('')}</div>
  <div class="row" style="justify-content:center;margin-top:16px"><button class="btn" data-act="reload">Kontrollo sërish</button></div></div>`;
}

/* ---------- student ---------- */
function renderStudentHome(g) {
  const subs = subjects(g);
  const first = S.profile.role === 'student' ? S.profile.first_name : '';
  const joined = S.justJoined; S.justJoined = false;
  app.innerHTML = `${joined ? `<div class="card" style="border-left:5px solid var(--red);margin-bottom:20px"><strong>U regjistrove me sukses${first ? ', ' + esc(first) : ''}!</strong> Emaili yt u verifikua. Këto janë lëndët e klasës ${g}.</div>` : ''}
  <h1>${first ? `Përshëndetje, ${esc(first)}` : 'Klasa ' + g} — <span class="mark">lëndët e klasës ${g}</span></h1>
  <div class="row" style="margin:-4px 0 14px"><button class="btn h" data-act="progress">Progresi im në të gjitha lëndët</button></div>
  <p class="sub">${subs.length} lëndë · Kliko një lëndë për të parë pjesët kryesore dhe për ta testuar veten para testit të vërtetë.</p>
  ${subs.length ? `<div class="grid">${subs.map(s => `<button class="card scard" data-act="open" data-s="${esc(s.id)}"><span class="nm">${esc(s.name)}</span><span class="meta" id="m-${esc(s.id)}">${spin}</span></button>`).join('')}</div>`
  : `<div class="card empty">Ende nuk ka lëndë për klasën ${g}.</div>`}`;
  subs.forEach(async s => {
    const c = await loadContent(s.id), el = document.getElementById('m-' + s.id); if (!el) return;
    if (!c) { el.innerHTML = '<span class="tag">Ende pa material</span>'; return; }
    const sc = myScores(s.id), best = sc.length ? Math.max(...sc.map(pct)) : null;
    el.innerHTML = `${c.testDate ? countdown(c.testDate) : ''}<span class="tag">${c.questions.length} pyetje</span>${best !== null ? `<span class="tag ${best >= 80 ? 'g' : best >= 50 ? 'y' : 'r'}">Më e mira: ${best}%</span>` : ''}`;
  });
}
async function renderSubject() {
  const sid = S.view.sid, s = subj(sid);
  app.innerHTML = '<div class="empty"><span class="spin"></span></div>';
  const c = await loadContent(sid);
  if (S.view.name !== 'subject' || S.view.sid !== sid) return;
  const tab = S.tab[sid] || 'kp';
  if (!c) { app.innerHTML = `<button class="back" data-act="home">← Lëndët</button><h1>${esc(s?.name)}</h1><div class="card empty">Profesori ende nuk e ka publikuar materialin për këtë lëndë.</div>`; return; }
  const sc = myScores(sid);
  app.innerHTML = `<button class="back" data-act="home">← Lëndët</button><h1>${esc(s?.name)}</h1>
  <p class="sub">${c.testDate ? `Testi: <strong>${esc(fmtDate(c.testDate))}</strong> ${countdown(c.testDate)}` : 'Data e testit nuk është caktuar ende.'}</p>
  <div class="tabs">${[['kp','Pjesët kryesore'],['qz','Testo veten'],['qs','Pyetjet me përgjigje'],['pr','Progresi im']].map(([k,l]) => `<button class="${tab === k ? 'on' : ''}" data-act="tab" data-t="${k}">${l}</button>`).join('')}</div><div id="tabc"></div>`;
  const t = document.getElementById('tabc');
  if (tab === 'kp') {
    t.innerHTML = c.keyPoints.length ? `<div class="kp">${c.keyPoints.map((k, i) => `<div class="card"><h3 style="display:flex;align-items:flex-start"><span class="num">${i + 1}</span><span class="mark">${esc(k.t)}</span></h3><p style="margin:6px 0 0">${esc(k.x)}</p></div>`).join('')}</div>
    <div class="row" style="margin-top:18px"><button class="btn p" data-act="tab" data-t="qz">I mësova — testo veten →</button></div>` : '<div class="card empty">Nuk ka pjesë kryesore.</div>';
  } else if (tab === 'qz') {
    const n = c.questions.length;
    t.innerHTML = `<div class="card" style="max-width:640px"><h3>Test praktik</h3><p class="note">Pyetjet dhe përgjigjet përzihen çdo herë. Pas çdo përgjigjeje sheh shpjegimin.</p>
    <label class="l" for="qn">Sa pyetje?</label><select class="f" id="qn">${[5, 10, 15, 20].filter(x => x < n).map(x => `<option value="${x}">${x} pyetje</option>`).join('')}<option value="${n}" selected>Të gjitha (${n})</option></select>
    <div class="row" style="margin-top:14px"><button class="btn p" data-act="startquiz" ${n ? '' : 'disabled'}>Fillo testin</button></div></div>
    ${sc.length ? `<h2>Përpjekjet e tua</h2><div class="list">${sc.slice().reverse().slice(0, 10).map(x => { const p = pct(x); return `<div class="li"><span>${esc(new Date(x.at).toLocaleString('sq'))}</span><span class="tag ${p >= 80 ? 'g' : p >= 50 ? 'y' : 'r'}">${x.s}/${x.n} · ${p}%</span></div>`; }).join('')}</div>` : ''}`;
  } else if (tab === 'pr') {
    const rows = aggTopics(sc.slice(-10), c.keyPoints), ps = sc.map(pct), l3 = ps.slice(-3), avg = l3.length ? Math.round(l3.reduce((a, b) => a + b, 0) / l3.length) : 0;
    t.innerHTML = sc.length ? `<div class="sum3"><div class="card" style="--c:var(--navy)"><div class="lab">Mesatarja e 3 testeve të fundit</div><div class="val">${avg}%</div></div>
      <div class="card" style="--c:var(--ok)"><div class="lab">Rezultati më i mirë</div><div class="val">${Math.max(...ps)}%</div></div>
      <div class="card" style="--c:var(--red)"><div class="lab">Teste të bëra</div><div class="val">${sc.length}${ps.length > 1 ? ` <span class="note" style="font-size:15px">${ps[ps.length - 1] >= ps[0] ? '↑ po përmirësohesh' : '↓ provo prapë'}</span>` : ''}</div></div></div>
      <p class="note">Llogaritet nga 10 testet e tua të fundit në këtë lëndë.</p>${strengthBlock(rows)}
      <div class="row" style="margin-top:14px"><button class="btn p" data-act="tab" data-t="qz">Testo veten përsëri</button></div>`
      : '<div class="card empty">Bëje një test praktik dhe këtu do të shohësh ku je i mirë dhe ku duhet të mësosh më shumë.<div class="row" style="justify-content:center;margin-top:12px"><button class="btn p" data-act="tab" data-t="qz">Fillo testin</button></div></div>';
  } else {
    t.innerHTML = c.questions.map((q, i) => `<div class="card" style="margin-bottom:10px"><h3>${i + 1}. ${esc(q.q)}</h3><p style="margin:4px 0"><span class="mark">✓ ${esc(q.o[q.a])}</span></p>${q.e ? `<p class="note" style="margin:4px 0 0">${esc(q.e)}</p>` : ''}</div>`).join('') || '<div class="card empty">Nuk ka pyetje.</div>';
  }
}
async function renderProgress() {
  const g = role().grade, subs = subjects(g).filter(s => myScores(s.id).length);
  app.innerHTML = '<div class="empty"><span class="spin"></span></div>';
  const data = [];
  for (const s of subs) {
    const c = await loadContent(s.id), sc = myScores(s.id), ps = sc.map(pct), l3 = ps.slice(-3);
    data.push({ s, avg: Math.round(l3.reduce((a, b) => a + b, 0) / l3.length), n: sc.length, trend: ps.length > 1 ? ps[ps.length - 1] - ps[0] : 0, rows: aggTopics(sc.slice(-10), c?.keyPoints) });
  }
  if (S.view.name !== 'progress') return;
  data.sort((a, b) => b.avg - a.avg);
  const best = data[0], worst = data.length > 1 ? data[data.length - 1] : null;
  const weakAll = data.flatMap(d => d.rows.filter(r => r.p < 80).map(r => ({ ...r, sn: d.s.name }))).sort((a, b) => a.p - b.p).slice(0, 5);
  app.innerHTML = `<button class="back" data-act="home">← Lëndët</button><h1>Progresi im — <span class="mark">klasa ${g}</span></h1>
  <p class="sub">Llogaritet nga testet praktike që ke bërë. Lëndët pa asnjë test nuk shfaqen.</p>
  ${data.length ? `<div class="sum3"><div class="card" style="--c:var(--ok)"><div class="lab">Lënda më e fortë</div><div class="val">${esc(best.s.name)}</div><div class="note">${best.avg}% mesatarja e fundit</div></div>
   ${worst ? `<div class="card" style="--c:var(--red)"><div class="lab">Ka nevojë për më shumë punë</div><div class="val">${esc(worst.s.name)}</div><div class="note">${worst.avg}% mesatarja e fundit</div></div>` : ''}
   <div class="card" style="--c:var(--navy)"><div class="lab">Teste të bëra gjithsej</div><div class="val">${data.reduce((a, d) => a + d.n, 0)}</div></div></div>
  ${weakAll.length ? `<h2>Çka të mësosh tani</h2><div class="card">${weakAll.map(r => { const L = LV(r.p); return `<div class="tb"><div><strong>${esc(r.t)}</strong><div class="note">${esc(r.sn)}</div></div><div class="tr"><i style="width:${Math.max(r.p, 3)}%;background:${L.c}"></i></div><span class="tag ${L.t}">${r.p}%</span>${r.x ? `<details><summary>Rilexo këtë pjesë</summary><p style="margin:6px 0 0">${esc(r.x)}</p></details>` : ''}</div>`; }).join('')}</div>` : ''}
  <h2>Sipas lëndëve</h2><div class="card">${data.map(d => { const L = LV(d.avg); return `<div class="tb"><div><button class="back" style="padding:0;min-height:0;font-size:16px" data-act="open" data-s="${esc(d.s.id)}">${esc(d.s.name)}</button><div class="note">${d.n} teste${d.trend ? ` · ${d.trend > 0 ? '↑ +' + d.trend : '↓ ' + d.trend}%` : ''}</div></div><div class="tr"><i style="width:${Math.max(d.avg, 3)}%;background:${L.c}"></i></div><span class="tag ${L.t}">${d.avg}% · ${L.l}</span></div>`; }).join('')}</div>`
  : '<div class="card empty">Ende nuk ke bërë asnjë test praktik. Hap një lëndë dhe kliko “Testo veten”.</div>'}`;
}
function startQuiz() {
  const c = S.cc[S.view.sid]; if (!c) return;
  const n = +document.getElementById('qn').value;
  const qs = shuffle(c.questions).slice(0, n).map(q => { const idx = shuffle(q.o.map((_, i) => i)); return { q: q.q, o: idx.map(i => q.o[i]), a: idx.indexOf(q.a), e: q.e, k: q.k }; });
  S.quiz = { sid: S.view.sid, qs, i: 0, score: 0, picked: null, wrong: [], t: {} };
  S.view = { name: 'quiz', sid: S.view.sid }; render();
}
function renderQuiz() {
  const Z = S.quiz, s = subj(Z.sid);
  if (Z.i >= Z.qs.length) {
    const p = Math.round(Z.score / Z.qs.length * 100);
    app.innerHTML = `<div class="quiz"><div class="card" style="text-align:center;padding:30px 18px">
      <p class="note">${esc(s?.name)} · rezultati</p><div class="big">${p}%</div><p style="font-size:19px;margin:8px 0">${Z.score} nga ${Z.qs.length} të sakta</p>
      <p class="sub">${p >= 90 ? 'Shkëlqyeshëm — je gati për test!' : p >= 70 ? 'Shumë mirë. Rishiko temat më poshtë.' : p >= 50 ? 'Mirë, por përforco temat e dobëta dhe provo prapë.' : 'Rilexo pjesët kryesore dhe provo sërish — do të dalë më mirë.'}</p>
      <div class="row" style="justify-content:center"><button class="btn p" data-act="again">Provo përsëri</button><button class="btn" data-act="tosub" data-t="kp">Pjesët kryesore</button><button class="btn" data-act="tosub" data-t="pr">Progresi im</button></div></div>
      <h2>Ku je i mirë dhe ku duhet të përforcohesh</h2>${strengthBlock(aggTopics([{ t: Z.t }], S.cc[Z.sid]?.keyPoints))}
      ${Z.wrong.length ? `<h2>Ku gabove</h2>${Z.wrong.map(q => `<div class="card" style="margin-bottom:10px"><h3>${esc(q.q)}</h3><p style="margin:4px 0"><span class="mark">✓ ${esc(q.o[q.a])}</span></p>${q.e ? `<p class="note" style="margin:0">${esc(q.e)}</p>` : ''}</div>`).join('')}` : ''}</div>`;
    return;
  }
  const q = Z.qs[Z.i], done = Z.picked !== null;
  app.innerHTML = `<div class="quiz"><div class="row" style="justify-content:space-between"><button class="back" data-act="tosub" data-t="qz">← Dil nga testi</button><span class="note">${esc(s?.name)} · ${Z.i + 1}/${Z.qs.length}</span></div>
  <div class="bar"><i style="width:${Z.i / Z.qs.length * 100}%"></i></div><p class="q">${esc(q.q)}</p>
  ${q.o.map((o, i) => `<button class="opt ${done && i === q.a ? 'ok' : ''} ${done && i === Z.picked && i !== q.a ? 'bad' : ''}" data-act="pick" data-i="${i}" ${done ? 'disabled' : ''}><b>${'ABCD'[i]}</b><span>${esc(o)}</span></button>`).join('')}
  ${done ? `<div class="expl"><strong>${Z.picked === q.a ? 'E saktë!' : 'Jo saktë.'}</strong> ${esc(q.e || '')}</div><button class="btn p" data-act="next">${Z.i + 1 < Z.qs.length ? 'Pyetja tjetër →' : 'Shiko rezultatin'}</button>` : ''}</div>`;
}
async function saveScore() {
  const Z = S.quiz;
  const { error } = await sb.from('attempts').insert({ subject_id: Z.sid, score: Z.score, total: Z.qs.length, topics: Z.t });
  if (error) return fail(error, 'Rezultati nuk u ruajt');
  (S.scores[Z.sid] = S.scores[Z.sid] || []).push({ s: Z.score, n: Z.qs.length, t: Z.t, at: Date.now() });
}

/* ---------- teacher (admin) ---------- */
async function renderAdminHome(sids) {
  const multi = new Set(sids.map(id => subj(id)?.name)).size < sids.length;
  app.innerHTML = `<h1>Lëndët e mia</h1>${multi ? '<p class="note" style="margin:-2px 0 6px">Kur ke të njëjtën lëndë në disa klasa, mund ta ruash materialin njëherësh në të gjitha.</p>' : ''}<p class="sub">Ngarko ushtrimet për testin, lëre Claude t'i nxjerrë pjesët kryesore dhe pyetjet, kontrolloji dhe publikoji për nxënësit.</p>
  ${GRADES.filter(g => sids.some(id => subj(id)?.grade == g)).map(g => `<h2>Klasa ${g}</h2><div class="grid">${sids.filter(id => subj(id)?.grade == g).map(id => `<button class="card scard" data-act="edit" data-s="${esc(id)}"><span class="nm">${esc(subj(id).name)}</span><span class="meta"><span class="tag">Klasa ${g}</span><span id="am-${esc(id)}">${spin}</span></span></button>`).join('')}</div>`).join('')}`;
  const { data } = await sb.from('contents').select('subject_id,published,test_date,questions').in('subject_id', sids);
  for (const id of sids) {
    const el = document.getElementById('am-' + id); if (!el) continue;
    const d = (data || []).find(x => x.subject_id === id);
    el.innerHTML = d ? `${d.published ? '<span class="tag g">Publikuar</span>' : '<span class="tag">Draft</span>'} <span class="tag">${(d.questions || []).length} pyetje</span> ${d.test_date ? countdown(d.test_date) : ''}` : '<span class="tag">Bosh</span>';
  }
}
function siblings(sid) {
  const cur = subj(sid); if (!cur) return [];
  const pool = S.profile.role === 'super' ? S.subjects.map(s => s.id) : (role().subjects || []);
  return pool.map(subj).filter(s => s && s.name === cur.name && s.id !== sid).sort((a, b) => a.grade - b.grade);
}
async function openEdit(sid) {
  S.view = { name: 'edit', sid, tab: 'mat' }; S.draft = null; S.draftImgs = []; S.dirty = false; S.copyTo = []; render();
  const { data, error } = await sb.from('contents').select('*').eq('subject_id', sid).maybeSingle();
  if (error) return fail(error, 'Materiali nuk u ngarkua');
  S.draft = normalize(data) || { published: false, testDate: '', docName: '', docText: '', notes: '', keyPoints: [], questions: [], count: 15 };
  render();
}
function renderEdit() {
  const sid = S.view.sid, s = subj(sid), D = S.draft, tab = S.view.tab;
  if (!D) { app.innerHTML = '<div class="empty"><span class="spin"></span></div>'; return; }
  app.innerHTML = `<button class="back" data-act="home">← Lëndët e mia</button>
  <h1>${esc(s?.name)} <span class="tag">Klasa ${esc(s?.grade)}</span></h1>
  <p class="sub">${D.published ? '<span class="tag g">Publikuar për nxënësit</span>' : '<span class="tag">Draft — nxënësit nuk e shohin ende</span>'}</p>
  <div class="tabs"><button class="${tab === 'mat' ? 'on' : ''}" data-act="etab" data-t="mat">1. Materiali</button><button class="${tab === 'kp' ? 'on' : ''}" data-act="etab" data-t="kp">2. Pjesët kryesore (${D.keyPoints.length})</button><button class="${tab === 'q' ? 'on' : ''}" data-act="etab" data-t="q">3. Pyetjet (${D.questions.length})</button><button class="${tab === 'res' ? 'on' : ''}" data-act="etab" data-t="res">Rezultatet</button></div>
  ${(() => { const sib = siblings(sid); return sib.length ? `<div class="card sib"><strong>E mban këtë lëndë edhe në klasa të tjera?</strong> <span class="note">Shëno klasat ku do që të shkojë i njëjti material kur kliko “Ruaj” ose “Publiko”. Materiali i tyre zëvendësohet.</span>
    <div class="row" style="margin-top:8px;gap:8px">${sib.map(s => `<label class="chk ${S.copyTo.includes(s.id) ? 'on' : ''}"><input type="checkbox" data-copyto="${esc(s.id)}" ${S.copyTo.includes(s.id) ? 'checked' : ''}>Klasa ${s.grade}</label>`).join('')}</div></div>` : ''; })()}
  <div id="etc"></div>
  <div class="save"><button class="btn p" data-act="save">Ruaj</button>
  <button class="btn ${D.published ? '' : 'h'}" data-act="pub">${D.published ? 'Fshihe nga nxënësit' : 'Publiko për nxënësit'}</button>
  <button class="btn sm" data-act="discard">Hidh ndryshimet</button>
  <span class="note" id="dirty">${S.dirty ? 'Ka ndryshime të paruajtura' : ''}</span></div>`;
  const t = document.getElementById('etc');
  if (tab === 'mat') {
    t.innerHTML = `<div class="cols"><div>
      <label class="l" for="tdate">Data e testit</label><input type="date" id="tdate" data-f="testDate" value="${esc(D.testDate)}">
      <label class="l">Dokumenti me ushtrime</label>
      <div class="drop" id="drop"><p style="margin:0 0 10px">Tërhiqe dokumentin këtu ose</p>
        <label class="btn p" style="display:inline-flex">Zgjidh skedarin<input type="file" id="file" accept=".pdf,.docx,.txt,.md,image/*" multiple hidden></label>
        <p class="note" style="margin:10px 0 0">PDF, Word (.docx), tekst ose foto të ushtrimeve.</p>
        <p class="note" id="fstat" style="margin:6px 0 0">${D.docName ? 'Ngarkuar: ' + esc(D.docName) : ''}${S.draftImgs.length ? ` · ${S.draftImgs.length} foto (përdoren vetëm për gjenerim)` : ''}</p></div>
      <label class="l" for="dtext">Teksti i materialit <span class="note">(mund ta ngjitësh ose ndryshosh këtu)</span></label>
      <textarea id="dtext" data-f="docText" style="min-height:220px" placeholder="Ngjit këtu ushtrimet ose temat e testit…">${esc(D.docText)}</textarea>
    </div><div>
      <label class="l" for="notes">Ideja e profesorit për testin</label>
      <textarea id="notes" data-f="notes" placeholder="p.sh. Fokusohu te ekuacionet kuadratike dhe teorema e Vietës. Pyetjet të jenë si ushtrimet 3–7.">${esc(D.notes)}</textarea>
      <label class="l" for="qcount">Sa pyetje të nxirren?</label>
      <select class="f" id="qcount" data-f="count">${[10, 15, 20, 25, 30].map(n => `<option ${+D.count === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label class="row" style="margin-top:12px;gap:8px;cursor:pointer"><input type="checkbox" id="append" style="width:20px;height:20px"> Shtoji te pyetjet ekzistuese (përndryshe zëvendësohen)</label>
      <div class="card" style="margin-top:16px;background:var(--blue2);border-color:transparent">
        <h3>Nxirr pjesët kryesore dhe pyetjet</h3>
        <p class="note" style="margin:0 0 12px">Claude e lexon materialin dhe idenë tënde, pastaj i shkruan pjesët që duhen mësuar dhe pyetjet me zgjedhje. Ti i kontrollon para publikimit.</p>
        <button class="btn p" data-act="gen" ${S.busy ? 'disabled' : ''}>${S.busy ? spin + ' Po i nxjerr… (deri në 1 minutë)' : '✦ Gjenero me Claude'}</button>
      </div>
      <div class="card" style="margin-top:16px">
        <h3>Pa pagesë: ngjit pyetjet</h3>
        <ol class="note" style="margin:0 0 12px;padding-left:18px">
          <li>Kliko <strong>“Kopjo kërkesën”</strong>. Kopjohet materiali yt bashkë me udhëzimin.</li>
          <li>Hape <strong>claude.ai</strong> (falas), ngjite dhe dërgoje.</li>
          <li>Kopjo përgjigjen e Claude, ngjite më poshtë dhe kliko <strong>“Shto pyetjet”</strong>.</li>
        </ol>
        <div class="row" style="gap:8px;margin-bottom:10px"><button class="btn" data-act="copyprompt">Kopjo kërkesën</button></div>
        <textarea id="imp" style="min-height:140px" placeholder="Ngjit këtu përgjigjen…&#10;&#10;PJESË: Titulli&#10;Shpjegimi&#10;&#10;PYETJE: Pyetja?&#10;A) …&#10;B) …&#10;C) …&#10;D) …&#10;SAKTË: B&#10;SHPJEGIM: …&#10;TEMA: 1"></textarea>
        <div class="row" style="gap:8px;margin-top:10px"><button class="btn p" data-act="import">Shto pyetjet</button><span class="note">Mbaj shënim “Shtoji te pyetjet ekzistuese” që të mos zëvendësohen.</span></div>
      </div></div></div>`;
    bindDrop();
  } else if (tab === 'kp') {
    t.innerHTML = `${D.keyPoints.map((k, i) => `<div class="qe"><div class="qhead"><span>Pjesa ${i + 1}</span><button class="btn sm d" data-act="delkp" data-i="${i}">Fshi</button></div>
      <input type="text" data-kp="${i}" data-k="t" value="${esc(k.t)}" placeholder="Titulli">
      <textarea data-kp="${i}" data-k="x" style="margin-top:8px;min-height:80px" placeholder="Shpjegimi">${esc(k.x)}</textarea></div>`).join('') || '<div class="card empty">Ende nuk ka pjesë kryesore. Gjeneroji te hapi 1 ose shtoji vetë.</div>'}
      <button class="btn" data-act="addkp">+ Shto pjesë kryesore</button>`;
  } else if (tab === 'q') {
    t.innerHTML = `${D.questions.map((q, i) => `<div class="qe"><div class="qhead"><span>Pyetja ${i + 1}</span><button class="btn sm d" data-act="delq" data-i="${i}">Fshi</button></div>
      <textarea data-q="${i}" data-k="q" style="min-height:60px" placeholder="Pyetja">${esc(q.q)}</textarea>
      ${q.o.map((o, j) => `<div class="oi"><input type="radio" name="a${i}" data-q="${i}" data-k="a" value="${j}" ${q.a === j ? 'checked' : ''} aria-label="Përgjigja e saktë ${'ABCD'[j]}"><input type="text" data-q="${i}" data-k="o" data-j="${j}" value="${esc(o)}" placeholder="Opsioni ${'ABCD'[j]}"></div>`).join('')}
      <input type="text" data-q="${i}" data-k="e" value="${esc(q.e)}" placeholder="Shpjegimi pse është e saktë" style="margin-top:8px">
      <label class="note" style="display:block;margin-top:8px">Pjesa kryesore që e teston kjo pyetje <select class="f" data-q="${i}" data-k="k" style="margin-top:4px"><option value="">— pa temë —</option>${D.keyPoints.map(k => `<option value="${esc(k.id)}" ${q.k === k.id ? 'selected' : ''}>${esc(k.t || '(pa titull)')}</option>`).join('')}</select></label></div>`).join('') || '<div class="card empty">Ende nuk ka pyetje.</div>'}
      <p class="note">Rrethi i gjelbër shënon përgjigjen e saktë.</p><button class="btn" data-act="addq">+ Shto pyetje</button>`;
  } else renderResults(t, sid);
}
async function renderResults(t, sid) {
  t.innerHTML = '<div class="empty"><span class="spin"></span></div>';
  const g = subj(sid)?.grade;
  const [st, at] = await Promise.all([
    sb.from('profiles').select('id,first_name,last_name,email').eq('role', 'student').eq('grade', g),
    sb.from('attempts').select('user_id,score,total,topics,created_at').eq('subject_id', sid).order('created_at'),
  ]);
  if (S.view.tab !== 'res') return;
  const by = {};
  for (const a of at.data || []) (by[a.user_id] = by[a.user_id] || []).push({ s: a.score, n: a.total, t: a.topics || {} });
  const rows = (st.data || []).map(p => { const sc = by[p.id] || []; return { p, sc, best: sc.length ? Math.max(...sc.map(pct)) : null, last: sc.length ? pct(sc[sc.length - 1]) : null }; })
    .sort((a, b) => (b.best ?? -1) - (a.best ?? -1));
  const cls = aggTopics(rows.flatMap(r => r.sc.slice(-10)), S.draft?.keyPoints);
  t.innerHTML = rows.length ? `${cls.length ? `<h2 style="margin-top:0">Temat ku klasa ka më shumë nevojë</h2><div class="card" style="margin-bottom:20px">${topicRows(cls, false)}</div><h2>Nxënësit</h2>` : ''}
    <table class="stack"><thead><tr><th>Nxënësi</th><th>Përpjekje</th><th>Më e mira</th><th>E fundit</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(fullName(r.p))}</td><td class="n">${r.sc.length}</td><td class="n">${r.best === null ? '—' : r.best + '%'}</td><td class="n">${r.last === null ? '—' : r.last + '%'}</td></tr>`).join('')}</tbody></table>`
    : `<div class="card empty">Ende nuk ka nxënës të regjistruar në klasën ${esc(g)}.</div>`;
}
function bindDrop() {
  const d = document.getElementById('drop'), f = document.getElementById('file');
  f.addEventListener('change', () => handleFiles([...f.files]));
  d.addEventListener('dragover', e => { e.preventDefault(); d.classList.add('on'); });
  d.addEventListener('dragleave', () => d.classList.remove('on'));
  d.addEventListener('drop', e => { e.preventDefault(); d.classList.remove('on'); handleFiles([...e.dataTransfer.files]); });
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Libraria nuk u ngarkua')); document.head.appendChild(s); }); }
async function extract(file) {
  const n = file.name.toLowerCase();
  if (n.endsWith('.txt') || n.endsWith('.md')) return await file.text();
  if (n.endsWith('.docx')) { await loadScript(MAMMOTH); return (await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value; }
  if (n.endsWith('.pdf')) {
    await loadScript(PDFJS); const L = window.pdfjsLib; L.GlobalWorkerOptions.workerSrc = PDFW;
    const pdf = await L.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; let out = '';
    for (let i = 1; i <= pdf.numPages; i++) { const p = await pdf.getPage(i); const c = await p.getTextContent(); out += c.items.map(it => it.str).join(' ') + '\n\n'; }
    return out;
  }
  throw new Error('Ky format nuk mbështetet: ' + file.name);
}
async function handleFiles(files) {
  const st = document.getElementById('fstat'), texts = [], names = [];
  for (const f of files) {
    try {
      if (f.type.startsWith('image/')) { S.draftImgs.push(f); names.push(f.name); continue; }
      st.innerHTML = spin + ' Po lexohet ' + esc(f.name) + '…';
      const t = (await extract(f)).trim();
      if (!t) toast(f.name + ': nuk u gjet tekst (mund të jetë i skanuar — ngarkoje si foto).'); else { texts.push(t); names.push(f.name); }
    } catch (e) { toast(e.message || 'Gabim gjatë leximit'); }
  }
  const D = S.draft;
  if (texts.length) D.docText = ((D.docText ? D.docText + '\n\n' : '') + texts.join('\n\n')).slice(0, 80000);
  if (names.length) D.docName = [D.docName, ...names].filter(Boolean).join(', ').slice(0, 300);
  markDirty(); render();
}
function imgToB64(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const m = 1600, sc = Math.min(1, m / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res({ media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] }); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Fotoja nuk u lexua: ' + file.name)); };
    img.src = url;
  });
}
function markDirty() { S.dirty = true; const el = document.getElementById('dirty'); if (el) el.textContent = 'Ka ndryshime të paruajtura'; }
app.addEventListener('input', e => {
  const el = e.target, D = S.draft; if (!D || S.view.name !== 'edit') return;
  if (el.dataset.f) { D[el.dataset.f] = el.dataset.f === 'count' ? +el.value : el.value; markDirty(); }
  else if (el.dataset.kp) { D.keyPoints[+el.dataset.kp][el.dataset.k] = el.value; markDirty(); }
  else if (el.dataset.q) { const q = D.questions[+el.dataset.q], k = el.dataset.k; if (k === 'o') q.o[+el.dataset.j] = el.value; else if (k === 'a') q.a = +el.value; else q[k] = el.value; markDirty(); }
});
async function saveDraft(toggle) {
  const D = S.draft; const next = toggle ? !D.published : D.published;
  if (next) {
    const bad = D.questions.findIndex(q => !q.q.trim() || q.o.some(o => !o.trim()));
    if (bad >= 0) { toast(`Plotëso pyetjen ${bad + 1} (pyetja dhe të gjitha opsionet) para publikimit.`); S.view.tab = 'q'; render(); return; }
  }
  const row = { subject_id: S.view.sid, published: next, test_date: D.testDate || null, doc_name: D.docName, doc_text: D.docText.slice(0, 80000), notes: D.notes,
    key_points: D.keyPoints, questions: D.questions, updated_at: new Date().toISOString(), updated_by: S.session.user.id };
  const targets = [S.view.sid, ...S.copyTo.filter(id => siblings(S.view.sid).some(s => s.id === id))];
  const { error } = await sb.from('contents').upsert(targets.map(id => ({ ...row, subject_id: id })), { onConflict: 'subject_id' });
  if (error) return fail(error, 'Nuk u ruajt');
  D.published = next; S.dirty = false; S.cc = {};
  const where = targets.length > 1 ? ` në klasat ${targets.map(id => subj(id).grade).sort().join(', ')}` : '';
  toast((toggle ? (next ? 'U publikua për nxënësit' : 'U fsheh nga nxënësit') : 'U ruajt') + where + '.'); render();
}
async function generate() {
  const D = S.draft;
  if (!D.docText.trim() && !D.notes.trim() && !S.draftImgs.length) { toast('Ngarko një dokument ose shkruaj idenë tënde fillimisht.'); return; }
  const append = document.getElementById('append')?.checked;
  S.busy = true; render();
  try {
    const images = await Promise.all(S.draftImgs.slice(0, 6).map(imgToB64));
    const { data, error } = await sb.functions.invoke('generate', { body: { subject_id: S.view.sid, text: D.docText, notes: D.notes, count: +D.count || 15, existing: append ? D.questions.map(q => q.q) : [], images } });
    if (error) { let m = error.message; try { const b = await error.context.json(); if (b && b.error) m = b.error; } catch {} throw new Error(m); }
    if (data && data.error) throw new Error(data.error);
    const rawKp = Array.isArray(data?.keyPoints) ? data.keyPoints : [];
    const kp = rawKp.map(k => k && k.t ? { id: uidGen(), t: String(k.t), x: String(k.x || '') } : null);
    const qs = (Array.isArray(data?.questions) ? data.questions : []).filter(q => q && q.q && Array.isArray(q.o) && q.o.length >= 2).map(q => {
      const o = q.o.slice(0, 4).map(String); while (o.length < 4) o.push('');
      return { q: String(q.q), o, a: Number.isInteger(q.a) && q.a >= 0 && q.a < 4 ? q.a : 0, e: String(q.e || ''), k: Number.isInteger(q.k) && kp[q.k] ? kp[q.k].id : '' };
    });
    if (!qs.length) throw new Error('Claude nuk ktheu pyetje. Provo përsëri.');
    const kpF = kp.filter(Boolean);
    D.questions = append ? [...D.questions, ...qs] : qs;
    D.keyPoints = append && D.keyPoints.length ? [...D.keyPoints, ...kpF] : kpF;
    S.busy = false; markDirty(); S.view.tab = 'q'; render();
    toast(`U krijuan ${qs.length} pyetje dhe ${kpF.length} pjesë kryesore. Kontrolloji dhe kliko “Ruaj”.`);
  } catch (e) { S.busy = false; render(); const m = String(e.message || e);
    toast(/ANTHROPIC_API_KEY/.test(m) ? 'Gjenerimi automatik nuk është aktiv ende. Përdor “Pa pagesë: ngjit pyetjet” më poshtë.' : 'Gjenerimi dështoi: ' + m); }
}
function importPrompt(D) {
  const n = +D.count || 15;
  return `Je profesor në gjimnaz në Kosovë. Nga materiali më poshtë, shkruaj në shqip ${n} pyetje me 4 alternativa për një test praktik, dhe 4 deri në 8 pjesë kryesore që nxënësi duhet t'i mësojë.

Përgjigju VETËM në këtë format, pa tekst tjetër:

PJESË: <titulli i shkurtër>
<shpjegimi në 2-4 fjali>

(përsërite për çdo pjesë)

PYETJE: <pyetja>
A) <alternativa>
B) <alternativa>
C) <alternativa>
D) <alternativa>
SAKTË: <A, B, C ose D>
SHPJEGIM: <pse është e saktë, 1 fjali>
TEMA: <numri i PJESËS që teston, p.sh. 2>

(përsërite për çdo pyetje; ndryshoje vendin e përgjigjes së saktë)
${D.notes.trim() ? `
Ideja e profesorit: ${D.notes.trim()}
` : ''}
MATERIALI:
${(D.docText || '').slice(0, 60000)}`;
}
function parseImport(raw) {
  let txt = String(raw || '').replace(/\r/g, '').trim();
  const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/); if (fence) txt = fence[1].trim();
  const kp = [], qs = [];
  if (/^[\[{]/.test(txt)) {
    try { const j = JSON.parse(txt); const K = Array.isArray(j) ? [] : (j.keyPoints || j.key_points || []); const Q = Array.isArray(j) ? j : (j.questions || []);
      for (const k of K) if (k && k.t) kp.push({ id: uidGen(), t: String(k.t), x: String(k.x || '') });
      for (const q of Q) if (q && q.q && Array.isArray(q.o)) { const o = q.o.slice(0, 4).map(String); while (o.length < 4) o.push('');
        qs.push({ q: String(q.q), o, a: Number.isInteger(q.a) && q.a >= 0 && q.a < 4 ? q.a : 0, e: String(q.e || ''), k: Number.isInteger(q.k) && kp[q.k] ? kp[q.k].id : '' }); }
      return { kp, qs };
    } catch {}
  }
  const lines = txt.split('\n'); let cur = null, curK = null; const tema = [];
  const strip = l => l.replace(/^[\s*#>_-]+|[*_]+$/g, '').trim();
  const flushQ = () => { if (cur && cur.q && cur.o.filter(Boolean).length >= 2) { qs.push(cur); tema.push(cur._t); } cur = null; };
  for (const raw of lines) {
    const l = strip(raw); if (!l) { continue; }
    let m;
    if ((m = l.match(/^(?:\d+[.)]\s*)?PJES[ËE](?:\s*\d+)?\s*[:.-]\s*(.+)$/i))) { flushQ(); curK = { id: uidGen(), t: m[1].trim(), x: '' }; kp.push(curK); continue; }
    if ((m = l.match(/^(?:\d+[.)]\s*)?PYETJE(?:\s*\d+)?\s*[:.-]\s*(.+)$/i))) { flushQ(); curK = null; cur = { q: m[1].trim(), o: ['', '', '', ''], a: 0, e: '', k: '', _t: '' }; continue; }
    if (cur && (m = l.match(/^([A-Da-d])\s*[).:-]\s*(.+)$/))) { cur.o['ABCD'.indexOf(m[1].toUpperCase())] = m[2].trim(); continue; }
    if (cur && (m = l.match(/^(?:SAKT[ËE]|P[ËE]RGJIGJ[EA](?:\s+e\s+sakt[ëe])?)\s*[:.-]\s*\(?([A-Da-d])\b/i))) { cur.a = 'ABCD'.indexOf(m[1].toUpperCase()); continue; }
    if (cur && (m = l.match(/^SHPJEGIM\w*\s*[:.-]\s*(.+)$/i))) { cur.e = m[1].trim(); continue; }
    if (cur && (m = l.match(/^TEM[AË]\s*[:.-]\s*(.+)$/i))) { cur._t = m[1].trim(); continue; }
    if (cur && !cur.o.some(Boolean)) { cur.q += ' ' + l; continue; }
    if (curK) { curK.x = (curK.x ? curK.x + ' ' : '') + l; }
  }
  flushQ();
  qs.forEach((q, i) => { const t = tema[i] || ''; const n = parseInt(t, 10);
    const hit = Number.isInteger(n) && kp[n - 1] ? kp[n - 1] : kp.find(k => t && k.t.toLowerCase() === t.toLowerCase());
    q.k = hit ? hit.id : ''; delete q._t; });
  return { kp, qs };
}

/* ---------- super admin ---------- */
async function activateTeacher(u, sids) {
  const x = (S.teachers || []).find(t => t.id === u); if (!x) return;
  const left = (x.requested || []).filter(r => !sids.includes(r));
  const patch = {}; if (x.status === 'pending') patch.status = 'active'; if (left.length !== (x.requested || []).length) patch.requested = left;
  if (!Object.keys(patch).length) return;
  const { error } = await sb.from('profiles').update(patch).eq('id', u); if (!error) Object.assign(x, patch);
}
async function reloadAdmins() { const { data } = await sb.from('subject_admins').select('*'); S.admins = data || []; }
async function renderSuper() {
  const tab = S.tab.super || 'subj';
  app.innerHTML = `<h1>Paneli i <span class="mark">super adminit</span></h1>
  <p class="sub">Menaxho lëndët e klasave 10, 11 dhe 12, shto profesorët për secilën lëndë dhe klasë, dhe shiko nxënësit. Përdor “Testo si” lart për ta parë faqen si profesor ose nxënës.</p>
  <div class="tabs">${[['subj','Lëndët'],['adm','Profesorët'],['stu','Nxënësit'],['set','Shkolla']].map(([k,l]) => `<button class="${tab === k ? 'on' : ''}" data-act="stab" data-t="${k}">${l}</button>`).join('')}</div><div id="stc"></div>`;
  const t = document.getElementById('stc');
  if (tab === 'subj') {
    t.innerHTML = `<div class="cols">${GRADES.map(g => `<div class="card"><h3>Klasa ${g}</h3><div class="list" style="margin:10px 0">${subjects(g).map(s => `<div class="li"><input type="text" value="${esc(s.name)}" data-ren="${esc(s.id)}" aria-label="Emri i lëndës" style="flex:1;min-height:40px"><button class="btn sm d" data-act="delsub" data-s="${esc(s.id)}">Fshi</button></div>`).join('') || '<p class="note">Asnjë lëndë.</p>'}</div>
      <div class="row"><input type="text" id="new-${g}" placeholder="Lëndë e re" style="flex:1"><button class="btn sm p" data-act="addsub" data-g="${g}">Shto</button></div></div>`).join('')}</div>`;
  } else if (tab === 'adm') {
    t.innerHTML = '<div class="empty"><span class="spin"></span></div>';
    await reloadAdmins();
    const { data } = await sb.from('profiles').select('id,first_name,last_name,email,status,requested').eq('role', 'teacher').order('last_name');
    if ((S.tab.super || 'subj') !== 'adm') return;
    const teachers = data || []; S.teachers = teachers;
    const { data: invs } = await sb.from('teacher_invites').select('*').order('created_at');
    if ((S.tab.super || 'subj') !== 'adm') return;
    S.invites = invs || [];
    const tname = id => { const x = teachers.find(t => t.id === id); return x ? fullName(x) : 'Profesor'; };
    t.innerHTML = `<div class="card acc" style="--c:var(--red)"><h2 style="margin-top:0">Shto profesor</h2>
      <p class="note" style="margin:0 0 6px">Shkruaj emrin dhe emailin e profesorit, shëno lëndët dhe klasat që i mban, pastaj kliko “Shto profesorin”. Profesori hyn te “Kyçu” me këtë email dhe i vjen kodi. Askush tjetër nuk mund të bëhet profesor vetë.</p>
      <div class="two"><div><label class="l" for="tfirst">Emri</label><input type="text" id="tfirst" placeholder="p.sh. Blerim"></div><div><label class="l" for="tlast">Mbiemri</label><input type="text" id="tlast" placeholder="p.sh. Gashi"></div></div>
      <label class="l" for="temail">Email</label><input type="email" id="temail" inputmode="email" placeholder="p.sh. blerim.gashi@shkolla.com">
      <label class="l">Lëndët dhe klasat</label>${subjectMatrix(S.newT, 'data-newt', 'new')}
      <p class="err" id="terr" role="alert"></p>
      <div class="row" style="margin-top:12px"><button class="btn h" data-act="addteacher">Shto profesorin</button></div></div>
    ${S.invites.length ? `<h2>Të shtuar, ende pa u kyçur (${S.invites.length})</h2><p class="note">Kur këta kyçen për herë të parë me emailin e tyre, marrin automatikisht lëndët e shënuara.</p>
      ${S.invites.map(x => `<details class="card tcard" data-tid="i:${esc(x.email)}" ${S.openT === 'i:' + x.email ? 'open' : ''}><summary><span><strong>${esc(fullName(x))}</strong> <span class="note" style="overflow-wrap:anywhere">${esc(x.email)}</span></span><span class="row" style="gap:6px"><span class="tag y">Pa u kyçur</span><span class="tag">${(x.subjects || []).filter(subj).length} lëndë</span></span></summary>
        <div style="margin-top:12px">${subjectMatrix(x.subjects || [], 'data-iassign', 'i:' + x.email)}</div>
        <div class="row" style="margin-top:10px"><button class="btn sm d" data-act="delinvite" data-e="${esc(x.email)}">Hiqe</button></div></details>`).join('')}` : ''}
    <h2>Profesorët aktivë</h2><p class="note">Hape profesorin dhe shëno lëndët dhe klasat që i mban. Një profesor mund ta ketë të njëjtën lëndë në klasat 10, 11 dhe 12. Ndryshimet ruhen menjëherë.</p>
    ${teachers.length ? teachers.map(x => { const mine = S.admins.filter(a => a.user_id === x.id).map(a => a.subject_id); return `<details class="card tcard" data-tid="${esc(x.id)}" ${S.openT === x.id ? 'open' : ''}><summary><span><strong>${esc(fullName(x))}</strong> <span class="note" style="overflow-wrap:anywhere">${esc(x.email)}</span></span><span class="row" style="gap:6px">${x.status === 'pending' ? '<span class="tag y">Në pritje</span>' : ''}${x.status === 'blocked' ? '<span class="tag r">I bllokuar</span>' : ''}<span class="tag" id="tc-${esc(x.id)}">${mine.length} lëndë</span></span></summary>
      <div style="margin-top:12px">${subjectMatrix(mine, 'data-tassign', 't:' + x.id)}</div>
      <div class="row" style="margin-top:10px"><button class="btn sm ${x.status === 'blocked' ? '' : 'd'}" data-act="block" data-u="${esc(x.id)}" data-v="${x.status === 'blocked' ? 'active' : 'blocked'}">${x.status === 'blocked' ? 'Zhblloko' : 'Blloko profesorin'}</button></div></details>`; }).join('') : '<div class="card empty">Ende asnjë profesor aktiv. Shtoje te forma më lart.</div>'}
    ${(() => { const free = S.subjects.filter(s => !S.admins.some(a => a.subject_id === s.id)); return free.length ? `<h2>Lëndë pa profesor (${free.length})</h2><div class="row" style="gap:6px">${free.map(s => `<span class="tag">Kl. ${s.grade} · ${esc(s.name)}</span>`).join('')}</div>` : '<p class="note" style="margin-top:16px">Të gjitha lëndët kanë profesor.</p>'; })()}`;
  } else if (tab === 'stu') {
    t.innerHTML = '<div class="empty"><span class="spin"></span></div>';
    const { data } = await sb.from('profiles').select('id,first_name,last_name,email,grade,status,created_at').eq('role', 'student').order('grade').order('last_name');
    if (S.tab.super !== 'stu') return;
    const rows = data || [];
    t.innerHTML = rows.length ? `<p class="note">${rows.length} nxënës të regjistruar me email të verifikuar.</p><table class="stack"><thead><tr><th>Nxënësi</th><th>Email</th><th>Klasa</th><th>Statusi</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(fullName(r))}</td><td><span style="overflow-wrap:anywhere">${esc(r.email)}</span></td><td><select class="f" data-chg="${esc(r.id)}" style="min-height:38px;padding:4px 8px">${GRADES.map(g => `<option ${r.grade == g ? 'selected' : ''}>${g}</option>`).join('')}</select></td><td><button class="btn sm ${r.status === 'blocked' ? '' : 'd'}" data-act="block" data-u="${esc(r.id)}" data-v="${r.status === 'blocked' ? 'active' : 'blocked'}">${r.status === 'blocked' ? 'Zhblloko' : 'Blloko'}</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="card empty">Ende nuk është regjistruar asnjë nxënës.</div>';
  } else {
    t.innerHTML = `<div class="card" style="max-width:560px"><label class="l" for="sname">Emri i shkollës (shfaqet lart dhe në faqen e hyrjes)</label><input type="text" id="sname" value="${esc(S.school)}" placeholder="p.sh. Gjimnazi “Sami Frashëri”"><div class="row" style="margin-top:12px"><button class="btn p" data-act="savename">Ruaj</button></div></div>`;
  }
}

/* ---------- change events ---------- */
app.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.treq) { const id = el.dataset.treq, A = S.auth; A.req = el.checked ? [...new Set([...A.req, id])] : A.req.filter(x => x !== id); el.closest('.chk,.mxc').classList.toggle('on', el.checked); return; }
  if (el.dataset.newt) { const id = el.dataset.newt; S.newT = el.checked ? [...new Set([...S.newT, id])] : S.newT.filter(x => x !== id); el.closest('.mxc').classList.toggle('on', el.checked); return; }
  if (el.dataset.iassign) {
    const sid = el.dataset.iassign, em = el.dataset.ctx.slice(2), x = S.invites.find(i => i.email === em); if (!x) return;
    const next = el.checked ? [...new Set([...(x.subjects || []), sid])] : (x.subjects || []).filter(s => s !== sid);
    const { error } = await sb.from('teacher_invites').update({ subjects: next }).eq('email', em);
    if (error) { el.checked = !el.checked; return fail(error, 'Nuk u ruajt'); }
    x.subjects = next; el.closest('.mxc').classList.toggle('on', el.checked); toast('U ruajt.'); return;
  }
  if (el.dataset.tassign) {
    const sid = el.dataset.tassign, u = el.dataset.ctx.slice(2); el.disabled = true;
    const r = el.checked ? await sb.from('subject_admins').insert({ subject_id: sid, user_id: u }) : await sb.from('subject_admins').delete().eq('subject_id', sid).eq('user_id', u);
    el.disabled = false;
    if (r.error && r.error.code !== '23505') { el.checked = !el.checked; return fail(r.error, 'Nuk u ruajt'); }
    if (el.checked) { S.admins.push({ subject_id: sid, user_id: u }); await activateTeacher(u, [sid]); } else S.admins = S.admins.filter(a => !(a.subject_id === sid && a.user_id === u));
    el.closest('.mxc').classList.toggle('on', el.checked);
    const c = document.getElementById('tc-' + u); if (c) c.textContent = S.admins.filter(a => a.user_id === u).length + ' lëndë';
    toast(el.checked ? `U caktua: ${subj(sid).name} (klasa ${subj(sid).grade})` : 'U hoq.'); return;
  }
  if (el.dataset.copyto) { const id = el.dataset.copyto; S.copyTo = el.checked ? [...new Set([...S.copyTo, id])] : S.copyTo.filter(x => x !== id); el.closest('.chk').classList.toggle('on', el.checked); return; }
  if (el.matches('input[type=radio][data-q],input[type=date][data-f],select[data-f],select[data-q]')) el.dispatchEvent(new Event('input', { bubbles: true }));
  if (el.dataset.ren) {
    const name = el.value.trim(); if (!name) return;
    const { error } = await sb.from('subjects').update({ name: name.slice(0, 60) }).eq('id', el.dataset.ren);
    if (error) return fail(error, 'Emri nuk u ndryshua');
    await loadPublic(); toast('Emri u ndryshua.');
  }
  if (el.dataset.chg) { const { error } = await sb.from('profiles').update({ grade: +el.value }).eq('id', el.dataset.chg); error ? fail(error, 'Klasa nuk u ndryshua') : toast('Klasa u ndryshua.'); }
  if (el.dataset.assign && el.value) {
    const { error } = await sb.from('subject_admins').insert({ subject_id: el.dataset.assign, user_id: el.value });
    if (error) return fail(error, 'Nuk u caktua');
    await sb.from('profiles').update({ status: 'active' }).eq('id', el.value).eq('status', 'pending');
    toast('Profesori u caktua.'); render();
  }
});

/* ---------- clicks ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, D = S.draft, A = S.auth;
  switch (a) {
    case 'atab': A.tab = b.dataset.t; A.step = 'form'; renderAuth(); break;
    case 'urole': A.role = b.dataset.t; renderAuth(); break;
    case 'grade': A.grade = +b.dataset.g; document.querySelectorAll('.gradepick button').forEach(x => x.classList.toggle('on', x === b)); break;
    case 'sendin': sendCode('in'); break;
    case 'sendup': sendCode('up'); break;
    case 'resend': sendCode(A.mode); break;
    case 'changeemail': A.step = 'form'; renderAuth(); break;
    case 'verify': verifyCode(); break;
    case 'reload': afterLogin(); break;
    case 'home': if (S.view.name === 'edit' && S.dirty) { toast('Ke ndryshime të paruajtura — kliko “Ruaj” ose “Hidh ndryshimet”.'); return; } S.view = { name: 'home' }; S.draft = null; render(); break;
    case 'discard': S.dirty = false; S.draft = null; S.view = { name: 'home' }; render(); break;
    case 'open': S.view = { name: 'subject', sid: b.dataset.s }; render(); window.scrollTo({ top: 0 }); break;
    case 'progress': S.view = { name: 'progress' }; render(); window.scrollTo({ top: 0 }); break;
    case 'tab': S.tab[S.view.sid] = b.dataset.t; render(); break;
    case 'startquiz': startQuiz(); break;
    case 'pick': { const Z = S.quiz; if (Z.picked !== null) return; Z.picked = +b.dataset.i; const q = Z.qs[Z.i];
      if (q.k) { Z.t[q.k] = Z.t[q.k] || [0, 0]; Z.t[q.k][1]++; if (Z.picked === q.a) Z.t[q.k][0]++; }
      if (Z.picked === q.a) Z.score++; else Z.wrong.push(q); renderQuiz(); break; }
    case 'next': { const Z = S.quiz; Z.i++; Z.picked = null; if (Z.i >= Z.qs.length) await saveScore(); renderQuiz(); window.scrollTo({ top: 0 }); break; }
    case 'again': S.view = { name: 'subject', sid: S.quiz.sid }; S.tab[S.quiz.sid] = 'qz'; render(); break;
    case 'tosub': S.view = { name: 'subject', sid: S.quiz.sid }; S.tab[S.quiz.sid] = b.dataset.t; render(); break;
    case 'edit': openEdit(b.dataset.s); break;
    case 'etab': S.view.tab = b.dataset.t; render(); break;
    case 'gen': generate(); break;
    case 'copyprompt': { if (!D.docText.trim() && !D.notes.trim()) { toast('Ngarko dokumentin ose shkruaj materialin fillimisht.'); return; }
      const t = importPrompt(D); try { await navigator.clipboard.writeText(t); toast('U kopjua. Hape claude.ai, ngjite dhe dërgoje.'); }
      catch { const ta = document.getElementById('imp'); ta.value = t; ta.select(); toast('Kërkesa u vendos në kuti. Kopjoje me Ctrl+C, pastaj fshije kutinë.'); } break; }
    case 'import': { const ta = document.getElementById('imp'); const { kp, qs } = parseImport(ta?.value);
      if (!qs.length && !kp.length) { toast('Nuk gjeta pyetje. Kontrollo që teksti të ketë “PYETJE:”, “A)”, “B)” dhe “SAKTË:”.'); return; }
      const append = document.getElementById('append')?.checked;
      D.questions = append ? [...D.questions, ...qs] : (qs.length ? qs : D.questions);
      D.keyPoints = append ? [...D.keyPoints, ...kp] : (kp.length ? kp : D.keyPoints);
      markDirty(); S.view.tab = 'q'; render(); toast(`U shtuan ${qs.length} pyetje dhe ${kp.length} pjesë kryesore. Kontrolloji dhe kliko “Ruaj”.`); break; }
    case 'save': saveDraft(false); break;
    case 'pub': saveDraft(true); break;
    case 'addkp': D.keyPoints.push({ id: uidGen(), t: '', x: '' }); markDirty(); render(); break;
    case 'delkp': D.keyPoints.splice(+b.dataset.i, 1); markDirty(); render(); break;
    case 'addq': D.questions.push({ q: '', o: ['', '', '', ''], a: 0, e: '', k: '' }); markDirty(); render(); break;
    case 'delq': D.questions.splice(+b.dataset.i, 1); markDirty(); render(); break;
    case 'stab': S.tab.super = b.dataset.t; render(); break;
    case 'addsub': { const g = +b.dataset.g, name = document.getElementById('new-' + g).value.trim(); if (!name) return;
      const { error } = await sb.from('subjects').insert({ name: name.slice(0, 60), grade: g }); if (error) return fail(error, 'Lënda nuk u shtua');
      await loadPublic(); render(); break; }
    case 'delsub': { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Konfirmo'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Fshi'; }, 3000); return; }
      const { error } = await sb.from('subjects').delete().eq('id', b.dataset.s); if (error) return fail(error, 'Lënda nuk u fshi');
      await loadPublic(); render(); break; }
    case 'approve': case 'reject': {
      b.disabled = true; const u = b.dataset.u, sid = b.dataset.s;
      if (a === 'approve') { const { error } = await sb.from('subject_admins').insert({ subject_id: sid, user_id: u }); if (error && error.code !== '23505') { b.disabled = false; return fail(error, 'Nuk u miratua'); } }
      const x = (S.teachers || []).find(t => t.id === u); const reqLeft = (x?.requested || []).filter(r => r !== sid);
      const patch = { requested: reqLeft }; if (a === 'approve') patch.status = 'active';
      const { error } = await sb.from('profiles').update(patch).eq('id', u); if (error) return fail(error, 'Nuk u ruajt');
      toast(a === 'approve' ? 'U miratua.' : 'U refuzua.'); render(); break; }
    case 'mxrow': {
      const ids = S.subjects.filter(s => s.name === b.dataset.n).map(s => s.id), ctx = b.dataset.ctx;
      if (ctx === 'new') { const all = ids.every(i => S.newT.includes(i)); S.newT = all ? S.newT.filter(i => !ids.includes(i)) : [...new Set([...S.newT, ...ids])];
        document.querySelectorAll('[data-newt]').forEach(c => { c.checked = S.newT.includes(c.dataset.newt); c.closest('.mxc').classList.toggle('on', c.checked); }); break; }
      if (ctx.startsWith('i:')) { const em = ctx.slice(2), x = S.invites.find(i => i.email === em); if (!x) break; const have = x.subjects || [], all = ids.every(i => have.includes(i));
        const next = all ? have.filter(i => !ids.includes(i)) : [...new Set([...have, ...ids])]; S.openT = ctx;
        const { error } = await sb.from('teacher_invites').update({ subjects: next }).eq('email', em); if (error) return fail(error, 'Nuk u ruajt');
        render(); break; }
      if (ctx === 'reg') { const all = ids.every(i => S.auth.req.includes(i)); S.auth.req = all ? S.auth.req.filter(i => !ids.includes(i)) : [...new Set([...S.auth.req, ...ids])];
        document.querySelectorAll('[data-treq]').forEach(c => { c.checked = S.auth.req.includes(c.dataset.treq); c.closest('.mxc').classList.toggle('on', c.checked); }); }
      else if (ctx.startsWith('t:')) { const u = ctx.slice(2), have = S.admins.filter(a => a.user_id === u).map(a => a.subject_id), all = ids.every(i => have.includes(i));
        b.disabled = true; S.openT = u;
        const r = all ? await sb.from('subject_admins').delete().eq('user_id', u).in('subject_id', ids) : await sb.from('subject_admins').upsert(ids.filter(i => !have.includes(i)).map(i => ({ subject_id: i, user_id: u })), { onConflict: 'subject_id,user_id', ignoreDuplicates: true });
        if (r.error) { b.disabled = false; return fail(r.error, 'Nuk u ruajt'); }
        if (!all) await activateTeacher(u, ids);
        await reloadAdmins(); toast(all ? 'U hoq nga të gjitha klasat.' : `U caktua në të gjitha klasat: ${b.dataset.n}`); render(); }
      break; }
    case 'approveall': { const u = b.dataset.u, x = (S.teachers || []).find(t => t.id === u), ids = (x?.requested || []).filter(subj); b.disabled = true;
      const r = await sb.from('subject_admins').upsert(ids.map(i => ({ subject_id: i, user_id: u })), { onConflict: 'subject_id,user_id', ignoreDuplicates: true });
      if (r.error) { b.disabled = false; return fail(r.error, 'Nuk u miratua'); }
      const { error } = await sb.from('profiles').update({ status: 'active', requested: [] }).eq('id', u); if (error) return fail(error, 'Nuk u ruajt');
      S.openT = u; toast(`U miratuan ${ids.length} lëndë.`); render(); break; }
    case 'addteacher': {
      const first = document.getElementById('tfirst').value.trim(), last = document.getElementById('tlast').value.trim(), email = document.getElementById('temail').value.trim().toLowerCase();
      const err = m => { document.getElementById('terr').textContent = m; };
      if (!first || !last) return err('Shkruaj emrin dhe mbiemrin.');
      if (!emailOk(email)) return err('Shkruaj një email të saktë.');
      if (!S.newT.length) return err('Shëno të paktën një lëndë.');
      b.disabled = true;
      const { data: p } = await sb.from('profiles').select('id,role').eq('email', email).maybeSingle();
      if (p && p.role === 'super') { b.disabled = false; return err('Ky email është i super adminit.'); }
      if (p) {
        // ekziston (p.sh. ishte regjistruar si nxënës): bëhet profesor menjëherë
        let r = await sb.from('profiles').update({ role: 'teacher', status: 'active', grade: null, first_name: first.slice(0, 40), last_name: last.slice(0, 40), requested: [] }).eq('id', p.id);
        if (!r.error) r = await sb.from('subject_admins').upsert(S.newT.map(s => ({ subject_id: s, user_id: p.id })), { onConflict: 'subject_id,user_id', ignoreDuplicates: true });
        if (r.error) { b.disabled = false; return fail(r.error, 'Profesori nuk u shtua'); }
        S.openT = p.id; toast(`${first} ${last} u bë profesor (llogaria ekzistonte).`);
      } else {
        const { error } = await sb.from('teacher_invites').upsert({ email, first_name: first.slice(0, 40), last_name: last.slice(0, 40), subjects: S.newT.slice() }, { onConflict: 'email' });
        if (error) { b.disabled = false; return fail(error, 'Profesori nuk u shtua'); }
        S.openT = 'i:' + email; toast(`U shtua ${first} ${last}. Tani mund të kyçet me ${email}.`);
      }
      S.newT = []; render(); break; }
    case 'delinvite': { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Konfirmo'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Hiqe'; }, 3000); return; }
      const { error } = await sb.from('teacher_invites').delete().eq('email', b.dataset.e); if (error) return fail(error, 'Nuk u hoq'); render(); break; }
    case 'unadm': { const { error } = await sb.from('subject_admins').delete().eq('subject_id', b.dataset.s).eq('user_id', b.dataset.u); if (error) return fail(error, 'Nuk u hoq'); render(); break; }
    case 'block': { const { error } = await sb.from('profiles').update({ status: b.dataset.v }).eq('id', b.dataset.u); if (error) return fail(error, 'Nuk u ndryshua'); render(); break; }
    case 'savename': { const v = document.getElementById('sname').value.trim().slice(0, 80) || 'BGT Gati';
      const { error } = await sb.from('settings').update({ school: v }).eq('id', 1); if (error) return fail(error, 'Nuk u ruajt');
      S.school = v; renderHeader(); toast('U ruajt.'); break; }
  }
});
document.addEventListener('toggle', e => { const d = e.target; if (d.matches && d.matches('details.tcard')) { if (d.open) S.openT = d.dataset.tid; else if (S.openT === d.dataset.tid) S.openT = null; } }, true);
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || S.session) return;
  if (e.target.id === 'otp') verifyCode();
  else if (e.target.id === 'remail' && S.auth.tab === 'in') sendCode('in');
});

/* ---------- install as app ---------- */
let installEvt = null;
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(e => console.warn('sw', e));
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; document.getElementById('install').hidden = false; });
window.addEventListener('appinstalled', () => { document.getElementById('install').hidden = true; toast('App-i u instalua. E gjen në desktop dhe në menynë Start.'); });
document.getElementById('install').addEventListener('click', async () => {
  if (!installEvt) return; installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null;
  if (r.outcome !== 'accepted') document.getElementById('install').hidden = false; else document.getElementById('install').hidden = true;
});

/* ---------- start ---------- */
(async () => {
  try { await loadPublic(); } catch (e) { console.error(e); }
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('error_description')) { setTimeout(() => toast('Linku nuk vlen më: ' + hp.get('error_description').replace(/\+/g, ' ') + '. Kërko një kod të ri.'), 300); history.replaceState(null, '', location.pathname); }
  const { data: { session } } = await sb.auth.getSession();
  S.session = session;
  sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'SIGNED_OUT') { S.session = null; S.profile = null; render(); }
    else if (ev === 'SIGNED_IN' && s && !S.session && !S.verifying) { S.session = s; afterLogin(); }
    else if (ev === 'TOKEN_REFRESHED' && s) S.session = s;
  });
  if (location.hash.includes('access_token')) history.replaceState(null, '', location.pathname);
  if (session) { S.justJoined = !!(session.user && session.user.created_at && Date.now() - Date.parse(session.user.created_at) < 15 * 60e3 && S.justJoined !== false); await afterLogin(); } else render();
})();
}
