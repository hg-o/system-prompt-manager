/**
 * Image Prompt Manager - Google Apps Script 웹 앱 (화면 + 서버)
 *
 * 프로젝트 파일: Code.gs, Index.html, Stylesheet.html, ImageScript.html, AppScript.html
 *   (html 파일들은 저장소의 build_gas.py 가 index.html, style.css, image.js, app.js 에서 만든다. 직접 고치지 않는다)
 *
 * 저장하는 곳
 *   스프레드시트 database  시트 = 테이블: users, versions, designs, experiments, comparisons, comparison_images, votes, opinions, byk_subs, tickets
 *   Drive 폴더 file        실험 설계안 파일 (html, pptx, pdf, word)
 *   Drive 폴더 image       비교 이미지 (png, jpg, jpeg)
 *
 * 처음 한 번: 편집기에서 setup 함수를 실행해 권한을 승인하고 시트 머리글을 만든다.
 * 화면에서는 google.script.run.api(action, payload, token) 하나로 서버를 부른다.
 */

const SPREADSHEET_ID = '1DZaLuzsIrT3cKZqDXv-Z65bEuGMi1Vah8TchlGrsahg';
const FILE_FOLDER_ID = '1fIqCf20F-NU1eT7OnYY6yZpVYuYDhH7A';
const IMAGE_FOLDER_ID = '1f2X-d1rG5I85hYI8r-YNuNzE3MNOdieq';
const APP_NAME = 'Image Prompt Manager';
// 웹 앱 주소 (…/exec). '링크 공유'로 만드는 주소의 앞부분이다. 새 배포를 만들어 주소가 바뀌면 이 값도 바꾼다.
// 비워 두면 Apps Script 가 알려 주는 주소를 쓴다 (배포 방식에 따라 /dev 주소가 나올 수 있어 직접 적어 두었다).
const APP_URL = 'https://script.google.com/a/macros/webtoon.com/s/AKfycbyJc5ZgXd7Jk5FWyN-SM906j4S5nTmPe5Ev6bbNwc78QeNRk8Cf06eXIZKpbLXGiy8F/exec';
// 배포 버전. 코드를 고칠 때마다 올린다. build_gas.py 가 이 값을 html 파일 네 개에도 찍어 넣고,
// 화면(로그인 화면 아래, 사이드바 아래)은 다섯 파일의 버전이 모두 같은지 보여준다 (붙여 넣지 않은 파일을 찾는 용도).
const SERVER_VERSION = '2026-12-03.1';

const ROLES = ['Editor', 'Viewer']; // 권한 신청에서 고를 수 있는 권한
const EDIT_ROLES = ['Editor', 'Admin']; // 내용을 고칠 수 있는 권한. Admin 은 여기에 더해 최종 선택·최종 확정, 계정 권한 지정, BYK 항목 관리, 휴지통 비우기를 한다
const EMAIL_RE = /^[^\s@]+@webtoon\.com$/; // 아이디는 @webtoon.com 회사 이메일만
const SESSION_DAYS = 7; // 로그인 유지 기간
const CELL_MAX = 50000; // 시트 한 칸에 들어가는 최대 글자 수
const LOCK_SECONDS = 75; // 수정 잠금이 저절로 풀리는 시간. 화면이 20초마다 이어 가므로, 창을 닫거나 연결이 끊기면 늦어도 이 시간 뒤에 풀린다

const STATUSES = ['design', 'draft', 'testing', 'done', 'final'];
const LETTERS = 'ABCDEFGHIJ'.split('');
const FINAL = 'Final';
// BYK 하위 항목의 처음 목록. 실제 목록은 byk_subs 시트에 있고 Admin 이 추가·이름 변경·삭제한다
const DEFAULT_BYK_SUBS = [
  'INPUT_SAFETY_CHECK', 'CHARACTER_EXTRACTION', 'COVER_ENHANCE', 'SNAPSHOT_ENHANCE', 'RETRIEVAL_QUERY',
  'COVER_IMAGE_GEN', 'SNAPSHOT_IMAGE_GEN', 'SNAPSHOT_CONTINUITY', 'IMAGE_VALIDATOR', 'IMAGE_SAFETY_CHECK',
];
const IMAGE_EXT_RE = /\.(png|jpe?g)$/i;
const DESIGN_EXT_RE = /\.(html?|pptx|pdf|docx?)$/i;

// 테이블(시트)과 열. 시트가 없거나 머리글이 없으면 자동으로 만든다.
const TABLES = {
  // deleted_at / deleted_by / deleted_label: 휴지통. deleted_at 이 채워져 있으면 휴지통에 있는 것이다 (label = 삭제 당시 이름)
  versions: ['id', 'tab', 'sub', 'no', 'status', 'created_at', 'updated_at', 'confirmed_at', 'main_design_id', 'final_experiment_id', 'deleted_at', 'deleted_by', 'deleted_label', 'vote_criteria'],
  // images: 직접 작성한 설계안에 붙인 이미지 목록(JSON) [{ name, url: "drive:<파일 ID>" }]. 최대 DESIGN_IMAGES_MAX 장, 파일은 Drive 의 image 폴더
  designs: ['id', 'version_id', 'sort_order', 'type', 'saved', 'created_at', 'file_name', 'file_url', 'title', 'purpose', 'body', 'deleted_at', 'deleted_by', 'deleted_label', 'images'],
  experiments: ['id', 'version_id', 'letter', 'saved', 'source_experiment_id', 'title', 'purpose', 'format', 'example', 'prompt', 'deleted_at', 'deleted_by', 'deleted_label'],
  comparisons: ['id', 'version_id', 'no', 'character', 'prompt', 'deleted_at', 'deleted_by', 'deleted_label'],
  comparison_images: ['id', 'comparison_id', 'experiment_id', 'name', 'url', 'prompt'], // url 이 비고 prompt 만 있는 행도 있다 (이미지를 올리기 전에 개별 프롬프트만 적은 경우)
  votes: ['id', 'comparison_id', 'experiment_id', 'user_id', 'name', 'at'],
  opinions: ['id', 'comparison_id', 'user_id', 'name', 'text', 'at'],
  byk_subs: ['id', 'name', 'sort_order', 'deleted_at', 'deleted_by'], // BYK 하위 항목. versions.sub 에는 이 name 이 들어간다 (이름을 바꾸면 함께 바꾼다)
};
// Ticket (누구나 제출, Admin 이 확인). 프롬프트 저장(sync)과 무관하므로 TABLES 에 넣지 않는다:
// readAll_ / writeAll_ 이 이 시트를 읽거나 다시 쓰지 않고, 티켓은 한 줄 추가·한 칸 수정으로만 바뀐다.
// images: 첨부 이미지 목록을 JSON 으로 적는다 [{ name, url: "drive:<파일 ID>" }] (최대 TICKET_IMAGES_MAX 장, 파일은 Drive 의 image 폴더)
const TICKET_COLUMNS = ['id', 'user_id', 'name', 'title', 'priority', 'content', 'created_at', 'checked_at', 'checked_by', 'done_at', 'done_by', 'images'];
const TICKET_IMAGES_MAX = 10;
const DESIGN_IMAGES_MAX = 10;
const VOTE_CRITERIA_MAX = 100; // 의견수렴중의 '투표 기준' (한 줄)
const TICKET_PRIORITIES = ['매우 높음', '높음', '중간', '낮음', '매우 낮음'];
const TICKET_TITLE_MAX = 100;
const TICKET_CONTENT_MAX = 1000;
// users 시트의 열. 이미 있는 머리글 이름(ID, permission)도 같은 열로 본다.
const USER_COLUMNS = ['name', 'id', 'password_hash', 'salt', 'role', 'activate', 'requested_at'];
const USER_ALIASES = { permission: 'role' };

/** 웹 앱 주소로 들어오면 화면(Index.html)을 띄운다. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Index.html 에서 Stylesheet, ImageScript, AppScript 를 끼워 넣는다. */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** 처음 한 번 편집기에서 실행한다: 권한 승인, 시트 머리글 만들기, 폴더 접근 확인. */
function setup() {
  Object.keys(TABLES).forEach(function (name) { readTable_(name); });
  userColumns_(usersSheet_());
  subsTable_();
  readTable_('tickets');
  secret_();
  const names = [DriveApp.getFolderById(FILE_FOLDER_ID).getName(), DriveApp.getFolderById(IMAGE_FOLDER_ID).getName()];
  console.log('준비 완료. 시트: users, ' + Object.keys(TABLES).join(', ') + ', tickets / 폴더: ' + names.join(', '));
}

/** 화면에서 google.script.run.api(action, payload, token) 로 부르는 함수 */
function api(action, payload, token) {
  try {
    payload = payload || {};
    if (action === 'login') return login_(payload);
    if (action === 'signup') return signup_(payload);
    if (action === 'version') return { ok: true, version: SERVER_VERSION, url: appUrl_() };

    // 토큰이 맞아도 그 사이에 권한이나 승인 상태가 바뀌었으면 바로 로그아웃시킨다
    const tokenUser = verifyToken_(token);
    const user = tokenUser && currentUser_(tokenUser);
    if (!user) return { ok: false, auth: true, message: tokenUser ? '권한이 변경되었습니다. 다시 로그인해 주세요.' : '로그인이 만료되었습니다. 다시 로그인해 주세요.' };
    // 화면(브라우저 창)마다 다른 번호. 같은 사람이 창 두 개를 열어도 서로 다른 곳에서 고치는 것으로 본다 (수정 잠금)
    user.sid = String(payload.sid || '').slice(0, 40);
    const editor = EDIT_ROLES.indexOf(user.role) !== -1;
    const admin = user.role === 'Admin';
    const denied = { ok: false, message: '권한이 없습니다.' };

    switch (action) {
      case 'loadArea': return loadArea_(payload, user);
      case 'poll': return poll_(payload, user);
      case 'sync': return editor ? sync_(payload, user) : denied;
      case 'lock': return editor ? lock_(payload, user) : denied;
      case 'unlock': return unlock_(payload, user);
      case 'upload': return editor ? upload_(payload) : denied;
      case 'vote': return vote_(payload, user);
      case 'opinion': return opinion_(payload, user);
      case 'fileData': return fileData_(payload);
      case 'changePassword': return changePassword_(payload, user);
      case 'listTrash': return editor ? listTrash_(payload) : denied;
      case 'restore': return editor ? restore_(payload, user) : denied;
      case 'emptyTrash': return admin ? emptyTrash_(payload, user) : denied;
      case 'listSubs': return listSubs_(user);
      case 'editSub': return admin ? editSub_(payload, user) : denied;
      case 'listUsers': return admin ? listUsers_() : denied;
      case 'setPermission': return admin ? setPermission_(payload, user) : denied;
      case 'createTicket': return createTicket_(payload, user); // 모든 권한
      case 'ticketImage': return upload_({ kind: 'image', name: payload.name, mime: payload.mime, data: payload.data }); // 티켓에 붙일 이미지 (모든 권한, image 폴더)
      case 'listTickets': return admin ? listTickets_() : denied;
      case 'setTicket': return admin ? setTicket_(payload, user) : denied;
      default: return { ok: false, message: '알 수 없는 요청입니다.' };
    }
  } catch (err) {
    console.error(err);
    return { ok: false, message: (err && err.userMessage) || '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
  }
}

/** 웹 앱 주소 (…/exec). 화면이 iframe 안에 있어 스스로 알 수 없으므로 서버가 알려 준다. */
function appUrl_() {
  if (APP_URL) return APP_URL;
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (e) {
    return '';
  }
}

function fail_(message) {
  const err = new Error(message);
  err.userMessage = message;
  return err;
}

// ---------- 권한 신청 / 로그인 ----------
function signup_(b) {
  const name = String(b.name || '').trim();
  const id = String(b.id || '').trim().toLowerCase();
  const password = String(b.password || '');
  const role = String(b.role || '');

  if (!name || name.length > 100) return { ok: false, field: 'name', message: '이름은 1~100자로 입력해 주세요.' };
  if (!EMAIL_RE.test(id)) return { ok: false, field: 'id', message: '@webtoon.com 이메일 주소만 사용할 수 있습니다.' };
  if (weakPassword_(password)) {
    return { ok: false, field: 'password', message: '영문, 숫자, 기호를 모두 포함해 8자 이상 입력해 주세요.' };
  }
  if (ROLES.indexOf(role) === -1) return { ok: false, field: 'role', message: '권한을 선택해 주세요.' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = usersSheet_();
    const col = userColumns_(sheet);
    if (findUser_(sheet, col, id)) return { ok: false, field: 'id', message: '이미 등록(신청)된 아이디입니다.' };

    const salt = Utilities.getUuid();
    const row = new Array(sheet.getLastColumn()).fill('');
    row[col.name] = safe_(name);
    row[col.id] = id;
    row[col.password_hash] = hash_(password, salt);
    row[col.salt] = salt;
    row[col.role] = role;
    row[col.activate] = ''; // 빈 칸 = 승인 대기. 관리자가 TRUE(승인) / FALSE(반려)로 바꾼다
    row[col.requested_at] = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    sheet.appendRow(row);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function login_(b) {
  const id = String(b.id || '').trim().toLowerCase();
  const password = String(b.password || '');
  const fail = { ok: false, message: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  if (!id || !password) return fail;

  const sheet = usersSheet_();
  const col = userColumns_(sheet);
  const found = findUser_(sheet, col, id);
  if (!found) return fail;
  const row = found.values;

  if (!checkPassword_(sheet, col, found, password)) return fail;

  // 승인 상태는 아이디·비밀번호가 맞을 때만 알려 준다
  const activate = String(row[col.activate]).trim().toUpperCase();
  if (activate === 'FALSE') return { ok: false, status: 'rejected' };
  if (activate !== 'TRUE') return { ok: false, status: 'pending' };

  const user = { id: id, name: unsafe_(String(row[col.name])), role: roleOf_(row[col.role]) };
  return { ok: true, user: user, token: makeToken_(user) };
}

function roleOf_(value) {
  const given = String(value).trim();
  return ROLES.concat(EDIT_ROLES).indexOf(given) === -1 ? 'Viewer' : given;
}

/** 토큰의 사용자가 지금도 승인 상태이고 권한이 그대로인지 시트에서 확인한다. 아니면 null (화면은 로그아웃된다). */
function currentUser_(tokenUser) {
  // 요청마다 부르므로 시트를 한 번만 읽는다. 머리글이 다 갖춰지지 않은 시트(처음)면 예전 방식대로 머리글을 채우며 읽는다
  let col = null;
  let found = null;
  const all = sheet_('users').getDataRange().getValues();
  const header = all[0].map(function (h) {
    const key = String(h).trim().toLowerCase();
    return USER_ALIASES[key] || key;
  });
  if (USER_COLUMNS.every(function (h) { return header.indexOf(h) !== -1; })) {
    col = {};
    USER_COLUMNS.forEach(function (h) { col[h] = header.indexOf(h); });
    for (let i = 1; i < all.length && !found; i++) {
      if (String(all[i][col.id]).trim().toLowerCase() === tokenUser.id) found = { values: all[i], rowIndex: i + 1 };
    }
  } else {
    const sheet = usersSheet_();
    col = userColumns_(sheet);
    found = findUser_(sheet, col, tokenUser.id);
  }
  if (!found) return null;
  if (String(found.values[col.activate]).trim().toUpperCase() !== 'TRUE') return null;
  if (roleOf_(found.values[col.role]) !== tokenUser.role) return null;
  return { id: tokenUser.id, name: unsafe_(String(found.values[col.name])), role: tokenUser.role };
}

/**
 * 비밀번호가 맞는지 확인한다.
 * password 칸에 글이 있으면 그것이 지금 비밀번호다 (관리자가 시트에 직접 적은 새 계정, 또는 비밀번호 재설정).
 * 맞으면 해시로 바꿔 저장하고 password 칸을 비운다. 칸이 비어 있으면 저장된 해시와 비교한다.
 */
function checkPassword_(sheet, col, found, password) {
  const row = found.values;
  const plain = col.password === undefined ? '' : String(row[col.password]);
  if (plain) {
    if (plain !== password) return false;
    setPassword_(sheet, col, found.rowIndex, password);
    return true;
  }
  return !!String(row[col.password_hash]) && hash_(password, String(row[col.salt])) === String(row[col.password_hash]);
}

/** 비밀번호를 해시로 저장하고 password 칸(있으면)을 비운다. */
function setPassword_(sheet, col, rowIndex, password) {
  const salt = Utilities.getUuid();
  sheet.getRange(rowIndex, col.password_hash + 1).setValue(hash_(password, salt));
  sheet.getRange(rowIndex, col.salt + 1).setValue(salt);
  if (col.password !== undefined) sheet.getRange(rowIndex, col.password + 1).setValue('');
}

function weakPassword_(password) {
  return password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password);
}

/** 로그인한 사람이 자기 비밀번호를 바꾼다. payload: { current, next } */
function changePassword_(p, user) {
  const current = String(p.current || '');
  const next = String(p.next || '');
  if (weakPassword_(next)) return { ok: false, field: 'next', message: '영문, 숫자, 기호를 모두 포함해 8자 이상 입력해 주세요.' };
  if (next === current) return { ok: false, field: 'next', message: '현재 비밀번호와 다른 비밀번호를 입력해 주세요.' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = usersSheet_();
    const col = userColumns_(sheet);
    const found = findUser_(sheet, col, user.id);
    if (!found || !checkPassword_(sheet, col, found, current)) return { ok: false, field: 'current', message: '현재 비밀번호가 올바르지 않습니다.' };
    setPassword_(sheet, col, found.rowIndex, next);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function usersSheet_() {
  const sheet = sheet_('users');
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, USER_COLUMNS.length).setValues([USER_COLUMNS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** 머리글 이름으로 열 위치(0부터)를 찾는다. 없는 열은 오른쪽 끝에 추가한다. */
function userColumns_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const header = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    const key = String(h).trim().toLowerCase();
    return USER_ALIASES[key] || key;
  });
  const col = {};
  USER_COLUMNS.forEach(function (h) {
    let idx = header.indexOf(h);
    if (idx === -1) {
      idx = header.length;
      header.push(h);
      sheet.getRange(1, idx + 1).setValue(h).setFontWeight('bold');
    }
    col[h] = idx;
  });
  // 관리자가 직접 적는 password 열 (있을 때만). 로그인하면 해시로 옮기고 비운다
  if (header.indexOf('password') !== -1) col.password = header.indexOf('password');
  return col;
}

/** 아이디로 계정 행을 찾는다 → { values, rowIndex(시트의 행 번호) } 또는 null */
function findUser_(sheet, col, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][col.id]).trim().toLowerCase() === id) return { values: values[i], rowIndex: i + 2 };
  }
  return null;
}

function hash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + password, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// ---------- 로그인 토큰 ----------
// 로그인하면 서명한 토큰을 내려 주고, 이후 요청마다 토큰으로 사용자를 확인한다 (화면이 보낸 이름·권한은 믿지 않는다).
function secret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('TOKEN_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('TOKEN_SECRET', secret);
  }
  return secret;
}

function sign_(body) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret_()));
}

function makeToken_(user) {
  const data = { id: user.id, name: user.name, role: user.role, exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000 };
  const body = Utilities.base64EncodeWebSafe(JSON.stringify(data), Utilities.Charset.UTF_8);
  return body + '.' + sign_(body);
}

function verifyToken_(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || sign_(parts[0]) !== parts[1]) return null;
  try {
    const data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8'));
    if (!data.id || !(data.exp > Date.now())) return null;
    return { id: data.id, name: data.name, role: data.role };
  } catch (e) {
    return null;
  }
}

// ---------- 시트 읽기 / 쓰기 ----------
let book = null;
function book_() {
  if (!book) book = SpreadsheetApp.openById(SPREADSHEET_ID);
  return book;
}

// 이름으로 시트를 찾는다 (없으면 만든다). 시트 목록은 요청 하나에서 한 번만 받아 온다
let sheetByName = null;
function sheet_(name) {
  if (!sheetByName) {
    sheetByName = {};
    book_().getSheets().forEach(function (s) { sheetByName[s.getName()] = s; });
  }
  if (!sheetByName[name]) sheetByName[name] = book_().insertSheet(name);
  return sheetByName[name];
}

/** =, +, -, @ 로 시작하는 글이 수식으로 실행되지 않게 앞에 ' 를 붙인다. 읽을 때는 뗀다. */
function safe_(v) {
  const s = v === null || v === undefined ? '' : String(v);
  if (s.length > CELL_MAX) throw fail_('한 칸에 저장할 수 있는 글자 수(' + CELL_MAX + '자)를 넘었습니다.');
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}
function unsafe_(s) {
  return /^'[=+\-@']/.test(s) ? s.slice(1) : s;
}

function cell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return unsafe_(v === null || v === undefined ? '' : String(v));
}

/** 테이블을 읽는다 → { sheet, header, rows: [{열 이름: 글}] }. 모든 값은 글(문자열)로 다룬다. */
function readTable_(name) {
  const sheet = sheet_(name);
  const want = name === 'tickets' ? TICKET_COLUMNS : TABLES[name];
  // 머리글과 내용을 한 번에 읽는다 (시트마다 서버 호출 한 번). 빈 시트는 빈 칸 하나로 온다
  const all = sheet.getDataRange().getValues();
  let header = all[0].map(function (h) { return String(h).trim(); });
  if (!header.some(function (h) { return want.indexOf(h) !== -1; })) header = []; // 우리 머리글이 아니면 새로 쓴다
  const missing = want.filter(function (h) { return header.indexOf(h) === -1; });
  if (missing.length) {
    header = header.concat(missing);
    sheet.getRange(1, 1, sheet.getMaxRows(), Math.max(header.length, sheet.getMaxColumns())).setNumberFormat('@'); // 날짜·숫자로 바뀌지 않게 모두 일반 글로
    sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  const rows = [];
  all.slice(1).forEach(function (values) {
    const row = {};
    header.forEach(function (h, i) { if (h) row[h] = cell_(values[i]); });
    if (row.id) rows.push(row);
  });
  return { sheet: sheet, header: header, rows: rows };
}

/** 테이블 전체를 rows 로 바꿔 쓴다. */
function writeTable_(table, rows) {
  const sheet = table.sheet;
  const header = table.header;
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
  if (!rows.length) return;
  const values = rows.map(function (row) {
    return header.map(function (h) { return safe_(row[h]); });
  });
  if (sheet.getMaxRows() < values.length + 1) sheet.insertRowsAfter(sheet.getMaxRows(), values.length + 1 - sheet.getMaxRows());
  sheet.getRange(2, 1, values.length, header.length).setNumberFormat('@').setValues(values);
}

function readAll_() {
  const db = {};
  Object.keys(TABLES).forEach(function (name) { db[name] = readTable_(name); });
  return db;
}

function newId_(prefix) {
  return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function today_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

// ---------- 영역 (Feature / Gen Prompt / BYK 의 하위 항목) ----------
const str_ = function (v) { return v === null || v === undefined ? '' : String(v); };
const alive_ = function (r) { return !r.deleted_at; };
const validId_ = function (id) { return /^[A-Za-z0-9_-]{4,40}$/.test(str_(id)); };

function now_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
}

/** BYK 하위 항목 표. 한 줄도 없으면(처음) 기본 10개를 넣는다. */
function subsTable_() {
  const table = readTable_('byk_subs');
  if (!table.rows.length) {
    table.rows = DEFAULT_BYK_SUBS.map(function (name, i) {
      return { id: newId_('sub'), name: name, sort_order: String(i + 1), deleted_at: '', deleted_by: '' };
    });
    writeTable_(table, table.rows);
  }
  return table;
}

/** 화면의 영역 키("feature", "gen-prompt", "byk/COVER_ENHANCE")를 tab, sub 로 나눈다. */
function area_(key) {
  const text = str_(key);
  const cut = text.indexOf('/');
  const tab = cut === -1 ? text : text.slice(0, cut);
  const sub = cut === -1 ? '' : text.slice(cut + 1);
  let ok = (tab === 'feature' || tab === 'gen-prompt') && !sub;
  if (tab === 'byk' && sub) ok = subsTable_().rows.some(function (s) { return alive_(s) && s.name === sub; });
  if (!ok) throw fail_('알 수 없는 화면입니다. 화면을 새로고침해 주세요.');
  return { tab: tab, sub: sub };
}
const inArea_ = function (area) {
  return function (v) { return v.tab === area.tab && (v.sub || '') === area.sub; };
};

// 영역마다 내용이 바뀔 때 1씩 올라가는 번호. 화면이 최신 내용을 다시 받아야 하는지 확인하는 데 쓴다.
function getRev_(key) {
  return Number(PropertiesService.getScriptProperties().getProperty('rev:' + key) || 0);
}
function bumpRev_(key) {
  const rev = getRev_(key) + 1;
  PropertiesService.getScriptProperties().setProperty('rev:' + key, String(rev));
  return rev;
}

function by_(rows, field) {
  const map = {};
  rows.forEach(function (r) { (map[r[field]] = map[r[field]] || []).push(r); });
  return map;
}
const num_ = function (a, b, f) { return Number(a[f]) - Number(b[f]); };

/** 시트의 행들로 화면이 쓰는 버전 목록(image.js 의 state 구조)을 만든다. 휴지통에 있는 것(deleted_at)은 뺀다. */
function buildVersions_(db, area) {
  const designs = by_(db.designs.rows.filter(alive_), 'version_id');
  const experiments = by_(db.experiments.rows.filter(alive_), 'version_id');
  const comparisons = by_(db.comparisons.rows.filter(alive_), 'version_id');
  const images = by_(db.comparison_images.rows, 'comparison_id');
  const votes = by_(db.votes.rows, 'comparison_id');
  const opinions = by_(db.opinions.rows, 'comparison_id');

  return db.versions.rows
    .filter(function (v) { return alive_(v) && inArea_(area)(v); })
    .sort(function (a, b) { return num_(a, b, 'no'); })
    .map(function (v, i) {
      const exps = experiments[v.id] || [];
      const letterOf = {};
      exps.forEach(function (e) { letterOf[e.id] = e.letter; });
      const toExp = function (e) {
        return { id: e.id, letter: e.letter, saved: e.saved || 'saved', title: e.title, purpose: e.purpose, format: e.format, example: e.example, prompt: e.prompt || '' };
      };
      const finalRow = exps.filter(function (e) { return e.letter === FINAL; })[0];
      const final = finalRow ? toExp(finalRow) : null;
      if (final) final.source = letterOf[finalRow.source_experiment_id] || '';
      return {
        id: v.id,
        no: i + 1,
        status: STATUSES.indexOf(v.status) === -1 ? 'design' : v.status,
        createdAt: v.created_at,
        updatedAt: v.updated_at,
        confirmedAt: v.confirmed_at || null,
        mainDesign: v.main_design_id || null,
        voteCriteria: str_(v.vote_criteria),
        finalLetter: (v.final_experiment_id && letterOf[v.final_experiment_id]) || null,
        designs: (designs[v.id] || []).sort(function (a, b) { return num_(a, b, 'sort_order'); }).map(function (d) {
          return d.type === 'file'
            ? { id: d.id, type: 'file', saved: 'saved', createdAt: d.created_at, file: { name: d.file_name, url: d.file_url } }
            : { id: d.id, type: 'text', saved: d.saved || 'saved', createdAt: d.created_at, file: null, title: d.title, purpose: d.purpose, body: d.body, images: parseImageList_(d.images) };
        }),
        experiments: exps
          .filter(function (e) { return e.letter !== FINAL; })
          .sort(function (a, b) { return LETTERS.indexOf(a.letter) - LETTERS.indexOf(b.letter); })
          .map(toExp),
        final: final,
        comparisons: (comparisons[v.id] || []).sort(function (a, b) { return num_(a, b, 'no'); }).map(function (c) {
          return comparisonOut_(c, images[c.id] || [], votes[c.id] || [], opinions[c.id] || [], letterOf);
        }),
      };
    });
}

function comparisonOut_(c, images, votes, opinions, letterOf) {
  const imageMap = {};
  const promptMap = {};
  images.forEach(function (img) {
    const letter = letterOf[img.experiment_id];
    if (!letter || letter === FINAL) return;
    if (img.url) imageMap[letter] = { name: img.name, url: img.url };
    if (img.prompt) promptMap[letter] = img.prompt;
  });
  return {
    id: c.id,
    character: c.character,
    prompt: c.prompt,
    images: imageMap,
    prompts: promptMap,
    votes: votesOut_(votes, letterOf),
    opinions: opinionsOut_(opinions),
  };
}
function votesOut_(votes, letterOf) {
  return votes
    .filter(function (x) { return letterOf[x.experiment_id] && letterOf[x.experiment_id] !== FINAL; })
    .map(function (x) { return { letter: letterOf[x.experiment_id], userId: x.user_id, name: x.name, at: x.at }; });
}
function opinionsOut_(opinions) {
  return opinions.map(function (x) { return { userId: x.user_id, name: x.name, text: x.text, at: x.at }; });
}

/**
 * 번호를 다시 매긴다 (휴지통에 있는 것은 빼고): 버전 V1.., 실험안 A.., 비교 이미지 1.., 설계안 순서.
 * 새로 들어온 행은 맨 뒤 번호가 된다 (버전·비교 이미지는 큰 no, 실험안은 빈 letter + _ord).
 */
function renumber_(db, area) {
  const versions = db.versions.rows.filter(function (v) { return alive_(v) && inArea_(area)(v); }).sort(function (a, b) { return num_(a, b, 'no'); });
  const ids = {};
  versions.forEach(function (v, i) { v.no = String(i + 1); ids[v.id] = true; });
  const group = function (rows) { return by_(rows.filter(function (r) { return alive_(r) && ids[r.version_id]; }), 'version_id'); };
  const exps = group(db.experiments.rows.filter(function (e) { return e.letter !== FINAL; }));
  const cmps = group(db.comparisons.rows);
  const designs = group(db.designs.rows);
  const order = function (e) { return e.letter ? LETTERS.indexOf(e.letter) : 100 + Number(e._ord || 0); };
  Object.keys(exps).forEach(function (vid) {
    exps[vid].sort(function (a, b) { return order(a) - order(b); }).forEach(function (e, i) { e.letter = LETTERS[i]; });
  });
  Object.keys(cmps).forEach(function (vid) {
    cmps[vid].sort(function (a, b) { return num_(a, b, 'no'); }).forEach(function (c, i) { c.no = String(i + 1); });
  });
  Object.keys(designs).forEach(function (vid) {
    designs[vid].sort(function (a, b) { return num_(a, b, 'sort_order'); }).forEach(function (d, i) { d.sort_order = String(i + 1); });
  });
  // 대표 설계안: 없거나 지워졌으면 가장 최근 설계안으로
  versions.forEach(function (v) {
    const list = designs[v.id] || [];
    if (!list.some(function (d) { return d.id === v.main_design_id; })) v.main_design_id = list.length ? list[0].id : '';
  });
  return versions;
}

function writeAll_(db) {
  Object.keys(TABLES).forEach(function (name) { writeTable_(db[name], db[name].rows); });
  SpreadsheetApp.flush();
}

function loadArea_(p, user) {
  const area = area_(p.tab);
  return { ok: true, rev: getRev_(p.tab), versions: buildVersions_(readAll_(), area), locks: locksOut_(p.tab, user) };
}

/** 화면이 주기적으로 부른다. 저장 번호(rev)가 화면이 아는 것과 다르면 최신 내용도 함께 준다. payload: { tab, rev } */
function poll_(p, user) {
  const area = area_(p.tab);
  const rev = getRev_(p.tab);
  const out = { ok: true, rev: rev, locks: locksOut_(p.tab, user) };
  if (Number(p.rev) !== rev) out.versions = buildVersions_(readAll_(), area);
  return out;
}

// ---------- 수정 잠금 ----------
// 누군가 고치고 있는 대상(실험안, 직접 작성 설계안, 비교 이미지, Vn-Final)은 다른 사람이 고칠 수 없다.
// 스크립트 속성 lock:<대상 id> = { u: 아이디, s: 창 번호, n: 이름, t: 만료 시각, tab }. 화면이 이어 가지 않으면 LOCK_SECONDS 뒤에 풀린다.
// 만료된 기록은 바로 지우지 않고 '마지막으로 잡았던 창'의 기록으로 남겨 둔다: 그 사이 아무도 잡지 않았으면 같은 창이 이어 갈 수 있다(renew).
// 같은 사람이 다른 창에서 들어오면 잠금을 넘겨받는다(예: 창을 닫고 다시 들어온 경우). 넘겨준 창은 이어 가기에 실패해 수정 화면이 닫힌다.
const LOCK_PREFIX = 'lock:';
const LOCK_RECORD_MS = 24 * 60 * 60 * 1000; // 만료된 기록을 남겨 두는 시간

function parseLock_(raw) {
  try {
    return (raw && JSON.parse(raw)) || null;
  } catch (e) {
    return null;
  }
}
const active_ = function (l) { return !!l && l.t > Date.now(); };
// 내 잠금 = 같은 사람이 같은 창에서 건 잠금. 같은 사람이라도 다른 창(다른 기기)에서 건 잠금은 남의 잠금으로 본다
const mine_ = function (l, user) { return l.u === user.id && (l.s || '') === (user.sid || ''); };
const lockName_ = function (l, user) { return l.u === user.id ? l.n + '(다른 창)' : l.n; };

/** 그 대상에 지금 걸려 있는 잠금 (만료됐으면 null) */
function lockOf_(id) {
  const l = parseLock_(PropertiesService.getScriptProperties().getProperty(LOCK_PREFIX + id));
  return active_(l) ? l : null;
}

/** 저장된 잠금 기록 전부 → [{ id, key, lock(읽지 못하면 null) }] */
function lockRecords_(props) {
  const all = props.getProperties();
  return Object.keys(all)
    .filter(function (key) { return key.indexOf(LOCK_PREFIX) === 0; })
    .map(function (key) { return { id: key.slice(LOCK_PREFIX.length), key: key, lock: parseLock_(all[key]) }; });
}

/** 지금 남이 걸어 둔 잠금 전부 → { 대상 id: { n: 이름, tab } } */
function othersLocks_(user) {
  const out = {};
  lockRecords_(PropertiesService.getScriptProperties()).forEach(function (r) {
    if (active_(r.lock) && !mine_(r.lock, user)) out[r.id] = { n: lockName_(r.lock, user), tab: r.lock.tab };
  });
  return out;
}

/**
 * 그 영역에서 지금 걸려 있는 잠금 → [{ id, name, mine, self }]. 만료된 지 하루가 넘은 기록은 지운다.
 * mine: 이 창이 건 잠금. self: 같은 사람이 건 잠금(다른 창 포함. 들어가면 넘겨받을 수 있다)
 */
function locksOut_(tab, user) {
  const props = PropertiesService.getScriptProperties();
  const out = [];
  lockRecords_(props).forEach(function (r) {
    const l = r.lock;
    if (!l || !(l.t > Date.now() - LOCK_RECORD_MS)) return props.deleteProperty(r.key);
    if (active_(l) && l.tab === tab) out.push({ id: r.id, name: lockName_(l, user), mine: mine_(l, user), self: l.u === user.id });
  });
  return out;
}

/**
 * 잠금을 얻거나(들어갈 때) 이어 간다(renew: 20초마다). payload: { tab, id, renew }
 *   얻기: 다른 사람이 잡고 있으면 { ok: false, locked: true, name, message }. 같은 사람의 다른 창이 잡고 있으면 넘겨받는다.
 *   이어 가기: 마지막으로 잡은 것이 이 창이 아니면(다른 창·다른 사람이 그 사이에 잡았으면) { ok: false, lost: true, message }
 */
function lock_(p, user) {
  area_(p.tab);
  if (!validId_(p.id)) throw fail_('잘못된 요청입니다.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    const last = parseLock_(props.getProperty(LOCK_PREFIX + p.id)); // 만료된 기록도 본다
    if (p.renew) {
      if (!last || !mine_(last, user)) return { ok: false, lost: true, message: '다른 곳에서 수정이 시작되어 이 화면에서는 이어서 수정할 수 없습니다. 최신 내용을 다시 불러옵니다.' };
    } else if (active_(last) && last.u !== user.id) {
      return { ok: false, locked: true, name: last.n, message: last.n + ' 님이 수정 중입니다.' };
    }
    props.setProperty(LOCK_PREFIX + p.id, JSON.stringify({ u: user.id, s: user.sid || '', n: user.name, t: Date.now() + LOCK_SECONDS * 1000, tab: str_(p.tab) }));
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** 이 창이 건 잠금을 푼다. payload: { ids: [..] } */
function unlock_(p, user) {
  const props = PropertiesService.getScriptProperties();
  (Array.isArray(p.ids) ? p.ids : []).forEach(function (id) {
    const l = lockOf_(id);
    if (l && mine_(l, user)) props.deleteProperty(LOCK_PREFIX + id);
  });
  return { ok: true };
}

// ---------- 저장 (항목 단위) ----------
// 실험 설계안 본문: 허용 태그만 남기고 속성은 모두 버린다 (화면의 sanitizeRich 와 같은 규칙)
const BODY_TAGS = ['h3', 'p', 'b', 'ul', 'li', 'hr', 'table', 'tbody', 'tr', 'th', 'td', 'br'];
function cleanBody_(html) {
  return str_(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed|template|noscript|svg|math)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, function (m, tag) {
      const t = tag.toLowerCase();
      if (BODY_TAGS.indexOf(t) === -1) return '';
      return m.charAt(1) === '/' ? '</' + t + '>' : '<' + t + '>';
    });
}

const FORWARD = { design: 'draft', draft: 'testing', testing: 'done', done: 'final' };

/**
 * 화면이 보낸 변경(추가·수정·삭제·단계 변경)을 항목 단위로 반영한다 (Editor · Admin).
 * 다른 사람이 만든 항목은 건드리지 않으므로, 두 사람이 거의 동시에 무언가를 추가하면 둘 다 추가된다.
 * 번호(V1.., A.., 비교 이미지 1..)는 서버가 받은 순서대로 다시 매긴다. 삭제한 것은 휴지통으로 간다(deleted_at).
 *
 * payload: { tab, changes: {
 *   versions:    [{ id, isNew, status, mainDesign, finalExpId, voteCriteria(투표 기준을 고쳤을 때만 보낸다) }],
 *   designs:     [{ versionId, isNew, design: { id, type, saved, file, title, purpose, body } }],
 *   experiments: [{ versionId, isNew, exp: { id, final, saved, title, purpose, format, example, prompt, sourceId } }],
 *   comparisons: [{ versionId, isNew, id, character, prompt, images: { 실험안 id: { name, url } }, prompts: { 실험안 id: 글 } }],
 *   removed:     { versions: [id], designs: [id], experiments: [id], comparisons: [id] } } }
 * → { ok, rev, versions, locks, rejected: [반영하지 못한 이유] }
 */
function sync_(p, user) {
  const area = area_(p.tab);
  const ch = p.changes || {};
  const list = function (v) { return Array.isArray(v) ? v : []; };
  const admin = user.role === 'Admin';

  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const db = readAll_();
    const rejected = [];
    const reject = function (message) { if (rejected.indexOf(message) === -1) rejected.push(message); };
    const today = today_();
    const stamp = now_();

    const verById = {};
    renumber_(db, area).forEach(function (v) { verById[v.id] = v; });
    const oldStatus = {};
    Object.keys(verById).forEach(function (id) { oldStatus[id] = verById[id].status; });
    const used = {};
    ['versions', 'designs', 'experiments', 'comparisons'].forEach(function (t) { db[t].rows.forEach(function (r) { used[r.id] = true; }); });
    const touched = {};
    const isNewVersion = {};
    const find = function (table, id) { return db[table].rows.filter(function (r) { return r.id === id && alive_(r) && verById[r.version_id]; })[0]; };
    const others = othersLocks_(user);
    const lockedMsg = function (id) {
      const l = others[id];
      return l ? l.n + ' 님이 수정 중이어서 반영하지 못했습니다.' : '';
    };
    // 그 버전 안(실험 설계안, 실험안, Vn-Final, 비교 이미지)에서 남이 고치고 있는 것이 있으면 그 사람의 이름
    const busyIn = function (versionId, tables) {
      let name = !tables && others[versionId] ? others[versionId].n : ''; // 버전 id 의 잠금 = 그 버전의 '투표 기준'을 고치는 중
      (tables || ['designs', 'experiments', 'comparisons']).forEach(function (t) {
        db[t].rows.forEach(function (r) { if (!name && r.version_id === versionId && alive_(r) && others[r.id]) name = others[r.id].n; });
      });
      return name;
    };
    const trash = function (row, label) {
      row.deleted_at = stamp;
      row.deleted_by = user.name;
      row.deleted_label = label;
    };

    // 1. 새 버전 (맨 뒤 번호로)
    list(ch.versions).forEach(function (v, i) {
      if (verById[v.id] || !v.isNew || !validId_(v.id) || used[v.id]) return;
      const row = {
        id: v.id, tab: area.tab, sub: area.sub, no: String(100000 + i), status: v.status === 'draft' ? 'draft' : 'design',
        created_at: today, updated_at: today, confirmed_at: '', main_design_id: '', final_experiment_id: '', deleted_at: '', deleted_by: '', deleted_label: '', vote_criteria: '',
      };
      db.versions.rows.push(row);
      verById[v.id] = row;
      used[v.id] = true;
      isNewVersion[v.id] = true;
      oldStatus[v.id] = row.status;
    });

    // 2. 단계 변경이 허용되는지 먼저 본다 (최종 선택·최종 확정은 Admin 만, 한 번에 한 단계만)
    const wanted = {};
    const newStatus = {};
    list(ch.versions).forEach(function (v) {
      const row = verById[v.id];
      if (!row) return;
      wanted[v.id] = v;
      const from = oldStatus[v.id];
      const to = STATUSES.indexOf(v.status) === -1 ? from : v.status;
      newStatus[v.id] = from;
      if (to === from) return;
      // 그 버전 안에서 누군가 고치는 중이면 단계를 바꾸지 않는다 (실험 설계 → 실험안 작성은 아무것도 잠그지 않으므로 된다)
      const editing = from === 'design' && to === 'draft' ? '' : busyIn(v.id);
      const busy = editing ? editing + ' 님이 V' + row.no + ' 안에서 수정 중이어서 단계를 바꾸지 못했습니다.' : '';
      if (FORWARD[from] === to) {
        if ((to === 'done' || to === 'final') && !admin) return reject(to === 'done' ? '최종 선택은 Admin만 할 수 있습니다.' : '최종 확정은 Admin만 할 수 있습니다.');
        if (to === 'done' && !db.experiments.rows.some(function (e) { return e.id === v.finalExpId && e.version_id === v.id && alive_(e) && e.letter !== FINAL; })) return reject('최종안으로 고른 실험안을 찾을 수 없습니다.');
        if (busy) return reject(busy);
        newStatus[v.id] = to;
      } else if (FORWARD[to] === from && from !== 'draft') {
        if (busy) return reject(busy);
        newStatus[v.id] = to;
      } else reject('단계를 그렇게 바꿀 수 없습니다. 화면을 새로고침해 주세요.');
    });
    // 그 버전에서 지금 이 작업을 해도 되는 단계인지 (바꾸기 전 단계와 바꾼 뒤 단계 중 하나라도 맞으면 된다)
    const stageOk = function (versionId, allowed) {
      if (isNewVersion[versionId]) return true;
      return allowed.indexOf(oldStatus[versionId]) !== -1 || allowed.indexOf(newStatus[versionId] || oldStatus[versionId]) !== -1;
    };
    const STAGE_MSG = '지금 단계에서는 고칠 수 없는 내용이어서 반영하지 못했습니다.';

    // 3. 삭제 → 휴지통
    const rm = ch.removed || {};
    list(rm.versions).forEach(function (id) {
      const v = verById[id];
      if (!v) return;
      const editing = busyIn(id);
      if (editing) return reject(editing + ' 님이 V' + v.no + ' 안에서 수정 중이어서 버전을 삭제하지 못했습니다.');
      trash(v, 'V' + v.no);
      delete verById[id];
    });
    list(rm.designs).forEach(function (id) {
      const d = find('designs', id);
      if (!d) return;
      if (!stageOk(d.version_id, ['design', 'draft'])) return reject(STAGE_MSG);
      if (lockedMsg(id)) return reject(lockedMsg(id));
      trash(d, 'V' + verById[d.version_id].no + ' · 실험 설계안 · ' + (d.type === 'file' ? d.file_name : d.title || '제목 없음'));
      touched[d.version_id] = true;
    });
    list(rm.experiments).forEach(function (id) {
      const e = find('experiments', id);
      if (!e || e.letter === FINAL) return;
      if (!stageOk(e.version_id, ['draft'])) return reject(STAGE_MSG);
      if (lockedMsg(id)) return reject(lockedMsg(id));
      // 실험안을 지우면 모든 비교 이미지에서 그 칸이 없어지므로, 누군가 비교 이미지를 고치는 중이면 지우지 않는다
      const editing = busyIn(e.version_id, ['comparisons']);
      if (editing) return reject(editing + ' 님이 비교 이미지를 수정 중이어서 실험안을 삭제하지 못했습니다.');
      trash(e, 'V' + verById[e.version_id].no + '-' + e.letter + (e.title ? ' · ' + e.title : ''));
      touched[e.version_id] = true;
    });
    list(rm.comparisons).forEach(function (id) {
      const c = find('comparisons', id);
      if (!c) return;
      if (!stageOk(c.version_id, ['draft'])) return reject(STAGE_MSG);
      if (lockedMsg(id)) return reject(lockedMsg(id));
      trash(c, 'V' + verById[c.version_id].no + ' · 비교 이미지 ' + c.no + (c.character ? ' · ' + c.character : ''));
      touched[c.version_id] = true;
    });

    // 4. 실험 설계안
    list(ch.designs).forEach(function (item, i) {
      const d = item.design || {};
      const v = verById[item.versionId];
      if (!v) return;
      let row = find('designs', d.id);
      if (row && row.version_id !== v.id) return;
      if (!row && (!item.isNew || !validId_(d.id) || used[d.id])) return;
      if (!stageOk(v.id, ['design', 'draft'])) return reject(STAGE_MSG);
      if (row && lockedMsg(row.id)) return reject(lockedMsg(row.id));
      const isFile = row ? row.type === 'file' : d.type === 'file';
      if (!row) {
        if (isFile && !(d.file && d.file.url)) return;
        row = {
          id: d.id, version_id: v.id, sort_order: String(-100000 - i), type: isFile ? 'file' : 'text', created_at: today,
          file_name: isFile ? str_(d.file.name) : '', file_url: isFile ? str_(d.file.url) : '', deleted_at: '', deleted_by: '', deleted_label: '',
        };
        db.designs.rows.push(row);
        used[d.id] = true;
      }
      row.saved = isFile || d.saved !== 'temp' ? 'saved' : 'temp';
      row.title = isFile ? '' : str_(d.title).slice(0, 100);
      row.purpose = isFile ? '' : str_(d.purpose);
      row.body = isFile ? '' : cleanBody_(d.body);
      // 첨부 이미지: 화면이 목록을 보냈을 때만 바꾼다. 목록 없이 온 요청(새로고침하지 않은 예전 화면)은 이미 있는 첨부를 그대로 둔다
      if (isFile) row.images = '';
      else if (Array.isArray(d.images)) {
        const images = imageList_(d.images).slice(0, DESIGN_IMAGES_MAX);
        if (d.images.length > DESIGN_IMAGES_MAX) reject('설계안의 이미지는 ' + DESIGN_IMAGES_MAX + '장까지 첨부할 수 있어 앞의 ' + DESIGN_IMAGES_MAX + '장만 저장했습니다.');
        row.images = images.length ? JSON.stringify(images) : '';
      }
      touched[v.id] = true;
    });

    // 5. 실험안 (Vn-Final 포함)
    list(ch.experiments).forEach(function (item, i) {
      const e = item.exp || {};
      const v = verById[item.versionId];
      if (!v) return;
      const fields = function (row) {
        row.title = str_(e.title).slice(0, 100);
        row.purpose = str_(e.purpose).slice(0, 500);
        row.format = str_(e.format);
        row.example = str_(e.example);
        row.prompt = str_(e.prompt);
      };
      if (e.final) {
        // Vn-Final: 실험완료 단계에서만. 버전마다 하나
        if (!stageOk(v.id, ['done'])) return;
        let final = db.experiments.rows.filter(function (r) { return r.version_id === v.id && r.letter === FINAL; })[0];
        if (final && lockedMsg(final.id)) return reject(lockedMsg(final.id));
        if (!final) {
          if (!validId_(e.id) || used[e.id]) return;
          final = { id: e.id, version_id: v.id, letter: FINAL, saved: 'saved', source_experiment_id: str_(e.sourceId), deleted_at: '', deleted_by: '', deleted_label: '' };
          db.experiments.rows.push(final);
          used[e.id] = true;
        }
        fields(final);
        touched[v.id] = true;
        return;
      }
      let row = find('experiments', e.id);
      if (row && (row.version_id !== v.id || row.letter === FINAL)) return;
      if (!row && (!item.isNew || !validId_(e.id) || used[e.id])) return;
      if (!stageOk(v.id, ['draft'])) return reject(STAGE_MSG);
      if (row && lockedMsg(row.id)) return reject(lockedMsg(row.id));
      if (!row) {
        const count = db.experiments.rows.filter(function (r) { return r.version_id === v.id && alive_(r) && r.letter !== FINAL; }).length;
        if (count >= LETTERS.length) return reject('실험안은 버전마다 ' + LETTERS.length + '개까지 만들 수 있습니다.');
        row = { id: e.id, version_id: v.id, letter: '', _ord: i, source_experiment_id: '', deleted_at: '', deleted_by: '', deleted_label: '' };
        db.experiments.rows.push(row);
        used[e.id] = true;
      }
      row.saved = e.saved === 'temp' ? 'temp' : 'saved';
      fields(row);
      touched[v.id] = true;
    });

    // 6. 비교 이미지 (실험안별 이미지와 개별 프롬프트 포함)
    list(ch.comparisons).forEach(function (c, i) {
      const v = verById[c.versionId];
      if (!v) return;
      let row = find('comparisons', c.id);
      if (row && row.version_id !== v.id) return;
      if (!row && (!c.isNew || !validId_(c.id) || used[c.id])) return;
      if (!stageOk(v.id, ['draft'])) return reject(STAGE_MSG);
      if (row && lockedMsg(row.id)) return reject(lockedMsg(row.id));
      if (!row) {
        row = { id: c.id, version_id: v.id, no: String(100000 + i), deleted_at: '', deleted_by: '', deleted_label: '' };
        db.comparisons.rows.push(row);
        used[c.id] = true;
      }
      row.character = str_(c.character).slice(0, 100);
      row.prompt = str_(c.prompt);
      // 지금 있는 실험안의 칸만 바꿔 쓴다 (휴지통에 있는 실험안의 이미지는 복원할 때를 위해 그대로 둔다)
      const expIds = {};
      db.experiments.rows.forEach(function (e) { if (e.version_id === v.id && alive_(e) && e.letter !== FINAL) expIds[e.id] = true; });
      db.comparison_images.rows = db.comparison_images.rows.filter(function (r) { return !(r.comparison_id === row.id && expIds[r.experiment_id]); });
      const images = c.images || {};
      const prompts = c.prompts || {};
      Object.keys(expIds).forEach(function (expId) {
        const img = images[expId];
        const url = img && img.url ? str_(img.url) : '';
        const prompt = str_(prompts[expId]);
        if (!url && !prompt.trim()) return;
        if (url && !/^drive:[A-Za-z0-9_-]+$/.test(url)) return;
        db.comparison_images.rows.push({ id: newId_('img'), comparison_id: row.id, experiment_id: expId, name: url ? str_(img.name) : '', url: url, prompt: prompt });
      });
      touched[v.id] = true;
    });

    renumber_(db, area);

    // 7. 버전: 대표 설계안, 단계 변경
    Object.keys(wanted).forEach(function (id) {
      const row = verById[id];
      const v = wanted[id];
      if (!row) return;
      // 대표 설계안 (실험 설계·실험안 작성 단계에서만 바꾼다)
      if (v.mainDesign && v.mainDesign !== row.main_design_id && stageOk(id, ['design', 'draft']) && find('designs', v.mainDesign) && find('designs', v.mainDesign).version_id === id) {
        row.main_design_id = v.mainDesign;
        touched[id] = true;
      }
      // 투표 기준 (의견수렴중 단계에서만 바꾼다). 요청에 글이 들어 있을 때만 본다: 예전 화면의 저장이 지우지 않게
      if (typeof v.voteCriteria === 'string') {
        const criteria = v.voteCriteria.replace(/\s+/g, ' ').trim().slice(0, VOTE_CRITERIA_MAX);
        if (criteria !== str_(row.vote_criteria)) {
          if (!stageOk(id, ['testing'])) reject(STAGE_MSG);
          else if (others[id]) reject(lockedMsg(id));
          else {
            row.vote_criteria = criteria;
            touched[id] = true;
          }
        }
      }
      const from = oldStatus[id];
      let to = newStatus[id] || from;
      if (to === from) return;
      const cmpIds = {};
      db.comparisons.rows.forEach(function (c) { if (c.version_id === id) cmpIds[c.id] = true; });
      if (from === 'draft' && to === 'testing') {
        // 실험안 후보 확정: 실험안 1개 이상, 임시 저장 없음, 비교 이미지 1개 이상, 빈 이미지 칸 없음
        const exps = db.experiments.rows.filter(function (e) { return e.version_id === id && alive_(e) && e.letter !== FINAL; });
        const cmps = db.comparisons.rows.filter(function (c) { return c.version_id === id && alive_(c); });
        const has = {};
        db.comparison_images.rows.forEach(function (r) { if (r.url) has[r.comparison_id + ':' + r.experiment_id] = true; });
        const full = cmps.every(function (c) { return exps.every(function (e) { return has[c.id + ':' + e.id]; }); });
        if (!exps.length || !cmps.length || !full || exps.some(function (e) { return e.saved === 'temp'; })) {
          return reject('실험안 후보를 확정할 수 없습니다. 임시 저장 상태인 실험안이나 비어 있는 이미지 칸이 있는지 확인해 주세요.');
        }
      } else if (from === 'testing' && to === 'draft') {
        // 전단계로 돌아가기: 투표·의견을 모두 지운다 (기록으로 남기지 않는다)
        db.votes.rows = db.votes.rows.filter(function (r) { return !cmpIds[r.comparison_id]; });
        db.opinions.rows = db.opinions.rows.filter(function (r) { return !cmpIds[r.comparison_id]; });
      } else if (from === 'testing' && to === 'done') {
        row.final_experiment_id = v.finalExpId;
      } else if (from === 'done' && to === 'testing') {
        db.experiments.rows = db.experiments.rows.filter(function (e) { return !(e.version_id === id && e.letter === FINAL); });
        row.final_experiment_id = '';
      } else if (from === 'done' && to === 'final') {
        if (!db.experiments.rows.some(function (e) { return e.version_id === id && e.letter === FINAL; })) return reject('최종본(Final)이 없어 확정할 수 없습니다.');
        row.confirmed_at = today;
      } else if (from === 'final' && to === 'done') {
        row.confirmed_at = '';
      }
      row.status = to;
      touched[id] = true;
      // 단계가 바뀌면 그 버전에 남아 있던 잠금(단계를 바꾼 사람이 방금까지 고치던 칸)을 푼다. 남겨 두면 다음 사람이 5분 동안 막힌다
      const props = PropertiesService.getScriptProperties();
      if (lockOf_(id)) props.deleteProperty(LOCK_PREFIX + id);
      ['designs', 'experiments', 'comparisons'].forEach(function (t) {
        db[t].rows.forEach(function (r) { if (r.version_id === id && lockOf_(r.id)) props.deleteProperty(LOCK_PREFIX + r.id); });
      });
    });
    // 최종본 없이 실험완료가 된 버전이 생기지 않게 한다 (Final 을 만들지 못한 경우 되돌린다)
    Object.keys(verById).forEach(function (id) {
      const row = verById[id];
      if (row.status === 'done' && oldStatus[id] === 'testing' && !db.experiments.rows.some(function (e) { return e.version_id === id && e.letter === FINAL; })) {
        row.status = 'testing';
        row.final_experiment_id = '';
        reject('최종본(Final)을 만들지 못해 의견수렴중으로 되돌렸습니다.');
      }
      if (touched[id]) row.updated_at = today;
    });

    writeAll_(db);
    return { ok: true, rev: bumpRev_(p.tab), versions: buildVersions_(db, area), locks: locksOut_(p.tab, user), rejected: rejected };
  } finally {
    lock.releaseLock();
  }
}

// ---------- 휴지통 ----------
// 삭제한 버전·실험 설계안·실험안·비교 이미지는 deleted_at 이 채워진 채 시트에 남는다. 복원하면 맨 뒤 번호가 된다.
// 버전과 함께 지워진 것(설계안, 실험안, 비교 이미지, 투표, 의견)은 따로 표시하지 않고 버전을 따라 숨겨지고, 버전을 복원하면 함께 돌아온다.
const RESTORE_STAGES = { design: ['design', 'draft'], experiment: ['draft'], comparison: ['draft'] };
const TRASH_TABLES = { version: 'versions', design: 'designs', experiment: 'experiments', comparison: 'comparisons' };
const STAGE_LABEL = { design: '실험 설계', draft: '실험안 작성', testing: '의견수렴중', done: '실험완료', final: '최종' };

function trashItems_(db, area) {
  const items = [];
  const versions = {};
  renumber_(db, area).forEach(function (v) { versions[v.id] = v; });
  db.versions.rows.forEach(function (v) {
    if (!alive_(v) && inArea_(area)(v)) items.push({ type: 'version', id: v.id, label: (v.deleted_label || '버전') + ' 버전 전체', by: v.deleted_by, at: v.deleted_at, can: true, why: '' });
  });
  ['design', 'experiment', 'comparison'].forEach(function (type) {
    db[TRASH_TABLES[type]].rows.forEach(function (r) {
      const v = versions[r.version_id];
      if (alive_(r) || !v) return;
      let why = '';
      if (RESTORE_STAGES[type].indexOf(v.status) === -1) why = 'V' + v.no + '이(가) ' + STAGE_LABEL[v.status] + ' 단계여서 복원할 수 없습니다.';
      else if (type === 'experiment' && db.experiments.rows.filter(function (e) { return e.version_id === v.id && alive_(e) && e.letter !== FINAL; }).length >= LETTERS.length) why = '실험안이 이미 ' + LETTERS.length + '개입니다.';
      items.push({ type: type, id: r.id, label: r.deleted_label || r.id, by: r.deleted_by, at: r.deleted_at, can: !why, why: why });
    });
  });
  return items.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
}

function listTrash_(p) {
  return { ok: true, items: trashItems_(readAll_(), area_(p.tab)) };
}

/** payload: { tab, type, id } → 복원하고 최신 내용과 휴지통 목록을 돌려준다 (Editor · Admin) */
function restore_(p, user) {
  const area = area_(p.tab);
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const db = readAll_();
    const item = trashItems_(db, area).filter(function (x) { return x.type === p.type && x.id === p.id; })[0];
    if (!item) throw fail_('휴지통에서 찾을 수 없습니다.');
    if (!item.can) throw fail_(item.why);
    const row = db[TRASH_TABLES[item.type]].rows.filter(function (r) { return r.id === item.id; })[0];
    row.deleted_at = '';
    row.deleted_by = '';
    row.deleted_label = '';
    // 맨 뒤 번호로
    if (item.type === 'version' || item.type === 'comparison') row.no = '200000';
    if (item.type === 'experiment') { row.letter = ''; row._ord = 0; }
    renumber_(db, area).forEach(function (v) { if (v.id === row.id || v.id === row.version_id) v.updated_at = today_(); });
    writeAll_(db);
    return { ok: true, rev: bumpRev_(p.tab), versions: buildVersions_(db, area), locks: locksOut_(p.tab, user), items: trashItems_(db, area) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 행과 그에 딸린 행, Drive 파일을 완전히 지운다. sel: { versions: {id:true}, designs, experiments, comparisons }
 * Drive 파일은 남은 행 어디에서도 쓰지 않을 때만 지운다 (Drive 휴지통으로 보낸다).
 */
function purge_(db, sel) {
  const ver = sel.versions || {};
  const des = sel.designs || {};
  const exp = sel.experiments || {};
  const cmp = sel.comparisons || {};
  db.designs.rows.forEach(function (r) { if (ver[r.version_id]) des[r.id] = true; });
  db.experiments.rows.forEach(function (r) { if (ver[r.version_id]) exp[r.id] = true; });
  db.comparisons.rows.forEach(function (r) { if (ver[r.version_id]) cmp[r.id] = true; });
  const urls = {};
  db.designs.rows.forEach(function (r) {
    if (!des[r.id]) return;
    if (r.file_url) urls[r.file_url] = true;
    parseImageList_(r.images).forEach(function (img) { urls[img.url] = true; });
  });
  const goneImage = function (r) { return cmp[r.comparison_id] || exp[r.experiment_id]; };
  db.comparison_images.rows.forEach(function (r) { if (goneImage(r) && r.url) urls[r.url] = true; });

  db.versions.rows = db.versions.rows.filter(function (r) { return !ver[r.id]; });
  db.designs.rows = db.designs.rows.filter(function (r) { return !des[r.id]; });
  db.experiments.rows = db.experiments.rows.filter(function (r) { return !exp[r.id]; });
  db.comparisons.rows = db.comparisons.rows.filter(function (r) { return !cmp[r.id]; });
  db.comparison_images.rows = db.comparison_images.rows.filter(function (r) { return !goneImage(r); });
  db.votes.rows = db.votes.rows.filter(function (r) { return !cmp[r.comparison_id] && !exp[r.experiment_id]; });
  db.opinions.rows = db.opinions.rows.filter(function (r) { return !cmp[r.comparison_id]; });

  db.designs.rows.forEach(function (r) {
    delete urls[r.file_url];
    parseImageList_(r.images).forEach(function (img) { delete urls[img.url]; });
  });
  db.comparison_images.rows.forEach(function (r) { delete urls[r.url]; });
  Object.keys(urls).forEach(function (url) {
    if (url.indexOf('drive:') !== 0) return;
    try { DriveApp.getFileById(url.slice(6)).setTrashed(true); } catch (e) { console.warn('파일을 지우지 못했습니다: ' + url); }
  });
}

/** 그 영역의 휴지통을 비운다 (Admin 만). 되돌릴 수 없다. payload: { tab } */
function emptyTrash_(p, user) {
  const area = area_(p.tab);
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const db = readAll_();
    const sel = { versions: {}, designs: {}, experiments: {}, comparisons: {} };
    trashItems_(db, area).forEach(function (x) { sel[TRASH_TABLES[x.type]][x.id] = true; });
    purge_(db, sel);
    writeAll_(db);
    return { ok: true, rev: bumpRev_(p.tab), versions: buildVersions_(db, area), locks: locksOut_(p.tab, user), items: [] };
  } finally {
    lock.releaseLock();
  }
}

// ---------- BYK 하위 항목 (추가·이름 변경·삭제는 Admin 만) ----------
function subsOut_(table, user) {
  const sorted = table.rows.slice().sort(function (a, b) { return num_(a, b, 'sort_order'); });
  return {
    ok: true,
    subs: sorted.filter(alive_).map(function (s) { return { id: s.id, name: s.name }; }),
    trashed: user.role === 'Admin' ? sorted.filter(function (s) { return !alive_(s); }).map(function (s) { return { id: s.id, name: s.name, by: s.deleted_by, at: s.deleted_at }; }) : [],
  };
}

function listSubs_(user) {
  return subsOut_(subsTable_(), user);
}

/** 그 BYK 항목 안에서 남이 고치고 있는 것이 있으면 그 사람의 이름 */
function busySub_(name, user) {
  const others = othersLocks_(user);
  const id = Object.keys(others).filter(function (k) { return others[k].tab === 'byk/' + name; })[0];
  return id ? others[id].n : '';
}

/** payload: { op: "add" | "rename" | "delete" | "restore" | "purge", id, name } → 최신 항목 목록 */
function editSub_(p, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const table = subsTable_();
    const row = table.rows.filter(function (s) { return s.id === p.id; })[0];
    const name = str_(p.name).trim();
    const checkName = function () {
      if (!name || name.length > 50) throw fail_('항목 이름은 1~50자로 입력해 주세요.');
      if (name.indexOf('/') !== -1) throw fail_('항목 이름에 / 는 쓸 수 없습니다.');
      if (table.rows.some(function (s) { return s !== row && s.name === name; })) throw fail_('같은 이름의 항목이 이미 있습니다 (휴지통 포함).');
    };
    if (p.op === 'add') {
      checkName();
      const last = table.rows.reduce(function (m, s) { return Math.max(m, Number(s.sort_order) || 0); }, 0);
      table.rows.push({ id: newId_('sub'), name: name, sort_order: String(last + 1), deleted_at: '', deleted_by: '' });
    } else if (!row) {
      throw fail_('항목을 찾을 수 없습니다. 화면을 새로고침해 주세요.');
    } else if (p.op !== 'restore' && busySub_(row.name, user)) {
      // 그 항목 안에서 누군가 고치는 중이면 이름을 바꾸거나 지우지 않는다
      throw fail_(busySub_(row.name, user) + ' 님이 ' + row.name + ' 안에서 수정 중이어서 바꿀 수 없습니다.');
    } else if (p.op === 'rename') {
      checkName();
      if (name !== row.name) {
        // 그 항목의 버전(휴지통 포함)이 새 이름을 따라가게 한다
        const versions = readTable_('versions');
        versions.rows.forEach(function (v) { if (v.tab === 'byk' && v.sub === row.name) v.sub = name; });
        writeTable_(versions, versions.rows);
        PropertiesService.getScriptProperties().setProperty('rev:byk/' + name, String(getRev_('byk/' + row.name) + 1));
        row.name = name;
      }
    } else if (p.op === 'delete') {
      row.deleted_at = now_();
      row.deleted_by = user.name;
    } else if (p.op === 'restore') {
      row.deleted_at = '';
      row.deleted_by = '';
    } else if (p.op === 'purge') {
      // 휴지통에 있는 항목과 그 항목의 버전 전체를 완전히 지운다
      if (alive_(row)) throw fail_('휴지통에 있는 항목만 완전히 지울 수 있습니다.');
      const db = readAll_();
      const sel = { versions: {} };
      db.versions.rows.forEach(function (v) { if (v.tab === 'byk' && v.sub === row.name) sel.versions[v.id] = true; });
      purge_(db, sel);
      db.byk_subs.rows = table.rows.filter(function (s) { return s !== row; });
      writeAll_(db);
      return subsOut_({ rows: db.byk_subs.rows }, user);
    } else throw fail_('알 수 없는 요청입니다.');
    writeTable_(table, table.rows);
    SpreadsheetApp.flush();
    return subsOut_(table, user);
  } finally {
    lock.releaseLock();
  }
}

// ---------- 투표 / 의견 (의견수렴중 단계에서만. Viewer 도 가능) ----------
/** 비교 이미지와 그 버전을 찾고, 의견수렴중(testing)인지 확인한다. */
function votingContext_(db, p) {
  const area = area_(p.tab);
  const cmp = db.comparisons.rows.filter(function (c) { return c.id === p.comparisonId && alive_(c); })[0];
  const version = cmp && db.versions.rows.filter(function (v) { return v.id === cmp.version_id && alive_(v); })[0];
  if (!version || !inArea_(area)(version)) throw fail_('비교 이미지를 찾을 수 없습니다. 화면을 새로고침해 주세요.');
  if (version.status !== 'testing') throw fail_('의견수렴이 마감되었거나 아직 시작되지 않았습니다. 화면을 새로고침해 주세요.');
  const letterOf = {};
  db.experiments.rows.forEach(function (e) { if (e.version_id === version.id && alive_(e)) letterOf[e.id] = e.letter; });
  return { cmp: cmp, letterOf: letterOf };
}

function votingResult_(db, ctx, tab) {
  const mine = function (r) { return r.comparison_id === ctx.cmp.id; };
  return { ok: true, rev: bumpRev_(tab), votes: votesOut_(db.votes.rows.filter(mine), ctx.letterOf), opinions: opinionsOut_(db.opinions.rows.filter(mine)) };
}

/** payload: { tab, comparisonId, letter, on } → 그 비교 이미지의 최신 투표·의견 */
function vote_(p, user) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const db = { comparisons: readTable_('comparisons'), versions: readTable_('versions'), experiments: readTable_('experiments'), comparison_images: readTable_('comparison_images'), votes: readTable_('votes'), opinions: readTable_('opinions') };
    const ctx = votingContext_(db, p);
    const expId = Object.keys(ctx.letterOf).filter(function (id) { return ctx.letterOf[id] === p.letter && p.letter !== FINAL; })[0];
    const hasImage = db.comparison_images.rows.some(function (r) { return r.comparison_id === ctx.cmp.id && r.experiment_id === expId && r.url; });
    if (!expId || !hasImage) throw fail_('투표할 이미지를 찾을 수 없습니다. 화면을 새로고침해 주세요.');

    const same = function (r) { return r.comparison_id === ctx.cmp.id && r.experiment_id === expId && r.user_id === user.id; };
    const rows = db.votes.rows.filter(function (r) { return !same(r); });
    if (p.on) rows.push({ id: newId_('vote'), comparison_id: ctx.cmp.id, experiment_id: expId, user_id: user.id, name: user.name, at: today_() });
    writeTable_(db.votes, rows);
    db.votes.rows = rows;
    return votingResult_(db, ctx, p.tab);
  } finally {
    lock.releaseLock();
  }
}

/** payload: { tab, comparisonId, text } (text 가 비면 내 의견 삭제) → 그 비교 이미지의 최신 투표·의견 */
function opinion_(p, user) {
  const text = String(p.text || '').trim().slice(0, 500);
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const db = { comparisons: readTable_('comparisons'), versions: readTable_('versions'), experiments: readTable_('experiments'), votes: readTable_('votes'), opinions: readTable_('opinions') };
    const ctx = votingContext_(db, p);
    const mine = function (r) { return r.comparison_id === ctx.cmp.id && r.user_id === user.id; };
    const old = db.opinions.rows.filter(mine)[0];
    let rows = db.opinions.rows.filter(function (r) { return !mine(r); });
    if (text) {
      const row = { id: old ? old.id : newId_('op'), comparison_id: ctx.cmp.id, user_id: user.id, name: user.name, text: text, at: today_() };
      if (old) rows = db.opinions.rows.map(function (r) { return r === old ? row : r; });
      else rows.push(row);
    }
    writeTable_(db.opinions, rows);
    db.opinions.rows = rows;
    return votingResult_(db, ctx, p.tab);
  } finally {
    lock.releaseLock();
  }
}

// ---------- 계정 관리 (Admin 메뉴) ----------
// Permission = 승인된 계정(activate = TRUE)의 권한. 그 밖(승인 대기, 반려)은 빈칸으로 본다.
const PERMISSIONS = ['Admin', 'Editor', 'Viewer'];

function usersOut_(sheet, col) {
  const lastRow = sheet.getLastRow();
  const users = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues().forEach(function (row) {
      const id = String(row[col.id]).trim().toLowerCase();
      if (!id) return;
      const role = String(row[col.role]).trim();
      const active = String(row[col.activate]).trim().toUpperCase() === 'TRUE';
      users.push({ id: id, name: unsafe_(String(row[col.name])), permission: active ? (PERMISSIONS.indexOf(role) === -1 ? 'Viewer' : role) : '', requested: active ? '' : role });
    });
  }
  return { ok: true, users: users };
}

function listUsers_() {
  const sheet = usersSheet_();
  return usersOut_(sheet, userColumns_(sheet));
}

/** payload: { id, permission: "Admin" | "Editor" | "Viewer" | "" } → 최신 계정 목록. 지정하면 승인, 빈칸이면 승인 대기로 돌린다. */
function setPermission_(p, user) {
  const id = str_(p.id).trim().toLowerCase();
  const permission = str_(p.permission);
  if (permission && PERMISSIONS.indexOf(permission) === -1) throw fail_('알 수 없는 권한입니다.');
  if (id === user.id) throw fail_('자기 계정의 권한은 바꿀 수 없습니다.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = usersSheet_();
    const col = userColumns_(sheet);
    const found = findUser_(sheet, col, id);
    if (!found) throw fail_('계정을 찾을 수 없습니다.');
    if (permission) {
      sheet.getRange(found.rowIndex, col.role + 1).setValue(permission);
      sheet.getRange(found.rowIndex, col.activate + 1).setValue(true);
    } else {
      sheet.getRange(found.rowIndex, col.activate + 1).setValue('');
    }
    SpreadsheetApp.flush();
    return usersOut_(sheet, col);
  } finally {
    lock.releaseLock();
  }
}

// ---------- Ticket ----------
// 로그인한 사람은 누구나(Viewer 포함) 제출한다. Admin 만 목록을 보고 '확인', '처리 완료'를 표시한다.
// 확인하지 않은 티켓(checked_at 이 빈 것)이 있으면 Admin 의 사이드바에 레드닷이 뜬다.

/** 화면이 보낸 첨부 이미지 목록에서 쓸 수 있는 것만 고른다 → [{ name, url }] (티켓, 직접 작성한 설계안) */
function imageList_(list) {
  return (Array.isArray(list) ? list : [])
    .filter(function (img) { return img && /^drive:[A-Za-z0-9_-]+$/.test(str_(img.url)); })
    .map(function (img) { return { name: str_(img.name).slice(0, 200), url: str_(img.url) }; });
}

/** 시트의 images 칸(JSON) → [{ name, url }]. 비었거나 읽을 수 없으면 [] */
function parseImageList_(text) {
  try {
    return imageList_(JSON.parse(text || '[]'));
  } catch (e) {
    return [];
  }
}

/** payload: { title, priority, content, images: [{ name, url }] } → { ok } 또는 { ok: false, field, message } */
function createTicket_(p, user) {
  const title = str_(p.title).trim();
  const content = str_(p.content).trim();
  const priority = str_(p.priority);
  if (!title || title.length > TICKET_TITLE_MAX) return { ok: false, field: 'title', message: '제목은 1~' + TICKET_TITLE_MAX + '자로 입력해 주세요.' };
  if (TICKET_PRIORITIES.indexOf(priority) === -1) return { ok: false, field: 'priority', message: '중요도를 선택해 주세요.' };
  if (!content || content.length > TICKET_CONTENT_MAX) return { ok: false, field: 'content', message: '내용은 1~' + TICKET_CONTENT_MAX + '자로 입력해 주세요.' };
  const images = imageList_(p.images);
  if ((Array.isArray(p.images) ? p.images.length : 0) > TICKET_IMAGES_MAX) return { ok: false, field: 'files', message: '이미지는 ' + TICKET_IMAGES_MAX + '장까지 첨부할 수 있습니다.' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const table = readTable_('tickets');
    const row = { id: newId_('tic'), user_id: user.id, name: user.name, title: title, priority: priority, content: content, created_at: now_(), checked_at: '', checked_by: '', done_at: '', done_by: '', images: images.length ? JSON.stringify(images) : '' };
    // 한 줄만 추가한다 (이미 있는 줄은 건드리지 않는다)
    const values = table.header.map(function (h) { return safe_(row[h]); });
    const at = table.sheet.getLastRow() + 1;
    if (table.sheet.getMaxRows() < at) table.sheet.insertRowsAfter(table.sheet.getMaxRows(), 1);
    table.sheet.getRange(at, 1, 1, values.length).setNumberFormat('@').setValues([values]);
    SpreadsheetApp.flush();
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** 티켓 목록 (최신순) + 작성자의 지금 이름·Permission */
function ticketsOut_(table) {
  const sheet = usersSheet_();
  const people = {};
  usersOut_(sheet, userColumns_(sheet)).users.forEach(function (u) { people[u.id] = u; });
  const tickets = table.rows.map(function (t) {
    const who = people[t.user_id];
    return {
      id: t.id,
      title: t.title,
      priority: t.priority,
      content: t.content,
      createdAt: t.created_at,
      checked: !!t.checked_at,
      checkedBy: t.checked_by,
      done: !!t.done_at,
      doneBy: t.done_by,
      images: parseImageList_(t.images),
      // 계정이 지워졌으면 제출할 때의 이름만 남는다 (Permission 은 빈칸)
      author: { id: t.user_id, name: who ? who.name : t.name, permission: who ? who.permission : '', exists: !!who },
    };
  });
  tickets.reverse();
  return { ok: true, tickets: tickets };
}

function listTickets_() {
  return ticketsOut_(readTable_('tickets'));
}

/** payload: { id, field: "checked" | "done", on } → 최신 목록. 표시한 칸 두 개(시각, 누가)만 바꾼다 */
function setTicket_(p, user) {
  const field = p.field === 'checked' || p.field === 'done' ? p.field : '';
  if (!field || !validId_(p.id)) throw fail_('잘못된 요청입니다.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const table = readTable_('tickets');
    const sheet = table.sheet;
    const idCol = table.header.indexOf('id');
    const last = sheet.getLastRow();
    const ids = last > 1 ? sheet.getRange(2, idCol + 1, last - 1, 1).getValues() : [];
    let at = -1;
    for (let i = 0; i < ids.length; i++) if (cell_(ids[i][0]) === p.id) at = i + 2;
    if (at === -1) throw fail_('티켓을 찾을 수 없습니다. 화면을 새로고침해 주세요.');
    sheet.getRange(at, table.header.indexOf(field + '_at') + 1).setValue(p.on ? safe_(now_()) : '');
    sheet.getRange(at, table.header.indexOf(field + '_by') + 1).setValue(p.on ? safe_(user.name) : '');
    SpreadsheetApp.flush();
    return ticketsOut_(readTable_('tickets'));
  } finally {
    lock.releaseLock();
  }
}

// ---------- 파일 ----------
/**
 * 파일을 Drive 폴더에 올린다 (Editor · Admin).
 * payload: { kind: "image" | "design", name, mime, data(base64) } → { ok, name, url: "drive:<파일 ID>" }
 */
function upload_(p) {
  const isImage = p.kind === 'image';
  const name = String(p.name || '').replace(/[\\/]/g, '_').slice(0, 200);
  if (isImage ? !IMAGE_EXT_RE.test(name) : !DESIGN_EXT_RE.test(name)) {
    throw fail_(isImage ? 'png, jpg, jpeg 파일만 올릴 수 있습니다.' : 'html, pptx, pdf, word(doc, docx) 파일만 올릴 수 있습니다.');
  }
  const blob = Utilities.newBlob(Utilities.base64Decode(String(p.data || '')), String(p.mime || 'application/octet-stream'), name);
  const file = DriveApp.getFolderById(isImage ? IMAGE_FOLDER_ID : FILE_FOLDER_ID).createFile(blob);
  return { ok: true, name: name, url: 'drive:' + file.getId() };
}

/** 올린 파일의 내용을 돌려준다 (이미지 보기, 설계안 파일 내려받기). image · file 폴더에 있는 파일만. */
function fileData_(p) {
  const file = DriveApp.getFileById(String(p.id || ''));
  const parents = file.getParents();
  let allowed = false;
  while (parents.hasNext()) {
    const id = parents.next().getId();
    if (id === IMAGE_FOLDER_ID || id === FILE_FOLDER_ID) allowed = true;
  }
  if (!allowed) throw fail_('파일을 찾을 수 없습니다.');
  const blob = file.getBlob();
  return { ok: true, name: file.getName(), mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}
