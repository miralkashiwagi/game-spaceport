/**
 * 宙域派遣と回収品の受け取り処理。
 */
import { SALVAGE_CONFIG, type SalvageOutcomeId } from '../config/balance.ts';
import { GENRES, getItem } from '../data/registry.ts';
import type { ActionResult, GameState, RngFn, SalvageMission, SalvageZoneId } from '../types.ts';
import {
  canStoreItem,
  getCurrentSalvageDispatchCost,
} from './selectors.ts';
import { grantItemWithDestination } from './inventory.ts';
import { appendLog } from './state.ts';

const SALVAGE_ZONE_NAMES: Readonly<Record<SalvageZoneId, string>> = Object.freeze({
  nearbyDebris: '近傍デブリ帯',
  derelictResearch: '廃艦・研究宙域',
  deepRuin: '異星遺跡・深宙域',
});

interface OutcomeWeight {
  readonly outcome: string;
  readonly weight: number;
}

export function dispatchSalvageMission(
  state: GameState,
  zoneId: SalvageZoneId,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (
    state.phase < SALVAGE_CONFIG.unlockPhase ||
    !zone ||
    state.lv.salvage < zone.unlockFacilityLevel ||
    state.salvageMissions.length >= Math.min(SALVAGE_CONFIG.maxMissionSlots, state.lv.salvage)
  ) {
    return { ok: false, toast: 'この宙域への派遣条件を満たしていません' };
  }
  const dispatchCost = getCurrentSalvageDispatchCost(state, zoneId);
  if (state.cr < dispatchCost) {
    return { ok: false, toast: '派遣費用が不足しています' };
  }

  state.cr -= dispatchCost;
  state.dayExp += dispatchCost;
  const mission: SalvageMission = {
    zoneId,
    launchedDay: state.day,
    arrivalDay: state.day + 1,
    rewardResolved: false,
    rewardItemId: null,
    rewardQty: 1,
  };
  state.salvageMissions.push(mission);
  appendLog(
    state,
    `サルベージ派遣: ${SALVAGE_ZONE_NAMES[zoneId]}（Day ${mission.arrivalDay} 到着予定） −${dispatchCost.toLocaleString()} CR`,
    'sys'
  );
  return { ok: true };
}

function rollOutcome(weights: readonly OutcomeWeight[], rng: RngFn): string | null {
  const totalWeight = weights.reduce((sum, entry) => sum + entry.weight, 0);
  if (totalWeight <= 0) return null;

  let roll = Math.max(0, Math.min(1 - Number.EPSILON, rng())) * totalWeight;
  for (const entry of weights) {
    roll -= entry.weight;
    if (roll < 0) return entry.outcome;
  }
  return weights[weights.length - 1]?.outcome ?? null;
}

export interface SalvageRewardRoll {
  readonly itemId: string;
  readonly qty: number;
}

function rollSalvageOutcomeAndGenre(
  state: GameState,
  zoneId: SalvageZoneId,
  rng: RngFn = Math.random
): { outcome: SalvageOutcomeId; itemId: string } | null {
  const zone = SALVAGE_CONFIG.zones[zoneId];
  if (!zone) return null;

  const outcomes = zone.outcomes;
  const mutationChance =
    zoneId === 'derelictResearch'
      ? SALVAGE_CONFIG.mutationChanceByFacilityLevel[
          Math.max(
            0,
            Math.min(
              SALVAGE_CONFIG.mutationChanceByFacilityLevel.length - 1,
              state.lv.salvage || 0
            )
          )
        ]
      : (outcomes.mutation ?? 0);

  const rawEntries: { outcome: SalvageOutcomeId; weight: number }[] = [
    { outcome: 'base1', weight: outcomes.base1 ?? 0 },
    { outcome: 'base2', weight: outcomes.base2 ?? 0 },
    { outcome: 'legacyJunk', weight: outcomes.legacyJunk ?? 0 },
    { outcome: 'processed', weight: outcomes.processed ?? 0 },
    { outcome: 'final', weight: outcomes.final ?? 0 },
  ];

  const weights: OutcomeWeight[] = [];
  if (zoneId === 'derelictResearch') {
    const nonMutationSum = rawEntries.reduce((sum, entry) => sum + entry.weight, 0);
    const scale = nonMutationSum > 0 ? Math.max(0, 1 - mutationChance) / nonMutationSum : 0;
    for (const entry of rawEntries) {
      const weight = entry.weight * scale;
      if (weight > 0) {
        weights.push({ outcome: entry.outcome, weight });
      }
    }
    if (mutationChance > 0) {
      weights.push({ outcome: 'mutation', weight: mutationChance });
    }
  } else {
    for (const entry of rawEntries) {
      if (entry.weight > 0) {
        weights.push(entry);
      }
    }
    if (mutationChance > 0) {
      weights.push({ outcome: 'mutation', weight: mutationChance });
    }
  }

  const outcome = rollOutcome(weights, rng) as SalvageOutcomeId | null;
  if (!outcome) return null;
  const genreIndex = Math.min(GENRES.length - 1, Math.max(0, Math.floor(rng() * GENRES.length)));
  const genre = GENRES[genreIndex].id;
  const suffix =
    outcome === 'base1'
      ? 'f_base1'
      : outcome === 'base2'
        ? 'f_base2'
        : outcome === 'legacyJunk'
          ? 'r1_base'
          : outcome === 'processed'
            ? 'f_mid'
            : outcome === 'final'
              ? 'f_final'
              : 'f_mut';
  const itemId = `${genre}_${suffix}`;
  if (!getItem(itemId)) return null;
  return { outcome, itemId };
}

export function rollSalvageReward(
  state: GameState,
  zoneId: SalvageZoneId,
  rng: RngFn = Math.random
): string | null {
  return rollSalvageOutcomeAndGenre(state, zoneId, rng)?.itemId ?? null;
}

export function rollSalvageRewardWithQty(
  state: GameState,
  zoneId: SalvageZoneId,
  rng: RngFn = Math.random
): SalvageRewardRoll | null {
  const rolled = rollSalvageOutcomeAndGenre(state, zoneId, rng);
  if (!rolled) return null;
  const [minQty, maxQty] = SALVAGE_CONFIG.rewardQtyByOutcome[rolled.outcome];
  let qty = minQty;
  if (maxQty > minQty) {
    const clampedRoll = Math.max(0, Math.min(1 - Number.EPSILON, rng()));
    qty = minQty + Math.floor(clampedRoll * (maxQty - minQty + 1));
  }
  return { itemId: rolled.itemId, qty };
}

function storeInDock(state: GameState, itemId: string, qty: number): boolean {
  const safeQty = Math.max(1, Math.floor(qty));
  const current = state.salvageDock[itemId] || 0;
  if (current <= 0 && Object.keys(state.salvageDock).length >= SALVAGE_CONFIG.dockCapacity) {
    return false;
  }
  state.salvageDock[itemId] = current + safeQty;
  const item = getItem(itemId);
  if (item) appendLog(state, `一時保管ドック: ${item.name} ×${safeQty}`, 'sys');
  return true;
}

function deliverReward(state: GameState, itemId: string, qty: number): boolean {
  const safeQty = Math.max(1, Math.floor(qty));
  const item = getItem(itemId);
  if (!item) return false;
  if (canStoreItem(state, itemId)) {
    const grant = grantItemWithDestination(state, itemId, safeQty);
    if (!grant.ok) return false;
    const logSuffix = grant.destination === 'shelf_new' ? '（陳列棚へ配置）' : '';
    appendLog(state, `サルベージ回収: ${item.name} ×${safeQty}${logSuffix}`, 'unl');
    return true;
  }
  return storeInDock(state, itemId, safeQty);
}

export function flushResolvedMissions(state: GameState): number {
  let flushedCount = 0;
  const remaining: SalvageMission[] = [];
  for (const mission of state.salvageMissions) {
    if (
      mission.arrivalDay <= state.day &&
      mission.rewardResolved &&
      mission.rewardItemId &&
      deliverReward(state, mission.rewardItemId, mission.rewardQty ?? 1)
    ) {
      flushedCount += 1;
      continue;
    }
    remaining.push(mission);
  }
  state.salvageMissions = remaining;
  return flushedCount;
}

export function resolveArrivingSalvage(state: GameState, rng: RngFn = Math.random): number {
  let arrivedRewardCount = 0;
  const missions = state.salvageMissions.map((mission) => {
    if (mission.arrivalDay > state.day || mission.rewardResolved) return mission;
    const rolled = rollSalvageRewardWithQty(state, mission.zoneId, rng);
    if (rolled) {
      arrivedRewardCount += 1;
    }
    return {
      ...mission,
      rewardResolved: true,
      rewardItemId: rolled?.itemId ?? null,
      rewardQty: rolled?.qty ?? 1,
    };
  });
  state.salvageMissions = missions.filter(
    (mission) =>
      !(
        mission.arrivalDay <= state.day &&
        mission.rewardResolved &&
        !mission.rewardItemId
      )
  );
  for (const mission of missions) {
    if (mission.arrivalDay <= state.day && mission.rewardResolved && !mission.rewardItemId) {
      appendLog(state, `サルベージ帰還: ${SALVAGE_ZONE_NAMES[mission.zoneId]} から回収品はありませんでした`, 'sys');
    }
  }
  flushResolvedMissions(state);
  return arrivedRewardCount;
}

export function receiveSalvageDockItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  const available = state.salvageDock[itemId] || 0;
  if (!item || !Number.isInteger(qty) || qty <= 0 || qty > available) {
    return { ok: false, toast: '受け取り数量を確認してください' };
  }
  if (!canStoreItem(state, itemId)) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }

  const grant = grantItemWithDestination(state, itemId, qty);
  if (!grant.ok) {
    return { ok: false, toast: '倉庫と陳列棚に空きがありません' };
  }
  const remaining = available - qty;
  if (remaining > 0) {
    state.salvageDock[itemId] = remaining;
  } else {
    delete state.salvageDock[itemId];
  }
  const placedOnShelf = grant.destination === 'shelf_new';
  appendLog(
    state,
    placedOnShelf
      ? `ドック受け取り: ${item.name} ×${qty}（陳列棚へ配置）`
      : `ドック受け取り: ${item.name} ×${qty}`,
    'sys'
  );
  flushResolvedMissions(state);
  return placedOnShelf
    ? { ok: true, toast: '倉庫が満杯のため陳列棚へ配置しました' }
    : { ok: true };
}