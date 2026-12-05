/**
 * 常設専門店と定期行商の在庫管理。
 */
import { TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import type { GameState, ItemDef, RngFn, TraderRoute } from '../types.ts';
import {
  canBuyFromTrader,
  getCurrentTraderPrice,
  getTraderStock,
} from './selectors.ts';
import { appendLog } from './state.ts';

function formatCr(n: number): string {
  return Math.round(n).toLocaleString();
}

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

function getEarlyBargainPool(phase: number): ItemDef[] {
  if (phase === 2) {
    return ITEMS.filter((item) => item.id.endsWith('_f1_base'));
  }
  if (phase === 3) {
    return ITEMS.filter(
      (item) =>
        item.id === 'food_d1_base' ||
        item.id === 'food_d2_base' ||
        item.id === 'med_d1_base' ||
        item.id === 'med_d2_base' ||
        item.id.endsWith('_f2_base')
    );
  }
  if (phase === 4) {
    return ITEMS.filter(
      (item) =>
        item.id === 'arm_d1_base' ||
        item.id === 'arm_d2_base' ||
        item.id === 'gad_d1_base' ||
        item.id === 'gad_d2_base' ||
        item.id.endsWith('_e2_base') ||
        item.id.endsWith('_f2_base')
    );
  }
  if (phase === 5) {
    return ITEMS.filter((item) => item.id.endsWith('_r2_base') || item.id.endsWith('_f3_base'));
  }
  return [];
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
  if (item.buyPrice > 0) {
    const { min, max } = TRADER_CONFIG.bargainBuyPriceRateRange;
    const rate = min + Math.max(0, Math.min(1 - Number.EPSILON, rng())) * (max - min);
    trader.prices[item.id] = Math.max(1, Math.round(item.buyPrice * rate));
  } else {
    trader.prices[item.id] = Math.max(
      1,
      Math.round(item.sellPrice * TRADER_CONFIG.bargainSellPriceRate)
    );
  }
}

export function refreshTraderForDay(state: GameState, rng: RngFn = Math.random): void {
  const trader = state.trader;
  trader.route = null;
  trader.stock = {};
  trader.bargainIds = [];
  trader.prices = {};

  if (trader.nextArrivalDay > state.day) return;
  if (trader.nextArrivalDay < state.day) {
    const skippedArrivals = Math.ceil((state.day - trader.nextArrivalDay) / TRADER_CONFIG.cycleDays);
    trader.nextArrivalDay += skippedArrivals * TRADER_CONFIG.cycleDays;
    if (state.phase >= TRADER_CONFIG.e1UnlockPhase) {
      trader.arrivalCount += skippedArrivals;
    }
    if (trader.nextArrivalDay !== state.day) return;
  }

  trader.nextArrivalDay += TRADER_CONFIG.cycleDays;
  if (state.phase < TRADER_CONFIG.e1UnlockPhase) return;

  trader.arrivalCount += 1;
  const expectedRoute: TraderRoute = trader.arrivalCount % 2 === 1 ? 'e1' : 'e2';
  const route: TraderRoute =
    expectedRoute === 'e2' && state.phase < TRADER_CONFIG.e2UnlockPhase ? 'e1' : expectedRoute;
  const stockRange = TRADER_CONFIG.stockByRoute[route];
  const lastSet = new Set(trader.lastItemIds);
  const pickedIds = new Set<string>();

  // 通常枠：解禁済みの e1 / e2 の *_base プールから前回と被りにくいように3品目選出
  const normalPool = ITEMS.filter(
    (item) =>
      item.source === 'trader' &&
      item.id.split('_')[1] === route &&
      item.unlockPhase <= state.phase
  );
  const normalPicks = pickAvoidingLast(
    normalPool,
    TRADER_CONFIG.normalSlotCount,
    lastSet,
    pickedIds,
    rng
  );
  for (const item of normalPicks) {
    trader.stock[item.id] = rollInt(stockRange.min, stockRange.max, rng);
    pickedIds.add(item.id);
  }

  // 掘り出し物枠（1〜2品目）
  const bargainCount = rollInt(
    TRADER_CONFIG.bargainCountRange.min,
    TRADER_CONFIG.bargainCountRange.max,
    rng
  );
  const effectivePhase = state.end ? 8 : state.phase;
  if (effectivePhase <= 5) {
    const pool = getEarlyBargainPool(effectivePhase);
    const picks = pickAvoidingLast(pool, bargainCount, lastSet, pickedIds, rng);
    for (const item of picks) {
      const qty = rollInt(
        TRADER_CONFIG.earlyBargainStockRange.min,
        TRADER_CONFIG.earlyBargainStockRange.max,
        rng
      );
      setBargainItem(state, item, qty, pickedIds, rng);
    }
  } else {
    const lateStandardPool = ITEMS.filter(
      (item) =>
        item.id.endsWith('_f2_base') ||
        item.id.endsWith('_f3_base') ||
        item.id.endsWith('_sp_step2') ||
        item.id.endsWith('_r1_alt_mid')
    );
    const lateMutPool = ITEMS.filter((item) => item.isMutation);

    for (let i = 0; i < bargainCount; i += 1) {
      const isMutRoll = rng() < TRADER_CONFIG.lateBargainMutChance;
      const pool = isMutRoll ? lateMutPool : lateStandardPool;
      const pick = pickAvoidingLast(pool, 1, lastSet, pickedIds, rng)[0];
      if (!pick) continue;
      let qty: number;
      if (pick.isMutation) {
        qty = rollInt(
          TRADER_CONFIG.lateBargainMutStockRange.min,
          TRADER_CONFIG.lateBargainMutStockRange.max,
          rng
        );
      } else if (pick.id.endsWith('_f2_base') || pick.id.endsWith('_f3_base')) {
        qty = rollInt(
          TRADER_CONFIG.lateBargainFStockRange.min,
          TRADER_CONFIG.lateBargainFStockRange.max,
          rng
        );
      } else {
        qty = rollInt(
          TRADER_CONFIG.lateBargainStepStockRange.min,
          TRADER_CONFIG.lateBargainStepStockRange.max,
          rng
        );
      }
      setBargainItem(state, pick, qty, pickedIds, rng);
    }
  }

  trader.lastItemIds = Object.keys(trader.stock);
  trader.route = route;
  appendLog(state, `定期行商が入港しました（${Object.keys(trader.stock).length}品目）`, 'unl');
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
  state.trader.stock[item.id] = stock - qty;
  appendLog(state, `行商仕入れ: ${item.name} ×${qty} −${formatCr(totalCost)} CR`, 'sys');
  return true;
}