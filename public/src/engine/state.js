/**
 * ゲーム状態の初期化・正規化・永続化（localStorage）。
 * 旧プロトタイプ（数値ID形式）のセーブデータも読み込み時に自動マイグレーションする。
 */
import {
  INITIAL_STATE_CONFIG,
  SCHEMA_VERSION,
  STORAGE_KEY,
  UI_CONFIG,
} from '../config/balance.js';
import {
  FACILITIES,
  GENRES,
  getItem,
  getNews,
  legacyItemMap,
  legacyNewsMap,
} from '../data/registry.js';

export function createDefaultState() {
  const lv = {};
  for (const fac of FACILITIES) {
    lv[fac.id] = 0;
  }

  const sat = {};
  for (const genre of GENRES) {
    sat[genre.id] = 0;
  }

  const shelf = Array.from({ length: INITIAL_STATE_CONFIG.baseShelfSlots }, () => ({
    id: null,
    q: 0,
  }));

  return {
    version: SCHEMA_VERSION,
    day: INITIAL_STATE_CONFIG.day,
    cr: INITIAL_STATE_CONFIG.credits,
    debt: INITIAL_STATE_CONFIG.debt,
    phase: INITIAL_STATE_CONFIG.phase,
    end: false,
    total: 0,
    inv: {},
    disc: {},
    sold: {},
    shelf,
    lv,
    sat,
    news: INITIAL_STATE_CONFIG.initialNewsId,
    log: [],
    auto: {},
    mutOff: false,
    droneOff: false,
    dayExp: 0,
    dayRev: 0,
  };
}

function resolveItemId(rawKey) {
  if (rawKey === null || rawKey === undefined) return null;
  if (typeof rawKey === 'string' && getItem(rawKey)) return rawKey;
  const num = Number(rawKey);
  if (Number.isInteger(num) && legacyItemMap.has(num)) {
    return legacyItemMap.get(num).id;
  }
  return null;
}

function migrateItemRecord(rawRecord, transformValue) {
  const result = {};
  if (!rawRecord || typeof rawRecord !== 'object') return result;
  for (const [key, val] of Object.entries(rawRecord)) {
    const id = resolveItemId(key);
    if (!id) continue;
    const nextVal = transformValue(val, result[id]);
    if (nextVal !== undefined) {
      result[id] = nextVal;
    }
  }
  return result;
}

/**
 * 読み込んだ状態オブジェクトを最新スキーマへ正規化・整合補正する。
 */
export function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;

  const state = {
    ...base,
    version: SCHEMA_VERSION,
    day: Number.isFinite(raw.day) && raw.day >= 1 ? Math.floor(raw.day) : base.day,
    cr: Number.isFinite(raw.cr) ? Math.max(0, Math.round(raw.cr)) : base.cr,
    debt: Number.isFinite(raw.debt) ? Math.max(0, Math.round(raw.debt)) : base.debt,
    phase: [1, 2, 3].includes(raw.phase) ? raw.phase : base.phase,
    end: Boolean(raw.end),
    total: Number.isFinite(raw.total) ? Math.max(0, Math.round(raw.total)) : base.total,
    mutOff: Boolean(raw.mutOff),
    droneOff: Boolean(raw.droneOff),
    dayExp: Number.isFinite(raw.dayExp) ? Math.max(0, Math.round(raw.dayExp)) : 0,
    dayRev: Number.isFinite(raw.dayRev) ? Math.max(0, Math.round(raw.dayRev)) : 0,
  };

  // 設備レベル
  for (const fac of FACILITIES) {
    const v = raw.lv?.[fac.id];
    state.lv[fac.id] = Number.isInteger(v) ? Math.max(0, Math.min(fac.costs.length, v)) : 0;
  }

  // ジャンル飽和度
  for (const genre of GENRES) {
    const v = raw.sat?.[genre.id];
    state.sat[genre.id] = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
  }

  // ニュースID（旧数値インデックス対応）
  if (typeof raw.news === 'string') {
    state.news = getNews(raw.news).id;
  } else if (Number.isInteger(raw.news) && legacyNewsMap.has(raw.news)) {
    state.news = legacyNewsMap.get(raw.news).id;
  }

  // アイテム関連マップ
  state.inv = migrateItemRecord(raw.inv, (v, prev = 0) => {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    return n > 0 ? prev + n : undefined;
  });
  state.disc = migrateItemRecord(raw.disc, (v) => (v ? 1 : undefined));
  state.sold = migrateItemRecord(raw.sold, (v, prev = 0) => {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    return n > 0 ? prev + n : undefined;
  });
  state.auto = migrateItemRecord(raw.auto, (v) => (v ? true : undefined));

  // 棚スロット
  const targetShelfLen = INITIAL_STATE_CONFIG.baseShelfSlots + (state.lv.shelf || 0);
  const rawShelf = Array.isArray(raw.shelf) ? raw.shelf : [];
  state.shelf = rawShelf.map((slot) => {
    const id = resolveItemId(slot?.id);
    const q = id ? Math.max(0, Math.floor(Number(slot?.q) || 0)) : 0;
    return { id, q };
  });

  while (state.shelf.length > targetShelfLen) {
    const removed = state.shelf.pop();
    if (removed.id && removed.q > 0) {
      state.inv[removed.id] = (state.inv[removed.id] || 0) + removed.q;
    }
  }
  while (state.shelf.length < targetShelfLen) {
    state.shelf.push({ id: null, q: 0 });
  }

  // 棚に並んでいる商品が倉庫にも残っていれば棚へ統合
  for (const slot of state.shelf) {
    if (slot.id && state.inv[slot.id] > 0) {
      slot.q += state.inv[slot.id];
      delete state.inv[slot.id];
    }
  }

  // ログ
  if (Array.isArray(raw.log)) {
    state.log = raw.log
      .filter((entry) => entry && typeof entry.t === 'string')
      .slice(-UI_CONFIG.maxLogEntries)
      .map((entry) => ({ t: entry.t, c: typeof entry.c === 'string' ? entry.c : '' }));
  }

  return state;
}

export function appendLog(state, text, tone = '') {
  state.log.push({ t: text, c: tone });
  if (state.log.length > UI_CONFIG.maxLogEntries) {
    state.log.splice(0, state.log.length - UI_CONFIG.maxLogEntries);
  }
}

export function ensureInitialLogs(state) {
  if (state.log.length > 0) return;
  const news = getNews(state.news);
  appendLog(state, `銀河ニュース: ${news.text}`, 'news');
  appendLog(state, 'スターポート・リビルダー開店準備。まずは仕入れて棚に並べよう。', 'sys');
}

export function loadState(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (raw) {
      const state = normalizeState(JSON.parse(raw));
      ensureInitialLogs(state);
      return state;
    }
  } catch {
    // 破損データやストレージ利用不可時は初期状態へフォールバック
  }
  const fresh = createDefaultState();
  ensureInitialLogs(fresh);
  return fresh;
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // プライベートモード等で保存失敗してもゲーム継続を優先
  }
}

export function clearState(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
