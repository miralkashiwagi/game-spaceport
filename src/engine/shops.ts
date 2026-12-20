/**
 * 定期行商の来航更新・仕入れ処理（v2）。
 */
import { SUPPLY_CONFIG, TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import { TRADER_GREETING_LINES } from '../data/stories.ts';
import { formatCr } from '../shared/format.ts';
import type { GameState, ItemDef, RngFn, ShopId, TraderRoute } from '../types.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  getCurrentTraderPrice,
  getMarketDailyStock,
  getMarketStock,
  getTraderCycleDays,
  getTraderRouteLabel,
  getTraderStock,
  isShopUnlocked,
} from './selectors.ts';
import { appendLog } from './state.ts';

function rollInt(min: number, max: number, rng: RngFn): number {
  if (max <= min) return min;
  const clamped = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  return min + Math.floor(clamped * (max - min + 1));
}

function shuffleItems<T>(items: readonly T[], rng: RngFn): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = rollInt(0, i, rng);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function pickAvoidingLast(
  pool: readonly ItemDef[],
  count: number,
  lastSet: ReadonlySet<string>,
  excludedIds: ReadonlySet<string>,
  rng: RngFn
): ItemDef[] {
  const available = pool.filter((item) => !excludedIds.has(item.id));
  const fresh = shuffleItems(
    available.filter((item) => !lastSet.has(item.id)),
    rng
  );
  const repeated = shuffleItems(
    available.filter((item) => lastSet.has(item.id)),
    rng
  );
  return [...fresh, ...repeated].slice(0, count);
}

function getBargainCandidates(state: GameState): ItemDef[] {
  const uncontractedShopItems = ITEMS.filter(
    (item) =>
      item.source === 'shop' &&
      item.shopId !== null &&
      !isShopUnlocked(state, item.shopId) &&
      (state.gateStage >= 1 || item.route === 'd1' || item.route === 'd2')
  );

  const salvageRoutes = new Set<string>(['f1']);
  if (state.debtCleared || state.gateStage >= 1) {
    salvageRoutes.add('f2');
  }
  if (state.gateStage >= 3) {
    salvageRoutes.add('f3');
  }
  const salvageItems = ITEMS.filter(
    (item) =>
      salvageRoutes.has(item.route) &&
      (item.tier === 'base' || item.tier === 'mid')
  );

  const combined = [...uncontractedShopItems, ...salvageItems];
  if (combined.length > 0) {
    return combined;
  }

  return ITEMS.filter(
    (item) =>
      (item.route === 'd1' ||
        item.route === 'd2' ||
        item.route === 'r2' ||
        item.route === 'f1' ||
        item.route === 'f2' ||
        item.route === 'f3') &&
      (item.tier === 'base' || item.tier === 'mid')
  );
}

function setBargainItem(
  state: GameState,
  item: ItemDef,
  qty: number,
  pickedIds: Set<string>,
  rng: RngFn
): void {
  const trader = state.trader;
  trader.stock[item.id] = qty;
  trader.bargainIds.push(item.id);
  pickedIds.add(item.id);

  const baseBuyPrice =
    item.buyPrice > 0
      ? item.buyPrice
      : Math.max(1, Math.round(item.sellPrice * SUPPLY_CONFIG.normalBuyPriceRate));
  const { min, max } = TRADER_CONFIG.bargainBuyPriceRateRange;
  const rate = min + Math.max(0, Math.min(1 - Number.EPSILON, rng())) * (max - min);
  trader.prices[item.id] = Math.min(
    baseBuyPrice,
    Math.max(1, Math.round(baseBuyPrice * rate))
  );
}

export function refreshMarketStockForDay(state: GameState): void {
  const dailyStock = getMarketDailyStock(state);
  const nextStock: Record<string, number> = {};
  for (const item of ITEMS) {
    if (item.source === 'shop' && item.shopId && isShopUnlocked(state, item.shopId)) {
      nextStock[item.id] = dailyStock;
    }
  }
  state.marketStock = nextStock;
}

export function stockUnlockedShop(state: GameState, shopId: ShopId): void {
  const dailyStock = getMarketDailyStock(state);
  for (const item of ITEMS) {
    if (item.source === 'shop' && item.shopId === shopId && canBuyFromMarket(state, item)) {
      state.marketStock[item.id] = dailyStock;
    }
  }
}

export function applyMarketStockGrowth(state: GameState, prevDailyStock: number): void {
  const delta = getMarketDailyStock(state) - prevDailyStock;
  if (delta <= 0) return;
  for (const item of ITEMS) {
    if (canBuyFromMarket(state, item)) {
      state.marketStock[item.id] = getMarketStock(state, item) + delta;
    }
  }
}

export function refreshTraderForDay(state: GameState, rng: RngFn = Math.random): void {
  const trader = state.trader;
  trader.route = null;
  trader.activeRoutes = [];
  trader.stock = {};
  trader.bargainIds = [];
  trader.prices = {};

  if (!state.traderBeacon) {
    trader.nextArrivalDay = 0;
    return;
  }

  const cycleDays = getTraderCycleDays(state);
  if (trader.nextArrivalDay <= 0) {
    trader.nextArrivalDay = state.day;
  }
  if (trader.nextArrivalDay > state.day) {
    return;
  }
  if (trader.nextArrivalDay < state.day) {
    const skippedArrivals = Math.ceil((state.day - trader.nextArrivalDay) / cycleDays);
    trader.nextArrivalDay += skippedArrivals * cycleDays;
    trader.arrivalCount += skippedArrivals;
    if (trader.nextArrivalDay !== state.day) {
      return;
    }
  }

  trader.nextArrivalDay = state.day + cycleDays;
  trader.arrivalCount += 1;

  let activeRoutes: TraderRoute[];
  if (state.gateStage >= TRADER_CONFIG.bothRoutesUnlockGateStage) {
    activeRoutes = ['e1', 'e2'];
  } else if (state.gateStage >= TRADER_CONFIG.e2UnlockGateStage) {
    activeRoutes = [trader.arrivalCount % 2 === 1 ? 'e1' : 'e2'];
  } else {
    activeRoutes = ['e1'];
  }

  const lastSet = new Set(trader.lastItemIds);
  const pickedIds = new Set<string>();

  // 通常枠：有効ルートに応じた base 品を選出
  for (const route of activeRoutes) {
    const pool = ITEMS.filter((item) => item.route === route && item.tier === 'base');
    const slotCount =
      activeRoutes.length === 1
        ? TRADER_CONFIG.normalSlotCount
        : route === 'e1'
          ? rollInt(2, 3, rng)
          : rollInt(3, TRADER_CONFIG.normalSlotCount, rng);
    const picks = pickAvoidingLast(pool, slotCount, lastSet, pickedIds, rng);
    const stockRange = TRADER_CONFIG.stockByRoute[route];
    for (const item of picks) {
      trader.stock[item.id] = rollInt(stockRange.min, stockRange.max, rng);
      trader.prices[item.id] = item.buyPrice;
      pickedIds.add(item.id);
    }
  }

  // 掘り出し物枠（1〜2品目・終盤は低確率で変異品）
  const bargainCount = rollInt(
    TRADER_CONFIG.bargainCountRange.min,
    TRADER_CONFIG.bargainCountRange.max,
    rng
  );
  const bargainPool = getBargainCandidates(state);
  const mutPool =
    state.gateStage >= 3 || state.end
      ? ITEMS.filter((item) => item.isMutation && item.mutationKind !== 'key')
      : [];

  for (let i = 0; i < bargainCount; i += 1) {
    const rollMut = mutPool.length > 0 && rng() < 0.15;
    const pool = rollMut ? mutPool : bargainPool;
    const pick = pickAvoidingLast(pool, 1, lastSet, pickedIds, rng)[0];
    if (!pick) continue;
    const qty = rollInt(
      TRADER_CONFIG.bargainStockRange.min,
      TRADER_CONFIG.bargainStockRange.max,
      rng
    );
    setBargainItem(state, pick, qty, pickedIds, rng);
  }

  trader.activeRoutes = activeRoutes;
  trader.route = activeRoutes[activeRoutes.length - 1] ?? null;
  trader.lastItemIds = Object.keys(trader.stock);

  if (TRADER_GREETING_LINES.length > 0) {
    trader.greetingIndex = rollInt(0, TRADER_GREETING_LINES.length - 1, rng);
  } else {
    trader.greetingIndex = 0;
  }

  const routeLabel = activeRoutes.map((r) => getTraderRouteLabel(r)).join('・');
  appendLog(
    state,
    `定期行商が入港しました【${routeLabel}】（${trader.lastItemIds.length}品目）`,
    'unl'
  );
  const greeting = TRADER_GREETING_LINES[trader.greetingIndex];
  if (greeting) {
    appendLog(state, `定期行商の船長「${greeting}」`, 'sys');
  }
}

export function purchaseTraderStock(state: GameState, itemId: string, qty: number): boolean {
  if (!Number.isInteger(qty) || qty <= 0 || !canBuyFromTrader(state, itemId)) return false;
  const item = getItem(itemId);
  if (!item) return false;

  const stock = getTraderStock(state, item);
  const totalCost = getCurrentTraderPrice(state, itemId) * qty;
  if (qty > stock || state.cr < totalCost) return false;

  state.cr -= totalCost;
  state.dayExp += totalCost;
  const remaining = stock - qty;
  if (remaining > 0) {
    state.trader.stock[item.id] = remaining;
  } else {
    delete state.trader.stock[item.id];
  }
  appendLog(state, `行商仕入れ: ${item.name} ×${qty} −${formatCr(totalCost)} CR`, 'sys');
  return true;
}
