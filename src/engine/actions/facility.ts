/**
 * 設備投資および自動生産ユニット購入・切替アクション（DOM非依存）。
 */
import { REBUILD_ENERGY_CONFIG } from '../../config/balance.ts';
import { getAutoProducer, getFacility } from '../../data/registry.ts';
import { formatCr } from '../../shared/format.ts';
import type { ActionResult, AutoProducerId, FacilityId, GameState } from '../../types.ts';
import {
  getAutoProducerMaxCount,
  getAutoProducerPrice,
  getDailyEnergyMax,
  isAutoProducerUnlocked,
  isFacilityLevelUnlocked,
} from '../selectors.ts';
import { appendLog } from '../state.ts';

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
