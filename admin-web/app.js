// roovi 관리자 웹 (12/17). 앱과 따로 배포하고 주소는 공개 저장소에 적지 않는다(admin-web/.env.local).
// 운영자 여부는 서버가 매번 확인한다(private.admins). 이 페이지는 화면일 뿐이다.
'use strict';

// 공개 값(앱 웹 번들에도 들어 있는 값)
const SB_URL = 'https://bxuwwamxxynsngdpsgdp.supabase.co';
const SB_KEY = 'sb_publishable_TLROckWHqJ11pbpUsorA0w_N5lcc0Nf';
// 로컬에서 띄우면(localhost) 로컬 Worker, 배포본은 운영 Worker 창구
const WORKER = location.hostname === 'localhost' ? 'http://localhost:8787' : 'https://roovis-api.pages.dev';

const sb = window.supabase.createClient(SB_URL, SB_KEY, { auth: { storageKey: 'roovi-admin-auth' } });
const app = document.getElementById('app');

// ---------- 작은 도구 ----------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

const MESSAGES = {
  not_admin: '운영자 계정이 아니에요.',
  not_found: '이미 처리됐거나 없는 항목이에요.',
  browse_off: '관리자 사진 보기가 꺼져 있어요. 현황에서 켤 수 있어요.',
  'Invalid login credentials': '이메일이나 비밀번호가 맞지 않아요.',
};
const say = (e) => MESSAGES[e?.message] ?? e?.message ?? '처리하지 못했어요';

async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

async function token() {
  return (await sb.auth.getSession()).data.session?.access_token ?? '';
}

async function worker(path, init = {}) {
  const res = await fetch(WORKER + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${await token()}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `오류 ${res.status}`);
  return res;
}

const time = (iso) => {
  const d = new Date(iso);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

const date = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };

/** 방금·N분 전·N시간 전·N일 전, 30일이 넘으면 날짜 */
const ago = (iso) => {
  if (!iso) return null;
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}시간 전`;
  if (m < 60 * 24 * 30) return `${Math.floor(m / 1440)}일 전`;
  return time(iso);
};
const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '-');
const dayLabel = (iso, today) => (iso === today ? '오늘' : `${Number(iso.slice(8))}일`);

// ---------- 로그인 ----------

// 아이디만 넣으면 운영자 계정 주소(@roovi.test)를 붙인다
const toEmail = (id) => (id.trim().includes('@') ? id.trim() : `${id.trim().toLowerCase()}@roovi.test`);

function loginView(message = '') {
  // 아이디는 이 브라우저에 기억해 두고 다음에 채워 둔다(비밀번호는 저장하지 않음)
  const email = h('input', { type: 'text', placeholder: '아이디', autocomplete: 'username', autocapitalize: 'off', required: true, value: localStorage.getItem('roovi-admin-id') ?? '' });
  const pw = h('input', { type: 'password', placeholder: '비밀번호', autocomplete: 'current-password', required: true });
  const err = h('div', { class: 'error' }, message);
  const btn = h('button', { type: 'submit' }, '로그인');
  const form = h('form', { class: 'login', onsubmit: async (e) => {
    e.preventDefault();
    btn.disabled = true;
    err.textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email: toEmail(email.value), password: pw.value });
    btn.disabled = false;
    if (error) err.textContent = say(error);
    else {
      localStorage.setItem('roovi-admin-id', email.value.trim());
      start();
    }
  } }, h('h1', {}, h('i', {}, 'roovi'), '관리'), email, pw, err, btn);
  // 이 PC에서 띄운 관리자 웹이면 아이디·비밀번호를 채워 둔다(scripts/admin-serve.mjs의 autofill.js)
  const fill = window.ROOVI_ADMIN_AUTOFILL;
  if (fill) {
    email.value = fill.id;
    pw.value = fill.pw;
  }
  app.replaceChildren(form);
  (fill ? btn : email.value ? pw : email).focus();
}

async function start() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return loginView();
  let admin = false;
  try {
    admin = (await rpc('admin_check')) === true;
  } catch {
    // 세션이 만료됐거나 연결이 끊김
  }
  if (!admin) {
    await sb.auth.signOut();
    return loginView('운영자 계정이 아니에요.');
  }
  route();
}

// ---------- 화면 이동 (#/ 현황, #/members 회원 목록, #/m/<id> 회원 상세) ----------

function route() {
  const hash = location.hash;
  if (hash.startsWith('#/m/')) return memberView(hash.slice(4));
  if (hash.startsWith('#/r/')) return reportView(hash.slice(4));
  if (hash === '#/members') return membersView();
  if (hash === '#/reports') return reportsView();
  if (hash === '#/feedback') return feedbackView();
  if (hash === '#/stats') return statsView();
  if (hash === '#/rooms') return roomsView();
  if (hash.startsWith('#/room/')) return roomView(hash.slice(7));
  return render();
}
window.addEventListener('hashchange', async () => {
  if ((await sb.auth.getSession()).data.session) route();
});

function header(tab) {
  const nav = (href, label, on) => h('a', { href, class: on ? 'tab on' : 'tab' }, label);
  // 신고 탭 옆에 처리할 건수(같은 사진은 하나로). 화면을 그린 뒤 채운다
  const reportsTab = nav('#/reports', '신고', tab === 'reports');
  rpc('admin_open_reports').then((n) => { if (n > 0) reportsTab.append(h('span', { class: 'dotcount' }, String(n))); }).catch(() => {});
  // 의견 탭 옆에 안 읽은 수
  const feedbackTab = nav('#/feedback', '의견', tab === 'feedback');
  if (tab !== 'feedback') rpc('admin_new_feedback').then((n) => { if (n > 0) feedbackTab.append(h('span', { class: 'dotcount' }, String(n))); }).catch(() => {});
  return h('header', {},
    h('div', { class: 'bar' },
      h('div', { class: 'row', style: 'gap:22px' },
        h('h1', {}, h('a', { href: '#/', class: 'home', title: '현황', onclick: (e) => { if (!location.hash || location.hash === '#/') { e.preventDefault(); route(); } } }, h('i', {}, 'roovi'))),
        nav('#/', '현황', tab === 'home'),
        reportsTab,
        nav('#/members', '회원', tab === 'members'),
        nav('#/rooms', '룸', tab === 'rooms'),
        nav('#/stats', '통계', tab === 'stats'),
        feedbackTab),
      h('div', { class: 'row', style: 'gap:14px' },
        h('button', { class: 'plain', onclick: route }, '새로 고침'),
        h('button', { class: 'plain', onclick: passwordView }, '비밀번호'),
        h('button', { class: 'plain', onclick: async () => { await sb.auth.signOut(); location.hash = ''; loginView(); } }, '로그아웃'))));
}

/** 제목 + 개수 + 내용 한 묶음 */
const panel = (title, count, ...body) => h('section', { class: 'panel' }, h('h2', {}, title, count != null && h('span', { class: 'count' }, String(count))), ...body);
const empty = (text) => h('div', { class: 'empty' }, text);

const failView = (e) => app.replaceChildren(h('p', { class: 'error' }, say(e)), h('button', { class: 'secondary', onclick: route }, '다시 시도'));

// ---------- 현황 ----------

async function render() {
  let ov, st, usage, log;
  try {
    [ov, st, usage, log] = await Promise.all([
      rpc('admin_overview'),
      rpc('admin_stats'),
      worker('/admin/usage').then((r) => r.json()).catch(() => null),
      rpc('admin_recent_log', { p_limit: 30 }),
    ]);
  } catch (e) {
    return failView(e);
  }
  const s = ov.settings ?? {};
  const stat = (k, v, extra) => h('div', { class: 'stat' }, h('span', {}, k), h('b', {}, v), extra && h('div', { class: 'small faint' }, extra));
  const [yd, td] = st.daily.slice(-2);
  const open = new Set(ov.reports.map((r) => r.image_id)).size;
  // 더 보기 대신 정해진 영역 안에서 스크롤
  const logList = h('div', { class: 'list cap' }, log.map((l) =>
    h('div', { class: 'small' }, h('span', { class: 'when' }, time(l.created_at)), h('span', { class: 'grow' }, logText(l)))));

  app.replaceChildren(
    header('home'),
    h('div', { class: 'stats five' },
      h('a', { class: open ? 'stat link hot' : 'stat link', href: '#/reports' }, h('span', {}, '처리할 신고'), h('b', {}, String(open)), h('div', { class: 'small faint' }, open ? '신고 탭에서 처리 ›' : '없어요')),
      stat('오늘 활동한 사람', String(td.active), `어제 ${yd.active}명`),
      stat('오늘 올린 사진', String(td.uploads), `어제 ${yd.uploads}장`),
      stat('오늘 가입', String(td.signups), `전체 ${st.members}명 · 시험 계정 빼고`),
      usageStat(usage)),
    // 제한 스위치는 급할 때 쓰므로 휴대폰에서도 위에 오게 먼저
    h('div', { class: 'cols' },
      h('div', {},
        panel('제한', null, h('div', { class: 'list' },
          switchRow('upload_blocked', '업로드 전체 중지', '이미 올라온 사진은 7일 동안 그대로 보여요', s.upload_blocked),
          switchRow('signup_limited', '새 가입·초대 제한', '', s.signup_limited),
          switchRow('admin_browse', '관리자 사진 보기(베타)', '끄면 신고된 사진만 볼 수 있어요', s.admin_browse)))),
      h('div', {}, panel('최근 조치', null, log.length === 0 ? empty('없어요') : logList))),
  );
}

/** 큰 화면 사진: 틀을 사진 비율에 맞춰 검은 여백 없이, 설명은 사진 아래쪽에 겹쳐서. 누르면 화면 가득 */
function framed(viewer, url, alt, caption, text, paper) {
  viewer.classList.remove('full');
  viewer.replaceChildren(h('div', { class: 'frame' },
    url ? h('img', { src: url, alt, onclick: () => viewer.classList.toggle('full') }) : tcard(text, paper),
    ...(caption ? [h('div', { class: 'cap small' }, caption)] : [])));
}

/** 사진 응답을 화면 주소로. 글만 올린 카드는 서버가 204(사진 파일 없음)를 주므로 null */
const shot = async (res) => (res.status === 204 ? null : URL.createObjectURL(await res.blob()));

/** 글 카드 종이(앱 kit TEXT_PAPERS와 같은 번호·색, 12/24): 0 크림 1 공책 2 연분홍 3 하늘 4 연두 5 먹색 */
const PAPERS = [
  { bg: '#F1EADF', ink: '#3B2F27' },
  { bg: '#FFFDF8', ink: '#3B2F27', ruled: true },
  { bg: '#F6DCD6', ink: '#3B2F27' },
  { bg: '#D9E6EF', ink: '#3B2F27' },
  { bg: '#DFEAD3', ink: '#3B2F27' },
  { bg: '#2B2A2F', ink: '#F3EDE2' },
];
function tcard(text, paper) {
  const p = PAPERS[paper ?? 0] ?? PAPERS[0];
  return h('div', { class: p.ruled ? 'tcard ruled' : 'tcard', style: `background-color:${p.bg};color:${p.ink}` }, text ?? '');
}

// ---------- 신고 탭: 처리할 신고, 처리한 신고, 정지된 사람 ----------

async function reportsView() {
  let ov, done, suspended;
  try {
    [ov, done, suspended] = await Promise.all([rpc('admin_overview'), rpc('admin_done_reports', { p_limit: 100 }), rpc('admin_suspended')]);
  } catch (e) {
    return failView(e);
  }
  // 처리한 신고도 같은 사진은 한 줄로
  const groups = [];
  for (const r of done) {
    const g = groups.find((x) => x.image_id === r.image_id);
    if (g) g.n++;
    else groups.push({ ...r, n: 1 });
  }
  const doneRow = (r) =>
    h('a', { class: 'rrow', href: `#/r/${r.id}` },
      h('div', { class: 'grow' },
        h('div', {}, h('b', {}, r.reason), r.n > 1 && h('span', { class: 'tag' }, `신고 ${r.n}건`)),
        h('div', { class: 'small faint' }, `${r.author ?? '탈퇴한 사람'}님 사진 · 신고 ${r.reporter ?? '탈퇴한 사람'}`)),
      h('span', { class: r.action === 'remove' ? 'small hotx' : 'small sub' }, ACTION[r.action] ?? r.action),
      h('span', { class: 'small faint when' }, ago(r.resolved_at)),
      h('span', { class: 'chev' }, '›'));
  const doneList = h('div', { class: 'list cap' }, groups.map(doneRow));
  app.replaceChildren(
    header('reports'),
    h('div', { class: 'cols' },
      h('div', {},
        reportList(ov.reports),
        panel('처리한 신고', groups.length, groups.length === 0 ? empty('없어요') : doneList)),
      h('div', {},
        panel('정지된 사람', suspended.length, suspended.length === 0
          ? empty('없어요')
          : h('div', { class: 'list' }, suspended.map((p) =>
              h('div', {},
                h('div', { class: 'grow' }, h('a', { href: `#/m/${p.id}`, class: 'name' }, p.name), h('div', { class: 'small faint' }, `${time(p.suspended_at)} 정지`)),
                h('button', { class: 'secondary small-btn', onclick: () => act(`${p.name}님 정지를 풀까요?`, () => rpc('admin_suspend', { p_user: p.id, p_on: false }), '정지를 풀었어요') }, '정지 풀기'))))))),
  );
}

/** 사진 저장량 카드: 1GB 아래는 MB로 */
function usageStat(u) {
  const box = (v, extra) => h('div', { class: 'stat' }, h('span', {}, '사진 저장량'), h('b', {}, v), extra);
  if (!u) return box('-', h('div', { class: 'small faint' }, '불러오지 못했어요'));
  const pct = u.r2LimitBytes ? (u.r2Bytes / u.r2LimitBytes) * 100 : 0;
  const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(b >= 1e10 ? 0 : 1)}GB` : `${Math.max(0.1, b / 1e6).toFixed(1)}MB`);
  return box(`${pct < 0.1 ? '0.1% 미만' : `${pct.toFixed(1)}%`}`,
    h('div', {},
      h('div', { class: `meter${pct >= 60 ? ' warn' : ''}` }, h('span', { style: `width:${Math.min(100, Math.max(pct, 0.5))}%` })),
      h('div', { class: 'small faint', style: 'margin-top:6px' }, `${size(u.r2Bytes)} / ${size(u.r2LimitBytes)} `, h('span', { style: 'white-space:nowrap' }, '(R2 무료)'))));
}

function switchRow(name, label, desc, on) {
  const box = h('input', { type: 'checkbox', class: 'switch', checked: !!on, 'aria-label': label, onchange: async () => {
    box.disabled = true;
    try {
      await rpc('admin_set_switch', { p_name: name, p_on: box.checked });
      toast(`${label} ${box.checked ? '켰어요' : '껐어요'}`);
    } catch (e) {
      box.checked = !box.checked;
      toast(say(e));
    }
    box.disabled = false;
  } });
  return h('div', {}, h('div', { class: 'grow' }, h('div', {}, label), desc && h('div', { class: 'small faint' }, desc)), box);
}

/** 처리할 신고: 같은 사진은 한 줄로 묶고, 누르면 신고 상세 */
function reportList(reports) {
  const groups = [];
  for (const r of reports) {
    const g = groups.find((x) => x.image_id === r.image_id);
    if (g) g.items.push(r);
    else groups.push({ image_id: r.image_id, items: [r] });
  }
  return panel('처리할 신고', groups.length, groups.length === 0
    ? empty('처리할 신고가 없어요')
    : h('div', { class: 'list cap' }, groups.map(({ items }) => {
        const r = items[0];
        return h('a', { class: 'rrow', href: `#/r/${r.id}` },
          h('div', { class: 'grow' },
            h('div', {}, h('b', {}, r.reason), items.length > 1 && h('span', { class: 'tag' }, `신고 ${items.length}건`), r.author_suspended && h('span', { class: 'badge', style: 'margin-left:8px' }, '정지됨')),
            h('div', { class: 'small faint' }, `${r.author ?? '탈퇴한 사람'}님 사진 · 신고 ${r.reporter ?? '탈퇴한 사람'}`)),
          h('span', { class: 'small faint when' }, ago(r.created_at)),
          h('span', { class: 'chev' }, '›'));
      })));
}

// ---------- 신고 상세 ----------

async function reportView(id) {
  let r;
  try {
    r = await rpc('admin_report', { p_report: id });
  } catch (e) {
    return failView(e);
  }
  const open = r.status === 'open';
  const photo = r.photo ?? {};
  // 들어오면 사진을 바로 받는다(처리 전 신고일 때만 서버가 내줌). 사진을 누르면 화면 가득
  const viewer = h('div', { class: 'viewer' });
  let isText = false;
  viewer.replaceChildren(h('div', { class: 'gate' }, h('span', { class: 'faint' }, photo.viewable ? '불러오는 중' : '사진 파일이 이미 지워졌어요')));
  if (photo.viewable) {
    worker('/admin/report-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: r.id }) })
      .then(shot)
      .then((url) => {
        framed(viewer, url, '신고된 사진', null, photo.message, photo.paper);
        // 글만 올린 카드면(사진 파일 없음 204) 화면의 "사진" 말을 "글"로(12/24)
        if (!url) {
          isText = true;
          app.querySelectorAll('[data-text-word]').forEach((el) => (el.textContent = el.dataset.textWord));
        }
      })
      .catch((err) => viewer.replaceChildren(h('div', { class: 'gate' }, h('span', { class: 'faint' }, say(err)))));
  }
  /** 왼쪽 큰 화면에 사진과 설명 */
  const showInViewer = (url, caption, text, paper) => {
    framed(viewer, url, '사진', caption, text, paper);
  };
  // 신고된 사람의 최근 사진(그 사람이 올린 것만). 처리 전 신고면 바로 받는다
  const authorBox = h('div', {});
  const loadAuthor = async () => {
    let list;
    try {
      list = await rpc('admin_author_photos', { p_report: r.id });
    } catch (e) {
      return authorBox.replaceChildren(empty(say(e)));
    }
    if (list.length === 0) return authorBox.replaceChildren(empty('지금 보이는 사진이 없어요'));
    const grid = h('div', { class: 'thumbs' });
    authorBox.replaceChildren(grid);
    for (const ph of list) {
      const cell = h('button', { class: 'thumb', title: ph.message || '' }, ph.reported && h('span', { class: 'mark' }, '신고됨'));
      grid.append(cell);
      worker('/admin/report-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ report: r.id, image: ph.image }) })
        .then(shot)
        .then((url) => {
          cell.prepend(url ? h('img', { src: url, alt: '' }) : tcard(ph.message, ph.paper));
          cell.addEventListener('click', () => {
            grid.querySelectorAll('.thumb.on').forEach((x) => x.classList.remove('on'));
            cell.classList.add('on');
            showInViewer(url, [time(ph.posted_at), ph.rooms, url ? ph.message : '글'].filter(Boolean).join(' · '), ph.message, ph.paper);
          });
        })
        .catch(() => cell.append(h('span', { class: 'small faint' }, '못 불러옴')));
    }
  };

  const row = (k, v) => h('div', {}, h('span', { class: 'sub', style: 'width:96px;flex:none' }, k), h('span', { class: 'grow' }, v));
  const person = (p, extra) => (p ? [h('a', { href: `#/m/${p.id}`, class: 'name' }, p.name), extra] : h('span', { class: 'faint' }, '탈퇴한 사람'));
  const au = r.author, rp = r.reporter;
  const next = () => (location.hash = r.next ? `#/r/${r.next}` : '#/reports');
  const resolve = async (action, question, done) => {
    if (!confirm(question)) return;
    try {
      await rpc('admin_resolve_report', { p_report: r.id, p_action: action });
      toast(done);
      next();
    } catch (e) {
      toast(say(e));
    }
  };

  if (au && open) loadAuthor();
  app.replaceChildren(
    header('reports'),
    h('div', { class: 'toolbar' },
      h('div', {},
        h('a', { href: '#/reports', class: 'small sub' }, '← 신고'),
        h('h2', { class: 'title', style: 'margin-top:6px' }, r.reason,
          !open && h('span', { class: 'tag' }, `처리됨 · ${ACTION[r.action] ?? r.action}`))),
      h('div', { class: 'ractions' },
        open && r.next && h('a', { href: `#/r/${r.next}`, class: 'small sub' }, '다음 신고 ›'),
        open && h('button', { class: 'secondary', onclick: () => resolve('keep', '문제없음으로 닫을까요? 같은 사진의 신고가 모두 닫혀요.', '신고를 닫았어요') }, '문제없음'),
        open && h('button', { class: 'danger', 'data-text-word': '글 삭제', onclick: () => (isText ? resolve('remove', '이 글을 모든 룸에서 삭제할까요?', '글을 삭제했어요') : resolve('remove', '이 사진을 모든 룸에서 삭제할까요?', '사진을 삭제했어요')) }, '사진 삭제'),
        au && !au.suspended && h('button', { class: 'danger', onclick: () => act(SUSPEND_ASK(au.name), () => rpc('admin_suspend', { p_user: au.id, p_on: true }), '이용을 정지했어요') }, `${au.name}님 이용 정지`))),
    h('div', { class: 'rgrid' },
      viewer,
      h('div', { class: 'rside' },
        panel('신고', r.others.length + 1, h('div', { class: 'list' },
          h('div', { class: 'small' }, h('span', { class: 'when' }, time(r.created_at)), h('span', { class: 'grow' }, r.reason, h('span', { class: 'faint' }, ' · '), ...[].concat(person(rp)))),
          r.others.map((o) => h('div', { class: 'small' }, h('span', { class: 'when' }, time(o.created_at)), h('span', { class: 'grow' }, o.reason, h('span', { class: 'faint' }, ' · '), ...[].concat(person(o.reporter_id && { id: o.reporter_id, name: o.reporter }))))))),
        panel(h('span', { 'data-text-word': '글' }, '사진'), null, h('div', { class: 'list' },
          row(h('span', { 'data-text-word': '글' }, '한 줄 글'), photo.message ? photo.message : h('span', { class: 'faint' }, '없음')),
          row('올린 때', photo.posted_at ? time(photo.posted_at) : '-'),
          row('룸', r.room ? `${r.room.name} · ${r.room.members}명` : h('span', { class: 'faint' }, '없어진 룸')),
          photo.rooms > 1 && row('같이 올린 룸', `${photo.rooms}곳`),
          row('지금', photo.live ? '룸에 보이는 중(신고한 사람에게는 가려짐)' : h('span', { class: 'faint' }, '내려갔거나 기간이 지남')))),
        panel('올린 사람', null, h('div', { class: 'list' },
          row('이름', [].concat(person(au, au?.suspended && h('span', { class: 'badge', style: 'margin-left:8px' }, '정지됨')))),
          au && row('받은 신고', `${au.reports}건 · 삭제된 사진 ${au.removed}장`),
          au && row('가입', date(au.created_at)))),
        au && open && panel('이 사람의 최근 사진', null,
          authorBox),
        panel('신고한 사람', null, h('div', { class: 'list' },
          row('이름', [].concat(person(rp))),
          rp && row('한 신고', `${rp.made}건${rp.kept ? ` · 그중 문제없음 ${rp.kept}건` : ''}`))),
      ),
    ),
  );
}

async function act(question, fn, done) {
  if (!confirm(question)) return;
  try {
    await fn();
    toast(done);
  } catch (e) {
    toast(say(e));
  }
  route();
}

// ---------- 회원 목록 ----------

const members = { q: '', sort: 'recent', page: 0 };
const PAGE = 15;

async function membersView() {
  const list = h('div', { class: 'table scroll' });
  const pager = h('div', { class: 'pager' });
  const count = h('span', { class: 'count' });
  const search = h('input', { type: 'search', placeholder: '이름으로 찾기', value: members.q });
  let timer;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { members.q = search.value; members.page = 0; load(); }, 250);
  });
  const sortBtn = (key, label) => h('button', { class: members.sort === key ? 'pill on' : 'pill', onclick: () => { members.sort = key; members.page = 0; membersView(); } }, label);
  const head = h('div', { class: 'trow thead' }, ['이름', '가입', '마지막 활동', '14일 중', '7일 올림', '룸', '받은 신고', ''].map((x) => h('span', {}, x)));
  app.replaceChildren(
    header('members'),
    h('div', { class: 'toolbar' },
      h('h2', { class: 'title' }, '회원', count),
      h('div', { class: 'row grow', style: 'justify-content:flex-end;gap:8px' }, h('div', { class: 'searchbox' }, search), sortBtn('recent', '최근 가입'), sortBtn('active', '최근 활동'), sortBtn('reports', '신고 많은 순'))),
    list, pager);

  async function load() {
    let res;
    try {
      res = await rpc('admin_members', { p_query: members.q, p_sort: members.sort, p_offset: members.page * PAGE, p_limit: PAGE });
    } catch (e) {
      return failView(e);
    }
    const pages = Math.max(1, Math.ceil(res.total / PAGE));
    // 회원이 줄어 지금 쪽이 비면 마지막 쪽으로
    if (members.page >= pages) { members.page = pages - 1; return load(); }
    count.textContent = String(res.total);
    const rows = res.rows.map((m) =>
      h('a', { class: 'trow member', href: `#/m/${m.id}` },
        h('b', {}, m.name),
        h('span', { 'data-k': '가입' }, date(m.created_at)),
        h('span', { 'data-k': '마지막 활동', class: m.last_active_at ? '' : 'faint' }, ago(m.last_active_at) ?? '없음'),
        h('span', { 'data-k': '14일 중', class: `num${Number(m.days_14) ? '' : ' faint'}` }, `${m.days_14}일`),
        h('span', { 'data-k': '7일 올림', class: `num${Number(m.uploads_7d) ? '' : ' faint'}` }, `${m.uploads_7d}장`),
        h('span', { 'data-k': '룸', class: 'num' }, String(m.rooms), Number(m.owns) ? h('span', { class: 'faint' }, ` (방장 ${m.owns})`) : ''),
        h('span', { 'data-k': '받은 신고', class: `num${Number(m.reports) ? ' hot' : ''}` }, String(m.reports)),
        h('span', { class: 'end' }, m.suspended_at ? h('span', { class: 'badge' }, '정지') : '')));
    list.replaceChildren(...(res.rows.length === 0 ? [empty(members.q ? '찾는 이름이 없어요' : '아직 회원이 없어요')] : [head, ...rows]));
    // 쪽 번호: 처음·끝과 지금 쪽 앞뒤 두 개
    const go = (n) => { members.page = n; load(); };
    const nums = [];
    for (let i = 0; i < pages; i++) if (i === 0 || i === pages - 1 || Math.abs(i - members.page) <= 2) nums.push(i);
    const btns = [];
    nums.forEach((i, k) => {
      if (k > 0 && i - nums[k - 1] > 1) btns.push(h('span', { class: 'faint' }, '…'));
      btns.push(h('button', { class: i === members.page ? 'pg on' : 'pg', onclick: () => go(i) }, String(i + 1)));
    });
    const from = res.total ? members.page * PAGE + 1 : 0, to = members.page * PAGE + res.rows.length;
    pager.replaceChildren(
      h('span', { class: 'small faint' }, `${from}–${to} / ${res.total}명`),
      ...(pages <= 1 ? [] : [h('div', { class: 'row', style: 'gap:4px' },
        h('button', { class: 'pg', disabled: members.page === 0, onclick: () => go(members.page - 1), 'aria-label': '앞 쪽' }, '‹'),
        ...btns,
        h('button', { class: 'pg', disabled: members.page >= pages - 1, onclick: () => go(members.page + 1), 'aria-label': '다음 쪽' }, '›'))]));
  }
  await load();
}

// ---------- 룸 (베타 동안 관리자 사진 보기) ----------

// ---------- 의견 (12/22): 이용자가 보낸 기능 요청·의견. 열면 모두 읽음으로, 이번에 처음 본 것은 "새 의견" ----------
async function feedbackView() {
  let list;
  try {
    list = await rpc('admin_feedback', { p_limit: 300 });
  } catch (e) {
    return failView(e);
  }
  app.replaceChildren(
    header('feedback'),
    h('div', { class: 'toolbar' }, h('h2', { class: 'title' }, '의견', h('span', { class: 'count' }, String(list.length)))),
    list.length === 0
      ? empty('아직 없어요')
      : h('div', { class: 'list' }, list.map((f) =>
          h('div', { class: 'fb' },
            h('div', { class: 'grow' },
              h('div', {}, f.name ? h('a', { href: `#/m/${f.user_id}` }, h('b', {}, f.name)) : h('span', { class: 'faint' }, '탈퇴한 사람'), !f.read_at && h('span', { class: 'tag' }, '새 의견')),
              h('p', { class: 'fbody' }, f.body)),
            h('span', { class: 'small faint when' }, ago(f.created_at))))),
  );
  if (list.some((f) => !f.read_at)) rpc('admin_feedback_seen').catch(() => {});
}

async function roomsView() {
  let rooms;
  try {
    rooms = await rpc('admin_rooms');
  } catch (e) {
    return app.replaceChildren(header('rooms'), empty(say(e)));
  }
  const head = h('div', { class: 'trow thead rlist' }, ['룸', '방장', '인원', '지금 사진', '마지막 사진', ''].map((x) => h('span', {}, x)));
  app.replaceChildren(
    header('rooms'),
    h('div', { class: 'toolbar' }, h('h2', { class: 'title' }, '룸', h('span', { class: 'count' }, String(rooms.length)))),
    rooms.length === 0
      ? empty('아직 룸이 없어요')
      : h('div', { class: 'table scroll' }, head, rooms.map((r) =>
          h('a', { class: 'trow rlist member', href: `#/room/${r.id}` },
            h('b', {}, r.name),
            h('span', { 'data-k': '방장' }, r.owner ?? '탈퇴한 사람'),
            h('span', { class: 'num', 'data-k': '인원' }, `${r.members}명`),
            h('span', { class: r.photos ? 'num' : 'num faint', 'data-k': '지금 사진' }, `${r.photos}장`),
            h('span', { class: r.last_post ? '' : 'faint', 'data-k': '마지막 사진' }, r.last_post ? ago(r.last_post) : '없음'),
            h('span', { class: 'end chev' }, '›')))),
  );
}

async function roomView(id) {
  let r;
  try {
    r = await rpc('admin_room', { p_room: id });
  } catch (e) {
    return app.replaceChildren(header('rooms'), h('a', { href: '#/rooms', class: 'small sub' }, '← 룸'), h('div', { style: 'margin-top:12px' }, empty(say(e))));
  }
  const viewer = h('div', { class: 'viewer' }, h('div', { class: 'gate' }, h('span', { class: 'faint' }, r.posts.length ? '불러오는 중' : '지금 보이는 사진이 없어요')));
  const show = (url, caption, text, paper) => {
    framed(viewer, url, '사진', caption, text, paper);
  };
  const caption = (p) => [p.author?.name ?? '탈퇴한 사람', time(p.created_at), p.message, p.comments ? `댓글 ${p.comments}` : '', p.reactions ? `반응 ${p.reactions}` : ''].filter(Boolean).join(' · ');
  const grid = h('div', { class: 'thumbs' });
  r.posts.forEach((p, i) => {
    const cell = h('button', { class: i === 0 ? 'thumb on' : 'thumb', title: p.message || '', 'data-author': p.author?.id ?? '' },
      p.reported && h('span', { class: 'mark' }, '신고됨'), h('span', { class: 'who' }, p.author?.name ?? '탈퇴한 사람'));
    grid.append(cell);
    worker('/admin/image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: p.image }) })
      .then(shot)
      .then((url) => {
        cell.prepend(url ? h('img', { src: url, alt: '' }) : tcard(p.message, p.paper));
        const pick = () => {
          grid.querySelectorAll('.thumb.on').forEach((x) => x.classList.remove('on'));
          cell.classList.add('on');
          show(url, url ? caption(p) : caption({ ...p, message: '글' }), p.message, p.paper);
        };
        cell.addEventListener('click', pick);
        if (i === 0) pick();
      })
      .catch((err) => {
        // 파일이 없을 때(R2에서 이미 지워졌거나 올리다 끊긴 사진)
        const why = err?.message === 'not_found' ? '사진 파일이 없어요' : say(err);
        cell.append(h('span', { class: 'small faint' }, '파일 없음'));
        if (i === 0) viewer.replaceChildren(h('div', { class: 'gate' }, h('span', { class: 'faint' }, why)));
      });
  });
  // 올린 사람별로 거르기: 전체 / 이름 N
  const byAuthor = new Map();
  for (const p of r.posts) {
    const k = p.author?.id ?? '';
    byAuthor.set(k, { name: p.author?.name ?? '탈퇴한 사람', n: (byAuthor.get(k)?.n ?? 0) + 1 });
  }
  const pills = h('div', { class: 'pills' });
  const filter = (k) => {
    pills.querySelectorAll('.pill').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    grid.querySelectorAll('.thumb').forEach((c) => { c.hidden = k !== '*' && c.dataset.author !== k; });
    // 큰 화면도 고른 사람의 첫 사진으로
    const first = [...grid.querySelectorAll('.thumb')].find((c) => !c.hidden && c.querySelector('img'));
    if (first && first.hidden === false && !first.classList.contains('on')) first.click();
  };
  pills.append(h('button', { class: 'pill on', 'data-k': '*', onclick: () => filter('*') }, `전체 ${r.posts.length}`),
    ...[...byAuthor].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => h('button', { class: 'pill', 'data-k': k, onclick: () => filter(k) }, `${v.name} ${v.n}`)));
  app.replaceChildren(
    header('rooms'),
    h('div', { class: 'toolbar' },
      h('div', {},
        h('a', { href: '#/rooms', class: 'small sub' }, '← 룸'),
        h('h2', { class: 'title', style: 'margin-top:6px' }, r.name, h('span', { class: 'count' }, `${r.members.length}명`)))),
    h('div', { class: 'rgrid' },
      viewer,
      h('div', { class: 'rside' },
        panel('사진', r.posts.length, ...(r.posts.length === 0 ? [empty('지금 보이는 사진이 없어요')] : [byAuthor.size > 1 && pills, grid])),
        panel('멤버', r.members.length, h('div', { class: 'list' }, r.members.map((m) =>
          h('div', { class: 'small' },
            h('span', { class: 'grow' }, h('a', { href: `#/m/${m.id}`, class: 'name' }, m.name), m.owner && h('span', { class: 'tag' }, '방장')),
            h('span', { class: 'faint' }, `${date(m.joined_at)} 참여`))))))),
  );
}

// ---------- 회원 상세 ----------

const PROVIDER = { kakao: '카카오', google: 'Google', email: '이메일' };
const ACTION = { keep: '문제없음', remove: '사진 삭제', expired: '기간 지나 닫힘' };

async function memberView(id) {
  let m;
  try {
    m = await rpc('admin_member', { p_user: id });
  } catch (e) {
    return failView(e);
  }
  const reportList = (items, who) =>
    items.length === 0
      ? empty('없어요')
      : h('div', { class: 'list' }, items.map((r) =>
          h('div', { class: 'small' },
            h('span', { class: 'when' }, time(r.created_at)),
            h('span', { class: 'grow' }, r.reason, h('span', { class: 'faint' }, ` · ${who} ${r.other ?? '탈퇴한 사람'}`)),
            h('span', { class: r.status === 'open' ? 'badge' : 'faint' }, r.status === 'open' ? '처리 전' : ACTION[r.action] ?? r.action))));
  const info = (k, v) => h('div', {}, h('span', { class: 'sub', style: 'width:88px;flex:none' }, k), h('span', { class: 'grow' }, v));
  const today = m.days[m.days.length - 1]?.date;
  const activeDays = m.days.filter((d) => d.uploads + d.comments + d.reactions + d.opens > 0).length;
  const a = m.activity;
  const mini = (k, v) => h('div', { class: 'mini' }, h('b', {}, String(v)), h('span', {}, k));
  app.replaceChildren(
    header('members'),
    h('div', { class: 'toolbar' },
      h('div', {},
        h('a', { href: '#/members', class: 'small sub' }, '← 회원 목록'),
        h('h2', { class: 'title', style: 'margin-top:6px' }, m.name, m.suspended_at && h('span', { class: 'badge' }, '정지'))),
      m.suspended_at
        ? h('button', { class: 'secondary', onclick: () => act(`${m.name}님 정지를 풀까요?`, () => rpc('admin_suspend', { p_user: m.id, p_on: false }), '정지를 풀었어요') }, '정지 풀기')
        : h('button', { class: 'danger', onclick: () => act(SUSPEND_ASK(m.name), () => rpc('admin_suspend', { p_user: m.id, p_on: true }), '이용을 정지했어요') }, '이용 정지')),
    h('div', { class: 'cols' },
      h('div', {},
        panel('기본', null, h('div', { class: 'list' },
          info('가입', time(m.created_at)),
          info('마지막 접속', ago(m.last_sign_in_at) ?? '-'),
          info('마지막 활동', ago(m.last_active_at) ?? '없음'),
          info('로그인', PROVIDER[m.provider] ?? m.provider ?? '-'),
          info('이메일', m.email ?? '-'),
          info('프로필 사진', m.avatar ? '있음' : '없음'),
          m.suspended_at && info('정지', time(m.suspended_at)))),
        panel('최근 14일', `${activeDays}일 활동`, h('div', { class: 'week' }, m.days.map((d) =>
          h('div', { class: d.uploads ? 'day on' : d.comments + d.reactions + d.opens ? 'day seen' : 'day', title: `올림 ${d.uploads} · 댓글 ${d.comments} · 반응 ${d.reactions} · 룸 열기 ${d.opens}` },
            h('b', {}, d.uploads ? String(d.uploads) : ''), h('span', {}, dayLabel(d.date, today))))),
          h('div', { class: 'legend small faint' }, h('span', { class: 'dot on' }), '올림', h('span', { class: 'dot seen' }), '보기·반응만')),
        panel('최근 7일', null, h('div', { class: 'minis' },
          mini('올린 사진', a.uploads), mini('댓글', a.comments), mini('반응', a.reactions), mini('받은 반응', a.reactions_got),
          mini('스토리 저장', a.saves), mini('30일 중 활동', `${a.days_30}일`), mini('차단당함', a.blocked_by), mini('차단함', a.blocking)))),
      h('div', {},
        panel('참여 룸', m.rooms.length, m.rooms.length === 0
          ? empty('없어요')
          : h('div', { class: 'list' }, m.rooms.map((r) =>
              h('a', { class: 'rrow', href: `#/room/${r.id}` }, h('span', { class: 'grow' }, r.name, r.owner && h('span', { class: 'tag' }, '방장')), h('span', { class: 'small faint' }, `${r.members}명 · ${date(r.joined_at)} 참여`), h('span', { class: 'chev' }, '›'))))),
        panel('받은 신고', m.reports_received.length, reportList(m.reports_received, '신고한 사람')),
        panel('한 신고', m.reports_made.length, reportList(m.reports_made, '올린 사람')),
        panel('관리자 조치', m.log.length, m.log.length === 0
          ? empty('없어요')
          : h('div', { class: 'list' }, m.log.map((l) =>
              h('div', { class: 'small' }, h('span', { class: 'when' }, time(l.created_at)), h('span', { class: 'grow' }, LOG[l.action] ?? l.action))))))),
  );
}

// ---------- 통계 ----------

/** 세로 막대: values 숫자 배열, labels 같은 길이. 전부 0이면 빈 안내 */
function vbars(values, labels) {
  const max = Math.max(...values);
  if (!(max > 0)) return empty('아직 기록이 없어요');
  return h('div', { class: 'vbars' }, values.map((v, i) =>
    h('div', { class: 'vb', title: `${labels[i]} ${v}` },
      h('em', {}, v ? String(v) : ''),
      h('div', { class: 'plot' }, h('i', { style: `height:${v ? Math.max(3, (v / max) * 100) : 0}%` })),
      h('span', {}, labels[i]))));
}

/** 가로 막대 줄: [이름, 값, 기준] */
const hbars = (rows) => h('div', { class: 'list' }, rows.map(([k, v, base]) =>
  h('div', { class: 'hb' }, h('span', { class: 'k' }, k),
    h('div', { class: 'track' }, h('i', { style: `width:${base > 0 ? (v / base) * 100 : 0}%` })),
    h('span', { class: 'v' }, `${v}명`, h('span', { class: 'faint' }, ` ${pct(v, base)}`)))));

async function statsView() {
  let s;
  try {
    s = await rpc('admin_stats');
  } catch (e) {
    return failView(e);
  }
  const today = s.daily[s.daily.length - 1]?.date;
  // 그래프 아래는 숫자만(휴대폰에서 14칸이 붙지 않게)
  const labels = s.daily.map((d) => (d.date === today ? '오늘' : String(Number(d.date.slice(8)))));
  const r = s.retention;
  const f = s.features;
  const ratio = (a, b) => (b > 0 ? h('span', {}, h('b', {}, pct(a, b)), h('span', { class: 'small faint' }, ` ${a}/${b}명`)) : h('span', { class: 'faint' }, '아직 없음'));
  const since = s.since ? `${Number(s.since.slice(5, 7))}/${Number(s.since.slice(8))}부터` : null;
  const card = (k, v, extra) => h('div', { class: 'stat' }, h('span', {}, k), h('b', {}, v), extra && h('div', { class: 'small faint' }, extra));
  const emoji = Object.entries(s.emoji).sort((x, y) => y[1] - x[1]);
  const emojiTotal = emoji.reduce((n, [, v]) => n + v, 0);
  const DOW = ['월', '화', '수', '목', '금', '토', '일'];
  const rpu = s.rooms_per_user;

  app.replaceChildren(
    header('stats'),
    h('div', { class: 'stats' },
      card('가입자', String(s.members), '시험 계정(@roovi.test) 빼고'),
      card('7일 동안 활동', String(s.active_7), `가입자의 ${pct(s.active_7, s.members)}`),
      card('30일 동안 활동', String(s.active_30), `가입자의 ${pct(s.active_30, s.members)}`),
      card('7일 동안 올린 사진', String(f.uploads), f.uploaded ? `1명당 ${(f.uploads / f.uploaded).toFixed(1)}장` : '')),
    h('div', { class: 'cols' },
      h('div', {},
        panel('날짜별 활동한 사람', null, vbars(s.daily.map((d) => d.active), labels)),
        panel('날짜별 올린 사진', null, vbars(s.daily.map((d) => Number(d.uploads)), labels)),
        panel('올린 시각', '최근 7일', vbars(s.hours, s.hours.map((_, i) => (i % 3 === 0 ? String(i) : '')))),
        panel('요일별 올린 사진', '최근 4주', vbars(s.weekdays.map(Number), DOW)),
        panel('날짜별 가입', null, vbars(s.daily.map((d) => d.signups), labels))),
      h('div', {},
        panel('다시 오는 비율', since, h('div', { class: 'list' },
          h('div', {}, h('span', { class: 'grow' }, '지난주에 쓴 사람 중 이번 주에도'), ratio(r.both_weeks, r.last_week)),
          h('div', {}, h('span', { class: 'grow' }, '가입 다음 날 다시 옴'), ratio(r.d1, r.d1_base)),
          h('div', {}, h('span', { class: 'grow' }, '가입 뒤 첫 주(2~7일째)에 다시 옴'), ratio(r.w1, r.w1_base)))),
        panel('기능을 쓴 사람', `7일 활동 ${s.active_7}명 중`, hbars([
          ['사진 올림', f.uploaded, s.active_7], ['반응', f.reacted, s.active_7], ['댓글', f.commented, s.active_7],
          ['스토리 저장', f.saved, s.active_7], ['보기만 함', f.viewers, s.active_7]])),
        panel('룸 크기별', '최근 7일', s.rooms.length === 0 ? empty('룸이 없어요') : h('div', { class: 'table' },
          h('div', { class: 'trow thead rooms' }, ['인원', '룸', '사진 올라온 룸', '사진', '올린 사람'].map((x) => h('span', {}, x))),
          s.rooms.map((x) => h('div', { class: 'trow rooms' },
            h('b', {}, x.label), h('span', { class: 'num' }, String(x.rooms)), h('span', { class: 'num' }, `${x.live} (${pct(x.live, x.rooms)})`),
            h('span', { class: 'num' }, `${x.photos}장`), h('span', { class: 'num' }, `${Math.round(Number(x.poster_share) * 100)}%`))))),
        panel('한 사람이 들어간 룸', null, hbars([['없음', rpu['0'], s.members], ['1개', rpu['1'], s.members], ['2개', rpu['2'], s.members], ['3개 이상', rpu['3+'], s.members]])),
        panel('그 밖에', null, h('div', { class: 'list' },
          h('div', {}, h('span', { class: 'grow' }, '사진에 한 줄 붙임'), h('span', {}, h('b', {}, pct(s.message_share.with, s.message_share.all)), h('span', { class: 'small faint' }, ` ${s.message_share.with}/${s.message_share.all}장`))),
          h('div', {}, h('span', { class: 'grow' }, '프로필 사진 있음'), ratio(s.profile_photo, s.members)),
          h('div', {}, h('span', { class: 'grow' }, '반응'), h('span', {}, emoji.length === 0 ? h('span', { class: 'faint' }, '없음')
            : emoji.map(([e, n]) => h('span', { class: 'emo' }, e, h('span', { class: 'small faint' }, ` ${pct(n, emojiTotal)}`))))))))),
  );
}

const SUSPEND_ASK = (name) =>
  `${name}님의 이용을 정지할까요?\n정지하면 아무것도 보거나 올릴 수 없고, 그 사람이 만든 초대 링크는 없어지며, 방장인 룸은 다른 멤버에게 넘어가요. 정지를 풀어도 링크와 방장은 돌아오지 않아요.`;

const LOG = {
  'resolve_report:keep': '신고 문제없음',
  'resolve_report:remove': '신고 사진 삭제',
  suspend: '이용 정지',
  unsuspend: '정지 풀기',
  'switch:upload_blocked=true': '업로드 중지 켬',
  'switch:upload_blocked=false': '업로드 중지 끔',
  'switch:signup_limited=true': '가입·초대 제한 켬',
  'switch:signup_limited=false': '가입·초대 제한 끔',
  'switch:admin_browse=true': '관리자 사진 보기 켬',
  'switch:admin_browse=false': '관리자 사진 보기 끔',
  'auto_switch:upload_blocked=true': '자동: 업로드 중지 켬',
  'auto_switch:signup_limited=true': '자동: 가입·초대 제한 켬',
};
function logText(l) {
  const what = LOG[l.action] ?? l.action;
  if (l.target_name) return `${what} · ${l.target_name}`;
  if (l.action.startsWith('auto_switch') && l.target) return `${what} (${l.target})`;
  return what;
}

// ---------- 비밀번호 바꾸기 ----------

function passwordView() {
  const a = h('input', { type: 'password', placeholder: '새 비밀번호 (12자 이상)', autocomplete: 'new-password' });
  const b = h('input', { type: 'password', placeholder: '한 번 더', autocomplete: 'new-password' });
  const err = h('div', { class: 'error' });
  const form = h('form', { class: 'login', onsubmit: async (e) => {
    e.preventDefault();
    if (a.value.length < 12) return (err.textContent = '12자 이상으로 정해 주세요.');
    if (a.value !== b.value) return (err.textContent = '두 칸이 달라요.');
    const { error } = await sb.auth.updateUser({ password: a.value });
    if (error) return (err.textContent = say(error));
    toast('비밀번호를 바꿨어요');
    route();
  } }, h('h1', {}, '비밀번호 바꾸기'), a, b, err, h('button', { type: 'submit' }, '바꾸기'), h('button', { type: 'button', class: 'plain', onclick: route }, '취소'));
  app.replaceChildren(form);
  a.focus();
}

// 스크롤 영역 아래에 더 볼 게 있으면 아래쪽을 흐리게(칸 끝에서 뚝 잘려 보이지 않게)
const SCROLLERS = '.cols > div, .rside, .list.cap, .table.scroll';
function markMore(el) {
  const more = el.scrollHeight - el.scrollTop - el.clientHeight > 2;
  el.classList.toggle('more', more && getComputedStyle(el).overflowY !== 'visible');
}
const sized = new ResizeObserver((xs) => xs.forEach((x) => markMore(x.target)));
new MutationObserver(() => {
  for (const el of app.querySelectorAll(SCROLLERS)) {
    if (el.dataset.fade) { markMore(el); continue; }
    el.dataset.fade = '1';
    el.addEventListener('scroll', () => markMore(el), { passive: true });
    sized.observe(el);
    markMore(el);
  }
}).observe(app, { childList: true, subtree: true });

start();
