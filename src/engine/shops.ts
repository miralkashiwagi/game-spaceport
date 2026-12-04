/**
 * 常設専門店と定期行商の在庫管理。
 */
import { TRADER_CONFIG } from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import type { GameState, RngFn, TraderRoute } from '../types.ts';
import {
  canBuyFromTrader,
  getCurrentTraderPrice,
  getTraderRouteLabel,
  getTraderStock,
} from './selectors.ts';
import { appendLog } from './state.ts';

function formatCr(n: number): string {
  return Math.round(n).toLocaleString();
}

export function refreshTraderForDay(state: GameState, rng: RngFn = Math.random): void {
  const trader = state.trader;
  trader.route = null;
  trader.stock = {};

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

  for (const item of ITEMS) {
    if (item.source !== 'trader' || item.id.split('_')[1] !== route || item.unlockPhase > state.phase) {
      continue;
    }
    trader.stock[item.id] =
      stockRange.min + Math.floor(rng() * (stockRange.max - stockRange.min + 1));
  }

  trader.route = route;
  appendLog(state, `定期行商（${getTraderRouteLabel(route)}）が入港しました（${Object.keys(trader.stock).length}品目）`, 'unl');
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