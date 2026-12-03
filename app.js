(function () {
  "use strict";

  // 아이디는 @webtoon.com 회사 이메일만 허용한다
  const EMAIL_RE = /^[^\s@]+@webtoon\.com$/;
  const ROLES = ["Editor", "Viewer"];

  const $ = (sel) => document.querySelector(sel);
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // 승인 대기·반려 안내창 문구
  const CONTACT = "문의 담당자 : 오하경 (hagyoung.o@webtoon.com)";
  const STATUS_MESSAGES = {
    pending: "승인 대기 중입니다.",
    rejected: "승인이 반려되었습니다.",
  };
  const SESSION_KEY = "spm_user"; // 로그인 유지용 localStorage 키

  // ---------- API (프로토타입 목업) ----------
  // 실제 서버 없이 응답을 흉내 낸다. 백엔드를 붙일 때 이 함수만 바꾸면 된다.
  //
  // 기대하는 응답 형식
  //   login  요청 { id, password }             → { ok: true, user: { id, name, role } }        activate = TRUE
  //                                              { ok: false, status: "pending" }             activate = 빈 칸 (승인 대기)
  //                                              { ok: false, status: "rejected" }            activate = FALSE (반려)
  //                                              { ok: false, message }                       그 밖의 실패 (비밀번호 불일치 등)
  //   signup 요청 { name, id, password, role } → { ok: true }
  //                                              { ok: false, field?, message }   (field 가 있으면 해당 입력칸 아래에 표시)
  //
  // 프로토타입 시연용: 아이디에 "pending" 이 들어가면 승인 대기, "rejected" 가 들어가면 반려 안내창이 뜬다.
  // "viewer" 가 들어가면 Viewer 권한(투표·의견만), "admin" 이 들어가면 Admin 권한으로 로그인된다. 그 밖에는 어떤 아이디·비밀번호로도 Editor 로 로그인된다.
  const MOCK_DELAY_MS = 600;

  // Apps Script 웹 앱 안에서 열렸으면 실제 서버를 부른다 (apps-script/Code.gs 의 api 함수).
  // 로그인하면 받은 토큰을 이후 요청마다 함께 보내고, 서버는 토큰으로 사용자를 확인한다.
  const LIVE = typeof google !== "undefined" && !!(google.script && google.script.run);
  let token = null;

  // 이 창의 번호. 같은 사람이 창(기기)을 두 개 열어도 서버가 서로 다른 곳으로 구분해 수정 잠금을 건다.
  // 새로고침해도 같은 창이면 같은 번호를 쓴다 (sessionStorage)
  const SID = (() => {
    const make = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    try {
      let id = sessionStorage.getItem("ipm.sid");
      if (!id) sessionStorage.setItem("ipm.sid", (id = make()));
      return id;
    } catch (e) {
      return make();
    }
  })();

  function callServer(action, payload) {
    return new Promise((resolve, reject) => {
      google.script.run
        .withSuccessHandler(resolve)
        .withFailureHandler((err) => reject(new Error((err && err.message) || "서버에 연결하지 못했습니다.")))
        .api(action, payload, token);
    });
  }

  // image.js 가 쓰는 서버 호출. 로그인이 만료됐으면 로그인 화면으로 돌려보낸다
  window.Backend = {
    live: LIVE,
    call(action, payload) {
      return callServer(action, Object.assign({}, payload, { sid: SID })).then((data) => {
        if (data && data.auth && currentUser) {
          logout();
          showFormError(loginError, data.message);
        }
        return data;
      });
    },
  };

  function callApi(action, payload) {
    if (LIVE) return callServer(action, payload);
    return new Promise((resolve) => {
      setTimeout(() => {
        if (action === "login") {
          const id = payload.id || "guest@webtoon.com";
          if (id.includes("pending")) return resolve({ ok: false, status: "pending" });
          if (id.includes("rejected")) return resolve({ ok: false, status: "rejected" });
          const role = id.includes("viewer") ? "Viewer" : id.includes("admin") ? "Admin" : "Editor";
          resolve({ ok: true, user: { id, name: id.split("@")[0], role } });
        } else {
          resolve({ ok: true });
        }
      }, MOCK_DELAY_MS);
    });
  }

  // 배포 버전 표시 (로그인 화면 아래, 사이드바 아래).
  // build_gas.py 가 html 파일 네 개에 Code.gs 의 버전을 찍어 넣는다 (window.__BUILD, CSS 의 --build).
  // 다섯 파일의 버전이 모두 같으면 그 버전을, 다르면 파일별 버전을 보여준다 (Apps Script 에 붙여 넣지 않은 파일을 찾는 용도).
  if (LIVE) {
    const build = window.__BUILD || {};
    const style = getComputedStyle(document.documentElement).getPropertyValue("--build").trim().replace(/["']/g, "");
    const show = (text, warn) => {
      [$("#server-version"), $("#app-version")].forEach((el) => {
        el.textContent = text;
        el.hidden = false;
        el.classList.toggle("is-warn", !!warn);
      });
    };
    const report = (server) => {
      const files = [
        ["Code.gs", server],
        ["Index", build.index],
        ["Stylesheet", style],
        ["ImageScript", build.image],
        ["AppScript", build.app],
      ].map(([name, v]) => [name, v || "예전"]);
      const same = files.every(([, v]) => v === files[0][1]) && files[0][1] !== "예전";
      if (same) show(`버전 ${files[0][1]}`);
      else show(`파일 버전이 서로 다릅니다 · ${files.map(([name, v]) => `${name} ${v}`).join(" · ")}`, true);
    };
    callServer("version")
      .then((data) => {
        appUrl = (data && data.url) || "";
        report(data && data.ok ? data.version : "");
      })
      .catch(() => report(""));
  }

  function setLoading(btn, loading) {
    btn.disabled = loading;
    btn.classList.toggle("is-loading", loading);
  }

  function showFormError(el, msg) {
    el.textContent = msg || "";
    el.hidden = !msg;
  }

  // ---------- 모달 ----------
  let lastFocus = null;

  function openModal(modal) {
    lastFocus = document.activeElement;
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    const first = modal.querySelector("input, select, [data-close].btn");
    if (first) first.focus();
  }

  function closeModal(modal) {
    modal.hidden = true;
    if (!document.querySelector(".modal:not([hidden])")) {
      document.body.style.overflow = "";
      if (lastFocus) lastFocus.focus();
    }
  }

  document.querySelectorAll(".modal").forEach((modal) => {
    modal.querySelectorAll("[data-close]").forEach((el) =>
      el.addEventListener("click", () => {
        if (modal.id === "signup-modal") resetSignup();
        closeModal(modal);
      })
    );
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const open = [...document.querySelectorAll(".modal:not([hidden])")].pop();
    if (!open) return;
    if (open.id === "signup-modal") resetSignup();
    closeModal(open);
  });

  window.ImagePage.init({ openModal, closeModal }); // image.js 의 확인 창·휴지통 등이 같은 모달 동작을 쓴다

  // ---------- 로그인 ----------
  const loginForm = $("#login-form");
  const loginError = $("#login-error");
  const loginBtn = $("#login-submit");

  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showFormError(loginError, "");

    const id = loginForm.elements.id.value.trim().toLowerCase();
    const password = loginForm.elements.password.value;

    // 프로토타입: 어떤 아이디·비밀번호(빈 값 포함)로도 로그인된다.

    setLoading(loginBtn, true);
    try {
      const data = await callApi("login", { id, password });
      if (!data.ok) {
        if (STATUS_MESSAGES[data.status]) showStatus(data.status);
        else showFormError(loginError, data.message || "로그인에 실패했습니다.");
        return;
      }
      token = data.token || null;
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify({ ...data.user, token }));
      } catch (err) {
        // 저장소를 못 쓰는 환경이면 새로고침할 때 다시 로그인한다
      }
      showHome(data.user);
    } catch (err) {
      showFormError(loginError, err.message);
    } finally {
      setLoading(loginBtn, false);
    }
  });

  // ---------- 승인 대기 / 반려 안내 ----------
  const statusModal = $("#status-modal");

  function showStatus(status) {
    statusModal.querySelectorAll("[data-status]").forEach((el) => (el.hidden = el.dataset.status !== status));
    $("#status-message").textContent = STATUS_MESSAGES[status];
    $("#status-contact").textContent = CONTACT;
    openModal(statusModal);
  }

  // ---------- 로그인 후 화면 ----------
  // 로그인 정보는 localStorage 에 두어 새로고침하거나 창을 다시 열어도 유지한다. 로그아웃하면 지운다.
  const loginView = $("#login-view");
  const homeView = $("#home-view");
  let currentUser = null;
  const isAdmin = () => !!currentUser && currentUser.role === "Admin";

  function showHome(user) {
    currentUser = user;
    $("#user-name").textContent = user.name;
    $("#user-role").textContent = user.role;
    // Admin 에게만 보이는 것: 사이드바의 Admin 메뉴, BYK 항목 관리 버튼
    document.querySelectorAll("[data-admin-only]").forEach((el) => (el.hidden = !isAdmin()));
    loginView.hidden = true;
    homeView.hidden = false;
    document.body.classList.add("is-app");
    route();
    window.ImagePage.preload(); // Feature · Gen Prompt 의 내용을 미리 받아 둔다
    loadSubs();
    if (isAdmin()) {
      loadUsers();
      loadTickets();
    }
  }

  $("#logout").addEventListener("click", () => window.ImagePage.guardLeave(logout));

  function logout() {
    window.ImagePage.reset(); // 수정 잠금을 풀어야 하므로 토큰을 지우기 전에 부른다
    currentUser = null;
    token = null;
    users = null;
    tickets = null;
    resetTicketForm();
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (err) {
      // 무시
    }
    document.querySelectorAll(".modal:not([hidden])").forEach(closeModal);
    document.body.classList.remove("nav-open");
    loginForm.reset();
    homeView.hidden = true;
    loginView.hidden = false;
    document.body.classList.remove("is-app");
    if (LIVE) liveHash = "";
    else history.replaceState(null, "", location.pathname + location.search);
    shownHash = "";
  }

  // ---------- 화면 이동 (해시 라우팅) ----------
  // #/home, #/feature, #/byk, #/byk/하위항목(예: #/byk/COVER_ENHANCE), #/gen-prompt, #/admin(Admin 만)
  // 영역 주소 뒤에 /v/버전 id/단계 가 붙으면 그 버전의 그 단계 화면을 연다 (예: #/feature/v/ver_ab12/testing, #/byk/COVER_ENHANCE/v/ver_ab12/testing).
  // 화면에서 버전이나 단계를 바꾸면 주소도 따라 바뀌므로, 주소를 복사하거나 '링크 공유' 버튼으로 그 화면을 공유할 수 있다.
  // BYK 처럼 하위 항목이 있는 영역은 드롭다운만 보여주고, 항목을 골라야 화면(폼)이 나온다
  // (예전 주소 #/image/feature 등으로 들어와도 같은 화면을 보여준다)
  const APP_NAME = "Image Prompt Manager";
  const SEP_ICON =
    '<svg class="breadcrumb__sep" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>';

  // Apps Script 웹 앱은 화면이 iframe 안에 있어 주소(location.hash)를 쓸 수 없다.
  // 그래서 주소를 변수(liveHash)로 들고 있고, google.script.history 로 브라우저 주소창에만 반영한다.
  let liveHash = "";
  const getHash = () => (LIVE ? liveHash : location.hash);
  function setHash(hash) {
    if (!LIVE) location.hash = hash;
    else if (hash !== liveHash) navigate(hash);
  }
  function navigate(target) {
    const go = () => {
      liveHash = target;
      try {
        google.script.history.replace(null, {}, target.replace(/^#/, ""));
      } catch (err) {
        // 주소창에 반영하지 못해도 화면 이동은 한다
      }
      route();
    };
    window.ImagePage.guardLeave(go); // 저장 안 된 실험안이 있으면 경고 후 이동
  }
  if (LIVE) {
    // 메뉴·버튼의 링크(#/...)를 눌렀을 때
    document.addEventListener("click", (e) => {
      const link = e.target.closest && e.target.closest('a[href^="#/"]');
      if (!link) return;
      e.preventDefault();
      setHash(link.getAttribute("href"));
    });
    // 처음 열 때 주소창의 # 뒷부분으로 화면을 정한다
    google.script.url.getLocation((loc) => {
      if (!loc.hash || liveHash) return;
      liveHash = "#" + loc.hash.replace(/^#/, "");
      if (currentUser) route();
    });
  }

  let shownHash = ""; // 지금 화면에 보이는 주소 (저장 안 된 실험안 경고에서 취소하면 여기로 되돌린다)
  let areaBase = ""; // 지금 영역의 주소 (#/feature, #/byk/COVER_ENHANCE). 버전·단계는 그 뒤에 붙는다
  let appUrl = ""; // 웹 앱 주소 (…/exec). Apps Script 안에서는 화면이 iframe 이라 서버가 알려준다

  const viewHash = (q) => (q ? `${areaBase}/v/${encodeURIComponent(q.version)}/${q.stage}` : areaBase);

  // image.js 가 부른다: 지금 보는 버전과 단계를 주소창에 반영한다 (화면은 다시 그리지 않는다)
  function setLocation(q) {
    const hash = viewHash(q);
    if (!areaBase || hash === getHash()) return;
    if (LIVE) {
      liveHash = hash;
      try {
        google.script.history.replace(null, {}, hash.replace(/^#/, ""));
      } catch (err) {
        // 주소창에 반영하지 못해도 화면은 그대로 쓴다
      }
    } else history.replaceState(null, "", location.pathname + location.search + hash);
    shownHash = hash;
  }

  // image.js 가 부른다: 그 버전의 그 단계 화면으로 바로 들어오는 주소 ('링크 공유' 버튼)
  function shareUrl(q) {
    const base = LIVE ? appUrl : location.origin + location.pathname + location.search;
    return base && areaBase ? base + viewHash(q) : "";
  }

  function route() {
    if (!currentUser) return;
    shownHash = getHash();
    const parts = getHash().replace(/^#\/?/, "").split("/");
    const [key, rawSub] = parts[0] === "image" ? parts.slice(1) : parts;
    let subKey = rawSub || "";
    try {
      subKey = decodeURIComponent(subKey);
    } catch (err) {
      // 풀 수 없는 주소면 그대로 쓴다 (없는 항목으로 처리된다)
    }
    const area = window.ImagePage.TABS.find((t) => t.key === key); // Feature / BYK / Gen Prompt 중 하나, 없으면 Home
    const sub = (area && area.subs && area.subs.find((s) => s === subKey)) || null; // 고른 하위 항목 (없으면 null)
    // 주소에 버전과 단계가 있으면 (…/v/버전 id/단계) 그 화면을 연다
    const rest = (parts[0] === "image" ? parts.slice(1) : parts).slice(area && area.subs ? 2 : 1);
    const open = rest[0] === "v" && rest[1] ? { version: rest[1], stage: rest[2] || "" } : null;
    areaBase = area && (!area.subs || sub) ? `#/${area.key}${sub ? `/${encodeURIComponent(sub)}` : ""}` : "";
    const admin = key === "admin" && isAdmin(); // Admin 화면 (Admin 이 아니면 Home)
    const adminTickets = admin && parts[1] === "tickets"; // 하위 메뉴: Users(기본) | Ticket
    const imageQa = key === "image-qa"; // Image QA 화면 (모든 권한)
    const navKey = area ? area.key : admin ? "admin" : imageQa ? "image-qa" : "home";
    const subNav = admin ? (adminTickets ? "admin-tickets" : "admin-users") : "";
    const page = area ? "prompt" : adminTickets ? "admin-tickets" : admin ? "admin" : imageQa ? "image-qa" : "home";
    document.body.classList.remove("nav-open"); // 좁은 화면: 메뉴를 고르면 서랍을 닫는다

    document.querySelectorAll("[data-page]").forEach((p) => (p.hidden = p.dataset.page !== page));
    // Admin 은 하위 메뉴(Users, Ticket)가 선택 표시를 받고, Admin 줄은 펼쳐진 표시(is-open)만 받는다
    const mark = (el, active) => {
      el.classList.toggle("is-active", active);
      if (active) el.setAttribute("aria-current", "page");
      else el.removeAttribute("aria-current");
    };
    document.querySelectorAll("[data-nav]").forEach((el) => {
      mark(el, el.dataset.nav === navKey && navKey !== "admin");
      el.classList.toggle("is-open", el.dataset.nav === "admin" && admin);
    });
    document.querySelectorAll("[data-subnav]").forEach((el) => mark(el, el.dataset.subnav === subNav));

    const crumbs = [APP_NAME, area ? area.label : admin ? "Admin" : imageQa ? "Image QA" : "Home"];
    if (sub) crumbs.push(sub);
    if (admin) crumbs.push(adminTickets ? "Ticket" : "Users");
    $("#breadcrumb").innerHTML = crumbs
      .map((c, i) => `<span class="${i === crumbs.length - 1 ? "breadcrumb__current" : "breadcrumb__root"}">${esc(c)}</span>`)
      .join(SEP_ICON);
    if (admin) {
      loadUsers();
      loadTickets();
    }

    if (area) {
      $("#page-title").textContent = area.label;
      // 하위 항목 드롭다운: 하위 항목이 있는 영역에서만 보인다
      const hasSubs = !!area.subs;
      $("#sub-pick").hidden = !hasSubs;
      if (hasSubs) {
        subSelect.dataset.area = area.key;
        subSelect.innerHTML =
          `<option value="">항목을 선택하세요</option>` +
          area.subs.map((s) => `<option value="${esc(s)}" ${s === sub ? "selected" : ""}>${esc(s)}</option>`).join("");
        subSelect.dataset.current = sub || "";
      }
      // 하위 항목을 아직 고르지 않았으면 드롭다운만 보여준다
      const ready = !hasSubs || !!sub;
      $("#image-page").hidden = !ready;
      if (ready)
        window.ImagePage.mount($("#image-page"), {
          tab: sub ? `${area.key}/${sub}` : area.key,
          user: currentUser,
          canEdit: currentUser.role === "Editor" || currentUser.role === "Admin",
          isAdmin: isAdmin(), // 최종 선택·최종 확정·휴지통 비우기는 Admin 만
          open,
          setLocation,
          shareUrl,
        });
      else window.ImagePage.leave();
    } else window.ImagePage.leave(); // 열어 둔 수정 페이지를 닫고 수정 잠금을 푼다
    window.scrollTo(0, 0);
  }

  // 하위 항목 드롭다운: 고르면 주소를 바꾼다 (화면은 hashchange 에서 바뀐다).
  // 저장 안 된 실험안 경고에서 취소할 수 있으므로 드롭다운 표시는 일단 되돌려 둔다.
  const subSelect = $("#sub-select");
  subSelect.addEventListener("change", () => {
    const value = subSelect.value;
    subSelect.value = subSelect.dataset.current;
    setHash(`#/${subSelect.dataset.area}${value ? `/${encodeURIComponent(value)}` : ""}`);
  });

  // ---------- 좁은 화면: 메뉴 서랍 ----------
  $("#menu-toggle").addEventListener("click", () => document.body.classList.toggle("nav-open"));
  $("#nav-backdrop").addEventListener("click", () => document.body.classList.remove("nav-open"));

  // ---------- BYK 하위 항목 관리 (Admin 만) ----------
  // 항목 목록은 서버(byk_subs 시트)에 있다. 시연용(정적 사이트)에서는 메모리에만 있다.
  //   subsState: { subs: [{ id, name }], trashed: [{ id, name, by, at }] }
  const BYK = window.ImagePage.TABS.find((t) => t.key === "byk");
  const subsModal = $("#subs-modal");
  const subsError = $("#subs-error");
  let subsState = { subs: BYK.subs.map((name) => ({ id: name, name })), trashed: [] };
  const currentSub = () => {
    const parts = getHash().replace(/^#\/?/, "").split("/");
    if (parts[0] !== "byk" || !parts[1]) return "";
    try {
      return decodeURIComponent(parts[1]);
    } catch (err) {
      return parts[1];
    }
  };

  function applySubs(data) {
    subsState = { subs: data.subs, trashed: data.trashed || [] };
    window.ImagePage.setSubs(data.subs.map((x) => x.name));
    drawSubs();
    if (currentUser && getHash().replace(/^#\/?/, "").split("/")[0] === "byk" && !window.ImagePage.hasUnsaved()) route();
  }

  function loadSubs() {
    if (!LIVE) return;
    window.Backend.call("listSubs")
      .then((data) => data.ok && applySubs(data))
      .catch(() => {});
  }

  function drawSubs() {
    $("#subs-list").innerHTML = subsState.subs
      .map(
        (x) => `
        <li class="subs-row">
          <input class="input" type="text" maxlength="50" value="${esc(x.name)}" data-sub-name="${esc(x.id)}" aria-label="${esc(x.name)} 이름" />
          <button type="button" class="btn btn--outline btn--xs" data-sub-op="rename" data-id="${esc(x.id)}">이름 변경</button>
          <button type="button" class="btn btn--danger-outline btn--xs" data-sub-op="delete" data-id="${esc(x.id)}">삭제</button>
        </li>`
      )
      .join("");
    $("#subs-trash").innerHTML = subsState.trashed.length
      ? `<h3 class="subs-trash__title">삭제한 항목 <span class="counter">${subsState.trashed.length}</span></h3>
         <ul class="subs-list">${subsState.trashed
           .map(
             (x) => `
           <li class="subs-row subs-row--trashed">
             <span class="subs-row__name"><b>${esc(x.name)}</b><span class="trash__meta">${esc(x.by)} · ${esc(x.at)}</span></span>
             <button type="button" class="btn btn--outline btn--xs" data-sub-op="restore" data-id="${esc(x.id)}">복원</button>
             <button type="button" class="btn btn--danger-outline btn--xs" data-sub-op="purge" data-id="${esc(x.id)}">완전히 삭제</button>
           </li>`
           )
           .join("")}</ul>`
      : "";
  }

  // 시연용: 서버와 같은 규칙으로 메모리의 목록을 바꾼다
  function mockSubOp(p) {
    const all = subsState.subs.concat(subsState.trashed);
    const row = all.find((x) => x.id === p.id);
    const name = String(p.name || "").trim();
    const badName = () => {
      if (!name || name.length > 50) return "항목 이름은 1~50자로 입력해 주세요.";
      if (name.includes("/")) return "항목 이름에 / 는 쓸 수 없습니다.";
      if (all.some((x) => x !== row && x.name === name)) return "같은 이름의 항목이 이미 있습니다 (휴지통 포함).";
      return "";
    };
    let { subs, trashed } = subsState;
    if (p.op === "add") {
      if (badName()) return { ok: false, message: badName() };
      subs = subs.concat([{ id: `sub_${Date.now().toString(36)}`, name }]);
    } else if (!row) return { ok: false, message: "항목을 찾을 수 없습니다." };
    else if (p.op === "rename") {
      if (badName()) return { ok: false, message: badName() };
      subs = subs.map((x) => (x === row ? { ...x, name } : x));
    } else if (p.op === "delete") {
      subs = subs.filter((x) => x !== row);
      trashed = trashed.concat([{ ...row, by: currentUser.name, at: new Date().toLocaleDateString("sv-SE") }]);
    } else if (p.op === "restore") {
      trashed = trashed.filter((x) => x !== row);
      subs = subs.concat([{ id: row.id, name: row.name }]);
    } else if (p.op === "purge") trashed = trashed.filter((x) => x !== row);
    return { ok: true, subs, trashed };
  }

  function subOp(p) {
    subsError.hidden = true;
    const before = subsState.subs.concat(subsState.trashed).find((x) => x.id === p.id);
    const open = currentSub();
    Promise.resolve(LIVE ? window.Backend.call("editSub", p) : mockSubOp(p))
      .then((data) => {
        if (!data.ok) {
          if (!data.auth) showFormError(subsError, data.message || "반영하지 못했습니다.");
          return;
        }
        // 화면이 들고 있는 그 항목의 내용을 새 이름으로 옮기거나 버린다
        if (p.op === "rename" && before && before.name !== p.name.trim()) window.ImagePage.renameArea(`byk/${before.name}`, `byk/${p.name.trim()}`);
        if (before && (p.op === "purge" || (LIVE && p.op === "delete"))) window.ImagePage.dropArea(`byk/${before.name}`);
        if (p.op === "add") $("#subs-new").value = "";
        applySubs(data);
        // 보고 있던 항목의 이름이 바뀌었거나 삭제됐으면 주소를 맞춘다
        if (before && before.name === open) {
          if (p.op === "rename") setHash(`#/byk/${encodeURIComponent(p.name.trim())}`);
          else if (p.op === "delete") setHash("#/byk");
        }
        window.ImagePage.toast({ add: "항목을 추가했습니다.", rename: "이름을 바꿨습니다.", delete: "항목을 삭제했습니다.", restore: "항목을 복원했습니다.", purge: "항목을 완전히 삭제했습니다." }[p.op]);
      })
      .catch((err) => showFormError(subsError, err.message));
  }

  $("#sub-manage").addEventListener("click", () => {
    if (!isAdmin()) return;
    subsError.hidden = true;
    $("#subs-new").value = "";
    drawSubs();
    openModal(subsModal);
  });
  $("#subs-add").addEventListener("submit", (e) => {
    e.preventDefault();
    if (isAdmin()) subOp({ op: "add", name: $("#subs-new").value });
  });
  subsModal.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sub-op]");
    if (!btn || !isAdmin()) return;
    const id = btn.dataset.id;
    const op = btn.dataset.subOp;
    const row = subsState.subs.concat(subsState.trashed).find((x) => x.id === id);
    if (!row) return;
    if (op === "rename") {
      const name = [...subsModal.querySelectorAll("[data-sub-name]")].find((el) => el.dataset.subName === id).value;
      if (name.trim() === row.name) return;
      window.ImagePage.guardLeave(() => subOp({ op, id, name }));
    } else if (op === "delete")
      window.ImagePage.confirm(
        `'${row.name}' 항목을 삭제할까요?\n항목과 그 안의 버전은 휴지통으로 가며, 이 창의 '삭제한 항목'에서 복원할 수 있습니다.`,
        () => window.ImagePage.guardLeave(() => subOp({ op, id })),
        { okLabel: "삭제", danger: true }
      );
    else if (op === "purge")
      window.ImagePage.confirm(
        `'${row.name}' 항목과 그 안의 버전 전체를 완전히 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`,
        () => subOp({ op, id }),
        { okLabel: "완전히 삭제", danger: true }
      );
    else subOp({ op, id });
  });

  // ---------- Admin 화면: 계정 목록 (Admin 만) ----------
  // 이름, 이메일, Permission 만 보여준다. Permission 이 빈칸인 계정(승인 대기)이 있으면 메뉴와 그 줄에 레드닷을 띄운다.
  // Permission 을 지정하면 승인되고, 빈칸으로 되돌리면 승인 대기가 된다. 바뀐 계정은 바로 로그아웃된다.
  const PERMISSIONS = ["Admin", "Editor", "Viewer"];
  const CHEVRON_ICON =
    '<svg class="select-wrap__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>';
  let users = null; // [{ id, name, permission, requested }]
  let demoUsers = null;

  function setUsers(list) {
    users = list;
    showAdminDots();
    drawUsers();
  }

  // 레드닷: Users = 권한을 주지 않은 계정, Ticket = 확인하지 않은 티켓. 둘 중 하나라도 있으면 Admin 줄에도 붙는다
  function showAdminDots() {
    const pendingUsers = !!users && users.some((u) => !u.permission);
    const newTickets = !!tickets && tickets.some((t) => !t.checked);
    $("#admin-users-dot").hidden = !pendingUsers;
    $("#admin-tickets-dot").hidden = !newTickets;
    $("#admin-dot").hidden = !pendingUsers && !newTickets;
  }

  function loadUsers() {
    if (!isAdmin()) return;
    if (LIVE)
      return window.Backend.call("listUsers")
        .then((data) => data.ok && setUsers(data.users))
        .catch(() => {});
    // 시연용 계정 목록
    if (!demoUsers || !demoUsers.some((u) => u.id === currentUser.id))
      demoUsers = [
        { id: currentUser.id, name: currentUser.name, permission: "Admin", requested: "" },
        { id: "minji.kim@webtoon.com", name: "[샘플] 김민지", permission: "Editor", requested: "" },
        { id: "jun.park@webtoon.com", name: "[샘플] 박준", permission: "Viewer", requested: "" },
        { id: "sora.lee@webtoon.com", name: "[샘플] 이소라", permission: "", requested: "Editor" },
      ];
    setUsers(demoUsers);
  }

  function drawUsers() {
    const box = $("#admin-list");
    if (!users) return void (box.innerHTML = `<div class="empty-state empty-state--sm">불러오는 중입니다…</div>`);
    const rows = users
      .map((u) => {
        const self = u.id === currentUser.id;
        const options = [`<option value="" ${u.permission ? "" : "selected"}>(빈칸)</option>`]
          .concat(PERMISSIONS.map((p) => `<option value="${p}" ${u.permission === p ? "selected" : ""}>${p}</option>`))
          .join("");
        return `
          <tr class="${u.permission ? "" : "is-pending"}">
            <td>${esc(u.name)}${self ? `<span class="vote-item__me">나</span>` : ""}</td>
            <td class="admin-table__email">${esc(u.id)}</td>
            <td>
              <div class="perm">
                ${u.permission ? "" : `<span class="red-dot" role="img" aria-label="권한을 주지 않은 계정"></span>`}
                <div class="select-wrap perm__select">
                  <select class="input select" data-perm="${esc(u.id)}" aria-label="${esc(u.name)}의 Permission" ${self ? "disabled" : ""}>${options}</select>
                  ${CHEVRON_ICON}
                </div>
                ${u.requested && !u.permission ? `<span class="perm__req">신청: ${esc(u.requested)}</span>` : ""}
              </div>
            </td>
          </tr>`;
      })
      .join("");
    box.innerHTML = `
      <div class="table-scroll">
        <table class="design-table admin-table">
          <thead><tr><th>이름</th><th>이메일</th><th>Permission</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  $("#admin-list").addEventListener("change", (e) => {
    const el = e.target;
    if (!el.dataset.perm || !isAdmin()) return;
    const id = el.dataset.perm;
    const permission = el.value;
    if (!LIVE) {
      demoUsers = demoUsers.map((u) => (u.id === id ? { ...u, permission, requested: permission ? "" : u.requested || u.permission } : u));
      setUsers(demoUsers);
      return window.ImagePage.toast("Permission을 바꿨습니다.");
    }
    el.disabled = true;
    window.Backend.call("setPermission", { id, permission })
      .then((data) => {
        if (!data.ok) throw new Error(data.message);
        setUsers(data.users);
        window.ImagePage.toast("Permission을 바꿨습니다.");
      })
      .catch((err) => {
        window.ImagePage.toast((err && err.message) || "바꾸지 못했습니다.");
        drawUsers();
      });
  });
  // 새 신청·새 티켓이 들어왔는지 가끔 확인한다 (레드닷)
  if (LIVE)
    setInterval(() => {
      if (document.hidden) return;
      loadUsers();
      loadTickets();
    }, 60000);

  // ---------- Ticket ----------
  // 작성: 사이드바의 Ticket 을 누르면 작성 창이 열린다. 로그인한 사람은 누구나(Viewer 포함) 제출할 수 있다.
  // 목록: Admin · Ticket 화면 (Admin 만). 제목을 누르면 내용, 작성자를 누르면 작성자 정보가 열리고,
  //       '확인'과 '처리 완료'를 체크했다 풀었다 할 수 있다. 확인하지 않은 티켓이 있으면 메뉴에 레드닷이 붙는다.
  const PRIORITIES = ["매우 높음", "높음", "중간", "낮음", "매우 낮음"];
  const TICKET_TITLE_MAX = 100;
  const TICKET_CONTENT_MAX = 1000;
  const TICKET_IMAGES_MAX = 10;
  let ticketFiles = []; // 첨부하려고 고른 이미지 [{ file, stored: 올린 뒤의 { name, url } }]
  const ticketModal = $("#ticket-modal");
  const ticketForm = $("#ticket-form");
  const ticketInfoModal = $("#ticket-info-modal");
  let tickets = null; // [{ id, title, priority, content, images: [{ name, url }], createdAt, checked, checkedBy, done, doneBy, author: { id, name, permission, exists } }]
  let demoTickets = null;

  const ticketCounts = () => {
    $("#ticket-title-count").textContent = `${ticketForm.elements.title.value.length}/${TICKET_TITLE_MAX}`;
    $("#ticket-content-count").textContent = `${ticketForm.elements.content.value.length}/${TICKET_CONTENT_MAX}`;
  };
  const ticketFieldError = (name, msg) => {
    ticketForm.querySelector(`[data-for="${name}"]`).textContent = msg || "";
    if (name !== "files") ticketForm.elements[name].classList.toggle("is-invalid", !!msg);
  };
  function clearTicketErrors() {
    ["title", "priority", "content", "files"].forEach((name) => ticketFieldError(name, ""));
    showFormError($("#ticket-error"), "");
  }
  function resetTicketForm() {
    ticketForm.reset();
    ticketFiles = [];
    drawTicketFiles();
    clearTicketErrors();
    ticketCounts();
  }

  // 첨부 이미지: 고른 파일의 이름만 보여준다. 서버에는 제출할 때 올린다 (작성을 그만두면 올라가는 파일이 없다)
  const fileSize = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`);
  function drawTicketFiles() {
    $("#ticket-files-count").textContent = `${ticketFiles.length}/${TICKET_IMAGES_MAX}`;
    $("#ticket-file-list").innerHTML = ticketFiles
      .map(
        (x, i) => `
          <li class="ticket-file">
            <span class="ticket-file__name">${esc(x.file.name)}</span>
            <span class="ticket-file__size">${fileSize(x.file.size)}</span>
            <button type="button" class="ticket-file__remove" data-remove-file="${i}" aria-label="${esc(x.file.name)} 빼기" title="빼기">×</button>
          </li>`
      )
      .join("");
  }
  $("#ticket-files").addEventListener("change", (e) => {
    const picked = [...e.target.files];
    e.target.value = ""; // 같은 파일을 다시 고를 수 있게
    const images = picked.filter((f) => window.ImagePage.files.isImage(f));
    const room = TICKET_IMAGES_MAX - ticketFiles.length;
    ticketFiles = ticketFiles.concat(images.slice(0, room).map((file) => ({ file, stored: null })));
    drawTicketFiles();
    const notes = [];
    if (images.length < picked.length) notes.push("png, jpg, jpeg 파일만 첨부할 수 있습니다.");
    if (images.length > room) notes.push(`이미지는 ${TICKET_IMAGES_MAX}장까지 첨부할 수 있습니다.`);
    ticketFieldError("files", notes.join(" "));
  });
  $("#ticket-file-list").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-file]");
    if (!btn) return;
    ticketFiles.splice(Number(btn.dataset.removeFile), 1);
    drawTicketFiles();
    ticketFieldError("files", "");
  });

  // 닫아도 적던 내용은 남겨 둔다 (제출하거나 로그아웃하면 지운다)
  $("#open-ticket").addEventListener("click", () => {
    if (!currentUser) return;
    document.body.classList.remove("nav-open");
    openModal(ticketModal);
  });
  ticketForm.addEventListener("input", (e) => {
    ticketCounts();
    if (e.target.name && e.target.name !== "files") ticketFieldError(e.target.name, "");
  });

  // 시연용 첨부 이미지 (색 칸에 글자만 있는 그림)
  const demoShot = (label, color) => ({
    name: `[샘플] ${label}.png`,
    url: "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="${color}"/><text x="240" y="145" font-family="sans-serif" font-size="26" font-weight="700" text-anchor="middle" fill="#374151">[샘플] ${label}</text></svg>`),
  });

  // 시연용 티켓 (정적 사이트). 작성자는 시연용 계정 목록의 사람들이다
  function demoTicketList() {
    if (!demoTickets)
      demoTickets = [
        { id: "tic_sample3", userId: "jun.park@webtoon.com", name: "[샘플] 박준", title: "[샘플] 투표 화면에서 이미지가 늦게 뜹니다", priority: "높음", content: "[샘플] 의견수렴중 화면을 열면 이미지가 한참 뒤에 나옵니다.\n확인 부탁드립니다.", images: [demoShot("화면 1", "#dbeafe"), demoShot("화면 2", "#fce7f3")], createdAt: "2026-11-30 14:20", checked: false, checkedBy: "", done: false, doneBy: "" },
        { id: "tic_sample2", userId: "minji.kim@webtoon.com", name: "[샘플] 김민지", title: "[샘플] BYK 항목 추가 요청", priority: "중간", content: "[샘플] BYK에 새 항목 하나를 추가해 주세요.", createdAt: "2026-11-28 10:05", checked: true, checkedBy: "[샘플] 관리자", done: false, doneBy: "" },
        { id: "tic_sample1", userId: "left@webtoon.com", name: "[샘플] 퇴사자", title: "[샘플] 권한 변경 요청", priority: "매우 낮음", content: "[샘플] Viewer에서 Editor로 바꿔 주세요.", createdAt: "2026-11-20 09:00", checked: true, checkedBy: "[샘플] 관리자", done: true, doneBy: "[샘플] 관리자" },
      ];
    const people = demoUsers || [];
    return demoTickets.map((t) => {
      const who = people.find((u) => u.id === t.userId);
      return { ...t, images: t.images || [], author: { id: t.userId, name: who ? who.name : t.name, permission: who ? who.permission : "", exists: !!who } };
    });
  }

  ticketForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    clearTicketErrors();
    const v = { title: ticketForm.elements.title.value.trim(), priority: ticketForm.elements.priority.value, content: ticketForm.elements.content.value.trim() };
    const errors = {};
    if (!v.title) errors.title = "제목을 입력해 주세요.";
    else if (v.title.length > TICKET_TITLE_MAX) errors.title = `제목은 ${TICKET_TITLE_MAX}자 이내로 입력해 주세요.`;
    if (!PRIORITIES.includes(v.priority)) errors.priority = "중요도를 선택해 주세요.";
    if (!v.content) errors.content = "내용을 입력해 주세요.";
    else if (v.content.length > TICKET_CONTENT_MAX) errors.content = `내용은 ${TICKET_CONTENT_MAX}자 이내로 입력해 주세요.`;
    Object.keys(errors).forEach((name) => ticketFieldError(name, errors[name]));
    const firstBad = ["title", "priority", "content"].find((name) => errors[name]);
    if (firstBad) return ticketForm.elements[firstBad].focus();

    const btn = $("#ticket-submit");
    setLoading(btn, true);
    try {
      // 첨부 이미지를 차례로 올린다 (이미 올린 것은 다시 올리지 않는다). 올린 뒤 티켓에 그 목록을 붙여 제출한다
      for (let i = 0; i < ticketFiles.length; i++) {
        if (ticketFiles[i].stored) continue;
        showFormError($("#ticket-error"), "");
        ticketFieldError("files", `이미지를 올리는 중입니다 (${i + 1}/${ticketFiles.length})…`);
        ticketFiles[i].stored = await window.ImagePage.files.storeTicketImage(ticketFiles[i].file);
      }
      ticketFieldError("files", "");
      v.images = ticketFiles.map((x) => x.stored);
      let data = { ok: true };
      if (LIVE) data = await window.Backend.call("createTicket", v);
      else {
        demoTicketList();
        demoTickets.unshift({ id: "tic_" + Date.now().toString(36), userId: currentUser.id, name: currentUser.name, ...v, createdAt: new Date().toISOString().slice(0, 16).replace("T", " "), checked: false, checkedBy: "", done: false, doneBy: "" });
      }
      if (!data.ok) {
        if (data.auth) return closeModal(ticketModal);
        if (data.field) ticketFieldError(data.field, data.message);
        else showFormError($("#ticket-error"), data.message || "제출하지 못했습니다.");
        return;
      }
      resetTicketForm();
      closeModal(ticketModal);
      window.ImagePage.toast("티켓을 제출했습니다.");
      loadTickets(); // Admin 이면 목록과 레드닷을 바로 맞춘다
    } catch (err) {
      ticketFieldError("files", "");
      showFormError($("#ticket-error"), (err && err.message) || "서버에 연결하지 못했습니다.");
    } finally {
      setLoading(btn, false);
    }
  });

  function setTickets(list) {
    tickets = list;
    showAdminDots();
    drawTickets();
  }

  function loadTickets() {
    if (!isAdmin()) return;
    if (LIVE)
      return window.Backend.call("listTickets")
        .then((data) => data.ok && setTickets(data.tickets))
        .catch(() => {});
    setTickets(demoTicketList());
  }

  const prioChip = (p) => `<span class="prio prio--${PRIORITIES.indexOf(p) + 1}">${esc(p)}</span>`;

  function drawTickets() {
    const box = $("#ticket-list");
    if (!tickets) return void (box.innerHTML = `<div class="empty-state empty-state--sm">불러오는 중입니다…</div>`);
    if (!tickets.length) return void (box.innerHTML = `<div class="empty-state empty-state--sm">제출된 티켓이 없습니다.</div>`);
    const check = (t, field, label) =>
      `<input type="checkbox" class="ticket-check" data-ticket-check="${field}" data-id="${esc(t.id)}" ${t[field] ? "checked" : ""} aria-label="${esc(t.title)} ${label}" title="${t[field] && t[field + "By"] ? esc(t[field + "By"]) + " 님이 표시" : label}" />`;
    const rows = tickets
      .map(
        (t) => `
          <tr class="${t.checked ? "" : "is-new"}${t.done ? " is-done" : ""}">
            <td class="ticket-table__author"><button type="button" class="design-link" data-ticket-author="${esc(t.id)}">${esc(t.author.name)}</button></td>
            <td class="ticket-table__title">
              <span class="ticket-title">
                ${t.checked ? "" : `<span class="red-dot" role="img" aria-label="확인하지 않은 티켓"></span>`}
                <button type="button" class="design-link" data-ticket-title="${esc(t.id)}">${esc(t.title)}</button>
                ${t.images.length ? `<span class="ticket-images-count">이미지 ${t.images.length}장</span>` : ""}
              </span>
            </td>
            <td>${prioChip(t.priority)}</td>
            <td class="ticket-table__check">${check(t, "checked", "확인")}</td>
            <td class="ticket-table__check">${check(t, "done", "처리 완료")}</td>
          </tr>`
      )
      .join("");
    box.innerHTML = `
      <div class="table-scroll">
        <table class="design-table ticket-table">
          <thead><tr><th>작성자</th><th>제목</th><th>중요도</th><th class="ticket-table__check">확인</th><th class="ticket-table__check">처리 완료</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  function showTicketInfo(title, body) {
    $("#ticket-info-title").textContent = title;
    $("#ticket-info-body").innerHTML = body;
    openModal(ticketInfoModal);
  }

  $("#ticket-list").addEventListener("click", (e) => {
    if (!isAdmin() || !tickets) return;
    const titleBtn = e.target.closest("[data-ticket-title]");
    const authorBtn = e.target.closest("[data-ticket-author]");
    const t = tickets.find((x) => x.id === (titleBtn ? titleBtn.dataset.ticketTitle : authorBtn ? authorBtn.dataset.ticketAuthor : ""));
    if (!t) return;
    if (titleBtn) {
      // 내용 아래에 첨부 이미지를 보여준다
      const images = t.images.length
        ? `<p class="ticket-info__images-title">첨부 이미지 ${t.images.length}장</p>
           <ul class="ticket-info__images">${t.images.map((img) => `<li><figure>${window.ImagePage.files.img(img.url, img.name)}<figcaption>${esc(img.name)}</figcaption></figure></li>`).join("")}</ul>`
        : "";
      showTicketInfo(
        t.title,
        `<p class="ticket-info__meta">${prioChip(t.priority)}<span>${esc(t.author.name)}</span><span>${esc(t.createdAt)}</span></p>
         <p class="ticket-info__content">${esc(t.content)}</p>${images}`
      );
      window.ImagePage.files.resolve();
    } else
      showTicketInfo(
        "작성자",
        `<dl class="ticket-info__list">
           <dt>이름</dt><dd>${esc(t.author.name)}</dd>
           <dt>이메일</dt><dd>${esc(t.author.id)}</dd>
           <dt>Permission</dt><dd>${t.author.permission ? esc(t.author.permission) : t.author.exists ? "(빈칸)" : "(계정 없음)"}</dd>
         </dl>`
      );
  });

  // 확인 / 처리 완료: Admin 이 체크했다 풀었다 할 수 있다
  $("#ticket-list").addEventListener("change", (e) => {
    const el = e.target;
    if (!el.dataset.ticketCheck || !isAdmin()) return;
    const id = el.dataset.id;
    const field = el.dataset.ticketCheck;
    const on = el.checked;
    if (!LIVE) {
      demoTickets = demoTickets.map((t) => (t.id === id ? { ...t, [field]: on, [field + "By"]: on ? currentUser.name : "" } : t));
      return setTickets(demoTicketList());
    }
    el.disabled = true;
    window.Backend.call("setTicket", { id, field, on })
      .then((data) => {
        if (!data.ok) throw new Error(data.message);
        setTickets(data.tickets);
      })
      .catch((err) => {
        window.ImagePage.toast((err && err.message) || "바꾸지 못했습니다.");
        drawTickets();
      });
  });

  // 저장하지 않은 실험안이 있는데 다른 메뉴로 가려 하면, 주소를 되돌리고 경고 창을 띄운다.
  // 벗어나겠다고 하면 그때 이동한다.
  window.addEventListener("hashchange", () => {
    if (!window.ImagePage.hasUnsaved()) return route();
    const target = location.hash;
    history.replaceState(null, "", location.pathname + location.search + shownHash);
    window.ImagePage.guardLeave(() => {
      location.hash = target;
    });
  });

  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    // 서버를 쓸 때는 토큰이 있어야 로그인을 이어 간다 (토큰이 만료됐으면 첫 요청에서 로그인 화면으로 돌아간다)
    if (saved && saved.name && (!LIVE || saved.token)) {
      token = saved.token || null;
      showHome({ id: saved.id, name: saved.name, role: saved.role });
    }
  } catch (e) {
    // 저장된 로그인 정보를 읽지 못하면 로그인 화면에서 시작한다
  }

  // ---------- 비밀번호 변경 ----------
  const pwModal = $("#pw-modal");
  const pwForm = $("#pw-form");
  const pwError = $("#pw-error");
  const pwBtn = $("#pw-submit");
  const PW_FIELDS = ["current", "next", "confirm"];
  const weakPassword = (p) => p.length < 8 || !/[A-Za-z]/.test(p) || !/[0-9]/.test(p) || !/[^A-Za-z0-9]/.test(p);

  function setPwError(name, msg) {
    pwForm.elements[name].classList.toggle("is-invalid", !!msg);
    pwForm.querySelector(`.field__error[data-for="${name}"]`).textContent = msg || "";
  }

  $("#open-pw").addEventListener("click", () => {
    pwForm.reset();
    PW_FIELDS.forEach((n) => setPwError(n, ""));
    showFormError(pwError, "");
    openModal(pwModal);
  });
  PW_FIELDS.forEach((n) => pwForm.elements[n].addEventListener("input", () => setPwError(n, "")));

  pwForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showFormError(pwError, "");
    const v = { current: pwForm.elements.current.value, next: pwForm.elements.next.value, confirm: pwForm.elements.confirm.value };
    const errors = {};
    if (!v.current) errors.current = "현재 비밀번호를 입력해 주세요.";
    if (!v.next) errors.next = "새 비밀번호를 입력해 주세요.";
    else if (weakPassword(v.next)) errors.next = "영문, 숫자, 기호를 모두 포함해 8자 이상 입력해 주세요.";
    else if (v.next === v.current) errors.next = "현재 비밀번호와 다른 비밀번호를 입력해 주세요.";
    if (v.confirm !== v.next) errors.confirm = "새 비밀번호와 같게 입력해 주세요.";
    PW_FIELDS.forEach((n) => setPwError(n, errors[n]));
    const firstInvalid = PW_FIELDS.find((n) => errors[n]);
    if (firstInvalid) return pwForm.elements[firstInvalid].focus();

    setLoading(pwBtn, true);
    try {
      // 정적 사이트(시연용)에서는 저장하지 않고 완료 안내만 띄운다
      const data = LIVE ? await window.Backend.call("changePassword", { current: v.current, next: v.next }) : { ok: true };
      if (!data.ok) {
        if (data.auth) return closeModal(pwModal);
        if (data.field) setPwError(data.field, data.message);
        else showFormError(pwError, data.message || "비밀번호를 바꾸지 못했습니다.");
        return;
      }
      pwForm.reset();
      pwModal.hidden = true;
      $("#done-message").textContent = "비밀번호가 변경되었습니다.";
      openModal(doneModal);
    } catch (err) {
      showFormError(pwError, err.message);
    } finally {
      setLoading(pwBtn, false);
    }
  });

  // ---------- 회원가입 ----------
  const signupModal = $("#signup-modal");
  const doneModal = $("#done-modal");
  const signupForm = $("#signup-form");
  const signupError = $("#signup-error");
  const signupBtn = $("#signup-submit");
  const SIGNUP_DONE = $("#done-message").textContent; // 신청 완료 안내 문구 (같은 안내창을 비밀번호 변경 완료에도 쓴다)

  $("#open-signup").addEventListener("click", () => openModal(signupModal));

  function setFieldError(name, msg) {
    const input = signupForm.elements[name];
    const err = signupForm.querySelector(`.field__error[data-for="${name}"]`);
    input.classList.toggle("is-invalid", !!msg);
    err.textContent = msg || "";
  }

  function validateSignup(v) {
    const errors = {};
    if (!v.name) errors.name = "이름을 입력해 주세요.";
    else if (v.name.length > 100) errors.name = "이름은 100자 이내로 입력해 주세요.";

    if (!v.id) errors.id = "회사 이메일 주소를 입력해 주세요.";
    else if (!EMAIL_RE.test(v.id)) errors.id = "@webtoon.com 이메일 주소만 사용할 수 있습니다.";

    if (!v.password) errors.password = "비밀번호를 입력해 주세요.";
    else if (
      v.password.length < 8 ||
      !/[A-Za-z]/.test(v.password) ||
      !/[0-9]/.test(v.password) ||
      !/[^A-Za-z0-9]/.test(v.password)
    ) errors.password = "영문, 숫자, 기호를 모두 포함해 8자 이상 입력해 주세요.";

    if (!ROLES.includes(v.role)) errors.role = "권한을 선택해 주세요.";
    return errors;
  }

  function readSignup() {
    return {
      name: signupForm.elements.name.value.trim(),
      id: signupForm.elements.id.value.trim().toLowerCase(),
      password: signupForm.elements.password.value,
      role: signupForm.elements.role.value,
    };
  }

  function resetSignup() {
    signupForm.reset();
    ["name", "id", "password", "role"].forEach((n) => setFieldError(n, ""));
    showFormError(signupError, "");
  }

  // 입력 중에는 해당 필드 에러만 지운다
  ["name", "id", "password", "role"].forEach((n) => {
    const evt = n === "role" ? "change" : "input";
    signupForm.elements[n].addEventListener(evt, () => setFieldError(n, ""));
  });

  signupForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    showFormError(signupError, "");

    const values = readSignup();
    const errors = validateSignup(values);
    ["name", "id", "password", "role"].forEach((n) => setFieldError(n, errors[n]));
    const firstInvalid = ["name", "id", "password", "role"].find((n) => errors[n]);
    if (firstInvalid) {
      signupForm.elements[firstInvalid].focus();
      return;
    }

    setLoading(signupBtn, true);
    try {
      const data = await callApi("signup", values);
      if (!data.ok) {
        if (data.field) setFieldError(data.field, data.message);
        else showFormError(signupError, data.message || "신청에 실패했습니다.");
        return;
      }
      resetSignup();
      signupModal.hidden = true;
      $("#done-message").textContent = SIGNUP_DONE;
      openModal(doneModal);
    } catch (err) {
      showFormError(signupError, err.message);
    } finally {
      setLoading(signupBtn, false);
    }
  });
})();
