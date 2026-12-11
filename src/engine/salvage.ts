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
import {
  getCurrentSalvageDispatchCost,
  getSalvageLevel,
  getSalvageMaxSlots,
  getSalvageQtyRange,
  isSalvageZoneUnlocked,
  isValidSalvageTargetItem,
} from './selectors.ts';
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
  if (!state.salvageMissions.some((mission) => mission.zoneId === zoneId)) {
    return { ok: false, toast: '自動再派遣は派遣中のみ切り替えできます' };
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
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone || (policy !== 'normal' && policy !== 'deep')) {
    return { ok: false };
  }
  if (!isSalvageZoneUnlocked(state, zoneId)) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
  }
  if (state.salvageMissions.some((mission) => mission.zoneId === zoneId)) {
    return { ok: false, toast: '派遣中は探索方針を変更できません' };
  }
  state.salvagePolicies[zoneId] = policy;
  return { ok: true };
}

export function setSalvageTarget(
  state: GameState,
  zoneId: SalvageZoneId,
  itemId: string | null,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone || !isSalvageZoneUnlocked(state, zoneId)) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
  }
  if (state.salvageMissions.some((mission) => mission.zoneId === zoneId)) {
    return { ok: false, toast: '派遣中は狙うアイテムを変更できません' };
  }
  if (itemId !== null) {
    if (!isValidSalvageTargetItem(zoneId, itemId) || !state.salvageDiscovered?.[itemId]) {
      return { ok: false, toast: 'このアイテムは狙い撃ち指定できません' };
    }
  }
  state.salvageTargets[zoneId] = itemId;
  return { ok: true };
}

export function dispatchSalvageMission(
  state: GameState,
  zoneId: SalvageZoneId,
  policy?: SalvagePolicy,
  isRunning = false,
  options?: { preserveAutoDispatch?: boolean }
): ActionResult {
  if (isRunning) return { ok: false };
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone || !isSalvageZoneUnlocked(state, zoneId)) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
  }
  if (state.salvageMissions.some((mission) => mission.zoneId === zoneId)) {
    return { ok: false, toast: `${zone.name}にはすでに探査機が派遣中です` };
  }
  if (state.salvageMissions.length >= getSalvageMaxSlots(state)) {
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
  const durationDays =
    zoneId === 'f3' && state.gateStage >= 4
      ? SALVAGE_CONFIG.gateStage4F3DurationDays
      : zone.durationDays;

  const rawTarget = resolvedPolicy === 'normal' ? state.salvageTargets?.[zoneId] : null;
  const targetItemId =
    rawTarget && isValidSalvageTargetItem(zoneId, rawTarget) && state.salvageDiscovered?.[rawTarget]
      ? rawTarget
      : null;

  state.cr -= dispatchCost;
  state.dayExp += dispatchCost;
  state.salvagePolicies[zoneId] = resolvedPolicy;
  state.salvageCounts[zoneId] = (state.salvageCounts[zoneId] || 0) + 1;
  if (!options?.preserveAutoDispatch) {
    state.salvageAutoDispatch[zoneId] = false;
  }

  const mission: SalvageMission = {
    zoneId,
    policy: resolvedPolicy,
    targetItemId,
    launchedDay: state.day,
    arrivalDay: state.day + durationDays,
    rewardResolved: false,
    rewardItemId: null,
    rewardQty: 1,
  };
  state.salvageMissions.push(mission);

  const targetItem = targetItemId ? getItem(targetItemId) : null;
  const policyLabel =
    resolvedPolicy === 'deep'
      ? '深層スキャン'
      : targetItem
        ? `通常回収・狙い:${targetItem.name}`
        : '通常回収';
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
    const midId = `${genre}_${zoneId}_mid`;
    if (getItem(midId)) return midId;
    const finalId = `${genre}_${zoneId}_final`;
    if (getItem(finalId)) return finalId;
    return `${genre}_${zoneId}_base`;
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
  rng: RngFn = Math.random,
  targetItemId?: string | null
): SalvageRewardRoll | null {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return null;

  let itemId: string;
  if (policy === 'deep') {
    const genre = pickRandomGenreId(rng);
    itemId = resolveDeepScanItemId(zoneId, genre, rng);
  } else if (isValidSalvageTargetItem(zoneId, targetItemId)) {
    itemId = targetItemId;
  } else {
    const genre = pickRandomGenreId(rng);
    itemId = `${genre}_${zoneId}_base`;
  }

  const [minQty, maxQty] = getSalvageQtyRange(state, zoneId, policy);
  const qty = rollInt(minQty, maxQty, rng);

  if (!getItem(itemId)) return null;
  return { itemId, qty: Math.max(1, qty) };
}

export function rollSalvageReward(
  state: GameState,
  zoneId: SalvageZoneId,
  policy: SalvagePolicy = 'normal',
  rng: RngFn = Math.random,
  targetItemId?: string | null
): string | null {
  return rollSalvageRewardWithQty(state, zoneId, policy, rng, targetItemId)?.itemId ?? null;
}

export function resolveArrivingSalvage(state: GameState, rng: RngFn = Math.random): number {
  let arrivedCount = 0;
  const remaining: SalvageMission[] = [];
  const prevLevel = getSalvageLevel(state);

  for (const mission of state.salvageMissions) {
    if (mission.arrivalDay > state.day) {
      remaining.push(mission);
      continue;
    }

    const rolled =
      mission.rewardResolved && mission.rewardItemId && getItem(mission.rewardItemId)
        ? { itemId: mission.rewardItemId, qty: Math.max(1, mission.rewardQty ?? 1) }
        : rollSalvageRewardWithQty(
            state,
            mission.zoneId,
            mission.policy,
            rng,
            mission.targetItemId ?? null
          );

    const zone = SALVAGE_CONFIG.zones[mission.zoneId];

    if (!rolled) {
      const zoneName = zone?.name ?? mission.zoneId;
      appendLog(state, `サルベージ帰還: ${zoneName} から回収品はありませんでした`, 'sys');
      continue;
    }

    const item = getItem(rolled.itemId);
    const grant = grantItemOrDock(state, rolled.itemId, rolled.qty);
    if (grant.ok && item) {
      arrivedCount += 1;
      state.salvageDiscovered[rolled.itemId] = 1;
      if (zone && zone.expReward > 0) {
        state.salvageExp = (state.salvageExp || 0) + zone.expReward;
      }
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

  const nextLevel = getSalvageLevel(state);
  if (nextLevel > prevLevel) {
    const newlyUnlockedZones = ZONE_ORDER.filter((zoneId) => {
      const req = SALVAGE_CONFIG.zones[zoneId].unlockLevel;
      return prevLevel < req && nextLevel >= req;
    }).map((zoneId) => SALVAGE_CONFIG.zones[zoneId].name);
    const unlockSuffix =
      newlyUnlockedZones.length > 0
        ? `（${newlyUnlockedZones.join('・')}が解放されました）`
        : '';
    appendLog(state, `探索Lvアップ！ Lv${prevLevel} → Lv${nextLevel}${unlockSuffix}`, 'unl');
  }

  return arrivedCount;
}

export function runMorningAutoSalvageDispatch(state: GameState): number {
  let dispatchedCount = 0;
  for (const zoneId of ZONE_ORDER) {
    const zone = SALVAGE_CONFIG.zones[zoneId];
    if (!zone || !state.salvageAutoDispatch[zoneId]) continue;
    if (!isSalvageZoneUnlocked(state, zoneId)) {
      state.salvageAutoDispatch[zoneId] = false;
      continue;
    }
    if (state.salvageMissions.some((mission) => mission.zoneId === zoneId)) continue;

    if (state.salvageMissions.length >= getSalvageMaxSlots(state)) {
      state.salvageAutoDispatch[zoneId] = false;
      appendLog(state, `サルベージ自動再派遣見送り: ${zone.name}（派遣枠満杯）`, 'sys');
      continue;
    }

    const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
    if (state.cr < dispatchCost) {
      state.salvageAutoDispatch[zoneId] = false;
      appendLog(state, `サルベージ自動再派遣見送り: ${zone.name}（資金不足）`, 'sys');
      continue;
    }

    const res = dispatchSalvageMission(state, zoneId, undefined, false, {
      preserveAutoDispatch: true,
    });
    if (res.ok) {
      dispatchedCount += 1;
    } else {
      state.salvageAutoDispatch[zoneId] = false;
    }
  }
  return dispatchedCount;
}
