import test from 'node:test';
import assert from 'node:assert/strict';

import { BONUS_BANQUET_CONFIG, BUSTLE_CONFIG, DEBT_CONFIG, GATE_MAX_STAGE, SCRAP_PRODUCER_MAX_COUNT } from '../src/config/balance.ts';
import { AUTO_PRODUCERS, ITEMS, getItem } from '../src/data/registry.ts';
import { STORY_BEATS } from '../src/data/stories.ts';
import { createDebugSession, isDebugQueryEnabled } from '../src/debug/debugMode.ts';
import {
  DEBUG_PRESETS,
  createDebugPresetState,
  debugAddCredits,
  debugAddTp,
  debugMaxBustle,
  debugRestoreEnergy,
  prepareNextMilestone,
} from '../src/debug/presets.ts';
import {
  claimAllOverflowDock,
  deliverBonusBanquetItem,
  deliverGateRepairPart,
  discardInventoryItem,
  payBonusBanquet,
  repairGateStage,
  repayDebt,
} from '../src/engine/actions.ts';
import {
  getBonusBanquetProgress,
  getDailyEnergyMax,
  getGateRepairProgress,
  getStorageCapacity,
  getStorageUsed,
  hasStorageSlot,
  isMorningAutoUnlocked,
  isOnShelf,
  isRebuildUnlocked,
  isSalvageZoneUnlocked,
} from '../src/engine/selectors.ts';
import {
  createRuntimeState,
  hasAnyShelfStock,
  skipBusinessDay,
  startBusinessDay,
} from '../src/engine/simulation.ts';
import { createDefaultState, normalizeState } from '../src/engine/state.ts';
import { openDebugDialog } from '../src/ui/modals/debug.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderHeaderTop } from '../src/ui/renderHeader.ts';
import { createMockDialog, createMulberry32, createUiState } from './helpers.ts';

// ===========================================================================
// 1. デバッグ有効化判定 & セッション保護
// ===========================================================================
test('isDebugQueryEnabled と createDebugSession の判定と memoryOnly 保護', () => {
  assert.equal(isDebugQueryEnabled(''), false);
  assert.equal(isDebugQueryEnabled('?foo=bar'), false);
  assert.equal(isDebugQueryEnabled('?debug=0'), false);
  assert.equal(isDebugQueryEnabled('?debug=false'), false);
  assert.equal(isDebugQueryEnabled('?debug=1'), true);
  assert.equal(isDebugQueryEnabled('?foo=1&debug=true'), true);

  // 本番 & クエリなし: 無効
  const prod = createDebugSession({ search: '', isDev: false });
  assert.equal(prod.enabled, false);
  assert.equal(prod.memoryOnly, false);
  prod.activateMemoryOnly();
  assert.equal(prod.memoryOnly, false);

  // クエリあり: 最初から enabled + memoryOnly
  const querySession = createDebugSession({ search: '?debug=1', isDev: false });
  assert.equal(querySession.enabled, true);
  assert.equal(querySession.memoryOnly, true);

  // dev のみ: enabled=true, 初期 memoryOnly=false, 操作時に true へ切替
  const devSession = createDebugSession({ search: '', isDev: true });
  assert.equal(devSession.enabled, true);
  assert.equal(devSession.memoryOnly, false);
  devSession.activateMemoryOnly();
  assert.equal(devSession.memoryOnly, true);
});

// ===========================================================================
// 2. 全8プリセット整合性＆1日営業完走テスト
// ===========================================================================
test('全8プリセットのアイテムID実在・正規化整合・棚在庫あり・1日営業完走を検証', () => {
  assert.equal(DEBUG_PRESETS.length, 8);

  for (const preset of DEBUG_PRESETS) {
    const state = createDebugPresetState(preset.id);
    const reNormalized = normalizeState(state);

    // 棚と倉庫の整合・全アイテムID実在確認
    assert.equal(state.shelf.length, reNormalized.shelf.length);
    assert.equal(hasAnyShelfStock(state), true, `${preset.id} must have shelf stock`);
    assert.ok(
      getStorageUsed(state) <= getStorageCapacity(state),
      `${preset.id} storage used (${getStorageUsed(state)}) exceeds capacity (${getStorageCapacity(state)})`
    );
    assert.ok(state.en <= getDailyEnergyMax(state));
    assert.ok(state.log.some((entry) => entry.t.includes('[DEBUG]')));

    for (const slot of state.shelf) {
      if (slot.id) {
        assert.ok(getItem(slot.id), `${preset.id} invalid shelf item: ${slot.id}`);
        assert.equal(state.disc[slot.id], 1);
      }
    }
    for (const id of Object.keys(state.inv)) {
      assert.ok(getItem(id), `${preset.id} invalid inv item: ${id}`);
      assert.ok(state.inv[id] > 0);
      assert.equal(state.disc[id], 1);
    }
    for (const id of Object.keys(state.disc)) {
      assert.ok(getItem(id), `${preset.id} invalid disc item: ${id}`);
    }
    for (const id of Object.keys(state.sold)) {
      assert.ok(getItem(id), `${preset.id} invalid sold item: ${id}`);
    }
    for (const [id, enabled] of Object.entries(state.autoMorning)) {
      assert.ok(getItem(id), `${preset.id} invalid autoMorning item: ${id}`);
      if (enabled) {
        assert.ok(
          isOnShelf(state, id) || hasStorageSlot(state, id),
          `${preset.id} autoMorning item ${id} must exist in shelf or inv`
        );
      }
    }
    for (const [id, enabled] of Object.entries(state.autoRealtime)) {
      assert.ok(getItem(id), `${preset.id} invalid autoRealtime item: ${id}`);
      if (enabled) {
        assert.ok(
          isOnShelf(state, id) || hasStorageSlot(state, id),
          `${preset.id} autoRealtime item ${id} must exist in shelf or inv`
        );
      }
    }

    // 1日営業がエラーなく完走すること
    const prevDay = state.day;
    const runtime = createRuntimeState();
    assert.equal(startBusinessDay(state, runtime, () => 0.5), true);
    const summary = skipBusinessDay(state, runtime, () => 0.5);
    assert.ok(summary, `${preset.id} day summary should exist`);
    assert.equal(summary.finishedDay, prevDay);
    assert.equal(state.day, prevDay + 1);
    assert.equal(runtime.running, false);
  }
});

test('各プリセットの進行帯固有要件（借金・延滞・ゲート段階・解放店舗/宙域・ストーリー）を検証', () => {
  const debtMid = createDebugPresetState('debt_mid');
  assert.ok(debtMid.debt > 0 && debtMid.debt < DEBT_CONFIG.total);
  assert.equal(debtMid.debtCleared, false);
  assert.ok(debtMid.day <= debtMid.debtDueDay);
  assert.equal(debtMid.gateStage, 0);
  assert.equal(debtMid.unlockedShops.junk, true);
  assert.equal(debtMid.unlockedShops.bio, false);
  assert.equal(isRebuildUnlocked(debtMid, 'food_r1_base'), true);
  assert.equal(isMorningAutoUnlocked(debtMid, 'gad_r1_base'), true);
  assert.ok(debtMid.seenStories.includes('opening'));

  const debtOverdue = createDebugPresetState('debt_overdue');
  assert.ok(debtOverdue.day > debtOverdue.debtDueDay);
  assert.ok(debtOverdue.debt > 0);
  assert.equal(debtOverdue.debtCleared, false);
  assert.equal(debtOverdue.gateStage, 0);
  const deterministicRng = createMulberry32(42);
  const overdueRuntime = createRuntimeState();
  assert.equal(startBusinessDay(debtOverdue, overdueRuntime, deterministicRng), true);
  const overdueSummary = skipBusinessDay(debtOverdue, overdueRuntime, deterministicRng);
  assert.ok(overdueSummary);
  assert.ok(overdueSummary.revenue > 0);
  assert.ok((overdueSummary.overdueDebtDeducted ?? 0) > 0);
  assert.ok((overdueSummary.overdueDebtInterest ?? 0) > 0);

  const debtCleared = createDebugPresetState('debt_cleared');
  assert.equal(debtCleared.debtCleared, true);
  assert.equal(debtCleared.debt, 0);
  assert.ok(debtCleared.debtRepaidOnDay !== null);
  assert.equal(debtCleared.gateStage, 0);
  assert.equal(debtCleared.traderBeacon, true);
  assert.equal(debtCleared.unlockedShops.bio, false);
  assert.equal(isSalvageZoneUnlocked(debtCleared, 'f2'), false);
  assert.ok(debtCleared.seenStories.includes('first_trader_visit'));
  assert.ok(debtCleared.seenStories.includes('first_mutation'));
  assert.ok(debtCleared.seenStories.includes('debt_cleared'));

  const gate1 = createDebugPresetState('gate_1');
  assert.equal(gate1.debtCleared, true);
  assert.equal(gate1.gateStage, 1);
  assert.equal(gate1.unlockedShops.bio, true);
  assert.equal(gate1.unlockedShops.defense, false);
  assert.ok((gate1.autoProducers.scrap ?? 0) >= 1);
  assert.equal(isSalvageZoneUnlocked(gate1, 'f2'), true);
  assert.equal(isSalvageZoneUnlocked(gate1, 'f3'), false);
  assert.ok(gate1.seenStories.includes('gate_stage_1'));
  assert.equal(gate1.seenStories.includes('salvage_deep_unlock'), false);

  const gate2 = createDebugPresetState('gate_2');
  assert.equal(gate2.debtCleared, true);
  assert.equal(gate2.gateStage, 2);
  assert.equal(gate2.unlockedShops.defense, true);
  assert.ok((gate2.lv.drone ?? 0) >= 1);
  assert.equal(gate2.autoProducers.scrap, SCRAP_PRODUCER_MAX_COUNT);
  assert.equal(isSalvageZoneUnlocked(gate2, 'f3'), false);
  assert.ok(gate2.seenStories.includes('gate_stage_2'));
  assert.equal(gate2.seenStories.includes('salvage_deep_unlock'), false);

  const gate3 = createDebugPresetState('gate_3');
  assert.equal(gate3.debtCleared, true);
  assert.equal(gate3.gateStage, 3);
  assert.equal(gate3.unlockedShops.deepSpace, true);
  assert.equal(isSalvageZoneUnlocked(gate3, 'f3'), true);
  assert.ok(gate3.seenStories.includes('salvage_deep_unlock'));
  assert.equal(gate3.workshopLevel, 12);
  assert.deepEqual(gate3.workshopGrowthCounts, {
    enEfficiency: 3,
    successRate: 3,
    mutationRate: 3,
    reputation: 3,
  });
  assert.ok(gate3.seenStories.includes('gate_stage_3'));

  const gate4 = createDebugPresetState('gate_4');
  assert.equal(gate4.debtCleared, true);
  assert.equal(gate4.gateStage, 4);
  for (const producer of AUTO_PRODUCERS) {
    assert.equal(gate4.autoProducers[producer.id], producer.maxCount);
  }
  assert.ok(gate4.salvageCounts.f3 > 0);
  assert.ok(gate4.seenStories.includes('gate_stage_4'));

  const gate5 = createDebugPresetState('gate_5_clear');
  assert.equal(gate5.debtCleared, true);
  assert.equal(gate5.gateStage, GATE_MAX_STAGE);
  assert.equal(gate5.end, true);
  assert.ok(gate5.clearDay !== null);
  for (const producer of AUTO_PRODUCERS) {
    assert.equal(gate5.autoProducers[producer.id], producer.maxCount);
  }
  for (const keyId of ['food_f3_mut', 'med_f3_mut', 'gad_f3_mut', 'arm_f3_mut']) {
    assert.equal(gate5.disc[keyId], 1);
  }
  assert.equal(STORY_BEATS.length, 15);
  assert.equal(gate5.lv.drone, 1);
  assert.equal(gate5.seenStories.includes('gate_stage_5'), true);
  assert.equal(gate5.seenStories.includes('gate_stage_6'), true);
  assert.equal(gate5.seenStories.includes(BONUS_BANQUET_CONFIG.clearStoryId), false);
  assert.equal(gate5.seenStories.length, STORY_BEATS.length - 1);

  // A-10: salvageDiscovered が disc にも反映され、extendPreset で過去ステージのゲートパーツ図鑑も保持される
  for (const presetId of ['debt_mid', 'debt_overdue', 'debt_cleared', 'gate_1', 'gate_2', 'gate_3', 'gate_4'] as const) {
    const pState = createDebugPresetState(presetId);
    for (const id of Object.keys(pState.salvageDiscovered)) {
      assert.equal(pState.disc[id], 1, `${presetId}: salvageDiscovered ${id} must be in disc`);
    }
  }
  assert.equal(gate4.disc.med_d1_mut_a, 1);
  assert.equal(gate4.disc.food_e1_base, 1);
  assert.equal(gate4.disc.med_r2_final, 1);
  assert.equal(gate4.disc.arm_r2_final, 1);
  const gate3Summary = DEBUG_PRESETS.find((p) => p.id === 'gate_3')!.summary;
  const gate4Summary = DEBUG_PRESETS.find((p) => p.id === 'gate_4')!.summary;
  assert.doesNotMatch(gate3Summary, /加工Lv/);
  assert.doesNotMatch(gate4Summary, /加工Lv/);
  assert.match(gate3Summary, /工房Lv12/);
  assert.match(gate4Summary, /工房Lv14/);

  // 進行順の日数単調性
  assert.ok(debtMid.day < debtOverdue.day);
  assert.ok(
    debtCleared.day < gate1.day &&
      gate1.day < gate2.day &&
      gate2.day < gate3.day &&
      gate3.day < gate4.day &&
      gate4.day < gate5.day
  );
});

// ===========================================================================
// 3. prepareNextMilestone（借金完済・Stage 1〜6 修復準備）
// ===========================================================================
test('prepareNextMilestone: 借金返済中およびゲート Stage 0〜5 から修復可能状態になり実行成功する', () => {
  // 借金返済中・延滞中
  for (const debtPresetId of ['debt_mid', 'debt_overdue'] as const) {
    const debtState = createDebugPresetState(debtPresetId);
    const debtPrep = prepareNextMilestone(debtState);
    assert.equal(debtPrep.ok, true);
    assert.ok(debtState.cr >= debtState.debt);
    const repayRes = repayDebt(debtState, true);
    assert.equal(repayRes.ok, true);
    assert.equal(debtState.debtCleared, true);
  }

  // ゲート Stage 0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6
  const presetIds = ['debt_cleared', 'gate_1', 'gate_2', 'gate_3', 'gate_4'] as const;
  let stage5State = null;
  for (const presetId of presetIds) {
    const state = createDebugPresetState(presetId);
    const prevStage = state.gateStage;
    const prepRes = prepareNextMilestone(state);
    assert.equal(prepRes.ok, true, `${presetId} prepareNextMilestone should succeed`);
    const progressBeforeDeliver = getGateRepairProgress(state);
    const hasCategoryPart = progressBeforeDeliver.parts.some(
      (part) => part.requirement.kind === 'category'
    );
    if (hasCategoryPart) {
      assert.equal(
        progressBeforeDeliver.ready,
        false,
        `${presetId} category stage must require explicit delivery before ready`
      );
      for (const part of progressBeforeDeliver.parts) {
        if (part.requirement.kind === 'category' && !part.deliveredComplete) {
          assert.equal(deliverGateRepairPart(state, part.index).ok, true);
        }
      }
    }
    assert.equal(getGateRepairProgress(state).ready, true, `${presetId} should be ready to repair`);
    const repairRes = repairGateStage(state);
    assert.equal(repairRes.ok, true, `${presetId} repairGateStage should succeed`);
    assert.equal(state.gateStage, prevStage + 1);
    if (state.gateStage === 5) {
      assert.equal(state.end, false);
      stage5State = state;
    }
  }
  assert.ok(stage5State);
  assert.equal(prepareNextMilestone(stage5State).ok, true);
  assert.equal(getGateRepairProgress(stage5State).ready, true);
  assert.equal(repairGateStage(stage5State).ok, true);
  assert.equal(stage5State.gateStage, GATE_MAX_STAGE);
  assert.equal(stage5State.end, true);

  // 倉庫・棚が満杯のときは grantItemOrDock により容量超過せず overflowDock へ入り、回収・納品後に修復できること
  const fullState = createDebugPresetState('gate_3');
  const stage4Part = getGateRepairProgress(fullState).parts[0];
  const stage4TargetId = stage4Part.matchingItemIds[0];
  const stage4Shortage = Math.max(0, stage4Part.required - stage4Part.current);
  assert.ok(stage4Shortage > 0);
  const fillerIds: string[] = [];
  for (const item of ITEMS) {
    if (getStorageUsed(fullState) >= getStorageCapacity(fullState)) break;
    if (
      !stage4Part.matchingItemIds.includes(item.id) &&
      !fullState.inv[item.id] &&
      !fullState.shelf.some((s) => s.id === item.id)
    ) {
      fullState.inv[item.id] = 1;
      fillerIds.push(item.id);
    }
  }
  assert.equal(getStorageUsed(fullState), getStorageCapacity(fullState));
  assert.equal(fullState.shelf.every((s) => s.id !== null), true);

  const prepFull = prepareNextMilestone(fullState);
  assert.equal(prepFull.ok, true);
  assert.equal(getStorageUsed(fullState), getStorageCapacity(fullState));
  assert.equal(fullState.overflowDock[stage4TargetId], stage4Shortage);
  assert.equal(discardInventoryItem(fullState, fillerIds[0]).ok, true);
  assert.equal(claimAllOverflowDock(fullState).ok, true);
  assert.equal(getGateRepairProgress(fullState).ready, false);
  assert.equal(deliverGateRepairPart(fullState, 0).ok, true);
  assert.equal(getGateRepairProgress(fullState).ready, true);
  assert.equal(repairGateStage(fullState).ok, true);
  assert.equal(fullState.gateStage, 4);

  // Stage 6 クリア後: 大宴会未達成時は準備資金・3品付与し、達成後は不可になること
  const banquetState = createDebugPresetState('gate_5_clear');
  banquetState.cr = 1000;
  const banquetPrep = prepareNextMilestone(banquetState);
  assert.equal(banquetPrep.ok, true);
  assert.ok(banquetState.cr >= BONUS_BANQUET_CONFIG.cost);
  const banquetProg = getBonusBanquetProgress(banquetState);
  assert.equal(banquetProg.unlocked, true);
  assert.equal(banquetProg.hasDeliverableItems, true);
  assert.equal(payBonusBanquet(banquetState, true).ok, true);
  for (const req of BONUS_BANQUET_CONFIG.requiredItems) {
    assert.equal(deliverBonusBanquetItem(banquetState, req.itemId).ok, true);
  }
  assert.equal(getBonusBanquetProgress(banquetState).cleared, true);
  const clearedPrep = prepareNextMilestone(banquetState);
  assert.equal(clearedPrep.ok, false);
});

// ===========================================================================
// 4. リソース操作（CR/EXP加算、EN全回復、賑わいMAX）
// ===========================================================================
test('デバッグリソース操作: CR加算・EXP加算・EN全回復・賑わいMAX', () => {
  const state = createDefaultState();
  state.lv.reactor = 2;
  state.en = 5;
  state.bustle = 12;

  assert.equal(debugAddCredits(state, 50000).ok, true);
  assert.equal(state.cr, 53000);
  assert.equal(debugAddCredits(state, 0).ok, false);

  const tpRes = debugAddTp(state, 250);
  assert.equal(tpRes.ok, true);
  assert.equal(state.dayWorkshopTp, 0);
  assert.equal(state.workshopLevel, 4);
  assert.equal(state.workshopExp, 10); // 250 - (30 + 50 + 70 + 90) = 10
  assert.deepEqual(state.workshopGrowthCounts, {
    enEfficiency: 1,
    successRate: 1,
    mutationRate: 1,
    reputation: 1,
  });
  assert.match(tpRes.toast ?? '', /工房EXP \+250 を付与しました（工房Lv0→4）/);
  assert.equal(debugAddTp(state, -10).ok, false);

  assert.equal(debugRestoreEnergy(state).ok, true);
  assert.equal(state.en, getDailyEnergyMax(state));

  assert.equal(debugMaxBustle(state).ok, true);
  assert.equal(state.bustle, BUSTLE_CONFIG.bustleMax);
  assert.ok(state.boomDaysLeft >= BUSTLE_CONFIG.bustleBoomDurationDays[0]);
});

// ===========================================================================
// 5. デバッグUI表示切り替え（有効時のみヘッダー・ドロワー・モーダルに表示）
// ===========================================================================
test('デバッグUI: debugEnabled に応じたヘッダー・ドロワー・モーダル表示', () => {
  const state = createDefaultState();
  const headerEl = createMockDialog();
  const drawerEl = createMockDialog();
  const dialogEl = createMockDialog();

  // 無効時
  renderHeaderTop(headerEl as unknown as HTMLElement, state, createUiState({ debugEnabled: false }));
  assert.doesNotMatch(headerEl.innerHTML, /open-debug-modal/);
  renderDrawer(drawerEl as unknown as HTMLDialogElement, state, createUiState({ debugEnabled: false }));
  assert.doesNotMatch(drawerEl.innerHTML, /open-debug-modal/);

  // 有効時（memoryOnly=true）
  renderHeaderTop(
    headerEl as unknown as HTMLElement,
    state,
    createUiState({ debugEnabled: true, debugMemoryOnly: true })
  );
  assert.match(headerEl.innerHTML, /data-action="open-debug-modal"/);
  assert.match(headerEl.innerHTML, /is-memory-only/);

  renderDrawer(
    drawerEl as unknown as HTMLDialogElement,
    state,
    createUiState({ debugEnabled: true, debugMemoryOnly: true })
  );
  assert.match(drawerEl.innerHTML, /保存OFF（メモリ専用動作中）/);
  assert.match(drawerEl.innerHTML, /data-action="open-debug-modal"/);

  openDebugDialog(dialogEl as unknown as HTMLDialogElement, state, true);
  assert.equal(dialogEl.open, true);
  assert.equal(dialogEl.dataset.debugModal, '1');
  for (const preset of DEBUG_PRESETS) {
    assert.match(dialogEl.innerHTML, new RegExp(`data-preset="${preset.id}"`));
  }
  assert.match(dialogEl.innerHTML, /data-action="debug-prepare-milestone"/);
  assert.match(dialogEl.innerHTML, /data-action="debug-add-cr"/);
  assert.match(dialogEl.innerHTML, /data-action="debug-add-tp"[^>]*>\+100 EXP/);
  assert.match(dialogEl.innerHTML, /data-action="debug-add-tp"[^>]*>\+1,000 EXP/);
  assert.match(dialogEl.innerHTML, /data-action="debug-restore-en"/);
  assert.match(dialogEl.innerHTML, /data-action="debug-max-bustle"/);
});
