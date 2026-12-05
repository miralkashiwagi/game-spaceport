/**
 * 1日の営業シミュレーション（DOM非依存・乱数DI対応）。
 */
import {
  BUSINESS_DAY_CONFIG,
  MARKET_CONFIG,
  NEWS_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SUPPLY_CONFIG,
} from '../config/balance.ts';
import { GENRES, ITEMS, getItem, getNews } from '../data/registry.ts';
import type {
  DayEndReason,
  DaySummary,
  GameState,
  ItemUnlockNotice,
  MorningAutoOrderNotice,
  NewsEventDef,
  RngFn,
  RuntimeState,
  SaleEvent,
  ShelfSlot,
  TickStepResult,
} from '../types.ts';
import {
  tryDroneRestockSlot,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
} from './actions.ts';
import {
  getCurrentNews,
  getCurrentPrice,
  getEffectivePhaseConfig,
  getEligibleNewsEvents,
  getNewsCustomerMultiplier,
  getSoldCount,
  getTurnover,
  isAutoEligibleItem,
} from './selectors.ts';
import { appendLog, createFullMarketStock } from './state.ts';
import { tryMorningAutoScavenge } from './recycling.ts';
import { refreshTraderForDay } from './shops.ts';
import { resolveArrivingSalvage } from './salvage.ts';

function formatCr(n: number): string {
  return Math.round(n).toLocaleString();
}

function formatTickClock(tick: number): string {
  const totalMinutes = BUSINESS_DAY_CONFIG.startMinute + tick * BUSINESS_DAY_CONFIG.minutesPerTick;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function hasAnyShelfStock(state: GameState): boolean {
  return state.shelf.some((slot) => slot.id !== null && slot.q > 0);
}

function hasRestockableInventory(state: GameState): boolean {
  return Object.values(state.inv).some((qty) => qty > 0);
}

export function createRuntimeState(): RuntimeState {
  return {
    running: false,
    paused: false,
    soldOutPaused: false,
    tick: 0,
    speed: 1,
    dayFactor: 1,
    dayItemRevenue: {},
    dayItemQty: {},
  };
}

export function startBusinessDay(
  state: GameState,
  runtime: RuntimeState,
  rng: RngFn = Math.random
): boolean {
  if (runtime.running) return false;
  runtime.running = true;
  runtime.paused = false;
  runtime.soldOutPaused = false;
  runtime.tick = 0;
  runtime.dayFactor =
    BUSINESS_DAY_CONFIG.customerVarianceMin + rng() * BUSINESS_DAY_CONFIG.customerVarianceRange;
  runtime.dayItemRevenue = {};
  runtime.dayItemQty = {};

  appendLog(state, `▶ Day ${state.day} 営業開始`, 'sys');
  return true;
}

export function processCustomer(
  state: GameState,
  rng: RngFn = Math.random,
  onUnlock?: (notice: ItemUnlockNotice) => void,
  onSale?: (sale: SaleEvent) => void
): boolean {
  const activeSlots = state.shelf.filter(
    (slot): slot is ShelfSlot & { id: string } => slot.id !== null && slot.q > 0
  );
  if (activeSlots.length === 0) return false;

  const weights = activeSlots.map((slot) => {
    const item = getItem(slot.id);
    return item ? getTurnover(state, item.genre) * item.turnoverRate : 0;
  });
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) return false;

  let roll = rng() * totalWeight;
  let chosenSlot = activeSlots[0];
  for (let i = 0; i < activeSlots.length; i += 1) {
    roll -= weights[i];
    if (roll <= 0) {
      chosenSlot = activeSlots[i];
      break;
    }
  }

  const item = getItem(chosenSlot.id);
  if (!item) return false;

  const turnover = getTurnover(state, item.genre);
  const itemTurnFactor = Math.pow(item.turnoverRate, MARKET_CONFIG.turnoverBuyProbExponent);
  const buyProb = Math.min(
    1,
    (MARKET_CONFIG.baseBuyProbability +
      MARKET_CONFIG.marketingBuyProbBonusPerLv * (state.lv.mkt || 0)) *
      turnover *
      itemTurnFactor
  );
  if (rng() > buyProb) return false;

  const phaseCfg = getEffectivePhaseConfig(state);
  const baseQty = 1 + Math.floor(rng() * phaseCfg.maxPurchaseQty);
  let desiredQty = baseQty;
  if (item.turnoverRate > 1) {
    const extraExp = baseQty * (item.turnoverRate - 1) * MARKET_CONFIG.turnoverExtraQtyFactor;
    desiredQty += Math.floor(extraExp) + (rng() < extraExp % 1 ? 1 : 0);
  }
  const qty = Math.min(chosenSlot.q, desiredQty);
  const revenue = getCurrentPrice(state, item.id) * qty;

  const prevSold = getSoldCount(state, item.id);
  const nextSold = prevSold + qty;

  chosenSlot.q -= qty;
  const slotIndex = state.shelf.indexOf(chosenSlot);
  state.cr += revenue;
  state.total += revenue;
  state.dayRev += revenue;
  state.sold[item.id] = nextSold;
  onSale?.({ slotIndex, itemId: item.id, qty, revenue });

  const satGain =
    MARKET_CONFIG.saturationGainPerSold / Math.max(MARKET_CONFIG.turnoverMin, item.turnoverRate);
  for (const genre of GENRES) {
    if (genre.id === item.genre) {
      state.sat[genre.id] = Math.min(
        MARKET_CONFIG.saturationMax,
        (state.sat[genre.id] || 0) + satGain * qty
      );
    } else {
      state.sat[genre.id] = Math.max(
        MARKET_CONFIG.saturationMin,
        (state.sat[genre.id] || 0) - MARKET_CONFIG.saturationRecoverOtherPerSold * qty
      );
    }
  }

  appendLog(state, `${item.name} ×${qty} +${formatCr(revenue)} CR`);

  const unlockLines: string[] = [];
  let isMastered = false;

  if (item.rebuild && prevSold < item.rebuild.unlockSold && nextSold >= item.rebuild.unlockSold) {
    appendLog(state, `市場データ解析完了: ${item.name} のリビルドが解放`, 'unl');
    unlockLines.push('リビルドが解放されました。');
  }

  if (
    prevSold < SUPPLY_CONFIG.morningAutoUnlockSold &&
    nextSold >= SUPPLY_CONFIG.morningAutoUnlockSold &&
    isAutoEligibleItem(state, item.id)
  ) {
    appendLog(state, `朝イチ自動仕入れ解放: ${item.name}（棚・図鑑で切替）`, 'unl');
    unlockLines.push('朝イチ自動仕入れが解放されました。');
  }

  if (
    prevSold < SUPPLY_CONFIG.realtimeAutoUnlockSold &&
    nextSold >= SUPPLY_CONFIG.realtimeAutoUnlockSold &&
    isAutoEligibleItem(state, item.id)
  ) {
    appendLog(state, `随時自動仕入れ解放: ${item.name}（棚・図鑑で切替）`, 'unl');
    unlockLines.push('随時自動仕入れが解放されました。');
  }

  if (
    prevSold < SUPPLY_CONFIG.wholesaleUnlockSold &&
    nextSold >= SUPPLY_CONFIG.wholesaleUnlockSold
  ) {
    isMastered = true;
    if (item.isMutation) {
      appendLog(state, `完全解析完了: ${item.name}（特注量産卸・自動仕入れ解放）`, 'unl');
      unlockLines.push('完全解析完了！構造再現により特注量産卸・自動仕入れが解放されました。');
    } else if (isAutoEligibleItem(state, item.id) && item.source !== 'shop') {
      appendLog(state, `完全解析完了: ${item.name}（メーカー卸契約・自動仕入れ解放）`, 'unl');
      unlockLines.push('完全解析完了！メーカー卸契約・自動仕入れが解放されました。');
    } else {
      appendLog(state, `完全解析完了: ${item.name}（メーカー卸契約解放）`, 'unl');
      unlockLines.push('完全解析完了！メーカー卸契約が解放されました。');
    }
  }

  if (unlockLines.length > 0) {
    onUnlock?.({
      itemName: item.name,
      lines: unlockLines,
      ...(isMastered ? { isMastered: true } : {}),
    });
  }

  tryRealtimeAutoOrderSlot(state, chosenSlot);
  if (chosenSlot.q === 0) {
    tryDroneRestockSlot(state, chosenSlot);
  }

  return true;
}

function pickWeightedNews(candidates: readonly NewsEventDef[], rng: RngFn): NewsEventDef {
  const totalWeight = candidates.reduce(
    (sum, news) => sum + Math.max(0, news.weight ?? NEWS_CONFIG.defaultWeight),
    0
  );
  if (totalWeight <= 0) return candidates[0];
  let roll = Math.max(0, Math.min(1 - Number.EPSILON, rng())) * totalWeight;
  for (const news of candidates) {
    roll -= Math.max(0, news.weight ?? NEWS_CONFIG.defaultWeight);
    if (roll < 0) return news;
  }
  return candidates[candidates.length - 1];
}

export function selectNextNewsEvent(state: GameState, rng: RngFn = Math.random): NewsEventDef | null {
  const currentNews = getCurrentNews(state);
  if (!currentNews.isCalm && rng() < NEWS_CONFIG.calmChanceAfterEvent) {
    const calmNews = getNews(NEWS_CONFIG.calmNewsId);
    const [minDays, maxDays] = calmNews.durationDays ?? NEWS_CONFIG.calmDurationDays;
    const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
    const duration =
      minDays >= maxDays
        ? Math.max(1, minDays)
        : minDays + Math.floor(clampedRoll * (maxDays - minDays + 1));

    state.news = calmNews.id;
    state.newsDaysLeft = duration;
    appendLog(state, `銀河ニュース: ${calmNews.text}`, 'news');
    return calmNews;
  }

  const eligible = getEligibleNewsEvents(state);
  if (eligible.length === 0) return null;

  const historySet = new Set(state.newsHistory);
  const withoutHistory = eligible.filter((n) => !historySet.has(n.id));
  const candidates =
    withoutHistory.length > 0
      ? withoutHistory
      : (() => {
          const withoutCurrent = eligible.filter((n) => n.id !== state.news);
          return withoutCurrent.length > 0 ? withoutCurrent : eligible;
        })();

  const nextNews = pickWeightedNews(candidates, rng);
  const [minDays, maxDays] = nextNews.durationDays ?? NEWS_CONFIG.defaultDurationDays;
  const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  const duration =
    minDays >= maxDays
      ? Math.max(1, minDays)
      : minDays + Math.floor(clampedRoll * (maxDays - minDays + 1));

  state.news = nextNews.id;
  state.newsDaysLeft = duration;
  state.newsHistory = [...state.newsHistory, nextNews.id].slice(-NEWS_CONFIG.historySize);
  appendLog(state, `銀河ニュース: ${nextNews.text}`, 'news');
  return nextNews;
}

export function finishBusinessDay(
  state: GameState,
  runtime: RuntimeState,
  rng: RngFn = Math.random,
  endReason: DayEndReason = 'time'
): DaySummary {
  const endTick = Math.min(BUSINESS_DAY_CONFIG.totalTicks, Math.max(0, runtime.tick));
  runtime.running = false;
  runtime.paused = false;
  runtime.soldOutPaused = false;
  state.en =
    REBUILD_ENERGY_CONFIG.baseByPhase[state.phase] +
    (state.lv.reactor || 0) * REBUILD_ENERGY_CONFIG.reactorBonusPerLevel;

  for (const genre of GENRES) {
    state.sat[genre.id] = Math.max(
      MARKET_CONFIG.saturationMin,
      (state.sat[genre.id] || 0) - MARKET_CONFIG.saturationDailyRecovery
    );
  }

  const finishedDay = state.day;
  const revenue = state.dayRev;
  const profit = revenue - state.dayExp;
  const isNewRecord = revenue > 0 && state.bestDayRev > 0 && revenue > state.bestDayRev;
  if (revenue > state.bestDayRev) {
    state.bestDayRev = revenue;
  }

  let topItem: DaySummary['topItem'] = null;
  for (const [itemId, itemRev] of Object.entries(runtime.dayItemRevenue)) {
    if (itemRev <= 0) continue;
    const itemQty = runtime.dayItemQty[itemId] || 0;
    if (
      !topItem ||
      itemRev > topItem.revenue ||
      (itemRev === topItem.revenue && itemQty > topItem.qty)
    ) {
      const item = getItem(itemId);
      topItem = {
        itemId,
        itemName: item?.name ?? itemId,
        qty: itemQty,
        revenue: itemRev,
      };
    }
  }

  state.day += 1;
  state.dayRev = 0;
  state.dayExp = 0;
  state.marketStock = createFullMarketStock(state.phase, state.end, state.day);

  const endDetail = endReason === 'soldOut' ? `（${formatTickClock(endTick)} 完売終了）` : '';
  appendLog(state, `■ Day ${finishedDay} 終了${endDetail} 売上 ${formatCr(revenue)} CR`, 'sys');

  const morningAutoOrders: MorningAutoOrderNotice[] = [];
  for (const slot of state.shelf) {
    const order = tryMorningAutoOrderSlot(state, slot);
    if (order) {
      morningAutoOrders.push(order);
    }
  }
  for (const item of ITEMS) {
    const order = tryMorningAutoOrderStorageItem(state, item.id);
    if (order) {
      morningAutoOrders.push(order);
    }
  }
  const morningScavenge = tryMorningAutoScavenge(state, rng);

  state.newsDaysLeft = Math.max(0, (state.newsDaysLeft || 1) - 1);
  if (state.newsDaysLeft <= 0) {
    selectNextNewsEvent(state, rng);
  }

  refreshTraderForDay(state, rng);
  const salvageArrivedCount = resolveArrivingSalvage(state, rng);

  return {
    finishedDay,
    revenue,
    profit,
    endReason,
    endTick,
    isNewRecord,
    topItem,
    ...(morningAutoOrders.length > 0 ? { morningAutoOrders } : {}),
    ...(morningScavenge ? { morningScavenge } : {}),
    traderArrivedRoute: state.trader.route,
    ...(salvageArrivedCount > 0 ? { salvageArrivedCount } : {}),
  };
}

export function stepBusinessTick(
  state: GameState,
  runtime: RuntimeState,
  rng: RngFn = Math.random,
  options?: { autoPauseOnSoldOut?: boolean }
): TickStepResult {
  if (!runtime.running) return { ended: false };

  runtime.tick += 1;
  const phaseCfg = getEffectivePhaseConfig(state);
  const expectedDailyCustomers =
    phaseCfg.baseCustomers *
    (1 + MARKET_CONFIG.marketingCustomerBonusPerLv * (state.lv.mkt || 0)) *
    getNewsCustomerMultiplier(state) *
    runtime.dayFactor;

  const ratePerTick = expectedDailyCustomers / BUSINESS_DAY_CONFIG.totalTicks;
  const arrivals = Math.floor(ratePerTick) + (rng() < ratePerTick % 1 ? 1 : 0);
  const unlocks: ItemUnlockNotice[] = [];
  const sales: SaleEvent[] = [];

  for (let i = 0; i < arrivals; i += 1) {
    processCustomer(
      state,
      rng,
      (notice) => unlocks.push(notice),
      (sale) => {
        sales.push(sale);
        runtime.dayItemRevenue[sale.itemId] =
          (runtime.dayItemRevenue[sale.itemId] || 0) + sale.revenue;
        runtime.dayItemQty[sale.itemId] =
          (runtime.dayItemQty[sale.itemId] || 0) + sale.qty;
      }
    );
  }

  if (runtime.tick >= BUSINESS_DAY_CONFIG.totalTicks) {
    const summary = finishBusinessDay(state, runtime, rng, 'time');
    return { ended: true, summary, unlocks, sales };
  }

  if (!hasAnyShelfStock(state)) {
    if (options?.autoPauseOnSoldOut !== false && hasRestockableInventory(state)) {
      runtime.paused = true;
      runtime.soldOutPaused = true;
      return { ended: false, pausedForSoldOut: true, unlocks, sales };
    }
    const summary = finishBusinessDay(state, runtime, rng, 'soldOut');
    return { ended: true, summary, unlocks, sales };
  }

  return { ended: false, unlocks, sales };
}

export function skipBusinessDay(
  state: GameState,
  runtime: RuntimeState,
  rng: RngFn = Math.random
): DaySummary | null {
  if (!runtime.running) return null;
  runtime.paused = false;
  runtime.soldOutPaused = false;
  let result: TickStepResult = { ended: false };
  const unlocks: ItemUnlockNotice[] = [];
  while (runtime.running) {
    result = stepBusinessTick(state, runtime, rng, { autoPauseOnSoldOut: false });
    unlocks.push(...(result.unlocks ?? []));
  }
  return result.summary ? { ...result.summary, unlocks } : null;
}
