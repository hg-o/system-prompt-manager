/**
 * Image Prompt Manager - Google Apps Script 웹 앱 (화면 + 서버)
 *
 * 프로젝트 파일: Code.gs, Index.html, Stylesheet.html, ImageScript.html, AppScript.html
 *   (html 파일들은 저장소의 build_gas.py 가 index.html, style.css, image.js, app.js 에서 만든다. 직접 고치지 않는다)
 *
 * 저장하는 곳
 *   스프레드시트 database  시트 = 테이블: users, versions, designs, experiments, comparisons, comparison_images, votes, opinions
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
// 배포 버전. 코드를 고칠 때마다 올린다. build_gas.py 가 이 값을 html 파일 네 개에도 찍어 넣고,
// 화면(로그인 화면 아래, 사이드바 아래)은 다섯 파일의 버전이 모두 같은지 보여준다 (붙여 넣지 않은 파일을 찾는 용도).
const SERVER_VERSION = '2026-11-29.8';

const ROLES = ['Editor', 'Viewer']; // 권한 신청에서 고를 수 있는 권한
const EDIT_ROLES = ['Editor', 'Admin']; // 내용을 고칠 수 있는 권한 (Admin 은 시트에 직접 적은 관리자 계정)
const EMAIL_RE = /^[^\s@]+@webtoon\.com$/; // 아이디는 @webtoon.com 회사 이메일만
const SESSION_DAYS = 7; // 로그인 유지 기간
const CELL_MAX = 50000; // 시트 한 칸에 들어가는 최대 글자 수

const STATUSES = ['design', 'draft', 'testing', 'done', 'final'];
const LETTERS = 'ABCDEFGHIJ'.split('');
const FINAL = 'Final';
const BYK_SUBS = [
  'INPUT_SAFETY_CHECK', 'CHARACTER_EXTRACTION', 'COVER_ENHANCE', 'SNAPSHOT_ENHANCE', 'RETRIEVAL_QUERY',
  'COVER_IMAGE_GEN', 'SNAPSHOT_IMAGE_GEN', 'SNAPSHOT_CONTINUITY', 'IMAGE_VALIDATOR', 'IMAGE_SAFETY_CHECK',
];
const IMAGE_EXT_RE = /\.(png|jpe?g)$/i;
const DESIGN_EXT_RE = /\.(html?|pptx|pdf|docx?)$/i;

// 테이블(시트)과 열. 시트가 없거나 머리글이 없으면 자동으로 만든다.
const TABLES = {
  versions: ['id', 'tab', 'sub', 'no', 'status', 'created_at', 'updated_at', 'confirmed_at', 'main_design_id', 'final_experiment_id'],
  designs: ['id', 'version_id', 'sort_order', 'type', 'saved', 'created_at', 'file_name', 'file_url', 'title', 'purpose', 'body'],
  experiments: ['id', 'version_id', 'letter', 'saved', 'source_experiment_id', 'title', 'purpose', 'format', 'example', 'prompt'],
  comparisons: ['id', 'version_id', 'no', 'character', 'prompt'],
  comparison_images: ['id', 'comparison_id', 'experiment_id', 'name', 'url', 'prompt'], // url 이 비고 prompt 만 있는 행도 있다 (이미지를 올리기 전에 개별 프롬프트만 적은 경우)
  votes: ['id', 'comparison_id', 'experiment_id', 'user_id', 'name', 'at'],
  opinions: ['id', 'comparison_id', 'user_id', 'name', 'text', 'at'],
};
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
  secret_();
  const names = [DriveApp.getFolderById(FILE_FOLDER_ID).getName(), DriveApp.getFolderById(IMAGE_FOLDER_ID).getName()];
  console.log('준비 완료. 시트: users, ' + Object.keys(TABLES).join(', ') + ' / 폴더: ' + names.join(', '));
}

/** 화면에서 google.script.run.api(action, payload, token) 로 부르는 함수 */
function api(action, payload, token) {
  try {
    payload = payload || {};
    if (action === 'login') return login_(payload);
    if (action === 'signup') return signup_(payload);
    if (action === 'version') return { ok: true, version: SERVER_VERSION };

    const user = verifyToken_(token);
    if (!user) return { ok: false, auth: true, message: '로그인이 만료되었습니다. 다시 로그인해 주세요.' };
    const editor = EDIT_ROLES.indexOf(user.role) !== -1;
    const denied = { ok: false, message: '권한이 없습니다.' };

    switch (action) {
      case 'loadArea': return loadArea_(payload);
      case 'saveArea': return editor ? saveArea_(payload) : denied;
      case 'upload': return editor ? upload_(payload) : denied;
      case 'vote': return vote_(payload, user);
      case 'opinion': return opinion_(payload, user);
      case 'fileData': return fileData_(payload);
      case 'changePassword': return changePassword_(payload, user);
      default: return { ok: false, message: '알 수 없는 요청입니다.' };
    }
  } catch (err) {
    console.error(err);
    return { ok: false, message: (err && err.userMessage) || '서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' };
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

  const given = String(row[col.role]).trim();
  const role = ROLES.concat(EDIT_ROLES).indexOf(given) === -1 ? 'Viewer' : given;
  const user = { id: id, name: unsafe_(String(row[col.name])), role: role };
  return { ok: true, user: user, token: makeToken_(user) };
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
  const ss = book_();
  const sheet = ss.getSheetByName('users') || ss.insertSheet('users');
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
  const ss = book_();
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  const want = TABLES[name];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  let header = lastRow ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  if (!header.some(function (h) { return want.indexOf(h) !== -1; })) header = []; // 우리 머리글이 아니면 새로 쓴다
  const missing = want.filter(function (h) { return header.indexOf(h) === -1; });
  if (missing.length) {
    header = header.concat(missing);
    sheet.getRange(1, 1, sheet.getMaxRows(), Math.max(header.length, sheet.getMaxColumns())).setNumberFormat('@'); // 날짜·숫자로 바뀌지 않게 모두 일반 글로
    sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  const rows = [];
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, header.length).getValues().forEach(function (values) {
      const row = {};
      header.forEach(function (h, i) { if (h) row[h] = cell_(values[i]); });
      if (row.id) rows.push(row);
    });
  }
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
/** 화면의 영역 키("feature", "gen-prompt", "byk/COVER_ENHANCE")를 tab, sub 로 나눈다. */
function area_(key) {
  const parts = String(key || '').split('/');
  const tab = parts[0];
  const sub = parts[1] || '';
  const ok = (tab === 'feature' || tab === 'gen-prompt') ? !sub : (tab === 'byk' && BYK_SUBS.indexOf(sub) !== -1);
  if (!ok) throw fail_('알 수 없는 화면입니다.');
  return { tab: tab, sub: sub };
}

// 영역마다 저장할 때 1씩 올라가는 번호. 다른 사람이 먼저 저장했는지 확인하는 데 쓴다.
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

/** 시트의 행들로 화면이 쓰는 버전 목록(image.js 의 state 구조)을 만든다. */
function buildVersions_(db, area) {
  const designs = by_(db.designs.rows, 'version_id');
  const experiments = by_(db.experiments.rows, 'version_id');
  const comparisons = by_(db.comparisons.rows, 'version_id');
  const images = by_(db.comparison_images.rows, 'comparison_id');
  const votes = by_(db.votes.rows, 'comparison_id');
  const opinions = by_(db.opinions.rows, 'comparison_id');
  const num = function (a, b, f) { return Number(a[f]) - Number(b[f]); };

  return db.versions.rows
    .filter(function (v) { return v.tab === area.tab && (v.sub || '') === area.sub; })
    .sort(function (a, b) { return num(a, b, 'no'); })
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
        finalLetter: (v.final_experiment_id && letterOf[v.final_experiment_id]) || null,
        designs: (designs[v.id] || []).sort(function (a, b) { return num(a, b, 'sort_order'); }).map(function (d) {
          return d.type === 'file'
            ? { id: d.id, type: 'file', saved: 'saved', createdAt: d.created_at, file: { name: d.file_name, url: d.file_url } }
            : { id: d.id, type: 'text', saved: d.saved || 'saved', createdAt: d.created_at, file: null, title: d.title, purpose: d.purpose, body: d.body };
        }),
        experiments: exps
          .filter(function (e) { return e.letter !== FINAL; })
          .sort(function (a, b) { return LETTERS.indexOf(a.letter) - LETTERS.indexOf(b.letter); })
          .map(toExp),
        final: final,
        comparisons: (comparisons[v.id] || []).sort(function (a, b) { return num(a, b, 'no'); }).map(function (c) {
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
    .filter(function (x) { return letterOf[x.experiment_id]; })
    .map(function (x) { return { letter: letterOf[x.experiment_id], userId: x.user_id, name: x.name, at: x.at }; });
}
function opinionsOut_(opinions) {
  return opinions.map(function (x) { return { userId: x.user_id, name: x.name, text: x.text, at: x.at }; });
}

function loadArea_(p) {
  const area = area_(p.tab);
  return { ok: true, rev: getRev_(p.tab), versions: buildVersions_(readAll_(), area) };
}

/**
 * 영역 하나의 버전 전체를 화면이 보낸 내용으로 바꿔 쓴다 (Editor 만).
 * 투표와 의견은 화면이 보낸 것을 쓰지 않고 시트에 있던 것을 그대로 둔다 (vote / opinion 요청으로만 바뀐다).
 * 단, 지워진 비교 이미지·실험안의 투표와, 의견수렴중 이전 단계(design, draft)로 돌아간 버전의 투표·의견은 지운다.
 * baseRev 가 서버의 번호와 다르면 다른 사람이 먼저 저장한 것이므로 저장하지 않고 최신 내용을 돌려준다.
 */
function saveArea_(p) {
  const area = area_(p.tab);
  const incoming = Array.isArray(p.versions) ? p.versions : null;
  if (!incoming) throw fail_('저장할 내용이 없습니다.');

  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const db = readAll_();
    if (Number(p.baseRev) !== getRev_(p.tab)) {
      return { ok: false, conflict: true, rev: getRev_(p.tab), versions: buildVersions_(db, area), message: '다른 사람이 먼저 수정했습니다. 최신 내용을 불러왔습니다.' };
    }

    // 이 영역의 기존 행을 뺀다
    const oldIds = {};
    db.versions.rows.forEach(function (v) { if (v.tab === area.tab && (v.sub || '') === area.sub) oldIds[v.id] = true; });
    const oldCmp = {};
    db.comparisons.rows.forEach(function (c) { if (oldIds[c.version_id]) oldCmp[c.id] = true; });
    const keep = function (rows, test) { return rows.filter(function (r) { return !test(r); }); };
    const next = {
      versions: keep(db.versions.rows, function (r) { return oldIds[r.id]; }),
      designs: keep(db.designs.rows, function (r) { return oldIds[r.version_id]; }),
      experiments: keep(db.experiments.rows, function (r) { return oldIds[r.version_id]; }),
      comparisons: keep(db.comparisons.rows, function (r) { return oldIds[r.version_id]; }),
      comparison_images: keep(db.comparison_images.rows, function (r) { return oldCmp[r.comparison_id]; }),
      votes: keep(db.votes.rows, function (r) { return oldCmp[r.comparison_id]; }),
      opinions: keep(db.opinions.rows, function (r) { return oldCmp[r.comparison_id]; }),
    };
    const oldVotes = by_(db.votes.rows.filter(function (r) { return oldCmp[r.comparison_id]; }), 'comparison_id');
    const oldOpinions = by_(db.opinions.rows.filter(function (r) { return oldCmp[r.comparison_id]; }), 'comparison_id');

    // 화면이 보낸 내용을 행으로 만든다
    const str = function (v) { return v === null || v === undefined ? '' : String(v); };
    const seen = {};
    const idOf = function (v, prefix) {
      let id = str(v);
      if (!/^[A-Za-z0-9_-]{4,40}$/.test(id) || seen[id]) id = newId_(prefix);
      seen[id] = true;
      return id;
    };
    incoming.forEach(function (v, i) {
      const versionId = idOf(v.id, 'ver');
      const status = STATUSES.indexOf(v.status) === -1 ? 'design' : v.status;
      const votingOpen = STATUSES.indexOf(status) >= STATUSES.indexOf('testing');

      const designIds = {};
      (v.designs || []).forEach(function (d, n) {
        const id = idOf(d.id, 'des');
        designIds[str(d.id)] = id;
        const isFile = d.type === 'file';
        next.designs.push({
          id: id, version_id: versionId, sort_order: n + 1, type: isFile ? 'file' : 'text', saved: isFile || d.saved !== 'temp' ? 'saved' : 'temp',
          created_at: str(d.createdAt), file_name: isFile && d.file ? str(d.file.name) : '', file_url: isFile && d.file ? str(d.file.url) : '',
          title: isFile ? '' : str(d.title).slice(0, 100), purpose: isFile ? '' : str(d.purpose), body: isFile ? '' : str(d.body),
        });
      });

      const expIds = {}; // 글자 → id
      (v.experiments || []).slice(0, LETTERS.length).forEach(function (e, n) {
        const id = idOf(e.id, 'exp');
        expIds[LETTERS[n]] = id;
        next.experiments.push({
          id: id, version_id: versionId, letter: LETTERS[n], saved: e.saved === 'temp' ? 'temp' : 'saved', source_experiment_id: '',
          title: str(e.title).slice(0, 100), purpose: str(e.purpose).slice(0, 500), format: str(e.format), example: str(e.example), prompt: str(e.prompt),
        });
      });
      if (v.final && (status === 'done' || status === 'final')) {
        next.experiments.push({
          id: idOf(v.final.id, 'exp'), version_id: versionId, letter: FINAL, saved: 'saved', source_experiment_id: expIds[v.final.source] || '',
          title: str(v.final.title).slice(0, 100), purpose: str(v.final.purpose).slice(0, 500), format: str(v.final.format), example: str(v.final.example), prompt: str(v.final.prompt),
        });
      }
      const expIdSet = {};
      Object.keys(expIds).forEach(function (l) { expIdSet[expIds[l]] = true; });

      (v.comparisons || []).forEach(function (c, n) {
        const sentId = str(c.id);
        const id = idOf(c.id, 'cmp');
        next.comparisons.push({ id: id, version_id: versionId, no: n + 1, character: str(c.character).slice(0, 100), prompt: str(c.prompt) });
        // 실험안별 이미지와 개별 프롬프트(선택). 둘 중 하나라도 있으면 행을 만든다
        const imgs = c.images || {};
        const prompts = c.prompts || {};
        LETTERS.forEach(function (letter) {
          const img = imgs[letter];
          const url = img && img.url ? str(img.url) : '';
          const prompt = str(prompts[letter]);
          if (!expIds[letter] || (!url && !prompt.trim())) return;
          next.comparison_images.push({ id: newId_('img'), comparison_id: id, experiment_id: expIds[letter], name: url ? str(img.name) : '', url: url, prompt: prompt });
        });
        // 투표·의견: 시트에 있던 것을 그대로 둔다 (의견수렴중 이후 단계이고, 같은 비교 이미지·실험안이 남아 있을 때만)
        if (votingOpen && id === sentId) {
          (oldVotes[id] || []).forEach(function (r) { if (expIdSet[r.experiment_id]) next.votes.push(r); });
          (oldOpinions[id] || []).forEach(function (r) { next.opinions.push(r); });
        }
      });

      next.versions.push({
        id: versionId, tab: area.tab, sub: area.sub, no: i + 1, status: status,
        created_at: str(v.createdAt) || today_(), updated_at: str(v.updatedAt) || today_(), confirmed_at: status === 'final' ? str(v.confirmedAt) : '',
        main_design_id: designIds[str(v.mainDesign)] || '',
        final_experiment_id: (status === 'done' || status === 'final') && v.finalLetter ? expIds[v.finalLetter] || '' : '',
      });
    });

    Object.keys(TABLES).forEach(function (name) { writeTable_(db[name], next[name]); });
    SpreadsheetApp.flush();
    return { ok: true, rev: bumpRev_(p.tab) };
  } finally {
    lock.releaseLock();
  }
}

// ---------- 투표 / 의견 (의견수렴중 단계에서만. Viewer 도 가능) ----------
/** 비교 이미지와 그 버전을 찾고, 의견수렴중(testing)인지 확인한다. */
function votingContext_(db, p) {
  const area = area_(p.tab);
  const cmp = db.comparisons.rows.filter(function (c) { return c.id === p.comparisonId; })[0];
  const version = cmp && db.versions.rows.filter(function (v) { return v.id === cmp.version_id; })[0];
  if (!version || version.tab !== area.tab || (version.sub || '') !== area.sub) throw fail_('비교 이미지를 찾을 수 없습니다. 화면을 새로고침해 주세요.');
  if (version.status !== 'testing') throw fail_('의견수렴이 마감되었거나 아직 시작되지 않았습니다. 화면을 새로고침해 주세요.');
  const letterOf = {};
  db.experiments.rows.forEach(function (e) { if (e.version_id === version.id) letterOf[e.id] = e.letter; });
  return { cmp: cmp, letterOf: letterOf };
}

function votingResult_(db, ctx) {
  const mine = function (r) { return r.comparison_id === ctx.cmp.id; };
  return { ok: true, votes: votesOut_(db.votes.rows.filter(mine), ctx.letterOf), opinions: opinionsOut_(db.opinions.rows.filter(mine)) };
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
    return votingResult_(db, ctx);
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
    return votingResult_(db, ctx);
  } finally {
    lock.releaseLock();
  }
}

// ---------- 파일 ----------
/**
 * 파일을 Drive 폴더에 올린다 (Editor 만).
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
