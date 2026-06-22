import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, collection, doc, onSnapshot,
  setDoc, updateDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ===== カテゴリ定義 =====
const CATEGORIES = [
  { id: "toilet",  label: "トイレ・バス", emoji: "🚽" },
  { id: "kitchen", label: "キッチン",     emoji: "🍳" },
  { id: "laundry", label: "洗濯",         emoji: "🧺" },
  { id: "clean",   label: "掃除",         emoji: "🧹" },
  { id: "body",    label: "ヘルス・美容", emoji: "🧴" },
  { id: "food",    label: "食品・飲料",   emoji: "🍞" },
  { id: "other",   label: "その他",       emoji: "📦" },
];
const catOf = (id) => CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

// ===== 既定の Firebase 設定 =====
// ユーザーの既存プロジェクト(fruit-parfait-game)を流用。
// ウェブ設定は秘密情報ではなく、クライアント埋め込み前提（セキュリティはFirestoreルールで担保）。
const DEFAULT_CONFIG = {
  apiKey: "AIzaSyD7tRAnkuISCWxnS9kgJnyZnWYLxRJ_fWk",
  authDomain: "fruit-parfait-game.firebaseapp.com",
  projectId: "fruit-parfait-game",
  storageBucket: "fruit-parfait-game.firebasestorage.app",
  messagingSenderId: "199124687340",
  appId: "1:199124687340:web:b9c7ebabad5b8306c788c9"
};

// ===== 状態 =====
const LS_CFG = "nokoris.cfg";
const LS_ROOM = "nokoris.room";
let app = null, db = null, room = null;
let unsub = null;
let items = [];          // {id, name, cat, qty, unit, threshold, note}
let activeCat = "all";
let editingId = null;

// ===== DOM ヘルパ =====
const $ = (id) => document.getElementById(id);
const show = (el) => el.classList.remove("hidden");
const hide = (el) => el.classList.add("hidden");

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  show(t);
  clearTimeout(t._tm);
  t._tm = setTimeout(() => hide(t), 1800);
}

// ===== 起動 =====
init();

function init() {
  const cfg = localStorage.getItem(LS_CFG);
  const savedRoom = localStorage.getItem(LS_ROOM);
  bindGlobalUI();

  // 設定は「保存済み > 既定(DEFAULT_CONFIG)」の順で採用
  const effectiveCfg = cfg ? safeJson(cfg) : DEFAULT_CONFIG;

  if (effectiveCfg && savedRoom) {
    try {
      connectFirebase(effectiveCfg);
      startRoom(savedRoom);
      return;
    } catch (e) {
      console.error(e);
    }
  }

  // ルーム未設定 → あいことば入力へ。既定設定があるのでFirebaseは先に接続しておく
  try {
    if (effectiveCfg) connectFirebase(effectiveCfg);
    showSetupStep2();
  } catch (e) {
    console.error(e);
  }
  show($("setup"));
}

function safeJson(s) {
  try { return JSON.parse(s); } catch (_) { return null; }
}

// ===== Firebase 接続 =====
function connectFirebase(cfgObj) {
  if (app) { try { deleteApp(app); } catch (_) {} }
  app = initializeApp(cfgObj, "nokoris-" + Date.now());
  db = getFirestore(app);
}

function startRoom(roomCode) {
  room = roomCode;
  hide($("setup"));
  show($("app"));
  $("curRoom").textContent = roomCode;
  buildCatFilters();
  buildCatSelect();
  subscribe();
}

function subscribe() {
  if (unsub) unsub();
  const col = collection(db, "rooms", room, "items");
  $("syncBadge").className = "sync-badge";
  unsub = onSnapshot(col,
    (snap) => {
      items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      $("syncBadge").className = "sync-badge ok";
      render();
    },
    (err) => {
      console.error(err);
      $("syncBadge").className = "sync-badge err";
      toast("同期エラー: " + err.code);
    }
  );
}

// ===== セットアップ UI =====
function showSetupStep2() {
  hide($("setupStep1"));
  show($("setupStep2"));
}

function bindGlobalUI() {
  // --- ガイド ---
  $("showGuide").onclick = (e) => { e.preventDefault(); show($("guide")); };
  $("closeGuide").onclick = () => hide($("guide"));

  // --- 既定/手動 Firebase の切替 ---
  $("useOwnFb").onclick = (e) => { e.preventDefault(); hide($("setupStep2")); show($("setupStep1")); };
  $("backToRoom").onclick = (e) => { e.preventDefault(); showSetupStep2(); };

  // --- 設定保存 ---
  $("saveCfg").onclick = () => {
    const raw = $("cfgInput").value.trim();
    const errEl = $("cfgError");
    hide(errEl);
    let cfgObj;
    try {
      cfgObj = parseConfig(raw);
    } catch (e) {
      errEl.textContent = "設定を読み取れませんでした。{ } の中身ごとコピーして貼り付けてね。";
      show(errEl);
      return;
    }
    if (!cfgObj.projectId || !cfgObj.apiKey) {
      errEl.textContent = "apiKey か projectId が見つかりません。コピー範囲を確認してね。";
      show(errEl);
      return;
    }
    try {
      connectFirebase(cfgObj);
      localStorage.setItem(LS_CFG, JSON.stringify(cfgObj));
      showSetupStep2();
    } catch (e) {
      errEl.textContent = "接続に失敗しました: " + e.message;
      show(errEl);
    }
  };

  // --- ルーム保存 ---
  $("saveRoom").onclick = () => {
    const code = normalizeRoom($("roomInput").value);
    const errEl = $("roomError");
    if (!code) {
      errEl.textContent = "あいことばを入力してね（英数字とハイフン）。";
      show(errEl);
      return;
    }
    hide(errEl);
    localStorage.setItem(LS_ROOM, code);
    startRoom(code);
    toast("ようこそ！🎉");
  };
  $("roomInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("saveRoom").click(); });

  // --- タブ ---
  document.querySelectorAll(".tab").forEach(tab => {
    tab.onclick = () => switchTab(tab.dataset.tab);
  });

  // --- FAB ---
  $("fab").onclick = () => openItemModal(null);

  // --- アイテムモーダル ---
  $("cancelItem").onclick = () => hide($("itemModal"));
  $("saveItem").onclick = saveItem;
  $("deleteItem").onclick = removeItem;

  // --- 設定モーダル ---
  $("openSettings").onclick = () => show($("settingsModal"));
  $("closeSettings").onclick = () => hide($("settingsModal"));
  $("switchRoom").onclick = () => {
    const code = normalizeRoom(prompt("切り替えたいルームのあいことばを入力:", room) || "");
    if (code && code !== room) {
      localStorage.setItem(LS_ROOM, code);
      hide($("settingsModal"));
      startRoom(code);
      toast("ルームを切り替えました");
    }
  };
  $("resetAll").onclick = () => {
    if (confirm("この端末の接続設定（Firebase＆あいことば）を消去します。データ自体は消えません。よろしいですか？")) {
      localStorage.removeItem(LS_CFG);
      localStorage.removeItem(LS_ROOM);
      location.reload();
    }
  };

  // モーダル背景クリックで閉じる
  document.querySelectorAll(".modal").forEach(m => {
    m.addEventListener("click", (e) => { if (e.target === m) hide(m); });
  });
}

// firebaseConfig を貼り付けても、JSONでも読めるようにする
function parseConfig(raw) {
  let s = raw;
  const brace = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (brace >= 0 && end >= 0) s = s.slice(brace, end + 1);
  try {
    return JSON.parse(s);
  } catch (_) {
    // JS形式（キーがクオート無し、末尾カンマ等）を吸収
    const fn = new Function("return (" + s + ")");
    return fn();
  }
}

function normalizeRoom(v) {
  return (v || "").trim().toLowerCase().replace(/[^a-z0-9\-_]/g, "");
}

// ===== タブ切り替え =====
function switchTab(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  $("tab-stock").classList.toggle("hidden", name !== "stock");
  $("tab-shop").classList.toggle("hidden", name !== "shop");
}

// ===== カテゴリ UI =====
function buildCatFilters() {
  const wrap = $("catFilters");
  wrap.innerHTML = "";
  const mk = (id, label) => {
    const b = document.createElement("button");
    b.className = "chip" + (activeCat === id ? " active" : "");
    b.textContent = label;
    b.onclick = () => { activeCat = id; buildCatFilters(); render(); };
    wrap.appendChild(b);
  };
  mk("all", "すべて");
  CATEGORIES.forEach(c => mk(c.id, c.emoji + " " + c.label));
}

function buildCatSelect() {
  const sel = $("fCat");
  sel.innerHTML = "";
  CATEGORIES.forEach(c => {
    const o = document.createElement("option");
    o.value = c.id;
    o.textContent = c.emoji + " " + c.label;
    sel.appendChild(o);
  });
}

// ===== レンダリング =====
function statusOf(it) {
  if (it.qty <= 0) return "out";
  if (it.qty <= (it.threshold ?? 1)) return "low";
  return "ok";
}

function render() {
  // 在庫一覧
  const list = $("stockList");
  list.innerHTML = "";
  const filtered = items
    .filter(it => activeCat === "all" || it.cat === activeCat)
    .sort((a, b) => {
      const rank = { out: 0, low: 1, ok: 2 };
      const d = rank[statusOf(a)] - rank[statusOf(b)];
      if (d !== 0) return d;
      return (a.name || "").localeCompare(b.name || "", "ja");
    });

  $("emptyStock").classList.toggle("hidden", items.length !== 0);
  filtered.forEach(it => list.appendChild(stockCard(it)));

  // 買い物リスト
  const shop = $("shopList");
  shop.innerHTML = "";
  const need = items.filter(it => statusOf(it) !== "ok")
    .sort((a, b) => statusOf(a) === "out" && statusOf(b) !== "out" ? -1 : 0);
  $("emptyShop").classList.toggle("hidden", need.length !== 0);
  need.forEach(it => shop.appendChild(shopCard(it)));

  const cnt = $("shopCount");
  cnt.textContent = need.length;
  cnt.classList.toggle("hidden", need.length === 0);
}

function stockCard(it) {
  const st = statusOf(it);
  const c = catOf(it.cat);
  const card = document.createElement("div");
  card.className = "card" + (st === "low" ? " low" : st === "out" ? " out" : "");

  const badge = st === "out"
    ? '<span class="pill out">切れた！</span>'
    : st === "low" ? '<span class="pill low">のこり少</span>' : "";

  card.innerHTML = `
    <div class="card-emoji">${c.emoji}</div>
    <div class="card-main">
      <div class="card-name">${esc(it.name)} ${badge}</div>
      <div class="card-meta"><span>${c.label}</span><span>基準: ${it.threshold ?? 1}${esc(it.unit || "")}以下</span></div>
      ${it.note ? `<div class="card-note">📝 ${esc(it.note)}</div>` : ""}
    </div>
    <div class="qty-ctrl">
      <button class="qty-btn minus" aria-label="減らす" ${it.qty <= 0 ? "disabled" : ""}>−</button>
      <div><div class="qty-num">${it.qty}</div><div class="qty-unit">${esc(it.unit || "")}</div></div>
      <button class="qty-btn plus" aria-label="増やす">＋</button>
    </div>`;

  card.querySelector(".minus").onclick = () => changeQty(it, -1);
  card.querySelector(".plus").onclick = () => changeQty(it, +1);
  card.querySelector(".card-main").onclick = () => openItemModal(it.id);
  return card;
}

function shopCard(it) {
  const st = statusOf(it);
  const c = catOf(it.cat);
  const card = document.createElement("div");
  card.className = "card shop-card" + (st === "out" ? " out" : " low");
  card.innerHTML = `
    <div class="check" role="button" title="買った！在庫を+1">✓</div>
    <div class="card-main">
      <div class="card-name">${c.emoji} ${esc(it.name)}</div>
      <div class="card-meta">
        <span class="shop-need">${st === "out" ? "在庫切れ" : "のこり " + it.qty + esc(it.unit || "")}</span>
        ${it.note ? `<span>📝 ${esc(it.note)}</span>` : ""}
      </div>
    </div>
    <div class="qty-ctrl">
      <button class="qty-btn plus" aria-label="買い足した">＋</button>
    </div>`;
  const buy = () => { changeQty(it, +1); toast(`「${it.name}」を +1 しました 🛍️`); };
  card.querySelector(".check").onclick = buy;
  card.querySelector(".plus").onclick = buy;
  return card;
}

// ===== データ操作 =====
async function changeQty(it, delta) {
  const next = Math.max(0, (it.qty || 0) + delta);
  // 楽観的更新（即反映）
  it.qty = next;
  render();
  try {
    await updateDoc(doc(db, "rooms", room, "items", it.id), {
      qty: next, updatedAt: serverTimestamp()
    });
  } catch (e) {
    toast("保存に失敗しました");
    console.error(e);
  }
}

function openItemModal(id) {
  editingId = id;
  const isEdit = !!id;
  $("modalTitle").textContent = isEdit ? "在庫を編集" : "在庫を追加";
  $("deleteItem").classList.toggle("hidden", !isEdit);

  if (isEdit) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    $("fName").value = it.name || "";
    $("fCat").value = it.cat || "other";
    $("fQty").value = it.qty ?? 0;
    $("fUnit").value = it.unit || "個";
    $("fThreshold").value = it.threshold ?? 1;
    $("fNote").value = it.note || "";
  } else {
    $("fName").value = "";
    $("fCat").value = activeCat !== "all" ? activeCat : "other";
    $("fQty").value = 1;
    $("fUnit").value = "個";
    $("fThreshold").value = 1;
    $("fNote").value = "";
  }
  show($("itemModal"));
  if (!isEdit) setTimeout(() => $("fName").focus(), 100);
}

async function saveItem() {
  const name = $("fName").value.trim();
  if (!name) { toast("名前を入力してね"); $("fName").focus(); return; }
  const data = {
    name,
    cat: $("fCat").value,
    qty: Math.max(0, parseInt($("fQty").value, 10) || 0),
    unit: $("fUnit").value.trim() || "個",
    threshold: Math.max(0, parseInt($("fThreshold").value, 10) || 0),
    note: $("fNote").value.trim(),
    updatedAt: serverTimestamp(),
  };
  try {
    if (editingId) {
      await updateDoc(doc(db, "rooms", room, "items", editingId), data);
      toast("更新しました ✏️");
    } else {
      const id = "it_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      data.createdAt = serverTimestamp();
      await setDoc(doc(db, "rooms", room, "items", id), data);
      toast("追加しました ✨");
    }
    hide($("itemModal"));
  } catch (e) {
    toast("保存に失敗しました");
    console.error(e);
  }
}

async function removeItem() {
  if (!editingId) return;
  const it = items.find(x => x.id === editingId);
  if (!confirm(`「${it?.name || "この項目"}」を削除しますか？`)) return;
  try {
    await deleteDoc(doc(db, "rooms", room, "items", editingId));
    hide($("itemModal"));
    toast("削除しました");
  } catch (e) {
    toast("削除に失敗しました");
    console.error(e);
  }
}

// ===== ユーティリティ =====
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
