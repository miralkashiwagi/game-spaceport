import test from 'node:test';
import assert from 'node:assert/strict';

import { BUSTLE_CONFIG, DEBT_CONFIG, SCRAP_PRODUCER_MAX_COUNT } from '../src/config/balance.ts';
import { AUTO_PRODUCERS, getItem } from '../src/data/registry.ts';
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
import { repairGateStage, repayDebt } from '../src/engine/actions.ts';
import {
  canRepairGateStage,
  getDailyEnergyMax,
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
import type { UiState } from '../src/types.ts';
import { openDebugDialog } from '../src/ui/modals.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderHeaderTop } from '../src/ui/renderHeader.ts';

function createUiState(overrides: Partial<UiState> = {}): UiState {
  return {
    prepTab: 'shop',
    marketVenue: 'lobby',
    lastMarketVisitDay: null,
    drawerOpen: false,
    dexFilter: 'all',
    sourceFilter: 'all',
    analysisFilter: 'all',
    resetArmed: false,
    displayCredits: 1000,
    closedSections: {},
    lastDaySummary: null,
    soldFlashUntil: {},
    muted: false,
    ...overrides,
  };
}

function createMockTarget() {
  return {
    innerHTML: '',
    open: false,
    dataset: {} as Record<string, string>,
    parentElement: {
      setAttribute() {},
      style: {} as Record<string, string>,
    },
    showModal() {
      this.open = true;
    },
    querySelector() {
      return null;
    },
  };
}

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

test('各プリセットの進行帯固有要件（借金・店舗・設備・サルベージ・ストーリー）を検証', () => {
  const debtMid = createDebugPresetState('debt_mid');
  assert.equal(debtMid.day, 18);
  assert.equal(debtMid.debt, 5000);
  assert.ok(debtMid.debt < DEBT_CONFIG.total);
  assert.equal(debtMid.debtCleared, false);
  assert.equal(debtMid.cr, 1200);
  assert.equal(debtMid.lv.shelf, 0);
  assert.equal(debtMid.lv.store, 1);
  assert.equal(debtMid.autoProducers.hydroponic, 2);
  assert.equal(debtMid.salvageCounts.f1, 17);
  assert.equal(isRebuildUnlocked(debtMid, 'food_r1_base'), true);
  assert.equal(isMorningAutoUnlocked(debtMid, 'gad_r1_base'), true);
  for (const beatId of [
    'opening',
    'first_day_end',
    'first_auto_supply',
    'first_rebuild_unlock',
  ] as const) {
    assert.ok(debtMid.seenStories.includes(beatId));
  }

  const debtOverdue = createDebugPresetState('debt_overdue');
  assert.equal(debtOverdue.day, 31);
  assert.ok(debtOverdue.day > debtOverdue.debtDueDay);
  assert.equal(debtOverdue.debt, 4000);
  assert.equal(debtOverdue.debtCleared, false);
  assert.equal(debtOverdue.cr, 1500);
  assert.equal(debtOverdue.lv.shelf, 1);
  assert.equal(debtOverdue.lv.store, 2);
  assert.equal(debtOverdue.autoProducers.hydroponic, 2);
  assert.equal(debtOverdue.autoProducers.solar, 1);
  assert.equal(debtOverdue.tpLv.techCraft, 1);
  assert.equal(debtOverdue.salvageCounts.f1, 19);
  let seed = 42;
  const deterministicRng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const overdueRuntime = createRuntimeState();
  assert.equal(startBusinessDay(debtOverdue, overdueRuntime, deterministicRng), true);
  const overdueSummary = skipBusinessDay(debtOverdue, overdueRuntime, deterministicRng);
  assert.ok(overdueSummary);
  assert.ok(overdueSummary.revenue > 0);
  assert.ok((overdueSummary.overdueDebtDeducted ?? 0) > 0);
  assert.ok((overdueSummary.overdueDebtInterest ?? 0) > 0);

  const debtCleared = createDebugPresetState('debt_cleared');
  assert.equal(debtCleared.day, 22);
  assert.equal(debtCleared.debtCleared, true);
  assert.equal(debtCleared.debtRepaidOnDay, 22);
  assert.equal(debtCleared.debt, 0);
  assert.equal(debtCleared.gateStage, 0);
  assert.equal(debtCleared.traderBeacon, true);
  assert.equal(debtCleared.unlockedShops.bio, false);
  assert.equal(debtCleared.autoProducers.hydroponic, 2);
  assert.equal(debtCleared.autoProducers.solar, 1);
  assert.equal(isSalvageZoneUnlocked(debtCleared, 'f2'), true);
  assert.ok(debtCleared.seenStories.includes('debt_cleared'));

  const gate1 = createDebugPresetState('gate_1');
  assert.equal(gate1.day, 97);
  assert.equal(gate1.gateStage, 1);
  assert.equal(gate1.unlockedShops.bio, true);
  assert.equal(gate1.unlockedShops.defense, false);
  assert.equal(gate1.autoProducers.hydroponic, 5);
  assert.equal(gate1.autoProducers.solar, 5);
  assert.equal(gate1.autoProducers.scrap, 1);
  assert.ok(gate1.seenStories.includes('gate_stage_1'));

  const gate2 = createDebugPresetState('gate_2');
  assert.equal(gate2.day, 202);
  assert.equal(gate2.gateStage, 2);
  assert.equal(gate2.unlockedShops.defense, true);
  assert.equal(gate2.lv.drone, 1);
  assert.equal(gate2.autoProducers.scrap, SCRAP_PRODUCER_MAX_COUNT);
  assert.equal(gate2.autoProducers.nano, 2);
  assert.ok(gate2.seenStories.includes('gate_stage_2'));

  const gate3 = createDebugPresetState('gate_3');
  assert.equal(gate3.day, 273);
  assert.equal(gate3.gateStage, 3);
  assert.equal(gate3.unlockedShops.deepSpace, true);
  assert.equal(gate3.tpLv.techCraft, 27);
  assert.equal(gate3.autoProducers.scrap, SCRAP_PRODUCER_MAX_COUNT);
  assert.equal(isSalvageZoneUnlocked(gate3, 'f3'), true);
  assert.ok(gate3.seenStories.includes('gate_stage_3'));

  const gate4 = createDebugPresetState('gate_4');
  assert.equal(gate4.day, 341);
  assert.equal(gate4.gateStage, 4);
  assert.equal(gate4.lv.shelf, 4);
  assert.equal(gate4.lv.store, 6);
  for (const producer of AUTO_PRODUCERS) {
    assert.equal(gate4.autoProducers[producer.id], producer.maxCount);
  }
  assert.equal(gate4.tpLv.techCraft, 50);
  assert.ok(gate4.salvageCounts.f3 > 0);
  assert.ok(gate4.seenStories.includes('gate_stage_4'));

  const gate5 = createDebugPresetState('gate_5_clear');
  assert.equal(gate5.day, 453);
  assert.equal(gate5.gateStage, 5);
  assert.equal(gate5.end, true);
  assert.equal(gate5.clearDay, 452);
  for (const producer of AUTO_PRODUCERS) {
    assert.equal(gate5.autoProducers[producer.id], producer.maxCount);
  }
  for (const keyId of ['food_f3_mut', 'med_f3_mut', 'gad_f3_mut', 'arm_f3_mut']) {
    assert.equal(gate5.disc[keyId], 1);
  }
  assert.equal(gate5.seenStories.length, STORY_BEATS.length);
});

// ===========================================================================
// 3. prepareNextMilestone（借金完済・Stage 1〜5 修復準備）
// ===========================================================================
test('prepareNextMilestone: 借金返済中およびゲート Stage 0〜4 から修復可能状態になり実行成功する', () => {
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

  // ゲート Stage 0 -> 1 -> 2 -> 3 -> 4 -> 5
  const presetIds = ['debt_cleared', 'gate_1', 'gate_2', 'gate_3', 'gate_4'] as const;
  for (const presetId of presetIds) {
    const state = createDebugPresetState(presetId);
    const prevStage = state.gateStage;
    const prepRes = prepareNextMilestone(state);
    assert.equal(prepRes.ok, true, `${presetId} prepareNextMilestone should succeed`);
    assert.equal(canRepairGateStage(state), true, `${presetId} should be ready to repair`);
    const repairRes = repairGateStage(state);
    assert.equal(repairRes.ok, true, `${presetId} repairGateStage should succeed`);
    assert.equal(state.gateStage, prevStage + 1);
  }

  // 倉庫満杯でも不足パーツが付与されて修復できること
  const fullState = createDebugPresetState('gate_3');
  while (getStorageUsed(fullState) < getStorageCapacity(fullState)) {
    const fillerId = `food_g_base`;
    if (!fullState.inv[fillerId] && !fullState.shelf.some((s) => s.id === fillerId)) {
      fullState.inv[fillerId] = 1;
    } else {
      break;
    }
  }
  const prepFull = prepareNextMilestone(fullState);
  assert.equal(prepFull.ok, true);
  assert.equal(canRepairGateStage(fullState), true);
  assert.equal(repairGateStage(fullState).ok, true);
  assert.equal(fullState.gateStage, 4);

  // クリア済み
  const clearedState = createDebugPresetState('gate_5_clear');
  const clearedPrep = prepareNextMilestone(clearedState);
  assert.equal(clearedPrep.ok, false);
});

// ===========================================================================
// 4. リソース操作（CR/TP加算、EN全回復、賑わいMAX）
// ===========================================================================
test('デバッグリソース操作: CR加算・TP加算・EN全回復・賑わいMAX', () => {
  const state = createDefaultState();
  state.lv.reactor = 2;
  state.en = 5;
  state.bustle = 12;

  assert.equal(debugAddCredits(state, 50000).ok, true);
  assert.equal(state.cr, 53000);
  assert.equal(debugAddCredits(state, 0).ok, false);

  assert.equal(debugAddTp(state, 250).ok, true);
  assert.equal(state.tp, 250);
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
  const headerEl = createMockTarget();
  const drawerEl = createMockTarget();
  const dialogEl = createMockTarget();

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
  assert.match(dialogEl.innerHTML, /data-action="debug-add-tp"/);
  assert.match(dialogEl.innerHTML, /data-action="debug-restore-en"/);
  assert.match(dialogEl.innerHTML, /data-action="debug-max-bustle"/);
});
