import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BONUS_BANQUET_CONFIG,
  DEBT_CONFIG,
  FACILITY_COSTS,
  GATE_CONFIG,
  GATE_MAX_STAGE,
  GATE_STAGES,
  SALVAGE_CONFIG,
  SCAVENGE_CONFIG,
} from '../src/config/balance.ts';
import { FACILITIES, ITEMS, getItem } from '../src/data/registry.ts';
import { buildOwnerGateHintLine, getDebtDroneEarlyClearLine } from '../src/data/stories.ts';
import {
  completeDebtRepayment,
  deliverBonusBanquetItem,
  deliverGateRepairPart,
  payBonusBanquet,
  payGateRepairCredits,
  repairGateStage,
  repayDebt,
  upgradeFacility,
} from '../src/engine/actions.ts';
import { grantItemWithDestination } from '../src/engine/inventory.ts';
import { tryMorningAutoScavenge } from '../src/engine/recycling.ts';
import {
  canBuyFromMarket,
  getAutoShelfProtectReasons,
  getBaseCustomerCount,
  getBonusBanquetProgress,
  getCurrentPrice,
  getDailyEnergyMax,
  getDebtDeadlineStatus,
  getEarlyRepayBonusTp,
  getEffectiveBuyPrice,
  getGatePartialPayStep,
  getGatePartRequirementStatus,
  getGateRepairProgress,
  getMarketDailyStock,
  getMatchingItemIdsForGatePart,
  getMaxPurchaseQty,
  getMutationProbability,
  getReactorEnergyBonus,
  getRebuildEnergyCost,
  getRebuildSuccessBreakdown,
  getRootBaseItemForGatePart,
  getSalvageMaxSlots,
  getTraderCycleDays,
  getUndiscoveredGatePartSourceHintEntries,
  hasBonusBanquetPriceBuff,
  isAutoProducerUnlocked,
  isBonusBanquetCleared,
  isFacilityLevelUnlocked,
  isProtectedFromAutoShelf,
} from '../src/engine/selectors.ts';
import { createRuntimeState, finishBusinessDay, processCustomer } from '../src/engine/simulation.ts';
import { createDefaultState, normalizeState } from '../src/engine/state.ts';
import { collectPendingPostDayStories, hasSeenStory } from '../src/engine/stories.ts';

// ===========================================================================
// 1. 借金返済＆期日/延滞/早期完済ボーナス
// ===========================================================================
test('借金返済期日: normalizeStateのdebt関連フィールド正規化', () => {
  const validCleared = normalizeState({
    debt: 0,
    debtCleared: true,
    debtDueDay: 30,
    debtRepaidOnDay: 18,
    debtEarlyBonusClaimed: true,
  });
  assert.equal(validCleared.debtDueDay, 30);
  assert.equal(validCleared.debtRepaidOnDay, 18);
  assert.equal(validCleared.debtEarlyBonusClaimed, true);

  const invalidFields = normalizeState({
    debt: 5000,
    debtCleared: false,
    debtDueDay: -3,
    debtRepaidOnDay: 12,
    debtEarlyBonusClaimed: 0,
  });
  assert.equal(invalidFields.debtDueDay, DEBT_CONFIG.dueDay);
  assert.equal(invalidFields.debtRepaidOnDay, null);
  assert.equal(invalidFields.debtEarlyBonusClaimed, false);

  const nonIntFields = normalizeState({
    debt: 0,
    debtCleared: true,
    debtDueDay: 25.5,
    debtRepaidOnDay: 0,
  });
  assert.equal(nonIntFields.debtDueDay, DEBT_CONFIG.dueDay);
  assert.equal(nonIntFields.debtRepaidOnDay, null);
});

test('借金返済: 分割返済・早期完済ボーナス(残日数ティア別/二重付与防止)・期日超過完済', () => {
  const splitState = createDefaultState();
  splitState.cr = 100000;
  assert.equal(repayDebt(splitState, false).ok, true);
  assert.equal(splitState.debt, DEBT_CONFIG.total - 1000);
  assert.equal(splitState.debtCleared, false);

  const clearRes = repayDebt(splitState, true);
  assert.equal(clearRes.ok, true);
  assert.equal(splitState.debt, 0);
  assert.equal(splitState.debtCleared, true);
  assert.equal(hasSeenStory(splitState, 'debt_cleared'), true);
  assert.equal(clearRes.modal?.story?.id, 'debt_cleared');

  // 残日数ティア別ボーナスTP
  assert.equal(getEarlyRepayBonusTp(10, 30), 50);
  assert.equal(getEarlyRepayBonusTp(20, 30), 50);
  assert.equal(getEarlyRepayBonusTp(21, 30), 45);
  assert.equal(getEarlyRepayBonusTp(22, 30), 45);
  assert.equal(getEarlyRepayBonusTp(23, 30), 40);
  assert.equal(getEarlyRepayBonusTp(24, 30), 40);
  assert.equal(getEarlyRepayBonusTp(25, 30), 35);
  assert.equal(getEarlyRepayBonusTp(26, 30), 35);
  assert.equal(getEarlyRepayBonusTp(27, 30), 30);
  assert.equal(getEarlyRepayBonusTp(28, 30), 30);
  assert.equal(getEarlyRepayBonusTp(29, 30), 25);
  assert.equal(getEarlyRepayBonusTp(30, 30), 20);
  assert.equal(getEarlyRepayBonusTp(31, 30), 0);

  const day20State = createDefaultState();
  day20State.day = 20;
  day20State.cr = 10000;
  const day20Res = repayDebt(day20State, true);
  assert.equal(day20Res.ok, true);
  assert.equal(day20State.dayWorkshopTp, 50);
  assert.equal(day20State.workshopLevel, 0);
  assert.equal(day20Res.modal?.dialogue?.text, getDebtDroneEarlyClearLine(50));
  assert.ok(day20Res.modal?.lines?.[0]?.includes('工房EXP +50'));
  assert.ok(day20Res.modal?.lines?.[0]?.includes('営業終了時に工房レベルへ集計'));

  // Day 30 期日当日完済 & 二重付与防止
  const onTimeState = createDefaultState();
  onTimeState.day = 30;
  onTimeState.cr = 30000;
  onTimeState.dayWorkshopTp = 10;
  assert.equal(getDebtDeadlineStatus(onTimeState).isOverdue, false);
  assert.equal(getDebtDeadlineStatus(onTimeState).daysRemaining, 0);

  const onTimeRes = repayDebt(onTimeState, true);
  assert.equal(onTimeRes.ok, true);
  assert.equal(onTimeState.debtRepaidOnDay, 30);
  assert.equal(onTimeState.debtEarlyBonusClaimed, true);
  assert.equal(onTimeState.dayWorkshopTp, 30);
  assert.equal(onTimeState.workshopLevel, 0);
  assert.equal(onTimeRes.modal?.dialogue?.speaker, 'debtDrone');
  assert.equal(onTimeRes.modal?.dialogue?.text, getDebtDroneEarlyClearLine(20));

  const secondCall = completeDebtRepayment(onTimeState, 30);
  assert.equal(secondCall.earlyBonusGranted, false);
  assert.equal(secondCall.bonusTp, 0);
  assert.equal(onTimeState.dayWorkshopTp, 30);

  // Day 31 期日超過後完済（ボーナスなし）
  const overdueState = createDefaultState();
  overdueState.day = 31;
  overdueState.cr = 30000;
  overdueState.dayWorkshopTp = 10;
  assert.equal(getDebtDeadlineStatus(overdueState).isOverdue, true);

  const overdueRes = repayDebt(overdueState, true);
  assert.equal(overdueRes.ok, true);
  assert.equal(overdueState.debtRepaidOnDay, 31);
  assert.equal(overdueState.debtEarlyBonusClaimed, false);
  assert.equal(overdueState.dayWorkshopTp, 10);
  assert.equal(overdueRes.modal?.dialogue, undefined);
  assert.equal(
    overdueRes.modal?.lines?.some((line) => line.includes('早期完済ボーナス')),
    false
  );

  // 借金モードのコールアウト判定: 分割返済可能(Day4以降・余裕CRあり・未完済・期日内)は null
  const partialEligibleState = createDefaultState();
  partialEligibleState.day = 4;
  partialEligibleState.cr = DEBT_CONFIG.partialRepayStep + 2000;
  const partialEligibleProgress = getGateRepairProgress(partialEligibleState);
  assert.equal(partialEligibleProgress.mode, 'debt');
  assert.equal(partialEligibleProgress.ready, true);
  assert.equal(partialEligibleProgress.callout, null);
  assert.equal(partialEligibleProgress.calloutTone, null);

  // 完済可能時・期日超過時のコールアウトは維持
  const fullRepayReadyState = createDefaultState();
  fullRepayReadyState.day = 4;
  fullRepayReadyState.cr = DEBT_CONFIG.total;
  const fullRepayProgress = getGateRepairProgress(fullRepayReadyState);
  assert.equal(fullRepayProgress.callout, '完済可能!');
  assert.equal(fullRepayProgress.calloutTone, 'default');

  const overdueCalloutState = createDefaultState();
  overdueCalloutState.day = DEBT_CONFIG.dueDay + 1;
  overdueCalloutState.cr = DEBT_CONFIG.partialRepayStep + 2000;
  const overdueCalloutProgress = getGateRepairProgress(overdueCalloutState);
  assert.equal(overdueCalloutProgress.callout, '期日超過中');
  assert.equal(overdueCalloutProgress.calloutTone, 'default');
});

test('借金延滞ペナルティ: Day 30は発生せず、Day 31以降は5%切り上げ自動天引き＋日利1%(上限100CR)', () => {
  const day30State = createDefaultState();
  day30State.day = 30;
  day30State.cr = 5000;
  day30State.dayRev = 2000;
  const day30Summary = finishBusinessDay(day30State, createRuntimeState(), () => 0.5);
  assert.equal(day30Summary.overdueDebtDeducted, undefined);
  assert.equal(day30Summary.overdueDebtInterest, undefined);
  assert.equal(day30State.debt, 10000);

  // 売上 250 CR -> 5%=12.5 -> 20 CR 天引き、残債 4980 の1%=49.8 -> 50 CR 利息
  const roundUpState = createDefaultState();
  roundUpState.day = 31;
  roundUpState.cr = 3000;
  roundUpState.debt = 5000;
  roundUpState.dayRev = 250;
  const roundUpSummary = finishBusinessDay(roundUpState, createRuntimeState(), () => 0.5);
  assert.equal(roundUpSummary.overdueDebtDeducted, 20);
  assert.equal(roundUpSummary.overdueDebtInterest, 50);
  assert.equal(roundUpSummary.overdueDebtRemaining, 5030);
  assert.equal(roundUpState.cr, 2980);
  assert.equal(roundUpState.debt, 5030);

  // 10の倍数 200 CR -> 10 CR 天引き
  const exactUnitState = createDefaultState();
  exactUnitState.day = 31;
  exactUnitState.cr = 3000;
  exactUnitState.debt = 5000;
  exactUnitState.dayRev = 200;
  const exactSummary = finishBusinessDay(exactUnitState, createRuntimeState(), () => 0.5);
  assert.equal(exactSummary.overdueDebtDeducted, 10);
  assert.equal(exactSummary.overdueDebtInterest, 50);
  assert.equal(exactUnitState.cr, 2990);
  assert.equal(exactUnitState.debt, 5040);

  // cr 不足でもマイナスにならず残債へ利息加算
  const lowCrState = createDefaultState();
  lowCrState.day = 31;
  lowCrState.cr = 40;
  lowCrState.debt = 5000;
  lowCrState.dayRev = 2000;
  const lowCrSummary = finishBusinessDay(lowCrState, createRuntimeState(), () => 0.5);
  assert.equal(lowCrSummary.overdueDebtDeducted, 40);
  assert.equal(lowCrSummary.overdueDebtInterest, 50);
  assert.equal(lowCrState.cr, 0);
  assert.equal(lowCrState.debt, 5010);

  // 売上 0 CR でも利息加算＆日次上限 100 CR クランプ
  const zeroRevState = createDefaultState();
  zeroRevState.day = 31;
  zeroRevState.cr = 500;
  zeroRevState.debt = 15000;
  zeroRevState.dayRev = 0;
  const zeroRevSummary = finishBusinessDay(zeroRevState, createRuntimeState(), () => 0.5);
  assert.equal(zeroRevSummary.overdueDebtDeducted, undefined);
  assert.equal(zeroRevSummary.overdueDebtInterest, 100);
  assert.equal(zeroRevState.debt, 15100);

  // 自動天引きで完済した場合（利息・早期ボーナスなし）
  const clearByOverdue = createDefaultState();
  clearByOverdue.day = 32;
  clearByOverdue.cr = 5000;
  clearByOverdue.debt = 80;
  clearByOverdue.dayWorkshopTp = 15;
  clearByOverdue.dayRev = 2000;
  const clearSummary = finishBusinessDay(clearByOverdue, createRuntimeState(), () => 0.5);
  assert.equal(clearSummary.overdueDebtDeducted, 80);
  assert.equal(clearSummary.overdueDebtInterest, undefined);
  assert.equal(clearSummary.overdueDebtCleared, true);
  assert.equal(clearByOverdue.debt, 0);
  assert.equal(clearByOverdue.debtCleared, true);
  assert.equal(clearByOverdue.debtEarlyBonusClaimed, false);
  assert.equal(clearByOverdue.dayWorkshopTp, 0);
  assert.equal(clearSummary.workshopGrowth?.tpGained, 15);
  assert.equal(clearByOverdue.workshopExp, 15);
  assert.equal(hasSeenStory(clearByOverdue, 'debt_cleared'), true);
});

// ===========================================================================
// 2. ゲート6段階修復＆分割納品/先払い/差分修復/コールアウト/正規化
// ===========================================================================
test('星間ゲート6段階修復: Stage1..6パーツ判定消費・特典・Stage5新報酬・Stage6クリア記録', () => {
  const state = createDefaultState();
  state.cr = 100000000;
  repayDebt(state, true);

  // Stage 1
  assert.equal(getGateRepairProgress(state).ready, false);
  for (const id of ['food_r1_mid', 'gad_r1_mid']) {
    grantItemWithDestination(state, id, 5);
  }
  assert.equal(getGateRepairProgress(state).ready, true);
  const s1Res = repairGateStage(state);
  assert.equal(s1Res.ok, true);
  assert.equal(s1Res.modal?.celebration, 'gate');
  assert.equal(state.gateStage, 1);
  assert.equal('food_r1_mid' in state.inv, false);
  assert.equal('gad_r1_mid' in state.inv, false);
  assert.equal(hasSeenStory(state, 'gate_stage_1'), true);
  assert.ok(getBaseCustomerCount(state) > 12);

  // Stage 2（倉庫と棚両方から消費）
  state.inv.food_f1_mid = 3;
  state.shelf[0] = { id: 'food_f1_mid', q: 2 };
  state.inv.arm_f1_mid = 5;
  const s2Res = repairGateStage(state);
  assert.equal(s2Res.ok, true);
  assert.equal(s2Res.modal?.celebration, 'gate');
  assert.equal(state.gateStage, 2);
  assert.equal('food_f1_mid' in state.inv, false);
  assert.equal('arm_f1_mid' in state.inv, false);
  assert.equal(state.shelf[0].q, 0);
  assert.equal(getMaxPurchaseQty(state), 3);
  state.lv.mkt = 5;
  assert.equal(getMaxPurchaseQty(state), 8);
  state.lv.mkt = 0;

  // Stage 3（カテゴリ指定: 所持のみでは ready にならず、選んで納品完了で修復可能）
  for (const id of ['gad_d2_final', 'med_d1_final']) {
    state.inv[id] = 10;
  }
  assert.equal(getGatePartRequirementStatus(state, 3).every((p) => p.fulfilled), false);
  assert.equal(getGateRepairProgress(state).ready, false);
  assert.equal(deliverGateRepairPart(state, 0, false, { itemId: 'gad_d2_final' }).ok, true);
  assert.equal(deliverGateRepairPart(state, 1, false, { itemId: 'med_d1_final' }).ok, true);
  assert.equal(getGatePartRequirementStatus(state, 3).every((p) => p.fulfilled), true);
  const s3Res = repairGateStage(state);
  assert.equal(s3Res.ok, true);
  assert.equal(s3Res.modal?.celebration, 'gate');
  assert.equal(state.gateStage, 3);
  assert.equal(isAutoProducerUnlocked(state, 'debris'), true);

  // Stage 4（カテゴリ指定: 異なる完成品を組み合わせて20個納品可能）
  for (const id of ['med_r2_final', 'arm_r2_final']) {
    state.inv[id] = 10;
  }
  assert.equal(getGatePartRequirementStatus(state, 4).every((p) => p.fulfilled), false);
  assert.equal(deliverGateRepairPart(state, 0, false, { itemId: 'med_r2_final' }).ok, true);
  assert.equal(deliverGateRepairPart(state, 0, false, { itemId: 'arm_r2_final' }).ok, true);
  assert.equal(getGatePartRequirementStatus(state, 4).every((p) => p.fulfilled), true);
  const s4Res = repairGateStage(state);
  assert.equal(s4Res.ok, true);
  assert.equal(s4Res.modal?.celebration, 'gate');
  assert.equal(state.gateStage, 4);
  assert.equal(getTraderCycleDays(state), 5);
  const stage4Customers = getBaseCustomerCount(state);
  assert.equal(getSalvageMaxSlots(state), 1);

  // Stage 5（5/6: 探査機同時派遣枠+1・来客数アップ・市場在庫70・まだend===false）
  state.inv.food_f3_mut = 1;
  state.inv.med_f3_mut = 1;
  const s5Res = repairGateStage(state);
  assert.equal(s5Res.ok, true);
  assert.equal(s5Res.modal?.celebration, 'gate');
  assert.equal(state.gateStage, 5);
  assert.equal(state.end, false);
  assert.equal(hasSeenStory(state, 'gate_stage_5'), true);
  assert.equal(getMarketDailyStock(state), 70);
  assert.ok(getBaseCustomerCount(state) > stage4Customers);
  assert.equal(getSalvageMaxSlots(state), 2);
  state.lv.probe = 2;
  assert.equal(getSalvageMaxSlots(state), 4);
  state.lv.probe = 0;

  // Stage 6（6/6: 星間ゲート再起動・市場在庫75・end===true）
  state.day = 42;
  state.inv.gad_f3_mut = 1;
  state.inv.arm_f3_mut = 1;
  const s6Res = repairGateStage(state);
  assert.equal(s6Res.ok, true);
  assert.equal(s6Res.modal?.celebration, 'ending');
  assert.equal(state.gateStage, GATE_MAX_STAGE);
  assert.equal(state.end, true);
  assert.equal(state.clearDay, 42);
  assert.equal(hasSeenStory(state, 'gate_stage_6'), true);
  assert.equal(getMarketDailyStock(state), 75);
  assert.equal(getGateRepairProgress(state).mode, 'complete');
  assert.ok(s6Res.modal?.title.includes('星間ゲート再起動'));
});

test('ゲート修復分割納品＆分割先払い＆差分修復＆コールアウト判定', () => {
  assert.equal(GATE_CONFIG.partialPayRatio, 0.1);
  assert.equal(getGatePartialPayStep(30000), 3000);
  assert.equal(getGatePartialPayStep(150000), 15000);

  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.cr = 0;

  // コールアウト: 何もなければ null -> 納品可能パーツ1個で「納品可能」(subtle) -> 全達成で「修復可能!」(default)
  const noneProgress = getGateRepairProgress(state);
  assert.equal(noneProgress.callout, null);
  assert.equal(noneProgress.calloutTone, null);

  state.inv.gad_r1_mid = 1;
  const deliverableProgress = getGateRepairProgress(state);
  assert.equal(deliverableProgress.ready, false);
  assert.equal(deliverableProgress.callout, '納品可能');
  assert.equal(deliverableProgress.calloutTone, 'subtle');
  delete state.inv.gad_r1_mid;

  // 営業中ガード・資金不足・在庫なし
  assert.equal(payGateRepairCredits(state, true, true).ok, false);
  assert.equal(deliverGateRepairPart(state, 0, true).ok, false);
  state.cr = 1000;
  assert.equal(payGateRepairCredits(state, false).ok, false);
  assert.equal(deliverGateRepairPart(state, 0).ok, false);

  // 部分納品（倉庫優先消費）＆完了納品後の余剰保持＆重複/不正index拒否
  state.inv.food_r1_mid = 2;
  state.shelf[0] = { id: 'food_r1_mid', q: 1 };
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  assert.equal(state.gateRepair.partsDelivered[0], 3);
  assert.equal('food_r1_mid' in state.inv, false);
  assert.equal(state.shelf[0].q, 0);

  const partialStatus = getGatePartRequirementStatus(state, 1)[0];
  assert.equal(partialStatus.delivered, 3);
  assert.equal(partialStatus.remaining, 2);
  assert.equal(partialStatus.fulfilled, false);

  state.inv.food_r1_mid = 4;
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  assert.equal(state.gateRepair.partsDelivered[0], 5);
  assert.equal(state.inv.food_r1_mid, 2);
  assert.equal(getGatePartRequirementStatus(state, 1)[0].deliveredComplete, true);

  assert.equal(deliverGateRepairPart(state, 0).ok, false);
  assert.equal(deliverGateRepairPart(state, -1).ok, false);
  assert.equal(deliverGateRepairPart(state, 99).ok, false);

  // 費用の分割先払い（10%単位・任意額・残額全払・二重払い防止）
  state.cr = 50000;
  assert.equal(payGateRepairCredits(state, false).ok, true); // 2,000 CR
  assert.equal(state.cr, 48000);
  assert.equal(state.gateRepair.creditsPaid, 2000);

  assert.equal(payGateRepairCredits(state, 7000).ok, true);
  assert.equal(state.cr, 41000);
  assert.equal(state.gateRepair.creditsPaid, 9000);

  assert.equal(payGateRepairCredits(state, true).ok, true);
  assert.equal(state.cr, 30000);
  assert.equal(state.gateRepair.creditsPaid, GATE_STAGES[0].cost);
  assert.equal(getGateRepairProgress(state).creditsPaid, true);
  assert.equal(payGateRepairCredits(state).ok, false);

  // 全条件達成時「修復可能!」コールアウト＆追加消費なしで修復完了＋リセット
  state.inv.gad_r1_mid = 5;
  assert.equal(deliverGateRepairPart(state, 1).ok, true);
  const readyProgress = getGateRepairProgress(state);
  assert.equal(readyProgress.ready, true);
  assert.equal(readyProgress.callout, '修復可能!');
  assert.equal(readyProgress.calloutTone, 'default');

  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 1);
  assert.equal(state.cr, 30000);
  assert.equal(state.inv.food_r1_mid, 2);
  assert.deepEqual(state.gateRepair, { creditsPaid: 0, partsDelivered: [] });

  // 差分修復: 一部納品済＋一部支払済で残り手持ちから差分のみ消費して修復できる
  state.cr = GATE_STAGES[1].cost;
  assert.equal(payGateRepairCredits(state, false).ok, true); // 3,500支払 -> 残31,500
  state.inv.food_f1_mid = 2;
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  state.inv.food_f1_mid = 4; // 残3必要 -> 1残る
  state.inv.arm_f1_mid = 6; // 残5必要 -> 1残る
  assert.equal(getGateRepairProgress(state).ready, true);
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 2);
  assert.equal(state.cr, 0);
  assert.equal(state.inv.food_f1_mid, 1);
  assert.equal(state.inv.arm_f1_mid, 1);
  assert.deepEqual(state.gateRepair, { creditsPaid: 0, partsDelivered: [] });
});

test('ゲート修復分割納品: normalizeStateのgateRepair正規化・クランプ検証', () => {
  const debtState = normalizeState({
    debt: 5000,
    debtCleared: false,
    gateRepair: { creditsPaid: 15000, partsDelivered: [3, 2] },
  });
  assert.deepEqual(debtState.gateRepair, { creditsPaid: 0, partsDelivered: [] });

  const stage5InProgress = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 5,
    end: false,
    gateRepair: { creditsPaid: 100000, partsDelivered: [1, 0] },
  });
  assert.equal(stage5InProgress.gateStage, 5);
  assert.deepEqual(stage5InProgress.gateRepair, { creditsPaid: 100000, partsDelivered: [1, 0] });

  const clearedGateState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 6,
    end: true,
    gateRepair: { creditsPaid: 100000, partsDelivered: [1, 1] },
  });
  assert.deepEqual(clearedGateState.gateRepair, { creditsPaid: 0, partsDelivered: [] });

  const clampedState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
    gateRepair: { creditsPaid: 999999, partsDelivered: [99, -2] },
  });
  assert.deepEqual(clampedState.gateRepair, {
    creditsPaid: GATE_STAGES[0].cost,
    partsDelivered: [5, 0],
  });

  const partialClampedState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
    gateRepair: { creditsPaid: 4500.8, partsDelivered: [2.8, 'bad', Number.NaN] },
  });
  assert.deepEqual(partialClampedState.gateRepair, { creditsPaid: 4500, partsDelivered: [2, 0] });

  const malformedState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
    gateRepair: { creditsPaid: -500, partsDelivered: [1, 0] },
  });
  assert.deepEqual(malformedState.gateRepair, { creditsPaid: 0, partsDelivered: [1, 0] });

  const missingState = normalizeState({
    debt: 0,
    debtCleared: true,
    gateStage: 0,
  });
  assert.deepEqual(missingState.gateRepair, { creditsPaid: 0, partsDelivered: [0, 0] });
});

// ===========================================================================
// 3. ゴミ回収救済
// ===========================================================================
test('ゴミ回収救済: 在庫ゼロかつ所持金が最安仕入れ値×3未満で3個付与され、条件外では発動しない', () => {
  const getMinShopPrice = (state: ReturnType<typeof createDefaultState>): number => {
    let minPrice = Infinity;
    for (const item of ITEMS) {
      if (!canBuyFromMarket(state, item)) continue;
      const price = getEffectiveBuyPrice(state, item.id);
      if (price > 0 && price < minPrice) {
        minPrice = price;
      }
    }
    return minPrice;
  };

  const lowCrState = createDefaultState();
  const minPrice = getMinShopPrice(lowCrState);
  assert.ok(minPrice > 0);
  const threshold = minPrice * SCAVENGE_CONFIG.minShopPriceMultiplier;
  lowCrState.cr = threshold - 1;
  lowCrState.inv = {};
  lowCrState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  lowCrState.overflowDock = {};

  const directNotice = tryMorningAutoScavenge(lowCrState, () => 0);
  assert.ok(directNotice);
  assert.equal(directNotice.itemId, 'food_g_base');
  assert.equal(directNotice.qty, SCAVENGE_CONFIG.grantQty);
  assert.equal(directNotice.destination, 'storage');
  assert.equal(lowCrState.inv.food_g_base, 3);

  const simState = createDefaultState();
  simState.newsDaysLeft = 5;
  simState.cr = threshold - 1;
  simState.inv = {};
  simState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  simState.overflowDock = {};

  const summary = finishBusinessDay(simState, createRuntimeState(), () => 0);
  assert.ok(summary.morningAutoScavenge);
  assert.equal(summary.morningAutoScavenge.itemId, 'food_g_base');
  assert.equal(summary.morningAutoScavenge.qty, 3);
  assert.equal(simState.inv.food_g_base, 3);

  // 閾値以上では発動しない
  const exactState = createDefaultState();
  exactState.newsDaysLeft = 5;
  exactState.cr = threshold;
  exactState.inv = {};
  exactState.shelf.forEach((slot) => {
    slot.id = null;
    slot.q = 0;
  });
  exactState.overflowDock = {};

  assert.equal(tryMorningAutoScavenge(exactState, () => 0), null);
  const exactSummary = finishBusinessDay(exactState, createRuntimeState(), () => 0);
  assert.equal(exactSummary.morningAutoScavenge, undefined);
  assert.equal(Object.keys(exactState.inv).length, 0);

  // 在庫が1個でも残っている場合は発動しない（倉庫・棚・ドック）
  const invStockState = createDefaultState();
  invStockState.cr = 0;
  invStockState.inv = { food_r1_base: 1 };
  assert.equal(tryMorningAutoScavenge(invStockState, () => 0), null);

  const shelfStockState = createDefaultState();
  shelfStockState.cr = 0;
  shelfStockState.inv = {};
  shelfStockState.shelf[0] = { id: 'food_r1_base', q: 1 };
  assert.equal(tryMorningAutoScavenge(shelfStockState, () => 0), null);

  const dockStockState = createDefaultState();
  dockStockState.cr = 0;
  dockStockState.inv = {};
  dockStockState.overflowDock = { food_r1_base: 1 };
  assert.equal(tryMorningAutoScavenge(dockStockState, () => 0), null);
});

// ===========================================================================
// 4. 店主ヒント＆未登録素材ルートヒント（ネタバレ防止維持）
// ===========================================================================
test('店主ヒント: buildOwnerGateHintLineの必須パラメータ含有＆未登録素材ルートヒント非露出', () => {
  // 1) 資金＋パーツ
  const bothLine = buildOwnerGateHintLine(
    {
      gateStage: 0,
      remainingCr: 27000,
      remainingParts: [
        { name: '港の焼きクラッカー', remaining: 3 },
        { name: '再生パワーパック', remaining: 5 },
      ],
    },
    0
  );
  assert.match(bothLine, /27,000 CR/);
  assert.match(bothLine, /港の焼きクラッカー×3/);
  assert.match(bothLine, /再生パワーパック×5/);

  // 2) パーツのみ
  const partsOnlyLine = buildOwnerGateHintLine(
    {
      gateStage: 1,
      remainingCr: 0,
      remainingParts: [{ name: '復刻コンビーフ缶', remaining: 4 }],
    },
    1
  );
  assert.match(partsOnlyLine, /復刻コンビーフ缶×4/);
  assert.doesNotMatch(partsOnlyLine, /CR/);

  // 3) 資金のみ
  const crOnlyLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 500000,
      remainingParts: [{ name: '艦載用サブリアクター', remaining: 0 }],
    },
    0
  );
  assert.match(crOnlyLine, /500,000 CR/);
  assert.doesNotMatch(crOnlyLine, /艦載用サブリアクター×0/);

  // 4) 準備完了
  const readyLine = buildOwnerGateHintLine(
    {
      gateStage: 3,
      remainingCr: 0,
      remainingParts: [],
    },
    0
  );
  assert.ok(readyLine.length > 0);
  assert.doesNotMatch(readyLine, /CR/);

  // 4.5) カテゴリ指定（isCategory: true）時は全シードでリビルド／炉への言及とhintLabel表記が反映される
  const categoryBothLines = [0, 1, 2].map((seed) =>
    buildOwnerGateHintLine(
      {
        gateStage: 2,
        remainingCr: 120000,
        remainingParts: [
          { name: '700 CR級の機器', remaining: 7, isCategory: true },
          { name: '700 CR級の薬品', remaining: 7, isCategory: true },
        ],
      },
      seed
    )
  );
  assert.equal(new Set(categoryBothLines).size, 3);
  for (const line of categoryBothLines) {
    assert.match(line, /120,000 CR/);
    assert.match(line, /700 CR級の機器×7/);
    assert.match(line, /700 CR級の薬品×7/);
    assert.match(line, /(?:リビルド|炉)/);
  }

  const categoryPartsOnlyLines = [0, 1].map((seed) =>
    buildOwnerGateHintLine(
      {
        gateStage: 3,
        remainingCr: 0,
        remainingParts: [{ name: '1,800 CR級の完成品', remaining: 20, isCategory: true }],
      },
      seed
    )
  );
  assert.equal(new Set(categoryPartsOnlyLines).size, 2);
  for (const line of categoryPartsOnlyLines) {
    assert.match(line, /1,800 CR級の完成品×20/);
    assert.match(line, /(?:リビルド|炉)/);
    assert.doesNotMatch(line, /CR[^級]/);
  }

  // 5) Stage 5（跳躍支援システムの確立）& Stage 6 完了（複数パターン + A-9 大宴会未達成時除外）
  const stage5TargetLine = buildOwnerGateHintLine(
    {
      gateStage: 4,
      remainingCr: 400000,
      remainingParts: [{ name: '開拓一番船の黄金保存果', remaining: 1 }],
    },
    0
  );
  assert.match(stage5TargetLine, /跳躍支援システムの確立/);
  const stage6TargetLine = buildOwnerGateHintLine(
    {
      gateStage: 5,
      remainingCr: 600000,
      remainingParts: [{ name: '古代星間ゲート主動力コア', remaining: 1 }],
    },
    0
  );
  assert.match(stage6TargetLine, /星間ゲートの再起動/);

  const stage6Lines = [0, 1, 2].map((seed) => buildOwnerGateHintLine({ gateStage: 6 }, seed));
  for (const line of stage6Lines) {
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /CR/);
  }
  assert.equal(new Set(stage6Lines).size, 3);
  assert.ok(stage6Lines.some((line) => line.includes('やるべき納品はもう残ってねえ')));

  const stage6PendingBanquetLines = Array.from({ length: 10 }, (_, seed) =>
    buildOwnerGateHintLine({ gateStage: 6, bonusBanquetPending: true }, seed)
  );
  for (const line of stage6PendingBanquetLines) {
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /やるべき納品はもう残ってねえ/);
    assert.doesNotMatch(line, /大宴会|星間大宴会|打ち上げ/);
  }
  assert.equal(new Set(stage6PendingBanquetLines).size, 2);

  const stage6UnlockedBanquetLines = Array.from({ length: 10 }, (_, seed) =>
    buildOwnerGateHintLine(
      { gateStage: 6, bonusBanquetPending: true, bonusBanquetUnlocked: true },
      seed
    )
  );
  for (const line of stage6UnlockedBanquetLines) {
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /やるべき納品はもう残ってねえ/);
    assert.match(line, /打ち上げ|大宴会/);
    assert.doesNotMatch(line, /CR/);
  }
  assert.equal(new Set(stage6UnlockedBanquetLines).size, 3);

  // 未登録基礎素材の入手ルート辿り・重複排除・未登録アイテム名非露出
  assert.equal(getRootBaseItemForGatePart('food_r1_mid')?.id, 'food_r1_base');
  assert.equal(getRootBaseItemForGatePart('gad_d2_final')?.id, 'gad_d2_base');
  assert.equal(getRootBaseItemForGatePart('food_f3_mut')?.id, 'food_f3_base');
  assert.equal(getRootBaseItemForGatePart('food_r1_base')?.id, 'food_r1_base');
  assert.equal(getRootBaseItemForGatePart('unknown_item_id'), null);

  const state = createDefaultState();
  const getSourceHints = () => Array.from(new Set(getUndiscoveredGatePartSourceHintEntries(state).map((e) => e.source)));
  assert.deepEqual(getSourceHints(), []);
  assert.deepEqual(getUndiscoveredGatePartSourceHintEntries(state), []);

  // Stage 1: 基礎素材のみ発見しても未発見納品品がある限りヒントは残る
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  assert.deepEqual(getSourceHints(), ['辺境ジャンク屋']);
  state.disc.food_r1_base = 1;
  state.disc.gad_r1_base = 1;
  assert.deepEqual(getSourceHints(), ['辺境ジャンク屋']);
  state.disc.food_r1_mid = 1;
  assert.deepEqual(getSourceHints(), ['辺境ジャンク屋']);
  state.disc.gad_r1_mid = 1;
  assert.deepEqual(getSourceHints(), []);

  // Stage 2: 特定パーツ指定で未発見時にサルベージ入手先ヒントが返り、発見後は消える
  state.gateStage = 1;
  assert.deepEqual(getSourceHints(), ['サルベージ（近宙域）']);
  state.disc.food_f1_mid = 1;
  assert.deepEqual(getSourceHints(), ['サルベージ（近宙域）']);
  state.disc.arm_f1_mid = 1;
  assert.deepEqual(getSourceHints(), []);

  // Stage 3 & 4: カテゴリ指定では未解禁店舗名等のネタバレヒントを返さない
  state.gateStage = 2;
  state.disc.med_d1_base = 1;
  assert.deepEqual(getSourceHints(), []);
  assert.deepEqual(getUndiscoveredGatePartSourceHintEntries(state), []);
  state.gateStage = 3;
  assert.deepEqual(getSourceHints(), []);
  assert.deepEqual(getUndiscoveredGatePartSourceHintEntries(state), []);

  // buildOwnerGateHintLine のヒント結合・部分カバー・全カバーフォーマット検証
  const multiHintLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 120000,
      remainingParts: [
        { name: '艦載用サブリアクター', remaining: 7 },
        { name: '医療用ナノマシン液', remaining: 7 },
      ],
      undiscoveredPartSourceHints: [
        { partName: '艦載用サブリアクター', source: '軌道軍需払い下げデポ' },
        { partName: '医療用ナノマシン液', source: 'バイオ・メディカル商会' },
      ],
    },
    0
  );
  assert.match(multiHintLine, /120,000 CR/);
  assert.match(multiHintLine, /軌道軍需払い下げデポ/);
  assert.match(multiHintLine, /バイオ・メディカル商会/);
  // 未登録アイテム名（ネタバレ）が出ないこと
  assert.doesNotMatch(multiHintLine, /試作ナノ培養液|簡易/);

  const partialCoveredLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 120000,
      remainingParts: [
        { name: '艦載用サブリアクター', remaining: 7 },
        { name: '医療用ナノマシン液', remaining: 7 },
      ],
      undiscoveredPartSourceHints: [
        { partName: '艦載用サブリアクター', source: '軌道軍需払い下げデポ' },
      ],
    },
    0
  );
  assert.ok(
    partialCoveredLine.endsWith('艦載用サブリアクターの素材は軌道軍需払い下げデポで手に入りそうだ。')
  );
  assert.doesNotMatch(partialCoveredLine, /バイオ・メディカル商会/);
  assert.doesNotMatch(partialCoveredLine, /試作ナノ培養液|簡易/);

  const singleHintLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 120000,
      remainingParts: [{ name: '医療用ナノマシン液', remaining: 7 }],
      undiscoveredPartSourceHints: [
        { partName: '医療用ナノマシン液', source: 'バイオ・メディカル商会' },
      ],
    },
    0
  );
  assert.ok(singleHintLine.endsWith('素材はバイオ・メディカル商会で手に入りそうだ。'));
  assert.doesNotMatch(singleHintLine, /軌道軍需払い下げデポ/);
  assert.doesNotMatch(singleHintLine, /試作ナノ培養液|簡易/);

  // Stage 5/6: 変異品発見済みでも深宙域（f3）未解放ならヒントが残る
  state.gateStage = 4;
  state.gateRepair = { creditsPaid: 0, partsDelivered: [] };
  for (const g of ['food', 'med', 'gad', 'arm'] as const) {
    state.disc[`${g}_f3_mut`] = 1;
  }
  assert.deepEqual(getSourceHints(), ['サルベージ（深宙域）']);

  state.gateStage = 5;
  assert.deepEqual(getSourceHints(), ['サルベージ（深宙域）']);

  // 深宙域（f3）も解放済みなら空になる
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[9];
  state.salvageReturnedCounts.f2 = 1;
  assert.deepEqual(getSourceHints(), []);
  state.gateStage = 4;
  assert.deepEqual(getSourceHints(), []);

  // formatSourceHintsSuffix: 一部対象で複数入手先、および未納品パーツ0件時はヒント非表示
  const multiGroupPartialLine = buildOwnerGateHintLine(
    {
      gateStage: 4,
      remainingCr: 0,
      remainingParts: [
        { name: '開拓一番船の黄金保存果', remaining: 1 },
        { name: '星間跳躍・位相保護アンプル', remaining: 1 },
        { name: '古代星間ゲート主動力コア', remaining: 1 },
      ],
      undiscoveredPartSourceHints: [
        { partName: '開拓一番船の黄金保存果', source: 'サルベージ（深宙域）' },
        { partName: '星間跳躍・位相保護アンプル', source: '定期行商（深域便）' },
      ],
    },
    0
  );
  assert.ok(
    multiGroupPartialLine.endsWith(
      '開拓一番船の黄金保存果の素材は「サルベージ（深宙域）」、星間跳躍・位相保護アンプルの素材は「定期行商（深域便）」で手に入りそうだ。'
    )
  );

  const noPendingPartsLine = buildOwnerGateHintLine(
    {
      gateStage: 2,
      remainingCr: 50000,
      remainingParts: [{ name: '艦載用サブリアクター', remaining: 0 }],
      undiscoveredPartSourceHints: [
        { partName: '艦載用サブリアクター', source: '軌道軍需払い下げデポ' },
      ],
    },
    0
  );
  assert.doesNotMatch(noPendingPartsLine, /軌道軍需払い下げデポ/);
});

// ===========================================================================
// 5. 工房リアクター段階EN
// ===========================================================================
test('工房リアクターの段階的EN獲得（+60/+70/+80/+90/+100/+110, 最大610）', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6].map((lv) => getReactorEnergyBonus(lv)),
    [0, 60, 130, 210, 300, 400, 510]
  );

  const state = createDefaultState();
  state.cr = 5000000;
  const expectedMaxByLv = [160, 230, 310, 400, 500, 610];
  const expectedGains = [60, 70, 80, 90, 100, 110];

  for (let i = 0; i < expectedGains.length; i += 1) {
    const prevEn = state.en;
    assert.equal(upgradeFacility(state, 'reactor').ok, true);
    assert.equal(state.lv.reactor, i + 1);
    assert.equal(getDailyEnergyMax(state), expectedMaxByLv[i]);
    assert.equal(state.en, prevEn + expectedGains[i]);
  }
  assert.equal(upgradeFacility(state, 'reactor').ok, false);

  const reactorDesc = FACILITIES.find((f) => f.id === 'reactor')?.description ?? '';
  assert.match(reactorDesc, /EN/);
  assert.match(reactorDesc, /100/);
  assert.match(reactorDesc, /610/);

  assert.deepEqual(FACILITY_COSTS.reactor, [2500, 12000, 48000, 160000, 500000, 1500000]);
  assert.deepEqual(FACILITY_COSTS.scan, [8000, 28000, 95000, 280000, 750000]);
  assert.deepEqual(FACILITY_COSTS.mkt, [5000, 25000, 110000, 400000, 1200000]);
});

// ===========================================================================
// 6. 節目ストーリー発火条件（first_day_end廃止・定期行商初入港・深宙域解禁）
// ===========================================================================
test('collectPendingPostDayStories: first_day_end不発火・first_trader_visit/salvage_deep_unlock初回のみ発火', () => {
  const state = createDefaultState();
  state.day = 2;
  assert.deepEqual(collectPendingPostDayStories(state), []);

  // ビーコン未設置＋行商未入港では発火しない
  state.trader.route = 'e1';
  state.trader.activeRoutes = ['e1'];
  assert.deepEqual(collectPendingPostDayStories(state), []);

  // ビーコン設置＋行商入港で first_trader_visit が初回のみ発火
  state.traderBeacon = true;
  const traderStories = collectPendingPostDayStories(state);
  assert.deepEqual(
    traderStories.map((beat) => beat.id),
    ['first_trader_visit']
  );
  assert.equal(hasSeenStory(state, 'first_trader_visit'), true);
  assert.deepEqual(collectPendingPostDayStories(state), []);

  // 探索Lv10到達＋中宙域1回帰還で salvage_deep_unlock が初回のみ発火
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[9] - 1;
  assert.deepEqual(collectPendingPostDayStories(state), []);
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[9];
  assert.deepEqual(collectPendingPostDayStories(state), []);
  state.salvageReturnedCounts.f2 = 1;
  const salvageStories = collectPendingPostDayStories(state);
  assert.deepEqual(
    salvageStories.map((beat) => beat.id),
    ['salvage_deep_unlock']
  );
  assert.equal(hasSeenStory(state, 'salvage_deep_unlock'), true);
  assert.deepEqual(collectPendingPostDayStories(state), []);
});

test('構造化返却値: repayDebt / payGateRepairCredits / deliverGateRepairPart の進捗メタデータ', () => {
  const state = createDefaultState();
  state.cr = 100000;

  const partialDebtRes = repayDebt(state, false);
  assert.equal(partialDebtRes.ok, true);
  assert.equal(partialDebtRes.repaidAmount, DEBT_CONFIG.partialRepayStep);
  assert.equal(partialDebtRes.remainingDebt, DEBT_CONFIG.total - DEBT_CONFIG.partialRepayStep);
  assert.equal(partialDebtRes.cleared, false);

  const fullDebtRes = repayDebt(state, true);
  assert.equal(fullDebtRes.ok, true);
  assert.equal(fullDebtRes.repaidAmount, DEBT_CONFIG.total - DEBT_CONFIG.partialRepayStep);
  assert.equal(fullDebtRes.remainingDebt, 0);
  assert.equal(fullDebtRes.cleared, true);

  const partialCreditsRes = payGateRepairCredits(state, false);
  assert.equal(partialCreditsRes.ok, true);
  assert.equal(partialCreditsRes.paidAmount, 2000);
  assert.equal(partialCreditsRes.remainingCredits, GATE_STAGES[0].cost - 2000);
  assert.equal(partialCreditsRes.completed, false);

  const fullCreditsRes = payGateRepairCredits(state, true);
  assert.equal(fullCreditsRes.ok, true);
  assert.equal(fullCreditsRes.paidAmount, GATE_STAGES[0].cost - 2000);
  assert.equal(fullCreditsRes.remainingCredits, 0);
  assert.equal(fullCreditsRes.completed, true);

  state.inv.food_r1_mid = 2;
  const partialDeliverRes = deliverGateRepairPart(state, 0);
  assert.equal(partialDeliverRes.ok, true);
  assert.equal(partialDeliverRes.partIndex, 0);
  assert.ok(partialDeliverRes.partLabel);
  assert.equal(partialDeliverRes.deliveredQty, 2);
  assert.equal(partialDeliverRes.deliveredTotal, 2);
  assert.equal(partialDeliverRes.requiredQty, 5);
  assert.equal(partialDeliverRes.completed, false);

  state.inv.food_r1_mid = 4;
  const completeDeliverRes = deliverGateRepairPart(state, 0);
  assert.equal(completeDeliverRes.ok, true);
  assert.equal(completeDeliverRes.partIndex, 0);
  assert.equal(completeDeliverRes.deliveredQty, 3);
  assert.equal(completeDeliverRes.deliveredTotal, 5);
  assert.equal(completeDeliverRes.requiredQty, 5);
  assert.equal(completeDeliverRes.completed, true);
});

// ===========================================================================
// 7. クリア後おまけ目標『辺境の星間大宴会』
// ===========================================================================
test('おまけ目標『辺境の星間大宴会』: 解禁ストーリー発火・旧セーブ正規化・支払い/納品/達成順・売値バフを検証', () => {
  // 1) クリア前は bonus_banquet_unlock が発火しない（Stage 5 でも end=false なら未解禁）
  const preClear = createDefaultState();
  preClear.debt = 0;
  preClear.debtCleared = true;
  preClear.gateStage = 5;
  assert.deepEqual(collectPendingPostDayStories(preClear), []);
  assert.equal(hasSeenStory(preClear, BONUS_BANQUET_CONFIG.unlockStoryId), false);
  assert.equal(getBonusBanquetProgress(preClear).unlocked, false);

  // クリア後 (state.end === true) の営業終了時に1度だけ発火する
  preClear.gateStage = 6;
  preClear.end = true;
  const firstPostClear = collectPendingPostDayStories(preClear);
  assert.deepEqual(
    firstPostClear.map((beat) => beat.id),
    [BONUS_BANQUET_CONFIG.unlockStoryId]
  );
  assert.equal(hasSeenStory(preClear, BONUS_BANQUET_CONFIG.unlockStoryId), true);
  assert.equal(getBonusBanquetProgress(preClear).unlocked, true);
  assert.deepEqual(collectPendingPostDayStories(preClear), []);

  // 2) 既存セーブ（bonusProgress なし）を normalizeState で読み込んでもエラーにならずバフも無効
  const legacySave = normalizeState({
    version: 2,
    day: 50,
    cr: 200000,
    debt: 0,
    debtCleared: true,
    gateStage: 6,
    end: true,
    seenStories: ['gate_stage_5', 'gate_stage_6'],
  });
  assert.equal(legacySave.bonusProgress, undefined);
  assert.equal(isBonusBanquetCleared(legacySave), false);
  assert.equal(hasBonusBanquetPriceBuff(legacySave, 'food_e1_mut'), false);
  assert.equal(getCurrentPrice(legacySave, 'food_e1_mut'), getItem('food_e1_mut')!.sellPrice);

  // 不正な bonusProgress もエラーを投げず安全に正規化/クランプされること
  const malformedNormalized = normalizeState({
    end: true,
    bonusProgress: {
      banquet: {
        paid: 999999,
        delivered: { food_e1_mut: 1, invalid_id: true, food_e2_mut: false },
        cleared: 0,
      },
    },
  });
  assert.deepEqual(malformedNormalized.bonusProgress, {
    banquet: {
      paid: BONUS_BANQUET_CONFIG.cost,
      delivered: { food_e1_mut: true },
      cleared: false,
    },
  });
  assert.equal(normalizeState({ bonusProgress: 'invalid' }).bonusProgress, undefined);
  assert.equal(normalizeState({ bonusProgress: { banquet: null } }).bonusProgress, undefined);

  // 3) 支払い（分割・全払・残高不足・営業中ガード・解禁ストーリー未読ガード）＆納品（倉庫優先・棚消費）＆支払い→納品順での達成
  const orderA = createDefaultState();
  assert.equal(payBonusBanquet(orderA, true).ok, false); // クリア前不可
  orderA.debt = 0;
  orderA.debtCleared = true;
  orderA.gateStage = 6;
  orderA.end = true;
  orderA.cr = 150000;
  orderA.inv.food_e1_mut = 1;
  assert.equal(getBonusBanquetProgress(orderA).unlocked, false);
  assert.equal(payBonusBanquet(orderA, true).ok, false); // 解禁ストーリー未読時は不可
  assert.equal(deliverBonusBanquetItem(orderA, 'food_e1_mut').ok, false);
  assert.equal(orderA.bonusProgress, undefined);
  assert.equal(orderA.cr, 150000);
  assert.equal(orderA.inv.food_e1_mut, 1);

  delete orderA.inv.food_e1_mut;
  orderA.seenStories.push(BONUS_BANQUET_CONFIG.unlockStoryId);
  orderA.cr = 5000;

  assert.equal(payBonusBanquet(orderA, false, true).ok, false); // 営業中ガード
  assert.equal(deliverBonusBanquetItem(orderA, 'food_e1_mut', true).ok, false);
  assert.equal(payBonusBanquet(orderA, false).ok, false); // CR不足
  assert.equal(deliverBonusBanquetItem(orderA, 'invalid_item').ok, false);
  assert.equal(deliverBonusBanquetItem(orderA, 'food_e1_mut').ok, false); // 所持不足

  orderA.cr = 150000;
  const partialPay = payBonusBanquet(orderA, false);
  assert.equal(partialPay.ok, true);
  assert.equal(partialPay.paidAmount, BONUS_BANQUET_CONFIG.partialPayStep);
  assert.equal(partialPay.remainingCredits, BONUS_BANQUET_CONFIG.cost - BONUS_BANQUET_CONFIG.partialPayStep);
  assert.equal(partialPay.creditsCompleted, false);
  assert.equal(partialPay.cleared, false);

  const fullPay = payBonusBanquet(orderA, true);
  assert.equal(fullPay.ok, true);
  assert.equal(fullPay.paidAmount, BONUS_BANQUET_CONFIG.cost - BONUS_BANQUET_CONFIG.partialPayStep);
  assert.equal(fullPay.remainingCredits, 0);
  assert.equal(fullPay.creditsCompleted, true);
  assert.equal(fullPay.cleared, false);
  assert.equal(orderA.cr, 50000);
  assert.equal(payBonusBanquet(orderA, true).ok, false); // 二重払い不可

  // 倉庫優先・不足時は棚から消費
  orderA.inv.food_e1_mut = 1;
  orderA.shelf[0] = { id: 'food_e1_mut', q: 2 };
  orderA.shelf[1] = { id: 'food_e2_mut', q: 2 }; // 倉庫なし -> 棚から消費
  orderA.inv.food_f2_vintage_final = 1;

  // 納品可能コールアウト確認
  const calloutProgress = getGateRepairProgress(orderA);
  assert.equal(calloutProgress.mode, 'complete');
  assert.equal(calloutProgress.callout, '納品可能');
  assert.equal(calloutProgress.calloutTone, 'subtle');

  const d1 = deliverBonusBanquetItem(orderA, 'food_e1_mut');
  assert.equal(d1.ok, true);
  assert.equal(d1.cleared, false);
  assert.equal('food_e1_mut' in orderA.inv, false);
  assert.equal(orderA.shelf[0].q, 2); // 倉庫優先のため棚は減らない
  assert.equal(deliverBonusBanquetItem(orderA, 'food_e1_mut').ok, false); // 重複納品不可

  const d2 = deliverBonusBanquetItem(orderA, 'food_e2_mut');
  assert.equal(d2.ok, true);
  assert.equal(d2.cleared, false);
  assert.equal(orderA.shelf[1].q, 1); // 倉庫に無いため棚から1消費

  const d3 = deliverBonusBanquetItem(orderA, 'food_f2_vintage_final');
  assert.equal(d3.ok, true);
  assert.equal(d3.cleared, true);
  assert.equal(isBonusBanquetCleared(orderA), true);
  assert.equal(hasSeenStory(orderA, BONUS_BANQUET_CONFIG.clearStoryId), true);
  assert.equal(d3.modal?.story?.id, BONUS_BANQUET_CONFIG.clearStoryId);
  assert.equal(getGateRepairProgress(orderA).callout, null);

  // 4) 納品→支払い順でも達成すること
  const orderB = createDefaultState();
  orderB.debt = 0;
  orderB.debtCleared = true;
  orderB.gateStage = 6;
  orderB.end = true;
  orderB.seenStories.push(BONUS_BANQUET_CONFIG.unlockStoryId);
  orderB.cr = 100000;
  orderB.inv.food_e1_mut = 1;
  orderB.inv.food_e2_mut = 1;
  orderB.inv.food_f2_vintage_final = 1;
  assert.equal(deliverBonusBanquetItem(orderB, 'food_e1_mut').cleared, false);
  assert.equal(deliverBonusBanquetItem(orderB, 'food_e2_mut').cleared, false);
  assert.equal(deliverBonusBanquetItem(orderB, 'food_f2_vintage_final').cleared, false);
  const finalPay = payBonusBanquet(orderB, true);
  assert.equal(finalPay.ok, true);
  assert.equal(finalPay.cleared, true);
  assert.equal(isBonusBanquetCleared(orderB), true);
  assert.equal(hasSeenStory(orderB, BONUS_BANQUET_CONFIG.clearStoryId), true);
  assert.equal(finalPay.modal?.story?.id, BONUS_BANQUET_CONFIG.clearStoryId);

  // 5) 売値バフ対象検証（対象 food の e1/e2/f2 のみ +10% 切り捨て、他ルート・他ジャンル不変）
  const buffItems = ['food_e1_mut', 'food_e2_mut', 'food_f2_vintage_final', 'food_e1_base', 'food_f2_base'] as const;
  const nonBuffItems = ['food_r1_base', 'food_f1_base', 'food_d1_base', 'food_f3_base', 'med_e1_base', 'arm_e2_base', 'gad_f2_base'] as const;

  for (const id of buffItems) {
    const baseSell = getItem(id)!.sellPrice;
    assert.equal(hasBonusBanquetPriceBuff(preClear, id), false);
    assert.equal(getCurrentPrice(preClear, id), baseSell);
    assert.equal(hasBonusBanquetPriceBuff(orderA, id), true);
    assert.equal(getCurrentPrice(orderA, id), Math.floor(baseSell * 1.1));
  }
  for (const id of nonBuffItems) {
    const baseSell = getItem(id)!.sellPrice;
    assert.equal(hasBonusBanquetPriceBuff(orderA, id), false);
    assert.equal(getCurrentPrice(orderA, id), baseSell);
  }

  // processCustomer の売上にも同じ売値バフが反映されること
  const simCleared = normalizeState(JSON.parse(JSON.stringify(orderA)));
  simCleared.shelf = simCleared.shelf.map(() => ({ id: null, q: 0 }));
  simCleared.shelf[0] = { id: 'food_e1_mut', q: 3 };
  simCleared.dayRev = 0;
  simCleared.cr = 0;
  const soldOk = processCustomer(simCleared, () => 0);
  assert.equal(soldOk, true);
  const expectedBuffedSell = Math.floor(getItem('food_e1_mut')!.sellPrice * 1.1);
  assert.equal(simCleared.dayRev, expectedBuffedSell);
  assert.equal(simCleared.cr, expectedBuffedSell);

  // 非対象品は processCustomer でもバフされない
  simCleared.shelf[0] = { id: 'med_e1_base', q: 3 };
  simCleared.dayRev = 0;
  assert.equal(processCustomer(simCleared, () => 0), true);
  assert.equal(simCleared.dayRev, getItem('med_e1_base')!.sellPrice);
});

// ===========================================================================
// 8. Stage 3・Stage 4 カテゴリ指定ゲート修復パーツ仕様
// ===========================================================================
test('カテゴリ指定ゲート修復パーツ: 売値境界・[鍵]/mid除外・itemId/qty指定納品・誤消費防止・ドローン保護除外', () => {
  // 1) getMatchingItemIdsForGatePart 境界・ソート・除外検証
  const stage3Parts = GATE_STAGES[2].parts;
  assert.equal(stage3Parts[0].kind, 'category');
  assert.equal(stage3Parts[1].kind, 'category');

  const gadMatches = getMatchingItemIdsForGatePart(stage3Parts[0]);
  assert.ok(gadMatches.includes('gad_d1_final')); // 740 >= 700
  assert.ok(gadMatches.includes('gad_e1_mut')); // 850 >= 700, profit変異品
  assert.ok(gadMatches.includes('gad_d2_mut_b')); // 1550 >= 700, use変異品
  assert.ok(gadMatches.includes('gad_g_mut')); // 1920 >= 700
  assert.equal(gadMatches.includes('gad_f1_final'), false); // 540 < 700
  assert.equal(gadMatches.includes('gad_r1_final'), false); // 390 < 700
  assert.equal(gadMatches.includes('gad_r2_mid'), false); // mid (rebuild !== null)
  assert.equal(gadMatches.includes('gad_f3_mut'), false); // [鍵] 除外
  assert.equal(gadMatches.includes('med_d1_final'), false); // 他ジャンル除外
  for (let i = 1; i < gadMatches.length; i += 1) {
    const prev = getItem(gadMatches[i - 1])!;
    const curr = getItem(gadMatches[i])!;
    assert.ok(
      prev.sellPrice < curr.sellPrice ||
        (prev.sellPrice === curr.sellPrice && prev.id.localeCompare(curr.id) <= 0)
    );
  }

  const medMatches = getMatchingItemIdsForGatePart(stage3Parts[1]);
  assert.ok(medMatches.includes('med_d1_final')); // 830 >= 700
  assert.ok(medMatches.includes('med_p1_final')); // 950 >= 700
  assert.ok(medMatches.includes('med_d1_mut_a')); // 1750 >= 700
  assert.equal(medMatches.includes('med_f1_final'), false); // 660 < 700
  assert.equal(medMatches.includes('med_r2_mid'), false); // mid
  assert.equal(medMatches.includes('med_f3_mut'), false); // [鍵]

  const stage4Part = GATE_STAGES[3].parts[0];
  assert.equal(stage4Part.kind, 'category');
  const stage4Matches = getMatchingItemIdsForGatePart(stage4Part);
  assert.ok(stage4Matches.includes('arm_d1_mut')); // 1800 境界ちょうど含む
  assert.ok(stage4Matches.includes('med_r2_final')); // 1900
  assert.ok(stage4Matches.includes('gad_g_mut')); // 1920
  assert.ok(stage4Matches.includes('food_r2_final')); // 2050
  assert.equal(stage4Matches.includes('med_d1_mut_a'), false); // 1750 < 1800
  assert.equal(stage4Matches.includes('arm_g_mut'), false); // 1760 < 1800
  assert.equal(stage4Matches.includes('gad_f3_mid'), false); // mid
  for (const g of ['food', 'med', 'gad', 'arm'] as const) {
    assert.equal(stage4Matches.includes(`${g}_f3_mut`), false); // [鍵] 除外
  }

  // 2) itemId / qty 指定納品（狙った品のみ倉庫優先消費・ログ/トーストにアイテム名・対象外拒否）
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 2;
  state.cr = GATE_STAGES[2].cost;
  state.lv.drone = 1;

  state.inv.gad_d1_final = 3;
  state.inv.gad_d2_final = 2;
  state.shelf[0] = { id: 'gad_d2_final', q: 4 };
  state.inv.med_d1_final = 7;

  // ドローンの gateParts 保護がカテゴリ指定（Stage 3/4）では発動しないこと
  assert.deepEqual(getAutoShelfProtectReasons(state, 'gad_d1_final'), []);
  assert.deepEqual(getAutoShelfProtectReasons(state, 'med_d1_final'), []);
  assert.equal(isProtectedFromAutoShelf(state, 'gad_d1_final'), false);

  // 対象外 itemId は拒否されること
  const wrongGenreRes = deliverGateRepairPart(state, 0, false, { itemId: 'med_d1_final', qty: 1 });
  assert.equal(wrongGenreRes.ok, false);
  assert.equal(wrongGenreRes.toast, 'この納品枠の対象外アイテムです');

  const belowPriceRes = deliverGateRepairPart(state, 0, false, { itemId: 'gad_f1_final', qty: 1 });
  assert.equal(belowPriceRes.ok, false);
  assert.equal(belowPriceRes.toast, 'この納品枠の対象外アイテムです');

  const keyMutRes = deliverGateRepairPart(state, 0, false, { itemId: 'gad_f3_mut', qty: 1 });
  assert.equal(keyMutRes.ok, false);

  const emptyStockRes = deliverGateRepairPart(state, 0, false, { itemId: 'gad_r2_final', qty: 1 });
  assert.equal(emptyStockRes.ok, false);
  assert.match(emptyStockRes.toast ?? '', /の所持在庫がありません/);

  // gad_d2_final を qty=1 で納品（倉庫優先で inv から1消費し、棚と gad_d1_final は無傷）
  const partialRes = deliverGateRepairPart(state, 0, false, { itemId: 'gad_d2_final', qty: 1 });
  assert.equal(partialRes.ok, true);
  assert.equal(partialRes.deliveredQty, 1);
  assert.equal(partialRes.deliveredTotal, 1);
  assert.equal(partialRes.completed, false);
  assert.equal(state.inv.gad_d2_final, 1);
  assert.equal(state.shelf[0].q, 4);
  assert.equal(state.inv.gad_d1_final, 3);
  const d2Name = getItem('gad_d2_final')!.name;
  assert.ok(partialRes.toast?.includes(d2Name));
  assert.ok(state.log.some((entry) => entry.t.includes(`ゲート修復パーツ納品: ${d2Name} ×1`)));

  // 残りの gad_d2_final (inv 1 + shelf 4 = 5) を納品して 6/7
  const restD2Res = deliverGateRepairPart(state, 0, false, { itemId: 'gad_d2_final', qty: 10 });
  assert.equal(restD2Res.ok, true);
  assert.equal(restD2Res.deliveredQty, 5);
  assert.equal(restD2Res.deliveredTotal, 6);
  assert.equal('gad_d2_final' in state.inv, false);
  assert.equal(state.shelf[0].q, 0);

  // 最後に gad_d1_final を1個だけ消費して 7/7 完了（残り2個は手元に残る）
  const finishGadRes = deliverGateRepairPart(state, 0, false, { itemId: 'gad_d1_final', qty: 5 });
  assert.equal(finishGadRes.ok, true);
  assert.equal(finishGadRes.deliveredQty, 1);
  assert.equal(finishGadRes.completed, true);
  assert.equal(state.inv.gad_d1_final, 2);
  assert.ok(finishGadRes.toast?.includes(getItem('gad_d1_final')!.name));

  // カテゴリ指定は未納品所持のみでは ready === false（誤消費防止）、納品完了で ready === true
  assert.equal(getGateRepairProgress(state).ready, false);
  assert.equal(repairGateStage(state).ok, false);
  assert.equal(deliverGateRepairPart(state, 1, false, { itemId: 'med_d1_final' }).ok, true);
  assert.equal(getGateRepairProgress(state).ready, true);
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 3);

  // Stage 4 でもドローン gateParts 保護が発動せず、20個所持のみでは ready === false
  state.cr = GATE_STAGES[3].cost;
  state.inv.arm_d1_mut = 20;
  assert.deepEqual(getAutoShelfProtectReasons(state, 'arm_d1_mut'), []);
  assert.equal(getGateRepairProgress(state).ready, false);
  assert.equal(repairGateStage(state).ok, false);
  assert.equal(deliverGateRepairPart(state, 0, false, { itemId: 'arm_d1_mut', qty: 20 }).ok, true);
  assert.equal(getGateRepairProgress(state).ready, true);
  assert.equal(repairGateStage(state).ok, true);
  assert.equal(state.gateStage, 4);
});

// ===========================================================================
// 9. 超精密リビルド安定器（stabilizer）
// ===========================================================================
test('超精密リビルド安定器: 借金完済前ロック・25,000,000 CR購入・消費EN 1/10(最小1EN)・基礎成功率2倍・変異率不変', () => {
  assert.deepEqual(FACILITY_COSTS.stabilizer, [25_000_000]);
  const stabilizerDef = FACILITIES.find((f) => f.id === 'stabilizer');
  assert.ok(stabilizerDef);
  assert.equal(stabilizerDef.requiresDebtCleared, true);
  assert.equal(stabilizerDef.hideWhenLocked, true);
  assert.equal(stabilizerDef.toggle, null);

  const state = createDefaultState();
  state.cr = 30_000_000;

  // 借金完済前はロックされ、upgradeFacility が失敗する
  assert.equal(isFacilityLevelUnlocked(state, 'stabilizer', 1), false);
  const lockedUpgrade = upgradeFacility(state, 'stabilizer');
  assert.equal(lockedUpgrade.ok, false);
  assert.equal(lockedUpgrade.toast, '借金完済で解放されます');
  assert.equal(state.lv.stabilizer, 0);
  assert.equal(state.cr, 30_000_000);

  // 購入前（難度1・難度5）の基準値と変異率を記録
  assert.equal(getRebuildEnergyCost(state, 'food_g_base'), 6);
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 30);
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_g_base'), {
    rawRate: 95,
    successRate: 95,
    greatSuccessRate: 0,
  });
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'med_r2_mid'), {
    rawRate: 55,
    successRate: 55,
    greatSuccessRate: 0,
  });
  const mutBeforeMid = getMutationProbability(state, 'food_r1_mid');
  const mutBeforeBranch = getMutationProbability(state, 'food_f2_base');

  // 借金完済後は 25,000,000 CR で購入でき、Lv1上限で追加購入できない
  state.debt = 0;
  state.debtCleared = true;
  assert.equal(isFacilityLevelUnlocked(state, 'stabilizer', 1), true);
  const buyRes = upgradeFacility(state, 'stabilizer');
  assert.equal(buyRes.ok, true);
  assert.equal(state.lv.stabilizer, 1);
  assert.equal(state.cr, 5_000_000);
  assert.equal(upgradeFacility(state, 'stabilizer').ok, false);

  // 購入後: 消費EN 1/10（最小 1 EN）
  assert.equal(getRebuildEnergyCost(state, 'food_g_base'), 1); // 難度1: 6 / 10 = 0.6 -> 最小 1 EN
  assert.equal(getRebuildEnergyCost(state, 'med_r2_mid'), 3); // 難度5: 30 / 10 = 3 EN

  // 購入後: rawRate 2倍・successRate上限100%・greatSuccessRate上限50%
  // 難度1 (95 * 2 = 190): successRate 100%, greatSuccessRate floor((190-100)*0.75)=67 -> 上限50%
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_g_base'), {
    rawRate: 190,
    successRate: 100,
    greatSuccessRate: 50,
  });
  // 難度5 (55 * 2 = 110): successRate 100%, greatSuccessRate floor((110-100)*0.75)=7%
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'med_r2_mid'), {
    rawRate: 110,
    successRate: 100,
    greatSuccessRate: 7,
  });
  // 難度4 (65 * 2 = 130): successRate 100%, greatSuccessRate floor((130-100)*0.75)=22%
  assert.deepEqual(getRebuildSuccessBreakdown(state, 'food_r2_base'), {
    rawRate: 130,
    successRate: 100,
    greatSuccessRate: 22,
  });

  // 購入前後で変異発生率は変化しない
  assert.equal(getMutationProbability(state, 'food_r1_mid'), mutBeforeMid);
  assert.equal(getMutationProbability(state, 'food_f2_base'), mutBeforeBranch);
  state.lv.scan = 3;
  const mutWithScan = getMutationProbability(state, 'food_r1_mid');
  state.lv.stabilizer = 0;
  assert.equal(getMutationProbability(state, 'food_r1_mid'), mutWithScan);

  // normalizeState のクランプ確認
  assert.equal(normalizeState({}).lv.stabilizer, 0);
  assert.equal(normalizeState({ debt: 0, debtCleared: true, lv: { stabilizer: 2 } }).lv.stabilizer, 1);
});
