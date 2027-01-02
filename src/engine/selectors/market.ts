/**
 * 常設店舗・市場在庫・定期行商に関する派生値計算（DOM非依存）。
 */
import {
  MARKET_STOCK_CONFIG,
  SHELF_STREAK_CONFIG,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
} from '../../config/balance.ts';
import { ITEMS, getItem } from '../../data/registry.ts';
import type { GameState, ItemDef, ShopId, TraderRoute } from '../../types.ts';
import { getCurrentNews, isNewsEffectActive } from './news.ts';
import { isTraderInPort } from './trader.ts';

export { isTraderInPort };

export function getEffectiveDemand(state: GameState, itemId: string, baseDemand: number): number {
  const streak = Math.max(0, Math.floor(state.shelfStreak?.[itemId] || 0));
  if (streak <= 0 || baseDemand >= SHELF_STREAK_CONFIG.maxEffectiveDemand) {
    return baseDemand;
  }
  const maxAllowed = Math.min(
    SHELF_STREAK_CONFIG.maxEffectiveDemand,
    baseDemand + SHELF_STREAK_CONFIG.maxDemandBonus
  );
  return Math.min(maxAllowed, baseDemand + streak * SHELF_STREAK_CONFIG.demandBonusPerDay);
}

export function isShopUnlocked(state: GameState, shopId: ShopId): boolean {
  return shopId === 'junk' || Boolean(state.unlockedShops[shopId]);
}

export function canBuyFromMarket(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || item.source !== 'shop' || item.buyPrice <= 0 || !item.shopId) {
    return false;
  }
  return isShopUnlocked(state, item.shopId);
}

export function getShopItems(state: GameState, shopId: ShopId): readonly ItemDef[] {
  return ITEMS.filter((item) => item.shopId === shopId && canBuyFromMarket(state, item));
}

export function getMarketDailyStock(state: GameState): number {
  if (!state.debtCleared) {
    return MARKET_STOCK_CONFIG.debtRepayingDailyStock;
  }
  return (
    MARKET_STOCK_CONFIG.dailyStockByGateStage[state.gateStage] ??
    MARKET_STOCK_CONFIG.dailyStockByGateStage[0]
  );
}

export function getMarketStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item || !canBuyFromMarket(state, item)) return 0;
  if (Object.prototype.hasOwnProperty.call(state.marketStock, item.id)) {
    const raw = state.marketStock[item.id];
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : getMarketDailyStock(state);
  }
  return getMarketDailyStock(state);
}

export function getTraderCycleDays(state: GameState): number {
  return TRADER_CONFIG.cycleDaysByGateStage[state.gateStage] ?? TRADER_CONFIG.cycleDaysByGateStage[0];
}

export function getTraderRouteLabel(route: TraderRoute): string {
  return route === 'e2' ? '深域便' : '外縁便';
}

export function getTraderStock(state: GameState, itemOrId: ItemDef | string): number {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return 0;
  return Math.max(0, Math.floor(state.trader.stock[item.id] || 0));
}

export function canBuyFromTrader(state: GameState, itemOrId: ItemDef | string): boolean {
  const item = typeof itemOrId === 'string' ? getItem(itemOrId) : itemOrId;
  if (!item) return false;
  return isTraderInPort(state) && getTraderStock(state, item) > 0;
}

export function getTraderReferenceBuyPrice(item: ItemDef): number {
  return item.buyPrice > 0
    ? item.buyPrice
    : Math.max(1, Math.round(item.sellPrice * SUPPLY_CONFIG.normalBuyPriceRate));
}

export function getCurrentTraderPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const basePrice = state.trader.prices?.[itemId] ?? item.buyPrice;
  if (basePrice <= 0) return 0;
  const mult = isNewsEffectActive(state)
    ? (getCurrentNews(state).traderPriceMultiplier ?? 1)
    : 1;
  return Math.max(1, Math.round(basePrice * mult));
}
