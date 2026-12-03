/**
 * ゲーム状態の初期化・正規化・永続化（localStorage）。
 * 旧プロトタイプ（数値ID形式）および旧v1〜v3セーブデータも読み込み時に自動マイグレーションする。
 */
import {
  CLEAR_PHASE_CONFIG,
  INITIAL_STATE_CONFIG,
  NEWS_CONFIG,
  PHASE_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  SCHEMA_VERSION,
  STORAGE_KEY,
  TRADER_CONFIG,
  UI_CONFIG,
} from '../config/balance.ts';
import {
  FACILITIES,
  GENRES,
  ITEMS,
  getItem,
  getNews,
  legacyItemMap,
  legacyNewsMap,
  newsMap,
} from '../data/registry.ts';
import type {
  FacilityId,
  GameState,
  GenreId,
  LogTone,
  PhaseNumber,
  SalvageZoneId,
  ShelfSlot,
  StorageLike,
  TraderRoute,
} from '../types.ts';

const VALID_LOG_TONES: ReadonlySet<string> = new Set(['', 'sys', 'unl', 'mut', 'news']);

export function createFullMarketStock(phase: PhaseNumber, end: boolean): Record<string, number> {
  const cfg = end ? CLEAR_PHASE_CONFIG : PHASE_CONFIG[phase];
  const stock: Record<string, number> = {};
  for (const item of ITEMS) {
    if (item.source === 'shop' && item.buyPrice > 0 && phase >= item.unlockPhase) {
      stock[item.id] = cfg.marketCaps[item.route];
    }
  }
  return stock;
}

export function createDefaultState(): GameState {
  const lv = {} as Record<FacilityId, number>;
  for (const fac of FACILITIES) {
    lv[fac.id] = 0;
  }

  const sat = {} as Record<GenreId, number>;
  for (const genre of GENRES) {
    sat[genre.id] = 0;
  }

  const shelf: ShelfSlot[] = Array.from(
    { length: INITIAL_STATE_CONFIG.baseShelfSlots },
    () => ({ id: null, q: 0 })
  );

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
    newsDaysLeft: NEWS_CONFIG.initialDurationDays,
    newsHistory: [INITIAL_STATE_CONFIG.initialNewsId],
    log: [],
    marketStock: createFullMarketStock(INITIAL_STATE_CONFIG.phase, false),
    trader: {
      nextArrivalDay: INITIAL_STATE_CONFIG.day + TRADER_CONFIG.cycleDays - 1,
      arrivalCount: 0,
      route: null,
      stock: {},
    },
    salvageMissions: [],
    salvageDock: {},
    autoMorning: {},
    autoRealtime: {},
    mutOff: false,
    droneOff: false,
    dayExp: 0,
    dayRev: 0,
    en: REBUILD_ENERGY_CONFIG.baseByPhase[INITIAL_STATE_CONFIG.phase],
    xp: 0,
  };
}

function resolveItemId(rawKey: unknown): string | null {
  if (rawKey === null || rawKey === undefined) return null;
  if (typeof rawKey === 'string' && getItem(rawKey)) return rawKey;
  const num = Number(rawKey);
  if (Number.isInteger(num)) {
    const legacy = legacyItemMap.get(num);
    if (legacy) return legacy.id;
  }
  return null;
}

function migrateItemRecord<T>(
  rawRecord: unknown,
  transformValue: (val: unknown, prev: T | undefined) => T | undefined
): Record<string, T> {
  const result: Record<string, T> = {};
  if (!rawRecord || typeof rawRecord !== 'object') return result;
  for (const [key, val] of Object.entries(rawRecord as Record<string, unknown>)) {
    const id = resolveItemId(key);
    if (!id) continue;
    const nextVal = transformValue(val, result[id]);
    if (nextVal !== undefined) {
      result[id] = nextVal;
    }
  }
  return result;
}

function isPhaseNumber(v: unknown): v is PhaseNumber {
  return (
    typeof v === 'number' &&
    Number.isInteger(v) &&
    v >= 1 &&
    v <= 8
  );
}

/**
 * 読み込んだ状態オブジェクトを最新スキーマへ正規化・整合補正する。
 */
export function normalizeState(raw: unknown): GameState {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;

  const r = raw as Record<string, unknown>;
  const rawVersion = typeof r.version === 'number' && Number.isFinite(r.version) ? r.version : 1;
  const isLegacyV3OrOlder = rawVersion < 4;

  let normalizedPhase: PhaseNumber = base.phase;
  if (isLegacyV3OrOlder) {
    if (r.phase === 3 || r.end) {
      normalizedPhase = 8;
    } else if (r.phase === 2) {
      normalizedPhase = 2;
    } else {
      normalizedPhase = 1;
    }
  } else if (isPhaseNumber(r.phase)) {
    normalizedPhase = r.phase;
  }

  const end = Boolean(r.end);
  if (end) {
    normalizedPhase = 8;
  }

  const defaultEn = REBUILD_ENERGY_CONFIG.baseByPhase[normalizedPhase];

  const state: GameState = {
    ...base,
    version: SCHEMA_VERSION,
    day: typeof r.day === 'number' && Number.isFinite(r.day) && r.day >= 1 ? Math.floor(r.day) : base.day,
    cr: typeof r.cr === 'number' && Number.isFinite(r.cr) ? Math.max(0, Math.round(r.cr)) : base.cr,
    debt: typeof r.debt === 'number' && Number.isFinite(r.debt) ? Math.max(0, Math.round(r.debt)) : base.debt,
    phase: normalizedPhase,
    end,
    total: typeof r.total === 'number' && Number.isFinite(r.total) ? Math.max(0, Math.round(r.total)) : base.total,
    mutOff: Boolean(r.mutOff),
    droneOff: Boolean(r.droneOff),
    dayExp: typeof r.dayExp === 'number' && Number.isFinite(r.dayExp) ? Math.max(0, Math.round(r.dayExp)) : 0,
    dayRev: typeof r.dayRev === 'number' && Number.isFinite(r.dayRev) ? Math.max(0, Math.round(r.dayRev)) : 0,
    en: typeof r.en === 'number' && Number.isFinite(r.en) ? Math.max(0, Math.floor(r.en)) : defaultEn,
    xp: typeof r.xp === 'number' && Number.isFinite(r.xp) ? Math.max(0, Math.floor(r.xp)) : 0,
  };

  // 設備レベル
  const rawLv = r.lv && typeof r.lv === 'object' ? (r.lv as Record<string, unknown>) : null;
  for (const fac of FACILITIES) {
    const v = rawLv?.[fac.id];
    state.lv[fac.id] =
      typeof v === 'number' && Number.isInteger(v)
        ? Math.max(0, Math.min(fac.costs.length, v))
        : 0;
  }

  const maxEn =
    REBUILD_ENERGY_CONFIG.baseByPhase[state.phase] +
    (state.lv.reactor || 0) * REBUILD_ENERGY_CONFIG.reactorBonusPerLevel;
  state.en = Math.min(state.en, maxEn);

  // ジャンル飽和度
  const rawSat = r.sat && typeof r.sat === 'object' ? (r.sat as Record<string, unknown>) : null;
  for (const genre of GENRES) {
    const v = rawSat?.[genre.id];
    state.sat[genre.id] =
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
  }

  // ニュースID（旧数値インデックス対応）
  if (typeof r.news === 'string') {
    state.news = getNews(r.news).id;
  } else if (typeof r.news === 'number' && Number.isInteger(r.news)) {
    const legacyNews = legacyNewsMap.get(r.news);
    if (legacyNews) {
      state.news = legacyNews.id;
    }
  }
  state.newsDaysLeft =
    typeof r.newsDaysLeft === 'number' && Number.isFinite(r.newsDaysLeft) && r.newsDaysLeft >= 1
      ? Math.floor(r.newsDaysLeft)
      : NEWS_CONFIG.initialDurationDays;
  state.newsHistory = Array.isArray(r.newsHistory)
    ? r.newsHistory
        .filter((id): id is string => typeof id === 'string' && newsMap.has(id))
        .slice(-NEWS_CONFIG.historySize)
    : [state.news];

  // アイテム関連マップ
  state.inv = migrateItemRecord<number>(r.inv, (v, prev = 0) => {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    return Number.isFinite(Number(v)) ? prev + n : undefined;
  });
  state.disc = migrateItemRecord<1>(r.disc, (v) => (v ? 1 : undefined));
  state.sold = migrateItemRecord<number>(r.sold, (v, prev = 0) => {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    return n > 0 ? prev + n : undefined;
  });

  // 自動仕入れ（v4以降は autoMorning / autoRealtime、旧セーブの auto は両方に引き継ぎ）
  const legacyAuto = migrateItemRecord<boolean>(r.auto, (v) => (v ? true : undefined));
  state.autoMorning = r.autoMorning
    ? migrateItemRecord<boolean>(r.autoMorning, (v) => (v ? true : undefined))
    : { ...legacyAuto };
  state.autoRealtime = r.autoRealtime
    ? migrateItemRecord<boolean>(r.autoRealtime, (v) => (v ? true : undefined))
    : { ...legacyAuto };

  // 市場の日次在庫（未設定なら現在ランクの上限で満タン初期化）
  const fullStock = createFullMarketStock(state.phase, state.end);
  if (r.marketStock && typeof r.marketStock === 'object') {
    const migratedStock = migrateItemRecord<number>(r.marketStock, (v) => {
      const n = Math.floor(Number(v));
      return Number.isFinite(n) ? Math.max(0, n) : undefined;
    });
    const nextStock: Record<string, number> = {};
    for (const [id, cap] of Object.entries(fullStock)) {
      nextStock[id] = id in migratedStock ? Math.min(cap, migratedStock[id]) : cap;
    }
    state.marketStock = nextStock;
  } else {
    state.marketStock = fullStock;
  }

  const rawTrader = r.trader && typeof r.trader === 'object' ? (r.trader as Record<string, unknown>) : null;
  const traderStock = migrateItemRecord<number>(rawTrader?.stock, (v) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(8, n)) || undefined : undefined;
  });
  const traderRoute: TraderRoute | null =
    rawTrader?.route === 'e1' || rawTrader?.route === 'e2'
      ? rawTrader.route
      : null;
  const safeTraderStock = Object.fromEntries(
    Object.entries(traderStock).filter(([id]) => {
      const item = getItem(id);
      return (
        item?.source === 'trader' &&
        item.id.split('_')[1] === traderRoute &&
        item.unlockPhase <= state.phase
      );
    })
  );
  const rawNextArrivalDay = rawTrader?.nextArrivalDay;
  const rawArrivalCount = rawTrader?.arrivalCount;
  state.trader = {
    nextArrivalDay:
      typeof rawNextArrivalDay === 'number' &&
      Number.isInteger(rawNextArrivalDay) &&
      rawNextArrivalDay >= state.day
        ? rawNextArrivalDay
        : state.day + TRADER_CONFIG.cycleDays - 1,
    arrivalCount:
      typeof rawArrivalCount === 'number' && Number.isFinite(rawArrivalCount)
        ? Math.max(0, Math.min(1000000, Math.floor(rawArrivalCount)))
        : 0,
    route: traderRoute,
    stock: safeTraderStock,
  };

  const validSalvageZones = new Set<SalvageZoneId>([
    'nearbyDebris',
    'derelictResearch',
    'deepRuin',
  ]);
  const rawMissions = Array.isArray(r.salvageMissions) ? r.salvageMissions : [];
  state.salvageMissions = rawMissions
    .filter((mission): mission is Record<string, unknown> => Boolean(mission) && typeof mission === 'object')
    .filter((mission) => {
      const zoneId = mission.zoneId as SalvageZoneId;
      const pendingReward = Boolean(mission.rewardResolved && resolveItemId(mission.rewardItemId));
      return (
        validSalvageZones.has(zoneId) &&
        Number.isInteger(mission.launchedDay) &&
        Number.isInteger(mission.arrivalDay) &&
        Number(mission.launchedDay) >= 1 &&
        Number(mission.arrivalDay) > Number(mission.launchedDay) &&
        (Number(mission.arrivalDay) >= state.day || pendingReward) &&
        SALVAGE_CONFIG.zones[zoneId].unlockFacilityLevel <= state.lv.salvage
      );
    })
    .map((mission) => ({
      zoneId: mission.zoneId as SalvageZoneId,
      launchedDay: Number(mission.launchedDay),
      arrivalDay: Number(mission.arrivalDay),
      rewardResolved: Boolean(mission.rewardResolved && resolveItemId(mission.rewardItemId)),
      rewardItemId:
        mission.rewardResolved && resolveItemId(mission.rewardItemId)
          ? resolveItemId(mission.rewardItemId)
          : null,
    }))
    .slice(0, Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage || 0));

  const migratedDock = migrateItemRecord<number>(r.salvageDock, (v) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 ? Math.min(999999, n) : undefined;
  });
  state.salvageDock = Object.fromEntries(
    Object.entries(migratedDock).slice(0, SALVAGE_CONFIG.dockCapacity)
  );

  // 棚スロット
  const targetShelfLen = INITIAL_STATE_CONFIG.baseShelfSlots + (state.lv.shelf || 0);
  const rawShelf = Array.isArray(r.shelf) ? r.shelf : [];
  state.shelf = rawShelf.map((slot) => {
    const s = slot && typeof slot === 'object' ? (slot as Record<string, unknown>) : null;
    const id = resolveItemId(s?.id);
    const q = id ? Math.max(0, Math.floor(Number(s?.q) || 0)) : 0;
    return { id, q };
  });

  while (state.shelf.length > targetShelfLen) {
    const removed = state.shelf.pop();
    if (removed?.id && removed.q > 0) {
      state.inv[removed.id] = (state.inv[removed.id] || 0) + removed.q;
    }
  }
  while (state.shelf.length < targetShelfLen) {
    state.shelf.push({ id: null, q: 0 });
  }

  // 棚に並んでいる商品が倉庫にも残っていれば棚へ統合
  for (const slot of state.shelf) {
    if (slot.id && (state.inv[slot.id] || 0) > 0) {
      slot.q += state.inv[slot.id];
      delete state.inv[slot.id];
    }
  }

  // ログ
  if (Array.isArray(r.log)) {
    state.log = r.log
      .filter(
        (entry): entry is { t: string; c?: unknown } =>
          Boolean(entry) && typeof entry === 'object' && typeof (entry as { t?: unknown }).t === 'string'
      )
      .slice(-UI_CONFIG.maxLogEntries)
      .map((entry) => ({
        t: entry.t,
        c: typeof entry.c === 'string' && VALID_LOG_TONES.has(entry.c) ? (entry.c as LogTone) : '',
      }));
  }

  return state;
}

export function appendLog(state: GameState, text: string, tone: LogTone = ''): void {
  state.log.push({ t: text, c: tone });
  if (state.log.length > UI_CONFIG.maxLogEntries) {
    state.log.splice(0, state.log.length - UI_CONFIG.maxLogEntries);
  }
}

export function ensureInitialLogs(state: GameState): void {
  if (state.log.length > 0) return;
  const news = getNews(state.news);
  appendLog(state, `銀河ニュース: ${news.text}`, 'news');
  appendLog(state, 'スターポート・リビルダー開店準備。まずは仕入れて棚に並べよう。', 'sys');
}

export function loadState(storage: StorageLike | undefined = globalThis.localStorage): GameState {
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

export function saveState(
  state: GameState,
  storage: StorageLike | undefined = globalThis.localStorage
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // プライベートモード等で保存失敗してもゲーム継続を優先
  }
}

export function clearState(storage: StorageLike | undefined = globalThis.localStorage): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
