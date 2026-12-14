/**
 * ゲーム状態の初期化・正規化・永続化（localStorage・v2）。
 */
import {
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  GATE_STAGES,
  INITIAL_STATE_CONFIG,
  NEWS_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SCHEMA_VERSION,
  SHOP_CONFIG,
  STORAGE_KEY,
  SUPPLY_CONFIG,
  UI_CONFIG,
} from '../config/balance.ts';
import {
  AUTO_PRODUCERS,
  FACILITIES,
  GENRES,
  ITEMS,
  TP_UPGRADES,
  getGenre,
  getItem,
  getNews,
  newsMap,
} from '../data/registry.ts';
import { isStoryBeatId } from '../data/stories.ts';
import type {
  AutoProducerId,
  DayMedBuff,
  FacilityId,
  GameState,
  GateStage,
  GenreId,
  LogTone,
  NewsPhase,
  SalvagePolicy,
  SalvageZoneId,
  ShelfSlot,
  ShopId,
  StorageLike,
  StoryBeatId,
  TpUpgradeId,
  TraderRoute,
} from '../types.ts';
import {
  getDailyEnergyMax,
  getMarketDailyStock,
  getSalvageMaxSlots,
  getTraderCycleDays,
  isShopUnlocked,
  isValidSalvageTargetItem,
} from './selectors.ts';

const VALID_LOG_TONES: ReadonlySet<string> = new Set(['', 'sys', 'unl', 'mut', 'news']);
const VALID_NEWS_PHASES: ReadonlySet<string> = new Set(['calm', 'rumor', 'active', 'surprise']);
const VALID_SALVAGE_ZONES: readonly SalvageZoneId[] = ['f1', 'f2', 'f3'];

export function createDefaultState(): GameState {
  const unlockedShops = {} as Record<ShopId, boolean>;
  for (const shop of SHOP_CONFIG) {
    unlockedShops[shop.id] = shop.id === 'junk';
  }

  const lv = {} as Record<FacilityId, number>;
  for (const fac of FACILITIES) {
    lv[fac.id] = 0;
  }

  const autoProducers = {} as Record<AutoProducerId, number>;
  const autoProducerEnabled = {} as Record<AutoProducerId, boolean>;
  for (const producer of AUTO_PRODUCERS) {
    autoProducers[producer.id] = 0;
    autoProducerEnabled[producer.id] = true;
  }

  const tpLv = {} as Record<TpUpgradeId, number>;
  for (const upgrade of TP_UPGRADES) {
    tpLv[upgrade.id] = 0;
  }

  const shelf: ShelfSlot[] = Array.from(
    { length: INITIAL_STATE_CONFIG.baseShelfSlots },
    () => ({ id: null, q: 0 })
  );

  const state: GameState = {
    version: SCHEMA_VERSION,
    day: INITIAL_STATE_CONFIG.day,
    cr: INITIAL_STATE_CONFIG.credits,
    debt: INITIAL_STATE_CONFIG.debt,
    debtCleared: INITIAL_STATE_CONFIG.debtCleared,
    debtDueDay: DEBT_CONFIG.dueDay,
    debtRepaidOnDay: null,
    debtEarlyBonusClaimed: false,
    gateStage: INITIAL_STATE_CONFIG.gateStage,
    gateRepair: { creditsPaid: 0, partsDelivered: [] },
    end: false,
    clearDay: null,
    total: 0,
    totalRebuilds: 0,
    inv: {},
    overflowDock: {},
    disc: {},
    sold: {},
    shelf,
    unlockedShops,
    marketStock: {},
    traderBeacon: false,
    lv,
    autoProducers,
    autoProducerEnabled,
    tp: 0,
    tpLv,
    en: REBUILD_ENERGY_CONFIG.baseMaxEn,
    nextDayMaxEnBonus: 0,
    dayMedBuff: null,
    bustle: 0,
    boomDaysLeft: 0,
    daySoldGenres: [],
    news: INITIAL_STATE_CONFIG.initialNewsId,
    newsPhase: INITIAL_STATE_CONFIG.initialNewsPhase,
    newsDaysLeft: INITIAL_STATE_CONFIG.initialNewsDaysLeft,
    nextNewsId: null,
    newsHistory: [],
    log: [],
    trader: {
      nextArrivalDay: 0,
      arrivalCount: 0,
      route: null,
      activeRoutes: [],
      stock: {},
      bargainIds: [],
      prices: {},
      lastItemIds: [],
      greetingIndex: 0,
    },
    salvageMissions: [],
    salvageExp: 0,
    salvageCounts: { f1: 0, f2: 0, f3: 0 },
    salvageDiscovered: {},
    salvagePolicies: { f1: 'normal', f2: 'normal', f3: 'normal' },
    salvageTargets: { f1: null, f2: null, f3: null },
    salvageAutoDispatch: { f1: false, f2: false, f3: false },
    autoMorning: {},
    autoRealtime: {},
    autoMorningQty: {},
    autoRealtimeQty: {},
    autoShelfLock: {},
    mutOff: false,
    droneOff: false,
    dayExp: 0,
    dayRev: 0,
    bestDayRev: 0,
    seenStories: [],
  };

  const initialMarketStock = getMarketDailyStock(state);
  for (const item of ITEMS) {
    if (item.source === 'shop' && item.shopId && unlockedShops[item.shopId]) {
      state.marketStock[item.id] = initialMarketStock;
    }
  }

  return state;
}

function resolveValidItemId(rawKey: unknown): string | null {
  if (typeof rawKey !== 'string') return null;
  return getItem(rawKey) ? rawKey : null;
}

function normalizeItemRecord<T>(
  rawRecord: unknown,
  transformValue: (val: unknown) => T | undefined,
  mergeValue?: (prev: T, next: T) => T
): Record<string, T> {
  const result: Record<string, T> = {};
  if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) return result;
  for (const [key, val] of Object.entries(rawRecord as Record<string, unknown>)) {
    const id = resolveValidItemId(key);
    if (!id) continue;
    const nextVal = transformValue(val);
    if (nextVal !== undefined) {
      result[id] = id in result && mergeValue ? mergeValue(result[id], nextVal) : nextVal;
    }
  }
  return result;
}

function normalizeGateStage(raw: unknown): GateStage {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 5) {
    return raw as GateStage;
  }
  return 0;
}

function normalizeDayMedBuff(raw: unknown): DayMedBuff | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.itemId !== 'string' || typeof r.itemName !== 'string') return null;
  const successBonus =
    typeof r.successBonus === 'number' && Number.isFinite(r.successBonus)
      ? Math.max(0, r.successBonus)
      : 0;
  const enCostMultiplier =
    typeof r.enCostMultiplier === 'number' &&
    Number.isFinite(r.enCostMultiplier) &&
    r.enCostMultiplier > 0
      ? r.enCostMultiplier
      : 1;
  return {
    itemId: r.itemId,
    itemName: r.itemName,
    successBonus,
    enCostMultiplier,
    guaranteeSuccess: Boolean(r.guaranteeSuccess),
  };
}

function deleteNonPositiveEntries(record: Record<string, number>): void {
  for (const key of Object.keys(record)) {
    const val = record[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
      delete record[key];
    }
  }
}

function isAutoSupplyEnabledForNormalizedState(state: GameState, itemId: string): boolean {
  const sold = state.sold[itemId] || 0;
  return (
    (sold >= SUPPLY_CONFIG.autoMorningUnlockSold && Boolean(state.autoMorning[itemId])) ||
    (sold >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold && Boolean(state.autoRealtime[itemId]))
  );
}

function cleanupNormalizedInventory(state: GameState): void {
  for (const key of Object.keys(state.inv)) {
    const val = state.inv[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
      if (isAutoSupplyEnabledForNormalizedState(state, key)) {
        state.inv[key] = 0;
      } else {
        delete state.inv[key];
      }
    }
  }
}

/**
 * 読み込んだ状態オブジェクトを最新スキーマへ正規化・整合補正する（v2専用）。
 */
export function normalizeState(raw: unknown): GameState {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const r = raw as Record<string, unknown>;

  const rawDebt =
    typeof r.debt === 'number' && Number.isFinite(r.debt)
      ? Math.max(0, Math.round(r.debt))
      : base.debt;
  const debtCleared = Boolean(r.debtCleared) || rawDebt === 0;
  const debt = debtCleared ? 0 : rawDebt;
  const debtDueDay =
    typeof r.debtDueDay === 'number' &&
    Number.isFinite(r.debtDueDay) &&
    Number.isInteger(r.debtDueDay) &&
    r.debtDueDay > 0
      ? Math.floor(r.debtDueDay)
      : DEBT_CONFIG.dueDay;
  const debtRepaidOnDay =
    debtCleared &&
    typeof r.debtRepaidOnDay === 'number' &&
    Number.isFinite(r.debtRepaidOnDay) &&
    Number.isInteger(r.debtRepaidOnDay) &&
    r.debtRepaidOnDay > 0
      ? Math.floor(r.debtRepaidOnDay)
      : null;
  const debtEarlyBonusClaimed = Boolean(r.debtEarlyBonusClaimed);
  const end = Boolean(r.end);
  const gateStage: GateStage = end
    ? 5
    : debtCleared
      ? normalizeGateStage(r.gateStage)
      : 0;

  let gateRepair: GameState['gateRepair'] = { creditsPaid: 0, partsDelivered: [] };
  if (debtCleared && gateStage < 5) {
    const nextStage = GATE_STAGES.find((entry) => entry.stage === gateStage + 1);
    const rawGateRepair =
      r.gateRepair && typeof r.gateRepair === 'object' && !Array.isArray(r.gateRepair)
        ? (r.gateRepair as Record<string, unknown>)
        : null;
    const rawCreditsPaid = rawGateRepair?.creditsPaid;
    const creditsPaid =
      nextStage && typeof rawCreditsPaid === 'number' && Number.isFinite(rawCreditsPaid)
        ? Math.max(0, Math.min(nextStage.cost, Math.floor(rawCreditsPaid)))
        : 0;
    const rawPartsDelivered = Array.isArray(rawGateRepair?.partsDelivered)
      ? rawGateRepair.partsDelivered
      : [];
    gateRepair = {
      creditsPaid,
      partsDelivered: nextStage
        ? nextStage.parts.map((part, idx) => {
            const rawVal = rawPartsDelivered[idx];
            if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) return 0;
            return Math.max(0, Math.min(part.qty, Math.floor(rawVal)));
          })
        : [],
    };
  }

  const state: GameState = {
    ...base,
    version: SCHEMA_VERSION,
    day:
      typeof r.day === 'number' && Number.isFinite(r.day) && r.day >= 1
        ? Math.floor(r.day)
        : base.day,
    cr:
      typeof r.cr === 'number' && Number.isFinite(r.cr)
        ? Math.max(0, Math.round(r.cr))
        : base.cr,
    debt,
    debtCleared,
    debtDueDay,
    debtRepaidOnDay,
    debtEarlyBonusClaimed,
    gateStage,
    gateRepair,
    end,
    clearDay:
      typeof r.clearDay === 'number' && Number.isFinite(r.clearDay) && r.clearDay >= 1
        ? Math.floor(r.clearDay)
        : null,
    total:
      typeof r.total === 'number' && Number.isFinite(r.total)
        ? Math.max(0, Math.round(r.total))
        : base.total,
    totalRebuilds:
      typeof r.totalRebuilds === 'number' && Number.isFinite(r.totalRebuilds)
        ? Math.max(0, Math.floor(r.totalRebuilds))
        : 0,
    traderBeacon: Boolean(r.traderBeacon),
    tp:
      typeof r.tp === 'number' && Number.isFinite(r.tp)
        ? Math.max(0, Math.floor(r.tp))
        : 0,
    nextDayMaxEnBonus:
      typeof r.nextDayMaxEnBonus === 'number' && Number.isFinite(r.nextDayMaxEnBonus)
        ? Math.max(0, Math.floor(r.nextDayMaxEnBonus))
        : 0,
    dayMedBuff: normalizeDayMedBuff(r.dayMedBuff),
    mutOff: Boolean(r.mutOff),
    droneOff: Boolean(r.droneOff),
    dayExp:
      typeof r.dayExp === 'number' && Number.isFinite(r.dayExp)
        ? Math.max(0, Math.round(r.dayExp))
        : 0,
    dayRev:
      typeof r.dayRev === 'number' && Number.isFinite(r.dayRev)
        ? Math.max(0, Math.round(r.dayRev))
        : 0,
    bestDayRev:
      typeof r.bestDayRev === 'number' && Number.isFinite(r.bestDayRev)
        ? Math.max(0, Math.round(r.bestDayRev))
        : 0,
  };

  // 常設店舗解放状態
  const rawShops =
    r.unlockedShops && typeof r.unlockedShops === 'object' && !Array.isArray(r.unlockedShops)
      ? (r.unlockedShops as Record<string, unknown>)
      : null;
  for (const shop of SHOP_CONFIG) {
    state.unlockedShops[shop.id] = shop.id === 'junk' ? true : Boolean(rawShops?.[shop.id]);
  }

  // 常設市場の日次在庫（0も売り切れ状態として保持する）
  const rawMarketStock = normalizeItemRecord<number>(r.marketStock, (v) => {
    if (v === null || v === '' || typeof v === 'boolean') return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    const floored = Math.floor(n);
    if (floored < 0) return undefined;
    return Math.min(999999, floored);
  });
  const defaultMarketStock = getMarketDailyStock(state);
  const marketStock: Record<string, number> = {};
  for (const item of ITEMS) {
    if (item.source !== 'shop' || !item.shopId || !isShopUnlocked(state, item.shopId)) {
      continue;
    }
    marketStock[item.id] = Object.prototype.hasOwnProperty.call(rawMarketStock, item.id)
      ? rawMarketStock[item.id]
      : defaultMarketStock;
  }
  state.marketStock = marketStock;

  // 設備レベル
  const rawLv =
    r.lv && typeof r.lv === 'object' && !Array.isArray(r.lv)
      ? (r.lv as Record<string, unknown>)
      : null;
  for (const fac of FACILITIES) {
    const v = rawLv?.[fac.id];
    state.lv[fac.id] =
      typeof v === 'number' && Number.isInteger(v)
        ? Math.max(0, Math.min(fac.costs.length, v))
        : 0;
  }

  // 自動生産ユニット
  const rawProducers =
    r.autoProducers && typeof r.autoProducers === 'object' && !Array.isArray(r.autoProducers)
      ? (r.autoProducers as Record<string, unknown>)
      : null;
  const rawProducerEnabled =
    r.autoProducerEnabled &&
    typeof r.autoProducerEnabled === 'object' &&
    !Array.isArray(r.autoProducerEnabled)
      ? (r.autoProducerEnabled as Record<string, unknown>)
      : null;
  for (const producer of AUTO_PRODUCERS) {
    const count = rawProducers?.[producer.id];
    state.autoProducers[producer.id] =
      typeof count === 'number' && Number.isFinite(count)
        ? Math.max(0, Math.min(producer.maxCount, Math.floor(count)))
        : 0;
    const enabled = rawProducerEnabled?.[producer.id];
    state.autoProducerEnabled[producer.id] = typeof enabled === 'boolean' ? enabled : true;
  }

  // TP恒久強化
  const rawTpLv =
    r.tpLv && typeof r.tpLv === 'object' && !Array.isArray(r.tpLv)
      ? (r.tpLv as Record<string, unknown>)
      : null;
  for (const upgrade of TP_UPGRADES) {
    const v = rawTpLv?.[upgrade.id];
    state.tpLv[upgrade.id] =
      typeof v === 'number' && Number.isInteger(v)
        ? Math.max(0, Math.min(upgrade.maxLevel, v))
        : 0;
  }

  // ENクランプ
  const maxEn = getDailyEnergyMax(state);
  const rawEn =
    typeof r.en === 'number' && Number.isFinite(r.en) ? Math.max(0, Math.floor(r.en)) : base.en;
  state.en = Math.min(rawEn, maxEn);

  // 店の賑わい
  state.bustle =
    typeof r.bustle === 'number' && Number.isFinite(r.bustle)
      ? Math.max(BUSTLE_CONFIG.bustleMin, Math.min(BUSTLE_CONFIG.bustleMax, r.bustle))
      : 0;
  state.boomDaysLeft =
    typeof r.boomDaysLeft === 'number' && Number.isFinite(r.boomDaysLeft)
      ? Math.max(0, Math.floor(r.boomDaysLeft))
      : 0;
  if (state.boomDaysLeft > 0) {
    state.bustle = BUSTLE_CONFIG.bustleMax;
  }
  if (Array.isArray(r.daySoldGenres)) {
    const soldGenreSet = new Set<GenreId>();
    for (const g of r.daySoldGenres) {
      if (typeof g === 'string' && getGenre(g as GenreId)) {
        soldGenreSet.add(g as GenreId);
      }
    }
    state.daySoldGenres = GENRES.map((g) => g.id).filter((id) => soldGenreSet.has(id));
  }

  // 銀河ニュース（4ステート）
  if (typeof r.news === 'string' && newsMap.has(r.news)) {
    state.news = getNews(r.news).id;
  }
  state.newsPhase =
    typeof r.newsPhase === 'string' && VALID_NEWS_PHASES.has(r.newsPhase)
      ? (r.newsPhase as NewsPhase)
      : getNews(state.news).phase;
  state.newsDaysLeft =
    typeof r.newsDaysLeft === 'number' && Number.isFinite(r.newsDaysLeft) && r.newsDaysLeft >= 1
      ? Math.floor(r.newsDaysLeft)
      : INITIAL_STATE_CONFIG.initialNewsDaysLeft;
  state.nextNewsId =
    typeof r.nextNewsId === 'string' && newsMap.has(r.nextNewsId) ? r.nextNewsId : null;
  state.newsHistory = Array.isArray(r.newsHistory)
    ? r.newsHistory
        .filter((id): id is string => typeof id === 'string' && newsMap.has(id))
        .slice(-NEWS_CONFIG.historySize)
    : [];

  // アイテム関連マップ（在庫0自動消滅・自動補充ONの倉庫枠は維持）
  const sumNum = (a: number, b: number): number => a + b;
  const orBool = (a: boolean, b: boolean): boolean => a || b;
  const maxNum = (a: number, b: number): number => Math.max(a, b);
  const normalizePositiveQty = (v: unknown): number | undefined => {
    if (v === null || v === '' || typeof v === 'boolean') return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    const floored = Math.floor(n);
    return floored > 0 ? floored : undefined;
  };
  const normalizeNonNegativeQty = (v: unknown): number | undefined => {
    if (v === null || v === '' || typeof v === 'boolean') return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    const floored = Math.floor(n);
    return floored >= 0 ? floored : undefined;
  };

  state.inv = normalizeItemRecord<number>(r.inv, normalizeNonNegativeQty, sumNum);
  state.overflowDock = normalizeItemRecord<number>(r.overflowDock, normalizePositiveQty, sumNum);
  state.disc = normalizeItemRecord<1>(r.disc, (v) => (v ? 1 : undefined), () => 1);
  state.sold = normalizeItemRecord<number>(r.sold, normalizePositiveQty, sumNum);

  // 自動仕入れ設定
  state.autoMorning = normalizeItemRecord<boolean>(
    r.autoMorning,
    (v) => (v ? true : undefined),
    orBool
  );
  state.autoRealtime = normalizeItemRecord<boolean>(
    r.autoRealtime,
    (v) => (v ? true : undefined),
    orBool
  );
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
  state.autoShelfLock = normalizeItemRecord<boolean>(
    r.autoShelfLock,
    (v) => (v ? true : undefined),
    orBool
  );

  // 定期行商
  const rawTrader =
    r.trader && typeof r.trader === 'object' && !Array.isArray(r.trader)
      ? (r.trader as Record<string, unknown>)
      : null;
  const normalizeIdList = (rawList: unknown): string[] => {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set<string>();
    for (const entry of rawList) {
      const id = resolveValidItemId(entry);
      if (id) seen.add(id);
    }
    return [...seen];
  };
  const rawActiveRoutes = Array.isArray(rawTrader?.activeRoutes)
    ? Array.from(
        new Set(
          rawTrader.activeRoutes.filter(
            (route): route is TraderRoute => route === 'e1' || route === 'e2'
          )
        )
      )
    : [];
  let traderRoute: TraderRoute | null =
    rawTrader?.route === 'e1' || rawTrader?.route === 'e2' ? rawTrader.route : null;
  if (traderRoute && !rawActiveRoutes.includes(traderRoute)) {
    rawActiveRoutes.unshift(traderRoute);
  } else if (!traderRoute && rawActiveRoutes.length > 0) {
    traderRoute = rawActiveRoutes[0];
  }

  const hasActiveTrader = state.traderBeacon && rawActiveRoutes.length > 0;
  const traderStock = hasActiveTrader
    ? normalizeItemRecord<number>(
        rawTrader?.stock,
        (v) => {
          const n = Math.floor(Number(v));
          return Number.isFinite(n) && n > 0 ? Math.min(999999, n) : undefined;
        },
        sumNum
      )
    : {};
  const traderBargainIds = hasActiveTrader
    ? normalizeIdList(rawTrader?.bargainIds).filter((id) => id in traderStock)
    : [];
  const traderPrices = hasActiveTrader
    ? normalizeItemRecord<number>(rawTrader?.prices, (v) => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n > 0 ? n : undefined;
      })
    : {};
  const rawNextArrivalDay = rawTrader?.nextArrivalDay;
  const rawArrivalCount = rawTrader?.arrivalCount;
  const rawGreetingIndex = rawTrader?.greetingIndex;

  state.trader = {
    nextArrivalDay: !state.traderBeacon
      ? 0
      : typeof rawNextArrivalDay === 'number' &&
          Number.isInteger(rawNextArrivalDay) &&
          rawNextArrivalDay >= 0
        ? rawNextArrivalDay
        : state.day + getTraderCycleDays(state) - 1,
    arrivalCount:
      typeof rawArrivalCount === 'number' && Number.isFinite(rawArrivalCount)
        ? Math.max(0, Math.min(1000000, Math.floor(rawArrivalCount)))
        : 0,
    route: hasActiveTrader ? traderRoute : null,
    activeRoutes: hasActiveTrader ? rawActiveRoutes : [],
    stock: traderStock,
    bargainIds: traderBargainIds,
    prices: traderPrices,
    lastItemIds: normalizeIdList(rawTrader?.lastItemIds),
    greetingIndex:
      typeof rawGreetingIndex === 'number' && Number.isFinite(rawGreetingIndex)
        ? Math.max(0, Math.floor(rawGreetingIndex))
        : 0,
  };

  // サルベージミッション・探索経験値・発見済素材・探索方針・ターゲット
  state.salvageExp =
    typeof r.salvageExp === 'number' && Number.isFinite(r.salvageExp)
      ? Math.max(0, Math.floor(r.salvageExp))
      : 0;
  state.salvageDiscovered = normalizeItemRecord<1>(
    r.salvageDiscovered,
    (v) => (v ? 1 : undefined),
    () => 1
  );

  const validZoneSet = new Set<SalvageZoneId>(VALID_SALVAGE_ZONES);
  const rawMissions = Array.isArray(r.salvageMissions) ? r.salvageMissions : [];
  state.salvageMissions = rawMissions
    .filter(
      (mission): mission is Record<string, unknown> =>
        Boolean(mission) && typeof mission === 'object' && !Array.isArray(mission)
    )
    .filter((mission) => {
      const zoneId = mission.zoneId as SalvageZoneId;
      const pendingReward = Boolean(mission.rewardResolved && resolveValidItemId(mission.rewardItemId));
      return (
        validZoneSet.has(zoneId) &&
        Number.isInteger(mission.launchedDay) &&
        Number.isInteger(mission.arrivalDay) &&
        Number(mission.launchedDay) >= 1 &&
        Number(mission.arrivalDay) > Number(mission.launchedDay) &&
        (Number(mission.arrivalDay) >= state.day || pendingReward)
      );
    })
    .map((mission) => {
      const zoneId = mission.zoneId as SalvageZoneId;
      const resolvedId =
        mission.rewardResolved && resolveValidItemId(mission.rewardItemId)
          ? resolveValidItemId(mission.rewardItemId)
          : null;
      const rawQty = Number(mission.rewardQty);
      const rewardQty =
        Number.isFinite(rawQty) && rawQty >= 1 ? Math.min(999999, Math.floor(rawQty)) : 1;
      const policy: SalvagePolicy = mission.policy === 'deep' ? 'deep' : 'normal';
      const rawTargetId =
        policy === 'normal' && typeof mission.targetItemId === 'string'
          ? resolveValidItemId(mission.targetItemId)
          : null;
      const targetItemId =
        rawTargetId && isValidSalvageTargetItem(zoneId, rawTargetId) ? rawTargetId : null;
      return {
        zoneId,
        policy,
        targetItemId,
        launchedDay: Number(mission.launchedDay),
        arrivalDay: Number(mission.arrivalDay),
        rewardResolved: Boolean(resolvedId),
        rewardItemId: resolvedId,
        rewardQty,
      };
    })
    .slice(0, getSalvageMaxSlots(state));

  const rawCounts =
    r.salvageCounts && typeof r.salvageCounts === 'object' && !Array.isArray(r.salvageCounts)
      ? (r.salvageCounts as Record<string, unknown>)
      : null;
  const rawPolicies =
    r.salvagePolicies && typeof r.salvagePolicies === 'object' && !Array.isArray(r.salvagePolicies)
      ? (r.salvagePolicies as Record<string, unknown>)
      : null;
  const rawTargets =
    r.salvageTargets && typeof r.salvageTargets === 'object' && !Array.isArray(r.salvageTargets)
      ? (r.salvageTargets as Record<string, unknown>)
      : null;
  const rawAutoDispatch =
    r.salvageAutoDispatch &&
    typeof r.salvageAutoDispatch === 'object' &&
    !Array.isArray(r.salvageAutoDispatch)
      ? (r.salvageAutoDispatch as Record<string, unknown>)
      : null;
  for (const zoneId of VALID_SALVAGE_ZONES) {
    const c = rawCounts?.[zoneId];
    state.salvageCounts[zoneId] =
      typeof c === 'number' && Number.isFinite(c) ? Math.max(0, Math.floor(c)) : 0;
    state.salvagePolicies[zoneId] = rawPolicies?.[zoneId] === 'deep' ? 'deep' : 'normal';
    const rawTarget = rawTargets?.[zoneId];
    state.salvageTargets[zoneId] =
      typeof rawTarget === 'string' &&
      isValidSalvageTargetItem(zoneId, rawTarget) &&
      Boolean(state.salvageDiscovered[rawTarget])
        ? rawTarget
        : null;
    const isDispatched = state.salvageMissions.some((mission) => mission.zoneId === zoneId);
    state.salvageAutoDispatch[zoneId] = isDispatched ? Boolean(rawAutoDispatch?.[zoneId]) : false;
  }

  // 棚スロット
  const targetShelfLen = INITIAL_STATE_CONFIG.baseShelfSlots + (state.lv.shelf || 0);
  const rawShelf = Array.isArray(r.shelf) ? r.shelf : [];
  state.shelf = rawShelf.map((slot) => {
    const s = slot && typeof slot === 'object' ? (slot as Record<string, unknown>) : null;
    const id = resolveValidItemId(s?.id);
    const q = id ? Math.max(0, Math.floor(Number(s?.q) || 0)) : 0;
    return { id, q };
  });

  // 同一商品が複数スロットに重複していた場合は先頭スロットへ統合
  const dedupedShelfIds = new Map<string, number>();
  for (let i = 0; i < state.shelf.length; i += 1) {
    const slot = state.shelf[i];
    if (!slot.id) continue;
    const firstIdx = dedupedShelfIds.get(slot.id);
    if (firstIdx !== undefined) {
      state.shelf[firstIdx].q += slot.q;
      state.shelf[i] = { id: null, q: 0 };
    } else {
      dedupedShelfIds.set(slot.id, i);
    }
  }

  while (state.shelf.length > targetShelfLen) {
    const removed = state.shelf.pop();
    if (removed?.id && removed.q > 0) {
      state.inv[removed.id] = (state.inv[removed.id] || 0) + removed.q;
    }
  }
  while (state.shelf.length < targetShelfLen) {
    state.shelf.push({ id: null, q: 0 });
  }

  // 棚にあるアイテムが倉庫にも残っていれば棚へ統合し倉庫から削除
  for (const slot of state.shelf) {
    if (slot.id && Object.prototype.hasOwnProperty.call(state.inv, slot.id)) {
      slot.q += state.inv[slot.id];
      delete state.inv[slot.id];
    }
  }

  cleanupNormalizedInventory(state);
  deleteNonPositiveEntries(state.overflowDock);

  // ログ
  if (Array.isArray(r.log)) {
    state.log = r.log
      .filter(
        (entry): entry is { t: string; c?: unknown } =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as { t?: unknown }).t === 'string'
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
