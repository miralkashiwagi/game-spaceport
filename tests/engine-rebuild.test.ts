import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYZE_TP_CONFIG,
  BUSTLE_CONFIG,
  REBUILD_CONFIG,
  SUPPLY_CONFIG,
  TP_UPGRADES,
} from '../src/config/balance.ts';
import { ITEMS, getItem, getTpUpgrade } from '../src/data/registry.ts';
import {
  buyWholesaleItem,
  rebuildItem,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  tryMorningAutoOrderSlot,
  tryMorningAutoOrderStorageItem,
  tryRealtimeAutoOrderSlot,
  upgradeTpStat,
  useItem,
} from '../src/engine/actions.ts';
import {
  getCurrentBuyPrice,
  getDailyEnergyMax,
  getEffectiveAutoBuyPrice,
  getEffectiveBuyPrice,
  getItemAnalysisProgress,
  getItemAnalyzeTp,
  getItemUseActions,
  getMutationProbability,
  getNextRebuildCostReductionBySold,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessRate,
  getTpUpgradeCost,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildEfficient,
  isRebuildUnlocked,
  isWholesaleUnlocked,
  shouldShowTpUpgradeCallout,
} from '../src/engine/selectors.ts';
import {
  createRuntimeState,
  finishBusinessDay,
  processCustomer,
} from '../src/engine/simulation.ts';
import { createDefaultState } from '../src/engine/state.ts';
import { hasSeenStory } from '../src/engine/stories.ts';
import type { ItemUnlockNotice } from '../src/types.ts';
import { createSequenceRng } from './helpers.ts';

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

  // 300個で随時自動仕入れ＋卸割引（売値の55%）
  state.shelf[0] = { id: item.id, q: 1 };
  state.sold[item.id] = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold - 1;
  const notices300: ItemUnlockNotice[] = [];
  assert.equal(processCustomer(state, () => 0, (n) => notices300.push(n)), true);
  assert.equal(isRealtimeAutoUnlocked(state, item.id), true);
  assert.equal(isWholesaleUnlocked(state, item.id), true);
  assert.equal(getRebuildCost(state, item.id), 1);
  assert.equal(notices300[0]?.isMastered, true);
  assert.equal(item.wholesalePrice, Math.round(item.sellPrice * 0.55));
  assert.equal(getEffectiveBuyPrice(state, item.id), item.wholesalePrice);
  assert.equal(getCurrentBuyPrice(state, item.id), item.wholesalePrice);
  assert.equal(getEffectiveAutoBuyPrice(state, item.id), item.wholesalePrice);

  assert.equal(toggleRealtimeAuto(state, item.id).ok, true);
  assert.equal(setRealtimeAutoTargetQty(state, item.id, 20).ok, true);
  state.shelf[0] = { id: item.id, q: 9 };
  const crBeforeRt = state.cr;
  assert.equal(tryRealtimeAutoOrderSlot(state, state.shelf[0]), true);
  assert.equal(state.shelf[0].q, 20);
  assert.equal(state.cr, crBeforeRt - 11 * item.wholesalePrice);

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

  const techCraftDef = getTpUpgrade('techCraft');
  assert.equal(techCraftDef?.effectPerLevel, 1);
  assert.equal(techCraftDef?.maxLevel, 30);
  assert.match(techCraftDef?.description ?? '', /Lv10・Lv20/);

  assert.equal(getRebuildSuccessRate(state, 'food_g_base'), 95);
  assert.equal(getRebuildSuccessRate(state, 'food_r1_base'), 85);
  assert.equal(getRebuildSuccessRate(state, 'food_r1_mid'), 75);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_base'), 65);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 55);

  state.tpLv.techCraft = 10;
  state.dayMedBuff = {
    itemId: 'med_r1_mid',
    itemName: 'test',
    successBonus: 20,
    enCostMultiplier: 1,
    guaranteeSuccess: false,
  };
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 85);

  state.tpLv.techCraft = 30;
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 100);
  state.dayMedBuff = null;
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 85);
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

  // 5) 初期分岐ルートの基礎変異率 (30% / 20% / 通常5%)、スキャナ・TP加算、mutOffで一律5%
  const mutRateState = createDefaultState();
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_p1_base') - 0.3) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_f2_base') - 0.3) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_r1_base') - 0.2) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_p1_mid') - 0.05) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_d1_mid') - 0.05) < 1e-9);

  mutRateState.lv.scan = 3; // +15%
  mutRateState.tpLv.techMutation = 2; // +2%
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_d1_mid') - 0.22) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'food_p1_base') - 0.47) < 1e-9);
  assert.ok(Math.abs(getMutationProbability(mutRateState, 'med_r1_base') - 0.37) < 1e-9);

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
// 3. 必要素材数軽減・熟練TPボーナス
// ===========================================================================
test('リビルド必要素材数: 難度別基礎個数・販売数(100/300)・加工技術(Lv10/20)・最小1個クランプ', () => {
  const state = createDefaultState();

  assert.equal(getRebuildCost(state, 'food_g_base'), 2); // 難度1
  assert.equal(getRebuildCost(state, 'food_r1_base'), 2); // 難度2
  assert.equal(getRebuildCost(state, 'food_r1_mid'), 3); // 難度3
  assert.equal(getRebuildCost(state, 'food_r2_base'), 3); // 難度4
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 4); // 難度5

  // 難度5 (基礎4個): 販売100/300 + techCraft Lv10/20 で段階的に 4 -> 3 -> 2 -> 1
  state.sold.med_r2_mid = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 3);
  state.sold.med_r2_mid = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 2);
  state.tpLv.techCraft = 9;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 2);
  state.tpLv.techCraft = 10;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);
  state.tpLv.techCraft = 20;
  assert.equal(getRebuildCost(state, 'med_r2_mid'), 1);

  // 最小1個クランプ
  state.sold.food_g_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  assert.equal(getRebuildCost(state, 'food_g_base'), 1);
  state.tpLv.techCraft = 0;
  state.sold.food_g_base = SUPPLY_CONFIG.rebuildEfficiencyUnlockSold;
  assert.equal(getRebuildCost(state, 'food_g_base'), 1);

  // techCraft のみでも軽減されること
  state.sold.food_r2_base = 0;
  state.tpLv.techCraft = 10;
  assert.equal(getRebuildCost(state, 'food_r2_base'), 2);
  state.tpLv.techCraft = 20;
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
  state.tpLv.techCraft = 10;
  assert.equal(getNextRebuildCostReductionBySold(state, 'food_g_base'), null);

  state.tpLv.techCraft = 0;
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

  // すでに下限1個（難度1 + techCraft=10）のとき、100/300個到達で素材減少通知を出さない
  const clampedState = createDefaultState();
  clampedState.tpLv.techCraft = 10;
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

test('リビルド熟練ボーナス: 累計リビルド5回ごとに自動で+1 TP獲得（失敗・変異含む＆まとめ買い対応）', () => {
  const state = createDefaultState();
  state.sold.food_r1_base = SUPPLY_CONFIG.rebuildUnlockSold;
  state.en = 500;
  state.tp = 5;
  state.totalRebuilds = 8;
  state.inv.food_r1_base = 100;

  assert.equal(REBUILD_CONFIG.tpRewardEveryRebuilds, 5);
  assert.equal(REBUILD_CONFIG.tpRewardAmount, 1);

  const r9 = rebuildItem(state, 'food_r1_base', 1, false, createSequenceRng([0.0]));
  assert.equal(r9.ok, true);
  assert.equal(state.totalRebuilds, 9);
  assert.equal(state.tp, 5);
  assert.doesNotMatch(r9.toast ?? '', /TP \+/);

  const r10 = rebuildItem(state, 'food_r1_base', 1, false, createSequenceRng([0.99]));
  assert.equal(r10.ok, true);
  assert.equal(r10.failCount, 1);
  assert.equal(state.totalRebuilds, 10);
  assert.equal(state.tp, 6);
  assert.match(r10.toast ?? '', /TP \+1/);
  assert.ok(
    state.log.some((entry) => entry.t.includes('リビルド熟練ボーナス: TP +1（累計リビルド 10回'))
  );

  const rBatch1 = rebuildItem(state, 'food_r1_base', 15, false, () => 0.0);
  assert.equal(rBatch1.ok, true);
  assert.equal(state.totalRebuilds, 25);
  assert.equal(state.tp, 9);
  assert.match(rBatch1.toast ?? '', /TP \+3/);

  const rBatch2 = rebuildItem(state, 'food_r1_base', 16, false, () => 0.0);
  assert.equal(rBatch2.ok, true);
  assert.equal(state.totalRebuilds, 41);
  assert.equal(state.tp, 12);
  assert.match(rBatch2.toast ?? '', /TP \+3/);
});

// ===========================================================================
// 4. 「使う」4アクション＆TP恒久強化（1アイテム最大1役割・正値整合性・代表挙動・コールアウト）
// ===========================================================================
test('「使う」効果のマスター整合性: 全アイテム最大1役割・各効果の正値整合性', () => {
  const state = createDefaultState();
  const usableItems = ITEMS.filter((item) => item.useEffect !== null);
  assert.ok(usableItems.length > 0);

  for (const item of ITEMS) {
    const actions = getItemUseActions(state, item.id);
    assert.ok(actions.length <= 1, `${item.id} must have at most 1 use action`);
    assert.deepEqual(actions, item.useEffect ? [item.useEffect.kind] : []);

    const effect = item.useEffect;
    if (!effect) continue;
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
          effect.maxBuzz === true || (effect.buzzAmount ?? 0) > 0,
          `${item.id} boost_buzz must add positive bustle or maxBuzz`
        );
        break;
      case 'tune_success':
        assert.ok(
          effect.guaranteeSuccess === true ||
            (effect.enCostMultiplier !== undefined &&
              effect.enCostMultiplier > 0 &&
              effect.enCostMultiplier < 1) ||
            (effect.successBonus ?? 0) > 0,
          `${item.id} tune_success must provide a positive bonus, discount, or guarantee`
        );
        break;
      case 'analyze_tp':
        assert.ok(getItemAnalyzeTp(item.id) > 0, `${item.id} analyze_tp must grant positive TP`);
        break;
    }
  }
});

test('「使う」4アクション代表挙動＆TP恒久強化・shouldShowTpUpgradeCallout', () => {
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

  // 2) boost_buzz: 代表品で複数回加算・maxBuzz・非対象拒否
  assert.equal(getItem('food_f3_mut')?.useEffect, null);
  assert.equal(getItem('food_f2_vintage_final')?.useEffect, null);
  state.inv.food_r1_base = 2;
  state.inv.food_r1_mid = 2;
  state.inv.food_r1_final = 3;
  state.bustle = 20;
  assert.equal(useItem(state, 'food_r1_base', 'boost_buzz').ok, false);
  assert.equal(useItem(state, 'food_r1_mid', 'boost_buzz').ok, false);
  assert.equal(useItem(state, 'food_r1_final', 'boost_buzz').ok, true);
  assert.ok(state.bustle > 20);
  assert.equal(useItem(state, 'food_r1_final', 'boost_buzz').ok, true);
  assert.equal(state.bustle, BUSTLE_CONFIG.bustleMax);

  state.bustle = 0;
  state.boomDaysLeft = 0;
  state.inv.food_e2_mut = 1;
  assert.equal(useItem(state, 'food_e2_mut', 'boost_buzz').ok, true);
  assert.equal(state.bustle, BUSTLE_CONFIG.bustleMax);

  // 3) tune_success: 上書き・消費EN50%・当日成功率100%
  state.inv.med_r1_base = 1;
  state.inv.med_r1_mid = 1;
  state.inv.med_r1_final = 1;
  state.inv.med_e1_mut_b = 1;
  state.inv.med_e2_mut_b = 1;
  assert.equal(useItem(state, 'med_r1_base', 'tune_success').ok, false);
  assert.equal(useItem(state, 'med_r1_mid', 'tune_success').ok, false);
  assert.equal(useItem(state, 'med_r1_final', 'tune_success').ok, true);
  assert.ok((state.dayMedBuff?.successBonus ?? 0) > 0);

  const medE1MutRes = useItem(state, 'med_e1_mut_b', 'tune_success');
  assert.equal(medE1MutRes.ok, true);
  assert.equal(state.dayMedBuff?.successBonus, 20);
  assert.equal(state.dayMedBuff?.enCostMultiplier, 0.5);
  assert.match(medE1MutRes.toast ?? '', /成功率 \+20%・消費EN 50%/);
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 15);

  assert.equal(useItem(state, 'med_e2_mut_b', 'tune_success').ok, true);
  assert.equal(state.dayMedBuff?.guaranteeSuccess, true);
  assert.equal(getRebuildSuccessRate(state, 'med_r2_mid'), 100);

  // 4) analyze_tp: 通常・特化倍率・無制限使用・非対象拒否
  const armFinal = getItem('arm_r1_final')!;
  const armP2Final = getItem('arm_p2_final')!;
  const armF2Mut = getItem('arm_f2_mut')!;
  assert.equal(
    getItemAnalyzeTp(armFinal.id),
    Math.max(1, Math.round(armFinal.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor))
  );
  assert.ok(getItemAnalyzeTp(armP2Final.id) > Math.round(armP2Final.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor));
  assert.ok(getItemAnalyzeTp(armF2Mut.id) > Math.round(armF2Mut.sellPrice / ANALYZE_TP_CONFIG.sellPriceDivisor));
  assert.deepEqual(getItemUseActions(state, armFinal.id), ['analyze_tp']);
  assert.deepEqual(getItemUseActions(state, 'arm_r1_base'), []);
  assert.deepEqual(getItemUseActions(state, 'food_r1_mut'), []);

  state.inv[armFinal.id] = 3;
  state.tp = 0;
  for (let i = 0; i < 3; i += 1) {
    assert.equal(useItem(state, armFinal.id, 'analyze_tp').ok, true);
  }
  assert.equal(state.tp, getItemAnalyzeTp(armFinal.id) * 3);

  // 5) upgradeTpStat のコスト計算・効果・上限・コールアウト判定
  for (const def of TP_UPGRADES) {
    assert.equal(getTpUpgradeCost(def.id, 0), def.baseCost);
    assert.equal(getTpUpgradeCost(def.id, 3), def.baseCost + 3 * def.costStep);
  }

  const tpCalloutState = createDefaultState();
  // 初期Lv0で未MAX最大コストは techMutation (30) -> 30 * 5 = 150
  tpCalloutState.tp = 149;
  assert.equal(shouldShowTpUpgradeCallout(tpCalloutState), false);
  tpCalloutState.tp = 150;
  assert.equal(shouldShowTpUpgradeCallout(tpCalloutState), true);

  tpCalloutState.tpLv.techMutation = TP_UPGRADES.find((u) => u.id === 'techMutation')!.maxLevel;
  tpCalloutState.tp = 99;
  assert.equal(shouldShowTpUpgradeCallout(tpCalloutState), false);
  tpCalloutState.tp = 100;
  assert.equal(shouldShowTpUpgradeCallout(tpCalloutState), true);

  state.tp = 100000;
  state.en = 50;
  assert.equal(upgradeTpStat(state, 'techEnergy').ok, true);
  assert.equal(state.tpLv.techEnergy, 1);
  assert.equal(getDailyEnergyMax(state), 110);
  assert.equal(state.en, 60);

  const mutDef = getTpUpgrade('techMutation')!;
  state.tpLv.techMutation = mutDef.maxLevel;
  assert.equal(upgradeTpStat(state, 'techMutation').ok, false);

  for (const upg of TP_UPGRADES) {
    tpCalloutState.tpLv[upg.id] = upg.maxLevel;
  }
  tpCalloutState.tp = 99999;
  assert.equal(shouldShowTpUpgradeCallout(tpCalloutState), false);
});

test('「使う」効果の逆転修正と中終盤帯域別スケーリング（g/early/mid/late・併用効果）', () => {
  // 1) 給電 (charge_en): g系 mid(50) < final(150) < mut(220), 終盤 final = 300
  assert.deepEqual(getItem('gad_g_mid')?.useEffect, { kind: 'charge_en', enAmount: 50 });
  assert.deepEqual(getItem('gad_g_final')?.useEffect, { kind: 'charge_en', enAmount: 150 });
  assert.deepEqual(getItem('gad_g_mut')?.useEffect, { kind: 'charge_en', enAmount: 220 });
  assert.deepEqual(getItem('gad_r2_final')?.useEffect, { kind: 'charge_en', enAmount: 300 });
  assert.deepEqual(getItem('gad_e2_final')?.useEffect, { kind: 'charge_en', enAmount: 300 });
  assert.deepEqual(getItem('gad_f3_final')?.useEffect, { kind: 'charge_en', enAmount: 300 });

  // 2) 振る舞い (boost_buzz): early(40) < mid(65) < food_e1_mut(70) < late(100: 即ブーム)
  assert.deepEqual(getItem('food_r1_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 40 });
  assert.deepEqual(getItem('food_f1_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 40 });
  assert.deepEqual(getItem('food_p1_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 40 });
  assert.deepEqual(getItem('food_g_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 65 });
  assert.deepEqual(getItem('food_d1_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 65 });
  assert.deepEqual(getItem('food_e1_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 65 });
  assert.deepEqual(getItem('food_d2_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 65 });
  assert.deepEqual(getItem('food_f2_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 65 });
  assert.deepEqual(getItem('food_r2_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 100 });
  assert.deepEqual(getItem('food_e2_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 100 });
  assert.deepEqual(getItem('food_f3_final')?.useEffect, { kind: 'boost_buzz', buzzAmount: 100 });

  // 3) 調合 (tune_success): f1 final(25) < mut(35), mid(35) < d2_mut(40), late(45 + EN 85%), med_e1_mut_b(20 + EN 50%)
  assert.deepEqual(getItem('med_r1_final')?.useEffect, { kind: 'tune_success', successBonus: 25 });
  assert.deepEqual(getItem('med_f1_final')?.useEffect, { kind: 'tune_success', successBonus: 25 });
  assert.deepEqual(getItem('med_f1_mut')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_g_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_d1_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_e1_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_d2_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_f2_final')?.useEffect, { kind: 'tune_success', successBonus: 35 });
  assert.deepEqual(getItem('med_r2_final')?.useEffect, {
    kind: 'tune_success',
    successBonus: 45,
    enCostMultiplier: 0.85,
  });
  assert.deepEqual(getItem('med_e2_final')?.useEffect, {
    kind: 'tune_success',
    successBonus: 45,
    enCostMultiplier: 0.85,
  });
  assert.deepEqual(getItem('med_f3_final')?.useEffect, {
    kind: 'tune_success',
    successBonus: 45,
    enCostMultiplier: 0.85,
  });
  assert.deepEqual(getItem('med_e1_mut_b')?.useEffect, {
    kind: 'tune_success',
    successBonus: 20,
    enCostMultiplier: 0.5,
  });

  // useItem 実挙動: late food 即ブーム, late med +45%&消費EN85%, med_e1_mut_b +20%&消費EN50%, gad_g_mut +220EN
  const state = createDefaultState();
  state.lv.reactor = 4; // maxEn 400
  state.en = 0;
  state.inv.gad_g_mut = 1;
  assert.equal(useItem(state, 'gad_g_mut', 'charge_en').ok, true);
  assert.equal(state.en, 220);

  state.bustle = 0;
  state.boomDaysLeft = 0;
  state.inv.food_r2_final = 1;
  assert.equal(useItem(state, 'food_r2_final', 'boost_buzz', false, () => 0.0).ok, true);
  assert.equal(state.bustle, BUSTLE_CONFIG.bustleMax);
  assert.ok(state.boomDaysLeft >= BUSTLE_CONFIG.bustleBoomDurationDays[0]);

  state.inv.med_r2_final = 1;
  const lateMedRes = useItem(state, 'med_r2_final', 'tune_success');
  assert.equal(lateMedRes.ok, true);
  assert.match(lateMedRes.toast ?? '', /成功率 \+45%・消費EN 85%/);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 100);
  assert.equal(getRebuildEnergyCost(state, 'food_r2_mid'), 26); // ceil(30 * 0.85) = 26

  state.inv.med_e1_mut_b = 1;
  const e1MutRes = useItem(state, 'med_e1_mut_b', 'tune_success');
  assert.equal(e1MutRes.ok, true);
  assert.match(e1MutRes.toast ?? '', /成功率 \+20%・消費EN 50%/);
  assert.equal(getRebuildSuccessRate(state, 'food_r2_mid'), 75); // 55 + 20
  assert.equal(getRebuildEnergyCost(state, 'food_r2_mid'), 15);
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

