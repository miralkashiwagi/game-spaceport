/**
 * デバッグ用フェーズプリセット・進行ショートカット・リソース操作（DOM非依存・v2）。
 */
import { BONUS_BANQUET_CONFIG, BUSTLE_CONFIG, GATE_MAX_STAGE, GATE_STAGES, WORKSHOP_LEVEL_CONFIG } from '../config/balance.ts';
import { getItem } from '../data/registry.ts';
import { addWorkshopTp } from '../engine/actions.ts';
import { grantItemOrDock } from '../engine/inventory.ts';
import {
  getBonusBanquetProgress,
  getDailyEnergyMax,
  getGatePartRequirementStatus,
} from '../engine/selectors.ts';
import { appendLog, createDefaultState, ensureInitialLogs, normalizeState } from '../engine/state.ts';
import type {
  ActionResult,
  AutoProducerId,
  FacilityId,
  GameState,
  GateStage,
  ShopId,
} from '../types.ts';
import {
  DEBUG_PRESETS,
  PRESET_SPECS,
  type DebugPresetId,
  type DebugPresetMeta,
} from './presetData.ts';

export { DEBUG_PRESETS };
export type { DebugPresetId, DebugPresetMeta };

function assertValidItemId(id: string): void {
  if (!getItem(id)) {
    throw new Error(`Invalid debug preset item id: ${id}`);
  }
}

/**
 * 指定フェーズのデバッグ用 GameState を生成して正規化する。
 */
export function createDebugPresetState(presetId: DebugPresetId): GameState {
  const spec = PRESET_SPECS[presetId];
  const meta = DEBUG_PRESETS.find((p) => p.id === presetId);
  const raw = createDefaultState();

  raw.day = spec.day;
  raw.cr = spec.cr;
  raw.debt = spec.debt;
  raw.debtCleared = spec.debtCleared;
  raw.debtRepaidOnDay = spec.debtRepaidOnDay;
  raw.debtEarlyBonusClaimed = spec.debtEarlyBonusClaimed;
  raw.gateStage = spec.gateStage;
  raw.end = Boolean(spec.end);
  raw.clearDay = spec.clearDay ?? null;
  raw.total = spec.total;
  raw.totalRebuilds = spec.totalRebuilds;
  raw.bestDayRev = spec.bestDayRev;
  raw.bustle = spec.bustle;
  raw.boomDaysLeft = spec.boomDaysLeft ?? 0;
  raw.traderBeacon = spec.traderBeacon;
  if (spec.traderBeacon) {
    raw.trader.nextArrivalDay = spec.day + 1;
  }

  for (const [shopId, unlocked] of Object.entries(spec.unlockedShops)) {
    raw.unlockedShops[shopId as ShopId] = Boolean(unlocked);
  }
  for (const [facId, lv] of Object.entries(spec.lv)) {
    if (typeof lv === 'number') {
      raw.lv[facId as FacilityId] = lv;
    }
  }
  for (const [prodId, count] of Object.entries(spec.autoProducers)) {
    if (typeof count === 'number') {
      raw.autoProducers[prodId as AutoProducerId] = count;
    }
  }

  raw.workshopLevel = spec.workshopLevel;
  raw.workshopExp = spec.workshopExp ?? 0;
  raw.dayWorkshopTp = 0;
  raw.rebuildTpRemainder = 0;
  const bagKeys = WORKSHOP_LEVEL_CONFIG.growthBagKeys;
  const bagSize = bagKeys.length;
  const fullCycles = Math.floor(spec.workshopLevel / bagSize);
  const remainder = spec.workshopLevel % bagSize;
  for (const key of bagKeys) {
    raw.workshopGrowthCounts[key] = fullCycles;
  }
  for (let i = 0; i < remainder; i += 1) {
    raw.workshopGrowthCounts[bagKeys[i]] += 1;
  }
  raw.workshopGrowthBag = remainder === 0 ? [] : [...bagKeys.slice(remainder)];
  raw.en = Number.MAX_SAFE_INTEGER;
  raw.salvageExp = spec.salvageExp;
  raw.salvageCounts = { ...spec.salvageCounts };
  raw.salvageReturnedCounts = { ...spec.salvageCounts };
  for (const id of spec.salvageDiscovered ?? []) {
    assertValidItemId(id);
    raw.salvageDiscovered[id] = 1;
  }
  raw.marketStock = {};

  raw.shelf = spec.shelf.map((slot) => {
    if (slot.id) assertValidItemId(slot.id);
    return { id: slot.id, q: slot.q };
  });

  raw.inv = {};
  for (const [id, qty] of Object.entries(spec.inv)) {
    assertValidItemId(id);
    raw.inv[id] = qty;
  }

  raw.sold = {};
  for (const [id, qty] of Object.entries(spec.sold)) {
    assertValidItemId(id);
    raw.sold[id] = qty;
  }

  const disc: Record<string, 1> = {};
  for (const slot of raw.shelf) {
    if (slot.id) disc[slot.id] = 1;
  }
  for (const id of Object.keys(raw.inv)) {
    disc[id] = 1;
  }
  for (const id of Object.keys(raw.sold)) {
    disc[id] = 1;
  }
  for (const id of Object.keys(raw.salvageDiscovered)) {
    disc[id] = 1;
  }
  for (const id of spec.extraDisc ?? []) {
    assertValidItemId(id);
    disc[id] = 1;
  }
  raw.disc = disc;

  if (spec.autoMorning) {
    for (const [id, enabled] of Object.entries(spec.autoMorning)) {
      assertValidItemId(id);
      raw.autoMorning[id] = enabled;
    }
  }
  if (spec.autoRealtime) {
    for (const [id, enabled] of Object.entries(spec.autoRealtime)) {
      assertValidItemId(id);
      raw.autoRealtime[id] = enabled;
    }
  }

  raw.seenStories = [...spec.seenStories];

  const normalized = normalizeState(raw);
  ensureInitialLogs(normalized);
  appendLog(normalized, `[DEBUG] プリセット適用: ${meta?.label ?? presetId}`, 'sys');
  return normalized;
}

/**
 * 次の節目（借金完済、またはゲート次段階修復）に必要な資金・パーツを付与する。
 */
export function prepareNextMilestone(state: GameState): ActionResult {
  if (!state.debtCleared && state.debt > 0) {
    const neededCr = Math.max(0, state.debt - state.cr);
    if (neededCr > 0) {
      state.cr += neededCr;
      appendLog(state, `[DEBUG] 借金完済用資金を付与: +${neededCr.toLocaleString()} CR`, 'sys');
      return {
        ok: true,
        toast: `[DEBUG] 借金完済用の資金 +${neededCr.toLocaleString()} CR を付与しました`,
      };
    }
    return { ok: true, toast: '[DEBUG] 借金完済に必要な資金はすでに揃っています' };
  }

  if (state.gateStage >= GATE_MAX_STAGE) {
    const banquet = getBonusBanquetProgress(state);
    if (banquet.unlocked && !banquet.cleared) {
      const neededCr = Math.max(0, banquet.remainingCredits - state.cr);
      if (neededCr > 0) {
        state.cr += neededCr;
      }
      let grantedItems = 0;
      for (const reqItem of banquet.items) {
        if (reqItem.delivered || reqItem.owned >= 1) continue;
        const grant = grantItemOrDock(state, reqItem.itemId, 1);
        if (grant.ok) {
          grantedItems += 1;
        }
      }
      appendLog(
        state,
        `[DEBUG] ${BONUS_BANQUET_CONFIG.title}準備: +${neededCr.toLocaleString()} CR / 珍味 +${grantedItems}個`,
        'sys'
      );
      return {
        ok: true,
        toast: `[DEBUG] ${BONUS_BANQUET_CONFIG.title}の準備資金と未所持珍味を付与しました`,
      };
    }
    return {
      ok: false,
      toast: banquet.cleared
        ? `[DEBUG] ${BONUS_BANQUET_CONFIG.title}まで含めすでにすべて達成済みです`
        : `[DEBUG] 星間ゲート修復はすでに ${GATE_MAX_STAGE}/${GATE_MAX_STAGE} 完了しています`,
    };
  }

  const nextStageNum = (state.gateStage + 1) as Exclude<GateStage, 0>;
  const stageDef = GATE_STAGES.find((entry) => entry.stage === nextStageNum);
  if (!stageDef) {
    return { ok: false, toast: '[DEBUG] 次のゲート修復段階が見つかりません' };
  }

  const remainingCr = Math.max(0, stageDef.cost - state.gateRepair.creditsPaid);
  const neededCr = Math.max(0, remainingCr - state.cr);
  if (neededCr > 0) {
    state.cr += neededCr;
  }

  const partStatuses = getGatePartRequirementStatus(state, nextStageNum);
  let grantedPartsTotal = 0;

  for (const partStatus of partStatuses) {
    const shortage = Math.max(0, partStatus.required - partStatus.current);
    if (shortage <= 0) continue;

    const targetItemId =
      partStatus.requirement.kind === 'specific'
        ? partStatus.requirement.itemId
        : partStatus.matchingItemIds[0];
    if (!targetItemId || !getItem(targetItemId)) continue;

    const grant = grantItemOrDock(state, targetItemId, shortage);
    if (grant.ok) {
      grantedPartsTotal += shortage;
    }
  }

  appendLog(
    state,
    `[DEBUG] Stage ${nextStageNum}（${stageDef.name}）準備: +${neededCr.toLocaleString()} CR / パーツ +${grantedPartsTotal}個`,
    'sys'
  );
  return {
    ok: true,
    toast: `[DEBUG] Stage ${nextStageNum}（${nextStageNum}/${GATE_MAX_STAGE}）修復用の資金とパーツを付与しました`,
  };
}

export function debugAddCredits(state: GameState, amount: number): ActionResult {
  const add = Math.floor(amount);
  if (!Number.isFinite(amount) || add <= 0) {
    return { ok: false, toast: '[DEBUG] 加算するCRが不正です' };
  }
  state.cr += add;
  appendLog(state, `[DEBUG] 資金付与: +${add.toLocaleString()} CR`, 'sys');
  return { ok: true, toast: `[DEBUG] +${add.toLocaleString()} CR を付与しました` };
}

export function debugAddTp(state: GameState, amount: number): ActionResult {
  const add = Math.floor(amount);
  if (!Number.isFinite(amount) || add <= 0) {
    return { ok: false, toast: '[DEBUG] 加算するEXPが不正です' };
  }
  const growth = addWorkshopTp(state, add);
  const lvLabel =
    growth.levelsGained > 0
      ? `工房Lv${growth.prevLevel}→${growth.newLevel}`
      : `工房Lv${state.workshopLevel}`;
  appendLog(state, `[DEBUG] 工房EXP付与: +${add.toLocaleString()} EXP（${lvLabel}）`, 'sys');
  return {
    ok: true,
    toast: `[DEBUG] 工房EXP +${add.toLocaleString()} を付与しました（${lvLabel}）`,
  };
}

export function debugRestoreEnergy(state: GameState): ActionResult {
  const maxEn = getDailyEnergyMax(state);
  state.en = maxEn;
  appendLog(state, `[DEBUG] EN全回復: ${state.en}/${maxEn}`, 'sys');
  return { ok: true, toast: `[DEBUG] ENを全回復しました（${state.en}/${maxEn}）` };
}

export function debugMaxBustle(state: GameState): ActionResult {
  state.bustle = BUSTLE_CONFIG.bustleMax;
  state.boomDaysLeft = Math.max(state.boomDaysLeft, BUSTLE_CONFIG.bustleBoomDurationDays[0]);
  appendLog(state, `[DEBUG] 賑わいMAX（ブーム ${state.boomDaysLeft}日）`, 'sys');
  return { ok: true, toast: `[DEBUG] 賑わいMAX＆ブーム状態にしました（${state.boomDaysLeft}日間）` };
}
