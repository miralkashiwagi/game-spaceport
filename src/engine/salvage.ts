/**
 * サルベージ探査機の派遣・方針切替・帰還処理（v2）。
 */
import { SALVAGE_CONFIG } from '../config/balance.ts';
import { GENRES, getItem } from '../data/registry.ts';
import type {
  ActionResult,
  GameState,
  RngFn,
  SalvageMission,
  SalvagePolicy,
  SalvageZoneId,
} from '../types.ts';
import { grantItemOrDock } from './inventory.ts';
import { getCurrentSalvageDispatchCost, isSalvageZoneUnlocked } from './selectors.ts';
import { appendLog } from './state.ts';

export interface SalvageRewardRoll {
  readonly itemId: string;
  readonly qty: number;
}

function rollInt(min: number, max: number, rng: RngFn): number {
  if (max <= min) return min;
  const clamped = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  return min + Math.floor(clamped * (max - min + 1));
}

function pickRandomGenreId(rng: RngFn): string {
  const idx = rollInt(0, GENRES.length - 1, rng);
  return GENRES[idx]?.id ?? 'food';
}

const ZONE_ORDER: readonly SalvageZoneId[] = ['f1', 'f2', 'f3'];

export function toggleSalvageAutoDispatch(
  state: GameState,
  zoneId: SalvageZoneId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone || !isSalvageZoneUnlocked(state, zoneId)) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
  }
  state.salvageAutoDispatch[zoneId] = !state.salvageAutoDispatch[zoneId];
  return { ok: true };
}

export function setSalvagePolicy(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  if (!SALVAGE_CONFIG.zones[zoneId] || (policy !== 'normal' && policy !== 'deep')) {
    return { ok: false };
  }
  state.salvagePolicies[zoneId] = policy;
  return { ok: true };
}

export function dispatchSalvageMission(
  state: GameState,
  zoneId: SalvageZoneId,
  policy?: SalvagePolicy,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone || !isSalvageZoneUnlocked(state, zoneId)) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
  }
  if (state.salvageMissions.some((mission) => mission.zoneId === zoneId)) {
    return { ok: false, toast: `${zone.name}にはすでに探査機が派遣中です` };
  }
  if (state.salvageMissions.length >= SALVAGE_CONFIG.maxMissionSlots) {
    return { ok: false, toast: '探査機の派遣枠がいっぱいです' };
  }

  const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
  if (state.cr < dispatchCost) {
    return { ok: false, toast: '派遣費用が不足しています' };
  }

  const resolvedPolicy: SalvagePolicy =
    policy === 'deep' || policy === 'normal'
      ? policy
      : (state.salvagePolicies[zoneId] ?? 'normal');

  state.cr -= dispatchCost;
  state.dayExp += dispatchCost;
  state.salvagePolicies[zoneId] = resolvedPolicy;
  state.salvageCounts[zoneId] = (state.salvageCounts[zoneId] || 0) + 1;

  const mission: SalvageMission = {
    zoneId,
    policy: resolvedPolicy,
    launchedDay: state.day,
    arrivalDay: state.day + zone.durationDays,
    rewardResolved: false,
    rewardItemId: null,
    rewardQty: 1,
  };
  state.salvageMissions.push(mission);

  const policyLabel = resolvedPolicy === 'deep' ? '深層スキャン' : '通常回収';
  appendLog(
    state,
    `サルベージ派遣: ${zone.name}（${policyLabel}・Day ${mission.arrivalDay} 到着予定） −${dispatchCost.toLocaleString()} CR`,
    'sys'
  );
  return { ok: true };
}

function resolveDeepScanItemId(
  zoneId: SalvageZoneId,
  genre: string,
  rng: RngFn
): string {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  const roll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  const upperChance = zone.deepUpperChance > 0 ? zone.deepUpperChance : 0.05;

  if (roll < zone.deepMidChance) {
    return `${genre}_${zoneId}_mid`;
  }
  if (roll < zone.deepMidChance + upperChance) {
    if (zone.deepUpperZone) {
      return `${genre}_${zone.deepUpperZone}_base`;
    }
    return `${genre}_f3_final`;
  }
  return `${genre}_${zoneId}_base`;
}

export function rollSalvageRewardWithQty(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy = 'normal',
  rng: RngFn = Math.random
): SalvageRewardRoll | null {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return null;

  const genre = pickRandomGenreId(rng);
  const probeLv = Math.max(0, state.lv.probe || 0);
  const probeBonus = probeLv * SALVAGE_CONFIG.probeBonusPerLevel;

  let itemId: string;
  let qty: number;

  if (policy === 'deep') {
    itemId = resolveDeepScanItemId(zoneId, genre, rng);
    const baseQty = rollInt(zone.deepQtyRange[0], zone.deepQtyRange[1], rng);
    qty = baseQty + Math.min(zone.deepMaxProbeBonus, probeBonus);
  } else {
    itemId = `${genre}_${zoneId}_base`;
    const baseQty = rollInt(zone.normalQtyRange[0], zone.normalQtyRange[1], rng);
    const gate4Bonus = zoneId === 'f3' && state.gateStage >= 4 ? 1 : 0;
    qty = baseQty + probeBonus + gate4Bonus;
  }

  if (!getItem(itemId)) return null;
  return { itemId, qty: Math.max(1, qty) };
}

export function rollSalvageReward(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy = 'normal',
  rng: RngFn = Math.random
): string | null {
  return rollSalvageRewardWithQty(state, zoneId, policy, rng)?.itemId ?? null;
}

export function resolveArrivingSalvage(state: GameState, rng: RngFn = Math.random): number {
  let arrivedCount = 0;
  const remaining: SalvageMission[] = [];

  for (const mission of state.salvageMissions) {
    if (mission.arrivalDay > state.day) {
      remaining.push(mission);
      continue;
    }

    const rolled =
      mission.rewardResolved && mission.rewardItemId && getItem(mission.rewardItemId)
        ? { itemId: mission.rewardItemId, qty: Math.max(1, mission.rewardQty ?? 1) }
        : rollSalvageRewardWithQty(state, mission.zoneId, mission.policy, rng);

    if (!rolled) {
      const zoneName = SALVAGE_CONFIG.zones[mission.zoneId]?.name ?? mission.zoneId;
      appendLog(state, `サルベージ帰還: ${zoneName} から回収品はありませんでした`, 'sys');
      continue;
    }

    const item = getItem(rolled.itemId);
    const grant = grantItemOrDock(state, rolled.itemId, rolled.qty);
    if (grant.ok && item) {
      arrivedCount += 1;
      const suffix =
        grant.destination === 'dock'
          ? '（倉庫満杯のため一時保管ドックへ）'
          : grant.destination === 'shelf_new'
            ? '（陳列棚へ配置）'
            : '';
      appendLog(state, `サルベージ回収: ${item.name} ×${rolled.qty}${suffix}`, 'unl');
    }
  }

  state.salvageMissions = remaining;
  return arrivedCount;
}

export function runMorningAutoSalvageDispatch(state: GameState): number {
  let dispatchedCount = 0;
  for (const zoneId of ZONE_ORDER) {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    if (!zone) continue;
    if (!state.salvageAutoDispatch[zoneId]) continue;
    if (!isSalvageZoneUnlocked(state, zoneId)) continue;
    if (state.salvageMissions.some((mission) => mission.zoneId === zoneId)) continue;
    if (state.salvageMissions.length >= SALVAGE_CONFIG.maxMissionSlots) break;

    const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
    if (state.cr < dispatchCost) {
      appendLog(state, `サルベージ自動再派遣見送り: ${zone.name}（資金不足）`, 'sys');
      continue;
    }

    const res = dispatchSalvageMission(state, zoneId, undefined, false);
    if (res.ok) {
      dispatchedCount += 1;
    }
  }
  return dispatchedCount;
}
