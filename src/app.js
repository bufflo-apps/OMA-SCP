"use strict";
/* OMA-SCP v1 frontend.
   SSH/FTP connection, bookmarks and parallel transfers brought from
   BuffloExplorer v29 (remotePanel + ftp_ssh.rs + bookmarks.rs) and
   packaged as a standalone two-pane app (WinSCP-style core).
   Nothing connects automatically: Connect / bookmark click / transfer
   buttons start everything. Delete and overwrite preview + confirm.
   Passwords live only in the 0600 bookmark file; never logged here. */

const THEMES = ["black", "dark-green", "navy", "dark-gray", "caramel",
  "light-gray", "slate", "beige-pink", "lavender", "clean-white"];
const CONCURRENCIES = [1, 2, 4, 8, 12, 16];

/* ---------- pure helpers (node-tested) ---------- */
function escapeHtml(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function remoteJoin(dir, name) {
  const d = String(dir || "").trim();
  if (!d || d === "~") return "~/" + name;
  if (d === "/") return "/" + name;
  return d.replace(/\/+$/, "") + "/" + name;
}
function remoteParent(path) {
  const raw = String(path || "").trim();
  if (raw === "/") return "/";
  const p = raw.replace(/\/+$/, "");
  if (!p || p === "~") return "~";
  const i = p.lastIndexOf("/");
  if (i < 0) return "~";
  if (i === 0) return "/";
  return p.slice(0, i);
}
function localParent(path) {
  const p = String(path || "").replace(/\/+$/, "");
  if (!p || p === "/") return "/";
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}
function baseName(path) {
  return String(path || "").replace(/\/+$/, "").split("/").pop() || "";
}
/* Names that would be overwritten at the destination. */
function findConflicts(names, existingNames) {
  const existing = new Set(existingNames);
  return names.filter((n) => existing.has(n));
}
/* Merge imported bookmarks, skipping same kind/host/port/user/path. */
function mergeBookmarks(existing, imported) {
  const key = (b) => [b.host || "", b.port || "", b.user || "", b.path || ""].join("|");
  const seen = new Set(existing.map(key));
  const added = [];
  for (const b of imported) {
    if (!b || !b.host || seen.has(key(b))) continue;
    seen.add(key(b));
    added.push(b);
  }
  return { merged: existing.concat(added), added };
}
function defaultPort(proto) { return proto === "ftp" ? 21 : 22; }
function defaultRemotePath(proto) { return proto === "ftp" ? "/" : "~"; }

if (typeof module !== "undefined" && module.exports) {
  module.exports = { THEMES, CONCURRENCIES, escapeHtml, remoteJoin, remoteParent,
    localParent, baseName, findConflicts, mergeBookmarks, defaultPort, defaultRemotePath };
}

/* ---------- i18n ---------- */
const STR = {
  en: {
    menuFile: "File", menuEdit: "Edit", menuTools: "Tools", menuHelp: "Help",
    theme: "Theme", connect: "Connect", test: "Test", disconnect: "Disconnect",
    bmSave: "★ Save bookmark", conc: "Parallel", bookmarks: "★ Bookmarks",
    bmImport: "Import from BuffloExplorer", local: "My folder", remote: "Remote",
    go: "Go", filterPh: "Filter…", hidden: "Hidden", mkdir: "New folder",
    del: "Delete", name: "Name", size: "Size", modified: "Modified",
    upload: "Upload →", download: "← Download", cancel: "Cancel",
    hostPh: "Host (192.168.0.10)", userPh: "User", pwPh: "Password (saved in bookmark)",
    notConnected: "Not connected. Fill in the server above and press Connect — nothing connects automatically.",
    noBookmarks: "No bookmarks yet. Connect once, then ★ Save bookmark.",
    items: (n, s) => `${n} items · ${s} selected`,
    connectedTo: (h) => `Connected: ${h}`,
    connecting: "Connecting…", listing: "Loading list…",
    needHost: "Enter the host first.", needConnect: "Connect first.",
    selectLocal: "Select files in My folder first.",
    selectRemote: "Select files in Remote first.",
    overwriteTitle: "Overwrite?",
    overwriteBody: (list) => `These already exist at the destination and will be overwritten:<ul>${list}</ul>`,
    overwriteBtn: "Overwrite", cancelBtn: "Cancel", okBtn: "OK",
    deleteLocalTitle: "Move to trash?",
    deleteLocalBody: (list) => `These move to the trash (not permanently deleted):<ul>${list}</ul>`,
    deleteRemoteTitle: "Delete on server?",
    deleteRemoteBody: (list) => `These are deleted on the server. There is no remote trash:<ul>${list}</ul>`,
    deleteBtn: "Delete", trashBtn: "Move to trash",
    mkdirTitle: "New folder", mkdirPh: "Folder name", createBtn: "Create",
    bmSaved: (n) => `Bookmark saved: ${n} (password saved in the bookmark file)`,
    bmDeleted: (n) => `Bookmark deleted: ${n}`,
    bmDeleteTitle: "Delete bookmark?",
    bmEditing: (n) => `Editing bookmark: ${n} — change it and press ★ Save bookmark.`,
    importTitle: "Import Explorer bookmarks?",
    importBody: (list) => `These SSH/FTP bookmarks will be copied from BuffloExplorer (passwords included, into this app's bookmark file):<ul>${list}</ul>`,
    importBtn: "Import", importNone: "No new Explorer bookmarks to import.",
    importDone: (n) => `Imported ${n} bookmark(s).`,
    uploading: (n, c) => `Uploading ${n} item(s), ${c} at a time…`,
    downloading: (n, c) => `Downloading ${n} item(s), ${c} at a time…`,
    progress: (d, t, name) => `${d} / ${t} — ${name}`,
    disconnected: "Disconnected.",
    about: "OMA-SCP v1 — FTP / SSH (SFTP/SCP) file transfer.\nSSH/FTP code brought from BuffloExplorer and packaged separately.\nNothing connects automatically. Delete and overwrite ask first.\nPasswords are saved only in the bookmark file (0600).",
    shortcuts: "Double-click folder: open · Double-click file: transfer\nCtrl/Shift+click: multi-select · F5: refresh both panes",
    quit: "Quit", selectAllLocal: "Select all (My folder)", selectAllRemote: "Select all (Remote)",
    clearSel: "Clear selection", refresh: "Refresh both panes",
    language: "한국어", aboutMenu: "About", shortcutsMenu: "Shortcuts",
    themeMenu: "Theme", hiddenMenu: "Show hidden files",
  },
  ko: {
    menuFile: "파일", menuEdit: "편집", menuTools: "도구", menuHelp: "도움말",
    theme: "테마", connect: "접속", test: "접속 테스트", disconnect: "접속 끊기",
    bmSave: "★ 북마크 저장", conc: "동시 전송", bookmarks: "★ 북마크",
    bmImport: "BuffloExplorer에서 가져오기", local: "내 폴더", remote: "원격",
    go: "이동", filterPh: "거르기…", hidden: "숨김 파일", mkdir: "새 폴더",
    del: "삭제", name: "이름", size: "크기", modified: "수정한 날짜",
    upload: "올리기 →", download: "← 내리기", cancel: "취소",
    hostPh: "주소 (192.168.0.10)", userPh: "계정", pwPh: "비밀번호 (북마크에 저장)",
    notConnected: "아직 접속 안 했어요. 위에 서버를 넣고 접속 버튼을 누르세요. 자동으로 접속하지 않아요.",
    noBookmarks: "북마크가 없어요. 한 번 접속한 뒤 ★ 북마크 저장을 누르세요.",
    items: (n, s) => `${n}개 · ${s}개 선택`,
    connectedTo: (h) => `접속됨: ${h}`,
    connecting: "접속 중…", listing: "목록 가져오는 중…",
    needHost: "주소를 먼저 입력하세요.", needConnect: "먼저 접속하세요.",
    selectLocal: "내 폴더에서 파일을 먼저 고르세요.",
    selectRemote: "원격에서 파일을 먼저 고르세요.",
    overwriteTitle: "덮어쓸까요?",
    overwriteBody: (list) => `받는 쪽에 이미 있어 덮어쓰게 돼요:<ul>${list}</ul>`,
    overwriteBtn: "덮어쓰기", cancelBtn: "취소", okBtn: "확인",
    deleteLocalTitle: "휴지통으로 보낼까요?",
    deleteLocalBody: (list) => `휴지통으로 옮겨요 (바로 지우지 않아요):<ul>${list}</ul>`,
    deleteRemoteTitle: "서버에서 삭제할까요?",
    deleteRemoteBody: (list) => `서버에서 바로 삭제돼요. 원격 휴지통은 없어요:<ul>${list}</ul>`,
    deleteBtn: "삭제", trashBtn: "휴지통으로",
    mkdirTitle: "새 폴더", mkdirPh: "폴더 이름", createBtn: "만들기",
    bmSaved: (n) => `북마크 저장했어요: ${n} (비밀번호도 북마크 파일에 저장했어요)`,
    bmDeleted: (n) => `북마크 삭제했어요: ${n}`,
    bmDeleteTitle: "북마크를 삭제할까요?",
    bmEditing: (n) => `북마크 수정 중: ${n} — 고치고 ★ 북마크 저장을 누르세요.`,
    importTitle: "Explorer 북마크를 가져올까요?",
    importBody: (list) => `BuffloExplorer의 SSH/FTP 북마크를 복사해요 (비밀번호 포함, 이 앱 북마크 파일로):<ul>${list}</ul>`,
    importBtn: "가져오기", importNone: "가져올 새 Explorer 북마크가 없어요.",
    importDone: (n) => `북마크 ${n}개를 가져왔어요.`,
    uploading: (n, c) => `${n}개 올리는 중 (동시 ${c}개)…`,
    downloading: (n, c) => `${n}개 내리는 중 (동시 ${c}개)…`,
    progress: (d, t, name) => `${d} / ${t} — ${name}`,
    disconnected: "접속을 끊었어요.",
    about: "OMA-SCP v1 — FTP / SSH(SFTP/SCP) 파일 전송.\nExplorer에 만들어 둔 SSH/FTP 코드를 가져와 별도로 포장했어요.\n자동 접속은 없어요. 삭제·덮어쓰기는 먼저 물어봐요.\n비밀번호는 북마크 파일(0600)에만 저장해요.",
    shortcuts: "폴더 더블클릭: 열기 · 파일 더블클릭: 전송\nCtrl/Shift+클릭: 여러 개 선택 · F5: 양쪽 새로고침",
    quit: "종료", selectAllLocal: "전부 선택 (내 폴더)", selectAllRemote: "전부 선택 (원격)",
    clearSel: "선택 해제", refresh: "양쪽 새로고침",
    language: "English", aboutMenu: "정보", shortcutsMenu: "단축키",
    themeMenu: "테마", hiddenMenu: "숨김 파일 보기",
  },
};

/* ---------- app (browser only) ---------- */
if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args || {});
  let settings = { theme: "caramel", lang: "en", localPath: "", showHidden: false,
    concurrency: 8, proto: "ssh" };
  let localItems = [], remoteItems = [];
  let localSel = new Set(), remoteSel = new Set();
  let localAnchor = -1, remoteAnchor = -1;
  let connected = false, bmEdit = null; // {kind, index}
  let bookmarks = { ssh: [], ftp: [] };
  let currentJob = null;

  const t = (k, ...a) => {
    const v = (STR[settings.lang] || STR.en)[k] ?? STR.en[k] ?? k;
    return typeof v === "function" ? v(...a) : v;
  };
  function log(msg) {
    const el = $("log");
    const lines = (el.textContent + String(msg) + "\n").split("\n").slice(-120);
    el.textContent = lines.join("\n");
    el.scrollTop = el.scrollHeight;
  }
  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg; el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }
  function saveSettings() { invoke("save_settings", { settings }).catch(() => {}); }

  /* modal: buttons = [{label, primary, danger, value}], resolves value (null = dismiss) */
  function modal(title, bodyHtml, buttons, inputPh) {
    return new Promise((resolve) => {
      $("modal-title").textContent = title;
      $("modal-body").innerHTML = bodyHtml +
        (inputPh ? `<input id="modal-input" placeholder="${escapeHtml(inputPh)}">` : "");
      const btns = $("modal-btns"); btns.innerHTML = "";
      const done = (v) => { $("modal").classList.add("hidden"); resolve(v); };
      for (const b of buttons) {
        const btn = document.createElement("button");
        btn.textContent = b.label;
        if (b.primary) btn.className = "primary";
        if (b.danger) btn.className = "danger";
        btn.onclick = () => done(inputPh && b.value !== null
          ? $("modal-input").value.trim() : b.value);
        btns.appendChild(btn);
      }
      $("modal").classList.remove("hidden");
      const input = $("modal-input");
      if (input) { input.focus(); input.onkeydown = (e) => {
        if (e.key === "Enter") btns.querySelector(".primary")?.click();
        if (e.key === "Escape") done(null);
      }; }
      $("modal").onclick = (e) => { if (e.target === $("modal")) done(null); };
    });
  }
  const confirmModal = (title, body, okLabel, danger) =>
    modal(title, body, [{ label: t("cancelBtn"), value: null },
      { label: okLabel, value: true, primary: !danger, danger }])
      .then((v) => v === true);
  const listHtml = (names) =>
    names.map((n) => `<li>${escapeHtml(n)}</li>`).join("");

  /* ---------- connection form ---------- */
  const proto = () => $("proto").value;
  const conn = () => ({ host: $("host").value.trim(),
    port: +$("port").value || defaultPort(proto()),
    user: $("user").value.trim(), password: $("password").value });
  function onProtoChange() {
    settings.proto = proto(); saveSettings();
    if (!$("port").dataset.touched) $("port").value = defaultPort(proto());
    if (!connected) $("remote-path").value = defaultRemotePath(proto());
    $("test-btn").disabled = proto() !== "ssh";
    renderBookmarks();
  }

  /* ---------- bookmarks ---------- */
  async function loadBookmarks() {
    for (const kind of ["ssh", "ftp"]) {
      try { bookmarks[kind] = await invoke("conn_bookmarks_load", { kind }) || []; }
      catch (e) { bookmarks[kind] = []; }
    }
    renderBookmarks();
  }
  function renderBookmarks() {
    const list = $("bm-list"); list.innerHTML = "";
    let any = false;
    for (const kind of ["ssh", "ftp"]) {
      bookmarks[kind].forEach((b, i) => {
        any = true;
        const chip = document.createElement("span"); chip.className = "bm-chip";
        const label = `${kind === "ssh" ? "🔑" : "📡"} ${b.name || b.host}`;
        chip.innerHTML =
          `<button class="bm-go" title="${escapeHtml((b.user ? b.user + "@" : "") + b.host + ":" + (b.port || defaultPort(kind)) + " " + (b.path || ""))}">${escapeHtml(label)}</button>` +
          `<button class="bm-edit" title="Edit">✎</button>` +
          `<button class="bm-del" title="Delete">✕</button>`;
        chip.querySelector(".bm-go").onclick = () => { fillBookmark(kind, b); connect(); };
        chip.querySelector(".bm-edit").onclick = () => {
          fillBookmark(kind, b); bmEdit = { kind, index: i };
          log(t("bmEditing", b.name || b.host));
        };
        chip.querySelector(".bm-del").onclick = async () => {
          if (!await confirmModal(t("bmDeleteTitle"),
            `<p>${escapeHtml(b.name || b.host)}</p>`, t("deleteBtn"), true)) return;
          bookmarks[kind].splice(i, 1); bmEdit = null;
          try {
            await invoke("conn_bookmarks_save", { kind, items: bookmarks[kind] });
            log(t("bmDeleted", b.name || b.host)); renderBookmarks();
          } catch (e) { log(e); }
        };
        list.appendChild(chip);
      });
    }
    if (!any) list.innerHTML = `<span class="bm-empty">${escapeHtml(t("noBookmarks"))}</span>`;
  }
  function fillBookmark(kind, b) {
    $("proto").value = kind;
    $("host").value = b.host || "";
    $("port").value = b.port || defaultPort(kind);
    $("port").dataset.touched = "1";
    $("user").value = b.user || "";
    $("password").value = b.password || "";
    $("remote-path").value = b.path || defaultRemotePath(kind);
    onProtoChange();
  }
  async function saveBookmark() {
    const c = conn();
    if (!c.host) { log(t("needHost")); toast(t("needHost")); return; }
    const kind = proto();
    const bm = { name: c.host, host: c.host, port: c.port, user: c.user,
      path: $("remote-path").value.trim() || defaultRemotePath(kind),
      password: c.password };
    if (bmEdit && bmEdit.kind === kind && bmEdit.index < bookmarks[kind].length) {
      bm.name = bookmarks[kind][bmEdit.index].name || bm.name;
      bookmarks[kind][bmEdit.index] = bm;
    } else {
      bookmarks[kind].push(bm);
    }
    bmEdit = null;
    try {
      await invoke("conn_bookmarks_save", { kind, items: bookmarks[kind] });
      log(t("bmSaved", bm.name)); renderBookmarks();
    } catch (e) { log(e); }
  }
  async function importExplorerBookmarks() {
    const plan = [];
    for (const kind of ["ssh", "ftp"]) {
      let imported = [];
      try { imported = await invoke("explorer_bookmarks_load", { kind }) || []; }
      catch (e) { log(e); }
      const { merged, added } = mergeBookmarks(bookmarks[kind], imported);
      if (added.length) plan.push({ kind, merged, added });
    }
    const total = plan.reduce((n, p) => n + p.added.length, 0);
    if (!total) { log(t("importNone")); toast(t("importNone")); return; }
    const names = plan.flatMap((p) => p.added.map((b) =>
      `${p.kind.toUpperCase()} · ${b.name || b.host} (${b.user ? b.user + "@" : ""}${b.host}:${b.port || defaultPort(p.kind)})`));
    if (!await confirmModal(t("importTitle"), t("importBody", listHtml(names)), t("importBtn"))) return;
    for (const p of plan) {
      bookmarks[p.kind] = p.merged;
      await invoke("conn_bookmarks_save", { kind: p.kind, items: p.merged });
    }
    log(t("importDone", total)); renderBookmarks();
  }

  /* ---------- panes ---------- */
  function rowHtml(item, sel) {
    const icon = item.is_dir ? "📁" : "📄";
    return `<input type="checkbox" ${sel ? "checked" : ""} tabindex="-1">` +
      `<span class="fname">${icon} ${escapeHtml(item.name)}</span>` +
      `<span class="fsize">${escapeHtml(item.size || "")}</span>` +
      `<span class="fdate">${escapeHtml(item.modified || "")}</span>`;
  }
  function renderPane(which) {
    const isLocal = which === "local";
    const items = isLocal ? localItems : remoteItems;
    const sel = isLocal ? localSel : remoteSel;
    const filter = ($(which + "-filter").value || "").toLowerCase();
    const el = $(which + "-list"); el.innerHTML = "";
    if (!isLocal && !connected) {
      el.innerHTML = `<div class="empty-note">${escapeHtml(t("notConnected"))}</div>`;
    }
    items.forEach((item, i) => {
      if (filter && !item.name.toLowerCase().includes(filter)) return;
      const row = document.createElement("div");
      row.className = "file-row" + (sel.has(item.name) ? " sel" : "");
      row.innerHTML = rowHtml(item, sel.has(item.name));
      row.onclick = (e) => selectRow(which, i, e);
      row.ondblclick = () => openItem(which, item);
      el.appendChild(row);
    });
    $(which + "-status").textContent = t("items", items.length, sel.size);
  }
  function selectRow(which, i, e) {
    const items = which === "local" ? localItems : remoteItems;
    const sel = which === "local" ? localSel : remoteSel;
    let anchor = which === "local" ? localAnchor : remoteAnchor;
    if (e.shiftKey && anchor >= 0) {
      const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)];
      if (!e.ctrlKey && !e.metaKey) sel.clear();
      for (let k = a; k <= b; k++) sel.add(items[k].name);
    } else if (e.ctrlKey || e.metaKey || e.target.type === "checkbox") {
      sel.has(items[i].name) ? sel.delete(items[i].name) : sel.add(items[i].name);
      anchor = i;
    } else {
      sel.clear(); sel.add(items[i].name); anchor = i;
    }
    if (which === "local") localAnchor = anchor; else remoteAnchor = anchor;
    renderPane(which);
  }
  function openItem(which, item) {
    if (item.is_dir) {
      if (which === "local") { $("local-path").value = item.path; refreshLocal(); }
      else {
        $("remote-path").value = remoteJoin($("remote-path").value, item.name);
        refreshRemote();
      }
    } else if (which === "local") {
      localSel = new Set([item.name]); renderPane("local"); upload();
    } else {
      remoteSel = new Set([item.name]); renderPane("remote"); download();
    }
  }

  async function refreshLocal() {
    const path = $("local-path").value.trim() || "~";
    try {
      localItems = await invoke("local_list", { path, showHidden: settings.showHidden });
      localSel.clear(); localAnchor = -1;
      settings.localPath = path; saveSettings();
      renderPane("local");
    } catch (e) { log(e); }
  }
  async function refreshRemote() {
    if (!connected) { renderPane("remote"); return; }
    log(t("listing"));
    try {
      remoteItems = await invoke(proto() + "_list",
        { ...conn(), path: $("remote-path").value.trim() || defaultRemotePath(proto()) });
      remoteSel.clear(); remoteAnchor = -1;
      renderPane("remote");
      log(`${$("remote-path").value} — ${remoteItems.length}`);
    } catch (e) { log(e); }
  }

  async function connect() {
    const c = conn();
    if (!c.host) { log(t("needHost")); toast(t("needHost")); return; }
    log(t("connecting"));
    try {
      remoteItems = await invoke(proto() + "_list",
        { ...c, path: $("remote-path").value.trim() || defaultRemotePath(proto()) });
      connected = true; remoteSel.clear();
      $("remote-state").textContent = t("connectedTo",
        `${c.user ? c.user + "@" : ""}${c.host}:${c.port} (${proto().toUpperCase()})`);
      renderPane("remote");
      log(t("connectedTo", c.host) + ` — ${remoteItems.length}`);
    } catch (e) { connected = false; log(e); renderPane("remote"); }
  }
  function disconnect() {
    connected = false; remoteItems = []; remoteSel.clear();
    $("remote-state").textContent = "";
    renderPane("remote"); log(t("disconnected"));
  }

  /* ---------- transfers (progress job + cancel, Explorer v27) ---------- */
  function setProgress(done, total, name) {
    $("progress-wrap").classList.remove("hidden");
    $("progress-fill").style.width = total ? `${Math.round(done / total * 100)}%` : "0";
    $("progress-text").textContent = t("progress", done, total, name || "");
  }
  async function runJob(cmd, args, label) {
    const jobId = "job-" + Date.now();
    currentJob = jobId;
    setProgress(0, args.remotePaths?.length || args.localPaths?.length || 0, "");
    log(label);
    try {
      const result = await invoke(cmd, { ...args, jobId });
      log(result);
    } catch (e) { log(e); }
    currentJob = null;
    setTimeout(() => $("progress-wrap").classList.add("hidden"), 600);
  }
  async function upload() {
    if (!connected) { log(t("needConnect")); toast(t("needConnect")); return; }
    const chosen = localItems.filter((i) => localSel.has(i.name));
    if (!chosen.length) { log(t("selectLocal")); toast(t("selectLocal")); return; }
    const conflicts = findConflicts(chosen.map((i) => i.name), remoteItems.map((i) => i.name));
    if (conflicts.length && !await confirmModal(t("overwriteTitle"),
      t("overwriteBody", listHtml(conflicts)), t("overwriteBtn"), true)) return;
    const c = +$("conc").value || 8;
    await runJob(proto() + "_upload_many_job",
      { ...conn(), localPaths: chosen.map((i) => i.path),
        dest: $("remote-path").value.trim() || defaultRemotePath(proto()), concurrency: c },
      t("uploading", chosen.length, c));
    refreshRemote();
  }
  async function download() {
    if (!connected) { log(t("needConnect")); toast(t("needConnect")); return; }
    const chosen = remoteItems.filter((i) => remoteSel.has(i.name));
    if (!chosen.length) { log(t("selectRemote")); toast(t("selectRemote")); return; }
    const conflicts = findConflicts(chosen.map((i) => i.name), localItems.map((i) => i.name));
    if (conflicts.length && !await confirmModal(t("overwriteTitle"),
      t("overwriteBody", listHtml(conflicts)), t("overwriteBtn"), true)) return;
    const c = +$("conc").value || 8;
    const dir = $("remote-path").value.trim() || defaultRemotePath(proto());
    await runJob(proto() + "_download_many_job",
      { ...conn(), remotePaths: chosen.map((i) => remoteJoin(dir, i.name)),
        dest: $("local-path").value.trim() || "~", concurrency: c },
      t("downloading", chosen.length, c));
    refreshLocal();
  }

  /* ---------- delete / mkdir (preview + confirm) ---------- */
  async function deleteLocal() {
    const chosen = localItems.filter((i) => localSel.has(i.name));
    if (!chosen.length) { log(t("selectLocal")); return; }
    if (!await confirmModal(t("deleteLocalTitle"),
      t("deleteLocalBody", listHtml(chosen.map((i) => i.name))), t("trashBtn"), true)) return;
    try {
      await invoke("local_trash", { paths: chosen.map((i) => i.path) });
      log(`${chosen.length} → trash`);
      refreshLocal();
    } catch (e) { log(e); }
  }
  async function deleteRemote() {
    if (!connected) { log(t("needConnect")); return; }
    const chosen = remoteItems.filter((i) => remoteSel.has(i.name));
    if (!chosen.length) { log(t("selectRemote")); return; }
    if (!await confirmModal(t("deleteRemoteTitle"),
      t("deleteRemoteBody", listHtml(chosen.map((i) => i.name))), t("deleteBtn"), true)) return;
    const dir = $("remote-path").value.trim() || defaultRemotePath(proto());
    try {
      const msg = proto() === "ssh"
        ? await invoke("ssh_delete", { ...conn(),
            paths: chosen.map((i) => remoteJoin(dir, i.name)) })
        : await invoke("ftp_delete", { ...conn(),
            items: chosen.map((i) => ({ path: remoteJoin(dir, i.name), isDir: i.is_dir })) });
      log(msg); refreshRemote();
    } catch (e) { log(e); }
  }
  async function mkdir(which) {
    const name = await modal(t("mkdirTitle"), "", [
      { label: t("cancelBtn"), value: null },
      { label: t("createBtn"), value: true, primary: true }], t("mkdirPh"));
    if (!name) return;
    try {
      if (which === "local") {
        log(await invoke("local_mkdir",
          { parent: $("local-path").value.trim() || "~", name }));
        refreshLocal();
      } else {
        if (!connected) { log(t("needConnect")); return; }
        const dir = $("remote-path").value.trim() || defaultRemotePath(proto());
        log(await invoke(proto() + "_mkdir",
          { ...conn(), path: remoteJoin(dir, name) }));
        refreshRemote();
      }
    } catch (e) { log(e); }
  }

  /* ---------- menus / language / theme ---------- */
  function applyLang() {
    document.documentElement.lang = settings.lang;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      el.placeholder = t(el.dataset.i18nPh);
    });
    $("lang-btn").textContent = t("language");
    renderBookmarks(); renderPane("local"); renderPane("remote");
  }
  function menuItems(name) {
    if (name === "file") return [
      [t("connect"), connect], [t("disconnect"), disconnect], null,
      [t("bmSave"), saveBookmark], [t("bmImport"), importExplorerBookmarks], null,
      [t("quit"), () => window.__TAURI__.window.getCurrentWindow().close()],
    ];
    if (name === "edit") return [
      [t("selectAllLocal"), () => { localSel = new Set(localItems.map((i) => i.name)); renderPane("local"); }],
      [t("selectAllRemote"), () => { remoteSel = new Set(remoteItems.map((i) => i.name)); renderPane("remote"); }],
      [t("clearSel"), () => { localSel.clear(); remoteSel.clear(); renderPane("local"); renderPane("remote"); }],
    ];
    if (name === "tools") return [
      [t("refresh") + "  (F5)", () => { refreshLocal(); refreshRemote(); }],
      [(settings.showHidden ? "✓ " : "") + t("hiddenMenu"), () => {
        settings.showHidden = !settings.showHidden;
        $("show-hidden").checked = settings.showHidden; saveSettings(); refreshLocal();
      }], null,
      ...THEMES.map((th) => [(settings.theme === th ? "✓ " : "　") + t("themeMenu") + ": " + th,
        () => { settings.theme = th; $("theme-sel").value = th;
          document.documentElement.dataset.theme = th; saveSettings(); }]),
    ];
    return [
      [t("aboutMenu"), () => modal(t("aboutMenu"),
        `<p>${escapeHtml(t("about")).replace(/\n/g, "<br>")}</p>`,
        [{ label: t("okBtn"), value: true, primary: true }])],
      [t("shortcutsMenu"), () => modal(t("shortcutsMenu"),
        `<p>${escapeHtml(t("shortcuts")).replace(/\n/g, "<br>")}</p>`,
        [{ label: t("okBtn"), value: true, primary: true }])],
    ];
  }
  document.querySelectorAll(".menu").forEach((menu) => {
    const btn = menu.querySelector(".menu-btn");
    const pop = menu.querySelector(".menu-pop");
    btn.onclick = (e) => {
      e.stopPropagation();
      const wasHidden = pop.classList.contains("hidden");
      document.querySelectorAll(".menu-pop").forEach((p) => p.classList.add("hidden"));
      if (!wasHidden) return;
      pop.innerHTML = "";
      for (const item of menuItems(menu.dataset.menu)) {
        if (!item) { const s = document.createElement("div"); s.className = "sep"; pop.appendChild(s); continue; }
        const b = document.createElement("button");
        b.textContent = item[0];
        b.onclick = () => { pop.classList.add("hidden"); item[1](); };
        pop.appendChild(b);
      }
      pop.classList.remove("hidden");
    };
  });
  document.addEventListener("click", () =>
    document.querySelectorAll(".menu-pop").forEach((p) => p.classList.add("hidden")));

  /* ---------- wiring ---------- */
  async function init() {
    try { settings = { ...settings, ...(await invoke("load_settings")) }; } catch (e) {}
    if (!THEMES.includes(settings.theme)) settings.theme = "caramel";
    if (!["en", "ko"].includes(settings.lang)) settings.lang = "en";
    document.documentElement.dataset.theme = settings.theme;
    const themeSel = $("theme-sel");
    themeSel.innerHTML = THEMES.map((th) => `<option>${th}</option>`).join("");
    themeSel.value = settings.theme;
    themeSel.onchange = () => {
      settings.theme = themeSel.value;
      document.documentElement.dataset.theme = settings.theme; saveSettings();
    };
    $("lang-btn").onclick = () => {
      settings.lang = settings.lang === "en" ? "ko" : "en";
      saveSettings(); applyLang();
    };
    const conc = $("conc");
    conc.innerHTML = CONCURRENCIES.map((n) =>
      `<option value="${n}"${n === settings.concurrency ? " selected" : ""}>${n}</option>`).join("");
    conc.onchange = () => { settings.concurrency = +conc.value; saveSettings(); };

    $("proto").value = settings.proto === "ftp" ? "ftp" : "ssh";
    $("proto").onchange = onProtoChange;
    $("port").oninput = () => { $("port").dataset.touched = "1"; };
    $("connect-btn").onclick = connect;
    $("disconnect-btn").onclick = disconnect;
    $("test-btn").onclick = async () => {
      if (!conn().host) { log(t("needHost")); return; }
      log(t("connecting"));
      try { log(await invoke("ssh_test", conn())); } catch (e) { log(e); }
    };
    $("bm-save-btn").onclick = saveBookmark;
    $("bm-import-btn").onclick = importExplorerBookmarks;
    $("upload-btn").onclick = upload;
    $("download-btn").onclick = download;
    $("cancel-btn").onclick = () => {
      if (currentJob) invoke("remote_job_cancel", { jobId: currentJob }).catch(() => {});
    };
    $("local-refresh").onclick = refreshLocal;
    $("remote-refresh").onclick = refreshRemote;
    $("local-go").onclick = refreshLocal;
    $("remote-go").onclick = () => connected ? refreshRemote() : connect();
    $("local-path").onkeydown = (e) => { if (e.key === "Enter") refreshLocal(); };
    $("remote-path").onkeydown = (e) => { if (e.key === "Enter") connected ? refreshRemote() : connect(); };
    $("host").onkeydown = (e) => { if (e.key === "Enter") connect(); };
    $("local-home").onclick = async () => {
      $("local-path").value = await invoke("home"); refreshLocal();
    };
    $("local-up").onclick = () => {
      $("local-path").value = localParent($("local-path").value.trim() || "/");
      refreshLocal();
    };
    $("remote-home").onclick = () => {
      $("remote-path").value = defaultRemotePath(proto()); refreshRemote();
    };
    $("remote-up").onclick = () => {
      $("remote-path").value = remoteParent($("remote-path").value);
      refreshRemote();
    };
    $("local-filter").oninput = () => renderPane("local");
    $("remote-filter").oninput = () => renderPane("remote");
    $("show-hidden").checked = !!settings.showHidden;
    $("show-hidden").onchange = () => {
      settings.showHidden = $("show-hidden").checked; saveSettings(); refreshLocal();
    };
    $("local-delete").onclick = deleteLocal;
    $("remote-delete").onclick = deleteRemote;
    $("local-mkdir").onclick = () => mkdir("local");
    $("remote-mkdir").onclick = () => mkdir("remote");
    document.addEventListener("keydown", (e) => {
      if (e.key === "F5") { e.preventDefault(); refreshLocal(); refreshRemote(); }
    });

    if (window.__TAURI__?.event?.listen) {
      window.__TAURI__.event.listen("job-progress", (ev) => {
        const p = ev.payload || {};
        if (p.jobId === currentJob) setProgress(p.done, p.total, p.name);
      });
    }

    $("local-path").value = settings.localPath || await invoke("home").catch(() => "~");
    onProtoChange();
    applyLang();
    await loadBookmarks();
    await refreshLocal();      // local listing only; no auto-connect
    renderPane("remote");
    updateMemory(); setInterval(updateMemory, 15000);
  }
  async function updateMemory() {
    if (document.hidden) return;
    try {
      const mb = await invoke("memory_usage");
      $("version").textContent = `omascp-v2 · v0.2.0 · ${mb}MB`;
    } catch (e) {}
  }
  init();
}
