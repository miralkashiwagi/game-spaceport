/**
 * リビルド・EN・「使う」効果・工房レベル成長に関する派生値計算（DOM非依存）。
 */
import {
  ANALYZE_TP_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SUPPLY_CONFIG,
  WORKSHOP_LEVEL_CONFIG,
} from '../../config/balance.ts';
import { getItem } from '../../data/registry.ts';
import type {
  GameState,
  ItemUseKind,
  WorkshopGrowthKey,
  WorkshopGrowthResult,
} from '../../types.ts';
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

export interface RebuildSuccessBreakdown {
  readonly rawRate: number;
  readonly successRate: number;
  readonly greatSuccessRate: number;
}

export function calcSoftCapStat(
  count: number,
  linearCount: number,
  step: number,
  cap: number,
  decay: number
): number {
  if (count <= 0) return 0;
  if (count <= linearCount) return count * step;
  const remaining = cap - linearCount * step;
  return cap - remaining * Math.pow(decay, count - linearCount);
}

export function getNeedWorkshopTp(level: number): number {
  return (
    WORKSHOP_LEVEL_CONFIG.needTpBase +
    Math.max(0, Math.floor(level || 0)) * WORKSHOP_LEVEL_CONFIG.needTpStep
  );
}

export function getWorkshopEnReductionPercent(state: GameState): number {
  const params = WORKSHOP_LEVEL_CONFIG.growthParams.enEfficiency;
  const count = Math.max(0, Math.floor(state.workshopGrowthCounts?.enEfficiency || 0));
  return calcSoftCapStat(count, params.linearCount, params.step, params.cap, params.decay);
}

export function getWorkshopSuccessBonus(state: GameState): number {
  const params = WORKSHOP_LEVEL_CONFIG.growthParams.successRate;
  const count = Math.max(0, Math.floor(state.workshopGrowthCounts?.successRate || 0));
  return calcSoftCapStat(count, params.linearCount, params.step, params.cap, params.decay);
}

export function getWorkshopMutationBonus(state: GameState): number {
  const params = WORKSHOP_LEVEL_CONFIG.growthParams.mutationRate;
  const count = Math.max(0, Math.floor(state.workshopGrowthCounts?.mutationRate || 0));
  return calcSoftCapStat(count, params.linearCount, params.step, params.cap, params.decay);
}

export function getWorkshopReputationBonus(state: GameState): number {
  const count = Math.max(0, Math.floor(state.workshopGrowthCounts?.reputation || 0));
  return count * WORKSHOP_LEVEL_CONFIG.growthParams.reputation.step;
}

export function getWorkshopMaterialDiscount(state: GameState): number {
  const level = state.workshopLevel || 0;
  let discount = 0;
  for (const threshold of WORKSHOP_LEVEL_CONFIG.materialDiscountLevels) {
    if (level >= threshold) discount += 1;
  }
  return discount;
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

  let reduction = 0;
  if (sold >= SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) reduction += 1;
  if (sold >= SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold) reduction += 1;
  reduction += getWorkshopMaterialDiscount(state);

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
  return (
    REBUILD_ENERGY_CONFIG.baseMaxEn +
    getReactorEnergyBonus(state.lv.reactor || 0) +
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
  const workshopEnMult = 1 - getWorkshopEnReductionPercent(state) / 100;
  const stabilizerMult =
    (state.lv.stabilizer || 0) > 0 ? 1 / REBUILD_ENERGY_CONFIG.stabilizerEnDivisor : 1;
  return Math.max(1, Math.round(baseCost * newsMult * workshopEnMult * stabilizerMult));
}

export function isRebuildEnergyReduced(state: GameState): boolean {
  return isNewsEffectActive(state) && (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
}

export function getDayMedBuffBonus(state: GameState): number {
  return state.dayMedBuff?.successBonus ?? 0;
}

export function isDayMedBuffMaxed(state: GameState): boolean {
  return getDayMedBuffBonus(state) >= REBUILD_CONFIG.maxDayMedBuffBonus;
}

export function getRebuildSuccessBreakdown(
  state: GameState,
  itemId: string
): RebuildSuccessBreakdown {
  const item = getItem(itemId);
  if (!item?.rebuild) {
    return { rawRate: 0, successRate: 0, greatSuccessRate: 0 };
  }
  const baseRawRate =
    REBUILD_CONFIG.baseSuccessRateAtDifficulty1 -
    (item.rebuild.difficulty - 1) * REBUILD_CONFIG.successRatePenaltyPerDifficulty +
    getWorkshopSuccessBonus(state) +
    (state.dayMedBuff?.successBonus ?? 0);
  const rawRate =
    (state.lv.stabilizer || 0) > 0
      ? baseRawRate * REBUILD_CONFIG.stabilizerSuccessRateMultiplier
      : baseRawRate;
  const successRate = Math.max(
    REBUILD_CONFIG.minSuccessRate,
    Math.min(REBUILD_CONFIG.maxSuccessRate, rawRate)
  );
  const greatSuccessRate = Math.max(
    0,
    Math.min(
      REBUILD_CONFIG.greatSuccessMaxRate,
      Math.floor(Math.max(0, rawRate - 100) * REBUILD_CONFIG.greatSuccessOvercapRatio)
    )
  );
  return { rawRate, successRate, greatSuccessRate };
}

export function getRebuildSuccessRate(state: GameState, itemId: string): number {
  return getRebuildSuccessBreakdown(state, itemId).successRate;
}

export function getMutationProbability(state: GameState, itemId: string): number {
  const item = getItem(itemId);
  if (!item?.rebuild?.mutationIds?.length) return 0;
  if (state.mutOff) return REBUILD_CONFIG.baseMutationRate;
  const baseRate = item.rebuild.mutationBaseRate ?? REBUILD_CONFIG.baseMutationRate;
  const newsBonus = isNewsEffectActive(state)
    ? (getCurrentNews(state).mutationBonus[item.genre] ?? 0)
    : 0;
  const raw =
    baseRate +
    (state.lv.scan || 0) * REBUILD_CONFIG.scannerBonusPerLevel +
    getWorkshopMutationBonus(state) / 100 +
    newsBonus;
  return Math.max(0, Math.min(1, raw));
}

export function getScannerMutationSummary(state: GameState): ScannerMutationSummary {
  const scanLv = Math.max(0, Math.floor(state.lv.scan || 0));
  const enabled = !state.mutOff;
  const basePct = Math.round(REBUILD_CONFIG.baseMutationRate * 100);
  const totalPct = enabled
    ? Math.round(
        (REBUILD_CONFIG.baseMutationRate * 100 +
          getWorkshopMutationBonus(state) +
          scanLv * REBUILD_CONFIG.scannerBonusPerLevel * 100) *
          10
      ) / 10
    : basePct;
  return {
    scanLv,
    enabled,
    basePct,
    totalPct,
  };
}

export function getItemUseActions(itemId: string): ItemUseKind[] {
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
  const mult = item.analyzeTpMultiplier ?? 1;
  return Math.max(ANALYZE_TP_CONFIG.minTp, Math.round(baseTp * mult));
}

const WORKSHOP_GROWTH_LABELS: Readonly<Record<WorkshopGrowthKey, string>> = {
  enEfficiency: '消費EN効率',
  successRate: '基礎成功率',
  mutationRate: '基礎変異率',
  reputation: '工房の評判（来客数アップ）',
};

export function formatWorkshopGrowthItems(growth: WorkshopGrowthResult): string[] {
  const statParts = (Object.entries(growth.gainedCounts) as [WorkshopGrowthKey, number][])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${WORKSHOP_GROWTH_LABELS[key]} +${count}`);
  const milestoneParts = growth.unlockedMilestones.map((lv) => {
    const idx = (WORKSHOP_LEVEL_CONFIG.materialDiscountLevels as readonly number[]).indexOf(lv);
    return idx >= 0 ? `必要素材 -${idx + 1}個解放` : `Lv${lv}到達`;
  });
  return [...statParts, ...milestoneParts];
}
