// Apps Script 서비스 흉내 (테스트용)
(function () {
  window.setInterval = () => 0; // 테스트에서는 주기 작업을 직접 부른다 (ImagePage.poll)
  const sheets = {};
  function makeSheet(name) {
    const data = []; // rows of arrays
    const sh = {
      name, data, formats: 0,
      getName: () => name,
      getDataRange: () => sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), Math.max(sh.getLastColumn(), 1)),
      getLastRow: () => { for (let i = data.length - 1; i >= 0; i--) if (data[i].some((v) => v !== "")) return i + 1; return 0; },
      getLastColumn: () => data.reduce((m, r) => { for (let i = r.length - 1; i >= 0; i--) if (r[i] !== "") return Math.max(m, i + 1); return m; }, 0),
      getMaxRows: () => 1000, getMaxColumns: () => 26,
      insertRowsAfter() {}, setFrozenRows() {},
      appendRow(row) { data.length = sh.getLastRow(); data.push(row.slice()); },
      getRange(r, c, nr = 1, nc = 1) {
        if (nr < 1 || nc < 1) throw new Error("bad range " + name + " " + [r, c, nr, nc]);
        const range = {
          getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (data[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? "" : v; })),
          setValues(vals) {
            if (vals.length !== nr || vals.some((v) => v.length !== nc)) throw new Error("size mismatch " + name);
            vals.forEach((row, i) => {
              const t = (data[r - 1 + i] = data[r - 1 + i] || []);
              row.forEach((v, j) => { while (t.length < c - 1 + j) t.push(""); t[c - 1 + j] = typeof v === "string" && /^'/.test(v) ? v.slice(1) : v; });
            });
            return range;
          },
          setValue(v) { return range.setValues([[v]]); },
          setNumberFormat() { sh.formats++; return range; }, setFontWeight() { return range; },
          clearContent() { for (let i = 0; i < nr; i++) { const t = data[r - 1 + i]; if (t) for (let j = 0; j < nc; j++) if (c - 1 + j < t.length) t[c - 1 + j] = ""; } return range; },
        };
        return range;
      },
    };
    return sh;
  }
  const book = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)), getSheets: () => Object.values(sheets) };
  window.__sheets = sheets;
  book.insertSheet("users").data.push(["name", "ID", "password", "permission", "activate"]);
  ["versions", "votes", "experiment_images"].forEach((n) => book.insertSheet(n));
  window.SpreadsheetApp = { openById: () => book, flush() {} };
  const props = {};
  window.__props = props;
  window.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, getProperties: () => Object.assign({}, props), deleteProperty: (k) => { delete props[k]; } }) };
  window.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  window.Session = { getScriptTimeZone: () => "Asia/Seoul" };
  const enc = new TextEncoder(), dec = new TextDecoder();
  const toBytes = (v) => (typeof v === "string" ? Array.from(enc.encode(v)) : Array.from(v));
  const b64 = (bytes) => btoa(String.fromCharCode(...bytes.map((b) => b & 0xff)));
  const unb64 = (s) => Array.from(atob(s), (ch) => ch.charCodeAt(0));
  const weak = (s) => { let h = 7; const out = []; for (const b of toBytes(s)) { h = (h * 31 + b) & 0xffff; } for (let i = 0; i < 16; i++) { h = (h * 73 + 11) & 0xffff; out.push((h & 0xff) - 128); } return out; };
  let seq = 0;
  window.Utilities = {
    DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
    getUuid: () => "u" + (++seq).toString(16).padStart(7, "0") + "-" + Math.random().toString(16).slice(2, 10) + "-" + Math.random().toString(16).slice(2, 10),
    computeDigest: (a, s) => weak(s), computeHmacSha256Signature: (v, k) => weak(k + "|" + v),
    base64EncodeWebSafe: (v) => b64(toBytes(v)).replace(/\+/g, "-").replace(/\//g, "_"),
    base64DecodeWebSafe: (s) => unb64(s.replace(/-/g, "+").replace(/_/g, "/")),
    base64Encode: (v) => b64(toBytes(v)), base64Decode: (s) => unb64(s),
    newBlob: (bytes, mime, name) => ({ bytes: toBytes(bytes), mime, name, getDataAsString: () => dec.decode(new Uint8Array(toBytes(bytes))), getBytes: () => toBytes(bytes), getContentType: () => mime }),
    formatDate: (d, tz, f) => { const p = (n) => String(n).padStart(2, "0"); const ymd = d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); return f.length > 10 ? ymd + " " + p(d.getHours()) + ":" + p(d.getMinutes()) : ymd; },
  };
  const files = {};
  window.__files = files;
  window.DriveApp = {
    getFolderById: (id) => ({ getName: () => "folder-" + id.slice(0, 4), createFile: (blob) => { const fid = "F" + (++seq); files[fid] = { blob, folder: id }; return { getId: () => fid }; } }),
    getFileById: (id) => { const f = files[id]; if (!f) throw new Error("no file"); let done = false; return { setTrashed: () => { delete files[id]; }, getName: () => f.blob.name, getBlob: () => f.blob, getParents: () => ({ hasNext: () => !done, next: () => { done = true; return { getId: () => f.folder }; } }) }; },
  };
  window.HtmlService = {};
  // google.script.run 흉내: 실제 Code.gs 의 api 를 부른다
  window.__calls = [];
  const runner = (ok, fail) => ({
    withSuccessHandler: (f) => runner(f, fail), withFailureHandler: (f) => runner(ok, f),
    api(...args) {
      const a = JSON.parse(JSON.stringify(args));
      window.__calls.push(a[0]);
      setTimeout(() => { let res; try { res = JSON.parse(JSON.stringify(api(...a))); } catch (e) { return fail(e); } ok(res); }, window.__delay || 20);
    },
  });
  window.__hist = [];
  window.google = { script: { run: runner(() => {}, () => {}), history: { replace: (s, p, h) => window.__hist.push(h) }, url: { getLocation: (cb) => setTimeout(() => cb({ hash: window.__startHash || "" }), 5) } } };
})();
