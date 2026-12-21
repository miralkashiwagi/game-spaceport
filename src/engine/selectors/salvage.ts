/**
 * サルベージレベル・宙域解放・獲得数レンジ・派遣費用の派生値計算（DOM非依存）。
 */
import { SALVAGE_CONFIG } from '../../config/balance.ts';
import { ITEMS, getItem } from '../../data/registry.ts';
import type {
  GameState,
  ItemDef,
  SalvageMission,
  SalvagePolicy,
  SalvageZoneId,
} from '../../types.ts';
import { getCurrentNews, isNewsEffectActive } from './news.ts';

export interface SalvageLevelProgress {
  readonly level: number;
  readonly maxLevel: number;
  readonly exp: number;
  readonly currentThreshold: number;
  readonly nextThreshold: number | null;
  readonly expInLevel: number;
  readonly expNeededForNext: number;
  readonly isMax: boolean;
}

export function getSalvageLevel(state: GameState): number {
  const exp = Math.max(0, Math.floor(state.salvageExp || 0));
  const thresholds = SALVAGE_CONFIG.levelThresholds;
  let level = 1;
  for (let i = 0; i < thresholds.length && i < SALVAGE_CONFIG.maxLevel; i += 1) {
    if (exp >= thresholds[i]) {
      level = i + 1;
    } else {
      break;
    }
  }
  return Math.min(SALVAGE_CONFIG.maxLevel, Math.max(1, level));
}

export function getSalvageLevelProgress(state: GameState): SalvageLevelProgress {
  const exp = Math.max(0, Math.floor(state.salvageExp || 0));
  const level = getSalvageLevel(state);
  const maxLevel = SALVAGE_CONFIG.maxLevel;
  const isMax = level >= maxLevel;
  const currentThreshold = SALVAGE_CONFIG.levelThresholds[level - 1] ?? 0;
  const nextThreshold = isMax ? null : (SALVAGE_CONFIG.levelThresholds[level] ?? null);
  const expInLevel = Math.max(0, exp - currentThreshold);
  const expNeededForNext =
    nextThreshold !== null ? Math.max(1, nextThreshold - currentThreshold) : 0;
  return {
    level,
    maxLevel,
    exp,
    currentThreshold,
    nextThreshold,
    expInLevel,
    expNeededForNext,
    isMax,
  };
}

function getSalvageZoneGrowthProgress(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 0;
  const level = getSalvageLevel(state);
  const span = Math.max(1, zone.qtyCapLevel - zone.unlockLevel);
  return Math.max(0, Math.min(1, (level - zone.unlockLevel) / span));
}

export function getSalvageQtyMultiplier(
  state: GameState,
  zoneId: SalvageZoneId = 'f1'
): number {
  const progress = getSalvageZoneGrowthProgress(state, zoneId);
  return 1 + progress * (SALVAGE_CONFIG.maxQtyMultiplier - 1);
}

export function getSalvageQtyRange(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy
): [number, number] {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return [1, 1];
  const progress = getSalvageZoneGrowthProgress(state, zoneId);
  if (policy === 'deep') {
    const [baseMin, baseMax] = zone.deepQtyRange;
    const [capMin, capMax] = SALVAGE_CONFIG.maxDeepQtyRange;
    return [
      Math.max(1, Math.round(baseMin + (capMin - baseMin) * progress)),
      Math.max(1, Math.round(baseMax + (capMax - baseMax) * progress)),
    ];
  }
  const [baseMin, baseMax] = zone.normalQtyRange;
  const [capMin, capMax] = SALVAGE_CONFIG.maxNormalQtyRange;
  const gateBonus =
    zoneId === 'f1' && state.gateStage >= 1
      ? SALVAGE_CONFIG.gateStage1F1NormalQtyBonus
      : zoneId === 'f3' && state.gateStage >= 4
        ? SALVAGE_CONFIG.gateStage4F3NormalQtyBonus
        : 0;
  return [
    Math.max(1, Math.round(baseMin + (capMin - baseMin) * progress)) + gateBonus,
    Math.max(1, Math.round(baseMax + (capMax - baseMax) * progress)) + gateBonus,
  ];
}

export function getSalvageMaxSlots(state: GameState): number {
  return Math.min(
    SALVAGE_CONFIG.maxMissionSlots,
    SALVAGE_CONFIG.baseMissionSlots +
      Math.max(0, state.lv.probe || 0) * SALVAGE_CONFIG.slotsPerProbeLevel
  );
}

export function isSalvageZoneLevelMet(state: GameState, zoneId: SalvageZoneId): boolean {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return false;
  return getSalvageLevel(state) >= zone.unlockLevel;
}

export function isSalvageZonePriorReturnMet(state: GameState, zoneId: SalvageZoneId): boolean {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return false;
  if (!zone.requiredReturnedZone || !zone.requiredReturnedCount) return true;
  return (
    (state.salvageReturnedCounts?.[zone.requiredReturnedZone] || 0) >= zone.requiredReturnedCount
  );
}

export function isSalvageZoneUnlocked(state: GameState, zoneId: SalvageZoneId): boolean {
  return isSalvageZoneLevelMet(state, zoneId) && isSalvageZonePriorReturnMet(state, zoneId);
}

export function getSalvageZoneUnlockRequirementText(
  state: GameState,
  zoneId: SalvageZoneId
): string {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return '';
  const level = getSalvageLevel(state);
  const levelMet = level >= zone.unlockLevel;
  const reqZone = zone.requiredReturnedZone
    ? SALVAGE_CONFIG.zones[zone.requiredReturnedZone]
    : null;
  const reqCount = zone.requiredReturnedCount ?? 0;
  const priorMet = isSalvageZonePriorReturnMet(state, zoneId);

  if (reqZone && reqCount > 0 && !priorMet) {
    if (!levelMet) {
      return `探索Lv ${zone.unlockLevel} ＆ ${reqZone.name}から${reqCount}回帰還で解放（現在 Lv ${level}）`;
    }
    return `${reqZone.name}から${reqCount}回帰還で解放（探索Lv ${level} 達成済）`;
  }
  return `探索Lv ${zone.unlockLevel} で解放（現在 Lv ${level}）`;
}

export function isValidSalvageTargetItem(
  zoneId: SalvageZoneId,
  itemId: string | null | undefined
): itemId is string {
  if (!itemId) return false;
  const item = getItem(itemId);
  return Boolean(
    item && item.source === 'salvage' && item.route === zoneId && item.tier === 'base'
  );
}

export function getSalvageBaseItems(zoneId: SalvageZoneId): ItemDef[] {
  return ITEMS.filter(
    (item) => item.source === 'salvage' && item.route === zoneId && item.tier === 'base'
  );
}

export function getSalvageBaseItemCount(zoneId: SalvageZoneId): number {
  return getSalvageBaseItems(zoneId).length;
}

export function getDiscoveredSalvageBaseItems(
  state: GameState,
  zoneId: SalvageZoneId
): ItemDef[] {
  return getSalvageBaseItems(zoneId).filter((item) => Boolean(state.salvageDiscovered?.[item.id]));
}

export function getCurrentSalvageDispatchCost(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 0;
  const mult = isNewsEffectActive(state)
    ? (getCurrentNews(state).salvageCostMultiplier ?? 1)
    : 1;
  return Math.max(1, Math.round(zone.dispatchCost * mult));
}

export function getSalvageDurationDays(state: GameState, zoneId: SalvageZoneId): number {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return 1;
  return zoneId === 'f3' && state.gateStage >= 4
    ? SALVAGE_CONFIG.gateStage4F3DurationDays
    : zone.durationDays;
}

export function canCancelSalvageMission(
  state: GameState,
  mission: SalvageMission,
  isRunning = false
): boolean {
  return !isRunning && !mission.departed && mission.launchedDay === state.day;
}

export function getSalvageCancelRefund(state: GameState, mission: SalvageMission): number {
  if (
    typeof mission.dispatchCost === 'number' &&
    Number.isFinite(mission.dispatchCost) &&
    mission.dispatchCost >= 0
  ) {
    return Math.round(mission.dispatchCost);
  }
  return getCurrentSalvageDispatchCost(state, mission.zoneId);
}
