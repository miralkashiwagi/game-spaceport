import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYZE_TP_CONFIG,
  BUSTLE_CONFIG,
  REBUILD_CONFIG,
  SUPPLY_CONFIG,
  WORKSHOP_LEVEL_CONFIG,
} from '../src/config/balance.ts';
import { ITEMS, getItem } from '../src/data/registry.ts';
import {
  addWorkshopTp,
  buyWholesaleItem,
  completeDebtRepayment,
  rebuildItem,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
  useItem,
} from '../src/engine/actions.ts';
import {
  calcSoftCapStat,
  getDailyEnergyMax,
  getDayMedBuffBonus,
  getEffectiveAutoBuyPrice,
  getEffectiveBuyPrice,
  getItemAnalysisProgress,
  getItemAnalyzeTp,
  getItemUseActions,
  getMutationProbability,
  getNeedWorkshopTp,
  getNextRebuildCostReductionBySold,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessBreakdown,
  getRebuildSuccessRate,
  getWorkshopEnReductionPercent,
  getWorkshopMaterialDiscount,
  getWorkshopMutationBonus,
  getWorkshopReputationBonus,
  getWorkshopSuccessBonus,
  isDayMedBuffMaxed,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildEfficient,
  isRebuildEnergyReduced,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from '../src/engine/selectors.ts';
import {
  createRuntimeState,
  finishBusinessDay,
  processCustomer,
} from '../src/engine/simulation.ts';
import { createDefaultState } from '../src/engine/state.ts';
import { hasSeenStory } from '../src/engine/stories.ts';
import type { ItemUnlockNotice, WorkshopGrowthKey } from '../src/types.ts';
import { createSequenceRng, fillShelfAndStorage } from './helpers.ts';

// ===========================================================================
// 1. 販売マイルストーン（25 / 50 / 100 / 300）
// ===========================================================================
test('販売マイルストーン（25/50/100/300）: 朝補充・リビルド・素材軽減・随時補充＋卸55%', () => {
  const state = createDefaultState();
  const item = getItem('food_r2_base')!;
  state.cr = 100000;

  assert.equal(isMorningAutoUnlocked(state, item.id), false);
  assert.equal(isRebuildUnlocked(state, item.id), false);
  assert.equal(isRebuildEfficient(state, item.id), false);
  assert.equal(isRealtimeAutoUnlocked(state, item.id), false);
  assert.equal(isWholesaleUnlocked(state, item.id), false);
  assert.equal(getRebuildCost(state, item.id), 3);

  // 25個で朝自動仕入れ解禁
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.autoMorningUnlockSold - 1;
  const notices25: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices25.push(n)), true);
  assert.equal(state.sold[item.id], SUPPLY_CONFIG.autoMorningUnlockSold);
  assert.equal(isMorningAutoUnlocked(state, item.id), true);
  assert.equal(notices25.length, 1);
  assert.equal(toggleMorningAuto(state, item.id).ok, true);
  assert.equal(setMorningAutoTargetQty(state, item.id, 15).ok, true);
  state.shelf[0].q = 5;
  const crBeforeMorning = state.cr;
  const morningOrder = tryMorningAutoOrderSlot(state, state.shelf[0]);
  assert.deepEqual(morningOrder, {
    itemName: item.name,
    qty: 10,
    cost: 10 * item.buyPrice,
  });
  assert.equal(state.shelf[0].q, 15);
  assert.equal(state.cr, crBeforeMorning - 10 * item.buyPrice);

  // 50個でリビルド解禁（素材3個）
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.rebuildUnlockSold - 1;
  const notices50: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices50.push(n)), true);
  assert.equal(isRebuildUnlocked(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 3);
  assert.ok(notices50[0]?.lines.some((l) => l.includes('リビルドが解放')));

  // 100個でリビルド素材3→2個
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 1;
  const notices100: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices100.push(n)), true);
  assert.equal(isRebuildEfficient(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 2);
  assert.ok(notices100[0]?.lines.some((l) => l.includes('3個 → 2個')));

  // 300個で随時自動仕入れ＋卸発注（売値の55%）
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - 1;
  const notices300: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices300.push(n)), true);
  assert.equal(isRealtimeAutoUnlocked(state, item.id), true);
  assert.equal(isWholesaleUnlocked(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 1);
  assert.equal(notices300[0]?.isMastered, true);
  assert.equal(item.wholesalePrice, Math.round(item.sellPrice * 0.55));
  assert.equal(getEffectiveBuyPrice(state, item.id), item.buyPrice);
  assert.equal(getEffectiveAutoBuyPrice(state, item.id), item.buyPrice);

  assert.equal(toggleRealtimeAuto(state, item.id).ok, true);
  assert.equal(setRealtimeAutoTargetQty(state, item.id, 20).ok, true);
  state.shelf[0] = { id: item.id, q: 9 };
  const crBeforeRt = state.cr;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 20);
  assert.equal(state.cr, crBeforeRt - 11 * item.buyPrice);

  const crBeforeWh = state.cr;
  assert.equal(buyWholesaleItem(state, item.id, 5).ok, true);
  assert.equal(state.cr, crBeforeWh - 5 * item.wholesalePrice);

  // 倉庫からの朝自動発注も動作すること
  const medItem = getItem('med_r1_base')!;
  state.sold[medItem.id] = 30;
  state.inv[medItem.id] = 2;
  assert.equal(toggleMorningAuto(state, medItem.id).ok, true);
  assert.equal(setMorningAutoTargetQty(state, medItem.id, 10).ok, true);
  const storageOrder = tryMorningAutoOrderStorageItem(state, medItem.id);
  assert.deepEqual(storageOrder, {
    itemName: medItem.name,
    qty: 8,
    cost: 8 * medItem.buyPrice,
  });
  assert.equal(state.inv[medItem.id], 10);

  assert.equal(getItemAnalysisProgress(state, item.id).completed, true);
});

// ===========================================================================
// 2. リビルド成功率・副産物・変異・初期分岐変異率・mut再リビルド・1段階短縮
// ===========================================================================
test('リビルド成功率の境界テスト（clamp 20..100）', () => {
  const state = createDefaultState();

  assert.deepEqual(WORKSHOP_LEVEL_CONFIG.materialDiscountLevels, [10, 20]);

  assert.equal(getRebuildSuccessRate(state, 'food_g_base'), 95);
  assert.equal(getRebuildSuccessRate(state, 'food_r1_base'), 85);
  assert.equal(getRebuildSuccessRate(state, 'food_r1_mid'), 75);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_base'), 65);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 55);

  state.workshopGrowthCounts.successRate = 5; // +10%
  state.dayMedBuff = { successBonus: 20 };
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 85);

  state.workshopGrowthCounts.successRate = 6; // +12%
  state.dayMedBuff = { successBonus: 45 };
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 100);
  state.dayMedBuff = null;
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 67);
  assert.equal(getRebuildSuccessRate(state, 'food_g_base'), 100);
  assert.equal(REBUILD_CONFIG.minSuccessRate, 20);
  assert.equal(REBUILD_CONFIG.maxSuccessRate, 100);
});

test('リビルド失敗副産物・まとめリビルド独立抽選・変異/初期分岐変異率', () => {
  const state = createDefaultState();
  state.en = 500;

  // 1) 失敗副産物: 難度1..3 -> _g_base, 難度4..5 -> _g_mid
  state.sold.food_r1_mid = 60;
  state.inv.food_r1_mid = 3;
  const failLow = rebuildItem(state, 'food_r1_mid', 1, false, createSequenceRng([0.9]));
  assert.equal(failLow.ok, true);
  assert.equal(failLow.failCount, 1);
  assert.equal(failLow.byproductCount, 1);
  assert.equal(state.inv.food_g_base, 1);

  state.sold.med_r2_mid = 60;
  state.inv.med_r2_mid = 5;
  const failHigh = rebuildItem(state, 'med_r2_mid', 1, false, createSequenceRng([0.9]));
  assert.equal(failHigh.ok, true);
  assert.equal(failHigh.failCount, 1);
  assert.equal(state.inv.med_g_mid, 1);

  // 2) まとめリビルド独立抽選（1回目失敗, 2回目通常成功, 3回目変異成功）
  state.inv = { food_r1_mid: 9 };
  const batchRes = rebuildItem(
    state,
    'food_r1_mid',
    3,
    false,
    createSequenceRng([0.9, 0.1, 0.5, 0.1, 0.01, 0.0])
  );
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.failCount, 1);
  assert.equal(batchRes.normalCount, 1);
  assert.equal(batchRes.mutationCount, 1);
  assert.equal(state.inv.food_g_base, 1);
  assert.equal(state.inv.food_r1_final, 1);
  assert.equal(state.inv.food_r1_mut, 1);

  // 3) 変異なし（food_g_mid 等）
  state.sold.food_g_mid = 60;
  state.inv = { food_g_mid: 3 };
  const noMutRes = rebuildItem(state, 'food_g_mid', 1, false, createSequenceRng([0.0, 0.0]));
  assert.equal(noMutRes.ok, true);
  assert.equal(noMutRes.normalCount, 1);
  assert.equal(noMutRes.mutationCount, 0);
  assert.equal(state.inv.food_g_final, 1);

  // 4) 単一変異 & 2種ランダム変異
  assert.deepEqual(getItem('food_r1_mid')?.rebuild?.mutationIds, ['food_r1_mut']);
  assert.deepEqual(getItem('med_d1_mid')?.rebuild?.mutationIds, ['med_d1_mut_a', 'med_d1_mut_b']);
  state.sold.med_d1_mid = 60;
  state.inv = { med_d1_mid: 6 };
  const dualMutRes = rebuildItem(
    state,
    'med_d1_mid',
    2,
    false,
    createSequenceRng([0.0, 0.0, 0.1, 0.0, 0.0, 0.8])
  );
  assert.equal(dualMutRes.ok, true);
  assert.equal(dualMutRes.mutationCount, 2);
  assert.equal(state.inv.med_d1_mut_a, 1);
  assert.equal(state.inv.med_d1_mut_b, 1);

  // 5) 初期分岐ルートの基礎変異率 (30% / 20% / 通常5%)、スキャナ・工房成長加算、mutOffで一律5%
  const mutRateState = createDefaultState();
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_p1_base') - 0.3) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_f2_base') - 0.3) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_r1_base') - 0.2) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_p1_mid') - 0.05) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_d1_mid') - 0.05) < 1e-9);

  mutRateState.lv.scan = 3; // +15%
  mutRateState.workshopGrowthCounts.mutationRate = 2; // +3.0% (2 * 1.5%)
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_d1_mid') - 0.23) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_p1_base') - 0.48) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_r1_base') - 0.38) < 1e-9);

  assert.equal(toggleFacilitySwitch(mutRateState, 'scan').ok, true);
  assert.equal(mutRateState.mutOff, true);
  assert.ok(
    Math.abs(getMutationProbability(mutRateState, 'med_d1_mid') - REBUILD_CONFIG.baseMutationRate) < 1e-9
  );
  assert.ok(
    Math.abs(getMutationProbability(mutRateState, 'food_p1_base') - REBUILD_CONFIG.baseMutationRate) < 1e-9
  );
  assert.ok(
    Math.abs(getMutationProbability(mutRateState, 'med_r1_base') - REBUILD_CONFIG.baseMutationRate) < 1e-9
  );
});

test('1段階短縮ライン（gad_f1 / gad_e1）と mut からの再リビルド', () => {
  assert.equal(getItem('gad_f1_mid'), null);
  assert.equal(getItem('gad_e1_mid'), null);

  const state = createDefaultState();
  state.en = 500;

  // food_p1_base 通常リビルド -> 確率変異 (med_p1_sp_mut) -> 再リビルド (med_p1_sp_final, さらなる変異なし)
  state.sold.food_p1_base = 60;
  state.sold.food_p1_mid = 60;
  state.inv = { food_p1_base: 6 };
  const p1Normal = rebuildItem(state, 'food_p1_base', 1, false, createSequenceRng([0.0, 0.99]));
  assert.equal(p1Normal.ok, true);
  assert.equal(state.inv.food_p1_mid, 1);

  state.inv.food_p1_mid = 3;
  const p1Final = rebuildItem(state, 'food_p1_mid', 1, false, createSequenceRng([0.0]));
  assert.equal(p1Final.ok, true);
  assert.equal(state.inv.food_p1_final, 1);

  state.inv = { food_p1_base: 3 };
  const p1Mut = rebuildItem(state, 'food_p1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(p1Mut.mutationCount, 1);
  assert.equal(state.inv.med_p1_sp_mut, 1);

  assert.equal(isRebuildUnlocked(state, 'med_p1_sp_mut'), false);
  state.sold.med_p1_sp_mut = 60;
  assert.equal(isRebuildUnlocked(state, 'med_p1_sp_mut'), true);
  assert.equal(getMutationProbability(state, 'med_p1_sp_mut'), 0);

  state.inv = { med_p1_sp_mut: 3 };
  const spFinal = rebuildItem(state, 'med_p1_sp_mut', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(spFinal.ok, true);
  assert.equal(spFinal.normalCount, 1);
  assert.equal(spFinal.mutationCount, 0);
  assert.equal(state.inv.med_p1_sp_final, 1);

  // food_f2_base 確率変異 (food_f2_mut) -> 再リビルド (food_f2_vintage_final)
  state.sold.food_f2_base = 60;
  state.sold.food_f2_mut = 60;
  state.inv = { food_f2_base: 3 };
  const f2Mut = rebuildItem(state, 'food_f2_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(f2Mut.mutationCount, 1);
  assert.equal(state.inv.food_f2_mut, 1);
  assert.equal(getMutationProbability(state, 'food_f2_mut'), 0);

  state.inv = { food_f2_mut: 4 };
  const f2Vintage = rebuildItem(state, 'food_f2_mut', 1, false, createSequenceRng([0.0, 0.0]));
  assert.equal(f2Vintage.normalCount, 1);
  assert.equal(f2Vintage.mutationCount, 0);
  assert.equal(state.inv.food_f2_vintage_final, 1);

  // med_r1_base 確率変異 (med_r1_fast_final)
  state.sold.med_r1_base = 60;
  state.inv = { med_r1_base: 3 };
  const r1Mut = rebuildItem(state, 'med_r1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0]));
  assert.equal(r1Mut.mutationCount, 1);
  assert.equal(state.inv.med_r1_fast_final, 1);

  // gad_f1_base / gad_e1_base の1段階短縮リビルドおよび変異生成
  state.sold.gad_f1_base = 60;
  state.sold.gad_e1_base = 60;
  state.inv = { gad_f1_base: 6, gad_e1_base: 6 };

  assert.equal(rebuildItem(state, 'gad_f1_base', 1, false, createSequenceRng([0.0, 0.99])).normalCount, 1);
  assert.equal(state.inv.gad_f1_final, 1);
  assert.equal(rebuildItem(state, 'gad_f1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0])).mutationCount, 1);
  assert.equal(state.inv.gad_f1_mut, 1);

  assert.equal(rebuildItem(state, 'gad_e1_base', 1, false, createSequenceRng([0.0, 0.99])).normalCount, 1);
  assert.equal(state.inv.gad_e1_final, 1);
  assert.equal(rebuildItem(state, 'gad_e1_base', 1, false, createSequenceRng([0.0, 0.0, 0.0])).mutationCount, 1);
  assert.equal(state.inv.gad_e1_mut, 1);
});

// ===========================================================================
// 3. 必要素材数軽減・熟練EXPボーナス
// ===========================================================================
test('リビルド必要素材数: 難度別基礎個数・販売数(100/300)・工房Lv(Lv10/20)・最小1個クランプ', () => {
  const state = createDefaultState();

  assert.equal(getRebuildCost(state, 'food_g_base'), 2); // 難度1
  assert.equal(getRebuildCost(state, 'food_r1_base'), 2); // 難度2
  assert.equal(getRebuildCost(state, 'food_r1_mid'), 3); // 難度3
  assert.equal(getRebuildCost(state, 'food_r2_base'), 3); // 難度4
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 4); // 難度5

  // 難度5 (基礎4個): 販売100/300 + 工房Lv10/20 で段階的に 4 -> 3 -> 2 -> 1
  state.sold.med_r2_mid = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 3);
  state.sold.med_r2_mid = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 2);
  state.workshopLevel = 9;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 2);
  state.workshopLevel = 10;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);
  state.workshopLevel = 20;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);

  // 最小1個クランプ
  state.sold.food_g_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getRebuildCost(state, 'food_g_base'), 1);
  state.workshopLevel = 0;
  state.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getRebuildCost(state, 'food_g_base'), 1);

  // 工房Lv のみでも軽減されること
  state.sold.food_r2_base = 0;
  state.workshopLevel = 10;
  assert.equal(getRebuildCost(state, 'food_r2_base'), 2);
  state.workshopLevel = 20;
  assert.equal(getRebuildCost(state, 'food_r2_base'), 1);
});

test('getNextRebuildCostReductionBySold & マイルストーン通知: 動的文言・下限1個時の重複抑制', () => {
  const state = createDefaultState();

  assert.equal(getNextRebuildCostReductionBySold(state, 'food_r1_final'), null);

  state.sold.food_g_base = 15;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'food_g_base'), {
    remainingSold: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 15,
    nextCost: 1,
  });
  state.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_g_base'), null);

  state.sold.food_g_base = 15;
  state.workshopLevel = 10;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_g_base'), null);

  state.workshopLevel = 0;
  state.sold.food_r2_base = 15;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'food_r2_base'), {
    remainingSold: SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 15,
    nextCost: 2,
  });
  assert.equal(getItemAnalysisProgress(state, 'food_r2_base').nextGoal, '朝イチ自動仕入れ解放');

  state.sold.food_r2_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.deepEqual(getNextRebuildCostReductionBySold(state, 'food_r2_base'), {
    remainingSold:
      SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - SUPPLY_CONFIG.rebuildEfficiencyUnlockSold,
    nextCost: 1,
  });
  state.sold.food_r2_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_r2_base'), null);

  // すでに下限1個（難度1 + 工房Lv10）のとき、100/300個到達で素材減少通知を出さない
  const clampedState = createDefaultState();
  clampedState.workshopLevel = 10;
  clampedState.shelf[0] = { id: 'food_g_base', q: 2 };
  clampedState.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - 1;
  const noticesAt100: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(clampedState, () => 0, (n) => noticesAt100.push(n)), true);
  assert.equal(noticesAt100.length, 0);
  assert.equal(clampedState.log.some((l) => l.t.includes('加工最適化')), false);

  clampedState.shelf[0] = { id: 'food_g_base', q: 1 };
  clampedState.sold.food_g_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - 1;
  const noticesAt300: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(clampedState, () => 0, (n) => noticesAt300.push(n)), true);
  assert.equal(noticesAt300.length, 1);
  assert.equal(noticesAt300[0]?.lines.some((l) => l.includes('必要素材')), false);
  assert.equal(
    clampedState.log.some((l) => l.t.includes('完全解析完了') && !l.t.includes('必要素材')),
    true
  );
});

test('リビルド熟練ボーナス: 4pt=工房EXP+1・難度別の成功/失敗ポイントと端数持ち越し・一括混在（日中Lvアップなし）', () => {
  assert.equal(REBUILD_CONFIG.tpPointsPerWorkshopExp, 4);
  assert.deepEqual(REBUILD_CONFIG.tpRewardByDifficulty, {
    1: 1,
    2: 2,
    3: 3,
    4: 5,
    5: 8,
  });
  assert.equal(REBUILD_CONFIG.failTpRewardRate, 0.5);

  const cases = [
    {
      itemId: 'food_g_base',
      difficulty: 1,
      expectedSuccessExp: 0,
      expectedSuccessRem: 1,
      expectedFailExp: 0,
      expectedFailRem: 0,
    },
    {
      itemId: 'food_r1_base',
      difficulty: 2,
      expectedSuccessExp: 0,
      expectedSuccessRem: 2,
      expectedFailExp: 0,
      expectedFailRem: 1,
    },
    {
      itemId: 'food_r1_mid',
      difficulty: 3,
      expectedSuccessExp: 0,
      expectedSuccessRem: 3,
      expectedFailExp: 0,
      expectedFailRem: 1,
    },
    {
      itemId: 'food_r2_base',
      difficulty: 4,
      expectedSuccessExp: 1,
      expectedSuccessRem: 1,
      expectedFailExp: 0,
      expectedFailRem: 2,
    },
    {
      itemId: 'food_r2_mid',
      difficulty: 5,
      expectedSuccessExp: 2,
      expectedSuccessRem: 0,
      expectedFailExp: 1,
      expectedFailRem: 0,
    },
  ] as const;

  for (const tc of cases) {
    assert.equal(getItem(tc.itemId)?.rebuild?.difficulty, tc.difficulty);

    const successState = createDefaultState();
    successState.sold[tc.itemId] = SUPPLY_CONFIG.rebuildUnlockSold;
    successState.en = 500;
    successState.inv[tc.itemId] = 20;
    const successRes = rebuildItem(
      successState,
      tc.itemId,
      1,
      false,
      createSequenceRng([0.0, 0.99])
    );
    assert.equal(successRes.ok, true);
    assert.equal(successRes.failCount, 0);
    assert.equal(successState.dayWorkshopTp, tc.expectedSuccessExp);
    assert.equal(successState.rebuildTpRemainder, tc.expectedSuccessRem);
    assert.equal(successState.workshopLevel, 0);
    if (tc.expectedSuccessExp === 0) {
      assert.doesNotMatch(successRes.toast ?? '', /工房EXP \+/);
      assert.equal(
        successState.log.some((entry) => entry.t.includes('リビルド熟練ボーナス:')),
        false
      );
    } else {
      assert.match(successRes.toast ?? '', new RegExp(`工房EXP \\+${tc.expectedSuccessExp}$`));
      assert.ok(
        successState.log.some((entry) =>
          entry.t.includes(
            `リビルド熟練ボーナス: 工房EXP +${tc.expectedSuccessExp}（本日獲得予定 ${tc.expectedSuccessExp} EXP`
          )
        )
      );
    }

    const failState = createDefaultState();
    failState.sold[tc.itemId] = SUPPLY_CONFIG.rebuildUnlockSold;
    failState.en = 500;
    failState.inv[tc.itemId] = 20;
    const failRes = rebuildItem(failState, tc.itemId, 1, false, createSequenceRng([0.99]));
    assert.equal(failRes.ok, true);
    assert.equal(failRes.failCount, 1);
    assert.equal(failState.dayWorkshopTp, tc.expectedFailExp);
    assert.equal(failState.rebuildTpRemainder, tc.expectedFailRem);
    assert.equal(failState.workshopLevel, 0);
    if (tc.expectedFailExp === 0) {
      assert.doesNotMatch(failRes.toast ?? '', /工房EXP \+/);
      assert.equal(
        failState.log.some((entry) => entry.t.includes('リビルド熟練ボーナス:')),
        false
      );
    } else {
      assert.match(failRes.toast ?? '', new RegExp(`工房EXP \\+${tc.expectedFailExp}$`));
      assert.ok(
        failState.log.some((entry) =>
          entry.t.includes(
            `リビルド熟練ボーナス: 工房EXP +${tc.expectedFailExp}（本日獲得予定 ${tc.expectedFailExp} EXP`
          )
        )
      );
    }
  }

  // 難度1を1回ずつ4回実行した場合と、4回一括実行した場合で dayWorkshopTp と rebuildTpRemainder が完全一致
  const singleStepState = createDefaultState();
  singleStepState.sold.food_g_base = SUPPLY_CONFIG.rebuildUnlockSold;
  singleStepState.en = 500;
  singleStepState.inv.food_g_base = 20;
  for (let i = 1; i <= 4; i += 1) {
    const res = rebuildItem(
      singleStepState,
      'food_g_base',
      1,
      false,
      createSequenceRng([0.0, 0.99])
    );
    assert.equal(res.ok, true);
    if (i < 4) {
      assert.equal(singleStepState.dayWorkshopTp, 0);
      assert.equal(singleStepState.rebuildTpRemainder, i);
      assert.doesNotMatch(res.toast ?? '', /工房EXP \+/);
    } else {
      assert.equal(singleStepState.dayWorkshopTp, 1);
      assert.equal(singleStepState.rebuildTpRemainder, 0);
      assert.match(res.toast ?? '', /工房EXP \+1$/);
    }
  }

  const fourBatchState = createDefaultState();
  fourBatchState.sold.food_g_base = SUPPLY_CONFIG.rebuildUnlockSold;
  fourBatchState.en = 500;
  fourBatchState.inv.food_g_base = 20;
  const fourBatchRes = rebuildItem(
    fourBatchState,
    'food_g_base',
    4,
    false,
    createSequenceRng([0.0, 0.0, 0.0, 0.0])
  );
  assert.equal(fourBatchRes.ok, true);
  assert.equal(fourBatchState.dayWorkshopTp, singleStepState.dayWorkshopTp);
  assert.equal(fourBatchState.rebuildTpRemainder, singleStepState.rebuildTpRemainder);
  assert.match(fourBatchRes.toast ?? '', /工房EXP \+1$/);

  // 変異成功時も通常成功と同じ1回分（難度3変異×2回 = 6pt -> +1 EXP, 端数2pt）
  const mutState = createDefaultState();
  mutState.sold.food_r1_mid = SUPPLY_CONFIG.rebuildUnlockSold;
  mutState.en = 500;
  mutState.inv.food_r1_mid = 20;
  const mutRes1 = rebuildItem(mutState, 'food_r1_mid', 1, false, createSequenceRng([0.0, 0.0]));
  assert.equal(mutRes1.ok, true);
  assert.equal(mutRes1.mutationCount, 1);
  assert.equal(mutState.dayWorkshopTp, 0);
  assert.equal(mutState.rebuildTpRemainder, 3);
  assert.doesNotMatch(mutRes1.toast ?? '', /工房EXP \+/);

  const mutRes2 = rebuildItem(mutState, 'food_r1_mid', 1, false, createSequenceRng([0.0, 0.0]));
  assert.equal(mutRes2.ok, true);
  assert.equal(mutRes2.mutationCount, 1);
  assert.equal(mutState.dayWorkshopTp, 1);
  assert.equal(mutState.rebuildTpRemainder, 2);
  assert.match(mutRes2.toast ?? '', /工房EXP \+1$/);

  // 大成功時も同一リビルド内の追加生成のため1回分（追加倍率なし）
  const greatState = createDefaultState();
  greatState.sold.food_g_base = SUPPLY_CONFIG.rebuildUnlockSold;
  greatState.en = 500;
  greatState.inv.food_g_base = 10;
  greatState.rebuildTpRemainder = 3;
  greatState.dayMedBuff = { successBonus: 60 };
  const greatRes = rebuildItem(greatState, 'food_g_base', 1, false, createSequenceRng([0.0]));
  assert.equal(greatRes.ok, true);
  assert.equal(greatRes.greatSuccessCount, 1);
  assert.equal(greatRes.normalCount, 2);
  // 持ち越し3pt + 大成功1回分1pt = 4pt -> +1 EXP, 端数0pt
  assert.equal(greatState.dayWorkshopTp, 1);
  assert.equal(greatState.rebuildTpRemainder, 0);
  assert.match(greatRes.toast ?? '', /工房EXP \+1$/);

  // 複数回一括実行（成功と失敗が混在するケース）で持ち越し込み換算され、日中はworkshopLevelが上がらない
  const batchState = createDefaultState();
  batchState.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  batchState.en = 500;
  batchState.dayWorkshopTp = 50;
  batchState.rebuildTpRemainder = 3;
  batchState.inv.food_r1_base = 50;
  const batchRes = rebuildItem(
    batchState,
    'food_r1_base',
    5,
    false,
    createSequenceRng([0.0, 0.99, 0.0, 0.99, 0.0])
  );
  assert.equal(batchRes.ok, true);
  assert.equal(batchRes.normalCount, 3);
  assert.equal(batchRes.failCount, 2);
  // 難度2: 持ち越し3pt + 成功3回(+6pt) + 失敗2回(+2pt) = 11pt -> +2 EXP, 端数3pt
  assert.equal(batchState.dayWorkshopTp, 52);
  assert.equal(batchState.rebuildTpRemainder, 3);
  assert.equal(batchState.workshopLevel, 0);
  assert.match(batchRes.toast ?? '', /工房EXP \+2$/);

  // 持ち越し3ptに難度1を1回成功(+1pt)でちょうど4pt -> +1 EXP, 端数0pt
  batchState.sold.food_g_base = SUPPLY_CONFIG.rebuildUnlockSold;
  batchState.inv.food_g_base = 10;
  const carryoverRes = rebuildItem(
    batchState,
    'food_g_base',
    1,
    false,
    createSequenceRng([0.0])
  );
  assert.equal(carryoverRes.ok, true);
  assert.equal(batchState.dayWorkshopTp, 53);
  assert.equal(batchState.rebuildTpRemainder, 0);
  assert.match(carryoverRes.toast ?? '', /工房EXP \+1$/);
});

// ===========================================================================
// 4. 「使う」4アクション＆薬品一本化（1アイテム最大1役割・正値整合性・代表挙動）
// ===========================================================================
test('「使う」効果のマスター整合性: 全アイテム最大1役割・各効果の正値整合性・薬品一本化', () => {
  const usableItems = ITEMS.filter((item) => item.useEffect !== null);
  assert.ok(usableItems.length > 0);

  for (const item of ITEMS) {
    const actions = getItemUseActions(item.id);
    assert.ok(actions.length <= 1, `${item.id} must have at most 1 use action`);
    assert.deepEqual(actions, item.useEffect ? [item.useEffect.kind] : []);

    const effect = item.useEffect;
    if (!effect) continue;
    if (item.genre === 'med') {
      assert.equal(effect.kind, 'tune_success', `${item.id} med usable item must be tune_success`);
      assert.deepEqual(Object.keys(effect).sort(), ['kind', 'successBonus']);
      assert.ok(effect.successBonus > 0, `${item.id} tune_success must have positive successBonus`);
    }
    switch (effect.kind) {
      case 'charge_en':
        assert.ok(
          effect.fullEn === true || (effect.enAmount ?? 0) > 0,
          `${item.id} charge_en must restore positive EN or fullEn`
        );
        if (effect.nextDayMaxEnBonus !== undefined) {
          assert.ok(effect.nextDayMaxEnBonus > 0, `${item.id} nextDayMaxEnBonus must be positive`);
        }
        break;
      case 'boost_buzz':
        assert.ok(
          effect.customerBonus > 0 && effect.buyProbBonus > 0,
          `${item.id} boost_buzz must have positive customerBonus and buyProbBonus`
        );
        break;
      case 'tune_success':
        assert.ok(
          effect.successBonus > 0,
          `${item.id} tune_success must provide a positive successBonus`
        );
        break;
      case 'analyze_tp':
        assert.ok(getItemAnalyzeTp(item.id) > 0, `${item.id} analyze_tp must grant positive TP`);
        break;
    }
  }
});

test('「使う」4アクション代表挙動（給電・振る舞い・調合・解析の日中蓄積）', () => {
  const state = createDefaultState();

  // 1) charge_en: 最大EN頭打ち・複数回使用・MAX時拒否・翌日上限+50
  state.en = 90;
  state.inv.gad_r1_base = 2;
  state.inv.gad_p1_base = 5;
  assert.equal(useItem(state, 'gad_r1_base', 'charge_en').ok, false);
  assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(state.en, 100);

  state.en = 0;
  for (let i = 0; i < 4; i += 1) {
    assert.equal(useItem(state, 'gad_p1_base', 'charge_en').ok, true);
  }
  assert.equal(state.en, 100);

  state.inv.gad_p1_base = 2;
  const fullEnRes = useItem(state, 'gad_p1_base', 'charge_en');
  assert.equal(fullEnRes.ok, false);
  assert.equal(fullEnRes.toast, 'すでにエネルギーがMAXです');
  assert.equal(state.inv.gad_p1_base, 2);

  state.en = 10;
  state.inv.gad_r2_mut_b = 1;
  assert.equal(useItem(state, 'gad_r2_mut_b', 'charge_en').ok, true);
  assert.equal(state.en, 100);
  assert.equal(state.nextDayMaxEnBonus, 50);
  assert.equal(getDailyEnergyMax(state), 150);
  finishBusinessDay(state, createRuntimeState(), () => 0.99);
  assert.equal(state.en, 150);
  assert.equal(state.nextDayMaxEnBonus, 0);
  assert.equal(getDailyEnergyMax(state), 100);

  // 2) boost_buzz: 当日店頭集客バフ加算・特例mid品・上限MAX・ブーム中でも使用可・非対象拒否
  assert.equal(getItem('food_f3_mut')?.useEffect, null);
  assert.equal(getItem('food_f2_vintage_final')?.useEffect, null);
  state.inv.food_r1_base = 2;
  state.inv.food_r1_mid = 2;
  state.inv.food_e1_mid = 1;
  state.inv.food_r1_final = 3;
  state.bustle = 20;
  assert.equal(useItem(state, 'food_r1_base', 'boost_buzz').ok, false);
  assert.equal(useItem(state, 'food_r1_mid', 'boost_buzz').ok, true);
  assert.deepEqual(state.dayFoodBuff, { customerBonus: 20, buyProbBonus: 8 });
  assert.equal(state.bustle, 20);

  assert.equal(useItem(state, 'food_e1_mid', 'boost_buzz').ok, true);
  assert.deepEqual(state.dayFoodBuff, { customerBonus: 45, buyProbBonus: 18 });

  assert.equal(useItem(state, 'food_r1_final', 'boost_buzz').ok, true);
  assert.deepEqual(state.dayFoodBuff, {
    customerBonus: 75,
    buyProbBonus: BUSTLE_CONFIG.maxDayFoodBuyProbBonus,
  });

  state.boomDaysLeft = 2;
  state.bustle = BUSTLE_CONFIG.bustleMax;
  state.inv.food_e2_mut = 1;
  assert.equal(useItem(state, 'food_e2_mut', 'boost_buzz').ok, true);
  assert.deepEqual(state.dayFoodBuff, {
    customerBonus: BUSTLE_CONFIG.maxDayFoodCustomerBonus,
    buyProbBonus: BUSTLE_CONFIG.maxDayFoodBuyProbBonus,
  });
  assert.equal(useItem(state, 'food_r1_final', 'boost_buzz').ok, false);
  state.dayFoodBuff = null;
  state.boomDaysLeft = 0;
  state.bustle = 0;

  // 3) tune_success: 当日加算・上限+60%クランプ・MAX時使用不可（EN消費変化なし）・100%超過時は大成功へ変換
  state.inv.med_r1_base = 1;
  state.inv.med_r1_mid = 1;
  state.inv.med_r1_final = 2;
  state.inv.med_e1_mut_b = 1;
  state.inv.med_e2_mut_b = 1;
  assert.equal(useItem(state, 'med_r1_base', 'tune_success').ok, false);
  assert.equal(useItem(state, 'med_r1_mid', 'tune_success').ok, false);

  const firstMedRes = useItem(state, 'med_r1_final', 'tune_success');
  assert.equal(firstMedRes.ok, true);
  assert.equal(state.dayMedBuff?.successBonus, 25);
  assert.equal(getDayMedBuffBonus(state), 25);
  assert.equal(isDayMedBuffMaxed(state), false);
  assert.match(firstMedRes.toast ?? '', /成功率 \+25%$/);
  assert.ok(state.log.some((entry) => entry.t.includes('（成功率 +25%）')));

  const secondMedRes = useItem(state, 'med_r1_final', 'tune_success');
  assert.equal(secondMedRes.ok, true);
  assert.equal(state.dayMedBuff?.successBonus, 50);
  assert.equal(getDayMedBuffBonus(state), 50);
  assert.equal(isDayMedBuffMaxed(state), false);
  assert.match(secondMedRes.toast ?? '', /成功率 \+50%$/);
  assert.ok(state.log.some((entry) => entry.t.includes('成功率 +25% → 合計 +50%')));

  const medE1MutRes = useItem(state, 'med_e1_mut_b', 'tune_success');
  assert.equal(medE1MutRes.ok, true);
  assert.equal(state.dayMedBuff?.successBonus, REBUILD_CONFIG.maxDayMedBuffBonus);
  assert.equal(getDayMedBuffBonus(state), 60);
  assert.equal(isDayMedBuffMaxed(state), true);
  assert.match(medE1MutRes.toast ?? '', /成功率 \+60%（MAX）/);
  assert.ok(state.log.some((entry) => entry.t.includes('成功率 +10% → 合計 +60%・MAX')));
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 30);
  assert.equal(getRebuildSuccessRate(state, 'med_r2_mid'), 100);
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'med_r2_mid'), {
    rawRate: 115,
    successRate: 100,
    greatSuccessRate: 11,
  });

  const medE2MutRes = useItem(state, 'med_e2_mut_b', 'tune_success');
  assert.equal(medE2MutRes.ok, false);
  assert.equal(medE2MutRes.toast, 'すでにチューニング効果がMAXです');
  assert.equal(state.inv.med_e2_mut_b, 1);
  assert.equal(state.dayMedBuff?.successBonus, 60);

  // 4) analyze_tp: 通常・特化倍率・無制限使用・dayWorkshopTp蓄積・非対象拒否
  const armFinal = getItem('arm_r1_final')!;
  const armP2Final = getItem('arm_p2_final')!;
  const armF2Mut = getItem('arm_f2_mut')!;
  assert.equal(
    getItemAnalyzeTp(armFinal.id),
    Math.max(1, Math.round(armFinal.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor))
  );
  assert.ok(getItemAnalyzeTp(armP2Final.id) > Math.round(armP2Final.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor));
  assert.ok(getItemAnalyzeTp(armF2Mut.id) > Math.round(armF2Mut.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor));
  assert.deepEqual(getItemUseActions(armFinal.id), ['analyze_tp']);
  assert.deepEqual(getItemUseActions('arm_r1_base'), []);
  assert.deepEqual(getItemUseActions('food_r1_mut'), []);

  state.inv[armFinal.id] = 5;
  state.dayWorkshopTp = 0;
  state.workshopLevel = 0;
  for (let i = 0; i < 5; i += 1) {
    assert.equal(useItem(state, armFinal.id, 'analyze_tp').ok, true);
  }
  assert.equal(state.dayWorkshopTp, getItemAnalyzeTp(armFinal.id) * 5);
  assert.equal(state.workshopLevel, 0);
});

test('「使う」効果の帯域別スケーリングと薬品一本化（band defaults / 個別変異値 / EN非軽減）', () => {
  // 1) 給電 (charge_en): g系 mid(50) < final(150) < mut(220), 終盤 final = 300
  assert.deepEqual(getItem('gad_g_mid')?.useEffect, { kind: 'charge_en', enAmount: 50 });
  assert.deepEqual(getItem('gad_g_final')?.useEffect, { kind: 'charge_en', enAmount: 150 });
  assert.deepEqual(getItem('gad_g_mut')?.useEffect, { kind: 'charge_en', enAmount: 220 });
  assert.deepEqual(getItem('gad_r2_final')?.useEffect, { kind: 'charge_en', enAmount: 300 });
  assert.deepEqual(getItem('gad_e2_final')?.useEffect, { kind: 'charge_en', enAmount: 300 });
  assert.deepEqual(getItem('gad_f3_final')?.useEffect, { kind: 'charge_en', enAmount: 300 });

  // 2) 振る舞い (boost_buzz): 特例mid(20/25) < early(30) < mid(45) < food_e1_mut(55) < late(65) < food_e2_mut(80)
  assert.deepEqual(getItem('food_r1_mid')?.useEffect, { kind: 'boost_buzz', customerBonus: 20, buyProbBonus: 8 });
  assert.deepEqual(getItem('food_e1_mid')?.useEffect, { kind: 'boost_buzz', customerBonus: 25, buyProbBonus: 10 });
  assert.deepEqual(getItem('food_r1_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 30, buyProbBonus: 12 });
  assert.deepEqual(getItem('food_f1_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 30, buyProbBonus: 12 });
  assert.deepEqual(getItem('food_p1_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 30, buyProbBonus: 12 });
  assert.deepEqual(getItem('food_g_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 45, buyProbBonus: 15 });
  assert.deepEqual(getItem('food_d1_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 45, buyProbBonus: 15 });
  assert.deepEqual(getItem('food_e1_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 45, buyProbBonus: 15 });
  assert.deepEqual(getItem('food_d2_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 45, buyProbBonus: 15 });
  assert.deepEqual(getItem('food_f2_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 45, buyProbBonus: 15 });
  assert.deepEqual(getItem('food_e1_mut')?.useEffect, { kind: 'boost_buzz', customerBonus: 55, buyProbBonus: 20 });
  assert.deepEqual(getItem('food_r2_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 65, buyProbBonus: 20 });
  assert.deepEqual(getItem('food_e2_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 65, buyProbBonus: 20 });
  assert.deepEqual(getItem('food_f3_final')?.useEffect, { kind: 'boost_buzz', customerBonus: 65, buyProbBonus: 20 });
  assert.deepEqual(getItem('food_e2_mut')?.useEffect, { kind: 'boost_buzz', customerBonus: 80, buyProbBonus: 25 });

  // 3) 調合 (tune_success): 帯域別デフォルト(+25 / +35 / +45)・個別変異・生産品(p1_final: 35 / p1_sp_final: 25)
  assert.deepEqual(getItem('med_r1_final')?.useEffect, { kind: 'tune_success', successBonus: 25 });
  assert.deepEqual(getItem('med_f1_final')?.useEffect, { kind: 'tune_success', successBonus: 25 });
  assert.deepEqual(getItem('med_p1_sp_final')?.useEffect, { kind: 'tune_success', successBonus: 25 });
  assert.deepEqual(getItem('med_p1_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_g_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_d1_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_e1_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_d2_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_f2_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_r2_final')?.useEffect, { kind: 'tune_success', successBonus: 45 });
  assert.deepEqual(getItem('med_e2_final')?.useEffect, { kind: 'tune_success', successBonus: 45 });
  assert.deepEqual(getItem('med_f3_final')?.useEffect, { kind: 'tune_success', successBonus: 45 });

  // 個別変異薬品
  assert.deepEqual(getItem('med_f1_mut')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_d1_mut_b')?.useEffect, { kind: 'tune_success', successBonus: 40 });
  assert.deepEqual(getItem('med_e1_mut_b')?.useEffect, { kind: 'tune_success', successBonus: 45 });
  assert.deepEqual(getItem('med_d2_mut')?.useEffect, { kind: 'tune_success', successBonus: 45 });
  assert.deepEqual(getItem('med_r2_mut')?.useEffect, { kind: 'tune_success', successBonus: 55 });
  assert.deepEqual(getItem('med_e2_mut_b')?.useEffect, { kind: 'tune_success', successBonus: 60 });

  // useItem 実挙動: late food 当日集客+65%/購入意欲+20%, late med +45% (消費ENは不変), gad_g_mut +220EN
  const state = createDefaultState();
  state.lv.reactor = 4; // maxEn 400
  state.en = 0;
  state.inv.gad_g_mut = 1;
  assert.equal(useItem(state, 'gad_g_mut', 'charge_en').ok, true);
  assert.equal(state.en, 220);

  state.bustle = 0;
  state.boomDaysLeft = 0;
  state.inv.food_r2_final = 1;
  const lateFoodRes = useItem(state, 'food_r2_final', 'boost_buzz');
  assert.equal(lateFoodRes.ok, true);
  assert.deepEqual(state.dayFoodBuff, { customerBonus: 65, buyProbBonus: 20 });
  assert.equal(state.bustle, 0);
  assert.equal(state.boomDaysLeft, 0);
  finishBusinessDay(state, createRuntimeState(), () => 0.5);
  assert.equal(state.dayFoodBuff, null);

  state.inv.med_r2_final = 1;
  const lateMedRes = useItem(state, 'med_r2_final', 'tune_success');
  assert.equal(lateMedRes.ok, true);
  assert.match(lateMedRes.toast ?? '', /成功率 \+45%/);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 100);
  assert.equal(getRebuildEnergyCost(state, 'food_r2_mid'), 30);

  state.dayMedBuff = null;
  state.inv.med_r2_mut = 1;
  const r2MutRes = useItem(state, 'med_r2_mut', 'tune_success');
  assert.equal(r2MutRes.ok, true);
  assert.match(r2MutRes.toast ?? '', /成功率 \+55%/);
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_r2_mid'), {
    rawRate: 110,
    successRate: 100,
    greatSuccessRate: 7,
  });
  assert.equal(getRebuildEnergyCost(state, 'food_r2_mid'), 30);

  // C-2: useItem 消費後に随時自動仕入れが棚・倉庫それぞれで発動すること
  const rtUseState = createDefaultState();
  rtUseState.cr = 100000;
  rtUseState.en = 0;
  rtUseState.lv.reactor = 4;
  rtUseState.sold.gad_p1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  rtUseState.autoRealtime.gad_p1_base = true;
  rtUseState.autoRealtimeQty.gad_p1_base = 10;
  rtUseState.shelf[0] = { id: 'gad_p1_base', q: 5 }; // 1消費で4 < 5(10/2) -> 10へ補充
  assert.equal(useItem(rtUseState, 'gad_p1_base', 'charge_en').ok, true);
  assert.equal(rtUseState.shelf[0].q, 10);

  const rtStorageUseState = createDefaultState();
  rtStorageUseState.cr = 100000;
  rtStorageUseState.en = 0;
  rtStorageUseState.lv.reactor = 4;
  rtStorageUseState.sold.med_r1_final = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  rtStorageUseState.autoRealtime.med_r1_final = true;
  rtStorageUseState.autoRealtimeQty.med_r1_final = 10;
  rtStorageUseState.inv.med_r1_final = 5; // 1消費で4 < 5(10/2) -> 10へ補充
  assert.equal(useItem(rtStorageUseState, 'med_r1_final', 'tune_success').ok, true);
  assert.equal(rtStorageUseState.inv.med_r1_final, 10);
});

test('rebuildItem: 初変異発生時にfirst_mutationを既読化しストーリーモーダルを返し、2回目以降は重複発火しない', () => {
  const state = createDefaultState();
  state.en = 500;
  state.sold.food_r1_mid = 60;
  state.inv.food_r1_mid = 10;
  assert.equal(hasSeenStory(state, 'first_mutation'), false);

  const firstMutRes = rebuildItem(
    state,
    'food_r1_mid',
    1,
    false,
    createSequenceRng([0.0, 0.0, 0.0])
  );
  assert.equal(firstMutRes.ok, true);
  assert.equal(firstMutRes.mutationCount, 1);
  assert.equal(hasSeenStory(state, 'first_mutation'), true);
  assert.equal(firstMutRes.modal?.story?.id, 'first_mutation');

  const secondMutRes = rebuildItem(
    state,
    'food_r1_mid',
    1,
    false,
    createSequenceRng([0.0, 0.0, 0.0])
  );
  assert.equal(secondMutRes.ok, true);
  assert.equal(secondMutRes.mutationCount, 1);
  assert.equal(secondMutRes.modal, undefined);
});

// ===========================================================================
// 5. 工房レベル成長（ソフトキャップ式・バッグ抽選・EXP曲線・マイルストーン）
// ===========================================================================
test('calcSoftCapStat 境界値・減速・キャップ上限テスト（n = 0, 1, 6, 7, 10, 15, 50）', () => {
  const { enEfficiency, successRate, mutationRate, reputation } = WORKSHOP_LEVEL_CONFIG.growthParams;

  const checkSeries = (
    params: { linearCount: number; step: number; cap: number; decay: number },
    expectedAt: Record<number, number>
  ) => {
    const vals = [0, 1, 6, 7, 10, 15, 50].map((n) => ({
      n,
      v: calcSoftCapStat(n, params.linearCount, params.step, params.cap, params.decay),
    }));
    for (const { n, v } of vals) {
      if (n in expectedAt) {
        assert.ok(
          Math.abs(v - expectedAt[n]) < 0.05,
          `n=${n}: expected ~${expectedAt[n]}, got ${v}`
        );
      }
      assert.ok(v < params.cap, `n=${n}: ${v} must remain strictly below cap ${params.cap}`);
    }
    const v6 = vals.find((x) => x.n === 6)!.v;
    const v7 = vals.find((x) => x.n === 7)!.v;
    assert.ok(v7 > v6 && v7 - v6 < params.step, `n=6->7 delta (${v7 - v6}) must be < step (${params.step})`);
    // 単調増加・上限非超過
    for (let i = 1; i < vals.length; i += 1) {
      assert.ok(vals[i].v > vals[i - 1].v);
    }
    const extreme = calcSoftCapStat(500, params.linearCount, params.step, params.cap, params.decay);
    assert.ok(extreme <= params.cap);
  };

  checkSeries(enEfficiency, { 0: 0, 1: 5, 6: 30, 7: 34.0, 10: 41.8, 15: 47.3 });
  checkSeries(successRate, { 0: 0, 1: 2, 6: 12, 7: 13.6, 10: 16.7, 15: 18.9 });
  checkSeries(mutationRate, { 0: 0, 1: 1.5, 6: 9, 7: 10.2, 10: 12.5, 15: 14.2 });

  // selector 経由でも一致すること
  const state = createDefaultState();
  state.workshopGrowthCounts = { enEfficiency: 7, successRate: 10, mutationRate: 15, reputation: 4 };
  assert.equal(getWorkshopEnReductionPercent(state), 34.0);
  assert.ok(Math.abs(getWorkshopSuccessBonus(state) - 16.7232) < 1e-6);
  assert.ok(Math.abs(getWorkshopMutationBonus(state) - 14.194693632) < 1e-6);
  assert.equal(getWorkshopReputationBonus(state), 4 * reputation.step);
});

test('工房レベル バッグ抽選・EXP曲線・複数レベルアップ・Lv10/20必要素材軽減', () => {
  // 1) EXP 曲線 getNeedWorkshopTp(lv) === 30 + lv * 20
  for (let lv = 0; lv <= 40; lv += 1) {
    assert.equal(getNeedWorkshopTp(lv), 30 + lv * 20);
  }

  // 2) バッグ抽選: 4レベルごとに全4種が必ず1ずつ増え、Lv40で全項目10になる
  const bagState = createDefaultState();
  const keys: readonly WorkshopGrowthKey[] = ['enEfficiency', 'successRate', 'mutationRate', 'reputation'];
  for (let cycle = 1; cycle <= 10; cycle += 1) {
    let neededForFourLevels = 0;
    const startLv = bagState.workshopLevel;
    for (let i = 0; i < 4; i += 1) {
      neededForFourLevels += getNeedWorkshopTp(startLv + i);
    }
    const res = addWorkshopTp(bagState, neededForFourLevels, () => 0.37);
    assert.equal(res.levelsGained, 4);
    for (const k of keys) {
      assert.equal(res.gainedCounts[k], 1, `cycle ${cycle}: ${k} must gain 1`);
      assert.equal(bagState.workshopGrowthCounts[k], cycle, `cycle ${cycle}: ${k} total must be ${cycle}`);
    }
  }
  assert.equal(bagState.workshopLevel, 40);
  assert.equal(bagState.workshopExp, 0);
  assert.deepEqual(bagState.workshopGrowthCounts, {
    enEfficiency: 10,
    successRate: 10,
    mutationRate: 10,
    reputation: 10,
  });

  // 3) 1回の addWorkshopTp で複数レベルアップ＆Lv10/Lv20マイルストーン判定
  const multiState = createDefaultState();
  let expTo20 = 0;
  for (let lv = 0; lv < 20; lv += 1) {
    expTo20 += getNeedWorkshopTp(lv);
  }
  const multiRes = addWorkshopTp(multiState, expTo20 + 17, () => 0.2);
  assert.equal(multiRes.prevLevel, 0);
  assert.equal(multiRes.newLevel, 20);
  assert.equal(multiRes.levelsGained, 20);
  assert.equal(multiState.workshopExp, 17);
  assert.deepEqual(multiRes.unlockedMilestones, [10, 20]);
  assert.equal(getWorkshopMaterialDiscount(multiState), 2);

  // 4) getRebuildCost が Lv10 / Lv20 で段階軽減
  const costState = createDefaultState();
  assert.equal(getRebuildCost(costState, 'med_r2_mid'), 4);
  costState.workshopLevel = 9;
  assert.equal(getWorkshopMaterialDiscount(costState), 0);
  assert.equal(getRebuildCost(costState, 'med_r2_mid'), 4);
  costState.workshopLevel = 10;
  assert.equal(getWorkshopMaterialDiscount(costState), 1);
  assert.equal(getRebuildCost(costState, 'med_r2_mid'), 3);
  costState.workshopLevel = 20;
  assert.equal(getWorkshopMaterialDiscount(costState), 2);
  assert.equal(getRebuildCost(costState, 'med_r2_mid'), 2);
});

// ===========================================================================
// 6. 100%超過の大成功ボーナス
// ===========================================================================
test('100%超過の大成功: 確率計算(0 / 30 / 50上限)・通常+大成功・変異+大成功・満杯時ドック収容', () => {
  // 1) getRebuildSuccessBreakdown 計算
  const state = createDefaultState();
  // food_r1_base: base 85%
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_r1_base'), {
    rawRate: 85,
    successRate: 85,
    greatSuccessRate: 0,
  });
  // rawRate === 100 -> greatSuccessRate === 0
  state.dayMedBuff = { successBonus: 15 };
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_r1_base'), {
    rawRate: 100,
    successRate: 100,
    greatSuccessRate: 0,
  });
  // rawRate === 140 -> greatSuccessRate === floor(40 * 0.75) = 30
  state.dayMedBuff = { successBonus: 45 };
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_g_base'), {
    rawRate: 140,
    successRate: 100,
    greatSuccessRate: 30,
  });
  // rawRate === 200 -> greatSuccessRate === 50 (上限)
  state.workshopGrowthCounts.successRate = 6; // +12%
  state.dayMedBuff = { successBonus: 93 }; // 95 + 12 + 93 = 200
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_g_base'), {
    rawRate: 200,
    successRate: 100,
    greatSuccessRate: 50,
  });

  // 2) rebuildItem 通常成功 + 大成功 -> 通常成果物2個 + greatSuccessCount === 1
  const normalGreatState = createDefaultState();
  normalGreatState.en = 500;
  normalGreatState.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  normalGreatState.inv.food_r1_base = 2;
  normalGreatState.dayMedBuff = { successBonus: 45 }; // 85+45=130 -> great=22%
  // food_r1_base は変異先なし・successRate=100% なので大成功抽選に rng() が使われる: [greatRoll=0.0]
  const normalGreatRes = rebuildItem(
    normalGreatState,
    'food_r1_base',
    1,
    false,
    createSequenceRng([0.0])
  );
  assert.equal(normalGreatRes.ok, true);
  assert.equal(normalGreatRes.normalCount, 2);
  assert.equal(normalGreatRes.greatSuccessCount, 1);
  assert.equal(normalGreatRes.mutationCount, 0);
  assert.equal(normalGreatState.inv.food_r1_mid, 2);

  // 3) rebuildItem 変異成功 + 大成功 -> 変異品1個 + 通常成果物(recipe.to)1個
  const mutGreatState = createDefaultState();
  mutGreatState.en = 500;
  mutGreatState.sold.food_r1_mid = SUPPLY_CONFIG.rebuildUnlockSold;
  mutGreatState.inv.food_r1_mid = 3;
  mutGreatState.dayMedBuff = { successBonus: 60 }; // 75+60=135 -> great=26%
  // [mutRoll=0.0 (<5%), mutPick=0.0, greatRoll=0.0 (<26%)]
  const mutGreatRes = rebuildItem(
    mutGreatState,
    'food_r1_mid',
    1,
    false,
    createSequenceRng([0.0, 0.0, 0.0])
  );
  assert.equal(mutGreatRes.ok, true);
  assert.equal(mutGreatRes.mutationCount, 1);
  assert.equal(mutGreatRes.greatSuccessCount, 1);
  assert.equal(mutGreatRes.normalCount, 1);
  assert.equal(mutGreatState.inv.food_r1_mut, 1);
  assert.equal(mutGreatState.inv.food_r1_final, 1);

  // 4) 倉庫・棚が満杯の状態で変異+大成功が起きてもロストせず一時保管ドックへ収容される
  const fullState = createDefaultState();
  fullState.en = 500;
  fullState.sold.food_r1_mid = SUPPLY_CONFIG.rebuildUnlockSold;
  fillShelfAndStorage(fullState, 'food_r1');
  fullState.shelf[0] = { id: 'food_r1_mid', q: 5 };
  fullState.dayMedBuff = { successBonus: 60 };
  const fullRes = rebuildItem(
    fullState,
    'food_r1_mid',
    1,
    false,
    createSequenceRng([0.0, 0.0, 0.0])
  );
  assert.equal(fullRes.ok, true);
  assert.equal(fullRes.mutationCount, 1);
  assert.equal(fullRes.greatSuccessCount, 1);
  assert.equal(fullRes.dockedCount, 2);
  assert.equal(fullState.overflowDock.food_r1_mut, 1);
  assert.equal(fullState.overflowDock.food_r1_final, 1);
});

// ===========================================================================
// 7. リビルド消費EN計算（Math.round・最小1EN・ニュース×工房EN効率・薬品非軽減）
// ===========================================================================
test('リビルド消費EN: 難度1..5でのMath.round、最小1EN、ニュース×工房EN効率乗算、薬品非軽減、ハイライト判定', () => {
  const state = createDefaultState();

  // 難度1..5の初期消費EN: 6, 12, 18, 24, 30
  const sampleByDiff = ['food_g_base', 'food_r1_base', 'food_r1_mid', 'food_r2_base', 'med_r2_mid'] as const;
  assert.deepEqual(
    sampleByDiff.map((id) => getRebuildEnergyCost(state, id)),
    [6, 12, 18, 24, 30]
  );

  // 工房EN効率 (count=1 -> 5%減): Math.round([5.7, 11.4, 17.1, 22.8, 28.5]) -> [6, 11, 17, 23, 29]
  state.workshopGrowthCounts.enEfficiency = 1;
  assert.equal(isRebuildEnergyReduced(state), false);
  assert.deepEqual(
    sampleByDiff.map((id) => getRebuildEnergyCost(state, id)),
    [6, 11, 17, 23, 29]
  );

  // ニュース rumor 中は無効、active で 0.5 倍が掛かる
  state.news = 'power_grid_surplus';
  state.newsPhase = 'rumor';
  assert.equal(isRebuildEnergyReduced(state), false);
  assert.deepEqual(
    sampleByDiff.map((id) => getRebuildEnergyCost(state, id)),
    [6, 11, 17, 23, 29]
  );

  state.newsPhase = 'active';
  assert.equal(isRebuildEnergyReduced(state), true);
  // base * 0.75 * 0.95 = [4.275, 8.55, 12.825, 17.1, 21.375] -> Math.round -> [4, 9, 13, 17, 21]
  assert.deepEqual(
    sampleByDiff.map((id) => getRebuildEnergyCost(state, id)),
    [4, 9, 13, 17, 21]
  );

  // 薬品バフ使用中（ニュース通常時）は EN 不変 & ハイライト false
  state.news = 'calm_port';
  state.newsPhase = 'calm';
  state.dayMedBuff = { successBonus: 60 };
  assert.equal(isRebuildEnergyReduced(state), false);
  assert.deepEqual(
    sampleByDiff.map((id) => getRebuildEnergyCost(state, id)),
    [6, 11, 17, 23, 29]
  );

  // 最小1 EN クランプ（極めて高いEN軽減＋ニュース割引）
  state.workshopGrowthCounts.enEfficiency = 100;
  state.news = 'power_grid_surplus';
  state.newsPhase = 'active';
  assert.ok(getRebuildEnergyCost(state, 'food_g_base') >= 1);
});

// ===========================================================================
// 8. 営業終了時の工房EXP集計（日中蓄積 -> finishBusinessDay でレベルアップ）
// ===========================================================================
test('営業終了時の工房EXP集計: リビルド・解析・早期完済がdayWorkshopTpへ蓄積しfinishBusinessDayで一括成長', () => {
  const state = createDefaultState();
  state.day = 20;
  state.en = 500;
  state.sold.food_g_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.inv.food_g_base = 10;
  state.inv.arm_r1_final = 2;

  // 1) リビルド熟練ボーナス (難度1成功4回 = 4pt -> +1 EXP)
  rebuildItem(
    state,
    'food_g_base',
    4,
    false,
    createSequenceRng([0.0, 0.0, 0.0, 0.0])
  );
  assert.equal(state.dayWorkshopTp, 1);
  assert.equal(state.rebuildTpRemainder, 0);
  assert.equal(state.workshopLevel, 0);

  // 2) 技術解析 (+8 TP * 2 = +16 TP)
  const armTp = getItemAnalyzeTp('arm_r1_final');
  useItem(state, 'arm_r1_final', 'analyze_tp');
  useItem(state, 'arm_r1_final', 'analyze_tp');
  assert.equal(state.dayWorkshopTp, 1 + armTp * 2);
  assert.equal(state.workshopLevel, 0);

  // 3) 早期完済ボーナス (+50 TP) + 追加解析でLv10超えの大幅成長テスト準備
  const earlyRes = completeDebtRepayment(state, 20);
  assert.equal(earlyRes.bonusTp, 50);
  const expectedBeforeEnd = 1 + armTp * 2 + 50;
  assert.equal(state.dayWorkshopTp, expectedBeforeEnd);
  assert.equal(state.workshopLevel, 0);

  // Lv10到達に必要なEXP相当をさらに解析で追加する（合計Lv10以上）
  let expFor10 = 0;
  for (let lv = 0; lv < 10; lv += 1) {
    expFor10 += getNeedWorkshopTp(lv);
  }
  state.dayWorkshopTp = expFor10 + 15;
  assert.equal(state.workshopLevel, 0); // 日中は絶対にLvが上がらない

  // 4) finishBusinessDay で一括集計され dayWorkshopTp が 0 に戻る
  const summary = finishBusinessDay(state, createRuntimeState(), () => 0.5);
  assert.equal(state.dayWorkshopTp, 0);
  assert.equal(state.workshopLevel, 10);
  assert.equal(state.workshopExp, 15);
  assert.ok(summary.workshopGrowth);
  assert.equal(summary.workshopGrowth.tpGained, expFor10 + 15);
  assert.equal(summary.workshopGrowth.prevLevel, 0);
  assert.equal(summary.workshopGrowth.newLevel, 10);
  assert.equal(summary.workshopGrowth.levelsGained, 10);
  assert.deepEqual(summary.workshopGrowth.unlockedMilestones, [10]);
  assert.deepEqual(summary.workshopGrowth.gainedCounts, {
    enEfficiency: 2,
    successRate: 3,
    mutationRate: 3,
    reputation: 2,
  });
});

test('連続リビルド前半で一時保管ドックへ入った完成品が、素材消費による倉庫空きで自動合流する', () => {
  const state = createDefaultState();
  state.en = 500;
  state.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;

  // 棚・倉庫を満杯にし、完成品(food_r1_mid)は未所持・素材(food_r1_base)は倉庫に6個（自動補充OFF）
  state.shelf[0] = { id: 'med_r1_base', q: 1 };
  state.shelf[1] = { id: 'arm_r1_base', q: 1 };
  state.inv = {
    food_r1_base: 6,
    med_r1_mid: 1,
    med_r1_final: 1,
    arm_r1_mid: 1,
    arm_r1_final: 1,
    gad_r1_base: 1,
    gad_r1_mid: 1,
    gad_r1_final: 1,
  };

  const res = rebuildItem(
    state,
    'food_r1_base',
    3,
    false,
    createSequenceRng([0.0, 0.0, 0.0])
  );
  assert.equal(res.ok, true);
  assert.equal(res.normalCount, 3);
  assert.equal(res.dockedCount, 0);
  assert.equal('food_r1_base' in state.inv, false);
  assert.equal(state.inv.food_r1_mid, 3);
  assert.deepEqual(state.overflowDock, {});
  assert.equal(res.toast?.includes('一時保管ドック'), false);
});
