/**
 * ゲーム状態の初期化・正規化・永続化（localStorage・v2）。
 */
import {
  BONUS_BANQUET_CONFIG,
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  GATE_MAX_STAGE,
  GATE_STAGES,
  INITIAL_STATE_CONFIG,
  NEWS_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SCHEMA_VERSION,
  SHELF_STREAK_CONFIG,
  SHOP_CONFIG,
  STORAGE_KEY,
  SUPPLY_CONFIG,
  UI_CONFIG,
  WORKSHOP_LEVEL_CONFIG,
} from '../config/balance.ts';
import {
  AUTO_PRODUCERS,
  FACILITIES,
  ITEMS,
  getItem,
  getNews,
  newsMap,
} from '../data/registry.ts';
import { isStoryBeatId } from '../data/stories.ts';
import type {
  AutoProducerId,
  AutoShelfOverride,
  BonusProgressState,
  DayFoodBuff,
  DayMedBuff,
  DroneProtectConfig,
  DroneRebuildProtectMode,
  FacilityId,
  GameState,
  GateStage,
  LogTone,
  NewsPhase,
  SalvagePolicy,
  SalvageZoneId,
  ShelfSlot,
  ShopId,
  StorageLike,
  StoryBeatId,
  TraderRoute,
  WorkshopGrowthKey,
} from '../types.ts';
import { cleanupZeroInventory } from './inventory.ts';
import { appendLog } from './log.ts';
import {
  getDailyEnergyMax,
  getMarketDailyStock,
  getNeedWorkshopTp,
  getSalvageMaxSlots,
  getTraderCycleDays,
  isShopUnlocked,
  isValidSalvageTargetItem,
} from './selectors.ts';

const VALID_LOG_TONES: ReadonlySet<string> = new Set(['', 'sys', 'unl', 'mut', 'news']);
const VALID_NEWS_PHASES: ReadonlySet<string> = new Set(['calm', 'rumor', 'active', 'surprise']);
const VALID_SALVAGE_ZONES: readonly SalvageZoneId[] = ['f1', 'f2', 'f3'];
const VALID_WORKSHOP_GROWTH_KEY_SET: ReadonlySet<string> = new Set(
  WORKSHOP_LEVEL_CONFIG.growthBagKeys
);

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
    shelfStreak: {},
    unlockedShops,
    marketStock: {},
    traderBeacon: false,
    lv,
    autoProducers,
    autoProducerEnabled,
    workshopLevel: 0,
    workshopExp: 0,
    dayWorkshopTp: 0,
    rebuildTpRemainder: 0,
    workshopGrowthCounts: {
      enEfficiency: 0,
      successRate: 0,
      mutationRate: 0,
      reputation: 0,
    },
    workshopGrowthBag: [],
    en: REBUILD_ENERGY_CONFIG.baseMaxEn,
    nextDayMaxEnBonus: 0,
    dayMedBuff: null,
    dayFoodBuff: null,
    bustle: 0,
    boomDaysLeft: 0,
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
    salvageReturnedCounts: { f1: 0, f2: 0, f3: 0 },
    salvageDiscovered: {},
    salvagePolicies: { f1: 'normal', f2: 'normal', f3: 'normal' },
    salvageTargets: { f1: null, f2: null, f3: null },
    autoMorning: {},
    autoRealtime: {},
    autoMorningQty: {},
    autoRealtimeQty: {},
    autoShelfOverride: {},
    mutOff: false,
    droneOff: false,
    droneProtect: { gateParts: true, rebuildable: 'efficient' },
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

// ===========================================================================
// プリミティブ正規化ヘルパー
// ===========================================================================

function asRecord(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

function toNonNegInt(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(0, Math.floor(raw))
    : fallback;
}

function toNonNegRounded(raw: unknown, fallback = 0): number {
  return typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(0, Math.round(raw))
    : fallback;
}

function toClampedInt(
  raw: unknown,
  min: number,
  max: number,
  fallback = min,
  integerOnly = false
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  if (integerOnly && !Number.isInteger(raw)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(raw)));
}

function toPositiveIntOrNull(
  raw: unknown,
  fallback: number | null,
  integerOnly = false
): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) return fallback;
  if (integerOnly && !Number.isInteger(raw)) return fallback;
  return Math.floor(raw);
}

function parseCoercedInt(raw: unknown): number | undefined {
  if (raw === null || raw === '' || typeof raw === 'boolean') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.floor(n) : undefined;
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
  const record = asRecord(rawRecord);
  if (!record) return result;
  for (const [key, val] of Object.entries(record)) {
    const id = resolveValidItemId(key);
    if (!id) continue;
    const nextVal = transformValue(val);
    if (nextVal !== undefined) {
      result[id] = id in result && mergeValue ? mergeValue(result[id], nextVal) : nextVal;
    }
  }
  return result;
}

function normalizeIdList(rawList: unknown): string[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  for (const entry of rawList) {
    const id = resolveValidItemId(entry);
    if (id) seen.add(id);
  }
  return [...seen];
}

function normalizeGateStage(raw: unknown): GateStage {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= GATE_MAX_STAGE) {
    return raw as GateStage;
  }
  return 0;
}

function normalizeDayMedBuff(raw: unknown): DayMedBuff | null {
  const r = asRecord(raw);
  if (!r) return null;
  const successBonus =
    typeof r.successBonus === 'number' && Number.isFinite(r.successBonus)
      ? Math.min(REBUILD_CONFIG.maxDayMedBuffBonus, Math.max(0, r.successBonus))
      : 0;
  if (successBonus <= 0) return null;
  return { successBonus };
}

function normalizeDayFoodBuff(raw: unknown): DayFoodBuff | null {
  const r = asRecord(raw);
  if (!r) return null;
  const customerBonus =
    typeof r.customerBonus === 'number' && Number.isFinite(r.customerBonus)
      ? Math.min(BUSTLE_CONFIG.maxDayFoodCustomerBonus, Math.max(0, r.customerBonus))
      : 0;
  const buyProbBonus =
    typeof r.buyProbBonus === 'number' && Number.isFinite(r.buyProbBonus)
      ? Math.min(BUSTLE_CONFIG.maxDayFoodBuyProbBonus, Math.max(0, r.buyProbBonus))
      : 0;
  if (customerBonus <= 0 && buyProbBonus <= 0) return null;
  return { customerBonus, buyProbBonus };
}

function deleteNonPositiveEntries(record: Record<string, number>): void {
  for (const key of Object.keys(record)) {
    const val = record[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
      delete record[key];
    }
  }
}



// ===========================================================================
// ドメイン別サブ正規化関数
// ===========================================================================

function normalizeDebtAndGate(
  r: Record<string, unknown>,
  baseDebt: number
): Pick<
  GameState,
  | 'debt'
  | 'debtCleared'
  | 'debtDueDay'
  | 'debtRepaidOnDay'
  | 'debtEarlyBonusClaimed'
  | 'gateStage'
  | 'gateRepair'
  | 'end'
> {
  const rawDebt = toNonNegRounded(r.debt, baseDebt);
  const debtCleared = Boolean(r.debtCleared) || rawDebt === 0;
  const debt = debtCleared ? 0 : rawDebt;
  const debtDueDay = toPositiveIntOrNull(r.debtDueDay, DEBT_CONFIG.dueDay, true) ?? DEBT_CONFIG.dueDay;
  const debtRepaidOnDay = debtCleared ? toPositiveIntOrNull(r.debtRepaidOnDay, null, true) : null;
  const debtEarlyBonusClaimed = Boolean(r.debtEarlyBonusClaimed);
  const end = Boolean(r.end);
  const gateStage: GateStage = end
    ? GATE_MAX_STAGE
    : debtCleared
      ? normalizeGateStage(r.gateStage)
      : 0;

  let gateRepair: GameState['gateRepair'] = { creditsPaid: 0, partsDelivered: [] };
  if (debtCleared && gateStage < GATE_MAX_STAGE) {
    const nextStage = GATE_STAGES.find((entry) => entry.stage === gateStage + 1);
    const rawGateRepair = asRecord(r.gateRepair);
    const creditsPaid = nextStage
      ? toClampedInt(rawGateRepair?.creditsPaid, 0, nextStage.cost, 0)
      : 0;
    const rawPartsDelivered = Array.isArray(rawGateRepair?.partsDelivered)
      ? rawGateRepair.partsDelivered
      : [];
    gateRepair = {
      creditsPaid,
      partsDelivered: nextStage
        ? nextStage.parts.map((part, idx) => toClampedInt(rawPartsDelivered[idx], 0, part.qty, 0))
        : [],
    };
  }

  return {
    debt,
    debtCleared,
    debtDueDay,
    debtRepaidOnDay,
    debtEarlyBonusClaimed,
    gateStage,
    gateRepair,
    end,
  };
}

function normalizeMarketAndFacilities(
  r: Record<string, unknown>,
  state: GameState,
  baseEn: number
): void {
  // 常設店舗解放状態
  const rawShops = asRecord(r.unlockedShops);
  for (const shop of SHOP_CONFIG) {
    state.unlockedShops[shop.id] = shop.id === 'junk' ? true : Boolean(rawShops?.[shop.id]);
  }

  // 常設市場の日次在庫（0も売り切れ状態として保持する）
  const rawMarketStock = normalizeItemRecord<number>(r.marketStock, (v) => {
    const floored = parseCoercedInt(v);
    if (floored === undefined || floored < 0) return undefined;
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
  const rawLv = asRecord(r.lv);
  for (const fac of FACILITIES) {
    state.lv[fac.id] = toClampedInt(rawLv?.[fac.id], 0, fac.costs.length, 0, true);
  }

  // 自動生産ユニット
  const rawProducers = asRecord(r.autoProducers);
  const rawProducerEnabled = asRecord(r.autoProducerEnabled);
  for (const producer of AUTO_PRODUCERS) {
    state.autoProducers[producer.id] = toClampedInt(
      rawProducers?.[producer.id],
      0,
      producer.maxCount,
      0
    );
    const enabled = rawProducerEnabled?.[producer.id];
    state.autoProducerEnabled[producer.id] = typeof enabled === 'boolean' ? enabled : true;
  }

  // 工房レベル成長
  const bagKeys = WORKSHOP_LEVEL_CONFIG.growthBagKeys;
  const bagSize = bagKeys.length;
  const rawBag: WorkshopGrowthKey[] = [];
  if (Array.isArray(r.workshopGrowthBag)) {
    const seenKeys = new Set<WorkshopGrowthKey>();
    for (const entry of r.workshopGrowthBag) {
      if (
        typeof entry === 'string' &&
        VALID_WORKSHOP_GROWTH_KEY_SET.has(entry) &&
        !seenKeys.has(entry as WorkshopGrowthKey)
      ) {
        const key = entry as WorkshopGrowthKey;
        seenKeys.add(key);
        rawBag.push(key);
      }
    }
  }

  if (state.workshopLevel <= 0) {
    for (const key of bagKeys) {
      state.workshopGrowthCounts[key] = 0;
    }
    state.workshopGrowthBag = [];
  } else {
    const rawGrowthCounts = asRecord(r.workshopGrowthCounts);
    const fullCycles = Math.floor(state.workshopLevel / bagSize);
    const remainder = state.workshopLevel % bagSize;
    const maxPerKey = fullCycles + (remainder > 0 ? 1 : 0);

    for (const key of bagKeys) {
      const rawCount = toNonNegInt(rawGrowthCounts?.[key], 0);
      state.workshopGrowthCounts[key] = Math.max(fullCycles, Math.min(maxPerKey, rawCount));
    }

    if (remainder === 0) {
      state.workshopGrowthBag = [];
    } else {
      let currentSum = bagKeys.reduce((acc, key) => acc + state.workshopGrowthCounts[key], 0);
      const rawBagSet = new Set(rawBag);

      if (currentSum > state.workshopLevel) {
        const reduceOrder = [
          ...bagKeys.filter((key) => rawBagSet.has(key)),
          ...[...bagKeys].reverse().filter((key) => !rawBagSet.has(key)),
        ];
        for (const key of reduceOrder) {
          if (currentSum <= state.workshopLevel) break;
          if (state.workshopGrowthCounts[key] > fullCycles) {
            state.workshopGrowthCounts[key] -= 1;
            currentSum -= 1;
          }
        }
      } else if (currentSum < state.workshopLevel) {
        const raiseOrder = [
          ...bagKeys.filter((key) => !rawBagSet.has(key)),
          ...bagKeys.filter((key) => rawBagSet.has(key)),
        ];
        for (const key of raiseOrder) {
          if (currentSum >= state.workshopLevel) break;
          if (state.workshopGrowthCounts[key] < maxPerKey) {
            state.workshopGrowthCounts[key] += 1;
            currentSum += 1;
          }
        }
      }

      const remainingInCycle = new Set(
        bagKeys.filter((key) => state.workshopGrowthCounts[key] === fullCycles)
      );
      state.workshopGrowthBag = rawBag.filter((key) => remainingInCycle.has(key));
    }
  }

  // ENクランプ
  const maxEn = getDailyEnergyMax(state);
  state.en = Math.min(toNonNegInt(r.en, baseEn), maxEn);
}

function normalizeBustleAndNews(r: Record<string, unknown>, state: GameState): void {
  state.bustle =
    typeof r.bustle === 'number' && Number.isFinite(r.bustle)
      ? Math.max(BUSTLE_CONFIG.bustleMin, Math.min(BUSTLE_CONFIG.bustleMax, r.bustle))
      : 0;
  state.boomDaysLeft = toNonNegInt(r.boomDaysLeft, 0);
  if (state.boomDaysLeft > 0) {
    state.bustle = BUSTLE_CONFIG.bustleMax;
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
    toPositiveIntOrNull(r.newsDaysLeft, INITIAL_STATE_CONFIG.initialNewsDaysLeft) ??
    INITIAL_STATE_CONFIG.initialNewsDaysLeft;
  state.nextNewsId =
    typeof r.nextNewsId === 'string' && newsMap.has(r.nextNewsId) ? r.nextNewsId : null;
  state.newsHistory = Array.isArray(r.newsHistory)
    ? r.newsHistory
        .filter((id): id is string => typeof id === 'string' && newsMap.has(id))
        .slice(-NEWS_CONFIG.historySize)
    : [];
}

function normalizeInventoryMaps(r: Record<string, unknown>, state: GameState): void {
  const sumNum = (a: number, b: number): number => a + b;
  const orBool = (a: boolean, b: boolean): boolean => a || b;
  const maxNum = (a: number, b: number): number => Math.max(a, b);
  const normalizePositiveQty = (v: unknown): number | undefined => {
    const floored = parseCoercedInt(v);
    return floored !== undefined && floored > 0 ? floored : undefined;
  };
  const normalizeNonNegativeQty = (v: unknown): number | undefined => {
    const floored = parseCoercedInt(v);
    return floored !== undefined && floored >= 0 ? floored : undefined;
  };
  const normalizeAutoQty = (v: unknown): number | undefined => {
    const floored = parseCoercedInt(v);
    if (floored === undefined) return undefined;
    return Math.max(SUPPLY_CONFIG.minTargetQty, Math.min(SUPPLY_CONFIG.maxTargetQty, floored));
  };

  state.inv = normalizeItemRecord<number>(r.inv, normalizeNonNegativeQty, sumNum);
  state.overflowDock = normalizeItemRecord<number>(r.overflowDock, normalizePositiveQty, sumNum);
  state.disc = normalizeItemRecord<1>(r.disc, (v) => (v ? 1 : undefined), () => 1);
  state.sold = normalizeItemRecord<number>(r.sold, normalizePositiveQty, sumNum);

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
  state.autoMorningQty = normalizeItemRecord<number>(r.autoMorningQty, normalizeAutoQty, maxNum);
  state.autoRealtimeQty = normalizeItemRecord<number>(r.autoRealtimeQty, normalizeAutoQty, maxNum);
  state.autoShelfOverride = normalizeItemRecord<AutoShelfOverride>(
    r.autoShelfOverride,
    (v) => (v === 'lock' || v === 'allow' ? v : undefined)
  );
  state.shelfStreak = normalizeItemRecord<number>(
    r.shelfStreak,
    (v) => {
      const floored = parseCoercedInt(v);
      if (floored === undefined || floored <= 0) return undefined;
      return Math.min(SHELF_STREAK_CONFIG.maxStreakDays, floored);
    },
    maxNum
  );
}

function normalizeTrader(rawTraderValue: unknown, state: GameState): GameState['trader'] {
  const rawTrader = asRecord(rawTraderValue);
  const sumNum = (a: number, b: number): number => a + b;
  const rawActiveRoutes = Array.isArray(rawTrader?.activeRoutes)
    ? Array.from(
        new Set(
          rawTrader.activeRoutes.filter(
            (route): route is TraderRoute => route === 'e1' || route === 'e2'
          )
        )
      )
    : [];
  const rawLegacyRoute: TraderRoute | null =
    rawTrader?.route === 'e1' || rawTrader?.route === 'e2' ? rawTrader.route : null;
  if (rawLegacyRoute && !rawActiveRoutes.includes(rawLegacyRoute)) {
    rawActiveRoutes.push(rawLegacyRoute);
  }
  const traderRoute: TraderRoute | null = rawActiveRoutes[rawActiveRoutes.length - 1] ?? null;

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

  return {
    nextArrivalDay: !state.traderBeacon
      ? 0
      : typeof rawNextArrivalDay === 'number' &&
          Number.isInteger(rawNextArrivalDay) &&
          rawNextArrivalDay >= 0
        ? rawNextArrivalDay
        : state.day + getTraderCycleDays(state) - 1,
    arrivalCount: toClampedInt(rawTrader?.arrivalCount, 0, 1000000, 0),
    route: hasActiveTrader ? traderRoute : null,
    activeRoutes: hasActiveTrader ? rawActiveRoutes : [],
    stock: traderStock,
    bargainIds: traderBargainIds,
    prices: traderPrices,
    lastItemIds: normalizeIdList(rawTrader?.lastItemIds),
    greetingIndex: toNonNegInt(rawTrader?.greetingIndex, 0),
  };
}

function normalizeSalvage(r: Record<string, unknown>, state: GameState): void {
  state.salvageExp = toNonNegInt(r.salvageExp, 0);
  state.salvageDiscovered = normalizeItemRecord<1>(
    r.salvageDiscovered,
    (v) => (v ? 1 : undefined),
    () => 1
  );

  const validZoneSet = new Set<SalvageZoneId>(VALID_SALVAGE_ZONES);
  const rawMissions = Array.isArray(r.salvageMissions) ? r.salvageMissions : [];
  const validRawMissions = rawMissions
    .map((mission) => asRecord(mission))
    .filter((mission): mission is Record<string, unknown> => mission !== null)
    .filter((mission) => {
      const zoneId = mission.zoneId as SalvageZoneId;
      return (
        validZoneSet.has(zoneId) &&
        Number.isInteger(mission.launchedDay) &&
        Number.isInteger(mission.arrivalDay) &&
        Number(mission.launchedDay) >= 1 &&
        Number(mission.arrivalDay) > Number(mission.launchedDay) &&
        Number(mission.arrivalDay) >= state.day
      );
    })
    .slice(0, getSalvageMaxSlots(state));

  const usedIds = new Set<string>();
  const resolvedIds: (string | null)[] = validRawMissions.map((mission) => {
    const rawId = typeof mission.id === 'string' ? mission.id.trim() : '';
    if (rawId && !usedIds.has(rawId)) {
      usedIds.add(rawId);
      return rawId;
    }
    return null;
  });
  let nextIdSeq = 1;
  const allocateMissionId = (): string => {
    while (usedIds.has(`m${nextIdSeq}`)) {
      nextIdSeq += 1;
    }
    const id = `m${nextIdSeq}`;
    usedIds.add(id);
    nextIdSeq += 1;
    return id;
  };

  state.salvageMissions = validRawMissions.map((mission, idx) => {
    const zoneId = mission.zoneId as SalvageZoneId;
    const policy: SalvagePolicy = mission.policy === 'deep' ? 'deep' : 'normal';
    const rawTargetId =
      policy === 'normal' && typeof mission.targetItemId === 'string'
        ? resolveValidItemId(mission.targetItemId)
        : null;
    const targetItemId =
      rawTargetId &&
      isValidSalvageTargetItem(zoneId, rawTargetId) &&
      Boolean(state.salvageDiscovered[rawTargetId])
        ? rawTargetId
        : null;
    const rawDispatchCost = mission.dispatchCost;
    const hasValidDispatchCost =
      typeof rawDispatchCost === 'number' &&
      Number.isFinite(rawDispatchCost) &&
      rawDispatchCost >= 0;
    const departed = Boolean(mission.departed) || Number(mission.launchedDay) < state.day;
    return {
      id: resolvedIds[idx] ?? allocateMissionId(),
      zoneId,
      policy,
      targetItemId,
      autoDispatch: Boolean(mission.autoDispatch),
      ...(mission.autoRequeued ? { autoRequeued: true } : {}),
      launchedDay: Number(mission.launchedDay),
      arrivalDay: Number(mission.arrivalDay),
      ...(hasValidDispatchCost ? { dispatchCost: Math.round(rawDispatchCost) } : {}),
      ...(departed ? { departed: true } : {}),
    };
  });

  const rawCounts = asRecord(r.salvageCounts);
  const rawReturnedCounts = asRecord(r.salvageReturnedCounts);
  const rawPolicies = asRecord(r.salvagePolicies);
  const rawTargets = asRecord(r.salvageTargets);
  for (const zoneId of VALID_SALVAGE_ZONES) {
    state.salvageCounts[zoneId] = toNonNegInt(rawCounts?.[zoneId], 0);
    state.salvageReturnedCounts[zoneId] = toNonNegInt(rawReturnedCounts?.[zoneId], 0);
    state.salvagePolicies[zoneId] = rawPolicies?.[zoneId] === 'deep' ? 'deep' : 'normal';
    const rawTarget = rawTargets?.[zoneId];
    state.salvageTargets[zoneId] =
      typeof rawTarget === 'string' &&
      isValidSalvageTargetItem(zoneId, rawTarget) &&
      Boolean(state.salvageDiscovered[rawTarget])
        ? rawTarget
        : null;
  }
}

function normalizeShelf(r: Record<string, unknown>, state: GameState): void {
  const targetShelfLen = INITIAL_STATE_CONFIG.baseShelfSlots + (state.lv.shelf || 0);
  const rawShelf = Array.isArray(r.shelf) ? r.shelf : [];
  state.shelf = rawShelf.map((slot) => {
    const s = asRecord(slot);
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

  cleanupZeroInventory(state);
  deleteNonPositiveEntries(state.overflowDock);
}

function normalizeLogAndStories(r: Record<string, unknown>, state: GameState): void {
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
}

function normalizeDroneRebuildProtectMode(
  raw: unknown,
  fallback: DroneRebuildProtectMode
): DroneRebuildProtectMode {
  return raw === 'off' || raw === 'unlocked' || raw === 'efficient' ? raw : fallback;
}

function normalizeDroneProtectConfig(raw: unknown): DroneProtectConfig {
  const r = asRecord(raw);
  return {
    gateParts: typeof r?.gateParts === 'boolean' ? r.gateParts : true,
    rebuildable: normalizeDroneRebuildProtectMode(r?.rebuildable, 'efficient'),
  };
}

function normalizeBonusProgress(raw: unknown): BonusProgressState | undefined {
  const root = asRecord(raw);
  if (!root) return undefined;
  const rawBanquet = asRecord(root.banquet);
  if (!rawBanquet) return undefined;

  const paid = toClampedInt(rawBanquet.paid, 0, BONUS_BANQUET_CONFIG.cost, 0);
  const rawDelivered = asRecord(rawBanquet.delivered);
  const delivered: Record<string, boolean> = {};
  if (rawDelivered) {
    for (const req of BONUS_BANQUET_CONFIG.requiredItems) {
      if (rawDelivered[req.itemId]) {
        delivered[req.itemId] = true;
      }
    }
  }
  const cleared = Boolean(rawBanquet.cleared);

  return {
    banquet: {
      paid,
      delivered,
      cleared,
    },
  };
}

/**
 * 読み込んだ状態オブジェクトを最新スキーマへ正規化・整合補正する（v2専用）。
 */
function ensureDiscoveredConsistency(state: GameState): void {
  const markDiscovered = (itemId: string | null | undefined): void => {
    if (itemId && getItem(itemId)) {
      state.disc[itemId] = 1;
    }
  };
  for (const slot of state.shelf) {
    markDiscovered(slot.id);
  }
  for (const id of Object.keys(state.inv)) {
    markDiscovered(id);
  }
  for (const id of Object.keys(state.overflowDock)) {
    markDiscovered(id);
  }
  for (const id of Object.keys(state.sold)) {
    markDiscovered(id);
  }
  for (const id of Object.keys(state.salvageDiscovered)) {
    if (state.salvageDiscovered[id]) {
      markDiscovered(id);
    }
  }
  for (const [id, enabled] of Object.entries(state.autoMorning)) {
    if (enabled) {
      markDiscovered(id);
    }
  }
  for (const [id, enabled] of Object.entries(state.autoRealtime)) {
    if (enabled) {
      markDiscovered(id);
    }
  }
}

export function normalizeState(raw: unknown): GameState {
  const base = createDefaultState();
  const r = asRecord(raw);
  if (!r) return base;

  const debtAndGate = normalizeDebtAndGate(r, base.debt);
  const bonusProgress = normalizeBonusProgress(r.bonusProgress);
  const workshopLevel = toNonNegInt(r.workshopLevel, 0);
  const workshopExp = Math.min(
    toNonNegInt(r.workshopExp, 0),
    Math.max(0, getNeedWorkshopTp(workshopLevel) - 1)
  );

  const state: GameState = {
    ...base,
    version: SCHEMA_VERSION,
    day: toPositiveIntOrNull(r.day, base.day) ?? base.day,
    cr: toNonNegRounded(r.cr, base.cr),
    ...debtAndGate,
    clearDay: toPositiveIntOrNull(r.clearDay, null),
    total: toNonNegRounded(r.total, base.total),
    totalRebuilds: toNonNegInt(r.totalRebuilds, 0),
    traderBeacon: Boolean(r.traderBeacon),
    workshopLevel,
    workshopExp,
    dayWorkshopTp: toNonNegInt(r.dayWorkshopTp, 0),
    rebuildTpRemainder: Math.min(
      toNonNegInt(r.rebuildTpRemainder, 0),
      Math.max(0, REBUILD_CONFIG.tpPointsPerWorkshopExp - 1)
    ),
    nextDayMaxEnBonus: toNonNegInt(r.nextDayMaxEnBonus, 0),
    dayMedBuff: normalizeDayMedBuff(r.dayMedBuff),
    dayFoodBuff: normalizeDayFoodBuff(r.dayFoodBuff),
    mutOff: Boolean(r.mutOff),
    droneOff: Boolean(r.droneOff),
    droneProtect: normalizeDroneProtectConfig(r.droneProtect),
    dayExp: toNonNegRounded(r.dayExp, 0),
    dayRev: toNonNegRounded(r.dayRev, 0),
    bestDayRev: toNonNegRounded(r.bestDayRev, 0),
    ...(bonusProgress ? { bonusProgress } : {}),
  };

  normalizeMarketAndFacilities(r, state, base.en);
  normalizeBustleAndNews(r, state);
  normalizeInventoryMaps(r, state);
  state.trader = normalizeTrader(r.trader, state);
  normalizeSalvage(r, state);
  normalizeShelf(r, state);
  normalizeLogAndStories(r, state);
  ensureDiscoveredConsistency(state);

  return state;
}

export { appendLog };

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
