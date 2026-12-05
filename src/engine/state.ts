/**
 * ゲーム状態の初期化・正規化・永続化（localStorage）。
 */
import {
  BUSTLE_CONFIG,
  CLEAR_PHASE_CONFIG,
  INITIAL_STATE_CONFIG,
  NEWS_CONFIG,
  PHASE_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  SCHEMA_VERSION,
  STORAGE_KEY,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
  UI_CONFIG,
} from '../config/balance.ts';
import {
  FACILITIES,
  GENRES,
  ITEMS,
  getGenre,
  getItem,
  getNews,
  newsMap,
} from '../data/registry.ts';
import { isStoryBeatId } from '../data/stories.ts';
import { getDailyEnergyMax, isMarketItemAvailableOnDay } from './selectors.ts';
import type {
  FacilityId,
  GameState,
  GenreId,
  LogTone,
  PhaseNumber,
  SalvageZoneId,
  ShelfSlot,
  StorageLike,
  StoryBeatId,
  TraderRoute,
} from '../types.ts';

const VALID_LOG_TONES: ReadonlySet<string> = new Set(['', 'sys', 'unl', 'mut', 'news']);

export function createFullMarketStock(
  phase: PhaseNumber,
  end: boolean,
  day: number = INITIAL_STATE_CONFIG.day
): Record<string, number> {
  const cfg = end ? CLEAR_PHASE_CONFIG : PHASE_CONFIG[phase];
  const stock: Record<string, number> = {};
  for (const item of ITEMS) {
    if (
      item.source === 'shop' &&
      item.buyPrice > 0 &&
      phase >= item.unlockPhase &&
      isMarketItemAvailableOnDay(day, item)
    ) {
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
    bustle: 0,
    daySoldGenres: [],
    news: INITIAL_STATE_CONFIG.initialNewsId,
    newsDaysLeft: NEWS_CONFIG.initialDurationDays,
    newsHistory: [INITIAL_STATE_CONFIG.initialNewsId],
    log: [],
    marketStock: createFullMarketStock(INITIAL_STATE_CONFIG.phase, false, INITIAL_STATE_CONFIG.day),
    trader: {
      nextArrivalDay: INITIAL_STATE_CONFIG.day + TRADER_CONFIG.cycleDays - 1,
      arrivalCount: 0,
      route: null,
      stock: {},
      bargainIds: [],
      prices: {},
      lastItemIds: [],
    },
    salvageMissions: [],
    salvageDock: {},
    autoMorning: {},
    autoRealtime: {},
    autoMorningQty: {},
    autoRealtimeQty: {},
    mutOff: false,
    droneOff: false,
    dayExp: 0,
    dayRev: 0,
    en: REBUILD_ENERGY_CONFIG.baseByPhase[INITIAL_STATE_CONFIG.phase],
    xp: 0,
    bestDayRev: 0,
    seenStories: [],
  };
}

const LEGACY_F_SUFFIX_MAP: Readonly<Record<string, string>> = Object.freeze({
  f_base1: 'f1_base',
  f_base2: 'f2_base',
  f_mid: 'f2_mid',
  f_final: 'f2_final',
  f_mut: 'f2_mut',
});

function resolveItemId(rawKey: unknown): string | null {
  if (typeof rawKey !== 'string') return null;
  if (getItem(rawKey)) return rawKey;
  const firstSep = rawKey.indexOf('_');
  if (firstSep > 0) {
    const genre = rawKey.slice(0, firstSep);
    const rest = rawKey.slice(firstSep + 1);
    const mappedRest = LEGACY_F_SUFFIX_MAP[rest];
    if (mappedRest) {
      const mappedId = `${genre}_${mappedRest}`;
      if (getItem(mappedId)) return mappedId;
    }
  }
  return null;
}

function normalizeItemRecord<T>(
  rawRecord: unknown,
  transformValue: (val: unknown) => T | undefined,
  mergeValue?: (prev: T, next: T) => T
): Record<string, T> {
  const result: Record<string, T> = {};
  if (!rawRecord || typeof rawRecord !== 'object') return result;
  for (const [key, val] of Object.entries(rawRecord as Record<string, unknown>)) {
    const id = resolveItemId(key);
    if (!id) continue;
    const nextVal = transformValue(val);
    if (nextVal !== undefined) {
      result[id] =
        id in result && mergeValue ? mergeValue(result[id], nextVal) : nextVal;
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
  let normalizedPhase: PhaseNumber = isPhaseNumber(r.phase) ? r.phase : base.phase;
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
    bestDayRev:
      typeof r.bestDayRev === 'number' && Number.isFinite(r.bestDayRev)
        ? Math.max(0, Math.round(r.bestDayRev))
        : 0,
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

  const maxEn = getDailyEnergyMax(state);
  state.en = Math.min(state.en, maxEn);

  // 店の賑わい（旧 sat は読み飛ばす）
  state.bustle =
    typeof r.bustle === 'number' && Number.isFinite(r.bustle)
      ? Math.max(BUSTLE_CONFIG.bustleMin, Math.min(BUSTLE_CONFIG.bustleMax, r.bustle))
      : 0;
  if (Array.isArray(r.daySoldGenres)) {
    const soldGenreSet = new Set<GenreId>();
    for (const g of r.daySoldGenres) {
      if (typeof g === 'string' && getGenre(g as GenreId)) {
        soldGenreSet.add(g as GenreId);
      }
    }
    state.daySoldGenres = GENRES.map((g) => g.id).filter((id) => soldGenreSet.has(id));
  } else {
    state.daySoldGenres = [];
  }

  // ニュースID
  if (typeof r.news === 'string') {
    state.news = getNews(r.news).id;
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
  const sumNum = (a: number, b: number): number => a + b;
  const orBool = (a: boolean, b: boolean): boolean => a || b;
  const maxNum = (a: number, b: number): number => Math.max(a, b);

  state.inv = normalizeItemRecord<number>(
    r.inv,
    (v) => {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      return Number.isFinite(Number(v)) ? n : undefined;
    },
    sumNum
  );
  state.disc = normalizeItemRecord<1>(r.disc, (v) => (v ? 1 : undefined), () => 1);
  state.sold = normalizeItemRecord<number>(
    r.sold,
    (v) => {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      return n > 0 ? n : undefined;
    },
    sumNum
  );

  // 自動仕入れ
  state.autoMorning = normalizeItemRecord<boolean>(r.autoMorning, (v) => (v ? true : undefined), orBool);
  state.autoRealtime = normalizeItemRecord<boolean>(r.autoRealtime, (v) => (v ? true : undefined), orBool);
  const normalizeAutoQty = (v: unknown): number | undefined => {
    if (v === null || v === '' || typeof v === 'boolean') return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    return Math.max(
      SUPPLY_CONFIG.minTargetQty,
      Math.min(SUPPLY_CONFIG.maxTargetQty, Math.floor(n))
    );
  };
  state.autoMorningQty = normalizeItemRecord<number>(r.autoMorningQty, normalizeAutoQty, maxNum);
  state.autoRealtimeQty = normalizeItemRecord<number>(r.autoRealtimeQty, normalizeAutoQty, maxNum);

  // 市場の日次在庫（未設定なら現在ランクの上限で満タン初期化）
  const fullStock = createFullMarketStock(state.phase, state.end, state.day);
  if (r.marketStock && typeof r.marketStock === 'object') {
    const normalizedStock = normalizeItemRecord<number>(
      r.marketStock,
      (v) => {
        const n = Math.floor(Number(v));
        return Number.isFinite(n) ? Math.max(0, n) : undefined;
      },
      sumNum
    );
    const nextStock: Record<string, number> = {};
    for (const [id, cap] of Object.entries(fullStock)) {
      nextStock[id] = id in normalizedStock ? Math.min(cap, normalizedStock[id]) : cap;
    }
    state.marketStock = nextStock;
  } else {
    state.marketStock = fullStock;
  }

  const rawTrader = r.trader && typeof r.trader === 'object' ? (r.trader as Record<string, unknown>) : null;
  const maxTraderStock = Math.max(
    TRADER_CONFIG.stockByRoute.e1.max,
    TRADER_CONFIG.stockByRoute.e2.max
  );
  const traderStock = normalizeItemRecord<number>(
    rawTrader?.stock,
    (v) => {
      const n = Math.floor(Number(v));
      return Number.isFinite(n) ? Math.max(0, Math.min(maxTraderStock, n)) || undefined : undefined;
    },
    sumNum
  );
  const traderRoute: TraderRoute | null =
    rawTrader?.route === 'e1' || rawTrader?.route === 'e2'
      ? rawTrader.route
      : null;
  const safeTraderStock =
    traderRoute === null
      ? {}
      : Object.fromEntries(
          Object.entries(traderStock).filter(([id]) => Boolean(getItem(id)))
        );
  const normalizeIdList = (rawList: unknown): string[] => {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set<string>();
    for (const entry of rawList) {
      const id = resolveItemId(entry);
      if (id) seen.add(id);
    }
    return [...seen];
  };
  const traderBargainIds =
    traderRoute === null
      ? []
      : normalizeIdList(rawTrader?.bargainIds).filter((id) => id in safeTraderStock);
  const traderPrices =
    traderRoute === null
      ? {}
      : normalizeItemRecord<number>(rawTrader?.prices, (v) => {
          const n = Math.round(Number(v));
          return Number.isFinite(n) && n > 0 ? n : undefined;
        });
  const traderLastItemIds = normalizeIdList(rawTrader?.lastItemIds);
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
    bargainIds: traderBargainIds,
    prices: traderPrices,
    lastItemIds: traderLastItemIds,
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
    .map((mission) => {
      const resolvedId =
        mission.rewardResolved && resolveItemId(mission.rewardItemId)
          ? resolveItemId(mission.rewardItemId)
          : null;
      const rawQty = Number(mission.rewardQty);
      const rewardQty =
        Number.isFinite(rawQty) && rawQty >= 1
          ? Math.min(999999, Math.floor(rawQty))
          : 1;
      return {
        zoneId: mission.zoneId as SalvageZoneId,
        launchedDay: Number(mission.launchedDay),
        arrivalDay: Number(mission.arrivalDay),
        rewardResolved: Boolean(resolvedId),
        rewardItemId: resolvedId,
        rewardQty,
      };
    })
    .slice(0, Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage || 0));

  const normalizedDock = normalizeItemRecord<number>(
    r.salvageDock,
    (v) => {
      const n = Math.floor(Number(v));
      return Number.isFinite(n) && n > 0 ? Math.min(999999, n) : undefined;
    },
    sumNum
  );
  state.salvageDock = Object.fromEntries(
    Object.entries(normalizedDock).slice(0, SALVAGE_CONFIG.dockCapacity)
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
    if (slot.id && Object.prototype.hasOwnProperty.call(state.inv, slot.id)) {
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

  // 既読ストーリー
  if (Array.isArray(r.seenStories)) {
    const seen = new Set<StoryBeatId>();
    for (const id of r.seenStories) {
      if (isStoryBeatId(id)) {
        seen.add(id);
      }
    }
    state.seenStories = [...seen];
  } else {
    state.seenStories = [];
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
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (parsed as Record<string, unknown>).version === SCHEMA_VERSION
      ) {
        const state = normalizeState(parsed);
        ensureInitialLogs(state);
        return state;
      }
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
