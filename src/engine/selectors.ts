/**
 * 状態から派生値を計算する純粋関数群（DOM非依存）。
 */
import {
  CLEAR_PHASE_CONFIG,
  INITIAL_STATE_CONFIG,
  MARKET_CONFIG,
  PHASE_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  SUPPLY_CONFIG,
  type EffectivePhaseConfig,
  type PhaseConfig,
} from '../config/balance.ts';
import { ITEMS, NEWS_EVENTS, getItem, getNews } from '../data/registry.ts';
import type {
  FacilityDef,
  GameState,
  GenreId,
  ItemDef,
  NewsEventDef,
  PhaseNumber,
  SalvageZoneId,
  ShopId,
  TraderRoute,
} from '../types.ts';

export interface ItemProfitTag {
  readonly label: string;
  readonly tone: 'fast' | 'high' | 'low' | 'mut';
}

export interface ItemProfitInfo {
  readonly sellPrice: number;
  readonly baseCost: number;
  readonly grossProfit: number;
  readonly marginPct: number;
  readonly tags: readonly ItemProfitTag[];
}

export interface RankProgressInfo {
  readonly pct: number;
  readonly ready: boolean;
  readonly badge: string;
  readonly summary: string;
  readonly callout: string | null;
  readonly calloutTone: 'default' | 'subtle' | null;
}

export interface ZeroStockShelfSlotWarning {
  readonly slotIndex: number;
  readonly itemId: string;
  readonly itemName: string;
}

export interface StartDayShelfWarnings {
  readonly emptySlots: readonly number[];
  readonly zeroStockSlots: readonly ZeroStockShelfSlotWarning[];
}

export interface ItemAnalysisProgress {
  readonly current: number;
  readonly target: number;
  readonly nextGoal: string;
  readonly completed: boolean;
}

export function getSoldCount(state: GameState, itemId: string): number {
  return state.sold[itemId] || 0;
}

export function getInventoryCount(state: GameState, itemId: string): number {
  return state.inv[itemId] || 0;
}

export function getCurrentNews(state: GameState): NewsEventDef {
  return getNews(state.news);
}

export function isNewsEligibleForState(news: NewsEventDef, state: GameState): boolean {
  const effectivePhase = state.end ? 8 : state.phase;
  const minPhase = news.minPhase ?? 1;
  if (effectivePhase < minPhase) return false;
  if (news.maxPhase !== undefined && effectivePhase > news.maxPhase) return false;
  return true;
}

export function getEligibleNewsEvents(state: GameState): readonly NewsEventDef[] {
  return NEWS_EVENTS.filter((news) => isNewsEligibleForState(news, state));
}

export function getCurrentPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const news = getCurrentNews(state);
  const mult = news.priceMultipliers[item.genre] ?? 1;
  return Math.round(item.sellPrice * mult);
}

export function getCurrentBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  if (item.source !== 'shop') return item.buyPrice;
  const news = getCurrentNews(state);
  const mult = news.buyPriceMultipliers?.[item.genre] ?? 1;
  return Math.max(1, Math.round(item.buyPrice * mult));
}

export function getCurrentTraderPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  if (item.source !== 'trader') return item.buyPrice;
  const news = getCurrentNews(state);
  const mult = news.traderPriceMultiplier ?? 1;
  return Math.max(1, Math.round(item.buyPrice * mult));
}

export function getCurrentSalvageDispatchCost(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 0;
  const news = getCurrentNews(state);
  const mult = news.salvageCostMultiplier ?? 1;
  return Math.max(1, Math.round(zone.dispatchCost * mult));
}

export function getNewsCustomerMultiplier(state: GameState): number {
  return getCurrentNews(state).customerMultiplier ?? 1;
}

export function getTurnover(state: GameState, genreId: GenreId): number {
  const sat = state.sat[genreId] ?? 0;
  const base = Math.max(
    MARKET_CONFIG.turnoverMin,
    1 - sat * MARKET_CONFIG.turnoverSaturationFactor
  );
  const news = getCurrentNews(state);
  const newsMult = news.turnoverMultipliers[genreId] ?? 1;
  return base * newsMult;
}

export function getDiscoveredCount(state: GameState): number {
  return Object.keys(state.disc).length;
}

export function getStorageUsed(state: GameState): number {
  return Object.keys(state.inv).length;
}

export function getStorageCapacity(state: GameState): number {
  return INITIAL_STATE_CONFIG.baseStorageSlots + (state.lv.store || 0);
}

export function getShelfCapacity(state: GameState): number {
  return INITIAL_STATE_CONFIG.baseShelfSlots + (state.lv.shelf || 0);
}

export function isOnShelf(state: GameState, itemId: string): boolean {
  return state.shelf.some((slot) => slot.id === itemId);
}

export function getPhaseConfig(phase: PhaseNumber): PhaseConfig {
  return PHASE_CONFIG[phase] ?? PHASE_CONFIG[8];
}

export function getEffectivePhaseConfig(state: GameState): EffectivePhaseConfig {
  return state.end ? CLEAR_PHASE_CONFIG : getPhaseConfig(state.phase);
}

export function getNextPhaseConfig(state: GameState): EffectivePhaseConfig | null {
  if (state.end) return null;
  if (state.phase === 8) return CLEAR_PHASE_CONFIG;
  return PHASE_CONFIG[(state.phase + 1) as PhaseNumber];
}

export function canBuyFromMarket(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return false;
  return item.source === 'shop' && item.buyPrice > 0 && state.phase >= item.unlockPhase;
}

export function getShopItems(state: GameState, shopId: ShopId): readonly ItemDef[] {
  return ITEMS.filter((item) => item.shopId === shopId && canBuyFromMarket(state, item));
}

export function getShopStock(state: GameState, itemOrId: ItemDef | string): number {
  return getMarketStock(state, itemOrId);
}

export function getTraderStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || item.source !== 'trader') return 0;
  return Math.max(0, Math.floor(state.trader.stock[item.id] || 0));
}

export function canBuyFromTrader(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || item.source !== 'trader' || state.phase < item.unlockPhase) return false;
  const route = item.id.split('_')[1] as TraderRoute;
  return state.trader.route === route && getTraderStock(state, item) > 0;
}

export function getMarketDailyCap(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || !canBuyFromMarket(state, item)) return 0;
  return getEffectivePhaseConfig(state).marketCaps[item.route];
}

export function getMarketStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return 0;
  const cap = getMarketDailyCap(state, item);
  if (cap <= 0) return 0;
  const raw = state.marketStock[item.id];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return cap;
  return Math.max(0, Math.min(cap, Math.floor(raw)));
}

export function isWholesaleUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || !item.wholesaleEligible || item.wholesalePrice <= 0) return false;
  return getSoldCount(state, itemId) >= SUPPLY_CONFIG.wholesaleUnlockSold;
}

function isItemAutoBuySupported(item: ItemDef): boolean {
  return item.source !== 'trader' && item.source !== 'salvage' && item.autoBuyPrice > 0;
}

export function isAutoEligibleItem(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || !isItemAutoBuySupported(item)) {
    return false;
  }
  return canBuyFromMarket(state, item) || isWholesaleUnlocked(state, itemId);
}

export function isItemAnalysisComplete(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item) return false;
  return getSoldCount(state, itemId) >= SUPPLY_CONFIG.wholesaleUnlockSold;
}

export function getItemAnalysisProgress(state: GameState, itemId: string): ItemAnalysisProgress {
  const item = getItem(itemId);
  if (!item) {
    return {
      current: 0,
      target: SUPPLY_CONFIG.wholesaleUnlockSold,
      nextGoal: '',
      completed: false,
    };
  }

  const sold = getSoldCount(state, itemId);
  if (item.rebuild && sold < item.rebuild.unlockSold) {
    return {
      current: sold,
      target: item.rebuild.unlockSold,
      nextGoal: 'リビルド解放',
      completed: false,
    };
  }

  if (
    canBuyFromMarket(state, item) &&
    item.autoBuyPrice > 0 &&
    sold < SUPPLY_CONFIG.morningAutoUnlockSold
  ) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.morningAutoUnlockSold,
      nextGoal: '朝イチ自動仕入れ',
      completed: false,
    };
  }

  if (sold < SUPPLY_CONFIG.wholesaleUnlockSold) {
    const autoEligible = isItemAutoBuySupported(item);
    const nextGoal = item.isMutation
      ? autoEligible
        ? '特注量産卸・自動仕入れ'
        : '特注量産卸'
      : autoEligible
        ? 'メーカー卸契約・随時自動仕入れ'
        : 'メーカー卸契約';
    return {
      current: sold,
      target: SUPPLY_CONFIG.wholesaleUnlockSold,
      nextGoal,
      completed: false,
    };
  }

  return {
    current: sold,
    target: SUPPLY_CONFIG.wholesaleUnlockSold,
    nextGoal: '解析完了',
    completed: true,
  };
}

export function isMorningAutoUnlocked(state: GameState, itemId: string): boolean {
  return (
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.morningAutoUnlockSold &&
    isAutoEligibleItem(state, itemId)
  );
}

export function isRealtimeAutoUnlocked(state: GameState, itemId: string): boolean {
  return (
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.realtimeAutoUnlockSold &&
    isAutoEligibleItem(state, itemId)
  );
}

export function getItemProfitInfo(state: GameState, itemId: string): ItemProfitInfo {
  const item = getItem(itemId);
  if (!item) {
    return { sellPrice: 0, baseCost: 0, grossProfit: 0, marginPct: 0, tags: [] };
  }
  const sellPrice = getCurrentPrice(state, itemId);
  const currentBuyPrice =
    item.source === 'shop'
      ? getCurrentBuyPrice(state, itemId)
      : item.source === 'trader'
        ? getCurrentTraderPrice(state, itemId)
        : item.buyPrice;
  const baseCost = currentBuyPrice > 0 ? currentBuyPrice : item.wholesalePrice;
  const grossProfit = baseCost > 0 ? sellPrice - baseCost : sellPrice;
  const marginPct = sellPrice > 0 && baseCost > 0 ? Math.round((grossProfit / sellPrice) * 100) : 0;

  const tags: ItemProfitTag[] = [];
  if (item.isMutation) {
    tags.push({ label: '変異', tone: 'mut' });
  }
  if (item.turnoverRate >= 1.15) {
    tags.push({ label: '高回転', tone: 'fast' });
  } else if (item.turnoverRate <= 0.8) {
    tags.push({ label: '低回転', tone: 'low' });
  }
  if (!item.isMutation && baseCost > 0) {
    if (marginPct >= 42) {
      tags.push({ label: '高利益', tone: 'high' });
    } else if (marginPct <= 22) {
      tags.push({ label: '薄利', tone: 'low' });
    }
  }
  return { sellPrice, baseCost, grossProfit, marginPct, tags };
}

export function isRebuildUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item?.rebuild) return false;
  return getSoldCount(state, itemId) >= item.rebuild.unlockSold;
}

export function getDailyEnergyMax(state: GameState): number {
  return (
    REBUILD_ENERGY_CONFIG.baseByPhase[state.phase] +
    (state.lv.reactor || 0) * REBUILD_ENERGY_CONFIG.reactorBonusPerLevel
  );
}

export function getMasteryLevel(state: GameState): number {
  return Math.min(
    REBUILD_ENERGY_CONFIG.maxMasteryLevel,
    Math.floor(state.xp / REBUILD_ENERGY_CONFIG.masteryXpPerLevel)
  );
}

export function getRebuildEnergyCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const mastery = getMasteryLevel(state);
  const reduction = Math.min(
    REBUILD_ENERGY_CONFIG.maxMasteryEnergyReduction,
    mastery * REBUILD_ENERGY_CONFIG.masteryEnergyReductionPerLevel
  );
  const newsMult = getCurrentNews(state).rebuildEnergyMultiplier ?? 1;
  return Math.max(
    1,
    Math.ceil(
      item.rebuild.difficulty *
        REBUILD_ENERGY_CONFIG.baseCostPerDifficulty *
        (1 - reduction) *
        newsMult
    )
  );
}

export function getRebuildMaxCost(itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 1;
  const target = getItem(item.rebuild.to);
  if (!target) return 1;
  return Math.max(1, Math.floor(target.sellPrice / item.sellPrice + 1e-9));
}

export function getRebuildCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 1;
  const kmax = getRebuildMaxCost(itemId);
  const soldOver = Math.max(0, getSoldCount(state, itemId) - item.rebuild.unlockSold);
  const reduction = Math.floor(soldOver / REBUILD_CONFIG.efficiencyStepSold);
  return Math.max(1, kmax - reduction);
}

export function getRebuildEfficiency(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const target = getItem(item.rebuild.to);
  if (!target) return 0;
  const k = getRebuildCost(state, itemId);
  return target.sellPrice / (k * item.sellPrice);
}

export function getRebuildRemainingToImprove(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const k = getRebuildCost(state, itemId);
  if (k <= 1) return 0;
  const kmax = getRebuildMaxCost(itemId);
  const nextThreshold =
    item.rebuild.unlockSold + (kmax - k + 1) * REBUILD_CONFIG.efficiencyStepSold;
  return Math.max(0, nextThreshold - getSoldCount(state, itemId));
}

export function getMutationProbability(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild?.mutation) return 0;
  const scannerLv = state.mutOff ? 0 : state.lv.scan || 0;
  const scannerMult =
    REBUILD_CONFIG.scannerMultipliers[scannerLv] ??
    REBUILD_CONFIG.scannerMultipliers[REBUILD_CONFIG.scannerMultipliers.length - 1];
  const news = getCurrentNews(state);
  const newsBonus = news.mutationBonus[item.genre] ?? 0;
  return Math.min(1, item.rebuild.mutation.baseRate * scannerMult + newsBonus);
}

export function canPromoteToNextRank(state: GameState): boolean {
  if (state.end) return false;
  const cfg = getPhaseConfig(state.phase);
  if (cfg.kind !== 'exam') return false;
  return (
    state.total >= cfg.requiredTotalSales &&
    getDiscoveredCount(state) >= cfg.requiredDiscovered &&
    state.cr >= cfg.examFee
  );
}

export function canBuyInterstellarRoute(state: GameState): boolean {
  const cfg = PHASE_CONFIG[8];
  return state.phase === 8 && !state.end && state.cr >= cfg.routePrice;
}

export function getRankProgress(state: GameState): RankProgressInfo {
  const cfg = getEffectivePhaseConfig(state);
  if (cfg.kind === 'clear') {
    const disc = getDiscoveredCount(state);
    const pct = Math.min(100, Math.round((disc / ITEMS.length) * 100));
    return {
      pct,
      ready: false,
      badge: cfg.code,
      summary: `図鑑 ${disc}/${ITEMS.length}`,
      callout: null,
      calloutTone: null,
    };
  }
  if (cfg.kind === 'debt') {
    const pct = Math.min(100, Math.max(0, Math.round(((cfg.debtTotal - state.debt) / cfg.debtTotal) * 100)));
    const canFullRepay = state.cr >= state.debt && state.debt > 0;
    const ready = state.cr >= Math.min(cfg.partialRepayStep, state.debt) && state.debt > 0;
    const canShowRepayCallout =
      !canFullRepay &&
      state.debt > 0 &&
      state.day >= cfg.repayCalloutMinDay &&
      state.cr >= Math.min(cfg.partialRepayStep, state.debt) + cfg.repayCalloutBuffer;
    const callout = canFullRepay ? '昇格可能!' : canShowRepayCallout ? '返済可能' : null;
    const calloutTone = canFullRepay ? 'default' : canShowRepayCallout ? 'subtle' : null;
    return {
      pct,
      ready,
      badge: cfg.code,
      summary: `借金残 ${state.debt.toLocaleString()}CR (${pct}%)`,
      callout,
      calloutTone,
    };
  }
  if (cfg.kind === 'exam') {
    const salesRatio = Math.min(1, state.total / cfg.requiredTotalSales);
    const discRatio = Math.min(1, getDiscoveredCount(state) / cfg.requiredDiscovered);
    const feeRatio = Math.min(1, state.cr / cfg.examFee);
    const pct = Math.round(((salesRatio + discRatio + feeRatio) / 3) * 100);
    const ready = canPromoteToNextRank(state);
    const nextShort = cfg.nextRankLabel?.replace('ランク', '') ?? '';
    return {
      pct,
      ready,
      badge: cfg.code,
      summary: ready ? `次(${nextShort})へ昇格可能!` : `次(${nextShort})まで ${pct}%`,
      callout: ready ? '昇格可能!' : null,
      calloutTone: ready ? 'default' : null,
    };
  }
  // buyout (phase 8)
  const pct = Math.min(100, Math.round((state.cr / cfg.routePrice) * 100));
  const ready = canBuyInterstellarRoute(state);
  return {
    pct,
    ready,
    badge: cfg.code,
    summary: ready ? 'ルート買収可能!' : `買収まで ${pct}%`,
    callout: ready ? '買収可能!' : null,
    calloutTone: ready ? 'default' : null,
  };
}

export function getStartDayShelfWarnings(state: GameState): StartDayShelfWarnings {
  const emptySlots: number[] = [];
  const zeroStockSlots: ZeroStockShelfSlotWarning[] = [];
  let simulatedCr = state.cr;

  for (let index = 0; index < state.shelf.length; index += 1) {
    const slot = state.shelf[index];
    if (slot.id === null) {
      emptySlots.push(index);
      continue;
    }

    const item = getItem(slot.id);
    let effectiveQty = slot.q;

    if (
      state.autoMorning[slot.id] &&
      isMorningAutoUnlocked(state, slot.id) &&
      slot.q < SUPPLY_CONFIG.morningTargetQty &&
      item &&
      item.autoBuyPrice > 0
    ) {
      const needed = SUPPLY_CONFIG.morningTargetQty - slot.q;
      const affordable = Math.floor(simulatedCr / item.autoBuyPrice);
      const qty = Math.min(needed, affordable);
      if (qty >= 1) {
        simulatedCr -= qty * item.autoBuyPrice;
        effectiveQty += qty;
      }
    }

    if (effectiveQty <= 0) {
      zeroStockSlots.push({
        slotIndex: index,
        itemId: slot.id,
        itemName: item?.name ?? slot.id,
      });
    }
  }

  return { emptySlots, zeroStockSlots };
}

export function getFacilityUnlockPhase(facility: FacilityDef): PhaseNumber {
  // 設備を段階解禁し、借金完済直後に全機能が一度に開かないようにする。
  const unlockPhase: Partial<Record<FacilityDef['id'], PhaseNumber>> = {
    print: 2,
    reactor: 2,
    scan: 3,
    drone: 3,
    mkt: 3,
    salvage: 4,
  };
  return unlockPhase[facility.id] ?? 2;
}

export function isFacilityLocked(state: GameState, facility: FacilityDef): boolean {
  const lv = state.lv[facility.id] || 0;
  if (state.phase === 1) {
    return !(facility.allowPhase1FirstLevel && lv === 0);
  }
  return state.phase < getFacilityUnlockPhase(facility);
}

export function getDaysUntilNewsUpdate(state: GameState): number {
  return Math.max(1, Math.floor(state.newsDaysLeft || 1));
}
