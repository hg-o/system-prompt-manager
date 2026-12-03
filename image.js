// Feature / BYK / Gen Prompt 화면: 영역별 프롬프트 버전과 실험 관리 (프로토타입)
// 세 영역은 같은 화면을 쓰고 데이터만 따로 가진다. 사이드바와 Home 의 버튼으로 오간다 (코드에서는 영역을 tab 이라 부른다).
// BYK 는 하위 항목(BYK_SUBS)으로 나뉘고, 항목마다 같은 화면을 쓰며 데이터를 따로 가진다 (tab 값: "byk/항목"). 항목 드롭다운과 항목 관리는 app.js 가 그린다.
//
// Apps Script 웹 앱에서는 서버(스프레드시트)에 저장하고, 정적 사이트에서는 메모리의 샘플 데이터로 동작한다 (HANDOFF.md 참고).
// 권한: Viewer 는 투표·의견만, Editor 는 작성과 의견수렴중까지의 진행, Admin 은 여기에 더해 최종 선택·최종 확정·휴지통 비우기.
//
// 버전 진행 단계(status):
//   실험 설계(design) → 실험안 작성(draft) → 의견수렴중(testing) → 실험완료(done) → 최종(final)
// 다음 단계로는 각 단계의 확정 버튼으로 넘어가고, 의견수렴중·실험완료·최종에서는 '전단계로 돌아가기'로 한 단계 되돌릴 수 있다.
//
//   실험 설계    실험 설계안을 여러 개 올린다 ('+ 실험 설계안' → 파일 첨부 / 직접 작성). 목록에서 대표 설계안을 고른다
//   실험안 작성  실험안(A~J)을 추가·작성(임시저장 / 저장)·삭제하고, 그 아래 '비교 이미지'에 실험안별 이미지를 올린다.
//                '실험안 후보 확정' → 의견수렴중 (비교 이미지가 하나 이상이고 빈 이미지 칸이 없어야 한다)
//   의견수렴중   비교 이미지마다 실험안 이미지에 투표(여러 개 가능)하고 의견(선택)을 남긴다. '최종 선택'(Admin) → 목록에서 고르기 → '확정' → 실험완료 (최종안 사본 Vn-Final 생성)
//   실험완료     Vn-Final 을 다듬고 '최종 확정'(Admin) → 최종. 아래에 최종 선택된 실험안의 이미지를 모아 보여준다
//   최종         모두 읽기 전용. '새 버전으로 사본 생성'(최종본 하나를 새 버전의 A안으로)과 '전단계로 돌아가기'만 가능
//
// 상태바에서 지나온 단계를 누르면 그 단계 화면을 볼 수 있다 (보는 단계 = view).
// 의견수렴중이 되면 실험 설계·실험안 작성은 보기 전용이 되고, 지나간 단계는 모두 보기 전용이다.
// 보기 전용으로 잠긴 단계는 상태바의 단계 이름 옆에 자물쇠 아이콘이 붙는다.
//
// 버전·실험안을 삭제하면 번호를 다시 매긴다 (V1 삭제 → V2 가 V1, 실험 B 삭제 → C 가 B). 삭제한 것은 휴지통으로 가고 복원할 수 있다.
(function () {
  "use strict";

  // Apps Script 웹 앱 안에서 열렸으면 실제 서버(스프레드시트·Drive)를 쓰고,
  // 아니면(Vercel 등 정적 사이트) 메모리에만 있는 샘플 데이터로 동작한다.
  const LIVE = typeof google !== "undefined" && !!(google.script && google.script.run);
  const server = (action, payload) => window.Backend.call(action, payload); // app.js 가 만든다
  // 바뀌지 않는 고유 ID (버전·설계안·실험안·비교 이미지). 번호·글자는 표시용이라 식별자로 쓰지 않는다
  const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  // BYK 의 하위 항목. 항목마다 Feature · Gen Prompt 와 같은 화면을 쓰고 데이터를 따로 가진다
  const DEFAULT_SUBS = [
    "INPUT_SAFETY_CHECK",
    "CHARACTER_EXTRACTION",
    "COVER_ENHANCE",
    "SNAPSHOT_ENHANCE",
    "RETRIEVAL_QUERY",
    "COVER_IMAGE_GEN",
    "SNAPSHOT_IMAGE_GEN",
    "SNAPSHOT_CONTINUITY",
    "IMAGE_VALIDATOR",
    "IMAGE_SAFETY_CHECK",
  ];
  // 지금 쓰는 항목 목록. Admin 이 추가·이름 변경·삭제할 수 있다 (app.js 가 setSubs 로 바꾼다)
  const BYK_SUBS = DEFAULT_SUBS.slice();
  const TABS = [
    { key: "feature", label: "Feature" },
    // singlePrompt: 실험안의 '프롬프트 형식'·'프롬프트 예시' 대신 '프롬프트' 입력창 하나만 쓴다
    { key: "byk", label: "BYK", subs: BYK_SUBS, singlePrompt: true }, // 하위 항목이 있는 영역: 드롭다운에서 하나를 골라야 화면이 나온다
    { key: "gen-prompt", label: "Gen Prompt" },
  ];
  const LETTERS = "ABCDEFGHIJ".split(""); // 한 버전당 실험 최대 10개 (A~J)
  const FINAL = "Final"; // 실험완료 때 만드는 최종본의 이름 (Vn-Final)
  const NEW = "__new"; // 버전 드롭다운 맨 위 "새 버전 추가" 항목의 값
  const TITLE_MAX = 100;
  const EXP_PURPOSE_MAX = 500;
  const CHARACTER_MAX = 100; // 비교 이미지의 캐릭터
  const OPINION_MAX = 500; // 비교 이미지별 의견
  const DELETE_PHRASE = "Delete This Version"; // 삭제 확인 창에 직접 입력해야 하는 문구
  const IMAGE_EXT_RE = /\.(png|jpe?g)$/i;
  const DESIGN_IMAGES_MAX = 10; // 직접 작성한 설계안에 붙일 수 있는 이미지 수
  const VOTE_CRITERIA_MAX = 100; // 의견수렴중의 '투표 기준' (한 줄)
  const DESIGN_UPLOAD = "design-form:"; // uploading 에 넣는 표시의 앞부분
  const IMAGE_TYPES = ["image/png", "image/jpeg"];
  // 실험 설계안 파일: html, pptx, pdf, word 만. 용량 제한 없음
  const DESIGN_EXT_RE = /\.(html?|pptx|pdf|docx?)$/i;
  const DESIGN_ACCEPT = ".html,.htm,.pptx,.pdf,.doc,.docx";
  // '전단계로 돌아가기' 확인 문구
  const BACK_MESSAGES = {
    testing: "이전 단계로 돌아가면 현재까지 진행된 투표 및 작성된 의견이 모두 초기화됩니다. 전단계로 돌아가시겠습니까?",
    done: "이전 단계로 돌아가면 현재까지 작성된 내용이 모두 초기화됩니다. 전단계로 돌아가시겠습니까?",
    final: "'실험완료' 단계로 돌아가면 최종 확정이 풀리고, 지금 최종본 내용 그대로 다시 수정할 수 있게 됩니다. 전단계로 돌아가시겠습니까?",
  };
  const UNSAVED_MESSAGE =
    "저장되지 않은 실험안이 있습니다. 페이지에서 벗어나시면 작성된 내용이 사라질 수 있습니다. 페이지에서 벗어나시겠습니까?";
  const UNSAVED_DESIGN_MESSAGE =
    "저장되지 않은 실험 설계안이 있습니다. 페이지에서 벗어나시면 작성된 내용이 사라질 수 있습니다. 페이지에서 벗어나시겠습니까?";

  const STATUSES = [
    { key: "design", label: "실험 설계" },
    { key: "draft", label: "실험안 작성" },
    { key: "testing", label: "의견수렴중" },
    { key: "done", label: "실험완료" },
    { key: "final", label: "최종" },
  ];
  const stageIdx = (key) => STATUSES.findIndex((s) => s.key === key);

  const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // ---------- 복제 ----------
  // 실험안: { id, letter, title, purpose, format, example, prompt, saved: "temp"(임시저장) | "saved"(저장) }
  //   Feature · Gen Prompt 는 format(프롬프트 형식)·example(프롬프트 예시)을, BYK 는 prompt(프롬프트) 하나만 쓴다
  // 이미지는 실험안이 아니라 비교 이미지(version.comparisons)에 실험안별로 붙는다
  const cloneExp = (e) => ({ ...e });
  const copyExp = (e, letter = e.letter) => ({ ...e, id: uid("exp"), letter, saved: "saved" });
  const makeFinal = (e) => ({ ...copyExp(e, FINAL), source: e.letter });

  // ---------- 본문 서식 (실험 설계안 직접 작성) ----------
  // 본문은 서식이 들어간 HTML 로 저장한다. 허용하는 것: 제목(h3), 본문 문단(p), 굵게(b), 불렛 목록(ul/li), 구분선(hr), 표(table/tbody/tr/th/td), 줄바꿈(br).
  // 그 밖의 태그와 모든 속성은 버린다 (화면에 innerHTML 로 넣으므로 반드시 거른다. 서버에서도 똑같이 걸러야 한다).
  // 브라우저 편집기는 문단 안에 목록·구분선을 끼워 넣기도 하므로, 저장할 때 블록을 한 줄로 펴서 정리한다.
  const RTE_DROP = ["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE", "NOSCRIPT", "SVG", "MATH"];
  const RTE_HEADINGS = ["H1", "H2", "H3", "H4", "H5", "H6"];
  const RTE_PARAS = ["P", "DIV", "LI", "BLOCKQUOTE", "PRE"];

  // 글자 서식만 남긴다: 글자, 줄바꿈(br), 굵게(b). 그 밖의 태그는 내용만 남긴다
  function richInline(node) {
    return [...node.childNodes]
      .map((n) => {
        if (n.nodeType === Node.TEXT_NODE) return esc(n.nodeValue);
        if (n.nodeType !== Node.ELEMENT_NODE) return "";
        const tag = n.tagName.toUpperCase();
        if (RTE_DROP.includes(tag) || tag === "HR") return "";
        if (tag === "BR") return "<br>";
        const inner = richInline(n);
        return (tag === "B" || tag === "STRONG") && inner ? `<b>${inner}</b>` : inner;
      })
      .join("");
  }

  // 표의 칸: 글자 서식만 남기고, 칸 안의 줄(문단)은 줄바꿈으로 바꾼다. 빈 칸은 <br> 하나를 둔다
  function richCell(cell) {
    const lines = [];
    let run = "";
    const flush = () => {
      if (run.replace(/<br>/g, "").replace(/&nbsp;/g, " ").trim()) lines.push(run.replace(/(<br>)+$/, ""));
      run = "";
    };
    cell.childNodes.forEach((n) => {
      const tag = n.nodeType === Node.ELEMENT_NODE ? n.tagName.toUpperCase() : "";
      if (RTE_PARAS.includes(tag) || RTE_HEADINGS.includes(tag) || tag === "UL" || tag === "OL") {
        flush();
        [...(tag === "UL" || tag === "OL" ? n.children : [n])].forEach((x) => {
          run = richInline(x);
          flush();
        });
      } else if (tag === "BR") run += "<br>";
      else if (tag) {
        const inner = RTE_DROP.includes(tag) || tag === "HR" ? "" : richInline(n);
        run += (tag === "B" || tag === "STRONG") && inner ? `<b>${inner}</b>` : inner;
      } else if (n.nodeType === Node.TEXT_NODE) run += esc(n.nodeValue);
    });
    flush();
    return lines.join("<br>") || "<br>";
  }

  // 표: table > tbody > tr > th | td 만 남긴다 (칸 합치기 등 속성은 버린다)
  function richTable(table) {
    const rows = [...table.querySelectorAll("tr")]
      .filter((tr) => tr.closest("table") === table)
      .map((tr) =>
        [...tr.children]
          .filter((c) => c.tagName === "TD" || c.tagName === "TH")
          .map((c) => `<${c.tagName.toLowerCase()}>${richCell(c)}</${c.tagName.toLowerCase()}>`)
          .join("")
      )
      .filter(Boolean);
    return rows.length ? `<table><tbody>${rows.map((r) => `<tr>${r}</tr>`).join("")}</tbody></table>` : "";
  }

  // 블록 단위로 정리한다: 제목(h3), 문단(p), 목록(ul/li), 구분선(hr), 표(table). 블록 밖에 놓인 글자는 문단으로 감싼다
  function richBlocks(node) {
    let out = "";
    let run = "";
    const flush = () => {
      if (run.replace(/&nbsp;/g, " ").trim()) out += `<p>${run}</p>`; // 빈 줄(<br>만 있는 문단)은 남긴다
      run = "";
    };
    node.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) return void (run += esc(n.nodeValue));
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const tag = n.tagName.toUpperCase();
      if (RTE_DROP.includes(tag)) return;
      if (tag === "BR") return void (run += "<br>");
      if (tag === "HR") {
        flush();
        out += "<hr>";
      } else if (RTE_HEADINGS.includes(tag)) {
        flush();
        const inner = richInline(n);
        if (inner.trim()) out += `<h3>${inner}</h3>`;
      } else if (tag === "TABLE") {
        flush();
        out += richTable(n);
      } else if (tag === "UL" || tag === "OL") {
        flush();
        const items = [...n.children].map((li) => richInline(li)).filter((x) => x.trim());
        if (items.length) out += `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>`;
      } else if (RTE_PARAS.includes(tag)) {
        flush();
        out += richBlocks(n);
      } else {
        const inner = richInline(n);
        run += (tag === "B" || tag === "STRONG") && inner ? `<b>${inner}</b>` : inner;
      }
    });
    flush();
    return out;
  }

  function sanitizeRich(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = String(html || "");
    return richBlocks(tpl.content);
  }
  // 글자도 구분선도 표도 없으면 빈 본문으로 본다
  const isRichEmpty = (html) => !/<hr>|<table>/.test(html) && !html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();

  // 본문 도구 모음: 제목 / 본문 / 굵게 / 불렛 목록 / 구분선
  const RTE_TOOLS = [
    { cmd: "h3", label: "제목", title: "선택한 줄을 제목으로" },
    { cmd: "p", label: "본문", title: "선택한 줄을 본문으로" },
    { sep: true },
    { cmd: "bold", label: "<b>B</b>", title: "굵게 (Ctrl+B)" },
    { cmd: "ul", label: "• 목록", title: "불렛 목록" },
    { cmd: "hr", label: "― 구분선", title: "구분선 넣기" },
    { cmd: "table", label: "▦ 표", title: "표 넣기 (3×3)" },
  ];
  // 커서가 표 안에 있을 때만 나오는 버튼
  const RTE_TABLE_TOOLS = [
    { cmd: "row-add", label: "+ 행", title: "아래에 행 추가" },
    { cmd: "col-add", label: "+ 열", title: "오른쪽에 열 추가" },
    { cmd: "row-del", label: "행 삭제", title: "커서가 있는 행 삭제" },
    { cmd: "col-del", label: "열 삭제", title: "커서가 있는 열 삭제" },
    { cmd: "table-del", label: "표 삭제", title: "표 전체 삭제" },
  ];
  const TABLE_SIZE = 3; // 새 표의 행·열 수 (첫 행은 머리글)

  function rteToolbar() {
    return `<div class="rte__bar" role="toolbar" aria-label="본문 서식">${RTE_TOOLS.map((t) =>
      t.sep
        ? `<span class="rte__sep" aria-hidden="true"></span>`
        : `<button type="button" class="rte__btn" data-action="rte-cmd" data-cmd="${t.cmd}" title="${t.title}" aria-pressed="false">${t.label}</button>`
    ).join("")}<span class="rte__table-tools" data-table-tools hidden><span class="rte__sep" aria-hidden="true"></span>${RTE_TABLE_TOOLS.map(
      (t) => `<button type="button" class="rte__btn" data-action="rte-cmd" data-cmd="${t.cmd}" title="${t.title}">${t.label}</button>`
    ).join("")}</span></div>`;
  }

  const rteCaret = (node) => {
    const sel = document.getSelection();
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  };
  // 커서가 있는 곳에서 본문 바로 아래의 블록 / 표의 칸을 찾는다
  const rteAnchor = (body) => {
    const sel = document.getSelection();
    const node = sel && sel.rangeCount && body.contains(sel.anchorNode) ? sel.anchorNode : null;
    return node && node.nodeType === Node.TEXT_NODE ? node.parentNode : node;
  };
  const rteTopBlock = (body) => {
    let block = rteAnchor(body);
    while (block && block !== body && block.parentNode !== body) block = block.parentNode;
    return block && block !== body ? block : null;
  };
  const rteCell = (body) => {
    const node = rteAnchor(body);
    const cell = node && node.closest ? node.closest("td, th") : null;
    return cell && body.contains(cell) ? cell : null;
  };
  const rteNewCell = (tag) => {
    const cell = document.createElement(tag);
    cell.appendChild(document.createElement("br"));
    return cell;
  };
  const rteNewPara = () => {
    const para = document.createElement("p");
    para.appendChild(document.createElement("br"));
    return para;
  };

  // 표 넣기: 커서가 있는 줄 아래에 3×3 표(첫 행은 머리글)와 빈 문단을 넣고, 커서를 첫 칸으로 옮긴다
  function rteInsertTable(body) {
    const table = document.createElement("table");
    const tbody = table.appendChild(document.createElement("tbody"));
    for (let r = 0; r < TABLE_SIZE; r++) {
      const tr = tbody.appendChild(document.createElement("tr"));
      for (let c = 0; c < TABLE_SIZE; c++) tr.appendChild(rteNewCell(r === 0 ? "th" : "td"));
    }
    const block = rteTopBlock(body);
    const para = rteNewPara();
    if (block) block.after(table, para);
    else body.append(table, para);
    rteCaret(table.querySelector("th"));
  }

  // 표 고치기: 커서가 있는 칸을 기준으로 행·열을 추가·삭제한다
  function rteEditTable(body, cmd) {
    const cell = rteCell(body);
    if (!cell) return;
    const row = cell.parentNode;
    const table = cell.closest("table");
    const rows = [...table.querySelectorAll("tr")];
    const col = [...row.children].indexOf(cell);
    const removeTable = () => {
      const next = table.nextElementSibling || table.previousElementSibling;
      table.remove();
      if (next) rteCaret(next);
      else {
        const para = rteNewPara();
        body.appendChild(para);
        rteCaret(para);
      }
    };
    if (cmd === "row-add") {
      const tr = document.createElement("tr");
      [...row.children].forEach(() => tr.appendChild(rteNewCell("td")));
      row.after(tr);
      rteCaret(tr.children[col]);
    } else if (cmd === "col-add") {
      rows.forEach((tr) => {
        const ref = tr.children[Math.min(col, tr.children.length - 1)];
        const added = rteNewCell(ref && ref.tagName === "TH" ? "th" : "td");
        if (ref) ref.after(added);
        else tr.appendChild(added);
      });
      rteCaret(row.children[col + 1]);
    } else if (cmd === "row-del") {
      if (rows.length <= 1) return removeTable();
      const target = rows[rows.indexOf(row) + 1] || rows[rows.indexOf(row) - 1];
      row.remove();
      rteCaret(target.children[Math.min(col, target.children.length - 1)]);
    } else if (cmd === "col-del") {
      if (row.children.length <= 1) return removeTable();
      rows.forEach((tr) => tr.children[col] && tr.children[col].remove());
      rteCaret(row.children[Math.min(col, row.children.length - 1)]);
    } else if (cmd === "table-del") removeTable();
  }

  // 구분선: 커서가 있는 줄(블록) 바로 아래에 구분선과 빈 문단을 넣고, 커서를 그 문단으로 옮긴다.
  // (브라우저 기본 명령은 구분선을 문단 안에 끼워 넣어 그 뒤의 편집이 꼬이므로 직접 넣는다)
  function rteInsertRule(body) {
    const block = rteTopBlock(body);
    const hr = document.createElement("hr");
    const para = rteNewPara();
    if (block) block.after(hr, para);
    else body.append(hr, para);
    rteCaret(para);
  }

  function rteExec(cmd) {
    const body = ctx.container.querySelector("[data-rte]");
    if (!body || !ctx.designForm) return;
    if (!body.contains(document.activeElement) && document.activeElement !== body) body.focus();
    const inTable = !!rteCell(body);
    if (cmd === "h3" || cmd === "p" || cmd === "ul") {
      if (inTable) return; // 표의 칸 안에서는 제목·목록을 쓰지 않는다 (굵게만)
    }
    if (cmd === "h3" || cmd === "p") document.execCommand("formatBlock", false, cmd);
    else if (cmd === "bold") document.execCommand("bold");
    else if (cmd === "table") rteInsertTable(body);
    else if (RTE_TABLE_TOOLS.some((t) => t.cmd === cmd)) rteEditTable(body, cmd);
    else if (cmd === "ul") {
      // 제목 줄에서 목록을 만들면 목록이 제목 안에 들어가므로, 먼저 본문으로 바꾼다
      if (String(document.queryCommandValue("formatBlock")).toLowerCase() === "h3") document.execCommand("formatBlock", false, "p");
      document.execCommand("insertUnorderedList");
    }
    else if (cmd === "hr") rteInsertRule(body);
    ctx.designForm.body = body.innerHTML;
    ctx.designForm.dirty = true;
    rteSync();
  }

  // 커서가 있는 곳의 서식을 도구 모음 버튼에 표시한다
  function rteSync() {
    const body = ctx && ctx.container.querySelector("[data-rte]");
    if (!body) return;
    const sel = document.getSelection();
    const inside = !!sel && sel.rangeCount > 0 && body.contains(sel.anchorNode);
    const block = inside ? String(document.queryCommandValue("formatBlock")).toLowerCase() : "";
    const inList = inside && document.queryCommandState("insertUnorderedList");
    const inTable = inside && !!rteCell(body);
    const tools = ctx.container.querySelector("[data-table-tools]");
    if (tools) tools.hidden = !inTable;
    ["h3", "p", "ul"].forEach((c) => {
      const b = ctx.container.querySelector(`[data-cmd="${c}"]`);
      if (b) b.disabled = inTable;
    });
    const on = {
      h3: block === "h3",
      p: inside && !inList && !inTable && block !== "h3",
      bold: inside && block !== "h3" && document.queryCommandState("bold"), // 제목은 원래 굵으므로 표시하지 않는다
      ul: inList,
    };
    ctx.container.querySelectorAll("[data-cmd]").forEach((b) => {
      const active = !!on[b.dataset.cmd];
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active);
    });
  }
  document.addEventListener("selectionchange", rteSync);

  // ---------- 실험 설계안 다운로드 ----------
  // 지금 작성 중인 내용(저장 전 포함)을 html 파일 하나로 만들어 내려받는다
  const DOWNLOAD_STYLE =
    "body{max-width:820px;margin:40px auto;padding:0 24px;font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:15px;line-height:1.7;color:#111827}" +
    "h1{font-size:26px;margin:0 0 24px}h2{font-size:14px;margin:28px 0 8px;color:#6b7280}h3{font-size:18px;margin:20px 0 6px}" +
    "p{margin:0 0 8px}ul{margin:0 0 8px;padding-left:22px}hr{border:0;border-top:1px solid #cfd4db;margin:16px 0}" +
    "table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #cfd4db;padding:8px 10px;text-align:left;vertical-align:top}th{background:#f3f4f6}";

  function downloadDesign(f) {
    const title = f.title.trim() || "제목 없음";
    const html =
      `<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<title>${esc(title)}</title>\n<style>${DOWNLOAD_STYLE}</style>\n</head>\n<body>\n` +
      `<h1>${esc(title)}</h1>\n<h2>개선 목적</h2>\n<p>${esc(f.purpose).replace(/\n/g, "<br>")}</p>\n<h2>본문</h2>\n${sanitizeRich(f.body)}\n</body>\n</html>\n`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    a.download = `${title.replace(/[\\/:*?"<>|]/g, "_")}.html`; // 파일 이름에 쓸 수 없는 글자는 _ 로 바꾼다
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return { name: a.download, html };
  }

  // 실험 설계안: { id, type: "file" | "text", createdAt, saved: "temp"(임시저장) | "saved", file?: { name, url }, title?, purpose?, body?(서식 HTML) }
  const newDesignId = () => uid("des");
  const newCmpId = () => uid("cmp");
  const DESIGN_TYPES = { file: "파일 첨부", text: "직접 작성" };
  const designTitle = (d) => (d.type === "file" ? d.file.name : d.title);
  const mainDesign = (v) => v.designs.find((d) => d.id === v.mainDesign) || null;
  // 대표 설계안의 제목 (파일 첨부는 파일명). 실험안 작성부터의 화면 상단과 버전 드롭다운에 보여준다
  const mainTitle = (v) => {
    const d = mainDesign(v);
    return d ? designTitle(d) || "제목 없음" : "";
  };

  // ---------- 샘플 데이터 ----------
  function sampleImage(hue, text) {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="hsl(${hue},70%,78%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},70%,62%)"/>` +
      `</linearGradient></defs><rect width="480" height="480" fill="url(#g)"/>` +
      `<text x="50%" y="52%" text-anchor="middle" font-family="sans-serif" font-size="44" font-weight="700" fill="rgba(255,255,255,.9)">${text}</text></svg>`;
    return { name: `${text}.png`, url: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg) };
  }

  const VOTERS = [
    { id: "minji.kim@webtoon.com", name: "minji.kim" },
    { id: "jun.park@webtoon.com", name: "jun.park" },
    { id: "sora.lee@webtoon.com", name: "sora.lee" },
  ];
  const sampleVote = (i, letter, at) => ({ letter, userId: VOTERS[i].id, name: VOTERS[i].name, at });
  const sampleOpinion = (i, text, at) => ({ userId: VOTERS[i].id, name: VOTERS[i].name, text: `[샘플] ${text}`, at });

  function sampleExperiment(tabLabel, vNo, letter, singlePrompt) {
    const id = `V${vNo}-${letter}`;
    return {
      id: uid("exp"),
      letter,
      title: `[샘플] ${tabLabel} ${id} 실험`,
      purpose: `[샘플] ${id}에서 확인하려는 개선 목적을 적습니다.`,
      format: singlePrompt ? "" : `[샘플] ${id} 프롬프트 형식\n\n- 역할:\n- 입력:\n- 출력 형식:`,
      example: singlePrompt ? "" : `[샘플] ${id} 프롬프트 예시 전문이 여기에 들어갑니다.`,
      prompt: singlePrompt ? `[샘플] ${id} 프롬프트 전문이 여기에 들어갑니다.\n\n- 역할:\n- 입력:\n- 출력 형식:` : "",
      saved: "saved",
    };
  }

  // 비교 이미지: 같은 캐릭터·같은 생성 프롬프트에 실험안의 변수만 다르게 적용한 이미지를 실험안별로 한 장씩 가진다
  //   { id, character, prompt, images: { 실험안 letter: { name, url } }, prompts: { 실험안 letter: 개별 프롬프트 },
  //     votes: [{ letter, userId, name, at }], opinions: [{ userId, name, text, at }] }
  //   prompts(개별 프롬프트)는 선택 사항: 실험안 이미지마다 서로 다른 프롬프트를 쓴 경우에만 적는다
  // 번호(비교 이미지 1, 2, …)는 배열 순서에서 계산한다
  function sampleComparison(vNo, no, letters, hue, character, votes = [], opinions = []) {
    return {
      id: newCmpId(),
      character: `[샘플] ${character}`,
      prompt: `[샘플] 비교 이미지 ${no}의 생성 프롬프트입니다. 모든 실험안에 같은 프롬프트를 넣어 이미지를 만들었습니다.`,
      images: Object.fromEntries(letters.map((l, i) => [l, sampleImage(hue + i * 55 + no * 20, `V${vNo}-${l} #${no}`)])),
      prompts: no === 2 ? { A: `[샘플] V${vNo}-A 이미지에만 쓴 개별 프롬프트입니다.` } : {},
      votes,
      opinions,
    };
  }

  function seed(tabLabel, hue, singlePrompt) {
    const v1a = sampleExperiment(tabLabel, 1, "A", singlePrompt);
    const v1b = sampleExperiment(tabLabel, 1, "B", singlePrompt);
    const v1final = makeFinal(v1a);
    v1final.title = `[샘플] ${tabLabel} V1 최종본`;
    v1final.purpose = "[샘플] V1-A를 바탕으로 문구를 다듬은 최종본입니다.";

    const sampleText = `<!doctype html><meta charset="utf-8"><title>[샘플] ${tabLabel} 실험 설계안</title><p>[샘플] ${tabLabel} 실험 설계안 파일입니다.</p>`;
    const v1design = {
      id: newDesignId(),
      type: "text",
      saved: "saved",
      createdAt: "2026-10-02",
      file: null,
      title: `[샘플] ${tabLabel} 기본 프롬프트 설계`,
      purpose: `[샘플] ${tabLabel} 첫 버전입니다. 기준이 될 프롬프트를 정합니다.`,
      body: `<h3>[샘플] 실험 설계 본문</h3><ul><li>배경</li><li>가설</li><li>실험 방법</li><li>평가 기준</li></ul>`,
    };
    const v2design = {
      id: newDesignId(),
      type: "text",
      saved: "saved",
      createdAt: "2026-11-03",
      file: null,
      title: `[샘플] ${tabLabel} 출력 형식 개선 설계`,
      purpose: `[샘플] V1 최종본을 바탕으로 출력 형식을 다듬습니다.`,
      body:
        `<h3>[샘플] 배경</h3><p>V1 결과물의 출력 형식이 <b>일정하지 않습니다.</b></p>` +
        `<h3>[샘플] 가설</h3><p>제약 조건을 명시하면 형식이 안정됩니다.</p><hr>` +
        `<h3>[샘플] 실험 방법과 평가 기준</h3><ul><li>실험안 3개(A~C)를 <b>같은 입력</b>으로 비교</li><li>평가 기준: 형식 준수, 이미지 품질</li></ul>` +
        `<table><tbody><tr><th>실험안</th><th>바꾸는 점</th><th>기대 효과</th></tr><tr><td>A</td><td>출력 형식 명시</td><td>형식 안정</td></tr><tr><td>B</td><td>제약 조건 추가</td><td>불필요한 요소 감소</td></tr></tbody></table>`,
    };
    const v2file = {
      id: newDesignId(),
      type: "file",
      saved: "saved",
      createdAt: "2026-11-05",
      file: { name: `[샘플] ${tabLabel} 실험 설계안.html`, url: "data:text/html;charset=utf-8," + encodeURIComponent(sampleText) },
    };

    return [
      {
        id: uid("ver"),
        no: 1,
        status: "final",
        createdAt: "2026-10-02",
        updatedAt: "2026-10-15",
        confirmedAt: "2026-10-15",
        designs: [v1design],
        mainDesign: v1design.id,
        experiments: [v1a, v1b],
        comparisons: [
          sampleComparison(
            1,
            1,
            ["A", "B"],
            hue,
            "캐릭터 가 (정면, 웃는 표정)",
            [sampleVote(0, "A", "2026-10-09"), sampleVote(1, "A", "2026-10-10"), sampleVote(2, "B", "2026-10-10")],
            [sampleOpinion(0, "A의 표정이 가장 자연스럽습니다.", "2026-10-09"), sampleOpinion(2, "색감은 B가 더 좋았습니다.", "2026-10-10")]
          ),
          sampleComparison(1, 2, ["A", "B"], hue + 30, "캐릭터 나 (전신, 야외 배경)", [sampleVote(1, "A", "2026-10-10")]),
        ],
        finalLetter: "A",
        final: v1final,
      },
      {
        id: uid("ver"),
        no: 2,
        status: "testing",
        createdAt: "2026-11-03",
        updatedAt: "2026-11-24",
        confirmedAt: null,
        designs: [v2file, v2design], // 최신순
        mainDesign: v2design.id,
        experiments: ["A", "B", "C"].map((letter) => sampleExperiment(tabLabel, 2, letter, singlePrompt)),
        comparisons: [
          sampleComparison(
            2,
            1,
            ["A", "B", "C"],
            hue + 20,
            "캐릭터 가 (정면, 웃는 표정)",
            [sampleVote(0, "A", "2026-11-20"), sampleVote(1, "B", "2026-11-21"), sampleVote(2, "B", "2026-11-22"), sampleVote(2, "C", "2026-11-22")],
            [sampleOpinion(1, "B의 선이 가장 깔끔합니다.", "2026-11-21")]
          ),
          sampleComparison(
            2,
            2,
            ["A", "B", "C"],
            hue + 60,
            "캐릭터 나 (전신, 야외 배경)",
            [sampleVote(0, "A", "2026-11-20"), sampleVote(1, "B", "2026-11-21")],
            [sampleOpinion(0, "A의 구도가 안정적입니다.", "2026-11-20")]
          ),
        ],
        finalLetter: null, // 의견수렴중: 아직 최종안을 고르지 않았다
        final: null,
      },
    ];
  }

  // 영역(tab)마다 따로 가지는 상태. 영역: feature, gen-prompt, 그리고 BYK 의 하위 항목마다 하나 (키: "byk/INPUT_SAFETY_CHECK")
  //   versions   버전 목록          selected  고른 버전 index | null(최신)
  //   view       보고 있는 단계 | null(진행 단계)      exp  열어 본 실험안 letter | null(전체보기)
  //   서버를 쓸 때: loaded(불러왔는지), rev(서버의 저장 번호), error, synced(서버가 아는 내용의 사본), removed(아직 보내지 않은 삭제),
  //                gen(고칠 때마다 올라가는 번호), locks(다른 사람·내가 건 수정 잠금), behind(서버 내용을 다시 받아야 함), stale(화면을 다시 그려야 함)
  //   시연용: trash(휴지통)
  const isByk = (key) => key.startsWith("byk/");
  const usesSinglePrompt = () => isByk(ctx.tab);
  const newRemoved = () => ({ versions: [], designs: [], experiments: [], comparisons: [] });
  const emptyArea = () => ({
    versions: [], selected: null, view: null, exp: null,
    rev: 0, loaded: false, error: "", synced: [], removed: newRemoved(), gen: 0, locks: [], behind: false, stale: false, trash: [],
  });
  const state = {};
  function areaState(key) {
    if (!state[key]) {
      state[key] = emptyArea();
      if (!LIVE) {
        // 시연용 샘플: Feature, Gen Prompt, 처음부터 있던 BYK 항목에만 넣는다 (새로 만든 항목은 비어 있다)
        const sub = isByk(key) ? key.slice(4) : null;
        const order = sub ? DEFAULT_SUBS.indexOf(sub) + 1 : key === "feature" ? 0 : DEFAULT_SUBS.length + 1;
        const seeded = !sub || order > 0;
        Object.assign(state[key], { loaded: true, versions: seeded ? seed(sub || TABS.find((t) => t.key === key).label, 140 + order * 70, !!sub) : [] });
      }
    }
    return state[key];
  }

  // ---------- 화면 ----------
  // ctx: { container, tab, canEdit, user, openModal, closeModal } + 화면에만 있는 임시 상태
  //   editor      실험안 작성 페이지 { isNew, dirty, data(작업 사본), error, note }
  //   picking     의견수렴중 '최종 선택' 모드 { letter | null }
  //   opinionDraft  비교 이미지별로 적고 있는 의견 { 비교 이미지 id: 글 }
  //   cmpError    비교 이미지 올리기 오류 { id, letter, message }
  //   checked     '실험안 후보 확정'을 눌렀지만 넘어가지 못한 상태 (이유와 해당 위치를 강조한다)
  //   designMenu / designForm / designError   실험 설계안 추가 메뉴 / 직접 작성 폼 / 파일 형식 오류
  let ctx = null;
  // 모달 열기·닫기 (app.js 가 init 으로 넘겨준다)
  let ui = { openModal() {}, closeModal() {} };
  const init = (options) => {
    ui = options;
  };

  const tabState = () => areaState(ctx.tab);
  const currentIndex = () => tabState().selected ?? tabState().versions.length - 1;
  const currentVersion = () => tabState().versions[currentIndex()];
  // 보고 있는 단계. 진행 단계보다 뒤는 볼 수 없다
  const viewOf = (v) => {
    const view = tabState().view;
    return view && stageIdx(view) <= stageIdx(v.status) ? view : v.status;
  };
  const findExp = (letter) => {
    if (letter === FINAL) return currentVersion().final;
    if (ctx.editor) return ctx.editor.data;
    return currentVersion().experiments.find((e) => e.letter === letter);
  };

  // 단계별 권한. 지나간 단계는 보기 전용이고, 의견수렴중부터는 실험 설계·실험안 작성도 보기 전용이다.
  // Viewer 는 투표·의견만, 최종 선택과 최종 확정은 Admin 만 할 수 있다 (ctx.canEdit: Editor · Admin, ctx.isAdmin: Admin)
  const at = (view, ...statuses) => {
    const v = currentVersion();
    return !!v && viewOf(v) === view && statuses.includes(v.status);
  };
  const can = {
    editDesign: () => ctx.canEdit && at("design", "design", "draft"),
    editDraft: () => ctx.canEdit && at("draft", "draft"),
    vote: () => !!ctx.user && at("testing", "testing"),
    pickFinal: () => ctx.isAdmin && at("testing", "testing"),
    editCriteria: () => ctx.canEdit && at("testing", "testing"), // 투표 기준
    editFinal: () => ctx.canEdit && at("done", "done"),
    confirmFinal: () => ctx.isAdmin && at("done", "done"),
    // 전단계로 돌아가기: 진행 중인 단계(의견수렴중·실험완료·최종) 화면에서만
    goBack: () => ctx.canEdit && (at("testing", "testing") || at("done", "done") || at("final", "final")),
  };
  // 보기 전용으로 잠긴 단계인지 (진행 단계 기준. 어떤 단계를 보고 있든 같다)
  //   실험 설계·실험안 작성: 의견수렴중부터 / 의견수렴중: 실험완료부터 / 실험완료·최종: 최종일 때
  const LOCK_FROM = { design: "testing", draft: "testing", testing: "done", done: "final", final: "final" };
  const isLocked = (v, key) => stageIdx(v.status) >= stageIdx(LOCK_FROM[key]);
  const isEditing = (e) => !!ctx.editor && ctx.editor.data === e;
  const canEditCard = (e) => (e.letter === FINAL ? can.editFinal() && !lockedBy(e.id) : isEditing(e));
  // 저장하지 않고 벗어나면 사라지는 내용이 있는지 (실험안 작성 페이지, 실험 설계안 직접 작성 페이지)
  const hasUnsaved = () => !!ctx && !!((ctx.editor && ctx.editor.dirty) || (ctx.designForm && ctx.designForm.dirty));

  const TRASH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>';
  const CHEVRON =
    '<svg class="select-wrap__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>';
  const DOWNLOAD =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>';
  const LOCK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>';

  const LINK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>';

  const VIEW_DEFAULTS = {
    cmpError: null,
    opinionDraft: {},
    checked: false,
    editor: null,
    picking: null,
    designMenu: false,
    designForm: null,
    designError: null,
  };

  // 열어 둔 수정 페이지(실험안, 실험 설계안)를 닫고 그 수정 잠금을 푼다
  function dropDrafts() {
    if (ctx.editor) release(ctx.editor.data.id);
    if (ctx.designForm && ctx.designForm.id) release(ctx.designForm.id);
    ctx.editor = null;
    ctx.designForm = null;
  }

  // 버전·탭·단계가 바뀔 때 화면에만 있는 임시 상태를 지운다
  function resetView() {
    dropDrafts();
    Object.assign(ctx, VIEW_DEFAULTS, { opinionDraft: {} });
  }

  // 다른 메뉴(Home, Admin 등)로 나갈 때 app.js 가 부른다
  function leave() {
    if (!ctx) return;
    dropDrafts();
    releaseAll();
    tabState().exp = null;
  }

  // options.open: 주소(공유 링크)로 들어온 버전과 단계 { version: 버전 id, stage }. 불러온 뒤 그 화면을 연다 (render)
  function mount(container, options) {
    const first = !ctx || ctx.container !== container;
    if (ctx && ctx.tab !== options.tab) resetView();
    ctx = { ...VIEW_DEFAULTS, opinionDraft: {}, ...ctx, ...options, container };
    if (first) bind(container);
    if (saveTab && saveTab !== ctx.tab) flushSave(); // 다른 영역으로 옮기면 미뤄 둔 저장을 바로 보낸다
    if (LIVE && !tabState().loaded) loadArea(ctx.tab);
    else {
      render();
      pollTick(); // 전에 받아 둔 내용이면 그 사이 바뀐 것이 있는지 바로 확인한다 (15초를 기다리지 않는다)
    }
  }

  // ---------- 서버 연동 (Apps Script 웹 앱에서만) ----------
  const clone = (x) => JSON.parse(JSON.stringify(x));
  // 글을 쓰는 중이거나 창(모달)이 열려 있거나 파일을 올리는 중이면, 서버에서 받은 내용으로 화면을 바꾸지 않고 미룬다
  const typing = () => {
    const el = document.activeElement;
    return !!el && !!ctx && ctx.container.contains(el) && (/^(TEXTAREA|INPUT)$/.test(el.tagName) || el.isContentEditable);
  };
  const busy = () => typing() || !!document.querySelector(".modal:not([hidden])") || uploading.size > 0;
  const refresh = (tab) => {
    if (!ctx || ctx.tab !== tab) return;
    if (busy()) areaState(tab).stale = true;
    else render();
  };

  // 불러오기: 영역에 처음 들어갈 때 그 영역의 버전 전체를 받는다.
  // 아직 한 번도 받지 않은 영역을 받는 중이면(미리 불러오기) 그 요청을 함께 쓴다: 같은 내용을 두 번 받지 않는다
  function loadArea(tab) {
    const ts = areaState(tab);
    const first = !ts.loaded && ts.fetching;
    ts.error = "";
    ts.loaded = false;
    if (ctx) render();
    if (first) return;
    const request = server("loadArea", { tab })
      .then((data) => {
        if (!data.ok) throw new Error(data.message);
        if (ts.fetching !== request) return; // 그 사이에 다시 불러오기 시작했다: 나중 것만 쓴다
        Object.assign(ts, emptyArea(), { versions: data.versions, synced: clone(data.versions), rev: data.rev, locks: data.locks || [], loaded: true });
      })
      .catch((err) => {
        if (ts.fetching === request) ts.error = (err && err.message) || "내용을 불러오지 못했습니다.";
      })
      .then(() => {
        if (ts.fetching === request) ts.fetching = null;
        if (ctx && ctx.tab === tab && state[tab] === ts) render();
      });
    ts.fetching = request;
  }

  // 로그인하면 Feature · Gen Prompt 의 내용을 미리 받아 둔다 (메뉴를 눌렀을 때 바로 보이게). app.js 가 부른다.
  // 받아 둔 내용이 오래됐을 수 있으므로, 그 영역에 들어갈 때 바뀐 것이 있는지 바로 확인한다 (mount 의 pollTick)
  function preload() {
    if (!LIVE) return;
    TABS.filter((t) => !t.subs).forEach((t) => {
      const ts = areaState(t.key);
      if (!ts.loaded && !ts.fetching) loadArea(t.key);
    });
  }

  // 서버가 준 최신 내용으로 바꾼다. 보고 있던 버전·실험안은 id 로 다시 찾는다 (번호·글자는 다른 사람의 추가·삭제로 바뀔 수 있다)
  function adopt(tab, data) {
    const ts = areaState(tab);
    const shown = !!ctx && ctx.tab === tab && ts.loaded;
    const cur = shown ? currentVersion() : null;
    const openExp = cur && ts.exp ? cur.experiments.find((e) => e.letter === ts.exp) : null;
    Object.assign(ts, { versions: data.versions, synced: clone(data.versions), rev: data.rev, loaded: true, behind: false, error: "" });
    if (data.locks) ts.locks = data.locks;
    const idx = cur ? ts.versions.findIndex((v) => v.id === cur.id) : -1;
    ts.selected = idx === -1 || idx === ts.versions.length - 1 ? null : idx;
    if (!shown) return;
    if (idx === -1) {
      ts.view = null;
      ts.exp = null;
      if (cur) {
        resetView();
        toast("보고 있던 버전이 삭제되어 다른 버전으로 이동했습니다.");
      }
      return;
    }
    const v = ts.versions[idx];
    if (openExp) {
      const e = v.experiments.find((x) => x.id === openExp.id);
      ts.exp = e ? e.letter : null;
    }
    const ed = ctx.editor;
    if (ed && !can.editDraft()) {
      dropDrafts();
      toast("단계가 바뀌어 실험안 수정을 닫았습니다.");
    } else if (ed && ed.isNew) ed.data.letter = LETTERS[v.experiments.length] || ed.data.letter;
    else if (ed) {
      const e = v.experiments.find((x) => x.id === ed.data.id);
      if (e) ed.data.letter = e.letter;
      else {
        dropDrafts();
        toast("수정하던 실험안이 삭제되었습니다.");
      }
    }
    if (ctx.designForm && ctx.designForm.dirty && !can.editDesign()) ctx.designForm.dirty = false;
    if (ctx.picking && ctx.picking.letter && !v.experiments.some((e) => e.letter === ctx.picking.letter)) ctx.picking.letter = null;
  }

  // 저장: 내용이 바뀌면(touch) 잠깐 기다렸다가, 서버가 아는 내용(synced)과 달라진 항목만 골라 보낸다 (sync).
  // 다른 사람이 만든 항목은 보내지 않으므로 서로 덮어쓰지 않고, 두 사람이 거의 동시에 추가한 것은 둘 다 남는다.
  // 번호(V1.., A.., 비교 이미지 1..)는 서버가 다시 매겨 돌려준다. 삭제는 그때그때 적어 둔 것(removed)만 보낸다.
  // 요청은 하나씩 차례로 보낸다. 투표·의견은 여기로 저장하지 않는다 (syncVoting).
  const SAVE_DELAY_MS = 1200;
  let saveTimer = null;
  let saveTab = null;
  let inFlight = 0;
  let saving = Promise.resolve();
  let saveFailed = false; // 마지막 저장이 실패했는가 ('비교 이미지 저장' 버튼이 결과를 알릴 때 쓴다)
  const isSaving = () => !!saveTimer || inFlight > 0;

  // 비교할 때는 실험안 글자 대신 id 를 쓴다 (글자는 삭제·추가로 바뀐다)
  const idByLetter = (v) => Object.fromEntries(v.experiments.map((e) => [e.letter, e.id]));
  const byExpId = (map, ids, keep) =>
    Object.fromEntries(
      Object.entries(map || {})
        .filter(([l]) => ids[l] && (!keep || keep[ids[l]]))
        .map(([l, x]) => [ids[l], x])
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  const packVersion = (v) => ({ id: v.id, status: v.status, mainDesign: v.mainDesign || null, finalExpId: (v.finalLetter && idByLetter(v)[v.finalLetter]) || null });
  // 투표 기준은 고쳤을 때만 보낸다 (다른 사람이 방금 적은 것을 단계 변경 같은 다른 저장이 덮어쓰지 않게)
  const criteriaOf = (v) => v.voteCriteria || "";
  const packDesign = (d) => ({ id: d.id, type: d.type, saved: d.saved, file: d.file || null, title: d.title || "", purpose: d.purpose || "", body: d.body || "", images: d.images || [] });
  const packExp = (e, ids) => ({
    id: e.id, final: e.letter === FINAL, saved: e.saved, title: e.title, purpose: e.purpose, format: e.format, example: e.example, prompt: e.prompt || "",
    sourceId: e.letter === FINAL ? ids[e.source] || "" : "",
  });
  const packCmp = (c, ids, keep) => ({ id: c.id, character: c.character, prompt: c.prompt, images: byExpId(c.images, ids, keep), prompts: byExpId(c.prompts, ids, keep) });

  function diffArea(synced, versions, removed) {
    const old = Object.fromEntries(synced.map((v) => [v.id, v]));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const index = (list) => Object.fromEntries((list || []).map((x) => [x.id, x]));
    const ch = { versions: [], designs: [], experiments: [], comparisons: [], removed };
    versions.forEach((v) => {
      const o = old[v.id];
      const ids = idByLetter(v);
      const oIds = o ? idByLetter(o) : {};
      const keep = Object.fromEntries(v.experiments.map((e) => [e.id, true]));
      if (!o) ch.versions.push({ ...packVersion(v), isNew: true });
      else if (criteriaOf(v) !== criteriaOf(o)) ch.versions.push({ ...packVersion(v), voteCriteria: criteriaOf(v) });
      else if (!same(packVersion(v), packVersion(o))) ch.versions.push(packVersion(v));
      const oDesigns = index(o && o.designs);
      v.designs.forEach((d) => {
        const od = oDesigns[d.id];
        if (!od || !same(packDesign(d), packDesign(od))) ch.designs.push({ versionId: v.id, isNew: !od, design: packDesign(d) });
      });
      const oExps = index(o && o.experiments.concat(o.final ? [o.final] : []));
      v.experiments.concat(v.final ? [v.final] : []).forEach((e) => {
        const oe = oExps[e.id];
        if (!oe || !same(packExp(e, ids), packExp(oe, oIds))) ch.experiments.push({ versionId: v.id, isNew: !oe, exp: packExp(e, ids) });
      });
      const oCmps = index(o && o.comparisons);
      v.comparisons.forEach((c) => {
        const oc = oCmps[c.id];
        if (!oc || !same(packCmp(c, ids), packCmp(oc, oIds, keep))) ch.comparisons.push({ versionId: v.id, isNew: !oc, ...packCmp(c, ids) });
      });
    });
    return ch;
  }
  const hasChanges = (ch) =>
    ch.versions.length + ch.designs.length + ch.experiments.length + ch.comparisons.length + Object.values(ch.removed).reduce((n, list) => n + list.length, 0) > 0;

  function persist() {
    if (!LIVE) return;
    tabState().gen++;
    if (saveTab && saveTab !== ctx.tab) flushSave();
    saveTab = ctx.tab;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const tab = saveTab;
    saveTab = null;
    if (!tab) return;
    inFlight++;
    saving = saving
      .then(() => {
        const ts = areaState(tab);
        const gen = ts.gen;
        const snapshot = clone(ts.versions);
        const removed = ts.removed;
        const changes = diffArea(ts.synced, snapshot, removed);
        if (!hasChanges(changes)) return;
        ts.removed = newRemoved();
        // 보내지 못했으면 삭제 목록을 되돌려 다음에 다시 보낸다
        const giveBack = () => Object.keys(removed).forEach((k) => ts.removed[k].push(...removed[k]));
        return server("sync", { tab, changes }).then(
          (data) => {
            if (!data.ok) {
              giveBack();
              if (!data.auth) throw new Error(data.message);
              return;
            }
            if (data.rejected && data.rejected.length) toast(data.rejected[0]);
            if (ts.gen === gen && !busy()) {
              adopt(tab, data);
              refresh(tab);
            } else {
              // 그 사이에 더 고쳤거나 글을 쓰는 중: 화면은 그대로 두고, 한가해지면 최신 내용을 받는다 (pollTick)
              Object.assign(ts, { synced: snapshot, behind: true });
              if (data.locks) ts.locks = data.locks;
            }
          },
          (err) => {
            giveBack();
            throw err;
          }
        );
      })
      .catch((err) => {
        saveFailed = true;
        toast((err && err.message) || "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      })
      .then(() => {
        inFlight--;
      });
  }

  // '비교 이미지 저장' 버튼: 지금 화면에 적혀 있는 내용을 모아 보내기를 기다리지 않고 바로 서버로 보낸다.
  // 비교 이미지는 입력할 때마다 자동 저장도 되지만, 이 버튼은 지금 이 순간의 내용을 확실히 저장하고 결과를 알려준다.
  // 올리는 중인 이미지가 있으면 다 올라간 뒤에 저장한다
  let saveAllWaiting = false;
  function saveAllNow() {
    if (!ctx || !can.editDraft() || saveAllWaiting) return;
    if (uploading.size) {
      saveAllWaiting = true;
      toast("이미지를 올리는 중입니다. 다 올라가면 저장합니다.");
      const tab = ctx.tab;
      const check = () => {
        if (uploading.size) return setTimeout(check, 300);
        saveAllWaiting = false;
        if (ctx && ctx.tab === tab) saveAllNow();
      };
      setTimeout(check, 300);
      return;
    }
    if (!LIVE) return toast("저장되었습니다.");
    saveFailed = false;
    if (!saveTab) saveTab = ctx.tab; // 보낼 것이 없어 보여도 서버와 한 번 맞춰 본다
    flushSave();
    saving.then(() => {
      if (!saveFailed) toast("저장되었습니다.");
    });
  }

  // 다른 사람이 바꾼 내용과 수정 잠금을 주기적으로 받아 온다
  const POLL_MS = 15000;
  let polling = false;

  function pollTick() {
    if (!LIVE || !ctx || !ctx.user || polling || document.hidden || ctx.container.offsetParent === null) return;
    const tab = ctx.tab;
    const ts = areaState(tab);
    if (!ts.loaded) return;
    if (ts.stale && !busy()) {
      ts.stale = false;
      render();
    }
    if (isSaving()) return;
    polling = true;
    const gen = ts.gen;
    server("poll", { tab, rev: ts.behind ? -1 : ts.rev })
      .then((data) => {
        if (!data.ok) return;
        const locksChanged = JSON.stringify(data.locks) !== JSON.stringify(ts.locks);
        ts.locks = data.locks;
        if (data.versions && ts.gen === gen && !isSaving() && !busy()) adopt(tab, data);
        else if (data.versions) ts.behind = true;
        if (data.versions || locksChanged) refresh(tab);
      })
      .catch(() => {})
      .then(() => {
        polling = false;
      });
  }
  if (LIVE) setInterval(pollTick, POLL_MS);

  // 투표·의견: 화면에 먼저 반영하고 서버에 보낸 뒤, 서버가 돌려준 그 비교 이미지의 최신 투표·의견으로 맞춘다
  function syncVoting(c, action, payload) {
    if (!LIVE) return;
    const tab = ctx.tab;
    const cmpId = c.id;
    flushSave();
    inFlight++;
    saving = saving
      .then(() => server(action, { tab, comparisonId: cmpId, ...payload }))
      .then((data) => {
        if (!data.ok) throw new Error(data.message);
        const ts = areaState(tab);
        if (data.rev === ts.rev + 1) ts.rev = data.rev;
        else ts.behind = true;
        const target = ctx.tab === tab ? findCmp(cmpId) : null;
        if (!target) return;
        target.votes = data.votes;
        target.opinions = data.opinions;
        if (!typing()) render();
      })
      .catch((err) => {
        toast((err && err.message) || "반영하지 못했습니다.");
        if (ctx.tab === tab) loadArea(tab);
      })
      .then(() => {
        inFlight--;
      });
  }

  // ---------- 수정 잠금 ----------
  // 누군가 고치고 있는 대상(실험안, 직접 작성 설계안, 비교 이미지, Vn-Final)은 다른 사람이 들어가거나 고칠 수 없다.
  //   수정 페이지(실험안, 설계안): 들어갈 때 잠금을 얻고(withLock), 머무는 동안 이어 가고(heartbeat), 나올 때 푼다(release)
  //   바로 고치는 칸(비교 이미지, Vn-Final): 칸에 들어가면 잠금을 얻고(holdInline), 나오면 저장을 보낸 뒤 바로 푼다(settle)
  // 서버는 화면이 이어 가지 않는 잠금을 75초 뒤에 푼다(Code.gs 의 LOCK_SECONDS). 시연용(정적 사이트)에서는 잠금이 없다.

  // --- 다른 사람의 잠금 (서버가 알려 준 목록: tabState().locks = [{ id, name, mine, self }]) ---
  // 다른 사람이 수정 중이면 그 사람의 이름. 같은 사람이 다른 창에서 잡아 둔 것(self)은 들어가면 넘겨받을 수 있으므로 막지 않는다.
  // withSelf: 같은 사람의 다른 창도 포함한다 (버전 삭제·단계 변경처럼 그 창의 수정과 충돌하는 동작을 막을 때)
  const lockedBy = (id, withSelf) => {
    const l = (tabState().locks || []).find((x) => x.id === id && !x.mine && (withSelf || !x.self));
    return l ? l.name : "";
  };
  const lockBadge = (id) => {
    const name = lockedBy(id);
    return name ? `<span class="badge-lock">${LOCK}${esc(name)} 님이 수정 중</span>` : "";
  };
  // 그 버전 안(실험 설계안, 실험안, Vn-Final, 비교 이미지)에서 다른 사람이 고치고 있으면 그 사람의 이름.
  // 이럴 때는 버전 삭제, 단계 변경처럼 버전 전체에 영향을 주는 일을 막는다. only: "cmp" 면 비교 이미지만 본다
  const busyIn = (v, only) => {
    if (!v) return "";
    if (only !== "cmp" && lockedBy(v.id, true)) return lockedBy(v.id, true); // 버전 id 의 잠금 = 투표 기준을 고치는 중
    const items = only === "cmp" ? v.comparisons : [...v.designs, ...v.experiments, ...(v.final ? [v.final] : []), ...v.comparisons];
    for (const item of items) {
      const name = lockedBy(item.id, true);
      if (name) return name;
    }
    return "";
  };
  // 버전 전체에 영향을 주는 동작 → 경고 문구. 그 버전 안에서 누군가 수정 중이면 할 수 없다
  const WHOLE_VERSION = {
    "delete-version": "버전을 삭제할",
    "go-back": "전단계로 돌아갈",
    "confirm-candidates": "실험안 후보를 확정할",
    "pick-start": "최종 선택을 할",
    "pick-confirm": "최종 선택을 할",
    "confirm-final": "최종 확정을 할",
  };

  // --- 이 창이 잡고 있는 잠금 ---
  const held = {}; // 대상 id → { tab, page(수정 페이지 잠금), timer(바로 고치는 칸: 손대지 않으면 푸는 타이머) }
  const INLINE_IDLE_MS = 30000;
  const HEARTBEAT_MS = 20000;
  const askLock = (tab, id, renew) => server("lock", renew ? { tab, id, renew: true } : { tab, id });
  const askUnlock = (tab, ids) => server("unlock", { tab, ids });
  // 잡고 있다는 기록만 지운다 (서버에는 알리지 않는다) → 지운 기록
  function forget(id) {
    const h = held[id];
    if (!h) return null;
    clearTimeout(h.timer);
    delete held[id];
    return h;
  }

  // 수정 페이지에 들어간다: 잠금을 얻으면 enter 를 부르고, 다른 사람이 수정 중이면 안내만 한다
  function withLock(id, enter) {
    if (!LIVE) return enter();
    const tab = ctx.tab;
    askLock(tab, id)
      .then((data) => {
        if (!ctx || ctx.tab !== tab) {
          if (data.ok) askUnlock(tab, [id]).catch(() => {}); // 기다리는 사이 다른 영역으로 옮겼다
          return;
        }
        if (!data.ok) {
          toast(data.message || "다른 사람이 수정 중입니다.");
          if (data.locked) {
            const ts = areaState(tab);
            ts.locks = (ts.locks || []).filter((x) => x.id !== id).concat([{ id, name: data.name, mine: false }]);
            render();
          }
          return;
        }
        held[id] = { tab, page: true };
        enter();
      })
      .catch((err) => toast((err && err.message) || "서버에 연결하지 못했습니다."));
  }

  // 방금 만든 것(새 실험안, 새 설계안)을 계속 고치는 동안 잠가 둔다
  function holdPage(id) {
    if (!LIVE || held[id]) return;
    held[id] = { tab: ctx.tab, page: true };
    askLock(ctx.tab, id).catch(() => {});
  }

  // 바로 고치는 칸: 잠금을 얻는다. 이미 잡고 있으면 '손대지 않으면 푸는 타이머'만 다시 맞춘다
  function holdInline(id) {
    if (!LIVE) return;
    const tab = ctx.tab;
    const h = held[id];
    if (h) clearTimeout(h.timer);
    const timer = setTimeout(() => release(id), INLINE_IDLE_MS);
    if (h) {
      h.timer = timer;
      return;
    }
    held[id] = { tab, timer };
    askLock(tab, id)
      .then((data) => {
        if (!data.ok && data.locked) lostLock(id, data.message); // 다른 사람이 먼저 고치고 있었다
      })
      .catch(() => {});
  }

  // 잠금을 푼다. 아직 보내지 않은 저장이 있으면 먼저 보낸 뒤에 푼다
  function release(id) {
    const h = forget(id);
    if (!h || !LIVE) return;
    if (saveTab === h.tab) flushSave();
    saving = saving.then(() => askUnlock(h.tab, [id])).catch(() => {});
  }
  const releaseAll = () => Object.keys(held).forEach(release);

  // 바로 고치는 칸: 지금 그 안에서 글을 쓰고 있지 않고 올리는 이미지도 없으면, 저장을 보낸 뒤 바로 잠금을 푼다
  function settle(id) {
    const h = held[id];
    if (!h || h.page) return;
    const a = document.activeElement;
    const inside = a && a !== document.body && ((a.dataset.cmp === id && a.dataset.cfield) || (a.dataset.exp === FINAL && a.dataset.field && (findExp(FINAL) || {}).id === id) || a.dataset.vcriteria === id);
    const busyUpload = [...uploading].some((key) => key.startsWith(id + ":"));
    const modal = !!document.querySelector(".modal:not([hidden])");
    if (!inside && !busyUpload && !modal) release(id);
  }
  const settleAll = () => Object.keys(held).forEach(settle);

  // 잠금을 잃었다(다른 사람이 먼저 잡고 있었거나, 그 사이 다른 창에서 수정이 시작됐다):
  // 이 화면에서 고치던 것을 버리고 최신 내용을 다시 받는다. 서버도 이 창의 저장을 거절하므로 내용이 덮어써지지 않는다
  function lostLock(id, message) {
    const h = forget(id);
    if (!h) return;
    if (saveTab === h.tab) {
      clearTimeout(saveTimer);
      saveTimer = null;
      saveTab = null;
    }
    toast(message || "다른 곳에서 수정 중입니다.");
    if (!ctx || ctx.tab !== h.tab) return;
    if (ctx.editor && ctx.editor.data.id === id) ctx.editor = null;
    if (ctx.designForm && ctx.designForm.id === id) ctx.designForm = null;
    loadArea(h.tab);
  }

  // 잡고 있는 잠금을 20초마다 이어 간다. 이어 가지 못하면(다른 곳에서 수정이 시작됨) 수정 화면을 닫는다
  function heartbeat() {
    Object.keys(held).forEach((id) => {
      askLock(held[id].tab, id, true)
        .then((data) => {
          if (!data.ok && (data.lost || data.locked)) lostLock(id, data.message);
        })
        .catch(() => {});
    });
  }

  // 창을 닫거나 다른 주소로 떠날 때: 보내지 않은 저장을 보내고 잠금을 모두 푼다.
  // (브라우저가 닫히는 중의 요청을 버릴 수도 있다. 그때는 이어 가기가 끊겨 LOCK_SECONDS 뒤에 서버가 푼다)
  function unlockOnClose() {
    const ids = Object.keys(held);
    if (!LIVE || !ids.length) return;
    flushSave();
    const tab = held[ids[0]].tab;
    ids.forEach(forget);
    askUnlock(tab, ids).catch(() => {});
  }

  if (LIVE) {
    setInterval(heartbeat, HEARTBEAT_MS);
    window.addEventListener("pagehide", unlockOnClose);
    window.addEventListener("beforeunload", unlockOnClose);
  }

  // 파일 올리기 → { name, url }. 서버를 쓸 때는 Drive 폴더에 올리고 url 은 "drive:<파일 ID>" 가 된다
  const fileCache = {}; // "drive:<ID>" → 화면에서 바로 쓸 수 있는 blob 주소
  const fileLoads = {};
  const isDrive = (url) => String(url).startsWith("drive:");
  const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
  const imgSrc = (url) => fileCache[url] || (isDrive(url) ? BLANK : url);
  const driveAttr = (url) => (isDrive(url) && !fileCache[url] ? ` data-drive="${esc(url)}"` : "");

  // action: 서버 요청 이름. 기본은 "upload"(Editor · Admin), 티켓 첨부는 "ticketImage"(모든 권한)
  function storeFile(file, kind, action = "upload") {
    if (!LIVE) return Promise.resolve({ name: file.name, url: URL.createObjectURL(file) });
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
      reader.readAsDataURL(file);
    })
      .then((data) => server(action, { kind, name: file.name, mime: file.type, data }))
      .then((res) => {
        if (!res.ok) throw new Error(res.message);
        fileCache[res.url] = URL.createObjectURL(file);
        return { name: res.name, url: res.url };
      });
  }

  // 서버에서 받은 Drive 파일을 이 브라우저에 보관해 둔다 (IndexedDB). 새로고침하거나 다시 들어와도 같은 파일을 서버에서 다시 받지 않는다.
  // Drive 파일은 한 번 올리면 내용이 바뀌지 않으므로(주소 = 파일 ID) 보관한 것을 그대로 써도 된다.
  // 보관소를 쓸 수 없는 환경이면 아무 일도 하지 않는다(매번 서버에서 받는다). 로그아웃하면 비운다. 너무 많이 쌓이면(FILE_STORE_MAX) 비우고 다시 쌓는다
  const FILE_STORE_MAX = 400;
  const fileStore = (() => {
    let opening = null;
    const open = () =>
      opening ||
      (opening = new Promise((resolve) => {
        setTimeout(() => resolve(null), 700); // 응답이 없으면 보관소 없이 간다 (이미지는 서버에서 받는다)
        try {
          const req = indexedDB.open("ipm-files", 1);
          req.onupgradeneeded = () => req.result.createObjectStore("files");
          req.onsuccess = () => {
            resolve(req.result);
            run("readonly", (s) => s.count()).then((n) => n > FILE_STORE_MAX && clear());
          };
          req.onerror = req.onblocked = () => resolve(null);
        } catch (err) {
          resolve(null);
        }
      }));
    const run = (mode, work) =>
      open().then(
        (db) =>
          db &&
          new Promise((resolve) => {
            try {
              const tx = db.transaction("files", mode);
              const req = work(tx.objectStore("files"));
              req.onsuccess = () => resolve(req.result);
              req.onerror = () => resolve(null);
              tx.onabort = () => resolve(null);
            } catch (err) {
              resolve(null);
            }
          })
      );
    const clear = () => run("readwrite", (s) => s.clear());
    // 보관하는 값: { type: 파일 형식, bytes: ArrayBuffer }
    return { get: (key) => run("readonly", (s) => s.get(key)), put: (key, value) => run("readwrite", (s) => s.put(value, key)), clear };
  })();

  // Drive 에 있는 파일 내용을 blob 주소로 바꾼다. 이 브라우저에 보관한 것이 있으면 그것을, 없으면 서버에서 받는다 (한 번 받은 것은 다시 받지 않는다)
  function loadFile(url) {
    if (fileCache[url] || !isDrive(url)) return Promise.resolve(fileCache[url] || url);
    if (!fileLoads[url])
      fileLoads[url] = fileStore
        .get(url)
        .then((kept) => {
          if (kept && kept.bytes && kept.bytes.byteLength) return new Blob([kept.bytes], { type: kept.type || "" });
          return server("fileData", { id: url.slice(6) }).then((data) => {
            if (!data.ok) throw new Error(data.message);
            const bytes = Uint8Array.from(atob(data.data), (ch) => ch.charCodeAt(0));
            fileStore.put(url, { type: data.mime, bytes: bytes.buffer });
            return new Blob([bytes], { type: data.mime });
          });
        })
        .then((blob) => (fileCache[url] = URL.createObjectURL(blob)))
        .catch((err) => {
          delete fileLoads[url];
          throw err;
        });
    return fileLoads[url];
  }

  // 화면에 있는 Drive 이미지를 채운다
  function resolveFiles() {
    document.querySelectorAll("img[data-drive]").forEach((img) => {
      const url = img.dataset.drive;
      loadFile(url)
        .then((src) => {
          if (img.dataset.drive !== url) return;
          img.src = src;
          img.removeAttribute("data-drive");
        })
        .catch(() => {});
    });
  }

  // 로그아웃하면 수정 잠금을 풀고 불러온 내용을 버린다 (다시 로그인하면 새로 불러온다)
  function reset() {
    if (ctx) resetView();
    releaseAll();
    if (ctx) ctx.user = null;
    if (!LIVE) return;
    flushSave();
    Object.keys(state).forEach((key) => delete state[key]);
    fileStore.clear();
  }

  // BYK 하위 항목 목록이 바뀌었을 때 (app.js 가 부른다)
  function setSubs(names) {
    BYK_SUBS.splice(0, BYK_SUBS.length, ...names);
  }
  // 항목 이름이 바뀌면 그 항목의 내용을 새 이름으로 옮긴다 (서버를 쓸 때는 버리고 다시 불러온다)
  function renameArea(oldKey, newKey) {
    if (!LIVE) state[newKey] = areaState(oldKey);
    delete state[oldKey];
  }
  function dropArea(key) {
    delete state[key];
  }

  // ---------- 확인 창 ----------
  const confirmModal = document.getElementById("confirm-modal");
  const confirmOk = document.getElementById("confirm-ok");
  let pendingConfirm = null;

  function confirmBox(message, onOk, { okLabel = "확인", danger = false } = {}) {
    document.getElementById("confirm-message").textContent = message;
    confirmOk.textContent = okLabel;
    confirmOk.className = `btn ${danger ? "btn--danger" : "btn--primary"}`;
    pendingConfirm = onOk;
    ui.openModal(confirmModal);
  }

  confirmOk.addEventListener("click", () => {
    const run = pendingConfirm;
    pendingConfirm = null;
    ui.closeModal(confirmModal);
    if (run) run();
  });

  // ---------- 이미지 크게 보기 ----------
  // 이미지를 누르면 크게 보고, 좌우 화살표(버튼 또는 키보드 ← →)로 같은 비교 이미지 안의 앞·뒤 실험안 이미지로 넘어간다.
  // 이미지를 올리지 않은 실험안의 칸은 건너뛰지 않고 '이미지 없음' 칸(2:3 비율, 옅은 회색)으로 보여준다
  const imageModal = document.getElementById("image-modal");
  const imageEl = document.getElementById("image-modal-img");
  const imageEmpty = document.getElementById("image-modal-empty");
  const imagePrev = document.getElementById("image-modal-prev");
  const imageNext = document.getElementById("image-modal-next");
  let viewing = null; // { cmpId, letter }

  function showImage(cmpId, letter) {
    const v = currentVersion();
    const c = v && findCmp(cmpId);
    const letters = c ? v.experiments.map((e) => e.letter) : []; // 그 비교 이미지의 칸 전부 (실험안 순서대로)
    const pos = letters.indexOf(letter);
    if (pos === -1) return false;
    viewing = { cmpId, letter };
    const img = c.images[letter];
    // 이미지가 없는 칸: 이미지 대신 '이미지 없음' 칸을 보여준다
    imageEl.hidden = !img;
    imageEmpty.hidden = !!img;
    if (img) {
      imageEl.src = imgSrc(img.url);
      if (driveAttr(img.url)) imageEl.dataset.drive = img.url;
      else imageEl.removeAttribute("data-drive");
      resolveFiles();
      imageEl.alt = img.name;
    } else {
      imageEl.removeAttribute("src");
      imageEl.removeAttribute("data-drive");
      imageEl.alt = "";
    }
    const exp = v.experiments.find((e) => e.letter === letter);
    document.getElementById("image-modal-name").textContent = `비교 이미지 ${v.comparisons.indexOf(c) + 1} · V${v.no}-${letter}${exp && exp.title ? ` · ${exp.title}` : ""}`;
    document.getElementById("image-modal-count").textContent = letters.length > 1 ? `${pos + 1} / ${letters.length}` : "";
    // 칸이 하나뿐이면 화살표를 숨기고, 맨 앞·맨 뒤에서는 그쪽 화살표를 끈다
    imagePrev.hidden = imageNext.hidden = letters.length < 2;
    imagePrev.disabled = pos <= 0;
    imageNext.disabled = pos >= letters.length - 1;
    return true;
  }

  // 이미지 한 장만 크게 본다 (설계안의 첨부 이미지). 좌우 화살표는 없다
  function showPlainImage(url, name) {
    viewing = null;
    imageEl.hidden = false;
    imageEmpty.hidden = true;
    imageEl.src = imgSrc(url);
    if (driveAttr(url)) imageEl.dataset.drive = url;
    else imageEl.removeAttribute("data-drive");
    resolveFiles();
    imageEl.alt = name;
    document.getElementById("image-modal-name").textContent = name;
    document.getElementById("image-modal-count").textContent = "";
    imagePrev.hidden = imageNext.hidden = true;
    ui.openModal(imageModal);
  }

  // step: -1(직전 이미지) | 1(직후 이미지)
  function stepImage(step) {
    if (!viewing || imageModal.hidden) return;
    const v = currentVersion();
    const c = v && findCmp(viewing.cmpId);
    if (!c) return;
    const letters = v.experiments.map((e) => e.letter);
    const next = letters[letters.indexOf(viewing.letter) + step];
    if (next) showImage(viewing.cmpId, next);
  }

  imagePrev.addEventListener("click", () => stepImage(-1));
  imageNext.addEventListener("click", () => stepImage(1));
  document.addEventListener("keydown", (e) => {
    if (imageModal.hidden || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    stepImage(e.key === "ArrowLeft" ? -1 : 1);
  });

  // ---------- 링크 공유 ----------
  // 글을 클립보드에 복사한다 → 됐는지(Promise<boolean>). 브라우저가 막으면 예전 방식으로 한 번 더 해 본다
  function copyText(text) {
    const legacy = () => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (err) {
        ok = false;
      }
      ta.remove();
      return ok;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, legacy);
    return Promise.resolve(legacy());
  }

  // 그 버전의 의견수렴중(투표) 화면으로 바로 들어오는 링크를 복사한다
  function shareLink(v) {
    const url = ctx.shareUrl({ version: v.id, stage: "testing" });
    if (!url) return alertBox("링크를 만들지 못했습니다.", ["화면을 새로고침한 뒤 다시 시도해 주세요."]);
    copyText(url).then((ok) => {
      if (ok) toast(`V${v.no} 의견수렴중 화면의 링크를 복사했습니다.`);
      else alertBox("링크를 복사하지 못했습니다. 아래 주소를 직접 복사해 주세요.", [url]);
    });
  }

  // ---------- 안내 창 (확인 버튼만) ----------
  function alertBox(title, lines) {
    document.getElementById("alert-title").textContent = title;
    document.getElementById("alert-list").innerHTML = lines.map((line) => `<li>${esc(line)}</li>`).join("");
    ui.openModal(document.getElementById("alert-modal"));
  }

  // ---------- 휴지통 ----------
  // 삭제한 버전·실험 설계안·실험안·비교 이미지는 휴지통으로 간다. 복원하면 맨 뒤 번호가 된다.
  //   복원: Editor · Admin. 실험 설계안은 실험 설계·실험안 작성 단계, 실험안·비교 이미지는 실험안 작성 단계의 버전에만 복원할 수 있다
  //   휴지통 비우기: Admin 만. 되돌릴 수 없다
  // 서버를 쓸 때는 서버가 목록을 주고 복원한다. 시연용에서는 영역 상태의 trash 에 들고 있다.
  const trashModal = document.getElementById("trash-modal");
  const trashList = document.getElementById("trash-list");
  const trashEmptyBtn = document.getElementById("trash-empty");
  const TRASH_KIND = { version: "버전", design: "실험 설계안", experiment: "실험안", comparison: "비교 이미지" };
  const RESTORE_STAGES = { design: ["design", "draft"], experiment: ["draft"], comparison: ["draft"] };
  let trashItems = null; // null = 불러오는 중

  // 삭제할 때 부른다. 서버를 쓸 때는 삭제 목록에 적어 두었다가 저장할 때 보낸다
  function trashIt(type, id, label, versionId, payload) {
    const ts = tabState();
    if (LIVE) ts.removed[`${type}s`].push(id);
    else ts.trash.push({ type, id, label, by: ctx.user.name, at: today(), versionId, payload });
  }

  function localTrashItems() {
    const ts = tabState();
    return ts.trash
      .map((t) => {
        if (t.type === "version") return { ...t, label: `${t.label} 버전 전체`, can: true, why: "" };
        const v = ts.versions.find((x) => x.id === t.versionId);
        if (!v) return null; // 버전이 휴지통에 있으면 버전을 먼저 복원해야 보인다
        let why = "";
        if (!RESTORE_STAGES[t.type].includes(v.status)) why = `V${v.no}이(가) ${STATUSES[stageIdx(v.status)].label} 단계여서 복원할 수 없습니다.`;
        else if (t.type === "experiment" && v.experiments.length >= LETTERS.length) why = `실험안이 이미 ${LETTERS.length}개입니다.`;
        return { ...t, can: !why, why };
      })
      .filter(Boolean)
      .reverse();
  }

  function restoreLocal(t) {
    const ts = tabState();
    ts.trash = ts.trash.filter((x) => x.id !== t.id);
    if (t.type === "version") {
      t.payload.no = ts.versions.length + 1;
      ts.versions.push(t.payload);
      return;
    }
    const v = ts.versions.find((x) => x.id === t.versionId);
    const letterOf = Object.fromEntries(v.experiments.map((e) => [e.id, e.letter]));
    const toLetters = (map) => Object.fromEntries(Object.entries(map).filter(([id]) => letterOf[id]).map(([id, x]) => [letterOf[id], x]));
    if (t.type === "design") {
      v.designs.unshift(t.payload);
      if (!mainDesign(v)) v.mainDesign = t.payload.id;
    } else if (t.type === "comparison") {
      v.comparisons.push({ ...t.payload.c, images: toLetters(t.payload.images), prompts: toLetters(t.payload.prompts), votes: [], opinions: [] });
    } else {
      const letter = LETTERS[v.experiments.length];
      v.experiments.push({ ...t.payload.exp, letter });
      v.comparisons.forEach((c) => {
        const kept = t.payload.slots[c.id];
        if (kept && kept.img) c.images[letter] = kept.img;
        if (kept && kept.prompt) c.prompts[letter] = kept.prompt;
      });
    }
    v.updatedAt = today();
  }

  function drawTrash(error) {
    const items = trashItems;
    trashEmptyBtn.hidden = !ctx.isAdmin;
    trashEmptyBtn.disabled = !items || !items.length;
    if (error || !items || !items.length) {
      trashList.innerHTML = `<p class="trash__empty">${esc(error || (items ? "휴지통이 비어 있습니다." : "불러오는 중입니다…"))}</p>`;
      return;
    }
    trashList.innerHTML = `<ul class="trash__items">${items
      .map(
        (x, i) => `
        <li class="trash__item">
          <span class="trash__kind trash__kind--${x.type}">${TRASH_KIND[x.type]}</span>
          <span class="trash__text">
            <b>${esc(x.label)}</b>
            <span class="trash__meta">${esc(x.by)} · ${esc(x.at)}</span>
            ${x.can ? "" : `<span class="trash__why">${esc(x.why)}</span>`}
          </span>
          <button type="button" class="btn btn--outline btn--xs" data-restore="${i}" ${x.can && ctx.canEdit ? "" : "disabled"}>복원</button>
        </li>`
      )
      .join("")}</ul>`;
  }

  function loadTrash() {
    if (!LIVE) {
      trashItems = localTrashItems();
      return drawTrash();
    }
    const tab = ctx.tab;
    flushSave();
    saving
      .then(() => server("listTrash", { tab }))
      .then((data) => {
        if (!data.ok) throw new Error(data.message);
        trashItems = data.items;
        drawTrash();
      })
      .catch((err) => drawTrash((err && err.message) || "휴지통을 불러오지 못했습니다."));
  }

  function openTrash() {
    if (!ctx.canEdit) return;
    trashItems = null;
    drawTrash();
    ui.openModal(trashModal);
    loadTrash();
  }

  // 서버가 돌려준 최신 내용으로 화면과 휴지통 목록을 바꾼다
  function afterTrash(tab, data, message) {
    adopt(tab, data);
    trashItems = data.items;
    drawTrash();
    if (ctx.tab === tab) render();
    toast(message);
  }

  trashList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-restore]");
    const item = btn && trashItems && trashItems[Number(btn.dataset.restore)];
    if (!item || !item.can || !ctx.canEdit) return;
    if (!LIVE) {
      restoreLocal(item);
      trashItems = localTrashItems();
      drawTrash();
      render();
      return toast("복원했습니다.");
    }
    const tab = ctx.tab;
    btn.disabled = true;
    flushSave();
    saving
      .then(() => server("restore", { tab, type: item.type, id: item.id }))
      .then((data) => {
        if (!data.ok) throw new Error(data.message);
        afterTrash(tab, data, "복원했습니다.");
      })
      .catch((err) => {
        toast((err && err.message) || "복원하지 못했습니다.");
        loadTrash();
      });
  });

  trashEmptyBtn.addEventListener("click", () => {
    if (!ctx.isAdmin || !trashItems || !trashItems.length) return;
    confirmBox(
      `휴지통에 있는 ${trashItems.length}개 항목을 완전히 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`,
      () => {
        if (!LIVE) {
          tabState().trash = [];
          trashItems = [];
          drawTrash();
          return toast("휴지통을 비웠습니다.");
        }
        const tab = ctx.tab;
        server("emptyTrash", { tab })
          .then((data) => {
            if (!data.ok) throw new Error(data.message);
            afterTrash(tab, data, "휴지통을 비웠습니다.");
          })
          .catch((err) => toast((err && err.message) || "휴지통을 비우지 못했습니다."));
      },
      { okLabel: "휴지통 비우기", danger: true }
    );
  });

  // ---------- 개별 프롬프트 팝업 ----------
  // 비교 이미지의 실험안 이미지마다 적는 개별 프롬프트(선택). 칸이 좁아서 팝업에서 쓰고 '저장'을 눌러야 반영된다.
  // 보기 전용 단계에서는 같은 팝업으로 내용만 보여준다.
  const promptModal = document.getElementById("prompt-modal");
  const promptText = document.getElementById("prompt-modal-text");
  const promptSave = document.getElementById("prompt-modal-save");
  let pendingPrompt = null; // { cmpId, letter }

  function openOwnPrompt(v, c, letter) {
    if (!c) return;
    const editable = can.editDraft() && !lockedBy(c.id);
    const text = (c.prompts || {})[letter] || "";
    if (!editable && !text) return;
    pendingPrompt = { cmpId: c.id, letter };
    document.getElementById("prompt-modal-target").textContent = `비교 이미지 ${v.comparisons.indexOf(c) + 1} · V${v.no}-${letter}`;
    document.getElementById("prompt-modal-desc").hidden = !editable;
    promptText.value = text;
    promptText.readOnly = !editable;
    promptSave.hidden = !editable;
    document.getElementById("prompt-modal-cancel").textContent = editable ? "취소" : "닫기";
    ui.openModal(promptModal);
    if (editable) promptText.focus();
  }

  promptSave.addEventListener("click", () => {
    const target = pendingPrompt;
    pendingPrompt = null;
    ui.closeModal(promptModal);
    const c = target && findCmp(target.cmpId);
    if (!c || !can.editDraft() || lockedBy(c.id)) return;
    c.prompts = c.prompts || {};
    if (promptText.value.trim()) c.prompts[target.letter] = promptText.value;
    else delete c.prompts[target.letter]; // 비우고 저장하면 없는 것으로 본다
    holdInline(c.id);
    touch();
    render();
    setTimeout(settleAll, 50); // 저장을 보내고 바로 잠금을 푼다
  });

  // ---------- 토스트 ----------
  // 화면 아래 가운데에 잠깐 떴다 사라지는 안내
  const TOAST_MS = 2500;
  let toastEl = null;
  let toastTimer = null;

  function toast(message) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.add("is-shown");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("is-shown"), TOAST_MS);
  }

  // 저장하지 않은 실험안·실험 설계안이 있으면 경고하고, 벗어나겠다고 하면 작업 내용을 버린 뒤 proceed 를 실행한다
  function guardLeave(proceed) {
    if (!hasUnsaved()) return proceed();
    confirmBox(
      ctx.editor && ctx.editor.dirty ? UNSAVED_MESSAGE : UNSAVED_DESIGN_MESSAGE,
      () => {
        dropDrafts();
        tabState().exp = null;
        proceed();
      },
      { okLabel: "벗어나기", danger: true }
    );
  }

  // 새로고침·창 닫기: 브라우저 기본 경고창이 뜬다 (문구는 브라우저가 정한다)
  window.addEventListener("beforeunload", (e) => {
    if (!hasUnsaved() && !isSaving()) return;
    e.preventDefault();
    e.returnValue = "";
  });

  // ---------- 공통 조각 ----------
  function field({ label, key, value, exp, rows = 3, max, single, editable, placeholder }) {
    const attrs = [
      `data-field="${key}"`,
      exp ? `data-exp="${exp}"` : "",
      placeholder && editable ? `placeholder="${esc(placeholder)}"` : "",
      max ? `maxlength="${max}"` : "",
      editable ? "" : "readonly",
    ].join(" ");
    const counter = max && editable ? `<span class="counter">${String(value).length}/${max}</span>` : "";
    const control = single
      ? `<input class="input" type="text" ${attrs} value="${esc(value)}" />`
      : `<textarea class="input textarea" rows="${rows}" ${attrs}>${esc(value)}</textarea>`;
    return `<label class="vfield"><span class="vfield__label">${label}${counter}</span>${control}</label>`;
  }

  // 상태바: 지나온 단계(✓)와 진행 중인 단계는 눌러서 볼 수 있다. 다음 단계로는 각 단계의 확정 버튼으로만 넘어간다.
  // (예외: 실험 설계 → 실험안 작성은 상태바에서 바로 넘어간다)
  function statusRow(v) {
    const sIdx = stageIdx(v.status);
    const view = viewOf(v);
    const steps = STATUSES.map((s, i) => {
      const viewing = s.key === view;
      const reachable = i <= sIdx || (v.status === "design" && s.key === "draft" && ctx.canEdit);
      const cls = ["status-step", `status-step--${s.key}`, viewing ? "is-active" : "", i < sIdx ? "is-done" : "", i === sIdx ? "is-current" : ""]
        .filter(Boolean)
        .join(" ");
      return `<button type="button" class="${cls}" data-action="go-stage" data-status="${s.key}" aria-current="${viewing ? "step" : "false"}" ${reachable ? "" : "disabled"}>
        <span class="status-step__no">${i < sIdx ? "✓" : i + 1}</span>${s.label}${
          isLocked(v, s.key) ? `<span class="status-step__lock" role="img" aria-label="보기 전용" title="보기 전용">${LOCK}</span>` : ""
        }</button>`;
    }).join("");
    return `
      <div class="status-row">
        <span class="status-row__label">상태</span>
        <div class="status-steps" aria-label="V${v.no} 상태">${steps}</div>
        ${can.goBack() ? `<button type="button" class="btn btn--outline btn--sm status-back" data-action="go-back">← 전단계로 돌아가기</button>` : ""}
      </div>`;
  }

  // ---------- 실험 설계안 ----------
  // '+ 실험 설계안' 버튼(파일 첨부 / 직접 작성) + 목록(최신순, 대표 선택). 의견수렴중부터는 목록만 보기 전용으로 나온다.
  // 직접 작성한 설계안을 열거나 새로 쓸 때는 목록 대신 세부 페이지가 나오고, '← 목록으로'로 돌아간다.
  function designForm(editable) {
    const f = ctx.designForm;
    if (!f) return "";
    const ro = editable ? "" : "readonly";
    const heading = !editable ? "실험 설계안 보기" : f.id ? "실험 설계안 수정" : "실험 설계안 직접 작성";
    return `
      <button type="button" class="btn btn--soft btn--sm design-back" data-action="design-form-close">← 목록으로</button>
      <div class="design-form">
        <div class="design-form__head">
          <h3 class="design-form__title">${heading}</h3>
          ${f.saved === "temp" ? `<span class="badge-temp">임시 저장</span>` : ""}
          <button type="button" class="btn btn--outline btn--sm design-form__download" data-action="design-download" title="지금 작성된 내용을 html 파일로 내려받습니다">${DOWNLOAD}다운로드</button>
        </div>
        <label class="vfield">
          <span class="vfield__label">제목${editable ? `<span class="counter">${f.title.length}/${TITLE_MAX}</span>` : ""}</span>
          <input class="input" type="text" data-dfield="title" maxlength="${TITLE_MAX}" value="${esc(f.title)}" ${ro} />
        </label>
        <label class="vfield">
          <span class="vfield__label">개선 목적</span>
          <textarea class="input textarea" rows="3" data-dfield="purpose" ${ro}>${esc(f.purpose)}</textarea>
        </label>
        <div class="vfield">
          <span class="vfield__label">본문</span>
          <div class="rte${editable ? "" : " is-readonly"}">
            ${editable ? rteToolbar() : ""}
            <div class="rte__body" data-rte ${editable ? `contenteditable="true" role="textbox" aria-multiline="true" aria-label="본문" data-placeholder="본문을 적어 주세요. 위 버튼으로 제목, 굵게, 목록, 구분선, 표를 넣을 수 있습니다."` : ""}>${sanitizeRich(f.body)}</div>
          </div>
        </div>
        ${designImages(f, editable)}
        <p class="field__error">${esc(f.error || "")}</p>
        ${
          editable
            ? `<div class="design-form__actions">
                 <button type="button" class="btn btn--outline btn--sm" data-action="design-form-close">취소</button>
                 <button type="button" class="btn btn--outline btn--sm" data-action="design-form-temp">임시저장</button>
                 <button type="button" class="btn btn--primary btn--sm" data-action="design-form-save">저장</button>
               </div>`
            : ""
        }
      </div>`;
  }

  // 직접 작성한 설계안의 첨부 이미지 (최대 DESIGN_IMAGES_MAX 장). 고르는 즉시 올리고, 임시저장·저장을 눌러야 설계안에 반영된다.
  // 보기 전용일 때는 첨부가 있을 때만 보여준다. 이미지를 누르면 크게 본다
  function designImages(f, editable) {
    const images = f.images || [];
    const busyCount = [...uploading].filter((key) => key.startsWith(DESIGN_UPLOAD)).length;
    if (!editable && !images.length) return "";
    const items = images
      .map(
        (img, i) => `
          <li class="design-image">
            <button type="button" class="design-image__view" data-action="view-design-img" data-i="${i}" aria-label="${esc(img.name)} 크게 보기">
              <img src="${imgSrc(img.url)}"${driveAttr(img.url)} alt="${esc(img.name)}" />
            </button>
            <span class="design-image__name">${esc(img.name)}</span>
            ${editable ? `<button type="button" class="cmp-slot__remove" data-action="remove-design-img" data-i="${i}" aria-label="${esc(img.name)} 빼기" title="빼기">×</button>` : ""}
          </li>`
      )
      .join("");
    const full = images.length + busyCount >= DESIGN_IMAGES_MAX;
    return `
      <div class="vfield design-images">
        <span class="vfield__label">
          <span>이미지 첨부 <span class="ticket-optional">(선택)</span></span>
          <span class="counter">${images.length}/${DESIGN_IMAGES_MAX}</span>
        </span>
        ${
          editable
            ? `<div class="ticket-files__pick">
                 <label class="btn btn--outline btn--sm ticket-files__add${full ? " is-disabled" : ""}">
                   이미지 추가
                   <input type="file" hidden multiple accept=".png,.jpg,.jpeg,image/png,image/jpeg" data-action="add-design-img" ${full ? "disabled" : ""} />
                 </label>
                 <span class="muted-sm">${busyCount ? `이미지 ${busyCount}장을 올리는 중입니다…` : `png, jpg, jpeg · 최대 ${DESIGN_IMAGES_MAX}장`}</span>
               </div>`
            : ""
        }
        ${items ? `<ul class="design-image-list">${items}</ul>` : ""}
      </div>`;
  }

  // 고른 이미지를 올려 작성 중인 설계안(f)에 붙인다
  function addDesignImages(picked) {
    const f = ctx.designForm;
    if (!f || !can.editDesign()) return;
    const valid = picked.filter((file) => IMAGE_EXT_RE.test(file.name) && IMAGE_TYPES.includes(file.type));
    const busyCount = [...uploading].filter((key) => key.startsWith(DESIGN_UPLOAD)).length;
    const room = Math.max(0, DESIGN_IMAGES_MAX - (f.images || []).length - busyCount);
    const notes = [];
    if (valid.length < picked.length) notes.push("png, jpg, jpeg 파일만 첨부할 수 있습니다.");
    if (valid.length > room) notes.push(`이미지는 ${DESIGN_IMAGES_MAX}장까지 첨부할 수 있습니다.`);
    f.error = notes.join(" ");
    valid.slice(0, room).forEach((file) => {
      const key = DESIGN_UPLOAD + uid("up");
      uploading.add(key);
      storeFile(file, "image")
        .then((stored) => {
          uploading.delete(key);
          if (ctx.designForm !== f) return; // 올리는 사이 작성 화면을 떠났다
          f.images = (f.images || []).concat([stored]);
          f.dirty = true;
          render();
        })
        .catch((err) => {
          uploading.delete(key);
          if (ctx.designForm !== f) return;
          f.error = (err && err.message) || "이미지를 올리지 못했습니다.";
          render();
        });
    });
    render();
  }

  function designList(v, editable) {
    if (!v.designs.length) return `<div class="empty-state empty-state--sm">등록된 실험 설계안이 없습니다.</div>`;
    const rows = v.designs
      .map((d) => {
        const isMain = d.id === v.mainDesign;
        const title = designTitle(d) || "제목 없음";
        const link =
          d.type === "file"
            ? isDrive(d.file.url)
              ? `<button type="button" class="design-link" data-action="download-file" data-id="${d.id}">${esc(title)}</button>`
              : `<a class="design-link" href="${esc(d.file.url)}" download="${esc(d.file.name)}">${esc(title)}</a>`
            : `<button type="button" class="design-link" data-action="open-design" data-id="${d.id}">${esc(title)}</button>`;
        return `
          <tr class="${isMain ? "is-main" : ""}" data-design-row="${d.id}">
            <td class="design-table__main">
              <label class="main-pick">
                <input type="radio" name="main-design-${v.no}" data-action="main-design" value="${d.id}" ${isMain ? "checked" : ""} ${editable ? "" : "disabled"} aria-label="${esc(title)}을(를) 대표 설계안으로 선택" />
                ${isMain ? `<span class="badge-main">대표</span>` : ""}
              </label>
            </td>
            <td><span class="type-chip type-chip--${d.type}">${DESIGN_TYPES[d.type]}</span></td>
            <td class="design-table__title"><span class="design-title">${link}${d.saved === "temp" ? `<span class="badge-temp badge-temp--sm">임시 저장</span>` : ""}${lockBadge(d.id)}</span></td>
            <td class="design-table__date">${d.createdAt}</td>
            ${
              editable
                ? `<td class="design-table__del"><button type="button" class="icon-btn icon-btn--sm" data-action="delete-design" data-id="${d.id}" aria-label="${esc(title)} 삭제" title="삭제">${TRASH}</button></td>`
                : ""
            }
          </tr>`;
      })
      .join("");
    return `
      <table class="design-table">
        <thead><tr><th>대표 설계안</th><th>타입</th><th>제목</th><th>생성·업로드 일자</th>${editable ? `<th><span class="sr-only">삭제</span></th>` : ""}</tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  function designBlock(v) {
    const editable = can.editDesign();
    if (ctx.designForm) return `<div class="design">${designForm(editable)}</div>`;
    const menu = ctx.designMenu
      ? `<div class="add-menu" role="menu">
           <label class="add-menu__item" role="menuitem">
             <input type="file" hidden accept="${DESIGN_ACCEPT}" data-action="add-design-file" />
             <b>파일 첨부</b><span>html, pptx, pdf, word 파일을 올립니다</span>
           </label>
           <button type="button" class="add-menu__item" role="menuitem" data-action="design-write">
             <b>직접 작성</b><span>제목·개선 목적·본문을 적습니다</span>
           </button>
         </div>`
      : "";
    return `
      <div class="design">
        ${
          editable
            ? `<div class="add-menu-wrap">
                 <button type="button" class="btn btn--primary btn--sm" data-action="design-menu" aria-haspopup="menu" aria-expanded="${!!ctx.designMenu}">+ 실험 설계안</button>
                 ${menu}
               </div>
               <p class="field__error design-error">${esc(ctx.designError || "")}</p>`
            : ""
        }
        ${designList(v, editable)}
      </div>`;
  }

  // ---------- 투표 ----------
  // 투표는 비교 이미지마다, 그 안의 실험안 이미지에 한다 (여러 이미지에 투표 가능). 아래는 그 버전의 모든 표.
  const allVotes = (v) => v.comparisons.flatMap((c) => c.votes);

  // 투표 현황: 모든 비교 이미지의 표를 합쳐, 실험안마다 전체 표 가운데 받은 표의 비율을 막대로 보여준다 (최다 득표는 강조)
  function voteSummary(v) {
    const votes = allVotes(v);
    const countOf = (letter) => votes.filter((x) => x.letter === letter).length;
    const total = votes.length;
    const top = Math.max(0, ...v.experiments.map((e) => countOf(e.letter)));
    const rows = v.experiments
      .map((e) => {
        const count = countOf(e.letter);
        const pct = total ? Math.round((count / total) * 100) : 0;
        return `
          <li class="vote-bar${count && count === top ? " is-top" : ""}" data-vote-bar="${e.letter}">
            <span class="vote-bar__name">V${v.no}-${e.letter}</span>
            <span class="vote-bar__track" role="img" aria-label="V${v.no}-${e.letter} ${pct}%"><span class="vote-bar__fill" style="width:${pct}%"></span></span>
            <span class="vote-bar__value"><b>${pct}%</b> ${count}표</span>
          </li>`;
      })
      .join("");
    return `
      <div class="vote-summary">
        <div class="vote-summary__head">
          <span class="vote-summary__label">투표 현황</span>
          <span class="muted-sm">${total ? `비교 이미지 ${v.comparisons.length}개 합계 · 전체 ${total}표` : "아직 투표가 없습니다."}</span>
        </div>
        <ul class="vote-bars">${rows}</ul>
      </div>`;
  }

  // ---------- 실험안 카드 ----------
  // 실험안 하나의 전체 내용. 실험안 작성 페이지(편집), 보기 전용 상세, Vn-Final 에 함께 쓴다.
  function experimentCard(v, e) {
    const isFinalCopy = e.letter === FINAL;
    const editing = isEditing(e);
    const editable = canEditCard(e);
    const isPicked = !isFinalCopy && v.finalLetter === e.letter;
    const id = `V${v.no}-${e.letter}`;

    const badges = [];
    if (isFinalCopy) {
      badges.push(`<span class="badge-source">V${v.no}-${e.source} 복제본</span>`);
      if (v.status === "final") badges.push(`<span class="badge-final">✔ 최종 확정</span>`);
      if (can.editFinal()) badges.push(lockBadge(e.id));
    } else {
      if (isPicked) badges.push(`<span class="badge-final">★ 최종 선택</span>`);
      if (editing && ctx.editor.isNew) badges.push(`<span class="badge-new">새 실험안</span>`);
      else if (e.saved === "temp") badges.push(`<span class="badge-temp">임시 저장</span>`);
    }

    const actions = [];
    if (editing && !ctx.editor.isNew)
      actions.push(
        `<button type="button" class="btn btn--danger-outline btn--xs" data-action="delete-exp" data-exp="${e.letter}">${TRASH}${id} 실험안 삭제</button>`
      );
    if (isFinalCopy && can.confirmFinal())
      actions.push(`<button type="button" class="btn btn--primary btn--xs" data-action="confirm-final">최종 확정</button>`);
    else if (isFinalCopy && can.editFinal()) actions.push(`<span class="admin-only">최종 확정은 Admin만 할 수 있습니다.</span>`);

    const footer = editing
      ? `<footer class="exp__footer">
           <p class="exp__note${ctx.editor.error ? " is-error" : ""}">${esc(ctx.editor.error || ctx.editor.note || (ctx.editor.dirty ? "저장되지 않은 변경 사항이 있습니다." : ""))}</p>
           <button type="button" class="btn btn--outline btn--sm" data-action="save-temp">임시저장</button>
           <button type="button" class="btn btn--primary btn--sm" data-action="save-exp">저장</button>
         </footer>`
      : "";

    const cls = ["exp", isFinalCopy ? "exp--final-copy" : "", isPicked ? "is-final" : "", editable ? "" : "is-locked"].filter(Boolean).join(" ");

    return `
      <article class="${cls}" data-exp-card="${e.letter}">
        <header class="exp__head">
          <span class="exp__id">${id}</span>
          ${badges.join("")}
          <div class="exp__actions">${actions.join("")}</div>
        </header>
        ${field({ label: "제목", key: "title", value: e.title, exp: e.letter, max: TITLE_MAX, single: true, editable })}
        ${field({ label: "개선 목적", key: "purpose", value: e.purpose, exp: e.letter, rows: 2, max: EXP_PURPOSE_MAX, editable })}
        ${
          usesSinglePrompt()
            ? field({ label: "프롬프트", key: "prompt", value: e.prompt || "", exp: e.letter, rows: 10, editable })
            : field({ label: "프롬프트 형식", key: "format", value: e.format, exp: e.letter, rows: 5, editable }) +
              field({ label: "프롬프트 예시", key: "example", value: e.example, exp: e.letter, rows: 5, editable })
        }
        ${footer}
      </article>`;
  }

  // 전체보기의 실험안 목록 한 줄: 이름(Vn-A), 제목, 개선 목적. 누르면 그 실험안의 전체 내용이 열린다.
  // '최종 선택' 모드에서는 줄을 누르면 최종안으로 고른다. flag: 후보 확정을 막는 이유(임시 저장)를 강조한다.
  function expRow(v, e, view, flag) {
    const id = `V${v.no}-${e.letter}`;
    const picking = view === "testing" && ctx.picking;
    const chosen = picking && ctx.picking.letter === e.letter;
    const isPicked = v.finalLetter === e.letter;
    const isTemp = e.saved === "temp";
    const cls = ["exp-row", isPicked ? "is-final" : "", chosen ? "is-chosen" : "", flag && isTemp ? "is-blocked" : ""].filter(Boolean).join(" ");
    const label = picking ? `${id}을(를) 최종안으로 선택` : `${id} 전체 내용 보기`;
    return `
      <li>
        <button type="button" class="${cls}" data-exp-row="${e.letter}" data-action="open-exp" data-exp="${e.letter}" aria-label="${label}" ${picking ? `aria-pressed="${!!chosen}"` : ""}>
          ${picking ? `<span class="exp-row__check" aria-hidden="true">${chosen ? "✓" : ""}</span>` : ""}
          <span class="exp__id">${id}</span>
          <span class="exp-row__text">
            <span class="exp-row__title">${e.title ? esc(e.title) : `<span class="exp-row__empty">제목 없음</span>`}</span>
            <span class="exp-row__purpose">${e.purpose ? esc(e.purpose) : `<span class="exp-row__empty">개선 목적이 없습니다.</span>`}</span>
          </span>
          <span class="exp-row__tags">
            ${isPicked ? `<span class="badge-final">★ 최종 선택</span>` : ""}
            ${isTemp ? `<span class="badge-temp">임시 저장</span>` : ""}
            ${view === "draft" ? lockBadge(e.id) : ""}
          </span>
          <span class="exp-row__more">${picking ? (chosen ? "최종안으로 선택됨" : "눌러서 선택") : "전체 내용 보기 ›"}</span>
        </button>
      </li>`;
  }

  // ---------- 비교 이미지 ----------
  // '실험안 후보 확정'(의견수렴중으로 넘어가기)을 막는 이유들. 비어 있으면 넘어갈 수 있다.
  function blockers(v) {
    const list = [];
    const temps = v.experiments.filter((e) => e.saved === "temp").map((e) => `V${v.no}-${e.letter}`);
    if (!v.experiments.length) list.push("실험안이 없습니다. '+ 실험안 추가'로 실험안을 먼저 만들어 주세요.");
    if (temps.length) list.push(`임시 저장 상태인 실험안이 있어 후보를 확정할 수 없습니다 (${temps.join(", ")}). 저장해 주세요.`);
    if (!v.comparisons.length) list.push("비교 이미지가 없습니다. '+ 비교 이미지 추가'로 비교 이미지를 하나 이상 만들어 주세요.");
    v.comparisons.forEach((c, i) => {
      const missing = v.experiments.filter((e) => !c.images[e.letter]).map((e) => `V${v.no}-${e.letter}`);
      if (missing.length) list.push(`비교 이미지 ${i + 1}에 이미지가 비어 있는 칸이 있습니다 (${missing.join(", ")}).`);
    });
    return list;
  }

  // 비교 이미지 하나: 캐릭터, 생성 프롬프트, 실험안별 이미지 칸(실험안마다 1장).
  // 실험안 작성 단계에서는 입력·올리기(입력 즉시 반영), 의견수렴중에서는 이미지별 투표와 의견란이 나온다.
  function comparisonCard(v, c, index, view, flag) {
    const editable = can.editDraft() && !lockedBy(c.id); // 다른 사람이 고치는 중이면 보기 전용
    const voting = view === "testing";
    const canVote = can.vote();
    const no = index + 1;
    const ro = editable ? "" : "readonly";

    const slots = v.experiments
      .map((e) => {
        const id = `V${v.no}-${e.letter}`;
        const img = c.images[e.letter];
        const count = c.votes.filter((x) => x.letter === e.letter).length;
        const mine = !!ctx.user && c.votes.some((x) => x.letter === e.letter && x.userId === ctx.user.id);
        const error = ctx.cmpError && ctx.cmpError.id === c.id && ctx.cmpError.letter === e.letter ? ctx.cmpError.message : "";
        let media;
        if (img)
          media =
            `<button type="button" class="cmp-slot__view" data-action="view-img" data-cmp="${c.id}" data-exp="${e.letter}" aria-label="${id} 이미지 크게 보기"><img src="${esc(imgSrc(img.url))}"${driveAttr(img.url)} alt="${esc(img.name)}" /></button>` +
            (editable
              ? `<button type="button" class="cmp-slot__remove" data-action="remove-cmp-img" data-cmp="${c.id}" data-exp="${e.letter}" aria-label="${id} 이미지 삭제" title="이미지 삭제">×</button>`
              : "");
        else if (uploading.has(`${c.id}:${e.letter}`)) media = `<span class="cmp-slot__none">올리는 중…</span>`;
        else if (editable)
          media = `<label class="cmp-slot__add">
               <input type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" hidden data-action="add-cmp-img" data-cmp="${c.id}" data-exp="${e.letter}" />
               <span class="cmp-slot__plus">+</span><span>이미지 올리기</span>
             </label>`;
        else media = `<span class="cmp-slot__none">이미지 없음</span>`;

        let vote = "";
        if (voting) {
          const control = canVote
            ? `<button type="button" class="btn ${mine ? "btn--primary" : "btn--outline"} btn--xs" data-action="toggle-vote" data-cmp="${c.id}" data-exp="${e.letter}" aria-pressed="${mine}">${mine ? "✓ 투표함" : "투표"}</button>`
            : mine
              ? `<span class="vote__mine">투표함</span>`
              : "";
          vote = `<div class="cmp-slot__vote"><span class="cmp-slot__count"><b>${count}</b>표</span>${control}</div>`;
        }
        // 개별 프롬프트 (선택): 버튼을 누르면 팝업이 열린다. 보기 전용일 때는 적힌 것이 있을 때만 버튼이 나온다
        const ownText = (c.prompts || {})[e.letter] || "";
        const own =
          editable || ownText
            ? `<button type="button" class="btn btn--outline btn--xs cmp-slot__own-btn${ownText ? " has-text" : ""}" data-action="open-own-prompt" data-cmp="${c.id}" data-exp="${e.letter}"
                 title="${editable ? "이 이미지에만 다른 프롬프트를 쓴 경우에 적습니다 (선택)" : "이 이미지에 쓴 개별 프롬프트 보기"}">개별 프롬프트</button>`
            : "";
        const cls = ["cmp-slot", flag && !img ? "is-blocked" : "", voting && mine ? "is-voted" : ""].filter(Boolean).join(" ");
        return `
          <li class="${cls}" data-slot="${e.letter}">
            <div class="cmp-slot__head"><span class="exp__id">${id}</span><span class="cmp-slot__title">${esc(e.title)}</span></div>
            <div class="cmp-slot__media">${media}</div>
            ${error ? `<p class="field__error">${esc(error)}</p>` : ""}
            ${own}
            ${vote}
          </li>`;
      })
      .join("");

    // 의견: 비교 이미지마다 한 사람이 하나. 필수가 아니다
    let opinions = "";
    if (voting) {
      const mine = ctx.user && c.opinions.find((x) => x.userId === ctx.user.id);
      const text = ctx.opinionDraft[c.id] ?? (mine ? mine.text : "");
      const list = c.opinions
        .map((x) => {
          const isMine = !!ctx.user && x.userId === ctx.user.id;
          return `<li class="vote-item${isMine ? " is-mine" : ""}">
            <div class="vote-item__meta"><b>${esc(x.name)}</b>${isMine ? `<span class="vote-item__me">나</span>` : ""}<span>${x.at}</span></div>
            <p>${esc(x.text)}</p></li>`;
        })
        .join("");
      const composer = canVote
        ? `<textarea class="input textarea" rows="2" maxlength="${OPINION_MAX}" data-opinion data-cmp="${c.id}" aria-label="비교 이미지 ${no} 의견"
             placeholder="이 비교 이미지에 대한 의견을 적어 주세요. (선택, ${OPINION_MAX}자 이내)">${esc(text)}</textarea>
           <div class="cmp-opinions__actions">
             ${mine ? `<button type="button" class="btn btn--outline btn--xs" data-action="delete-opinion" data-cmp="${c.id}">내 의견 삭제</button>` : ""}
             <button type="button" class="btn btn--soft btn--xs" data-action="save-opinion" data-cmp="${c.id}">${mine ? "의견 수정" : "의견 등록"}</button>
           </div>`
        : "";
      if (composer || list)
        opinions = `
          <div class="cmp-opinions">
            <span class="cmp-opinions__label">의견 <span class="counter">${c.opinions.length}</span>${canVote ? `<span class="cmp-opinions__opt">선택</span>` : ""}</span>
            ${composer}
            ${list ? `<ul class="vote__list">${list}</ul>` : ""}
          </div>`;
    }

    return `
      <article class="cmp" data-cmp-card="${c.id}">
        <header class="cmp__head">
          <h3 class="cmp__no">비교 이미지 ${no}</h3>
          ${can.editDraft() ? lockBadge(c.id) : ""}
          ${editable ? `<button type="button" class="btn btn--danger-outline btn--xs" data-action="delete-cmp" data-cmp="${c.id}">${TRASH}비교 이미지 ${no} 삭제</button>` : ""}
        </header>
        <label class="vfield">
          <span class="vfield__label">캐릭터${editable ? `<span class="counter">${c.character.length}/${CHARACTER_MAX}</span>` : ""}</span>
          <input class="input" type="text" data-cfield="character" data-cmp="${c.id}" maxlength="${CHARACTER_MAX}" value="${esc(c.character)}" ${ro}
            ${editable ? `placeholder="이미지에 쓴 캐릭터를 적어 주세요."` : ""} />
        </label>
        <label class="vfield">
          <span class="vfield__label">생성 프롬프트</span>
          <textarea class="input textarea" rows="3" data-cfield="prompt" data-cmp="${c.id}" ${ro}
            ${editable ? `placeholder="모든 실험안에 똑같이 넣은 생성 프롬프트를 적어 주세요."` : ""}>${esc(c.prompt)}</textarea>
        </label>
        <div class="vfield">
          <span class="vfield__label">실험안별 이미지${editable ? `<span class="muted-sm cmp__hint">실험안마다 1장 · png, jpg, jpeg</span>` : ""}</span>
          ${slots ? `<ul class="cmp-slots">${slots}</ul>` : `<p class="muted-sm">실험안을 추가하면 실험안별 이미지 칸이 생깁니다.</p>`}
        </div>
        ${opinions}
      </article>`;
  }

  // 전체보기에서 실험안 목록 아래에 나오는 '비교 이미지' 영역
  function comparisonSection(v, view, flag) {
    const editable = can.editDraft();
    const n = v.comparisons.length;
    const guide =
      "같은 캐릭터와 같은 생성 프롬프트에 실험안의 변수만 다르게 적용해 만든 이미지를 실험안별로 비교합니다." +
      (view === "testing" && can.vote() ? " 비교 이미지마다 좋다고 생각하는 실험안 이미지에 투표해 주세요. 여러 이미지에 투표할 수 있고, 의견은 적지 않아도 됩니다." : "");
    const empty = editable ? "아직 비교 이미지가 없습니다. '+ 비교 이미지 추가'로 만들어 주세요." : "비교 이미지가 없습니다.";
    return `
      <section class="cmp-section">
        <div class="exp-section__head">
          <div class="exp-section__title"><h2>비교 이미지 <span class="counter">${n}</span></h2></div>
          <div class="exp-section__actions">
            ${editable ? `<button type="button" class="btn btn--outline btn--sm" data-action="add-cmp">+ 비교 이미지 추가</button>` : ""}
          </div>
        </div>
        <p class="cmp-guide">${guide}</p>
        ${n ? `<div class="cmp-list">${v.comparisons.map((c, i) => comparisonCard(v, c, i, view, flag)).join("")}</div>` : `<div class="empty-state${flag ? " is-blocked" : ""}">${empty}</div>`}
        ${editable && n ? `<button type="button" class="cmp-add" data-action="add-cmp">+ 비교 이미지 추가</button>` : ""}
        ${
          editable && n
            ? `<div class="float-save">
                 <span class="float-save__note">비교 이미지 ${n}개</span>
                 <button type="button" class="btn btn--primary btn--sm" data-action="save-cmp">비교 이미지 저장</button>
               </div>`
            : ""
        }
      </section>`;
  }

  // 실험완료·최종 화면 아래: 최종 선택된 실험안으로 만든 이미지를 비교 이미지마다 1장씩 모아 보여준다 (보기 전용)
  function finalGallery(v) {
    const letter = v.finalLetter;
    if (!letter) return "";
    const items = v.comparisons.map((c, i) => ({ c, no: i + 1, img: c.images[letter] })).filter((x) => x.img);
    const cells = items
      .map(
        ({ c, no, img }) => `
          <li class="final-shot">
            <button type="button" class="final-shot__view" data-action="view-img" data-cmp="${c.id}" data-exp="${letter}" aria-label="비교 이미지 ${no} 크게 보기"><img src="${esc(imgSrc(img.url))}"${driveAttr(img.url)} alt="${esc(img.name)}" /></button>
            <div class="final-shot__meta"><b>비교 이미지 ${no}</b><span>${c.votes.filter((x) => x.letter === letter).length}표</span></div>
            <p class="final-shot__character">${c.character ? esc(c.character) : `<span class="exp-row__empty">캐릭터 없음</span>`}</p>
          </li>`
      )
      .join("");
    return `
      <section class="final-gallery">
        <div class="exp-section__head">
          <div class="exp-section__title"><h2>최종안 이미지 <span class="counter">${items.length}</span></h2></div>
        </div>
        <p class="cmp-guide">최종 선택된 V${v.no}-${letter}(으)로 만든 이미지입니다. 비교 이미지마다 1장씩 모았습니다.</p>
        ${items.length ? `<ul class="final-grid">${cells}</ul>` : `<div class="empty-state">이미지가 없습니다.</div>`}
      </section>`;
  }

  // ---------- 그리기 ----------
  function render() {
    const { versions } = tabState();
    // 서버에서 불러오는 중이거나 불러오지 못한 경우
    if (LIVE && !tabState().loaded) {
      const error = tabState().error;
      ctx.container.innerHTML = `
        <section class="panel">
          <div class="empty-state">
            ${error ? `<p>${esc(error)}</p><button type="button" class="btn btn--primary btn--sm" data-action="reload-area">다시 불러오기</button>` : `<p>불러오는 중입니다…</p>`}
          </div>
        </section>`;
      return;
    }
    // 주소(공유 링크)로 들어왔으면 그 버전의 그 단계 화면을 연다. 버전이 없어졌으면 최신 버전을 연다
    if (ctx.open) {
      const want = ctx.open;
      ctx.open = null;
      const pos = versions.findIndex((x) => x.id === want.version);
      const cur = currentVersion();
      if (pos === -1 || !cur || cur.id !== want.version || viewOf(cur) !== want.stage) {
        const ts = tabState();
        resetView();
        ts.selected = pos === -1 || pos === versions.length - 1 ? null : pos;
        ts.view = pos === -1 || stageIdx(want.stage) === -1 ? null : want.stage;
        ts.exp = null;
      }
      if (pos === -1 && versions.length) toast("링크의 버전을 찾을 수 없어 최신 버전을 열었습니다.");
    }
    // 버전을 모두 지운 경우
    if (!versions.length) {
      ctx.setLocation(null);
      ctx.container.innerHTML = `
        <section class="panel">
          <div class="empty-state">
            <p>버전이 없습니다.</p>
            ${
              ctx.canEdit
                ? `<button type="button" class="btn btn--primary btn--sm" data-action="new-version">＋ 새 버전 추가</button>
                   <button type="button" class="btn btn--outline btn--sm" data-action="open-trash">${TRASH}휴지통</button>`
                : ""
            }
          </div>
        </section>`;
      return;
    }

    const idx = currentIndex();
    const v = versions[idx];
    const latest = versions.length - 1;
    const n = v.experiments.length;
    const view = viewOf(v);
    ctx.setLocation({ version: v.id, stage: view }); // 주소창에 지금 보는 버전과 단계를 반영한다 (주소를 복사해 공유할 수 있게)

    // 버전 드롭다운: V2 : 대표 설계안 제목 (현재)
    const short = (t) => (t.length > 40 ? `${t.slice(0, 40)}…` : t);
    const options = versions
      .map((ver, i) => {
        const title = mainTitle(ver);
        return `<option value="${i}" ${i === idx ? "selected" : ""}>V${ver.no}${title ? ` : ${esc(short(title))}` : ""}${i === latest ? " (현재)" : ""}</option>`;
      })
      .reverse()
      .join("");
    const addVersionOption = ctx.canEdit ? `<option value="${NEW}">＋ 새 버전 추가</option>` : "";

    // 보는 단계별 화면
    //   실험 설계               실험안 없음 (실험안 작성 전 단계)
    //   실험안 작성·의견수렴중  전체보기(실험안 목록 + 비교 이미지) ↔ 목록에서 눌러 들어간 실험안 하나
    //   실험완료·최종           Vn-Final 하나만
    const inDesign = view === "design";
    const finalOnly = view === "done" || view === "final";
    const editing = view === "draft" && ctx.editor;
    const cards = inDesign ? [] : finalOnly ? [v.final].filter(Boolean) : v.experiments;
    const filter = !finalOnly && !editing && cards.some((e) => e.letter === tabState().exp) ? tabState().exp : null;
    const shown = editing ? [ctx.editor.data] : filter ? cards.filter((e) => e.letter === filter) : cards;
    const overview = !inDesign && !finalOnly && !editing && !filter;
    const picking = view === "testing" && ctx.picking;
    // '실험안 후보 확정'을 눌렀는데 넘어갈 수 없을 때: 이유를 모아 보여주고 해당 위치를 강조한다. 고치면 바로 사라진다
    const reasons = ctx.checked && can.editDraft() ? blockers(v) : [];
    if (!reasons.length) ctx.checked = false;
    const flag = overview && reasons.length > 0;

    const headAction = ctx.canEdit
      ? `<div class="version-actions">
           ${v.status === "final" ? `<button type="button" class="btn btn--primary btn--sm" data-action="copy-version">새 버전으로 사본 생성</button>` : ""}
           <button type="button" class="btn btn--outline btn--sm" data-action="open-trash" title="삭제한 버전·실험 설계안·실험안·비교 이미지를 복원합니다">${TRASH}휴지통</button>
           <button type="button" class="btn btn--danger-outline btn--sm" data-action="delete-version" title="V${v.no} 버전과 그 안의 실험안을 모두 삭제합니다">${TRASH}V${v.no} 버전 전체 삭제</button>
         </div>`
      : "";

    // 전체보기 오른쪽 버튼
    let sectionActions = "";
    if (overview && can.editDraft())
      sectionActions = `
        <button type="button" class="btn btn--outline btn--sm" data-action="add-exp" ${n >= LETTERS.length ? "disabled" : ""}>+ 실험안 추가</button>
        <button type="button" class="btn btn--primary btn--sm" data-action="confirm-candidates">실험안 후보 확정</button>`;
    else if (overview && can.pickFinal())
      sectionActions = picking
        ? `<button type="button" class="btn btn--outline btn--sm" data-action="pick-cancel">취소</button>
           <button type="button" class="btn btn--primary btn--sm" data-action="pick-confirm" ${ctx.picking.letter ? "" : "disabled"}>확정</button>`
        : `<button type="button" class="btn btn--primary btn--sm" data-action="pick-start" ${n ? "" : "disabled"}>최종 선택</button>`;
    else if (overview && ctx.canEdit && at("testing", "testing")) sectionActions = `<span class="admin-only">최종 선택은 Admin만 할 수 있습니다.</span>`;
    // 의견수렴중 화면: 이 버전의 투표 화면으로 바로 들어오는 링크를 복사한다 (누구에게나 보인다)
    if (overview && view === "testing" && !picking)
      sectionActions = `<button type="button" class="btn btn--outline btn--sm" data-action="share-link" title="이 버전의 의견수렴중(투표) 화면으로 바로 들어오는 링크를 복사합니다">${LINK}링크 공유</button>${sectionActions}`;
    // 대표 설계안 제목: 실험안 작성부터의 모든 단계 화면에서 버전·상태 블록 아래(실험안 위)에 두고, 스크롤하면 화면 위에 붙는다
    const pinned =
      !inDesign && mainTitle(v)
        ? `<div class="main-design"><span class="main-design__label">대표 설계안</span><span class="main-design__title" title="${esc(mainTitle(v))}">${esc(mainTitle(v))}</span></div>`
        : "";

    // 투표 기준: 의견수렴중 화면에서 대표 설계안 바로 아래. Editor · Admin 이 한 줄로 적는다 (다른 사람이 고치는 중이면 보기 전용).
    // 보기 전용일 때는 적힌 것이 있을 때만 보여준다
    let criteria = "";
    if (view === "testing" && !editing && !filter) {
      const text = criteriaOf(v);
      const editable = can.editCriteria() && !lockedBy(v.id);
      if (editable)
        criteria = `<label class="vote-criteria"><span class="vote-criteria__label">투표 기준</span><input class="input vote-criteria__input" type="text" data-vcriteria="${v.id}" maxlength="${VOTE_CRITERIA_MAX}" value="${esc(text)}" placeholder="투표할 때 볼 기준을 한 줄로 적어 주세요" aria-label="투표 기준" /></label>`;
      else if (text || lockedBy(v.id))
        criteria = `<div class="vote-criteria"><span class="vote-criteria__label">투표 기준</span><span class="vote-criteria__text">${esc(text)}</span>${can.editCriteria() ? lockBadge(v.id) : ""}</div>`;
    }

    const emptyText = can.editDraft() ? "아직 실험안이 없습니다. '+ 실험안 추가'로 실험안을 만들어 주세요." : "실험안이 없습니다.";

    ctx.container.innerHTML = `
      <section class="panel${v.status === "final" ? " is-final-version" : ""}">
        <div class="version-head">
          <div class="version-meta">
            <div class="vpick">
              <span class="vpick__label">버전</span>
              <div class="select-wrap version-select">
                <select class="input select" data-action="select-version" aria-label="버전 선택">${addVersionOption}${options}</select>
                ${CHEVRON}
              </div>
            </div>
            <dl class="version-dates">
              <div><dt>버전 생성일</dt><dd>${v.createdAt}</dd></div>
              <div><dt>최종 수정일</dt><dd data-updated>${v.updatedAt}</dd></div>
              ${v.confirmedAt ? `<div><dt>최종 확정일</dt><dd>${v.confirmedAt}</dd></div>` : ""}
            </dl>
          </div>
          ${headAction}
        </div>
        ${statusRow(v)}
        ${inDesign ? designBlock(v) : ""}
      </section>
      ${pinned}
      ${criteria}

      <section class="exp-section" ${inDesign ? "hidden" : ""}>
        <div class="exp-section__head">
          <div class="exp-section__title">
            ${editing || filter ? `<button type="button" class="btn btn--soft btn--sm" data-action="show-all-exp">← 전체보기</button>` : ""}
            <h2>${finalOnly ? "최종안" : `실험안 <span class="counter">${n}/${LETTERS.length}</span>`}</h2>
          </div>
          <div class="exp-section__actions">${sectionActions}</div>
        </div>
        ${
          flag
            ? `<div class="block-box" role="alert">
                 <p class="block-box__title">아직 '의견수렴중'으로 넘어갈 수 없습니다. 아래 내용을 채운 뒤 다시 확정해 주세요.</p>
                 <ul>${reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
               </div>`
            : ""
        }
        ${picking && overview ? `<p class="pick-guide">최종안으로 확정할 실험안을 목록에서 누른 뒤 '확정'을 눌러 주세요.</p>` : ""}
        ${view === "testing" ? voteSummary(v) : ""}
        ${shown.length === 0 ? `<div class="empty-state${flag ? " is-blocked" : ""}">${emptyText}</div>` : ""}
        ${
          !shown.length
            ? ""
            : overview
              ? `<ul class="exp-rows">${shown.map((e) => expRow(v, e, view, flag)).join("")}</ul>`
              : `<div class="exp-list">${shown.map((e) => experimentCard(v, e)).join("")}</div>`
        }
      </section>
      ${overview ? comparisonSection(v, view, flag) : ""}
      ${finalOnly ? finalGallery(v) : ""}`;

    ctx.cmpError = null;
    ctx.container.querySelectorAll("textarea").forEach(autoGrow);
    resolveFiles();
  }

  function autoGrow(el) {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 2 + "px";
  }

  // 수정이 생기면 해당 버전의 최종 수정일을 오늘로 바꾼다
  function touch() {
    const v = currentVersion();
    v.updatedAt = today();
    const el = ctx.container.querySelector("[data-updated]");
    if (el) el.textContent = v.updatedAt;
    persist();
  }

  // 실험안 내용이 바뀌었을 때: 작성 페이지면 '저장 필요' 표시만 하고, Vn-Final 이면 바로 반영한다
  function markChanged(e) {
    if (!isEditing(e)) return touch();
    const ed = ctx.editor;
    ed.dirty = true;
    ed.error = "";
    ed.note = "";
    const note = ctx.container.querySelector(".exp__note");
    if (note) {
      note.textContent = "저장되지 않은 변경 사항이 있습니다.";
      note.classList.remove("is-error");
    }
  }

  // ---------- 버전 ----------
  function selectVersion(index) {
    const ts = tabState();
    ts.selected = index === null || index === ts.versions.length - 1 ? null : index;
    ts.view = null;
    ts.exp = null;
    resetView();
    render();
  }

  function addVersion(fields) {
    const versions = tabState().versions;
    versions.push({
      id: uid("ver"),
      no: versions.length + 1,
      status: "design",
      createdAt: today(),
      updatedAt: today(),
      confirmedAt: null,
      finalLetter: null,
      final: null,
      comparisons: [],
      ...fields,
    });
    persist();
    selectVersion(null);
    window.scrollTo(0, 0);
  }

  // 버전 드롭다운 맨 위 "새 버전 추가"
  function newVersion() {
    if (!ctx.canEdit) return render();
    addVersion({ designs: [], mainDesign: null, experiments: [], comparisons: [] });
  }

  // ---------- 단계 이동 ----------
  // 상태바: 지나온 단계는 보기만 바꾼다. 실험 설계 → 실험안 작성만 여기서 진행 단계를 넘긴다.
  function goStage(v, key) {
    const ts = tabState();
    if (stageIdx(key) <= stageIdx(v.status)) ts.view = key === v.status ? null : key;
    else if (v.status === "design" && key === "draft" && ctx.canEdit) advance(v, "draft");
    else return;
    ts.exp = null;
    resetView();
    render();
  }

  function advance(v, next) {
    releaseAll(); // 단계가 바뀌면 고치던 칸의 잠금을 놓는다
    v.status = next;
    tabState().view = null;
    tabState().exp = null;
    resetView();
    touch();
  }

  // ---------- 실험안 작성 ----------
  // "+ 실험안 추가": 작성 페이지를 연다. 임시저장이나 저장을 해야 전체보기에 나온다.
  function addExperiment() {
    const v = currentVersion();
    const next = LETTERS[v.experiments.length]; // 실험안은 항상 A 부터 빈틈없이 이어진다
    if (!can.editDraft() || !next) return;
    ctx.editor = {
      isNew: true,
      dirty: false,
      error: "",
      note: "",
      data: { id: uid("exp"), letter: next, title: "", purpose: "", format: "", example: "", prompt: "", saved: null },
    };
    render();
    ctx.container.querySelector(".exp-section").scrollIntoView({ block: "start" });
    ctx.container.querySelector('[data-exp-card] [data-field="title"]').focus({ preventScroll: true });
  }

  // 실험안 작성 페이지에 들어간다. 다른 사람이 그 실험안을 수정 중이면 들어가지 못한다
  function openEditor(exp) {
    const id = exp.id;
    withLock(id, () => {
      const v = currentVersion();
      const cur = v && v.experiments.find((x) => x.id === id);
      if (!cur || !can.editDraft()) return release(id);
      ctx.editor = { isNew: false, dirty: false, error: "", note: "", data: cloneExp(cur) };
      render();
      ctx.container.querySelector(".exp-section").scrollIntoView({ block: "start" });
    });
  }

  // mode: "temp"(임시저장) | "saved"(저장). 둘 다 작성 페이지에 머물고, 누르는 즉시 서버로 보낸다(모아 보내기를 기다리지 않는다).
  // 저장 버튼은 화면 아래에 떠서 스크롤을 따라다니므로 작성하는 동안 여러 번 누를 수 있다. 전체보기로는 '← 전체보기'로 돌아간다
  function saveEditor(mode) {
    const ed = ctx.editor;
    if (!ed || !can.editDraft()) return;
    const v = currentVersion();
    const d = ed.data;
    if (mode === "saved" && !d.title.trim()) {
      ed.error = "저장하려면 제목을 입력해 주세요. 아직 작성 중이면 임시저장을 눌러 주세요.";
      render();
      ctx.container.querySelector('[data-exp-card] [data-field="title"]').focus();
      return;
    }
    const pos = v.experiments.findIndex((x) => x.id === d.id);
    if (pos < 0) {
      // 새 실험안은 저장하는 순간의 마지막 글자 다음 글자가 된다
      d.letter = LETTERS[v.experiments.length];
      if (!d.letter) {
        ed.error = `실험안은 버전마다 ${LETTERS.length}개까지 만들 수 있습니다.`;
        return render();
      }
    }
    d.saved = mode;
    const snapshot = cloneExp(d);
    if (pos >= 0) v.experiments[pos] = snapshot;
    else v.experiments.push(snapshot);
    touch();
    Object.assign(ed, { isNew: false, dirty: false, error: "", note: "" });
    holdPage(d.id);
    flushSave(); // 누른 그 상태를 바로 저장한다
    render();
    toast(mode === "temp" ? "임시 저장되었습니다." : "저장되었습니다.");
  }

  // "실험안 후보 확정": 의견수렴중으로 넘어가고, 실험 설계·실험안·비교 이미지는 보기 전용이 된다.
  // 넘어갈 수 없으면(blockers) 이유를 보여주고 해당 위치를 강조한다.
  function confirmCandidates(v) {
    if (!can.editDraft()) return;
    const reasons = blockers(v);
    if (reasons.length) {
      ctx.checked = true;
      render();
      ctx.container.querySelector(".block-box").scrollIntoView({ block: "nearest" });
      alertBox("아직 '의견수렴중'으로 넘어갈 수 없습니다.", reasons); // 경고 창으로 알리고, 닫으면 해당 위치가 붉게 강조되어 있다
      return;
    }
    confirmBox(
      `실험안 후보 ${v.experiments.length}개와 비교 이미지 ${v.comparisons.length}개를 확정할까요?\n확정하면 '의견수렴중' 단계로 넘어가고, 실험 설계와 실험안, 비교 이미지는 더 이상 추가·수정할 수 없습니다.`,
      () => {
        advance(v, "testing");
        render();
        window.scrollTo(0, 0);
      },
      { okLabel: "후보 확정" }
    );
  }

  // 의견수렴중 '최종 선택' → 목록에서 고르기 → '확정': 의견수렴을 마감하고 최종안의 사본(Vn-Final)을 실험완료 단계로 넘긴다
  function confirmPick(v) {
    const picked = ctx.picking && v.experiments.find((e) => e.letter === ctx.picking.letter);
    if (!can.pickFinal() || !picked) return;
    confirmBox(
      `V${v.no}-${picked.letter}을(를) 최종안으로 확정할까요?\n확정하면 의견수렴이 마감되어 더 이상 투표하거나 최종안을 바꿀 수 없고, 사본(V${v.no}-Final)이 '실험완료' 단계로 넘어갑니다.`,
      () => {
        v.finalLetter = picked.letter;
        v.final = makeFinal(picked);
        advance(v, "done");
        render();
        window.scrollTo(0, 0);
      },
      { okLabel: "최종안 확정" }
    );
  }

  // '전단계로 돌아가기': 진행 단계를 한 단계 되돌린다
  //   의견수렴중 → 실험안 작성  투표·의견을 모두 지운다. 실험안은 다시 추가·수정·삭제할 수 있다
  //   실험완료 → 의견수렴중     Vn-Final(실험 완료본)과 최종 선택을 지운다. 투표는 그대로 두고 다시 투표·최종 선택을 할 수 있다
  //   최종 → 실험완료           최종본 내용 그대로 두고 최종 확정만 푼다
  function goBack(v) {
    if (!can.goBack()) return;
    const from = v.status;
    confirmBox(
      BACK_MESSAGES[from],
      () => {
        if (from === "testing") {
          v.comparisons.forEach((c) => {
            c.votes = [];
            c.opinions = [];
          });
          advance(v, "draft");
        } else if (from === "done") {
          v.final = null;
          v.finalLetter = null;
          advance(v, "testing");
        } else {
          v.confirmedAt = null;
          advance(v, "done");
        }
        render();
        window.scrollTo(0, 0);
      },
      { okLabel: "전단계로 돌아가기", danger: from !== "final" }
    );
  }

  // ---------- 삭제 (확인 문구 입력 + 번호 다시 매기기) ----------
  const deleteModal = document.getElementById("delete-modal");
  const deleteInput = document.getElementById("delete-input");
  const deleteConfirm = document.getElementById("delete-confirm");
  let pendingDelete = null;

  // kind: "version" | "exp". scope: 무엇이 지워지고 무엇이 남는지 알려주는 문장들
  function askDelete({ kind, target, scope, onConfirm }) {
    const isVersion = kind === "version";
    const chip = document.getElementById("delete-kind");
    chip.textContent = isVersion ? "버전 전체 삭제" : "실험안 1개 삭제";
    chip.className = `delete-kind delete-kind--${kind}`;
    document.getElementById("delete-title").textContent = `정말 이 ${isVersion ? "버전" : "실험안"}을 삭제하시겠습니까?`;
    document.getElementById("delete-target").textContent = target;
    document.getElementById("delete-scope").innerHTML = scope.map((line) => `<li>${line}</li>`).join("");
    deleteInput.value = "";
    deleteConfirm.disabled = true;
    pendingDelete = onConfirm;
    ui.openModal(deleteModal);
  }

  function versionDeleteScope(v) {
    const { versions } = tabState();
    const ids = v.experiments.map((e) => `V${v.no}-${e.letter}`);
    const votes = allVotes(v).length;
    const opinions = v.comparisons.reduce((sum, c) => sum + c.opinions.length, 0);
    const parts = [
      `실험 설계안 ${v.designs.length}개`,
      ids.length ? `실험안 ${ids.length}개 (${ids.join(", ")})` : "실험안 0개",
      `비교 이미지 ${v.comparisons.length}개`,
    ];
    if (v.final) parts.push(`V${v.no}-Final`);
    if (votes) parts.push(`투표 ${votes}건`);
    if (opinions) parts.push(`의견 ${opinions}건`);
    const scope = [`<b>V${v.no} 버전 전체</b>가 삭제됩니다.`, `함께 삭제되는 것: ${esc(parts.join(", "))}`];
    const next = versions[versions.indexOf(v) + 1];
    if (next) scope.push(`뒤 버전 번호가 하나씩 앞당겨집니다. (V${next.no} → V${v.no})`);
    scope.push("삭제한 버전은 휴지통으로 가며, 휴지통에서 복원할 수 있습니다.");
    return scope;
  }

  function expDeleteScope(v, exp) {
    const rest = v.experiments.length - 1;
    const scope = [
      `<b>실험안 V${v.no}-${exp.letter} 하나만</b> 삭제됩니다.`,
      `V${v.no} 버전${rest ? `과 다른 실험안 ${rest}개` : ""}는 그대로 남습니다.`,
    ];
    const images = v.comparisons.filter((c) => c.images[exp.letter]).length;
    if (images) scope.push(`비교 이미지에 올린 V${v.no}-${exp.letter}의 이미지 ${images}장도 함께 삭제됩니다.`);
    const next = v.experiments[v.experiments.findIndex((x) => x.letter === exp.letter) + 1];
    if (next) scope.push(`뒤 실험안 이름이 하나씩 앞당겨집니다. (V${v.no}-${next.letter} → V${v.no}-${exp.letter})`);
    scope.push("삭제한 실험안은 휴지통으로 가며, 휴지통에서 복원할 수 있습니다.");
    return scope;
  }

  deleteInput.addEventListener("input", () => {
    deleteConfirm.disabled = deleteInput.value.trim() !== DELETE_PHRASE;
  });
  deleteInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !deleteConfirm.disabled) deleteConfirm.click();
  });
  deleteConfirm.addEventListener("click", () => {
    if (deleteInput.value.trim() !== DELETE_PHRASE || !pendingDelete) return;
    const run = pendingDelete;
    pendingDelete = null;
    ui.closeModal(deleteModal);
    run();
  });

  // 버전을 지우고 남은 버전을 V1 부터 다시 매긴다
  function deleteVersion(v) {
    const ts = tabState();
    trashIt("version", v.id, `V${v.no}`, null, v);
    ts.versions = ts.versions.filter((x) => x !== v);
    ts.versions.forEach((x, i) => (x.no = i + 1));
    persist();
    selectVersion(null);
    window.scrollTo(0, 0);
  }

  // 실험안을 지우고 남은 실험안을 A 부터 다시 매긴다 (실험안 작성 단계에서만 지울 수 있다).
  // 비교 이미지에 올린 그 실험안의 이미지도 지우고, 남은 이미지는 새 글자에 맞춰 옮긴다.
  function deleteExperiment(v, letter) {
    const gone = v.experiments.find((x) => x.letter === letter);
    if (!gone) return;
    // 휴지통: 실험안과, 비교 이미지에 올린 그 실험안의 이미지·개별 프롬프트를 함께 넣는다
    const slots = Object.fromEntries(v.comparisons.map((c) => [c.id, { img: c.images[letter], prompt: (c.prompts || {})[letter] }]));
    trashIt("experiment", gone.id, `V${v.no}-${letter}${gone.title ? ` · ${gone.title}` : ""}`, v.id, { exp: { ...gone }, slots });
    const kept = v.experiments.filter((x) => x.letter !== letter);
    const rename = Object.fromEntries(kept.map((x, i) => [x.letter, LETTERS[i]]));
    v.comparisons.forEach((c) => {
      c.images = Object.fromEntries(
        Object.entries(c.images)
          .filter(([l]) => rename[l])
          .map(([l, img]) => [rename[l], img])
      );
      c.votes = c.votes.filter((x) => rename[x.letter]).map((x) => ({ ...x, letter: rename[x.letter] }));
      c.prompts = Object.fromEntries(
        Object.entries(c.prompts || {})
          .filter(([l]) => rename[l])
          .map(([l, text]) => [rename[l], text])
      );
    });
    kept.forEach((x, i) => (x.letter = LETTERS[i]));
    v.experiments = kept;
    tabState().exp = null;
    touch();
    resetView();
    render();
  }

  // ---------- 비교 이미지 동작 ----------
  const findCmp = (id) => currentVersion().comparisons.find((c) => c.id === id);

  // '+ 비교 이미지 추가': 맨 뒤에 빈 비교 이미지를 만든다 (번호는 순서대로 자동)
  function addComparison(v) {
    if (!can.editDraft()) return;
    const c = { id: newCmpId(), character: "", prompt: "", images: {}, prompts: {}, votes: [], opinions: [] };
    v.comparisons.push(c);
    touch();
    render();
    const card = ctx.container.querySelector(`[data-cmp-card="${c.id}"]`);
    card.scrollIntoView({ block: "center" });
    card.querySelector('[data-cfield="character"]').focus({ preventScroll: true });
  }

  // 실험안별 이미지 올리기: 칸마다 1장, png · jpg · jpeg 만
  const uploading = new Set(); // 올리는 중인 것: 비교 이미지 칸 "비교 이미지 id:실험안 글자", 설계안 첨부 "design-form:…"

  function addCmpImage(id, letter, file) {
    const c = findCmp(id);
    if (!can.editDraft() || !c || !file || lockedBy(id)) return;
    if (!IMAGE_EXT_RE.test(file.name) || !IMAGE_TYPES.includes(file.type)) {
      ctx.cmpError = { id, letter, message: "png, jpg, jpeg 파일만 올릴 수 있습니다." };
      return render();
    }
    const key = `${id}:${letter}`;
    const tab = ctx.tab;
    const expId = (currentVersion().experiments.find((e) => e.letter === letter) || {}).id;
    uploading.add(key);
    holdInline(id);
    render();
    storeFile(file, "image")
      .then((stored) => {
        uploading.delete(key);
        // 올리는 동안 화면의 내용이 바뀌었을 수 있으므로 비교 이미지와 실험안을 id 로 다시 찾는다
        const target = ctx.tab === tab && can.editDraft() ? findCmp(id) : null;
        const exp = target && currentVersion().experiments.find((e) => e.id === expId);
        if (!exp) return render();
        target.images[exp.letter] = stored;
        holdInline(id);
        touch();
        render();
        setTimeout(settleAll, 0); // 다 올렸고 글을 쓰는 중이 아니면 저장을 보내고 바로 잠금을 푼다
      })
      .catch((err) => {
        uploading.delete(key);
        if (ctx.tab !== tab) return;
        ctx.cmpError = { id, letter, message: (err && err.message) || "이미지를 올리지 못했습니다." };
        render();
        setTimeout(settleAll, 0);
      });
  }

  // ---------- 동작 ----------
  function bind(container) {
    container.addEventListener("input", (e) => {
      const el = e.target;
      // 의견수렴중: 비교 이미지별 의견 (등록을 눌러야 반영된다)
      if (el.hasAttribute("data-opinion")) {
        ctx.opinionDraft[el.dataset.cmp] = el.value;
        return autoGrow(el);
      }
      // 비교 이미지의 캐릭터·생성 프롬프트: 입력 즉시 반영한다
      if (el.dataset.cfield) {
        const c = findCmp(el.dataset.cmp);
        if (!can.editDraft() || !c) return;
        c[el.dataset.cfield] = el.value;
        holdInline(c.id);
        touch();
        const cCounter = el.closest(".vfield").querySelector(".counter");
        if (cCounter) cCounter.textContent = `${el.value.length}/${el.maxLength}`;
        if (el.tagName === "TEXTAREA") autoGrow(el);
        return;
      }
      // 의견수렴중의 투표 기준: 입력 즉시 반영한다
      if (el.dataset.vcriteria) {
        const cv = currentVersion();
        if (!can.editCriteria() || cv.id !== el.dataset.vcriteria) return;
        cv.voteCriteria = el.value;
        holdInline(cv.id);
        return touch();
      }
      // 실험 설계안 본문(서식 편집기)
      if (el.hasAttribute("data-rte")) {
        if (ctx.designForm) Object.assign(ctx.designForm, { body: el.innerHTML, dirty: true });
        return;
      }
      // 실험 설계안 직접 작성 폼: 저장을 눌러야 반영된다
      if (el.dataset.dfield) {
        if (!ctx.designForm || el.readOnly) return;
        ctx.designForm[el.dataset.dfield] = el.value;
        ctx.designForm.dirty = true;
        const dCounter = el.closest(".vfield").querySelector(".counter");
        if (dCounter) dCounter.textContent = `${el.value.length}/${el.maxLength}`;
        if (el.tagName === "TEXTAREA") autoGrow(el);
        return;
      }
      const key = el.dataset.field;
      if (!key || el.readOnly || !el.dataset.exp) return;
      const target = findExp(el.dataset.exp);
      target[key] = el.value;
      if (target.letter === FINAL) holdInline(target.id);
      markChanged(target);
      const counter = el.closest(".vfield").querySelector(".counter");
      if (counter && el.maxLength > 0) counter.textContent = `${el.value.length}/${el.maxLength}`;
      if (el.tagName === "TEXTAREA") autoGrow(el);
    });

    // 본문 도구 모음 버튼을 눌러도 본문의 커서·선택이 풀리지 않게 한다
    container.addEventListener("mousedown", (e) => {
      if (e.target.closest("[data-cmd]")) e.preventDefault();
    });
    // 본문에 붙여넣을 때는 서식을 빼고 글자만 넣는다
    container.addEventListener("paste", (e) => {
      if (!e.target.closest("[data-rte]")) return;
      e.preventDefault();
      document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text/plain"));
    });
    // 표 안에서 Tab / Shift+Tab 으로 다음·이전 칸으로 옮긴다
    container.addEventListener("keydown", (e) => {
      const body = e.target.closest && e.target.closest("[data-rte]");
      if (e.key !== "Tab" || !body) return;
      const cell = rteCell(body);
      if (!cell) return;
      const cells = [...cell.closest("table").querySelectorAll("td, th")];
      const next = cells[cells.indexOf(cell) + (e.shiftKey ? -1 : 1)];
      if (!next) return;
      e.preventDefault();
      rteCaret(next);
    });
    container.addEventListener("focusin", (e) => {
      if (e.target.closest("[data-rte]")) document.execCommand("defaultParagraphSeparator", false, "p");
      // 바로 고치는 칸(비교 이미지, Vn-Final)은 칸에 들어가는 순간 잠금을 얻는다. 다른 사람이 먼저 잡고 있으면 들어가지 못한다
      const el = e.target;
      if (el.readOnly || el.disabled) return;
      if (el.dataset.cfield && can.editDraft() && findCmp(el.dataset.cmp)) holdInline(el.dataset.cmp);
      else if (el.dataset.vcriteria && can.editCriteria() && currentVersion().id === el.dataset.vcriteria) holdInline(el.dataset.vcriteria);
      else if (el.dataset.field && el.dataset.exp === FINAL && can.editFinal()) {
        const f = findExp(FINAL);
        if (f) holdInline(f.id);
      }
    });

    // 바로 고치는 칸에서 나오면: 저장을 보내고, 아무도 쓰고 있지 않으니 바로 잠금을 푼다
    container.addEventListener("focusout", (e) => {
      if (e.target.dataset && (e.target.dataset.cfield || e.target.dataset.exp === FINAL || e.target.dataset.vcriteria)) setTimeout(settleAll, 0);
    });

    container.addEventListener("change", (e) => {
      const el = e.target;
      if (el.dataset.action === "select-version") {
        const value = el.value;
        render(); // 드롭다운 표시를 일단 되돌린다 (경고 창에서 취소할 수 있으므로)
        guardLeave(() => (value === NEW ? newVersion() : selectVersion(Number(value))));
      } else if (el.dataset.action === "add-cmp-img") {
        addCmpImage(el.dataset.cmp, el.dataset.exp, el.files[0]);
      } else if (el.dataset.action === "add-design-img") {
        const picked = [...el.files];
        el.value = ""; // 같은 파일을 다시 고를 수 있게
        addDesignImages(picked);
      } else if (el.dataset.action === "add-design-file") {
        const f = el.files[0];
        if (!f || !can.editDesign()) return;
        ctx.designMenu = false;
        if (!DESIGN_EXT_RE.test(f.name)) {
          ctx.designError = "html, pptx, pdf, word(doc, docx) 파일만 올릴 수 있습니다.";
          return render();
        }
        const versionId = currentVersion().id;
        ctx.designError = null;
        render();
        if (LIVE) toast("파일을 올리는 중입니다…");
        storeFile(f, "design")
          .then((stored) => {
            const cv = currentVersion();
            if (!cv || cv.id !== versionId || !can.editDesign()) return;
            const d = { id: newDesignId(), type: "file", createdAt: today(), saved: "saved", file: stored };
            cv.designs.unshift(d); // 최신순
            if (!mainDesign(cv)) cv.mainDesign = d.id;
            touch();
            render();
            if (LIVE) toast("파일을 올렸습니다.");
          })
          .catch((err) => {
            ctx.designError = (err && err.message) || "파일을 올리지 못했습니다.";
            render();
          });
      } else if (el.dataset.action === "main-design") {
        if (!can.editDesign()) return render();
        currentVersion().mainDesign = el.value;
        touch();
        render();
      }
    });

    container.addEventListener("click", (e) => {
      const el = e.target.closest("[data-action]");
      if (!el || el.tagName === "SELECT" || el.tagName === "INPUT") return;
      const v = currentVersion();
      const letter = el.dataset.exp;

      // 누군가 수정 중인 곳과 충돌하는 동작은 막는다 (서버도 같은 것을 확인한다)
      const action = el.dataset.action;
      const editing = WHOLE_VERSION[action] ? busyIn(v) : action === "delete-exp" ? busyIn(v, "cmp") : "";
      if (editing && action === "delete-exp") {
        return alertBox(`${editing} 님이 비교 이미지를 수정 중입니다.`, ["실험안을 삭제하면 모든 비교 이미지에서 그 칸이 없어집니다. 수정이 끝난 뒤에 삭제할 수 있습니다."]);
      }
      if (editing) return alertBox(`${editing} 님이 V${v.no} 안에서 수정 중입니다.`, [`수정이 끝난 뒤에 ${WHOLE_VERSION[action]} 수 있습니다.`]);

      switch (action) {
        // ----- 버전 -----
        case "reload-area":
          loadArea(ctx.tab);
          break;
        case "new-version":
          newVersion();
          break;
        case "delete-version":
          if (!ctx.canEdit || !v) return;
          askDelete({
            kind: "version",
            target: `V${v.no}${mainDesign(v) ? ` · ${designTitle(mainDesign(v))}` : ""}`,
            scope: versionDeleteScope(v),
            onConfirm: () => deleteVersion(v),
          });
          break;
        case "copy-version":
          // 최종본(Vn-Final) 하나만 새 버전의 A안으로 넘긴다: 제목, 개선 목적, 프롬프트 형식·예시(BYK 는 프롬프트)만.
          // 실험 설계안, 다른 실험안, 비교 이미지, 투표·의견은 넘기지 않고, 새 버전은 실험 설계 단계에서 시작한다.
          if (!ctx.canEdit || v.status !== "final" || !v.final) return;
          {
            const f = v.final;
            const first = { id: uid("exp"), letter: LETTERS[0], title: f.title, purpose: f.purpose, format: f.format, example: f.example, prompt: f.prompt || "", saved: "saved" };
            const from = v.no;
            addVersion({ designs: [], mainDesign: null, experiments: [first], comparisons: [] });
            toast(`V${from}의 최종본을 새 버전의 A안으로 넘겼습니다.`);
          }
          break;
        case "open-trash":
          openTrash();
          break;
        case "share-link":
          shareLink(v);
          break;
        case "go-back":
          goBack(v);
          break;
        case "go-stage":
          guardLeave(() => goStage(v, el.dataset.status));
          break;

        // ----- 실험 설계안 -----
        case "design-menu":
          if (!can.editDesign()) return;
          ctx.designMenu = !ctx.designMenu;
          render();
          break;
        case "design-write":
          if (!can.editDesign()) return;
          ctx.designMenu = false;
          ctx.designError = null;
          ctx.designForm = { id: null, saved: null, title: "", purpose: "", body: "", images: [], error: "", dirty: false };
          render();
          ctx.container.querySelector('[data-dfield="title"]').focus();
          break;
        case "rte-cmd":
          if (can.editDesign()) rteExec(el.dataset.cmd);
          break;
        case "open-design": {
          const d = v.designs.find((x) => x.id === el.dataset.id);
          if (!d) return;
          const designId = d.id;
          const open = () => {
            const cur = currentVersion().designs.find((x) => x.id === designId);
            if (!cur) return release(designId);
            ctx.designMenu = false;
            ctx.designForm = { id: cur.id, saved: cur.saved, title: cur.title, purpose: cur.purpose, body: cur.body, images: (cur.images || []).slice(), error: "", dirty: false };
            render();
          };
          // 고칠 수 있는 단계면 수정 잠금을 얻고 들어간다 (다른 사람이 수정 중이면 들어가지 못한다). 보기 전용이면 그냥 연다
          if (can.editDesign()) withLock(designId, open);
          else open();
          break;
        }
        // Drive 에 올린 설계안 파일 내려받기
        case "download-file": {
          const d = v.designs.find((x) => x.id === el.dataset.id);
          if (!d || !d.file) return;
          toast("파일을 준비하는 중입니다…");
          loadFile(d.file.url)
            .then((src) => {
              const a = document.createElement("a");
              a.href = src;
              a.download = d.file.name;
              document.body.appendChild(a);
              a.click();
              a.remove();
            })
            .catch(() => toast("파일을 내려받지 못했습니다."));
          break;
        }
        case "design-form-close":
          guardLeave(() => {
            dropDrafts();
            render();
          });
          break;
        case "design-download":
          if (ctx.designForm) downloadDesign(ctx.designForm);
          break;
        // 임시저장: 제목이 없어도 되고 작성 페이지에 머문다. 저장: 제목이 있어야 하고 목록으로 돌아간다
        case "design-form-temp":
        case "design-form-save": {
          const f = ctx.designForm;
          if (!can.editDesign() || !f) return;
          const mode = el.dataset.action === "design-form-temp" ? "temp" : "saved";
          if ([...uploading].some((key) => key.startsWith(DESIGN_UPLOAD))) {
            f.error = "이미지를 올리는 중입니다. 다 올라간 뒤에 저장해 주세요.";
            return render();
          }
          const title = f.title.trim();
          if (mode === "saved" && !title) {
            f.error = "저장하려면 제목을 입력해 주세요. 아직 작성 중이면 임시저장을 눌러 주세요.";
            render();
            ctx.container.querySelector('[data-dfield="title"]').focus();
            return;
          }
          const clean = sanitizeRich(f.body);
          const body = isRichEmpty(clean) ? "" : clean;
          const existing = f.id && v.designs.find((x) => x.id === f.id);
          const images = (f.images || []).slice();
          if (existing) Object.assign(existing, { title, purpose: f.purpose, body, saved: mode, images });
          else {
            const d = { id: newDesignId(), type: "text", createdAt: today(), saved: mode, file: null, title, purpose: f.purpose, body, images };
            v.designs.unshift(d); // 최신순
            if (!mainDesign(v)) v.mainDesign = d.id;
            f.id = d.id;
          }
          touch();
          if (mode === "saved") {
            release(f.id);
            ctx.designForm = null;
          } else {
            Object.assign(f, { saved: "temp", body, error: "", dirty: false });
            holdPage(f.id);
          }
          render();
          if (mode === "temp") toast("임시 저장되었습니다.");
          break;
        }
        case "remove-design-img": {
          const f = ctx.designForm;
          if (!f || !can.editDesign()) return;
          f.images = (f.images || []).filter((_, i) => i !== Number(el.dataset.i));
          f.dirty = true;
          f.error = "";
          render();
          break;
        }
        case "view-design-img": {
          const img = ctx.designForm && (ctx.designForm.images || [])[Number(el.dataset.i)];
          if (img) showPlainImage(img.url, img.name);
          break;
        }
        case "delete-design": {
          if (!can.editDesign()) return;
          const d = v.designs.find((x) => x.id === el.dataset.id);
          if (!d) return;
          if (lockedBy(d.id)) return toast(`${lockedBy(d.id)} 님이 수정 중입니다.`);
          confirmBox(
            "정말 삭제하시겠습니까?\n삭제한 실험 설계안은 휴지통에서 복원할 수 있습니다.",
            () => {
              trashIt("design", d.id, `V${v.no} · 실험 설계안 · ${designTitle(d) || "제목 없음"}`, v.id, d);
              v.designs = v.designs.filter((x) => x !== d);
              if (v.mainDesign === d.id) v.mainDesign = v.designs.length ? v.designs[0].id : null; // 대표가 지워지면 가장 최근 것을 대표로
              touch();
              if (ctx.designForm && ctx.designForm.id === d.id) dropDrafts();
              render();
            },
            { okLabel: "삭제", danger: true }
          );
          break;
        }

        // ----- 실험안 -----
        case "open-exp": {
          const exp = v.experiments.find((x) => x.letter === letter);
          if (!exp) return;
          if (ctx.picking && can.pickFinal()) {
            ctx.picking.letter = letter; // '최종 선택' 모드: 목록에서 눌러 최종안을 고른다
            return render();
          }
          if (can.editDraft()) return openEditor(exp);
          tabState().exp = letter;
          render();
          ctx.container.querySelector(".exp-section").scrollIntoView({ block: "start" });
          break;
        }
        case "show-all-exp":
          guardLeave(() => {
            dropDrafts();
            tabState().exp = null;
            render();
          });
          break;
        case "add-exp":
          addExperiment();
          break;
        case "save-temp":
          saveEditor("temp");
          break;
        case "save-exp":
          saveEditor("saved");
          break;
        case "confirm-candidates":
          confirmCandidates(v);
          break;
        case "delete-exp": {
          if (!can.editDraft() || !ctx.editor || ctx.editor.isNew) return;
          const exp = ctx.editor.data;
          askDelete({
            kind: "exp",
            target: `V${v.no}-${exp.letter}${exp.title ? ` · ${exp.title}` : ""}`,
            scope: expDeleteScope(v, exp),
            onConfirm: () => deleteExperiment(v, exp.letter),
          });
          break;
        }
        // ----- 비교 이미지 -----
        case "add-cmp":
          addComparison(v);
          break;
        case "save-cmp":
          saveAllNow();
          break;
        case "delete-cmp": {
          const c = findCmp(el.dataset.cmp);
          if (!can.editDraft() || !c || lockedBy(c.id)) return;
          confirmBox(
            `비교 이미지 ${v.comparisons.indexOf(c) + 1}을(를) 삭제할까요?\n적은 내용과 올린 이미지가 함께 지워지고, 뒤 비교 이미지의 번호가 하나씩 앞당겨집니다.\n삭제한 비교 이미지는 휴지통에서 복원할 수 있습니다.`,
            () => {
              const ids = idByLetter(v);
              const label = `V${v.no} · 비교 이미지 ${v.comparisons.indexOf(c) + 1}${c.character ? ` · ${c.character}` : ""}`;
              trashIt("comparison", c.id, label, v.id, { c, images: byExpId(c.images, ids), prompts: byExpId(c.prompts, ids) });
              v.comparisons = v.comparisons.filter((x) => x !== c);
              touch();
              render();
            },
            { okLabel: "삭제", danger: true }
          );
          break;
        }
        case "open-own-prompt":
          openOwnPrompt(v, findCmp(el.dataset.cmp), letter);
          break;
        case "remove-cmp-img": {
          const c = findCmp(el.dataset.cmp);
          if (!can.editDraft() || !c || lockedBy(c.id)) return;
          delete c.images[letter];
          holdInline(c.id);
          touch();
          render();
          setTimeout(settleAll, 0);
          break;
        }
        case "view-img":
          if (showImage(el.dataset.cmp, letter)) ui.openModal(imageModal);
          break;

        // ----- 의견수렴중: 투표, 의견, 최종 선택 -----
        // 투표: 비교 이미지 안의 실험안 이미지마다 누르면 투표, 다시 누르면 취소 (여러 이미지에 투표 가능)
        case "toggle-vote": {
          const c = findCmp(el.dataset.cmp);
          if (!can.vote() || !c || !c.images[letter]) return;
          const mine = c.votes.find((x) => x.letter === letter && x.userId === ctx.user.id);
          if (mine) c.votes = c.votes.filter((x) => x !== mine);
          else c.votes.push({ letter, userId: ctx.user.id, name: ctx.user.name, at: today() });
          render();
          syncVoting(c, "vote", { letter, on: !mine });
          break;
        }
        // 의견: 비교 이미지마다 한 사람이 하나. 비우고 누르면 등록하지 않는다
        case "save-opinion": {
          const c = findCmp(el.dataset.cmp);
          if (!can.vote() || !c) return;
          const mine = c.opinions.find((x) => x.userId === ctx.user.id);
          const text = (ctx.opinionDraft[c.id] ?? (mine ? mine.text : "")).trim();
          if (!text) {
            ctx.container.querySelector(`[data-opinion][data-cmp="${c.id}"]`).focus();
            return toast("의견을 적은 뒤 눌러 주세요.");
          }
          if (mine) Object.assign(mine, { text, at: today() });
          else c.opinions.push({ userId: ctx.user.id, name: ctx.user.name, text, at: today() });
          delete ctx.opinionDraft[c.id];
          render();
          toast(mine ? "의견이 수정되었습니다." : "의견이 등록되었습니다.");
          syncVoting(c, "opinion", { text });
          break;
        }
        case "delete-opinion": {
          const c = findCmp(el.dataset.cmp);
          if (!can.vote() || !c) return;
          confirmBox(
            "내 의견을 삭제할까요?",
            () => {
              c.opinions = c.opinions.filter((x) => x.userId !== ctx.user.id);
              delete ctx.opinionDraft[c.id];
              render();
              syncVoting(c, "opinion", { text: "" });
            },
            { okLabel: "삭제", danger: true }
          );
          break;
        }
        case "pick-start":
          if (!can.pickFinal()) return;
          ctx.picking = { letter: null };
          render();
          break;
        case "pick-cancel":
          ctx.picking = null;
          render();
          break;
        case "pick-confirm":
          confirmPick(v);
          break;

        // ----- 실험완료 -----
        case "confirm-final":
          if (!can.confirmFinal()) return;
          confirmBox(
            `V${v.no}-Final을 최종으로 확정할까요?`,
            () => {
              v.confirmedAt = today();
              advance(v, "final");
              render();
              window.scrollTo(0, 0);
            },
            { okLabel: "최종 확정" }
          );
          break;
      }
    });
  }

  // hasUnsaved / guardLeave: 메뉴 이동·로그아웃 때 app.js 가 저장 안 된 내용이 있는지 확인하는 데 쓴다
  // confirm / toast: app.js 의 화면(Admin, BYK 항목 관리)도 같은 확인 창과 안내를 쓴다
  // heartbeat, unlockOnClose 는 tests 에서 직접 부르려고 내놓는다 (타이머와 창 닫기는 흉내 낼 수 없어서)
  // files: 이미지 올리기·보기 도구. app.js 의 티켓 첨부가 쓴다
  const files = {
    isImage: (file) => IMAGE_EXT_RE.test(file.name) && IMAGE_TYPES.includes(file.type),
    storeTicketImage: (file) => storeFile(file, "image", "ticketImage"),
    img: (url, alt) => `<img src="${esc(imgSrc(url))}"${driveAttr(url)} alt="${esc(alt || "")}" />`, // Drive 이미지는 resolve() 가 채운다
    resolve: resolveFiles,
  };
  window.ImagePage = { files, heartbeat, unlockOnClose, TABS, init, mount, leave, hasUnsaved, guardLeave, reset, preload, setSubs, renameArea, dropArea, confirm: confirmBox, toast, poll: pollTick };
})();
