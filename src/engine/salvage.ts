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
  canCancelSalvageMission,
  getCurrentSalvageDispatchCost,
  getSalvageCancelRefund,
  getSalvageDurationDays,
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

export function createSalvageMissionId(state: GameState): string {
  const used = new Set(state.salvageMissions.map((mission) => mission.id));
  let seq = 1;
  while (used.has(`m${seq}`)) {
    seq += 1;
  }
  return `m${seq}`;
}

export function toggleSalvageAutoDispatch(
  state: GameState,
  missionId: string,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const idx = state.salvageMissions.findIndex((mission) => mission.id === missionId);
  if (idx < 0) {
    return { ok: false, toast: '対象の探査機が見つかりません' };
  }
  const mission = state.salvageMissions[idx];
  state.salvageMissions[idx] = {
    ...mission,
    autoDispatch: !mission.autoDispatch,
  };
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
  options?: { targetItemId?: string | null; autoDispatch?: boolean; autoRequeued?: boolean }
): ActionResult {
  if (isRunning) return { ok: false };
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone || !isSalvageZoneUnlocked(state, zoneId)) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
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
  const durationDays = getSalvageDurationDays(state, zoneId);

  const rawTarget =
    resolvedPolicy === 'normal'
      ? options && 'targetItemId' in options
        ? options.targetItemId
        : state.salvageTargets?.[zoneId]
      : null;
  const targetItemId =
    rawTarget && isValidSalvageTargetItem(zoneId, rawTarget) && state.salvageDiscovered?.[rawTarget]
      ? rawTarget
      : null;
  const autoDispatch = Boolean(options?.autoDispatch);

  state.cr -= dispatchCost;
  state.dayExp += dispatchCost;
  if (!autoDispatch) {
    state.salvagePolicies[zoneId] = resolvedPolicy;
  }
  state.salvageCounts[zoneId] = (state.salvageCounts[zoneId] || 0) + 1;

  const mission: SalvageMission = {
    id: createSalvageMissionId(state),
    zoneId,
    policy: resolvedPolicy,
    targetItemId,
    autoDispatch,
    ...(options?.autoRequeued ? { autoRequeued: true } : {}),
    launchedDay: state.day,
    arrivalDay: state.day + durationDays,
    dispatchCost,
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

export function markSalvageMissionsDeparted(state: GameState): void {
  state.salvageMissions = state.salvageMissions.map((mission) =>
    mission.departed ? mission : { ...mission, departed: true }
  );
}

export function cancelSalvageMission(
  state: GameState,
  missionId: string,
  isRunning = false
): ActionResult {
  if (isRunning) {
    return { ok: false, toast: '営業開始後は探査機の派遣をキャンセルできません' };
  }
  const idx = state.salvageMissions.findIndex((mission) => mission.id === missionId);
  if (idx < 0) {
    return { ok: false, toast: '対象の探査機が見つかりません' };
  }
  const mission = state.salvageMissions[idx];
  if (!canCancelSalvageMission(state, mission, isRunning)) {
    return { ok: false, toast: 'すでに航行中の探査機はキャンセルできません' };
  }

  const refund = getSalvageCancelRefund(state, mission);
  const zoneName = SALVAGE_CONFIG.zones[mission.zoneId]?.name ?? mission.zoneId;

  state.salvageMissions.splice(idx, 1);
  state.cr += refund;
  state.dayExp = Math.max(0, state.dayExp - refund);
  state.salvageCounts[mission.zoneId] = Math.max(
    0,
    (state.salvageCounts[mission.zoneId] || 0) - 1
  );

  appendLog(
    state,
    `サルベージ派遣キャンセル: ${zoneName}（+${refund.toLocaleString()} CR 返金）`,
    'sys'
  );
  return {
    ok: true,
    toast: `${zoneName}への派遣をキャンセルしました（+${refund.toLocaleString()} CR 返金）`,
  };
}

function resolveDeepScanItemId(
  zoneId: SalvageZoneId,
  genre: string,
  rng: RngFn
): string {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  const roll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
  const upperChance = Math.max(0, zone.deepUpperChance);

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

export function resolveArrivingSalvage(
  state: GameState,
  rng: RngFn = Math.random,
  outAutoRequeue?: SalvageMission[]
): number {
  let arrivedCount = 0;
  const remaining: SalvageMission[] = [];
  const prevLevel = getSalvageLevel(state);
  const prevUnlocked = new Set<SalvageZoneId>(
    ZONE_ORDER.filter((zoneId) => isSalvageZoneUnlocked(state, zoneId))
  );

  for (const mission of state.salvageMissions) {
    if (mission.arrivalDay > state.day) {
      remaining.push(mission);
      continue;
    }

    if (mission.autoDispatch) {
      outAutoRequeue?.push(mission);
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
      state.salvageReturnedCounts[mission.zoneId] =
        (state.salvageReturnedCounts[mission.zoneId] || 0) + 1;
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
  const newlyUnlockedZones = ZONE_ORDER.filter(
    (zoneId) => !prevUnlocked.has(zoneId) && isSalvageZoneUnlocked(state, zoneId)
  ).map((zoneId) => SALVAGE_CONFIG.zones[zoneId].name);

  if (nextLevel > prevLevel) {
    const unlockSuffix =
      newlyUnlockedZones.length > 0
        ? `（${newlyUnlockedZones.join('・')}が解放されました）`
        : '';
    appendLog(state, `探索Lvアップ！ Lv${prevLevel} → Lv${nextLevel}${unlockSuffix}`, 'unl');
  } else if (newlyUnlockedZones.length > 0) {
    appendLog(state, `新宙域が解放されました！（${newlyUnlockedZones.join('・')}）`, 'unl');
  }

  return arrivedCount;
}

export function runMorningAutoSalvageDispatch(
  state: GameState,
  requeueMissions: readonly SalvageMission[] = []
): number {
  let dispatchedCount = 0;
  for (const mission of requeueMissions) {
    const zone = SALVAGE_CONFIG.zones[mission.zoneId];
    if (!zone || !isSalvageZoneUnlocked(state, mission.zoneId)) continue;

    if (state.salvageMissions.length >= getSalvageMaxSlots(state)) {
      appendLog(state, `サルベージ自動再派遣見送り: ${zone.name}（派遣枠満杯）`, 'sys');
      continue;
    }

    const dispatchCost = getCurrentSalvageDispatchCost(state, mission.zoneId);
    if (state.cr < dispatchCost) {
      appendLog(state, `サルベージ自動再派遣見送り: ${zone.name}（資金不足）`, 'sys');
      continue;
    }

    const res = dispatchSalvageMission(state, mission.zoneId, mission.policy, false, {
      targetItemId: mission.targetItemId,
      autoDispatch: true,
      autoRequeued: true,
    });
    if (res.ok) {
      dispatchedCount += 1;
    }
  }
  return dispatchedCount;
}
