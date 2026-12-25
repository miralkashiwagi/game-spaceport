/**
 * 市場購入・卸発注・定期行商購入・店舗契約・ビーコン設置アクション（DOM非依存）。
 */
import { SHOP_CONFIG, SUPPLY_CONFIG, TRADER_CONFIG } from '../../config/balance.ts';
import { getItem } from '../../data/registry.ts';
import { formatNumber } from '../../shared/format.ts';
import type { ActionResult, GameState, ShopId } from '../../types.ts';
import { grantItemWithDestination } from '../inventory.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canStoreItem,
  getCurrentTraderPrice,
  getEffectiveBuyPrice,
  getMarketStock,
  getTraderStock,
  isMarketPurchaseBlockedByDock,
  isShopUnlocked,
  isWholesaleUnlocked,
} from '../selectors.ts';
import { purchaseTraderStock, stockUnlockedShop } from '../shops.ts';
import { appendLog } from '../state.ts';

const OVERFLOW_DOCK_LOCK_TOAST = '一時保管ドックの未回収品を先に片付けてください（陳列棚・倉庫にある商品は購入可）';

function finalizePurchasedItem(
  state: GameState,
  itemId: string,
  itemName: string,
  qty: number
): ActionResult {
  const grant = grantItemWithDestination(state, itemId, qty);
  if (!grant.ok) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（廃棄か設備拡張）' };
  }
  if (grant.destination === 'shelf_new') {
    appendLog(state, `陳列棚へ配置: ${itemName} ×${qty}（倉庫満杯）`, 'sys');
    return { ok: true, toast: '倉庫が満杯のため陳列棚へ配置しました' };
  }
  return { ok: true };
}

export function buyItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  if (isMarketPurchaseBlockedByDock(state, itemId)) {
    return { ok: false, toast: OVERFLOW_DOCK_LOCK_TOAST };
  }
  const item = getItem(itemId);
  const amount = Math.floor(qty);
  if (!item || !Number.isFinite(qty) || amount <= 0) return { ok: false };

  if (!canBuyFromMarket(state, item)) {
    return { ok: false, toast: '現在この商品は市場から仕入れできません' };
  }

  const stock = getMarketStock(state, item);
  if (amount > stock) {
    return {
      ok: false,
      toast:
        stock <= 0
          ? '本日の市場在庫は売り切れです'
          : `市場在庫が不足しています（残り ${stock}個）`,
    };
  }

  const totalCost = getEffectiveBuyPrice(state, itemId) * amount;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（廃棄か設備拡張）' };
  }

  state.cr -= totalCost;
  state.dayExp += totalCost;
  state.marketStock[item.id] = stock - amount;
  return finalizePurchasedItem(state, itemId, item.name, amount);
}

export function buyTraderItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  if (isMarketPurchaseBlockedByDock(state, itemId)) {
    return { ok: false, toast: OVERFLOW_DOCK_LOCK_TOAST };
  }
  const item = getItem(itemId);
  if (!item || !Number.isInteger(qty) || qty <= 0 || !canBuyFromTrader(state, item)) {
    return { ok: false, toast: '現在この商品は行商から仕入れできません' };
  }

  const stock = getTraderStock(state, item);
  if (qty > stock) {
    return { ok: false, toast: `行商在庫が不足しています（残り ${stock}個）` };
  }

  const totalCost = getCurrentTraderPrice(state, itemId) * qty;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（廃棄か設備拡張）' };
  }

  if (!purchaseTraderStock(state, itemId, qty)) {
    return { ok: false, toast: '行商在庫が更新されました。もう一度お試しください' };
  }
  return finalizePurchasedItem(state, itemId, item.name, qty);
}

export function buyWholesaleItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  if (isMarketPurchaseBlockedByDock(state, itemId)) {
    return { ok: false, toast: OVERFLOW_DOCK_LOCK_TOAST };
  }
  const item = getItem(itemId);
  const amount = Math.floor(qty);
  if (!item || !Number.isFinite(qty) || amount <= 0) return { ok: false };

  if (!isWholesaleUnlocked(state, itemId)) {
    return {
      ok: false,
      toast: `卸発注は累計${SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold}個販売で解放されます`,
    };
  }

  const totalCost = item.wholesalePrice * amount;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚の枠がいっぱいです（廃棄か設備拡張）' };
  }

  state.cr -= totalCost;
  state.dayExp += totalCost;
  return finalizePurchasedItem(state, itemId, item.name, amount);
}

export function unlockShop(
  state: GameState,
  shopId: ShopId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const shop = SHOP_CONFIG.find((entry) => entry.id === shopId);
  if (!shop) return { ok: false };
  if (isShopUnlocked(state, shopId)) {
    return { ok: false, toast: 'すでに契約済みの店舗です' };
  }
  if (state.cr < shop.unlockCost) {
    return { ok: false, toast: `契約金が不足しています（必要: ${formatNumber(shop.unlockCost)} CR）` };
  }

  state.cr -= shop.unlockCost;
  state.unlockedShops[shopId] = true;
  stockUnlockedShop(state, shopId);
  appendLog(state, `店舗契約: ${shop.name}（−${formatNumber(shop.unlockCost)} CR）`, 'unl');
  return { ok: true, toast: `${shop.name}と取引契約を締結しました` };
}

export function installTraderBeacon(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  if (state.traderBeacon) {
    return { ok: false, toast: '定期行商ビーコンはすでに設置済みです' };
  }
  if (state.cr < TRADER_CONFIG.beaconCost) {
    return {
      ok: false,
      toast: `設置費用が不足しています（必要: ${formatNumber(TRADER_CONFIG.beaconCost)} CR）`,
    };
  }

  state.cr -= TRADER_CONFIG.beaconCost;
  state.traderBeacon = true;
  state.trader.nextArrivalDay = state.day + 1;
  appendLog(
    state,
    `定期行商ビーコン設置: Day ${state.trader.nextArrivalDay} より入港開始（−${formatNumber(TRADER_CONFIG.beaconCost)} CR）`,
    'unl'
  );
  return {
    ok: true,
    toast: `定期行商ビーコンを設置しました（Day ${state.trader.nextArrivalDay} 初回入港予定）`,
  };
}
