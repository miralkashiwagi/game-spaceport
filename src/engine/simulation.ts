/**
 * 1日の営業シミュレーション・銀河ニュース4ステート遷移・翌朝処理（DOM非依存・v2）。
 */
import {
  AUTO_PRODUCERS,
  BUSINESS_DAY_CONFIG,
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  MARKET_CONFIG,
  NEWS_CONFIG,
  SHELF_STREAK_CONFIG,
  SUPPLY_CONFIG,
  WORKSHOP_LEVEL_CONFIG,
} from '../config/balance.ts';
import { ITEMS, getItem, getNews } from '../data/registry.ts';
import type {
  DayEndReason,
  DaySummary,
  GameState,
  ItemUnlockNotice,
  MorningAutoOrderNotice,
  MorningAutoProducerNotice,
  NewsEventDef,
  RngFn,
  RuntimeState,
  SaleEvent,
  SalvageMission,
  ShelfSlot,
  TickStepResult,
  WorkshopGrowthKey,
  WorkshopGrowthResult,
} from '../types.ts';
import {
  addWorkshopTp,
  completeDebtRepayment,
  tryDroneRestockSlot,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
  tryTriggerBustleBoom,
} from './actions.ts';
import { grantItemOrDock } from './inventory.ts';
import { tryMorningAutoScavenge } from './recycling.ts';
import {
  markSalvageMissionsDeparted,
  resolveArrivingSalvage,
  runMorningAutoSalvageDispatch,
} from './salvage.ts';
import {
  getBaseCustomerCount,
  getBoomDaysLeft,
  getBustle,
  getBustleBuyProbBonus,
  getCurrentPrice,
  getDailyEnergyMax,
  getEffectiveDemand,
  getEligibleNewsEvents,
  getMaxPurchaseQty,
  getNeedWorkshopTp,
  getNewsDemandMultiplier,
  getRebuildCost,
  getSoldCount,
  isBustleBoomActive,
  isNewsEligibleForState,
} from './selectors.ts';
import { refreshMarketStockForDay, refreshTraderForDay } from './shops.ts';
import { appendLog } from './state.ts';
import { formatClock, formatCr } from '../shared/format.ts';

export { getEffectiveDemand };

function rollDuration(range: readonly [number, number], rng: RngFn): number {
  const [minDays, maxDays] = range;
  if (minDays >= maxDays) return Math.max(1, minDays);
  const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  return minDays + Math.floor(clampedRoll * (maxDays - minDays + 1));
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
    dayDisplayedItemIds: {},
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
  runtime.dayDisplayedItemIds = {};
  for (const slot of state.shelf) {
    if (slot.id !== null && slot.q > 0) {
      runtime.dayDisplayedItemIds[slot.id] = true;
    }
  }
  markSalvageMissionsDeparted(state);

  appendLog(state, `▶ Day ${state.day} 営業開始`, 'sys');
  return true;
}

export function processCustomer(
  state: GameState,
  rng: RngFn = Math.random,
  onUnlock?: (notice: ItemUnlockNotice) => void,
  onSale?: (sale: SaleEvent) => void,
  onBoomStart?: () => void,
  runtime?: RuntimeState
): boolean {
  const activeSlots = state.shelf.filter(
    (slot): slot is ShelfSlot & { id: string } => slot.id !== null && slot.q > 0
  );
  if (activeSlots.length === 0) return false;

  const weights = activeSlots.map((slot) => {
    const item = getItem(slot.id);
    if (!item) return 0;
    const effectiveDemand = getEffectiveDemand(state, item.id, item.demand);
    return Math.max(0.01, effectiveDemand * getNewsDemandMultiplier(state, item.genre));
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

  const effectiveDemand = getEffectiveDemand(state, item.id, item.demand);
  const rawProb =
    (effectiveDemand / 100) *
    (1 + getBustleBuyProbBonus(state)) *
    getNewsDemandMultiplier(state, item.genre);
  const buyProb = Math.max(
    MARKET_CONFIG.minBuyProbability,
    Math.min(MARKET_CONFIG.maxBuyProbability, rawProb)
  );
  if (rng() > buyProb) return false;

  const maxPurchaseQty = Math.max(1, getMaxPurchaseQty(state));
  const clampedQtyRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  const desiredQty = 1 + Math.floor(clampedQtyRoll * maxPurchaseQty);
  const qty = Math.min(chosenSlot.q, desiredQty);
  if (qty <= 0) return false;

  const revenue = getCurrentPrice(state, item.id) * qty;
  const prevSold = getSoldCount(state, item.id);
  const nextSold = prevSold + qty;
  const prevCost = item.rebuild ? getRebuildCost(state, item.id) : 0;

  chosenSlot.q -= qty;
  const slotIndex = state.shelf.indexOf(chosenSlot);
  state.cr += revenue;
  state.total += revenue;
  state.dayRev += revenue;
  state.sold[item.id] = nextSold;
  if (runtime) {
    runtime.dayDisplayedItemIds ??= {};
    runtime.dayDisplayedItemIds[item.id] = true;
  }
  const nextCost = item.rebuild ? getRebuildCost(state, item.id) : 0;

  const isBulk = qty >= BUSINESS_DAY_CONFIG.bulkSaleHighlightQty;
  const isHighValue = revenue >= BUSINESS_DAY_CONFIG.bigSaleHighlightAmount;
  onSale?.({ slotIndex, itemId: item.id, qty, revenue, isBulk, isHighValue });

  if (!state.daySoldGenres.includes(item.genre)) {
    state.daySoldGenres.push(item.genre);
  }
  if (!isBustleBoomActive(state)) {
    const genreCount = Math.max(
      1,
      Math.min(BUSTLE_CONFIG.bustleGenreMultipliers.length, state.daySoldGenres.length)
    );
    const genreMult = BUSTLE_CONFIG.bustleGenreMultipliers[genreCount - 1] ?? 1;
    state.bustle = Math.min(
      BUSTLE_CONFIG.bustleMax,
      getBustle(state) + BUSTLE_CONFIG.bustleGainPerSold * qty * genreMult
    );
    if (tryTriggerBustleBoom(state, rng)) {
      onBoomStart?.();
    }
  }

  if (state.end && rng() < 0.35) {
    appendLog(state, `星間旅行客が購入: ${item.name} ×${qty} +${formatCr(revenue)} CR`);
  } else {
    appendLog(state, `${item.name} ×${qty} +${formatCr(revenue)} CR`);
  }

  // 販売マイルストーン通知（25 / 50 / 100 / 300）
  const unlockLines: string[] = [];
  let isMastered = false;

  if (
    prevSold < SUPPLY_CONFIG.autoMorningUnlockSold &&
    nextSold >= SUPPLY_CONFIG.autoMorningUnlockSold
  ) {
    appendLog(state, `市場データ解析: ${item.name} の朝イチ自動仕入れが解放`, 'unl');
    unlockLines.push('朝イチ自動仕入れが解放されました。');
  }

  if (
    item.rebuild &&
    prevSold < SUPPLY_CONFIG.rebuildUnlockSold &&
    nextSold >= SUPPLY_CONFIG.rebuildUnlockSold
  ) {
    appendLog(state, `市場データ解析完了: ${item.name} のリビルドが解放`, 'unl');
    unlockLines.push('リビルドが解放されました。');
  }

  if (
    item.rebuild &&
    prevSold < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold &&
    nextSold >= SUPPLY_CONFIG.rebuildEfficiencyUnlockSold &&
    prevCost > nextCost
  ) {
    appendLog(
      state,
      `加工最適化: ${item.name} のリビルド必要素材が ${prevCost}個 → ${nextCost}個 に減少`,
      'unl'
    );
    unlockLines.push(`リビルド効率化（必要素材 ${prevCost}個 → ${nextCost}個）が解放されました。`);
  }

  if (
    prevSold < SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold &&
    nextSold >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold
  ) {
    isMastered = true;
    const costReduced = Boolean(item.rebuild) && prevCost > nextCost;
    const costNote = costReduced ? `・必要素材 ${prevCost}個→${nextCost}個` : '';
    appendLog(state, `完全解析完了: ${item.name}（随時自動仕入れ・卸割引解放${costNote}）`, 'unl');
    unlockLines.push(
      `完全解析完了！随時自動仕入れと卸割引（55%仕入れ）${costNote}が解放されました。`
    );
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

function pickEligibleNewsForPhase(
  state: GameState,
  targetPhase: 'active' | 'surprise',
  rng: RngFn
): NewsEventDef | null {
  const eligible = getEligibleNewsEvents(state, targetPhase);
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

  return pickWeightedNews(candidates, rng);
}

function tryTriggerTraderSaleSurprise(state: GameState, rng: RngFn): NewsEventDef | null {
  if (!(state.trader.route !== null || state.trader.activeRoutes.length > 0)) {
    return null;
  }
  const sale = getNews(NEWS_CONFIG.traderSaleNewsId);
  if (!isNewsEligibleForState(sale, state, 'surprise')) {
    return null;
  }
  if (rng() >= NEWS_CONFIG.traderSaleTriggerChance) {
    return null;
  }

  state.newsPhase = 'surprise';
  state.nextNewsId = null;
  state.news = sale.id;
  state.newsDaysLeft = sale.durationDays
    ? rollDuration(sale.durationDays, rng)
    : NEWS_CONFIG.surpriseDurationDays;
  state.newsHistory = [...state.newsHistory, sale.id].slice(-NEWS_CONFIG.historySize);
  appendLog(state, `銀河ニュース【突発】: ${sale.text}`, 'news');
  return sale;
}

/**
 * 銀河ニュース4ステート遷移（calm → rumor(80%)/surprise(20%) → active → calm）。
 */
export function advanceNewsState(state: GameState, rng: RngFn = Math.random): NewsEventDef | null {
  state.newsDaysLeft = Math.max(0, (state.newsDaysLeft || 1) - 1);
  if (state.newsDaysLeft > 0) {
    if (state.newsPhase === 'calm') {
      return tryTriggerTraderSaleSurprise(state, rng);
    }
    return null;
  }

  if (state.newsPhase === 'calm') {
    const goRumor = rng() < NEWS_CONFIG.rumorChanceAfterCalm;
    if (goRumor) {
      const target = pickEligibleNewsForPhase(state, 'active', rng);
      if (target) {
        state.newsPhase = 'rumor';
        state.nextNewsId = target.id;
        state.news = target.id;
        state.newsDaysLeft = NEWS_CONFIG.rumorDurationDays;
        appendLog(state, `銀河ニュース【うわさ】: ${target.rumorText ?? target.text}`, 'news');
        return target;
      }
    }

    const surprise = pickEligibleNewsForPhase(state, 'surprise', rng);
    if (surprise) {
      state.newsPhase = 'surprise';
      state.nextNewsId = null;
      state.news = surprise.id;
      state.newsDaysLeft = surprise.durationDays
        ? rollDuration(surprise.durationDays, rng)
        : NEWS_CONFIG.surpriseDurationDays;
      state.newsHistory = [...state.newsHistory, surprise.id].slice(-NEWS_CONFIG.historySize);
      appendLog(state, `銀河ニュース【突発】: ${surprise.text}`, 'news');
      return surprise;
    }
  }

  if (state.newsPhase === 'rumor') {
    const queued = state.nextNewsId ? getNews(state.nextNewsId) : null;
    const target =
      queued && queued.phase === 'active'
        ? queued
        : pickEligibleNewsForPhase(state, 'active', rng);
    if (target) {
      state.newsPhase = 'active';
      state.nextNewsId = null;
      state.news = target.id;
      state.newsDaysLeft = rollDuration(
        target.durationDays ?? NEWS_CONFIG.activeDurationDays,
        rng
      );
      state.newsHistory = [...state.newsHistory, target.id].slice(-NEWS_CONFIG.historySize);
      appendLog(state, `銀河ニュース【特需】: ${target.activeText ?? target.text}`, 'news');
      return target;
    }
  }

  if (state.newsPhase === 'active' || state.newsPhase === 'surprise') {
    const traderSale = tryTriggerTraderSaleSurprise(state, rng);
    if (traderSale) {
      return traderSale;
    }
  }

  const calm = getNews(NEWS_CONFIG.calmNewsId);
  state.newsPhase = 'calm';
  state.nextNewsId = null;
  state.news = calm.id;
  state.newsDaysLeft = rollDuration(calm.durationDays ?? NEWS_CONFIG.calmDurationDays, rng);
  appendLog(state, `銀河ニュース【通常】: ${calm.text}`, 'news');
  return calm;
}

function runMorningAutoProducers(
  state: GameState,
  rng: RngFn
): MorningAutoProducerNotice[] {
  const notices: MorningAutoProducerNotice[] = [];

  for (const producer of AUTO_PRODUCERS) {
    const count = state.autoProducers[producer.id] || 0;
    if (count <= 0 || !state.autoProducerEnabled[producer.id]) continue;
    if (producer.outputItemIds.length === 0) continue;

    const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
    const idx = Math.floor(clampedRoll * producer.outputItemIds.length);
    const itemId = producer.outputItemIds[idx];
    const item = getItem(itemId);
    if (!item) continue;

    const [minQty, maxQty] = producer.outputQtyRange;
    let qty = 0;
    for (let i = 0; i < count; i += 1) {
      if (maxQty <= minQty) {
        qty += minQty;
      } else {
        const qtyRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
        qty += minQty + Math.floor(qtyRoll * (maxQty - minQty + 1));
      }
    }
    const avg = ((minQty + maxQty) / 2) * count;
    const isLucky =
      maxQty > minQty && qty >= Math.ceil(avg + (maxQty - minQty) * 0.35 * Math.sqrt(count));

    const grant = grantItemOrDock(state, itemId, qty);
    if (!grant.ok) continue;

    const storedToOverflow = grant.destination === 'dock';
    const luckyTag = isLucky ? '（好調！）' : '';
    const dockTag = storedToOverflow ? '（一時保管ドックへ）' : '';
    appendLog(
      state,
      `自動生産（${producer.name}）: ${item.name} ×${qty}${luckyTag}${dockTag}`,
      'sys'
    );
    notices.push({
      producerName: producer.name,
      itemName: item.name,
      qty,
      storedToOverflow,
      ...(isLucky ? { isLucky: true } : {}),
    });
  }

  return notices;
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

  let boomEnded = false;
  let boomDaysRemaining = 0;
  if (isBustleBoomActive(state)) {
    state.boomDaysLeft = Math.max(0, getBoomDaysLeft(state) - 1);
    if (state.boomDaysLeft <= 0) {
      state.boomDaysLeft = 0;
      state.bustle = BUSTLE_CONFIG.bustlePostBoomValue;
      appendLog(
        state,
        `ブームが去りました（店の賑わい ${BUSTLE_CONFIG.bustlePostBoomValue}%）`,
        'sys'
      );
      boomEnded = true;
    } else {
      state.bustle = BUSTLE_CONFIG.bustleMax;
      boomDaysRemaining = state.boomDaysLeft;
    }
  } else {
    state.bustle = Math.round(getBustle(state) * BUSTLE_CONFIG.bustleDailyCarryoverRate);
  }
  state.daySoldGenres = [];

  const displayedIds = new Set<string>(Object.keys(runtime.dayDisplayedItemIds ?? {}));
  for (const [itemId, qty] of Object.entries(runtime.dayItemQty ?? {})) {
    if (qty > 0) {
      displayedIds.add(itemId);
    }
  }
  for (const slot of state.shelf) {
    if (slot.id !== null && slot.q > 0) {
      displayedIds.add(slot.id);
    }
  }
  runtime.dayDisplayedItemIds = {};

  if (!state.shelfStreak) {
    state.shelfStreak = {};
  }
  for (const itemId of Object.keys(state.shelfStreak)) {
    if (!displayedIds.has(itemId)) {
      const next = state.shelfStreak[itemId] - SHELF_STREAK_CONFIG.decayDaysPerMissedDay;
      if (next > 0) {
        state.shelfStreak[itemId] = next;
      } else {
        delete state.shelfStreak[itemId];
      }
    }
  }
  for (const itemId of displayedIds) {
    state.shelfStreak[itemId] = Math.min(
      SHELF_STREAK_CONFIG.maxStreakDays,
      (state.shelfStreak[itemId] || 0) + 1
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

  let overdueDebtDeducted = 0;
  let overdueDebtInterest = 0;
  let overdueDebtRemaining: number | undefined;
  let overdueDebtCleared = false;
  if (!state.debtCleared && state.debt > 0 && finishedDay > state.debtDueDay) {
    if (revenue > 0) {
      const unit = DEBT_CONFIG.overdueDeductionRoundUnit;
      const roundedDeduct = Math.ceil((revenue * DEBT_CONFIG.overdueDeductionRate) / unit) * unit;
      const rawDeduct = Math.min(state.debt, Math.max(1, roundedDeduct));
      const deduct = Math.min(state.cr, rawDeduct);
      if (deduct > 0) {
        state.cr -= deduct;
        state.debt = Math.max(0, state.debt - deduct);
        appendLog(
          state,
          `延滞自動返済：-${formatCr(deduct)} CR（残債 ${formatCr(state.debt)} CR）`,
          'sys'
        );
        overdueDebtDeducted = deduct;
        overdueDebtRemaining = state.debt;
        if (state.debt === 0) {
          completeDebtRepayment(state, finishedDay);
          overdueDebtCleared = true;
        }
      }
    }

    if (!state.debtCleared && state.debt > 0) {
      const interest = Math.min(
        DEBT_CONFIG.overdueInterestDailyCap,
        Math.max(1, Math.ceil(state.debt * DEBT_CONFIG.overdueInterestRate))
      );
      state.debt += interest;
      appendLog(
        state,
        `延滞利息：+${formatCr(interest)} CR（残債 ${formatCr(state.debt)} CR）`,
        'sys'
      );
      overdueDebtInterest = interest;
      overdueDebtRemaining = state.debt;
    }
  }

  let workshopGrowth: WorkshopGrowthResult | undefined;
  if (state.dayWorkshopTp > 0) {
    const pendingTp = state.dayWorkshopTp;
    state.dayWorkshopTp = 0;
    workshopGrowth = addWorkshopTp(state, pendingTp, rng);
    if (workshopGrowth.levelsGained > 0) {
      const statLabels: Record<WorkshopGrowthKey, string> = {
        enEfficiency: '消費EN効率',
        successRate: '基礎成功率',
        mutationRate: '基礎変異率',
        reputation: '工房の評判',
      };
      const statParts = (
        Object.entries(workshopGrowth.gainedCounts) as [WorkshopGrowthKey, number][]
      )
        .filter(([, count]) => count > 0)
        .map(([key, count]) => `${statLabels[key]}+${count}`);
      const milestoneParts = workshopGrowth.unlockedMilestones.map((lv) => {
        const idx = (WORKSHOP_LEVEL_CONFIG.materialDiscountLevels as readonly number[]).indexOf(lv);
        return idx >= 0 ? `必要素材 -${idx + 1}個解放` : `Lv${lv}到達`;
      });
      const detail = [...statParts, ...milestoneParts].join('・');
      appendLog(
        state,
        `工房Lvアップ！ Lv${workshopGrowth.prevLevel} → Lv${workshopGrowth.newLevel}${detail ? `（${detail}）` : ''}`,
        'unl'
      );
    } else {
      appendLog(
        state,
        `工房EXP集計: +${pendingTp} EXP（工房Lv${state.workshopLevel} / ${state.workshopExp}/${getNeedWorkshopTp(state.workshopLevel)} EXP）`,
        'sys'
      );
    }
  }

  state.day += 1;
  state.dayRev = 0;
  state.dayExp = 0;

  // 当日バフリセット & EN全回復（nextDayMaxEnBonus適用後に翌々日用をリセット）
  state.dayMedBuff = null;
  state.en = getDailyEnergyMax(state);
  state.nextDayMaxEnBonus = 0;

  const endDetail = endReason === 'soldOut' ? `（${formatClock(endTick)} 完売終了）` : '';
  appendLog(state, `■ Day ${finishedDay} 終了${endDetail} 売上 ${formatCr(revenue)} CR`, 'sys');

  refreshTraderForDay(state, rng);
  advanceNewsState(state, rng);
  const morningAutoProducers = runMorningAutoProducers(state, rng);
  const autoRequeueMissions: SalvageMission[] = [];
  const salvageArrivedCount = resolveArrivingSalvage(state, rng, autoRequeueMissions);
  runMorningAutoSalvageDispatch(state, autoRequeueMissions);
  refreshMarketStockForDay(state);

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

  const morningAutoScavenge = tryMorningAutoScavenge(state, rng);

  return {
    finishedDay,
    revenue,
    profit,
    endReason,
    endTick,
    isNewRecord,
    topItem,
    ...(overdueDebtDeducted > 0 || overdueDebtInterest > 0
      ? {
          ...(overdueDebtDeducted > 0 ? { overdueDebtDeducted } : {}),
          ...(overdueDebtInterest > 0 ? { overdueDebtInterest } : {}),
          overdueDebtRemaining,
          ...(overdueDebtCleared ? { overdueDebtCleared: true } : {}),
        }
      : {}),
    ...(morningAutoOrders.length > 0 ? { morningAutoOrders } : {}),
    ...(morningAutoProducers.length > 0 ? { morningAutoProducers } : {}),
    ...(morningAutoScavenge ? { morningAutoScavenge } : {}),
    ...(state.trader.activeRoutes.length > 0
      ? { traderArrivedRoutes: [...state.trader.activeRoutes] }
      : {}),
    ...(salvageArrivedCount > 0 ? { salvageArrivedCount } : {}),
    ...(boomEnded ? { boomEnded: true } : {}),
    ...(boomDaysRemaining > 0 ? { boomDaysRemaining } : {}),
    ...(workshopGrowth ? { workshopGrowth } : {}),
  };
}

export function stepBusinessTick(
  state: GameState,
  runtime: RuntimeState,
  rng: RngFn = Math.random,
  options?: { autoPauseOnSoldOut?: boolean }
): TickStepResult {
  if (!runtime.running) return { ended: false };

  runtime.dayDisplayedItemIds ??= {};
  for (const slot of state.shelf) {
    if (slot.id !== null && slot.q > 0) {
      runtime.dayDisplayedItemIds[slot.id] = true;
    }
  }

  runtime.tick += 1;
  const expectedDailyCustomers = getBaseCustomerCount(state) * runtime.dayFactor;
  const ratePerTick = expectedDailyCustomers / BUSINESS_DAY_CONFIG.totalTicks;
  const arrivals = Math.floor(ratePerTick) + (rng() < ratePerTick % 1 ? 1 : 0);

  const unlocks: ItemUnlockNotice[] = [];
  const sales: SaleEvent[] = [];
  let boomStarted = false;

  for (let i = 0; i < arrivals; i += 1) {
    processCustomer(
      state,
      rng,
      (notice) => unlocks.push(notice),
      (sale) => {
        sales.push(sale);
        runtime.dayItemRevenue[sale.itemId] =
          (runtime.dayItemRevenue[sale.itemId] || 0) + sale.revenue;
        runtime.dayItemQty[sale.itemId] = (runtime.dayItemQty[sale.itemId] || 0) + sale.qty;
        runtime.dayDisplayedItemIds[sale.itemId] = true;
      },
      () => {
        boomStarted = true;
      },
      runtime
    );
  }

  if (runtime.tick >= BUSINESS_DAY_CONFIG.totalTicks) {
    const summary = finishBusinessDay(state, runtime, rng, 'time');
    return {
      ended: true,
      summary,
      unlocks,
      sales,
      ...(boomStarted ? { boomStarted: true } : {}),
    };
  }

  if (!hasAnyShelfStock(state)) {
    if (options?.autoPauseOnSoldOut !== false && hasRestockableInventory(state)) {
      runtime.paused = true;
      runtime.soldOutPaused = true;
      return {
        ended: false,
        pausedForSoldOut: true,
        unlocks,
        sales,
        ...(boomStarted ? { boomStarted: true } : {}),
      };
    }
    const summary = finishBusinessDay(state, runtime, rng, 'soldOut');
    return {
      ended: true,
      summary,
      unlocks,
      sales,
      ...(boomStarted ? { boomStarted: true } : {}),
    };
  }

  return {
    ended: false,
    unlocks,
    sales,
    ...(boomStarted ? { boomStarted: true } : {}),
  };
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
