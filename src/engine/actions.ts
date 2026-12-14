/**
 * プレイヤー操作および自動化アクション（DOM非依存・v2）。
 * すべての操作関数は結果オブジェクトを返し、UI側でトースト・モーダル・再描画を行う。
 */
import {
  BUSTLE_CONFIG,
  DEBT_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SHOP_CONFIG,
  SUPPLY_CONFIG,
  TRADER_CONFIG,
} from '../config/balance.ts';
import {
  GENRES,
  ITEMS,
  getAutoProducer,
  getFacility,
  getItem,
  getTpUpgrade,
} from '../data/registry.ts';
import { getDebtDroneEarlyClearLine, getStoryBeat } from '../data/stories.ts';
import type {
  ActionResult,
  AutoProducerId,
  FacilityId,
  GameState,
  GenreId,
  ItemUseKind,
  MorningAutoOrderNotice,
  MutationKind,
  RebuildActionResult,
  RngFn,
  SalvagePolicy,
  SalvageZoneId,
  ShelfSlot,
  ShopId,
  TpUpgradeId,
} from '../types.ts';
import {
  cleanupZeroInventory,
  consumeItemStock,
  grantItemOrDock,
  grantItemWithDestination,
} from './inventory.ts';
import { generateFailureByproduct } from './recycling.ts';
import {
  dispatchSalvageMission,
  setSalvagePolicy,
  setSalvageTarget,
  toggleSalvageAutoDispatch,
} from './salvage.ts';
import {
  canBuyFromMarket,
  canBuyFromTrader,
  canStoreItem,
  getAutoProducerMaxCount,
  getAutoProducerPrice,
  getBustle,
  getCurrentPrice,
  getCurrentTraderPrice,
  getDailyEnergyMax,
  getEarlyRepayBonusTp,
  getEffectiveAutoBuyPrice,
  getEffectiveBuyPrice,
  getGatePartialPayStep,
  getGateRepairProgress,
  getItemAnalyzeTp,
  getItemUseActions,
  getMarketDailyStock,
  getMarketStock,
  getMorningAutoTargetQty,
  getMutationProbability,
  getNewsDemandMultiplier,
  getRealtimeAutoTargetQty,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessRate,
  getShelfSlotByItemId,
  getStorageCapacity,
  getStorageUsed,
  getTotalOwnedCount,
  getTpUpgradeCost,
  getTraderCycleDays,
  getTraderStock,
  getWarehouseItemIds,
  hasStorageSlot,
  isAnyAutoEnabled,
  isAutoProducerUnlocked,
  isBustleBoomActive,
  isFacilityLevelUnlocked,
  isGenreNewsDebuffed,
  isMarketPurchaseBlockedByDock,
  isMorningAutoUnlocked,
  isOnShelf,
  isProtectedFromAutoShelf,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isShopUnlocked,
  isWholesaleUnlocked,
} from './selectors.ts';
import { applyMarketStockGrowth, purchaseTraderStock, stockUnlockedShop } from './shops.ts';
import { appendLog } from './state.ts';
import { getGateStageStoryId, markStorySeen } from './stories.ts';

const OVERFLOW_DOCK_LOCK_TOAST = '一時保管ドックの未回収品を先に片付けてください（陳列棚・倉庫にある商品は購入可）';

function formatCr(n: number): string {
  return Math.round(n).toLocaleString();
}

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

// ===========================================================================
// 市場購入・店舗契約・定期行商ビーコン
// ===========================================================================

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
    return { ok: false, toast: `契約金が不足しています（必要: ${formatCr(shop.unlockCost)} CR）` };
  }

  state.cr -= shop.unlockCost;
  state.unlockedShops[shopId] = true;
  stockUnlockedShop(state, shopId);
  appendLog(state, `店舗契約: ${shop.name}（−${formatCr(shop.unlockCost)} CR）`, 'unl');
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
      toast: `設置費用が不足しています（必要: ${formatCr(TRADER_CONFIG.beaconCost)} CR）`,
    };
  }

  state.cr -= TRADER_CONFIG.beaconCost;
  state.traderBeacon = true;
  state.trader.nextArrivalDay = state.day + 1;
  appendLog(
    state,
    `定期行商ビーコン設置: Day ${state.trader.nextArrivalDay} より入港開始（−${formatCr(TRADER_CONFIG.beaconCost)} CR）`,
    'unl'
  );
  return {
    ok: true,
    toast: `定期行商ビーコンを設置しました（Day ${state.trader.nextArrivalDay} 初回入港予定）`,
  };
}

// ===========================================================================
// リビルド（1回ごと独立成否・変異抽選・副産物・一時保管ドック対応）
// ===========================================================================

export function rebuildItem(
  state: GameState,
  itemId: string,
  count: number | 'all',
  isRunning = false,
  rng: RngFn = Math.random
): RebuildActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item?.rebuild || !isRebuildUnlocked(state, itemId)) {
    return { ok: false };
  }

  const recipe = item.rebuild;
  const k = getRebuildCost(state, itemId);
  const maxIterations = count === 'all' ? 9999 : Math.max(1, Math.floor(Number(count) || 1));
  const energyCost = getRebuildEnergyCost(state, itemId);
  const successRate = getRebuildSuccessRate(state, itemId);
  const mutationProb = getMutationProbability(state, itemId);

  const shelfSlot = getShelfSlotByItemId(state, itemId);
  const getAvailableStock = (): number => (shelfSlot ? shelfSlot.q : state.inv[itemId] || 0);

  if (getAvailableStock() < k) {
    return { ok: false, toast: `素材が不足しています（必要: ${k}個）` };
  }
  if (state.en < energyCost) {
    return { ok: false, toast: `ENが不足しています（必要: ${energyCost} EN）` };
  }

  const prevRebuilds = state.totalRebuilds;
  let normalCount = 0;
  let mutationCount = 0;
  let failCount = 0;
  let byproductCount = 0;
  let dockedCount = 0;
  let placedOnEmptyShelf = false;
  let iterations = 0;
  let energySpent = 0;
  const mutationKinds: MutationKind[] = [];
  const mutationCountsById: Record<string, number> = {};

  while (iterations < maxIterations && getAvailableStock() >= k && state.en >= energyCost) {
    state.en -= energyCost;
    energySpent += energyCost;
    if (shelfSlot) {
      shelfSlot.q -= k;
    } else {
      state.inv[itemId] = (state.inv[itemId] || 0) - k;
      cleanupZeroInventory(state, itemId);
    }

    state.totalRebuilds += 1;
    iterations += 1;

    const isSuccess = successRate >= 100 || rng() * 100 < successRate;
    if (!isSuccess) {
      failCount += 1;
      const bp = generateFailureByproduct(state, item.genre, recipe.difficulty);
      if (bp) {
        byproductCount += 1;
        if (bp.destination === 'dock') dockedCount += 1;
        if (bp.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
      continue;
    }

    const mutIds = recipe.mutationIds ?? [];
    const isMut = mutIds.length > 0 && mutationProb > 0 && rng() < mutationProb;

    if (isMut) {
      const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
      const mutId = mutIds[Math.floor(clampedRoll * mutIds.length)];
      const grant = grantItemOrDock(state, mutId, 1);
      if (grant.ok) {
        mutationCount += 1;
        mutationCountsById[mutId] = (mutationCountsById[mutId] || 0) + 1;
        const mutItem = getItem(mutId);
        if (mutItem?.mutationKind) {
          mutationKinds.push(mutItem.mutationKind);
        }
        if (grant.destination === 'dock') dockedCount += 1;
        if (grant.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
    } else {
      const grant = grantItemOrDock(state, recipe.to, 1);
      if (grant.ok) {
        normalCount += 1;
        if (grant.destination === 'dock') dockedCount += 1;
        if (grant.destination === 'shelf_new') placedOnEmptyShelf = true;
      }
    }
  }

  if (shelfSlot) {
    tryRealtimeAutoOrderSlot(state, shelfSlot);
  } else {
    tryRealtimeAutoOrderStorageItem(state, itemId);
    cleanupZeroInventory(state, itemId);
  }

  const shelfSuffix = placedOnEmptyShelf ? '（陳列棚へ配置）' : '';
  const targetItem = getItem(recipe.to);

  for (const [mutId, qty] of Object.entries(mutationCountsById)) {
    const mutItem = getItem(mutId);
    if (mutItem) {
      appendLog(state, `変異発生！ ${mutItem.name} ×${qty} を入手${shelfSuffix}`, 'mut');
    }
  }
  if (normalCount > 0 && targetItem) {
    appendLog(
      state,
      `リビルド: ${item.name} ×${k * normalCount} → ${targetItem.name} ×${normalCount}${shelfSuffix}`,
      'sys'
    );
  }
  if (failCount > 0) {
    appendLog(state, `リビルド失敗: ${failCount}回（副産物 ${byproductCount}個回収）`, 'sys');
  }

  const rewardStep = REBUILD_CONFIG.tpRewardEveryRebuilds;
  const rewardCount =
    rewardStep > 0
      ? Math.floor(state.totalRebuilds / rewardStep) - Math.floor(prevRebuilds / rewardStep)
      : 0;
  const tpGain = Math.max(0, rewardCount) * REBUILD_CONFIG.tpRewardAmount;
  if (tpGain > 0) {
    state.tp += tpGain;
    appendLog(
      state,
      `リビルド熟練ボーナス: TP +${tpGain}（累計リビルド ${state.totalRebuilds.toLocaleString()}回 / 所持 ${state.tp} TP）`,
      'unl'
    );
  }

  const stoppedByEnergy =
    iterations < maxIterations && getAvailableStock() >= k && state.en < energyCost;

  const parts: string[] = [];
  if (mutationCount > 0) parts.push(`変異 ×${mutationCount}`);
  if (normalCount > 0) parts.push(`成功 ×${normalCount}`);
  if (failCount > 0) parts.push(`失敗 ×${failCount}`);
  const summaryPrefix = parts.length > 0 ? `${parts.join(' / ')} ` : '';
  let toast = stoppedByEnergy
    ? `${summaryPrefix}EN不足で停止（EN −${energySpent}）`
    : `${summaryPrefix}EN −${energySpent}`;
  if (tpGain > 0) {
    toast += ` / TP +${tpGain}`;
  }
  if (dockedCount > 0) {
    toast += `（${dockedCount}個を一時保管ドックへ収容）`;
  } else if (placedOnEmptyShelf) {
    toast += '（倉庫満杯のため陳列棚へ配置）';
  }

  return {
    ok: true,
    normalCount,
    mutationCount,
    failCount,
    mutationKinds,
    byproductCount,
    dockedCount,
    toast,
  };
}

// ===========================================================================
// 「使う」4アクション & TP恒久強化
// ===========================================================================

export function tryTriggerBustleBoom(state: GameState, rng: RngFn = Math.random): boolean {
  if (isBustleBoomActive(state)) return false;
  if (state.bustle < BUSTLE_CONFIG.bustleMax) return false;

  state.bustle = BUSTLE_CONFIG.bustleMax;
  const [minDays, maxDays] = BUSTLE_CONFIG.bustleBoomDurationDays;
  const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  const duration =
    minDays >= maxDays
      ? Math.max(1, minDays)
      : minDays + Math.floor(clampedRoll * (maxDays - minDays + 1));
  state.boomDaysLeft = duration;
  appendLog(state, `🔥 ブーム到来！店の賑わいが100%に到達（${duration}日間持続）`, 'news');
  return true;
}

export function useItem(
  state: GameState,
  itemId: string,
  kind: ItemUseKind,
  isRunning = false,
  rng: RngFn = Math.random
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item) return { ok: false };

  const availableActions = getItemUseActions(state, itemId);
  if (!availableActions.includes(kind)) {
    return { ok: false, toast: 'このアイテムにはその用途がありません' };
  }

  if (getTotalOwnedCount(state, itemId) < 1) {
    return { ok: false, toast: '在庫がありません' };
  }

  switch (kind) {
    case 'charge_en': {
      const effect = item.useEffect;
      if (!effect || effect.kind !== 'charge_en') return { ok: false };
      const maxEn = getDailyEnergyMax(state);
      if (state.en >= maxEn) {
        return { ok: false, toast: 'すでにエネルギーがMAXです' };
      }
      if (!consumeItemStock(state, itemId, 1)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const prevEn = state.en;
      if (effect.fullEn) {
        state.en = Math.max(state.en, maxEn);
      } else {
        const gain = effect.enAmount ?? 0;
        state.en = Math.max(state.en, Math.min(maxEn, state.en + gain));
      }
      if (effect.nextDayMaxEnBonus) {
        state.nextDayMaxEnBonus += effect.nextDayMaxEnBonus;
      }

      const gained = Math.max(0, state.en - prevEn);
      const bonusMsg = effect.nextDayMaxEnBonus
        ? `（翌日最大EN +${effect.nextDayMaxEnBonus}）`
        : '';
      appendLog(state, `リアクター給電: ${item.name}（EN +${gained}${bonusMsg}）`, 'sys');
      return {
        ok: true,
        toast: `給電完了: EN ${state.en}/${getDailyEnergyMax(state)}${bonusMsg}`,
      };
    }

    case 'boost_buzz': {
      const effect = item.useEffect;
      if (!effect || effect.kind !== 'boost_buzz') return { ok: false };
      if (isBustleBoomActive(state)) {
        return { ok: false, toast: 'すでにブーム中です' };
      }
      if (!consumeItemStock(state, itemId, 1)) {
        return { ok: false, toast: '在庫がありません' };
      }
      if (effect.maxBuzz) {
        state.bustle = BUSTLE_CONFIG.bustleMax;
      } else {
        state.bustle = Math.min(
          BUSTLE_CONFIG.bustleMax,
          getBustle(state) + (effect.buzzAmount ?? 0)
        );
      }
      const boomStarted = tryTriggerBustleBoom(state, rng);
      const bustleVal = Math.round(state.bustle);
      appendLog(state, `店頭振る舞い: ${item.name}（賑わい ${bustleVal}%）`, 'sys');
      if (boomStarted) {
        return {
          ok: true,
          toast: `店頭振る舞い完了！🔥 ブーム到来（${state.boomDaysLeft}日間・賑わい100%持続）`,
        };
      }
      return { ok: true, toast: `店頭振る舞い完了！賑わいが ${bustleVal}% になりました` };
    }

    case 'tune_success': {
      const effect = item.useEffect;
      if (!effect || effect.kind !== 'tune_success') return { ok: false };
      if (!consumeItemStock(state, itemId, 1)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const hadPrev = state.dayMedBuff !== null;
      state.dayMedBuff = {
        itemId: item.id,
        itemName: item.name,
        successBonus: effect.successBonus ?? 0,
        enCostMultiplier: effect.enCostMultiplier ?? 1,
        guaranteeSuccess: Boolean(effect.guaranteeSuccess),
      };
      const effectDesc = state.dayMedBuff.guaranteeSuccess
        ? '当日成功率100%'
        : state.dayMedBuff.enCostMultiplier < 1
          ? `消費EN ${Math.round(state.dayMedBuff.enCostMultiplier * 100)}%`
          : `成功率 +${state.dayMedBuff.successBonus}%`;
      appendLog(
        state,
        `工房チューニング${hadPrev ? '（上書き）' : ''}: ${item.name}（${effectDesc}）`,
        'sys'
      );
      return { ok: true, toast: `工房チューニング適用: ${effectDesc}` };
    }

    case 'analyze_tp': {
      if (!consumeItemStock(state, itemId, 1)) {
        return { ok: false, toast: '在庫がありません' };
      }
      const tpGain = getItemAnalyzeTp(itemId);
      state.tp += tpGain;
      appendLog(state, `技術解析: ${item.name} → TP +${tpGain}（累計 ${state.tp} TP）`, 'unl');
      return { ok: true, toast: `技術解析: TP +${tpGain}（所持 ${state.tp} TP）` };
    }
  }
}

export function upgradeTpStat(
  state: GameState,
  id: TpUpgradeId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const def = getTpUpgrade(id);
  if (!def) return { ok: false };

  const currentLv = state.tpLv[id] || 0;
  if (currentLv >= def.maxLevel) {
    return { ok: false, toast: 'すでに最大レベルです' };
  }

  const cost = getTpUpgradeCost(id, currentLv);
  if (state.tp < cost) {
    return { ok: false, toast: `TPが不足しています（必要: ${cost} TP）` };
  }

  state.tp -= cost;
  state.tpLv[id] = currentLv + 1;

  if (id === 'techEnergy') {
    const nextMaxEn = getDailyEnergyMax(state);
    state.en = Math.min(nextMaxEn, state.en + def.effectPerLevel);
  }

  appendLog(state, `TP強化: ${def.name} Lv${state.tpLv[id]}（−${cost} TP）`, 'unl');
  return { ok: true, toast: `${def.name} Lv${state.tpLv[id]} に強化しました` };
}

// ===========================================================================
// 一時保管ドック操作
// ===========================================================================

export function claimOverflowDockItem(
  state: GameState,
  itemId: string,
  qty?: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  const available = state.overflowDock[itemId] || 0;
  const amount = qty === undefined ? available : Math.floor(qty);
  if (!item || available <= 0 || !Number.isFinite(amount) || amount <= 0 || amount > available) {
    return { ok: false, toast: '受け取り数量を確認してください' };
  }

  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  const grant = grantItemWithDestination(state, itemId, amount);
  if (!grant.ok) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  const remaining = available - amount;
  if (remaining > 0) {
    state.overflowDock[itemId] = remaining;
  } else {
    delete state.overflowDock[itemId];
  }

  const placedOnShelf = grant.destination === 'shelf_new';
  appendLog(
    state,
    placedOnShelf
      ? `ドック回収: ${item.name} ×${amount}（陳列棚へ配置）`
      : `ドック回収: ${item.name} ×${amount}`,
    'sys'
  );
  return placedOnShelf
    ? { ok: true, toast: '倉庫が満杯のため陳列棚へ配置しました' }
    : { ok: true };
}

export function claimAllOverflowDock(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  const entries = Object.entries(state.overflowDock);
  if (entries.length === 0) {
    return { ok: false, toast: '一時保管ドックは空です' };
  }

  let movedItems = 0;
  let movedQty = 0;
  let remainingItems = 0;

  for (const [itemId, qty] of entries) {
    if (qty <= 0) {
      delete state.overflowDock[itemId];
      continue;
    }
    if (!canStoreItem(state, itemId)) {
      remainingItems += 1;
      continue;
    }
    const grant = grantItemWithDestination(state, itemId, qty);
    if (!grant.ok) {
      remainingItems += 1;
      continue;
    }
    delete state.overflowDock[itemId];
    movedItems += 1;
    movedQty += qty;
  }

  if (movedItems === 0) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  appendLog(state, `ドック一括回収: ${movedItems}種 ${movedQty}個を回収`, 'sys');
  if (remainingItems > 0) {
    return {
      ok: true,
      toast: `${movedQty}個を回収しました（残り${remainingItems}種は枠不足のため残留）`,
    };
  }
  return { ok: true, toast: `一時保管ドックから${movedQty}個をすべて回収しました` };
}

export function discardOverflowDockItem(
  state: GameState,
  itemId: string,
  qty?: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  const available = state.overflowDock[itemId] || 0;
  const amount = qty === undefined ? available : Math.floor(qty);
  if (!item || available <= 0 || !Number.isFinite(amount) || amount <= 0 || amount > available) {
    return { ok: false };
  }

  const remaining = available - amount;
  if (remaining > 0) {
    state.overflowDock[itemId] = remaining;
  } else {
    delete state.overflowDock[itemId];
  }

  appendLog(state, `ドック破棄: ${item.name} ×${amount}`, 'sys');
  return { ok: true };
}

export function discardAllOverflowDock(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  const entries = Object.entries(state.overflowDock);
  if (entries.length === 0) {
    return { ok: false, toast: '一時保管ドックは空です' };
  }

  let totalQty = 0;
  for (const [itemId, qty] of entries) {
    if (qty > 0) totalQty += qty;
    delete state.overflowDock[itemId];
  }

  appendLog(state, `ドック一括破棄: ${totalQty}個を破棄`, 'sys');
  return { ok: true, toast: `${totalQty}個を破棄しました` };
}

// ===========================================================================
// 棚・倉庫操作（在庫0自動消滅徹底）
// ===========================================================================

export function setShelfSlot(
  state: GameState,
  slotIndex: number,
  nextItemId: string | null,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot) return { ok: false };
  if (nextItemId && !getItem(nextItemId)) return { ok: false };

  const prevInv = { ...state.inv };
  const prevUsed = getStorageUsed(state);
  const prevId = slot.id;
  const prevQty = slot.q;

  // 在庫0の棚を戻すときは倉庫に0キーを作らない
  if (prevId && prevQty > 0) {
    state.inv[prevId] = (state.inv[prevId] || 0) + prevQty;
  }

  slot.id = nextItemId || null;
  slot.q = 0;

  if (slot.id) {
    slot.q = state.inv[slot.id] || 0;
    delete state.inv[slot.id];
  }

  cleanupZeroInventory(state);

  const nextUsed = getStorageUsed(state);
  if (nextUsed > getStorageCapacity(state) && nextUsed > prevUsed) {
    state.inv = prevInv;
    slot.id = prevId;
    slot.q = prevQty;
    return { ok: false, toast: '倉庫の枠が足りません' };
  }

  return { ok: true };
}

export function removeShelfSlot(
  state: GameState,
  slotIndex: number,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot || !slot.id) return { ok: false };

  const itemId = slot.id;
  if (slot.q <= 0) {
    slot.id = null;
    slot.q = 0;
    return { ok: true };
  }

  const existingStorageSlot = hasStorageSlot(state, itemId);
  if (!existingStorageSlot && getStorageUsed(state) >= getStorageCapacity(state)) {
    return { ok: false, toast: '倉庫の枠が足りません' };
  }

  state.inv[itemId] = (state.inv[itemId] || 0) + slot.q;
  slot.id = null;
  slot.q = 0;
  return { ok: true };
}

export function discardInventoryItem(
  state: GameState,
  itemId: string,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item || !hasStorageSlot(state, itemId)) return { ok: false };
  const qty = state.inv[itemId] || 0;
  delete state.inv[itemId];
  appendLog(state, `${qty <= 0 ? '撤去' : '廃棄'}: ${item.name}`, 'sys');
  return { ok: true };
}

export function discardShelfSlot(
  state: GameState,
  slotIndex: number,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot || !slot.id) return { ok: false };
  const item = getItem(slot.id);
  const itemName = item?.name ?? slot.id;
  const qty = slot.q;
  slot.id = null;
  slot.q = 0;
  appendLog(state, `${qty <= 0 ? '撤去' : '廃棄'}: ${itemName}`, 'sys');
  return { ok: true };
}

const genreOrderMap = new Map<GenreId, number>(GENRES.map((genre, idx) => [genre.id, idx]));
const itemOrderMap = new Map<string, number>(ITEMS.map((item, idx) => [item.id, idx]));

export function sortWarehouseInventory(state: GameState): ActionResult {
  const keys = getWarehouseItemIds(state);
  if (keys.length === 0) {
    return { ok: false };
  }

  const sortedIds = [...keys].sort((a, b) => {
    const itemA = getItem(a);
    const itemB = getItem(b);
    const genreA = itemA
      ? (genreOrderMap.get(itemA.genre) ?? Number.MAX_SAFE_INTEGER)
      : Number.MAX_SAFE_INTEGER;
    const genreB = itemB
      ? (genreOrderMap.get(itemB.genre) ?? Number.MAX_SAFE_INTEGER)
      : Number.MAX_SAFE_INTEGER;
    if (genreA !== genreB) return genreA - genreB;

    const indexA = itemOrderMap.get(a) ?? Number.MAX_SAFE_INTEGER;
    const indexB = itemOrderMap.get(b) ?? Number.MAX_SAFE_INTEGER;
    return indexA - indexB;
  });

  const nextInv: Record<string, number> = {};
  for (const id of sortedIds) {
    nextInv[id] = state.inv[id];
  }
  state.inv = nextInv;
  return { ok: true, toast: '倉庫を整頓しました' };
}

export function toggleAutoShelfLock(state: GameState, itemId: string): ActionResult {
  const item = getItem(itemId);
  if (!item) return { ok: false };
  if (!state.autoShelfLock) {
    state.autoShelfLock = {};
  }
  if (state.autoShelfLock[itemId]) {
    delete state.autoShelfLock[itemId];
  } else {
    state.autoShelfLock[itemId] = true;
  }
  return { ok: true };
}

// ===========================================================================
// 設備・自動生産ユニット
// ===========================================================================

export function toggleFacilitySwitch(state: GameState, facilityId: FacilityId): ActionResult {
  const facility = getFacility(facilityId);
  if (!facility?.toggle) return { ok: false };
  if (!(state.lv[facilityId] > 0)) return { ok: false };
  const key = facility.toggle.stateKey;
  state[key] = !state[key];
  return { ok: true };
}

export function upgradeFacility(
  state: GameState,
  facilityId: FacilityId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const facility = getFacility(facilityId);
  if (!facility) return { ok: false };

  const lv = state.lv[facilityId] || 0;
  if (lv >= facility.costs.length) return { ok: false };

  const nextLv = lv + 1;
  if (!isFacilityLevelUnlocked(state, facilityId, nextLv)) {
    if (facility.requiresDebtCleared && !state.debtCleared) {
      return {
        ok: false,
        toast: '借金完済で解放されます',
      };
    }
    const reqStage = facility.requiredGateStageByLevel?.[lv] ?? 0;
    return {
      ok: false,
      toast: `ゲート修復 ${reqStage * 20}% に到達すると解放されます`,
    };
  }

  const cost = facility.costs[lv];
  if (state.cr < cost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= cost;
  state.lv[facilityId] = nextLv;

  if (facilityId === 'shelf') {
    state.shelf.push({ id: null, q: 0 });
  } else if (facilityId === 'reactor') {
    const nextMaxEn = getDailyEnergyMax(state);
    const gain = REBUILD_ENERGY_CONFIG.reactorBonusByLevel[nextLv - 1] ?? 0;
    state.en = Math.min(nextMaxEn, state.en + gain);
  }

  appendLog(state, `設備投資: ${facility.name} Lv${nextLv}`, 'unl');
  return { ok: true };
}

export function buyAutoProducer(
  state: GameState,
  id: AutoProducerId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const producer = getAutoProducer(id);
  if (!producer) return { ok: false };

  if (!isAutoProducerUnlocked(state, id)) {
    return {
      ok: false,
      toast: `ゲート修復 ${producer.requiredGateStage * 20}% で解禁されます`,
    };
  }

  const currentCount = state.autoProducers[id] || 0;
  const maxCount = getAutoProducerMaxCount(state, id);
  if (currentCount >= maxCount) {
    if (!state.debtCleared && maxCount < producer.maxCount) {
      return {
        ok: false,
        toast: `借金返済中は最大${maxCount}台までです（完済後に最大${producer.maxCount}台）`,
      };
    }
    return { ok: false, toast: '設置上限に達しています' };
  }
  const cost = getAutoProducerPrice(id, currentCount);
  if (state.cr < cost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= cost;
  state.autoProducers[id] = currentCount + 1;
  appendLog(
    state,
    `自動生産ユニット導入: ${producer.name}（${state.autoProducers[id]}台目） −${formatCr(cost)} CR`,
    'unl'
  );
  return { ok: true, toast: `${producer.name}（${state.autoProducers[id]}台目）を導入しました` };
}

export function toggleAutoProducer(state: GameState, id: AutoProducerId): ActionResult {
  const producer = getAutoProducer(id);
  if (!producer || (state.autoProducers[id] || 0) <= 0) return { ok: false };
  state.autoProducerEnabled[id] = !state.autoProducerEnabled[id];
  return { ok: true };
}

// ===========================================================================
// 借金返済 ＆ 星間ゲート5段階修復
// ===========================================================================

export function completeDebtRepayment(
  state: GameState,
  repaidDay: number
): { earlyBonusGranted: boolean; bonusTp: number } {
  const prevDailyStock = getMarketDailyStock(state);
  state.debt = 0;
  state.debtCleared = true;
  applyMarketStockGrowth(state, prevDailyStock);
  if (state.debtRepaidOnDay === null) {
    state.debtRepaidOnDay = repaidDay;
  }

  let earlyBonusGranted = false;
  let bonusTp = 0;
  if (!state.debtEarlyBonusClaimed && repaidDay <= state.debtDueDay) {
    bonusTp = getEarlyRepayBonusTp(repaidDay, state.debtDueDay);
    if (bonusTp > 0) {
      state.tp += bonusTp;
      state.debtEarlyBonusClaimed = true;
      earlyBonusGranted = true;
      appendLog(
        state,
        `早期完済ボーナス！ Day ${repaidDay} 完済により +${bonusTp} TP を獲得（所持 ${state.tp} TP）`,
        'unl'
      );
    }
  }

  markStorySeen(state, 'debt_cleared');
  appendLog(state, '借金完済！正規ショップ認可＆星間ゲート修復プロジェクト解禁', 'unl');
  return { earlyBonusGranted, bonusTp };
}

export function repayDebt(
  state: GameState,
  amountOrPayAll: number | boolean,
  isRunning = false
): ActionResult {
  if (isRunning || state.debtCleared || state.debt <= 0) return { ok: false };

  const amount =
    typeof amountOrPayAll === 'boolean'
      ? amountOrPayAll
        ? state.debt
        : Math.min(DEBT_CONFIG.partialRepayStep, state.debt)
      : Math.min(state.debt, Math.max(0, Math.floor(amountOrPayAll)));

  if (amount <= 0) return { ok: false };
  if (state.cr < amount) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= amount;
  state.debt = Math.max(0, state.debt - amount);

  if (state.debt === 0) {
    const { earlyBonusGranted, bonusTp } = completeDebtRepayment(state, state.day);
    const lines = [
      ...(earlyBonusGranted
        ? [
            `早期完済ボーナス達成（Day ${state.day} / 期日 Day ${state.debtDueDay}）：+${bonusTp} TP を獲得しました！`,
          ]
        : []),
      '「星間ゲート修復プロジェクト」が解禁されました。',
      '市場の仕入れ枠が拡大しました。',
      '資金と代替リビルド品を集めて、全5段階のゲート修復に挑みましょう！',
    ];
    return {
      ok: true,
      modal: {
        title: '借金完済 ― 正規ショップ認可',
        story: getStoryBeat('debt_cleared'),
        ...(earlyBonusGranted
          ? {
              dialogue: {
                speaker: 'debtDrone' as const,
                text: getDebtDroneEarlyClearLine(bonusTp),
              },
            }
          : {}),
        lines,
      },
    };
  }

  appendLog(state, `借金返済: −${formatCr(amount)} CR（残債 ${formatCr(state.debt)} CR）`, 'sys');
  return { ok: true, toast: `借金を ${formatCr(amount)} CR 返済しました` };
}

function consumeGatePartsFromStorageFirst(
  state: GameState,
  itemIds: readonly string[],
  requiredQty: number
): void {
  let remaining = requiredQty;

  // Pass 1: 倉庫から優先消費
  for (const itemId of itemIds) {
    if (remaining <= 0) break;
    const invQty = state.inv[itemId] || 0;
    if (invQty <= 0) continue;
    const take = Math.min(invQty, remaining);
    state.inv[itemId] = invQty - take;
    cleanupZeroInventory(state, itemId);
    remaining -= take;
  }

  // Pass 2: 足りなければ棚から消費
  for (const itemId of itemIds) {
    if (remaining <= 0) break;
    const shelfSlot = getShelfSlotByItemId(state, itemId);
    if (!shelfSlot || shelfSlot.q <= 0) continue;
    const take = Math.min(shelfSlot.q, remaining);
    shelfSlot.q -= take;
    remaining -= take;
  }
}

export function payGateRepairCredits(
  state: GameState,
  amountOrPayAll: number | boolean = true,
  isRunning = false
): ActionResult {
  if (isRunning || !state.debtCleared || state.gateStage >= 5) return { ok: false };
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate' || !progress.nextStage) return { ok: false };

  if (progress.creditsPaid) {
    return { ok: false, toast: '修復費用はすでに支払い済みです' };
  }

  const payAmount =
    typeof amountOrPayAll === 'boolean'
      ? amountOrPayAll
        ? progress.remainingCredits
        : Math.min(getGatePartialPayStep(progress.requiredCredits), progress.remainingCredits)
      : Math.min(progress.remainingCredits, Math.max(0, Math.floor(amountOrPayAll)));

  if (payAmount <= 0) return { ok: false };
  if (state.cr < payAmount) {
    return {
      ok: false,
      toast: `修復資金が不足しています（必要: ${formatCr(payAmount)} CR）`,
    };
  }

  state.cr -= payAmount;
  const nextPaid = Math.min(progress.requiredCredits, progress.creditsPaidAmount + payAmount);
  state.gateRepair.creditsPaid = nextPaid;
  const nextRemaining = Math.max(0, progress.requiredCredits - nextPaid);

  appendLog(
    state,
    nextRemaining > 0
      ? `ゲート修復費用支払い: ${progress.nextStage.name}（−${formatCr(payAmount)} CR / 残 ${formatCr(nextRemaining)} CR）`
      : `ゲート修復費用完納: ${progress.nextStage.name}（−${formatCr(payAmount)} CR）`,
    'sys'
  );
  return {
    ok: true,
    toast:
      nextRemaining > 0
        ? `修復費用 ${formatCr(payAmount)} CR を支払いました（残り ${formatCr(nextRemaining)} CR）`
        : `修復費用（計 ${formatCr(progress.requiredCredits)} CR）を完納しました`,
  };
}

export function deliverGateRepairPart(
  state: GameState,
  partIndex: number,
  isRunning = false
): ActionResult {
  if (isRunning || !state.debtCleared || state.gateStage >= 5) return { ok: false };
  if (!Number.isInteger(partIndex) || partIndex < 0) return { ok: false };
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate' || !progress.nextStage) return { ok: false };

  const partStatus = progress.parts[partIndex];
  if (!partStatus) return { ok: false };

  if (partStatus.deliveredComplete) {
    return { ok: false, toast: `${partStatus.label}はすでに納品完了しています` };
  }
  if (partStatus.deliverable <= 0) {
    return { ok: false, toast: `${partStatus.label}の所持在庫がありません` };
  }

  const deliverQty = partStatus.deliverable;
  consumeGatePartsFromStorageFirst(state, partStatus.matchingItemIds, deliverQty);
  const nextDeliveredList = progress.parts.map((p) => p.delivered);
  nextDeliveredList[partIndex] = partStatus.delivered + deliverQty;
  state.gateRepair.partsDelivered = nextDeliveredList;

  const nextDelivered = nextDeliveredList[partIndex];
  appendLog(
    state,
    `ゲート修復パーツ納品: ${partStatus.label} ×${deliverQty}（${nextDelivered}/${partStatus.required}）`,
    'sys'
  );
  const toast =
    nextDelivered >= partStatus.required
      ? `${partStatus.label} の納品が完了しました（${nextDelivered}/${partStatus.required}）`
      : `${partStatus.label} を ${deliverQty}個 納品しました（${nextDelivered}/${partStatus.required}）`;
  return { ok: true, toast };
}

export function repairGateStage(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !state.debtCleared || state.gateStage >= 5) return { ok: false };
  const progress = getGateRepairProgress(state);
  if (progress.mode !== 'gate' || !progress.nextStage) return { ok: false };

  if (!progress.creditsReady) {
    return {
      ok: false,
      toast: `修復資金が不足しています（必要: ${formatCr(progress.remainingCredits)} CR）`,
    };
  }
  if (!progress.partsReady) {
    return { ok: false, toast: '必要な代替パーツが不足しています' };
  }

  const nextStage = progress.nextStage;
  if (!progress.creditsPaid) {
    state.cr -= progress.remainingCredits;
  }
  for (const partStatus of progress.parts) {
    if (partStatus.remaining > 0) {
      consumeGatePartsFromStorageFirst(state, partStatus.matchingItemIds, partStatus.remaining);
    }
  }

  const prevDailyStock = getMarketDailyStock(state);
  state.gateStage = nextStage.stage;
  if (state.traderBeacon && state.trader.nextArrivalDay > 0) {
    const nextCycleDays = getTraderCycleDays(state);
    const maxNextArrivalDay = state.day + nextCycleDays;
    if (state.trader.nextArrivalDay > maxNextArrivalDay) {
      state.trader.nextArrivalDay = maxNextArrivalDay;
    }
  }
  state.gateRepair = { creditsPaid: 0, partsDelivered: [] };
  applyMarketStockGrowth(state, prevDailyStock);
  const storyId = getGateStageStoryId(nextStage.stage);
  markStorySeen(state, storyId);

  if (nextStage.stage === 5) {
    state.end = true;
    state.clearDay = state.day;
    appendLog(state, '星間ゲート再起動（100%）を達成！星間航路が開通しました！', 'unl');

    let topItemName = 'なし';
    let topSoldQty = 0;
    for (const [id, qty] of Object.entries(state.sold)) {
      if (qty > topSoldQty) {
        topSoldQty = qty;
        topItemName = getItem(id)?.name ?? id;
      }
    }

    return {
      ok: true,
      modal: {
        title: `星間ゲート再起動（100%）― ${nextStage.name}`,
        story: getStoryBeat(storyId),
        stats: [
          { label: '修復完了までの日数', value: `${state.day} 日` },
          { label: '累計リビルド回数', value: `${state.totalRebuilds.toLocaleString()} 回` },
          {
            label: '一番売った看板商品',
            value: topSoldQty > 0 ? `${topItemName}（${topSoldQty.toLocaleString()}個）` : 'なし',
          },
          { label: '総売上', value: `${formatCr(state.total)} CR` },
          { label: '図鑑達成率', value: `${Object.keys(state.disc).length} / ${ITEMS.length}` },
        ],
        lines: [
          '星間ゲートが再起動し、港の雰囲気が「星間航路の玄関口」へと生まれ変わりました。',
          `エンドレス営業で図鑑コンプリート（全${ITEMS.length}種）や日商記録更新を楽しみましょう！`,
        ],
      },
    };
  }

  appendLog(
    state,
    `星間ゲート修復 ${nextStage.repairPercent}%: ${nextStage.name} 完了！`,
    'unl'
  );
  return {
    ok: true,
    modal: {
      title: `星間ゲート修復 ${nextStage.repairPercent}% ― ${nextStage.name}`,
      story: getStoryBeat(storyId),
      lines: [nextStage.rewardSummary],
    },
  };
}

// ===========================================================================
// サルベージラッパー
// ===========================================================================

export function dispatchSalvage(
  state: GameState,
  zoneId: SalvageZoneId,
  policy?: SalvagePolicy,
  isRunning = false
): ActionResult {
  return dispatchSalvageMission(state, zoneId, policy, isRunning);
}

export function changeSalvagePolicy(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy,
  isRunning = false
): ActionResult {
  return setSalvagePolicy(state, zoneId, policy, isRunning);
}

export function changeSalvageTarget(
  state: GameState,
  zoneId: SalvageZoneId,
  itemId: string | null,
  isRunning = false
): ActionResult {
  return setSalvageTarget(state, zoneId, itemId, isRunning);
}

export { toggleSalvageAutoDispatch };

// ===========================================================================
// 自動仕入れ・自動陳列ドローン
// ===========================================================================

export function toggleMorningAuto(
  state: GameState,
  itemId: string,
  options?: { deferZeroCleanup?: boolean }
): ActionResult {
  if (!isMorningAutoUnlocked(state, itemId)) return { ok: false };
  state.autoMorning[itemId] = !state.autoMorning[itemId];
  if (!options?.deferZeroCleanup) {
    cleanupZeroInventory(state, itemId);
  }
  return { ok: true };
}

export function toggleRealtimeAuto(
  state: GameState,
  itemId: string,
  options?: { deferZeroCleanup?: boolean }
): ActionResult {
  if (!isRealtimeAutoUnlocked(state, itemId)) return { ok: false };
  state.autoRealtime[itemId] = !state.autoRealtime[itemId];
  if (!options?.deferZeroCleanup) {
    cleanupZeroInventory(state, itemId);
  }
  return { ok: true };
}

function normalizeAutoTargetQty(qty: number): number | null {
  if (typeof qty !== 'number' || !Number.isFinite(qty)) return null;
  return Math.max(
    SUPPLY_CONFIG.minTargetQty,
    Math.min(SUPPLY_CONFIG.maxTargetQty, Math.round(qty))
  );
}

export function setMorningAutoTargetQty(
  state: GameState,
  itemId: string,
  qty: number
): ActionResult {
  if (!isMorningAutoUnlocked(state, itemId)) return { ok: false };
  const normalized = normalizeAutoTargetQty(qty);
  if (normalized === null) return { ok: false };
  state.autoMorningQty[itemId] = normalized;
  return { ok: true };
}

export function setRealtimeAutoTargetQty(
  state: GameState,
  itemId: string,
  qty: number
): ActionResult {
  if (!isRealtimeAutoUnlocked(state, itemId)) return { ok: false };
  const normalized = normalizeAutoTargetQty(qty);
  if (normalized === null) return { ok: false };
  state.autoRealtimeQty[itemId] = normalized;
  return { ok: true };
}

function applyMorningAutoOrder(
  state: GameState,
  itemId: string,
  currentQty: number,
  onOrder: (qty: number) => void
): MorningAutoOrderNotice | null {
  if (!state.autoMorning[itemId] || !isMorningAutoUnlocked(state, itemId)) return null;
  const target = getMorningAutoTargetQty(state, itemId);
  if (currentQty >= target) return null;

  const item = getItem(itemId);
  const unitPrice = getEffectiveAutoBuyPrice(state, itemId);
  if (!item || unitPrice <= 0) return null;

  const needed = target - currentQty;
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(needed, affordable);
  if (qty < 1) return null;

  const spend = qty * unitPrice;
  state.cr -= spend;
  state.dayExp += spend;
  onOrder(qty);
  appendLog(state, `朝補充: ${item.name} ×${qty} −${formatCr(spend)} CR`, 'sys');
  return { itemName: item.name, qty, cost: spend };
}

export function tryMorningAutoOrderSlot(
  state: GameState,
  slot: ShelfSlot
): MorningAutoOrderNotice | null {
  if (!slot.id) return null;
  return applyMorningAutoOrder(state, slot.id, slot.q, (qty) => {
    slot.q += qty;
  });
}

export function tryMorningAutoOrderStorageItem(
  state: GameState,
  itemId: string
): MorningAutoOrderNotice | null {
  if (isOnShelf(state, itemId)) return null;
  if (!state.autoMorning[itemId] || !canStoreItem(state, itemId)) return null;
  const currentQty = state.inv[itemId] || 0;
  return applyMorningAutoOrder(state, itemId, currentQty, (qty) => {
    grantItemWithDestination(state, itemId, qty);
  });
}

function applyRealtimeAutoOrder(
  state: GameState,
  itemId: string,
  currentQty: number,
  onOrder: (qty: number) => void
): boolean {
  if (!state.autoRealtime[itemId] || !isRealtimeAutoUnlocked(state, itemId)) return false;
  const target = getRealtimeAutoTargetQty(state, itemId);
  const trigger = Math.max(1, Math.floor(target / 2));
  if (currentQty >= trigger) return false;

  const item = getItem(itemId);
  const unitPrice = getEffectiveAutoBuyPrice(state, itemId);
  if (!item || unitPrice <= 0) return false;

  const needed = target - currentQty;
  const affordable = Math.floor(state.cr / unitPrice);
  const qty = Math.min(needed, affordable);
  if (qty < 1) return false;

  const spend = qty * unitPrice;
  state.cr -= spend;
  state.dayExp += spend;
  onOrder(qty);
  appendLog(state, `随時補充: ${item.name} ×${qty} −${formatCr(spend)} CR`, 'sys');
  return true;
}

export function tryRealtimeAutoOrderSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!slot.id) return false;
  return applyRealtimeAutoOrder(state, slot.id, slot.q, (qty) => {
    slot.q += qty;
  });
}

export function tryRealtimeAutoOrderStorageItem(state: GameState, itemId: string): boolean {
  if (isOnShelf(state, itemId)) return false;
  if (!state.autoRealtime[itemId] || !canStoreItem(state, itemId)) return false;
  const currentQty = state.inv[itemId] || 0;
  return applyRealtimeAutoOrder(state, itemId, currentQty, (qty) => {
    grantItemWithDestination(state, itemId, qty);
  });
}

function getExpectedShelfScore(state: GameState, itemId: string, useNewsBonus: boolean): number {
  const item = getItem(itemId);
  if (!item) return 0;
  if (useNewsBonus) {
    return getCurrentPrice(state, itemId) * item.demand * getNewsDemandMultiplier(state, item.genre);
  }
  return item.sellPrice * item.demand;
}

export function tryDroneRestockSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!(state.lv.drone > 0) || state.droneOff || !slot.id) return false;
  const currentItem = getItem(slot.id);
  if (!currentItem) return false;

  const inWarehouse = ITEMS.filter(
    (item) =>
      item.id !== currentItem.id &&
      (state.inv[item.id] || 0) > 0 &&
      !isOnShelf(state, item.id) &&
      !isProtectedFromAutoShelf(state, item.id)
  );
  if (inWarehouse.length === 0) return false;

  const useProfitPriority = state.lv.drone >= 1;
  const nonDebuffed = inWarehouse.filter((item) => !isGenreNewsDebuffed(state, item.genre));
  const candidates = nonDebuffed.length > 0 ? nonDebuffed : inWarehouse;

  const sorted = [...candidates].sort((a, b) => {
    const scoreDiff =
      getExpectedShelfScore(state, b.id, useProfitPriority) -
      getExpectedShelfScore(state, a.id, useProfitPriority);
    if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
    return b.sellPrice - a.sellPrice;
  });

  const next = sorted[0];
  if (!next) return false;

  if (slot.q > 0) {
    state.inv[currentItem.id] = (state.inv[currentItem.id] || 0) + slot.q;
  }
  slot.id = next.id;
  slot.q = state.inv[next.id];
  delete state.inv[next.id];
  appendLog(state, `ドローン入替: ${currentItem.name} → ${next.name}`, 'sys');
  return true;
}

export function autoArrangeShelves(state: GameState, isRunning = false): ActionResult {
  if (isRunning) return { ok: false };
  if ((state.lv.drone || 0) < 1) {
    return { ok: false, toast: '利益優先の自動編成は自動陳列ドローンで解放されます' };
  }

  const ownedPool: Record<string, number> = {};
  const zeroAutoStorageIds: string[] = [];
  for (const slot of state.shelf) {
    if (slot.id && slot.q > 0) {
      ownedPool[slot.id] = (ownedPool[slot.id] || 0) + slot.q;
    }
  }
  for (const [itemId, qty] of Object.entries(state.inv)) {
    if (qty > 0) {
      ownedPool[itemId] = (ownedPool[itemId] || 0) + qty;
    } else if (isAnyAutoEnabled(state, itemId)) {
      zeroAutoStorageIds.push(itemId);
    }
  }

  const protectedIds = Object.keys(ownedPool).filter((itemId) =>
    isProtectedFromAutoShelf(state, itemId)
  );
  const sortedIds = Object.keys(ownedPool)
    .filter((itemId) => !isProtectedFromAutoShelf(state, itemId))
    .sort((a, b) => {
      const scoreDiff =
        getExpectedShelfScore(state, b, true) - getExpectedShelfScore(state, a, true);
      if (Math.abs(scoreDiff) > 1e-9) return scoreDiff;
      return (getItem(b)?.sellPrice ?? 0) - (getItem(a)?.sellPrice ?? 0);
    });

  if (Object.keys(ownedPool).length === 0) {
    return { ok: false, toast: '陳列できる在庫がありません' };
  }

  const shelfIds = sortedIds.slice(0, state.shelf.length);
  const storageIds = [...protectedIds, ...sortedIds.slice(state.shelf.length)];
  if (storageIds.length > getStorageCapacity(state)) {
    return { ok: false, toast: '倉庫の枠が足りないため自動編成できません' };
  }

  for (const slot of state.shelf) {
    slot.id = null;
    slot.q = 0;
  }
  for (const itemId of Object.keys(state.inv)) {
    delete state.inv[itemId];
  }

  for (const itemId of storageIds) {
    state.inv[itemId] = ownedPool[itemId];
  }
  for (let i = 0; i < shelfIds.length; i += 1) {
    const itemId = shelfIds[i];
    state.shelf[i].id = itemId;
    state.shelf[i].q = ownedPool[itemId];
  }

  for (const itemId of zeroAutoStorageIds) {
    if (
      !isOnShelf(state, itemId) &&
      !hasStorageSlot(state, itemId) &&
      getStorageUsed(state) < getStorageCapacity(state)
    ) {
      state.inv[itemId] = 0;
    }
  }

  appendLog(state, '自動陳列ドローン: 期待値順に陳列棚を自動編成しました', 'sys');
  return { ok: true, toast: '期待値（利益×需要）順に陳列棚を自動編成しました' };
}
