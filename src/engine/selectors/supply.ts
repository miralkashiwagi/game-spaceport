/**
 * 自動仕入れ・卸発注・商品解析進捗・自動陳列保護に関する派生値計算（DOM非依存）。
 */
import { SUPPLY_CONFIG } from '../../config/balance.ts';
import { getItem } from '../../data/registry.ts';
import type { GameState } from '../../types.ts';
import { getSoldCount, getTotalOwnedCount } from './inventory.ts';
import { getCurrentNews, isNewsEffectActive } from './news.ts';
import { getGateRepairProgress } from './progression.ts';
import { isRebuildUnlocked } from './rebuild.ts';

export interface ItemAnalysisProgress {
  readonly current: number;
  readonly target: number;
  readonly nextGoal: string;
  readonly completed: boolean;
}

export function isMorningAutoUnlocked(state: GameState, itemId: string): boolean {
  return Boolean(getItem(itemId)) && getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoMorningUnlockSold;
}

export function isAutoProtectedFromAutoShelf(state: GameState, itemId: string): boolean {
  if (state.droneAutoProtectOff) return false;
  const item = getItem(itemId);
  if (!item) return false;

  const progress = getGateRepairProgress(state);
  if (
    progress.mode === 'gate' &&
    progress.parts.some(
      (part) => !part.deliveredComplete && part.matchingItemIds.includes(itemId)
    )
  ) {
    return true;
  }

  if (state.end || state.gateStage >= 5 || item.route !== 'f3') return false;
  if (item.tier === 'mut') return true;

  if (
    (item.tier === 'base' || item.tier === 'mid') &&
    isRebuildUnlocked(state, itemId)
  ) {
    const mutationId = `${item.genre}_f3_mut`;
    const mutationDelivered =
      progress.mode === 'gate' &&
      progress.parts.some(
        (part) => part.deliveredComplete && part.matchingItemIds.includes(mutationId)
      );
    return getTotalOwnedCount(state, mutationId) <= 0 && !mutationDelivered;
  }

  return false;
}

export function isProtectedFromAutoShelf(state: GameState, itemId: string): boolean {
  if (!getItem(itemId)) return true;
  if (Boolean(state.autoShelfLock?.[itemId])) return true;
  return isAutoProtectedFromAutoShelf(state, itemId);
}

export function isRealtimeAutoUnlocked(state: GameState, itemId: string): boolean {
  return (
    Boolean(getItem(itemId)) &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold
  );
}

export function isWholesaleUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  if (!item || item.wholesalePrice <= 0) return false;
  return getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
}

export function isItemAnalysisComplete(state: GameState, itemId: string): boolean {
  return (
    Boolean(getItem(itemId)) &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold
  );
}

export function getEffectiveBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const basePrice = isWholesaleUnlocked(state, itemId) ? item.wholesalePrice : item.buyPrice;
  const mult = isNewsEffectActive(state)
    ? (getCurrentNews(state).buyPriceMultipliers?.[item.genre] ?? 1)
    : 1;
  return Math.max(1, Math.round(basePrice * mult));
}

export function getCurrentBuyPrice(state: GameState, itemId: string): number {
  return getEffectiveBuyPrice(state, itemId);
}

export function getEffectiveAutoBuyPrice(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  return isWholesaleUnlocked(state, itemId) ? item.wholesalePrice : item.buyPrice;
}

export function isAnyAutoEnabled(state: GameState, itemId: string): boolean {
  return (
    (isMorningAutoUnlocked(state, itemId) && Boolean(state.autoMorning[itemId])) ||
    (isRealtimeAutoUnlocked(state, itemId) && Boolean(state.autoRealtime[itemId]))
  );
}

function resolveAutoTargetQty(rawQty: number | undefined, fallback: number): number {
  if (typeof rawQty !== 'number' || !Number.isFinite(rawQty)) return fallback;
  return Math.max(
    SUPPLY_CONFIG.minTargetQty,
    Math.min(SUPPLY_CONFIG.maxTargetQty, Math.floor(rawQty))
  );
}

export function getMorningAutoTargetQty(state: GameState, itemId: string): number {
  return resolveAutoTargetQty(state.autoMorningQty[itemId], SUPPLY_CONFIG.defaultTargetQty);
}

export function getRealtimeAutoTargetQty(state: GameState, itemId: string): number {
  return resolveAutoTargetQty(state.autoRealtimeQty[itemId], SUPPLY_CONFIG.defaultTargetQty);
}

export function getItemAnalysisProgress(state: GameState, itemId: string): ItemAnalysisProgress {
  const item = getItem(itemId);
  if (!item) {
    return {
      current: 0,
      target: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
      nextGoal: '',
      completed: false,
    };
  }

  const sold = getSoldCount(state, itemId);
  if (sold < SUPPLY_CONFIG.autoMorningUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.autoMorningUnlockSold,
      nextGoal: '朝イチ自動仕入れ解放',
      completed: false,
    };
  }

  if (item.rebuild && sold < SUPPLY_CONFIG.rebuildUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.rebuildUnlockSold,
      nextGoal: 'リビルド解放',
      completed: false,
    };
  }

  if (item.rebuild && sold < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
      nextGoal: 'リビルド効率化（素材-1個）',
      completed: false,
    };
  }

  if (sold < SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) {
    return {
      current: sold,
      target: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
      nextGoal: '随時自動仕入れ・卸割引解放',
      completed: false,
    };
  }

  return {
    current: sold,
    target: SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold,
    nextGoal: '解析完了',
    completed: true,
  };
}
