/**
 * プレイヤー操作および自動化アクション（DOM非依存）。
 * すべての操作関数は結果オブジェクトを返し、UI側でトースト・モーダル・再描画を行う。
 */
import { PHASE_CONFIG, SUPPLY_CONFIG, REBUILD_ENERGY_CONFIG } from '../config/balance.ts';
import { ITEMS, getFacility, getItem } from '../data/registry.ts';
import type {
  ActionResult,
  FacilityId,
  GameState,
  RebuildActionResult,
  RngFn,
  ShelfSlot,
} from '../types.ts';
import {
  canBuyFromMarket,
  canBuyInterstellarRoute,
  canPromoteToRankA,
  getCurrentPrice,
  getMutationProbability,
  getOrderUnitCost,
  getRebuildCost,
  getRebuildEnergyCost,
  getStorageCapacity,
  getStorageUsed,
  isAutoOrderUnlocked,
  isFacilityLocked,
  isOnShelf,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from './selectors.ts';
import { appendLog } from './state.ts';

function formatCr(n: number): string {
  return Math.round(n).toLocaleString();
}

export function grantItem(state: GameState, itemId: string, qty: number): void {
  if (qty <= 0) return;
  const item = getItem(itemId);
  if (!item) return;

  const slot = state.shelf.find((s) => s.id === itemId);
  if (slot) {
    slot.q += qty;
  } else {
    state.inv[itemId] = (state.inv[itemId] || 0) + qty;
  }

  if (!state.disc[itemId]) {
    state.disc[itemId] = 1;
    appendLog(state, `図鑑登録: ${item.name}`, 'sys');
  }
}

export function buyItem(
  state: GameState,
  itemId: string,
  qty: number,
  isRunning = false
): ActionResult {
  if (isRunning) return { ok: false };
  const item = getItem(itemId);
  if (!item || qty <= 0) return { ok: false };

  if (!canBuyFromMarket(state, item) && !isWholesaleUnlocked(state, itemId)) {
    return { ok: false, toast: '現在この商品は仕入れできません' };
  }

  const totalCost = getOrderUnitCost(itemId) * qty;
  if (state.cr < totalCost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  const needsNewStorageSlot = !isOnShelf(state, itemId) && !((state.inv[itemId] || 0) > 0);
  if (needsNewStorageSlot && getStorageUsed(state) >= getStorageCapacity(state)) {
    return { ok: false, toast: '倉庫の枠がいっぱいです（廃棄か設備拡張）' };
  }

  state.cr -= totalCost;
  state.dayExp += totalCost;
  grantItem(state, itemId, qty);
  return { ok: true };
}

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
  const maxIterations = count === 'all' ? 9999 : Math.max(1, Number(count) || 1);

  let normalCount = 0;
  let mutationCount = 0;
  let iterations = 0;
  let stoppedByStorage = false;
  const energyCost = getRebuildEnergyCost(state, itemId);
  let energySpent = 0;
  let xpGained = 0;

  while (iterations < maxIterations && (state.inv[itemId] || 0) >= k && state.en >= energyCost) {
    const willEmptySource = state.inv[itemId] === k;
    const freeSlots = getStorageCapacity(state) - getStorageUsed(state) + (willEmptySource ? 1 : 0);

    const candidateOutputs = [recipe.to];
    if (recipe.mutation && recipe.mutation.itemId !== recipe.to) {
      candidateOutputs.push(recipe.mutation.itemId);
    }

    const neededSlots = candidateOutputs.filter(
      (outId) => !isOnShelf(state, outId) && !((state.inv[outId] || 0) > 0)
    ).length;

    if (neededSlots > freeSlots) {
      stoppedByStorage = true;
      break;
    }

    state.en -= energyCost;
    energySpent += energyCost;
    xpGained += recipe.difficulty * REBUILD_ENERGY_CONFIG.xpPerDifficulty;
    state.inv[itemId] -= k;
    if (state.inv[itemId] <= 0) {
      delete state.inv[itemId];
    }
    iterations += 1;

    const mutProb = getMutationProbability(state, itemId);
    if (recipe.mutation && rng() < mutProb) {
      grantItem(state, recipe.mutation.itemId, 1);
      mutationCount += 1;
    } else {
      grantItem(state, recipe.to, 1);
      normalCount += 1;
    }
  }

  if (iterations === 0) {
    return {
      ok: false,
      toast: stoppedByStorage
        ? '倉庫の枠が足りません（成果物の保管先が必要）'
        : state.en < energyCost ? `ENが不足しています（必要: ${energyCost} EN）` : `素材が不足しています（必要: ${k}個）`,
    };
  }

  state.xp += xpGained;
  const targetItem = getItem(recipe.to);
  if (mutationCount > 0 && recipe.mutation) {
    const mutItem = getItem(recipe.mutation.itemId);
    if (mutItem) {
      appendLog(state, `変異発生！ ${mutItem.name} ×${mutationCount} を入手`, 'mut');
    }
  }
  if (normalCount > 0 && targetItem) {
    appendLog(
      state,
      `リビルド: ${item.name} ×${k * normalCount} → ${targetItem.name} ×${normalCount}`,
      'sys'
    );
  }

  return {
    ok: true,
    normalCount,
    mutationCount,
    toast: stoppedByStorage ? '倉庫の枠が足りず途中で停止しました' : state.en < energyCost ? 'ENが不足したため途中で停止しました' : `EN −${energySpent} / XP +${xpGained}`,
  };
}

export function setShelfSlot(
  state: GameState,
  slotIndex: number,
  nextItemId: string | null,
  canEditShelf = true
): ActionResult {
  if (!canEditShelf) return { ok: false };
  const slot = state.shelf[slotIndex];
  if (!slot) return { ok: false };

  const prevInv = { ...state.inv };
  const prevUsed = getStorageUsed(state);
  const prevId = slot.id;
  const prevQty = slot.q;

  // 既存アイテムを倉庫へ戻す
  if (slot.id && slot.q > 0) {
    state.inv[slot.id] = (state.inv[slot.id] || 0) + slot.q;
  }

  slot.id = nextItemId || null;
  slot.q = 0;

  if (slot.id) {
    slot.q = state.inv[slot.id] || 0;
    delete state.inv[slot.id];
  }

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

  const needsSlot = slot.q > 0 && !((state.inv[slot.id] || 0) > 0);
  if (needsSlot && getStorageUsed(state) >= getStorageCapacity(state)) {
    return { ok: false, toast: '倉庫の枠が足りません' };
  }

  if (slot.q > 0) {
    state.inv[slot.id] = (state.inv[slot.id] || 0) + slot.q;
  }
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
  if (!item || !((state.inv[itemId] || 0) > 0)) return { ok: false };
  delete state.inv[itemId];
  appendLog(state, `廃棄: ${item.name}`, 'sys');
  return { ok: true };
}

export function toggleAutoOrder(state: GameState, itemId: string): ActionResult {
  if (!isAutoOrderUnlocked(state, itemId)) return { ok: false };
  state.auto[itemId] = !state.auto[itemId];
  return { ok: true };
}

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

  if (isFacilityLocked(state, facility)) {
    return { ok: false, toast: '借金完済で解放されます' };
  }

  const cost = facility.costs[lv];
  if (state.cr < cost) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= cost;
  state.lv[facilityId] = lv + 1;
  if (facilityId === 'shelf') {
    state.shelf.push({ id: null, q: 0 });
  }
  appendLog(state, `設備投資: ${facility.name} Lv${state.lv[facilityId]}`, 'unl');
  return { ok: true };
}

export function repayDebt(
  state: GameState,
  payAll: boolean,
  isRunning = false
): ActionResult {
  if (isRunning || state.phase !== 1) return { ok: false };
  const p1 = PHASE_CONFIG[1];
  const amount = payAll ? state.debt : Math.min(p1.partialRepayStep, state.debt);
  if (amount <= 0) return { ok: false };

  if (state.cr < amount) {
    return { ok: false, toast: 'CRが不足しています' };
  }

  state.cr -= amount;
  state.debt = Math.max(0, state.debt - amount);

  if (state.debt === 0) {
    state.phase = 2;
    appendLog(state, '借金完済！正規ショップ認可＆特殊規格ジャンク解禁', 'unl');
    return {
      ok: true,
      modal: {
        title: '借金完済 ― 正規ショップ認可',
        lines: [
          '来客数と購入上限（最大2個）が増加し、すべての設備投資が解放されました。',
          '正規卸ルートと「特殊規格ジャンク（4段階ルート）」の仕入れが開通しました。',
          '次の目標：ランクA昇格。',
        ],
      },
    };
  }

  return { ok: true };
}

export function promoteToRankA(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !canPromoteToRankA(state)) return { ok: false };
  const p2 = PHASE_CONFIG[2];
  state.cr -= p2.examFee;
  state.phase = 3;
  appendLog(state, 'ランクA昇格！ランク2仕入ルート解禁', 'unl');
  return {
    ok: true,
    modal: {
      title: 'ランクA昇格',
      lines: [
        '「高純度・古代ジャンク仕入れルート」が解禁されました。',
        '客の購入上限は最大3個、来客数もさらに増加します。',
        `次の目標：星間交易ルート買収（${formatCr(PHASE_CONFIG[3].routePrice)} CR）。`,
      ],
    },
  };
}

export function purchaseInterstellarRoute(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !canBuyInterstellarRoute(state)) return { ok: false };
  const p3 = PHASE_CONFIG[3];
  state.cr -= p3.routePrice;
  state.end = true;
  appendLog(state, '星間交易ルートを買収！エンドレス営業へ', 'unl');
  return {
    ok: true,
    modal: {
      title: 'ゲームクリア！',
      stats: [
        { label: 'クリア日数', value: `${state.day} 日` },
        { label: '総売上', value: `${formatCr(state.total)} CR` },
        { label: '図鑑達成率', value: `${Object.keys(state.disc).length} / ${ITEMS.length}` },
      ],
      lines: ['エンドレス営業モードが解放されました。図鑑コンプリートを目指しましょう！'],
    },
  };
}

export function tryAutoOrderSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!slot.id) return false;
  if (!state.auto[slot.id] || !isAutoOrderUnlocked(state, slot.id)) return false;
  if (slot.q >= SUPPLY_CONFIG.autoOrderTriggerBelow) return false;

  const unitCost = getOrderUnitCost(slot.id);
  if (unitCost <= 0) return false;

  const qty = Math.min(SUPPLY_CONFIG.autoOrderBatchQty, Math.floor(state.cr / unitCost));
  if (qty < 1) return false;

  const item = getItem(slot.id);
  if (!item) return false;

  const spend = qty * unitCost;
  state.cr -= spend;
  state.dayExp += spend;
  slot.q += qty;
  appendLog(state, `自動発注: ${item.name} ×${qty} −${formatCr(spend)} CR`, 'sys');
  return true;
}

export function tryDroneRestockSlot(state: GameState, slot: ShelfSlot): boolean {
  if (!(state.lv.drone > 0) || state.droneOff || !slot.id) return false;
  const currentItem = getItem(slot.id);
  if (!currentItem) return false;

  const candidates = ITEMS.filter(
    (item) =>
      item.genre === currentItem.genre &&
      item.id !== currentItem.id &&
      (state.inv[item.id] || 0) > 0 &&
      !isOnShelf(state, item.id)
  ).sort((a, b) => getCurrentPrice(state, b.id) - getCurrentPrice(state, a.id));

  const next = candidates[0];
  if (!next) return false;

  slot.id = next.id;
  slot.q = state.inv[next.id];
  delete state.inv[next.id];
  appendLog(state, `ドローン入替: ${currentItem.name} → ${next.name}`, 'sys');
  return true;
}
