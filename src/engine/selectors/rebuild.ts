/**
 * リビルド・EN・「使う」効果・TP恒久強化に関する派生値計算（DOM非依存）。
 */
import {
  ANALYZE_TP_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SUPPLY_CONFIG,
} from '../../config/balance.ts';
import { TP_UPGRADES, getItem, getTpUpgrade } from '../../data/registry.ts';
import type { GameState, ItemUseKind, TpUpgradeId } from '../../types.ts';
import { getSoldCount } from './inventory.ts';
import { getCurrentNews, isNewsEffectActive } from './news.ts';

export interface RebuildCostReductionNotice {
  readonly remainingSold: number;
  readonly nextCost: number;
}

export interface ScannerMutationSummary {
  readonly scanLv: number;
  readonly enabled: boolean;
  readonly basePct: number;
  readonly totalPct: number;
}

export function isRebuildUnlocked(state: GameState, itemId: string): boolean {
  const item = getItem(itemId);
  return Boolean(item?.rebuild) && getSoldCount(state, itemId) >= SUPPLY_CONFIG.rebuildUnlockSold;
}

export function isRebuildEfficient(state: GameState, itemId: string): boolean {
  return (
    Boolean(getItem(itemId)) &&
    getSoldCount(state, itemId) >= SUPPLY_CONFIG.rebuildEfficiencyUnlockSold
  );
}

export function getRebuildCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  const baseCost = item?.rebuild
    ? SUPPLY_CONFIG.rebuildMaterialCountByDifficulty[item.rebuild.difficulty]
    : SUPPLY_CONFIG.rebuildMaterialCountBase;
  const sold = getSoldCount(state, itemId);
  const craftLv = state.tpLv.techCraft || 0;

  let reduction = 0;
  if (sold >= SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) reduction += 1;
  if (sold >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) reduction += 1;
  for (const threshold of SUPPLY_CONFIG.rebuildCraftReductionLevels) {
    if (craftLv >= threshold) reduction += 1;
  }

  return Math.max(SUPPLY_CONFIG.rebuildMaterialCountMin, baseCost - reduction);
}

export function getNextRebuildCostReductionBySold(
  state: GameState,
  itemId: string
): RebuildCostReductionNotice | null {
  const item = getItem(itemId);
  if (!item?.rebuild) return null;

  const currentCost = getRebuildCost(state, itemId);
  if (currentCost <= SUPPLY_CONFIG.rebuildMaterialCountMin) return null;

  const sold = getSoldCount(state, itemId);
  let target: number | null = null;
  if (sold < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) {
    target = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  } else if (sold < SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) {
    target = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  }
  if (target === null) return null;

  return {
    remainingSold: target - sold,
    nextCost: Math.max(SUPPLY_CONFIG.rebuildMaterialCountMin, currentCost - 1),
  };
}

export function getReactorEnergyBonus(reactorLv: number): number {
  const clampedLv = Math.max(
    0,
    Math.min(REBUILD_ENERGY_CONFIG.reactorBonusByLevel.length, Math.floor(reactorLv || 0))
  );
  let total = 0;
  for (let i = 0; i < clampedLv; i += 1) {
    total += REBUILD_ENERGY_CONFIG.reactorBonusByLevel[i];
  }
  return total;
}

export function getDailyEnergyMax(state: GameState): number {
  const techEnergyBonus =
    (state.tpLv.techEnergy || 0) * (getTpUpgrade('techEnergy')?.effectPerLevel ?? 10);
  return (
    REBUILD_ENERGY_CONFIG.baseMaxEn +
    getReactorEnergyBonus(state.lv.reactor || 0) +
    techEnergyBonus +
    (state.nextDayMaxEnBonus || 0)
  );
}

export function getRebuildEnergyCost(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  const baseCost = item.rebuild.difficulty * REBUILD_ENERGY_CONFIG.enCostPerDifficulty;
  const newsMult = isNewsEffectActive(state)
    ? (getCurrentNews(state).rebuildEnergyMultiplier ?? 1)
    : 1;
  const buffMult = state.dayMedBuff?.enCostMultiplier ?? 1;
  return Math.max(1, Math.ceil(baseCost * newsMult * buffMult));
}

export function isRebuildEnergyReduced(state: GameState): boolean {
  const newsReduced =
    isNewsEffectActive(state) && (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
  const buffReduced = (state.dayMedBuff?.enCostMultiplier ?? 1) < 1;
  return newsReduced || buffReduced;
}

export function getRebuildSuccessRate(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild) return 0;
  if (state.dayMedBuff?.guaranteeSuccess) {
    return REBUILD_CONFIG.maxSuccessRate;
  }
  const craftBonusPerLv = getTpUpgrade('techCraft')?.effectPerLevel ?? 2;
  const raw =
    REBUILD_CONFIG.baseSuccessRateAtDifficulty1 -
    (item.rebuild.difficulty - 1) * REBUILD_CONFIG.successRatePenaltyPerDifficulty +
    (state.tpLv.techCraft || 0) * craftBonusPerLv +
    (state.dayMedBuff?.successBonus ?? 0);
  return Math.max(REBUILD_CONFIG.minSuccessRate, Math.min(REBUILD_CONFIG.maxSuccessRate, raw));
}

export function getMutationProbability(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild?.mutationIds?.length) return 0;
  if (state.mutOff) return REBUILD_CONFIG.baseMutationRate;
  const baseRate = item.rebuild.mutationBaseRate ?? REBUILD_CONFIG.baseMutationRate;
  const mutationPerLv = getTpUpgrade('techMutation')?.effectPerLevel ?? 0.01;
  const newsBonus = isNewsEffectActive(state)
    ? (getCurrentNews(state).mutationBonus[item.genre] ?? 0)
    : 0;
  const raw =
    baseRate +
    (state.lv.scan || 0) * REBUILD_CONFIG.scannerBonusPerLevel +
    (state.tpLv.techMutation || 0) * mutationPerLv +
    newsBonus;
  return Math.max(0, Math.min(1, raw));
}

export function getScannerMutationSummary(state: GameState): ScannerMutationSummary {
  const scanLv = Math.max(0, Math.floor(state.lv.scan || 0));
  const enabled = !state.mutOff;
  const tpStep = getTpUpgrade('techMutation')?.effectPerLevel ?? 0.01;
  const tpBonus = (state.tpLv.techMutation || 0) * tpStep;
  const rawBasePct = Math.round(REBUILD_CONFIG.baseMutationRate * 100);
  const enabledBasePct = Math.round((REBUILD_CONFIG.baseMutationRate + tpBonus) * 100);
  const scanBonusPct = Math.round(scanLv * REBUILD_CONFIG.scannerBonusPerLevel * 100);
  return {
    scanLv,
    enabled,
    basePct: rawBasePct,
    totalPct: enabled ? enabledBasePct + scanBonusPct : rawBasePct,
  };
}

export function getItemUseActions(_state: GameState, itemId: string): ItemUseKind[] {
  const item = getItem(itemId);
  if (!item?.useEffect) return [];
  return [item.useEffect.kind];
}

export function getItemAnalyzeTp(itemId: string): number {
  const item = getItem(itemId);
  if (!item) return 0;
  const baseTp = Math.max(
    ANALYZE_TP_CONFIG.minTp,
    Math.round(item.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor)
  );
  const mult =
    item.analyzeTpMultiplier ??
    (item.isMutation ? ANALYZE_TP_CONFIG.mutationMultiplier : 1);
  return Math.max(ANALYZE_TP_CONFIG.minTp, Math.round(baseTp * mult));
}

export function getTpUpgradeCost(id: TpUpgradeId, currentLv: number): number {
  const upgrade = getTpUpgrade(id);
  if (!upgrade) return 0;
  const lv = Math.max(0, Math.floor(currentLv));
  return upgrade.baseCost + lv * upgrade.costStep;
}

export function shouldShowTpUpgradeCallout(state: GameState): boolean {
  let maxRequiredTp = 0;
  let hasUnmaxed = false;
  for (const upgrade of TP_UPGRADES) {
    const lv = state.tpLv[upgrade.id] || 0;
    if (lv >= upgrade.maxLevel) continue;
    hasUnmaxed = true;
    const cost = getTpUpgradeCost(upgrade.id, lv);
    if (cost > maxRequiredTp) {
      maxRequiredTp = cost;
    }
  }
  if (!hasUnmaxed) return false;
  return state.tp >= maxRequiredTp * 5;
}
