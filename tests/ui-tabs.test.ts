import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BONUS_BANQUET_CONFIG,
  GATE_MAX_STAGE,
  GATE_STAGES,
  SALVAGE_CONFIG,
  SHOP_CONFIG,
  SUPPLY_CONFIG,
  WORKSHOP_LEVEL_CONFIG,
} from '../src/config/balance.ts';
import { getItem } from '../src/data/registry.ts';
import {
  DEBT_DRONE_OVERDUE_LINES,
  OWNER_SCAVENGE_LINES,
  getDebtDroneEarlyClearLine,
} from '../src/data/stories.ts';
import {
  deliverBonusBanquetItem,
  deliverGateRepairPart,
  payBonusBanquet,
  payGateRepairCredits,
  repairGateStage,
  repayDebt,
} from '../src/engine/actions.ts';
import { createDroneRuleHistory } from '../src/engine/droneRuleHistory.ts';
import {
  buildGateCompleteStats,
  formatWorkshopGrowthItems,
  getSalvageDurationDays,
  getTraderReferenceBuyPrice,
} from '../src/engine/selectors.ts';
import { createRuntimeState, finishBusinessDay } from '../src/engine/simulation.ts';
import { createDefaultState } from '../src/engine/state.ts';
import { formatPercentValue as sharedFormatPercentValue } from '../src/shared/format.ts';
import type { ActionResult } from '../src/types.ts';
import { renderSoldProgress, resolveNewsDisplayInfo } from '../src/ui/components.ts';
import { formatNumber, formatPercentValue as uiFormatPercentValue } from '../src/ui/format.ts';
import { getGatePanelTitle } from '../src/ui/gatePanel.ts';
import {
  MODAL_IDENTITY_DATASET_KEYS,
  clearDialogContext,
} from '../src/ui/modals/base.ts';
import { renderGateContentHtml } from '../src/ui/gatePanel.ts';
import { openGateDialog, openWorkshopStatusDialog } from '../src/ui/modals/gate.ts';
import { openDexDetailDialog } from '../src/ui/modals/item.ts';
import { createDayResultModalPayload, openInfoDialog } from '../src/ui/modals/story.ts';
import { renderDexViewHtml, renderItemSource } from '../src/ui/renderDex.ts';
import { renderDrawer } from '../src/ui/renderDrawer.ts';
import { renderAutoProducerListHtml, renderFacilitiesLeftPaneHtml, renderFacilityListHtml } from '../src/ui/renderFacilities.ts';
import { renderHeaderTop, renderNewsTicker, renderPrepTabs } from '../src/ui/renderHeader.ts';
import { renderMain } from '../src/ui/renderMain.ts';
import {
  enterMarketTab,
  getUnlockedMarketVenues,
  renderMarketViewHtml,
  resolveInitialMarketVenue,
} from '../src/ui/renderMarket.ts';
import { createClickActionDispatcher, type ActionDeps } from '../src/app/actionHandlers.ts';
import type { AppContext } from '../src/app/context.ts';
import { createGameLoopController } from '../src/app/gameLoop.ts';
import { getActiveInfoModal, type ModalController } from '../src/app/modalController.ts';
import { renderSalvageViewHtml } from '../src/ui/renderSalvage.ts';
import { createMockClassListTarget, createMockDialog, createUiState } from './helpers.ts';

// ===========================================================================
// 1. ヘッダー・ニュース・5タブ
// ===========================================================================
test('ヘッダー: ゲート修復ピル(借金→GATE 0/6〜6/6)、期日/超過、4ステートニュース、5タブを検証', () => {
  const headerEl = createMockClassListTarget();
  const uiState = createUiState();
  const state = createDefaultState();

  // 借金状態＆期日表示
  state.day = 2;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /借金 10,000/);
  assert.match(headerEl.innerHTML, /返済期日：Day 30 \/ 残り28日/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  // 借金完済可能コールアウト（準備中は表示、営業中は非表示）
  state.cr = 10000;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /完済可能!/);
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  assert.doesNotMatch(headerEl.innerHTML, /完済可能!/);

  // 期日超過中コールアウト（営業中は非表示）＆ミニゲージ非表示確認
  const overdueState = createDefaultState();
  overdueState.day = 31;
  overdueState.cr = 2000;
  renderHeaderTop(headerEl as unknown as HTMLElement, overdueState, uiState);
  assert.match(headerEl.innerHTML, /rank-callout[^>]*>期日超過中/);
  assert.doesNotMatch(headerEl.innerHTML, /rank-mini-bar|rank-mini-fill/);
  renderHeaderTop(headerEl as unknown as HTMLElement, overdueState, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  // ゲート修復: 納品可能 & 修復可能! コールアウト優先
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.cr = 0;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  state.inv.gad_r1_mid = 1;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /rank-callout is-subtle[^>]*>納品可能/);
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);

  state.cr = GATE_STAGES[0].cost;
  state.inv.food_r1_mid = 5;
  state.inv.gad_r1_mid = 5;
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
  assert.match(headerEl.innerHTML, /rank-callout[^>]*>修復可能!/);
  renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState, true);
  assert.doesNotMatch(headerEl.innerHTML, /rank-callout/);
  delete state.inv.food_r1_mid;
  delete state.inv.gad_r1_mid;

  // ゲート修復 0/6〜6/6
  for (const stage of [0, 1, 2, 3, 4, 5, 6] as const) {
    state.gateStage = stage;
    renderHeaderTop(headerEl as unknown as HTMLElement, state, uiState);
    assert.match(headerEl.innerHTML, new RegExp(`GATE ${stage}/${GATE_MAX_STAGE}`));
  }

  // 4ステートニュースティッカー
  const ticker = createMockClassListTarget();
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【通常】/);
  assert.equal(ticker.classes.has('is-calm'), true);

  state.news = 'pirate_fleet';
  state.newsPhase = 'rumor';
  state.newsDaysLeft = 2;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【うわさ】/);
  assert.match(ticker.innerHTML, /あと2日/);
  assert.equal(ticker.classes.has('is-rumor'), true);

  state.newsPhase = 'active';
  state.newsDaysLeft = 3;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【特需】/);
  assert.equal(ticker.classes.has('is-active'), true);

  state.news = 'rich_cruiser_visit';
  state.newsPhase = 'surprise';
  state.newsDaysLeft = 1;
  renderNewsTicker(ticker as unknown as HTMLElement, state);
  assert.match(ticker.innerHTML, /【突発】/);
  assert.equal(ticker.classes.has('is-surprise'), true);
  assert.equal(ticker.classes.has('is-rare'), false);

  // 5タブ（探査機 初期解放、店頭 ドック未回収ドット）
  const tabsEl = createMockClassListTarget();
  const fresh = createDefaultState();
  renderPrepTabs(tabsEl as unknown as HTMLElement, fresh, uiState, false);
  assert.match(tabsEl.innerHTML, /data-tab="shop"/);
  assert.match(tabsEl.innerHTML, /data-tab="market"/);
  assert.match(tabsEl.innerHTML, /data-tab="salvage"[\s\S]*?探査機/);
  assert.doesNotMatch(tabsEl.innerHTML, /data-tab="salvage"[^>]*disabled/);
  assert.match(tabsEl.innerHTML, /data-tab="facility"/);
  assert.match(tabsEl.innerHTML, /data-tab="dex"/);
  const shopButtonBefore = tabsEl.innerHTML.match(/<button[^>]*data-tab="shop"[\s\S]*?<\/button>/)?.[0] ?? '';
  assert.ok(shopButtonBefore.length > 0);
  assert.doesNotMatch(shopButtonBefore, /tab-dot/);

  fresh.overflowDock.food_g_base = 1;
  renderPrepTabs(tabsEl as unknown as HTMLElement, fresh, uiState, false);
  const shopButtonAfter = tabsEl.innerHTML.match(/<button[^>]*data-tab="shop"[\s\S]*?<\/button>/)?.[0] ?? '';
  assert.match(shopButtonAfter, /tab-dot/);

  // 探査機ドット: 0機派遣＆資金有で点灯、1機以上派遣中で消灯
  const getTabBtn = (tab: string): string =>
    tabsEl.innerHTML.match(new RegExp(`<button[^>]*data-tab="${tab}"[\\s\\S]*?<\\/button>`))?.[0] ?? '';
  const dotState = createDefaultState();
  dotState.cr = 500;
  renderPrepTabs(tabsEl as unknown as HTMLElement, dotState, uiState, false);
  assert.match(getTabBtn('salvage'), /tab-dot/);
  dotState.salvageMissions.push({
    id: 'm1',
    zoneId: 'f1',
    policy: 'normal',
    targetItemId: null,
    autoDispatch: false,
    launchedDay: 1,
    arrivalDay: 2,
  });
  renderPrepTabs(tabsEl as unknown as HTMLElement, dotState, uiState, false);
  assert.doesNotMatch(getTabBtn('salvage'), /tab-dot/);

  // 設備ドット: 借金中は消灯、完済後に新解禁(drone)購入可能で点灯、通常設備は3倍余剰で点灯
  dotState.cr = 100000;
  renderPrepTabs(tabsEl as unknown as HTMLElement, dotState, uiState, false);
  assert.doesNotMatch(getTabBtn('facility'), /tab-dot/);

  dotState.debt = 0;
  dotState.debtCleared = true;
  dotState.cr = 20000; // drone 解放直後に必要額ちょうどで点灯
  renderPrepTabs(tabsEl as unknown as HTMLElement, dotState, uiState, false);
  assert.match(getTabBtn('facility'), /tab-dot/);

  dotState.lv.drone = 1;
  dotState.cr = 2000; // 余剰不足で消灯
  renderPrepTabs(tabsEl as unknown as HTMLElement, dotState, uiState, false);
  assert.doesNotMatch(getTabBtn('facility'), /tab-dot/);

  dotState.cr = 3000; // hydroponic (1,000 CR) の3倍余剰で点灯
  renderPrepTabs(tabsEl as unknown as HTMLElement, dotState, uiState, false);
  assert.match(getTabBtn('facility'), /tab-dot/);
});

// ===========================================================================
// 2. 市場・定期行商・ドック未回収ロック
// ===========================================================================
test('市場: 行商ビーコン/カウントダウン/船長セリフ、未契約店舗契約金、ドック未回収ロックを検証', () => {
  const state = createDefaultState();
  state.cr = 50000;
  const uiState = createUiState({ prepTab: 'market', marketVenue: 'lobby' });

  const lobbyInitial = renderMarketViewHtml(state, uiState);
  assert.match(lobbyInitial, /data-action="install-trader-beacon"/);
  assert.match(lobbyInitial, /毎日入荷/);
  assert.match(lobbyInitial, /在庫 15/);
  assert.doesNotMatch(lobbyInitial, /15\/15/);
  for (const shop of SHOP_CONFIG.filter((s) => s.id !== 'junk')) {
    assert.match(lobbyInitial, new RegExp(`data-action="unlock-shop" data-shop-id="${shop.id}"`));
  }

  // 在庫0の商品は SOLD OUT 表示＆購入ボタン disabled
  state.marketStock.food_r1_base = 0;
  const junkSoldOutHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(junkSoldOutHtml, /SOLD OUT/);
  assert.match(junkSoldOutHtml, /data-action="buy" data-id="food_r1_base" data-qty="1" disabled/);
  state.marketStock.food_r1_base = 15;

  // ビーコン設置直後（初回翌朝入港待ち）
  state.traderBeacon = true;
  state.trader.arrivalCount = 0;
  state.day = 2;
  state.trader.nextArrivalDay = 3;
  const firstPendingLobbyHtml = renderMarketViewHtml(state, uiState);
  assert.match(firstPendingLobbyHtml, /定期行商ビーコン稼働中/);
  assert.match(firstPendingLobbyHtml, /初回は翌朝に入港予定（2回目以降は/);
  assert.match(firstPendingLobbyHtml, /初回 翌朝入港/);
  assert.doesNotMatch(firstPendingLobbyHtml, /次回あと1日/);
  const firstPendingDetailHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'trader' })
  );
  assert.match(firstPendingDetailHtml, /初回は翌朝に入港予定です。（2回目以降は/);

  // ビーコン稼働中カウントダウン（通常）
  state.trader.nextArrivalDay = 5;
  state.day = 2;
  const countdownHtml = renderMarketViewHtml(state, uiState);
  assert.match(countdownHtml, /定期行商ビーコン稼働中/);
  assert.match(countdownHtml, /次回あと3日/);

  // 行商入港中の船長セリフバナー
  state.trader.route = 'e1';
  state.trader.activeRoutes = ['e1'];
  state.trader.stock = { food_e1_base: 8 };
  state.trader.prices = { food_e1_base: 100 };
  const arrivedHtml = renderMarketViewHtml(state, uiState);
  assert.match(arrivedHtml, /定期行商 入港中【外縁便】/);
  assert.match(arrivedHtml, /「[^」]+」/);

  // ドック未回収ロック表示（新規商品は disabled、棚・倉庫にある商品は購入可）
  state.overflowDock.food_g_base = 1;
  state.inv.med_r1_base = 1;
  const lockedHtml = renderMarketViewHtml(
    state,
    createUiState({ prepTab: 'market', marketVenue: 'junk' })
  );
  assert.match(lockedHtml, /一時保管ドックに未回収品があります/);
  assert.match(lockedHtml, /新規商品の仕入れはロックされます（陳列棚・倉庫にある商品は購入可）/);
  assert.match(lockedHtml, /data-action="buy" data-id="food_r1_base" data-qty="1" disabled/);
  assert.match(lockedHtml, /data-action="buy" data-id="food_r1_base" data-qty="10" disabled/);
  assert.match(lockedHtml, /data-action="buy" data-id="med_r1_base" data-qty="1">/);

  // 初期表示店舗の自動選択
  const fresh = createDefaultState();
  assert.deepEqual(getUnlockedMarketVenues(fresh), ['junk']);
  assert.equal(resolveInitialMarketVenue(fresh), 'junk');
  enterMarketTab(fresh, uiState);
  assert.equal(uiState.marketVenue, 'junk');
});

// ===========================================================================
// 3. 探査機タブUI
// ===========================================================================
test('探査機: 探索Lv表示・宙域/派遣中ペイン分離・レイアウトシフト防止(深層/枠満杯)・待機中/探索中表示を検証', () => {
  const state = createDefaultState();
  const html = renderSalvageViewHtml(state);
  assert.match(html, /探索Lv[\s\S]*?1[\s\S]*?\/ 20/);
  assert.doesNotMatch(html, /持ち帰り倍率/);
  assert.match(html, /派遣中 0\/1機/);
  assert.match(html, /派遣中の探査機（0\/1）/);
  assert.match(html, /salvage-exp-progress/);

  // 未派遣時: 探索方針は操作可能、派遣中カード・自動再派遣トグル・深層注記は表示されない
  assert.match(
    html,
    /<button type="button" class="seg-toggle" role="switch" aria-label="探索方針（深層スキャン）" aria-checked="false" data-action="set-salvage-policy" data-zone="f1" data-policy="deep">/
  );
  assert.match(html, /class="seg-toggle-opt is-on is-active" aria-hidden="true">通常回収<\/span>/);
  assert.match(html, /data-action="dispatch-salvage" data-zone="f1"[^>]*>近宙域へ派遣/);
  assert.doesNotMatch(html, /salvage-active-list/);
  assert.doesNotMatch(html, /salvage-active-status/);
  assert.doesNotMatch(html, /data-action="toggle-salvage-auto"/);
  assert.doesNotMatch(html, /深層スキャン時は狙い指定なし/);

  // 宙域カード内レイアウト順: 宙域名 → 探索方針 → 狙うアイテム → 該当宙域の派遣ボタン → 次宙域見出し
  const f1NameIdx = html.indexOf('<b>近宙域</b>');
  const f1PolicyIdx = html.indexOf('data-action="set-salvage-policy" data-zone="f1"');
  const f1TargetIdx = html.indexOf('data-action="set-salvage-target" data-zone="f1"');
  const f1DispatchIdx = html.indexOf('data-action="dispatch-salvage" data-zone="f1"');
  const f2HeadIdx = html.indexOf('中宙域</b>');
  assert.ok(f1NameIdx >= 0);
  assert.ok(f1NameIdx < f1PolicyIdx);
  assert.ok(f1PolicyIdx < f1TargetIdx);
  assert.ok(f1TargetIdx < f1DispatchIdx);
  assert.ok(f1DispatchIdx < f2HeadIdx);
  assert.match(
    html,
    /<div class="salvage-policy-row">\s*<div class="salvage-policy-head">\s*<span class="salvage-control-label">探索方針<\/span>\s*<small class="salvage-policy-summary">[^<]+<\/small>\s*<\/div>\s*<button type="button" class="seg-toggle"/
  );

  // 発見済みターゲット選択
  state.salvageDiscovered.food_f1_base = 1;
  state.salvageTargets.f1 = 'food_f1_base';
  assert.match(
    renderSalvageViewHtml(state),
    /data-item-id="food_f1_base"[^>]*aria-pressed="true"[^>]*>漂流非常食缶/
  );

  // 探索Lv10 (EXP=193) でも中宙域未帰還なら深宙域ロック、中宙域1回帰還で解放
  state.salvageExp = 193;
  assert.match(
    renderSalvageViewHtml(state),
    /中宙域から1回帰還で解放（探索Lv 10 達成済）/
  );
  state.salvageReturnedCounts.f2 = 1;

  // probe Lv2 (3枠)、f1に2機派遣中（1機目自動再派遣ON・2機目深層スキャンOFF）、f2深層未派遣
  state.lv.probe = 2;
  state.salvagePolicies.f2 = 'deep';
  state.salvageMissions.push(
    {
      id: 'm1',
      zoneId: 'f1',
      policy: 'normal',
      targetItemId: 'food_f1_base',
      autoDispatch: true,
      launchedDay: 1,
      arrivalDay: 2,
    },
    {
      id: 'm2',
      zoneId: 'f1',
      policy: 'deep',
      targetItemId: null,
      autoDispatch: false,
      launchedDay: 1,
      arrivalDay: 2,
    }
  );
  const dispatchedViewHtml = renderSalvageViewHtml(state);
  const missionsSplitIdx = dispatchedViewHtml.indexOf('aria-label="派遣中の探査機"');
  assert.ok(missionsSplitIdx > 0);
  const dispatchPaneHtml = dispatchedViewHtml.slice(0, missionsSplitIdx);
  const missionsPaneHtml = dispatchedViewHtml.slice(missionsSplitIdx);

  // 宙域カードは新規派遣専用（派遣中カード/トグル/キャンセルなし、ヘッダに派遣中チップのみ維持）
  assert.match(dispatchPaneHtml, /探索Lv[\s\S]*?10[\s\S]*?\/ 20/);
  assert.match(dispatchPaneHtml, /派遣中 2\/3機/);
  assert.match(dispatchPaneHtml, /派遣中 2機/);
  assert.doesNotMatch(dispatchPaneHtml, /salvage-active-list|salvage-active-status/);
  assert.doesNotMatch(dispatchPaneHtml, /data-action="toggle-salvage-auto"/);
  assert.doesNotMatch(dispatchPaneHtml, /data-action="cancel-salvage"/);
  assert.match(dispatchPaneHtml, /data-action="dispatch-salvage" data-zone="f1"/);
  assert.match(dispatchPaneHtml, /data-action="dispatch-salvage" data-zone="f2"/);
  assert.match(dispatchPaneHtml, /data-action="dispatch-salvage" data-zone="f3"/);
  assert.match(dispatchPaneHtml, /data-action="set-salvage-policy" data-zone="f1"/);
  assert.match(dispatchPaneHtml, /data-action="set-salvage-target" data-zone="f1"/);
  assert.doesNotMatch(dispatchPaneHtml, /data-action="set-salvage-policy" data-zone="f1"[^>]*disabled/);
  assert.doesNotMatch(dispatchPaneHtml, /data-action="set-salvage-target" data-zone="f1"[^>]*disabled/);

  // 派遣中の探査機ペインに1機=1ミニカード（識別子・探索内容・自動再派遣トグル）が集約される
  assert.match(missionsPaneHtml, /<b>近宙域 探査機1<\/b>/);
  assert.match(missionsPaneHtml, /<b>近宙域 探査機2<\/b>/);
  assert.match(missionsPaneHtml, /<span class="status-chip">通常回収<\/span>/);
  assert.match(missionsPaneHtml, /<span class="status-chip is-warn">深層スキャン<\/span>/);
  assert.match(missionsPaneHtml, /狙い: 漂流非常食缶/);
  assert.match(
    missionsPaneHtml,
    /role="switch"[^>]*aria-label="近宙域 探査機1 自動再派遣"[^>]*aria-checked="true"[^>]*data-action="toggle-salvage-auto"[^>]*data-mission-id="m1"/
  );
  assert.match(
    missionsPaneHtml,
    /role="switch"[^>]*aria-label="近宙域 探査機2 自動再派遣"[^>]*aria-checked="false"[^>]*data-action="toggle-salvage-auto"[^>]*data-mission-id="m2"/
  );

  // 深層スキャン中の未派遣宙域(f2)でもsalvage-target-box is-disabledがDOMに残り、チップがdisabled＋注記表示
  const f2CardStart = dispatchPaneHtml.indexOf('<b>中宙域</b>');
  const f3CardStart = dispatchPaneHtml.indexOf('<b>深宙域</b>');
  assert.ok(f2CardStart > 0 && f3CardStart > f2CardStart);
  const f2CardHtml = dispatchPaneHtml.slice(f2CardStart, f3CardStart);
  assert.match(
    f2CardHtml,
    /<button type="button" class="seg-toggle" role="switch" aria-label="探索方針（深層スキャン）" aria-checked="true" data-action="set-salvage-policy" data-zone="f2" data-policy="normal">/
  );
  assert.match(f2CardHtml, /class="seg-toggle-opt is-on is-active" aria-hidden="true">深層スキャン<\/span>/);
  assert.match(f2CardHtml, /class="salvage-target-box is-disabled"/);
  assert.match(f2CardHtml, /<small class="hint salvage-target-note">深層スキャン時は狙い指定なし<\/small>/);
  assert.match(f2CardHtml, /data-action="set-salvage-target" data-zone="f2" data-item-id=""[^>]*disabled/);
  assert.doesNotMatch(missionsPaneHtml, /data-action="toggle-salvage-auto" data-zone="f2"/);

  // ゲート4段階目で深宙域所要日数が 3日 -> 2日 に短縮表示されること
  state.gateStage = 3;
  assert.equal(getSalvageDurationDays(state, 'f3'), 3);
  assert.match(renderSalvageViewHtml(state), /<b>深宙域<\/b>[\s\S]*?所要 3日/);

  state.gateStage = 4;
  assert.equal(getSalvageDurationDays(state, 'f3'), 2);
  assert.match(renderSalvageViewHtml(state), /<b>深宙域<\/b>[\s\S]*?所要 2日/);

  // 枠満杯 (3/3機) でも探索方針・狙うアイテムはis-disabled＆ボタンdisabledでDOM維持（レイアウトシフト防止）
  const cancelUiState = createDefaultState();
  cancelUiState.lv.probe = 2;
  cancelUiState.salvageExp = SALVAGE_CONFIG.levelThresholds[4]; // f2解放
  cancelUiState.day = 5;
  cancelUiState.salvagePolicies.f2 = 'deep';
  cancelUiState.salvageMissions = [
    {
      id: 'm1',
      zoneId: 'f1',
      policy: 'normal',
      targetItemId: null,
      autoDispatch: false,
      launchedDay: 5,
      arrivalDay: 6,
      dispatchCost: 105,
    },
    {
      id: 'm2',
      zoneId: 'f1',
      policy: 'deep',
      targetItemId: null,
      autoDispatch: true,
      autoRequeued: true,
      launchedDay: 5,
      arrivalDay: 6,
      dispatchCost: 150,
    },
    {
      id: 'm3',
      zoneId: 'f2',
      policy: 'normal',
      targetItemId: null,
      autoDispatch: false,
      launchedDay: 5,
      arrivalDay: 7,
      dispatchCost: 500,
    },
  ];
  const cancelUiHtml = renderSalvageViewHtml(cancelUiState);
  const cancelMissionsIdx = cancelUiHtml.indexOf('aria-label="派遣中の探査機"');
  const cancelLeftHtml = cancelUiHtml.slice(0, cancelMissionsIdx);
  const cancelRightHtml = cancelUiHtml.slice(cancelMissionsIdx);

  // 枠満杯時の左ペイン: is-disabled付与・全方針/狙いボタンがdisabled・派遣ボタンは枠満杯
  assert.match(cancelLeftHtml, /class="salvage-policy-row is-disabled"/);
  assert.match(cancelLeftHtml, /class="salvage-policy-summary is-disabled"/);
  assert.match(cancelLeftHtml, /class="salvage-target-box is-disabled"/);
  assert.match(cancelLeftHtml, /data-action="set-salvage-policy" data-zone="f1"[^>]*disabled/);
  assert.match(cancelLeftHtml, /data-action="set-salvage-policy" data-zone="f2"[^>]*disabled/);
  assert.match(cancelLeftHtml, /data-action="set-salvage-target" data-zone="f1" data-item-id=""[^>]*disabled/);
  assert.match(cancelLeftHtml, /深層スキャン時は狙い指定なし/);
  assert.match(cancelLeftHtml, /<button type="button" class="btn-sm salvage-dispatch-btn" disabled>枠満杯<\/button>/);
  assert.doesNotMatch(cancelLeftHtml, /data-action="cancel-salvage"/);

  // 枠満杯時の右ペイン: 待機中表示・返金ヒント・単一の「派遣キャンセル」ボタン
  assert.match(cancelRightHtml, /salvage-active-status is-standby/);
  assert.match(cancelRightHtml, /<b>近宙域 探査機1<\/b>/);
  assert.match(cancelRightHtml, /<b>近宙域 探査機2<\/b>/);
  assert.match(cancelRightHtml, /<b>中宙域<\/b>/);
  assert.match(cancelRightHtml, /<span class="status-chip is-muted">おまかせ<\/span>/);
  assert.match(cancelRightHtml, /<span class="status-chip is-warn">出発待機中<\/span>/);
  assert.match(cancelRightHtml, /<span class="status-chip is-warn">自動再派遣・出発待機中<\/span>/);
  assert.match(cancelRightHtml, /営業開始で発進・開始前なら取消可（\+105 CR 返金）/);
  assert.match(cancelRightHtml, /営業開始で発進・開始前なら取消可（\+500 CR 返金）/);
  assert.match(
    cancelRightHtml,
    /data-action="cancel-salvage" data-mission-id="m1" aria-label="近宙域 探査機1 派遣キャンセル">派遣キャンセル<\/button>/
  );
  assert.match(
    cancelRightHtml,
    /data-action="cancel-salvage" data-mission-id="m2" aria-label="近宙域 探査機2 派遣キャンセル">派遣キャンセル<\/button>/
  );
  assert.match(
    cancelRightHtml,
    /data-action="cancel-salvage" data-mission-id="m3" aria-label="中宙域 派遣キャンセル">派遣キャンセル<\/button>/
  );
  assert.equal((cancelRightHtml.match(/data-action="cancel-salvage"/g) ?? []).length, 3);

  // departed: true や前日派遣 (launchedDay < state.day) は「探索中」表示・待機中/キャンセルボタン非表示
  cancelUiState.salvageMissions = [
    {
      id: 'm1',
      zoneId: 'f1',
      policy: 'normal',
      targetItemId: null,
      autoDispatch: false,
      launchedDay: 5,
      arrivalDay: 6,
      dispatchCost: 150,
      departed: true,
    },
    {
      id: 'm2',
      zoneId: 'f2',
      policy: 'normal',
      targetItemId: null,
      autoDispatch: false,
      launchedDay: 4,
      arrivalDay: 6,
      dispatchCost: 500,
    },
  ];
  const noCancelHtml = renderSalvageViewHtml(cancelUiState);
  assert.match(noCancelHtml, /<span class="status-chip is-accent">探索中<\/span>/);
  assert.doesNotMatch(noCancelHtml, /出発待機中/);
  assert.doesNotMatch(noCancelHtml, /salvage-active-status is-standby/);
  assert.doesNotMatch(noCancelHtml, /data-action="cancel-salvage"/);
  assert.doesNotMatch(noCancelHtml, /営業開始で発進・開始前なら取消可/);
});

test('探査機: 宙域カードのアコーディオン開閉(aria-expanded / .is-expanded / .salvage-zone-body)・排他切替・満杯自動クローズを検証', () => {
  const state = createDefaultState();
  state.salvageExp = SALVAGE_CONFIG.levelThresholds[4]; // f1, f2 解放（f3 はロック中）
  state.lv.probe = 1; // 同時派遣枠 2機
  state.cr = 5000;

  // 1) デフォルト (salvageOpenZone: null): 全解放済み宙域が折りたたみ、ロック中はトグルなし
  const uiState = createUiState({ prepTab: 'salvage', salvageOpenZone: null });
  const collapsedHtml = renderSalvageViewHtml(state, uiState);
  assert.match(
    collapsedHtml,
    /<div class="card-item salvage-zone-card">\s*<button type="button" class="salvage-zone-toggle" data-action="toggle-salvage-zone" data-zone="f1" aria-expanded="false">/
  );
  assert.match(
    collapsedHtml,
    /<div class="card-item salvage-zone-card">\s*<button type="button" class="salvage-zone-toggle" data-action="toggle-salvage-zone" data-zone="f2" aria-expanded="false">/
  );
  assert.doesNotMatch(collapsedHtml, /salvage-zone-card is-expanded/);
  assert.doesNotMatch(collapsedHtml, /data-action="toggle-salvage-zone" data-zone="f3"/);
  assert.match(collapsedHtml, /<div class="salvage-zone-body">[\s\S]*?data-action="dispatch-salvage" data-zone="f1"/);

  // 2) f1 展開 -> f2 展開時の排他開閉
  uiState.salvageOpenZone = 'f1';
  const f1OpenHtml = renderSalvageViewHtml(state, uiState);
  assert.match(
    f1OpenHtml,
    /<div class="card-item salvage-zone-card is-expanded">\s*<button type="button" class="salvage-zone-toggle" data-action="toggle-salvage-zone" data-zone="f1" aria-expanded="true">/
  );
  assert.match(
    f1OpenHtml,
    /<div class="card-item salvage-zone-card">\s*<button type="button" class="salvage-zone-toggle" data-action="toggle-salvage-zone" data-zone="f2" aria-expanded="false">/
  );

  uiState.salvageOpenZone = 'f2';
  const f2OpenHtml = renderSalvageViewHtml(state, uiState);
  assert.match(
    f2OpenHtml,
    /<div class="card-item salvage-zone-card">\s*<button type="button" class="salvage-zone-toggle" data-action="toggle-salvage-zone" data-zone="f1" aria-expanded="false">/
  );
  assert.match(
    f2OpenHtml,
    /<div class="card-item salvage-zone-card is-expanded">\s*<button type="button" class="salvage-zone-toggle" data-action="toggle-salvage-zone" data-zone="f2" aria-expanded="true">/
  );

  // 3) クリックアクション: 排他切替・再タップクローズ・派遣時(空き枠あり維持 / 枠満杯時クローズ)
  const appMain = createMockClassListTarget();
  const runtime = createRuntimeState();
  const ctx: AppContext = {
    dom: { appMain: appMain as unknown as HTMLElement } as AppContext['dom'],
    debugSession: {
      enabled: false,
      memoryOnly: false,
      activateMemoryOnly() {},
    },
    state,
    runtime,
    uiState: createUiState({ prepTab: 'salvage', salvageOpenZone: null }),
    droneRuleHistory: createDroneRuleHistory(),
    pendingImportState: null,
    persistState() {},
    activateDebugMemoryMode() {},
    syncBodyClasses() {},
    renderAll() {
      appMain.innerHTML = renderSalvageViewHtml(ctx.state, ctx.uiState);
    },
    renderTickFrame() {},
    syncHeaderOnDrawerChange() {},
    scrollToTop() {},
    handleActionResult(result) {
      if (result?.ok) {
        ctx.renderAll();
      }
    },
  };

  const dispatchAction = createClickActionDispatcher({
    ctx,
    fx: { showToast() {} } as unknown as Parameters<typeof createClickActionDispatcher>[0]['fx'],
    modals: {} as unknown as Parameters<typeof createClickActionDispatcher>[0]['modals'],
    gameLoop: {} as unknown as Parameters<typeof createClickActionDispatcher>[0]['gameLoop'],
    save: {} as unknown as Parameters<typeof createClickActionDispatcher>[0]['save'],
  });

  const makeBtn = (dataset: Record<string, string>) =>
    ({ dataset }) as unknown as HTMLButtonElement;

  // f1 タップ -> f1 が開く
  dispatchAction(makeBtn({ action: 'toggle-salvage-zone', zone: 'f1' }));
  assert.equal(ctx.uiState.salvageOpenZone, 'f1');
  assert.match(appMain.innerHTML, /data-zone="f1" aria-expanded="true"/);

  // f2 タップ -> f1 が閉じて f2 が開く
  dispatchAction(makeBtn({ action: 'toggle-salvage-zone', zone: 'f2' }));
  assert.equal(ctx.uiState.salvageOpenZone, 'f2');
  assert.match(appMain.innerHTML, /data-zone="f1" aria-expanded="false"/);
  assert.match(appMain.innerHTML, /data-zone="f2" aria-expanded="true"/);

  // f2 もう一度タップ -> 閉じる
  dispatchAction(makeBtn({ action: 'toggle-salvage-zone', zone: 'f2' }));
  assert.equal(ctx.uiState.salvageOpenZone, null);
  assert.doesNotMatch(appMain.innerHTML, /is-expanded/);

  // f1 を開いて 1機目を派遣 (1/2機 -> 空き枠ありなので開いたまま)
  dispatchAction(makeBtn({ action: 'toggle-salvage-zone', zone: 'f1' }));
  assert.equal(ctx.uiState.salvageOpenZone, 'f1');
  dispatchAction(makeBtn({ action: 'dispatch-salvage', zone: 'f1' }));
  assert.equal(ctx.state.salvageMissions.length, 1);
  assert.equal(ctx.uiState.salvageOpenZone, 'f1');
  assert.match(appMain.innerHTML, /data-zone="f1" aria-expanded="true"/);

  // 2機目を派遣 (2/2機 -> 枠満杯なので自動で閉じる)
  dispatchAction(makeBtn({ action: 'dispatch-salvage', zone: 'f1' }));
  assert.equal(ctx.state.salvageMissions.length, 2);
  assert.equal(ctx.uiState.salvageOpenZone, null);
  assert.doesNotMatch(appMain.innerHTML, /is-expanded/);
});

// ===========================================================================
// 4. 設備＆ゲート修復UI
// ===========================================================================
test('設備: 左ペイン2セクション(設備8種+自動生産5種)と右ペインゲート修復パネルを検証', () => {
  const state = createDefaultState();
  const leftHtml = renderFacilitiesLeftPaneHtml(state);
  assert.match(leftHtml, /店舗・工房設備/);
  assert.match(leftHtml, /自動生産ユニット/);

  const facHtml = renderFacilityListHtml(state);
  for (const name of [
    '陳列棚拡張',
    '倉庫拡張',
    '工房リアクター',
    '高精度スキャナ',
    '自動陳列ドローン',
    '亜空間マーケティング',
    '探査ドローン増設',
  ]) {
    assert.match(facHtml, new RegExp(name));
  }
  assert.doesNotMatch(facHtml, /超精密リビルド安定器/);
  assert.doesNotMatch(facHtml, /data-id="stabilizer"/);
  assert.match(facHtml, /自動陳列ドローン[\s\S]*?<button[^>]*disabled[^>]*>借金完済で解放/);
  assert.match(facHtml, /data-action="upgrade-facility" data-id="scan"[^>]*disabled/);

  const poorState = createDefaultState();
  poorState.cr = 0;
  assert.match(renderFacilityListHtml(poorState), /data-action="upgrade-facility" data-id="shelf"[^>]*disabled/);

  const richClearedState = createDefaultState();
  richClearedState.debt = 0;
  richClearedState.debtCleared = true;
  richClearedState.cr = 100000;
  const richFacHtml = renderFacilityListHtml(richClearedState);
  assert.match(richFacHtml, /data-action="upgrade-facility" data-id="shelf"[^>]*>\s*3,000 CR/);
  assert.match(richFacHtml, /data-action="upgrade-facility" data-id="drone"[^>]*>\s*20,000 CR/);
  assert.match(richFacHtml, /超精密リビルド安定器/);
  assert.match(richFacHtml, /data-action="upgrade-facility" data-id="stabilizer"[^>]*disabled[^>]*>\s*25,000,000 CR/);
  assert.doesNotMatch(richFacHtml, /data-action="open-drone-protect-modal"/);

  richClearedState.cr = 25_000_000;
  const stabilizerReadyFacHtml = renderFacilityListHtml(richClearedState);
  assert.match(stabilizerReadyFacHtml, /data-action="upgrade-facility" data-id="stabilizer">\s*25,000,000 CR/);

  richClearedState.lv.stabilizer = 1;
  const stabilizerMaxFacHtml = renderFacilityListHtml(richClearedState);
  assert.match(stabilizerMaxFacHtml, /超精密リビルド安定器[\s\S]*?<span class="qty-accent">Lv1\/1 \[MAX\]<\/span>/);
  const stabilizerMaxRowHtml = stabilizerMaxFacHtml.slice(stabilizerMaxFacHtml.lastIndexOf('<div class="row upgrade-row'));
  assert.doesNotMatch(stabilizerMaxRowHtml, /upgrade-row-action/);
  assert.doesNotMatch(stabilizerMaxRowHtml, /data-action="upgrade-facility" data-id="stabilizer"/);
  assert.doesNotMatch(stabilizerMaxFacHtml, /data-action="toggle-facility" data-id="stabilizer"/);

  richClearedState.lv.drone = 1;
  const droneOnFacHtml = renderFacilityListHtml(richClearedState);
  assert.match(droneOnFacHtml, /data-action="open-drone-protect-modal"/);
  assert.match(droneOnFacHtml, /納品パーツ \/ リビルド\(効率化済\)/);
  assert.match(
    droneOnFacHtml,
    /自動陳列ドローン[\s\S]*?<div class="upgrade-row-extra">[\s\S]*?data-action="toggle-facility" data-id="drone"[\s\S]*?data-action="open-drone-protect-modal"/
  );

  richClearedState.droneProtect = {
    gateParts: false,
    rebuildable: 'off',
  };
  richClearedState.autoShelfOverride = { food_r1_base: 'lock' };
  const droneOffFacHtml = renderFacilityListHtml(richClearedState);
  assert.match(droneOffFacHtml, /data-action="open-drone-protect-modal"/);
  assert.match(droneOffFacHtml, /ルールなし ・ 個別1件/);

  // 工房リアクターは強化段階ごとの増加ENを表示（Lv0時+60、Lv5時+110）
  const reactorLv0Html = renderFacilityListHtml(createDefaultState());
  assert.match(reactorLv0Html, /工房リアクター[\s\S]*?<small class="upgrade-row-desc">最大EN\+60<\/small>/);
  const reactorLv5State = createDefaultState();
  reactorLv5State.lv.reactor = 5;
  const reactorLv5Html = renderFacilityListHtml(reactorLv5State);
  assert.match(reactorLv5Html, /工房リアクター[\s\S]*?<small class="upgrade-row-desc">最大EN\+110<\/small>/);

  // MAX時の設備説明文制御（shelf/store/reactor/mkt/probeは非表示、scanはOFF案内、drone/stabilizerは元の説明文維持）
  const allMaxState = createDefaultState();
  allMaxState.debt = 0;
  allMaxState.debtCleared = true;
  allMaxState.lv = {
    shelf: 4,
    store: 5,
    reactor: 6,
    scan: 5,
    drone: 1,
    mkt: 5,
    probe: 2,
    stabilizer: 1,
  };
  const allMaxHtml = renderFacilityListHtml(allMaxState);
  const maxRows = allMaxHtml.split('<div class="row upgrade-row').slice(1);
  const findMaxRow = (title: string): string => maxRows.find((row) => row.includes(title)) ?? '';
  for (const hiddenTitle of [
    '陳列棚拡張',
    '倉庫拡張',
    '工房リアクター',
    '亜空間マーケティング',
    '探査ドローン増設',
  ]) {
    const row = findMaxRow(hiddenTitle);
    assert.ok(row.length > 0, `missing row for ${hiddenTitle}`);
    assert.doesNotMatch(row, /upgrade-row-desc/);
  }
  assert.match(
    findMaxRow('高精度スキャナ'),
    /<small class="upgrade-row-desc">OFFで基本値に戻せる。<\/small>/
  );
  assert.match(
    findMaxRow('自動陳列ドローン'),
    /<small class="upgrade-row-desc">在庫切れ棚の自動補充。陳列ルールは個別設定可。<\/small>/
  );
  assert.match(
    findMaxRow('超精密リビルド安定器'),
    /<small class="upgrade-row-desc">リビルド消費EN効率1000%・最小1EN）・基礎成功率2倍<\/small>/
  );

  const prodHtml = renderAutoProducerListHtml(state);
  for (const name of [
    '水耕バイオ培養槽',
    'ソーラー蓄電ラック',
    'スクラップ回収ドローン',
    '無重力菌糸ラボ',
    '星間ダスト凝縮炉',
  ]) {
    assert.match(prodHtml, new RegExp(name));
  }
  assert.match(prodHtml, /0\/5台/);
  assert.match(prodHtml, /0\/2台/);
  assert.match(prodHtml, /ゲート3\/6で解放/);
  assert.doesNotMatch(prodHtml, /定額|維持費|毎朝/);
  assert.match(leftHtml, /自動生産ユニット（定額・維持費 0 CR・毎朝自動納品）/);

  // 借金返済中の2台上限表示
  const debtCapState = createDefaultState();
  debtCapState.autoProducers.hydroponic = 2;
  const debtCapHtml = renderAutoProducerListHtml(debtCapState);
  assert.match(debtCapHtml, /2\/2台/);
  assert.match(debtCapHtml, /完済で最大5台/);
  assert.doesNotMatch(debtCapHtml, /data-action="buy-auto-producer" data-id="hydroponic"/);

  // 完済後の5台MAX表示
  const maxProdState = createDefaultState();
  maxProdState.debt = 0;
  maxProdState.debtCleared = true;
  maxProdState.autoProducers.hydroponic = 5;
  maxProdState.autoProducers.scrap = 2;
  const maxProdHtml = renderAutoProducerListHtml(maxProdState);
  assert.match(maxProdHtml, /5\/5台 \[MAX\]/);
  assert.match(maxProdHtml, /2\/2台 \[MAX\]/);
  assert.match(
    maxProdHtml,
    /水耕バイオ培養槽[\s\S]*?<div class="upgrade-row-extra">[\s\S]*?data-action="toggle-auto-producer" data-id="hydroponic"/
  );
  assert.doesNotMatch(maxProdHtml, /data-action="buy-auto-producer" data-id="hydroponic"/);
  assert.doesNotMatch(maxProdHtml, /data-action="buy-auto-producer" data-id="scrap"/);

  // 右ペインの描画
  const container = createMockClassListTarget();
  const runtime = createRuntimeState();
  renderMain(container as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'facility' }));
  assert.match(container.innerHTML, /設備・自動生産/);
  assert.match(container.innerHTML, /借金返済 ― 正規ショップ認可/);

  state.debt = 0;
  state.debtCleared = true;
  renderMain(container as unknown as HTMLElement, state, runtime, createUiState({ prepTab: 'facility' }));
  assert.match(container.innerHTML, /星間ゲート修復（0\/6）/);
  assert.match(container.innerHTML, /data-action="repair-gate"/);
});

test('ゲート修復UI: 支払い・パーツ納品・部分納品・支払済/納品済チップ・修復ボタン費用省略を検証', () => {
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  state.cr = 10000;
  state.inv.food_r1_mid = 2;

  const initialHtml = renderGateContentHtml(state, false);
  assert.match(initialHtml, /0 \/ 20,000 CR[\s\S]*?所持[\s\S]*?10,000 CR/);
  assert.doesNotMatch(initialHtml, /残り /);
  assert.match(initialHtml, /data-action="pay-gate-credits" data-all="0"[^>]*>支払う \+2,000 CR/);
  assert.match(initialHtml, /data-action="pay-gate-credits" data-all="1" disabled[^>]*>残額全払/);
  assert.match(initialHtml, /data-action="deliver-gate-part" data-part-index="0"[^>]*>納品 \+2/);
  assert.match(initialHtml, /0 \/ 5[\s\S]*?所持[\s\S]*?2/);
  assert.match(initialHtml, /data-action="deliver-gate-part" data-part-index="1" disabled[^>]*>納品/);
  assert.match(initialHtml, /data-action="repair-gate" disabled[^>]*>🔧 外縁ビーコン＆補給処復旧 を修復（−20,000 CR）/);

  assert.equal(payGateRepairCredits(state, false).ok, true);
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  state.inv.food_r1_mid = 3;
  state.inv.gad_r1_mid = 5;
  state.cr = 30000;

  const partialHtml = renderGateContentHtml(state, false);
  assert.match(partialHtml, /2,000 \/ 20,000 CR[\s\S]*?所持[\s\S]*?30,000 CR/);
  assert.match(partialHtml, /data-action="pay-gate-credits" data-all="1"[^>]*>残額全払/);
  assert.match(partialHtml, /を修復（−18,000 CR）/);
  assert.match(partialHtml, /2 \/ 5[\s\S]*?所持[\s\S]*?3/);

  const runningHtml = renderGateContentHtml(state, true);
  assert.match(runningHtml, /data-action="pay-gate-credits" data-all="0" disabled/);
  assert.match(runningHtml, /data-action="pay-gate-credits" data-all="1" disabled/);
  assert.match(runningHtml, /data-action="deliver-gate-part" data-part-index="0" disabled/);

  state.gateRepair.creditsPaid = 18000;
  const finalStepHtml = renderGateContentHtml(state, false);
  assert.match(
    finalStepHtml,
    /class="btn-pri gate-req-btn gate-req-btn--full"[^>]*data-action="pay-gate-credits" data-all="1"[^>]*>支払う \(2,000 CR\)/
  );
  assert.doesNotMatch(finalStepHtml, /data-all="0"/);

  assert.equal(payGateRepairCredits(state, true).ok, true);
  assert.equal(deliverGateRepairPart(state, 0).ok, true);
  assert.equal(deliverGateRepairPart(state, 1).ok, true);

  const paidAndDeliveredHtml = renderGateContentHtml(state, false);
  assert.match(paidAndDeliveredHtml, /20,000 \/ 20,000 CR ✓/);
  assert.match(paidAndDeliveredHtml, /<div class="gate-req-done-bar">✓ 支払済<\/div>/);
  assert.match(paidAndDeliveredHtml, /5 \/ 5 ✓/);
  assert.match(paidAndDeliveredHtml, /<span class="gate-req-done-bar gate-req-done-bar--compact">✓ 納品済<\/span>/);
  assert.doesNotMatch(paidAndDeliveredHtml, /data-action="pay-gate-credits"/);
  assert.doesNotMatch(paidAndDeliveredHtml, /data-action="deliver-gate-part"/);
  assert.match(paidAndDeliveredHtml, /data-action="repair-gate"[^>]*>🔧 外縁ビーコン＆補給処復旧 を修復<\/button>/);
  assert.doesNotMatch(paidAndDeliveredHtml, /−20,000 CR/);

  // Stage 5（5/6）表記と Stage 6（6/6）で支払済みのときは費用表記なしになること
  state.gateStage = 4;
  state.gateRepair = { creditsPaid: 0, partsDelivered: [1, 1] };
  const stage5Html = renderGateContentHtml(state, false);
  assert.match(stage5Html, /400,000 CR/);
  assert.match(stage5Html, /data-action="repair-gate"[^>]*>🔧 跳躍支援システム確立 を修復/);

  state.gateStage = 5;
  state.gateRepair = { creditsPaid: 0, partsDelivered: [1, 1] };
  assert.match(renderGateContentHtml(state, false), /600,000 CR/);

  const stage6Cost = GATE_STAGES[5].cost;
  state.gateRepair = { creditsPaid: stage6Cost, partsDelivered: [1, 1] };
  const stage6PaidHtml = renderGateContentHtml(state, false);
  assert.match(stage6PaidHtml, /data-action="repair-gate"[^>]*>🚀 星間ゲート再起動<\/button>/);
  assert.doesNotMatch(stage6PaidHtml, /−600,000 CR/);

  // Stage 3/4 カテゴリ指定UI: 未所持時案内・候補一覧・+1/納品+Nボタン・完了時非表示・営業中disabled
  const catState = createDefaultState();
  catState.debt = 0;
  catState.debtCleared = true;
  catState.gateStage = 2;
  catState.cr = GATE_STAGES[2].cost;

  const emptyCatHtml = renderGateContentHtml(catState, false);
  assert.match(emptyCatHtml, /機器完成品（基準売値700 CR以上）/);
  assert.match(emptyCatHtml, /薬品完成品（基準売値700 CR以上）/);
  assert.match(emptyCatHtml, /所持中の対象品なし（リビルド最終段階の完成品・変異品が対象）/);
  assert.match(emptyCatHtml, /<div class="gate-req-action-slot"><\/div>/);
  assert.match(emptyCatHtml, /data-action="repair-gate" disabled/);

  catState.inv.gad_d1_final = 1; // maxQty === 1 -> [納品 +1] のみ
  catState.inv.gad_d2_final = 10; // maxQty === 7 -> [+1] と [納品 +7]
  catState.inv.med_d1_final = 7;
  const filledCatHtml = renderGateContentHtml(catState, false);
  assert.match(filledCatHtml, /所持 1 \/ 売値 740 CR/);
  assert.match(
    filledCatHtml,
    /data-action="deliver-gate-part" data-part-index="0" data-item-id="gad_d1_final" data-qty="1">納品 \+1<\/button>/
  );
  assert.match(
    filledCatHtml,
    /data-action="deliver-gate-part" data-part-index="0" data-item-id="gad_d2_final" data-qty="1">\+1<\/button>/
  );
  assert.match(
    filledCatHtml,
    /data-action="deliver-gate-part" data-part-index="0" data-item-id="gad_d2_final" data-qty="7">納品 \+7<\/button>/
  );
  assert.match(filledCatHtml, /data-action="repair-gate" disabled/);

  const runningCatHtml = renderGateContentHtml(catState, true);
  assert.match(
    runningCatHtml,
    /data-action="deliver-gate-part" data-part-index="0" data-item-id="gad_d2_final" data-qty="7" disabled/
  );

  assert.equal(deliverGateRepairPart(catState, 0, false, { itemId: 'gad_d2_final', qty: 7 }).ok, true);
  const partialDoneCatHtml = renderGateContentHtml(catState, false);
  assert.match(partialDoneCatHtml, /<span class="gate-req-done-bar gate-req-done-bar--compact">✓ 納品済<\/span>/);
  assert.doesNotMatch(partialDoneCatHtml, /data-part-index="0" data-item-id=/);
  assert.match(partialDoneCatHtml, /data-part-index="1" data-item-id="med_d1_final"/);
});

// ===========================================================================
// 5. 図鑑・モーダル・営業終了リザルト
// ===========================================================================
test('図鑑・モーダル: 販売進捗・入手元ラベル・工房ステータス・ゲート修復＆Stage6記念カードを検証', () => {
  const state = createDefaultState();

  assert.match(renderSoldProgress(0), /販売[\s\S]*?0\/300/);
  assert.match(renderSoldProgress(300), /is-mastered[^>]*>販売[\s\S]*?300\/300/);

  state.disc.med_d1_mut_a = 1;
  state.disc.food_r1_base = 1;
  state.sold.food_r1_base = 10;
  const dexHtml = renderDexViewHtml(state, createUiState({ prepTab: 'dex', dexFilter: 'food' }));
  assert.match(dexHtml, /登録 2 \/ 174/);
  assert.match(dexHtml, /data-source="producer"/);
  assert.equal(renderItemSource(getItem('food_p1_base')!), '自動生産ユニット');
  assert.equal(renderItemSource(getItem('food_p1_final')!), '自動生産（リビルド）');
  assert.equal(renderItemSource(getItem('med_p1_mut')!), '自動生産（変異）');

  const producerDexHtml = renderDexViewHtml(
    state,
    createUiState({ prepTab: 'dex', dexFilter: 'all', sourceFilter: 'producer' })
  );
  assert.match(producerDexHtml, /自動生産（4）/);

  // 図鑑詳細モーダル（解析進捗マイルストーン見出し）
  const dialog = createMockDialog();
  state.disc.food_r1_final = 1;
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_base', false);
  assert.match(dialog.innerHTML, /解析進捗[\s\S]*?<div class="detail-section-meta"><span class="detail-section-meta-val">25 \/ 50 \/ 100 \/ 300<\/span><\/div>/);
  assert.match(dialog.innerHTML, /<p class="analysis-next-goal">朝イチ自動仕入れ解放まであと15個<\/p>/);
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, state, 'food_r1_final', false);
  assert.match(dialog.innerHTML, /解析進捗[\s\S]*?<div class="detail-section-meta"><span class="detail-section-meta-val">25 \/ 300<\/span><\/div>/);

  // 図鑑の一括設定（U-1: 全ONボタン廃止、ON中がある場合のみ全OFFを表示）
  const bulkState = createDefaultState();
  bulkState.disc.food_r1_base = 1;
  bulkState.sold.food_r1_base = 300;
  const bulkOffHtml = renderDexViewHtml(bulkState, createUiState({ prepTab: 'dex' }));
  assert.doesNotMatch(bulkOffHtml, /朝補充を全ON|随時補充を全ON|data-enabled="1"/);
  assert.doesNotMatch(bulkOffHtml, /data-action="bulk-auto-morning"|data-action="bulk-auto-realtime"/);
  assert.match(bulkOffHtml, /現在ONの自動補充はありません/);

  bulkState.autoMorning.food_r1_base = true;
  const bulkMorningOnHtml = renderDexViewHtml(bulkState, createUiState({ prepTab: 'dex' }));
  assert.match(bulkMorningOnHtml, /data-action="bulk-auto-morning">朝補充を全OFF/);
  assert.doesNotMatch(bulkMorningOnHtml, /data-action="bulk-auto-realtime"/);

  bulkState.autoRealtime.food_r1_base = true;
  const bulkBothOnHtml = renderDexViewHtml(bulkState, createUiState({ prepTab: 'dex' }));
  assert.match(bulkBothOnHtml, /data-action="bulk-auto-morning">朝補充を全OFF/);
  assert.match(bulkBothOnHtml, /data-action="bulk-auto-realtime">随時補充を全OFF/);
  assert.doesNotMatch(bulkBothOnHtml, /全ON|data-enabled="1"/);

  // 工房ステータスモーダル
  state.workshopLevel = 12;
  state.workshopExp = 40;
  state.dayWorkshopTp = 15;
  state.workshopGrowthCounts = {
    enEfficiency: 3,
    successRate: 3,
    mutationRate: 3,
    reputation: 3,
  };
  assert.deepEqual(WORKSHOP_LEVEL_CONFIG.materialDiscountLevels, [10, 20]);
  openWorkshopStatusDialog(dialog as unknown as HTMLDialogElement, state);
  assert.equal(dialog.dataset.workshopModal, '1');
  assert.match(dialog.innerHTML, /工房ステータス（Lv12）/);
  assert.match(dialog.innerHTML, /次の工房Lvまで 40 \/ 270 EXP/);
  assert.match(dialog.innerHTML, /現在の工房レベル/);
  assert.match(dialog.innerHTML, /本日獲得予定（営業終了時に集計）/);
  assert.match(dialog.innerHTML, /\+15 EXP/);
  assert.match(dialog.innerHTML, /消費EN効率[\s\S]*?-15\.0%（3回）/);
  assert.match(dialog.innerHTML, /基礎成功率[\s\S]*?\+6\.0%（3回）/);
  assert.match(dialog.innerHTML, /基礎変異率[\s\S]*?\+4\.5%（3回）/);
  assert.match(dialog.innerHTML, /工房の評判[\s\S]*?Lv3（来客数アップ）/);
  assert.match(dialog.innerHTML, /必要素材軽減[\s\S]*?-1個（Lv20で -2個）/);
  assert.match(dialog.innerHTML, /営業終了時に集計され、レベルアップごとに4項目が偏りなく自動成長/);
  assert.doesNotMatch(dialog.innerHTML, /基準来客数|基礎来客数|\+\d+人/);

  // ゲート修復モーダル & Stage 6 記念カード
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 0;
  openGateDialog(dialog as unknown as HTMLDialogElement, state, false);
  assert.match(dialog.innerHTML, /外縁ビーコン＆補給処復旧/);
  assert.match(dialog.innerHTML, /GATE 0\/6/);

  state.gateStage = 6;
  state.end = true;
  state.clearDay = 38;
  state.total = 55000000;
  state.totalRebuilds = 420;
  state.sold.food_r2_final = 123;
  const completeHtml = renderGateContentHtml(state, false);
  assert.match(completeHtml, /達成記念カード/);
  assert.match(completeHtml, /38 日/);
  assert.match(completeHtml, /420 回/);
  assert.match(completeHtml, /55,000,000 CR/);
  assert.match(completeHtml, /GATE 6\/6/);

  // 祝賀モーダル（gate / ending バナー・dataset.celebration・通常モーダル遷移でのクリア）
  openInfoDialog(dialog as unknown as HTMLDialogElement, {
    title: '星間ゲート修復 1/6 ― 外縁ビーコン＆補給処復旧',
    celebration: 'gate',
    lines: ['テスト特典'],
  });
  assert.equal(dialog.dataset.celebration, 'gate');
  assert.match(
    dialog.innerHTML,
    /<h2[^>]*>星間ゲート修復 1\/6 ― 外縁ビーコン＆補給処復旧<\/h2>[\s\S]*?<div class="dialog-body">\s*<div class="dialog-celebrate-banner is-gate">✦ GATE RESTORATION COMPLETE ✦<\/div>/
  );

  openInfoDialog(dialog as unknown as HTMLDialogElement, {
    title: '星間ゲート再起動（6/6）― 星間航路コア起動',
    celebration: 'ending',
    lines: ['祝賀エンディング'],
  });
  assert.equal(dialog.dataset.celebration, 'ending');
  assert.match(
    dialog.innerHTML,
    /<h2[^>]*>星間ゲート再起動（6\/6）― 星間航路コア起動<\/h2>[\s\S]*?<div class="dialog-body">\s*<div class="dialog-celebrate-banner is-ending">★ INTERSTELLAR GATE ONLINE ★<\/div>/
  );

  openInfoDialog(dialog as unknown as HTMLDialogElement, {
    title: '通常の案内',
    lines: ['通常テキスト'],
  });
  assert.equal(dialog.dataset.celebration, undefined);
  assert.doesNotMatch(dialog.innerHTML, /dialog-celebrate-banner/);
});

test('借金返済期日UI(モーダル/ドロワー/早期完済)と営業終了リザルト(延滞・ブーム・自動生産・ゴミ回収)を検証', () => {
  const uiState = createUiState();
  const dialog = createMockDialog();
  const drawer = createMockDialog();

  const onTimeState = createDefaultState();
  onTimeState.day = 2;
  const onTimeGateHtml = renderGateContentHtml(onTimeState, false);
  assert.match(onTimeGateHtml, /返済期日[\s\S]*?Day 30（残り28日）/);
  assert.match(onTimeGateHtml, /早期完済ボーナス（\+50 工房EXP）/);
  assert.match(onTimeGateHtml, /10日以上前で最大 \+50 工房EXP/);

  const overdueState = createDefaultState();
  overdueState.day = 31;
  overdueState.cr = 2000;
  assert.match(
    renderGateContentHtml(overdueState, false),
    /期日超過中（売上5%自動天引き＋日利1%・上限100CRの延滞利息）/
  );

  renderDrawer(drawer as unknown as HTMLDialogElement, onTimeState, uiState);
  assert.match(drawer.innerHTML, /期日Day 30・残り28日/);
  renderDrawer(drawer as unknown as HTMLDialogElement, overdueState, uiState);
  assert.match(drawer.innerHTML, /期日超過中/);

  // 期日内完済時の取り立てドローン称賛反応
  const clearState = createDefaultState();
  clearState.day = 20;
  clearState.cr = 30000;
  const clearRes = repayDebt(clearState, true);
  assert.equal(clearRes.ok, true);
  openInfoDialog(dialog as unknown as HTMLDialogElement, clearRes.modal!);
  assert.ok(dialog.innerHTML.includes(getDebtDroneEarlyClearLine(50)));
  assert.match(
    dialog.innerHTML,
    /早期完済ボーナス達成（Day 20 \/ 期日 Day 30）：工房EXP \+50 を獲得しました！（営業終了時に工房レベルへ集計）/
  );

  // 延滞自動天引き＋延滞利息リザルト
  const summaryState = createDefaultState();
  summaryState.day = 31;
  summaryState.cr = 3000;
  summaryState.debt = 5000;
  summaryState.dayRev = 2000;
  const summary = finishBusinessDay(summaryState, createRuntimeState(), () => 0.5);
  openInfoDialog(dialog as unknown as HTMLDialogElement, createDayResultModalPayload(summary, summaryState));
  assert.match(dialog.innerHTML, /延滞自動返済：-100 CR/);
  assert.match(dialog.innerHTML, /延滞利息：\+49 CR（残債 4,949 CR）/);
  assert.ok(dialog.innerHTML.includes(DEBT_DRONE_OVERDUE_LINES[0]));

  // 売上0で延滞利息のみリザルト
  const interestOnlyState = createDefaultState();
  interestOnlyState.day = 31;
  interestOnlyState.cr = 500;
  interestOnlyState.debt = 5000;
  interestOnlyState.dayRev = 0;
  const interestOnlySummary = finishBusinessDay(interestOnlyState, createRuntimeState(), () => 0.5);
  openInfoDialog(
    dialog as unknown as HTMLDialogElement,
    createDayResultModalPayload(interestOnlySummary, interestOnlyState)
  );
  assert.doesNotMatch(dialog.innerHTML, /延滞自動返済/);
  assert.match(dialog.innerHTML, /延滞利息：\+50 CR（残債 5,050 CR）/);

  // 工房EXP集計リザルト（レベルアップ＋マイルストーン＆評判成長／レベルアップなし）
  const growthLevelUpPayload = createDayResultModalPayload(
    {
      finishedDay: 12,
      revenue: 8000,
      profit: 3000,
      endReason: 'time',
      endTick: 120,
      workshopGrowth: {
        tpGained: 450,
        prevLevel: 8,
        newLevel: 10,
        levelsGained: 2,
        gainedCounts: {
          enEfficiency: 1,
          successRate: 0,
          mutationRate: 0,
          reputation: 1,
        },
        unlockedMilestones: [10],
      },
    },
    clearState
  );
  assert.ok(
    growthLevelUpPayload.stats?.some(
      (s) => s.label === '工房レベル' && s.value === 'Lv8 → Lv10（+450 EXP）'
    )
  );
  const lvUpLine = growthLevelUpPayload.lines?.find((l) => l.includes('工房Lv 8 → 10 UP')) ?? '';
  assert.match(lvUpLine, /消費EN効率 \+1/);
  assert.match(lvUpLine, /工房の評判（来客数アップ） \+1/);
  assert.match(lvUpLine, /必要素材 -1個解放/);
  assert.doesNotMatch(lvUpLine, /基準来客数|基礎来客数|\+\d+人/);

  const expOnlyState = createDefaultState();
  expOnlyState.workshopLevel = 1;
  expOnlyState.workshopExp = 20;
  const expOnlyPayload = createDayResultModalPayload(
    {
      finishedDay: 13,
      revenue: 2000,
      profit: 800,
      endReason: 'time',
      endTick: 120,
      workshopGrowth: {
        tpGained: 15,
        prevLevel: 1,
        newLevel: 1,
        levelsGained: 0,
        gainedCounts: { enEfficiency: 0, successRate: 0, mutationRate: 0, reputation: 0 },
        unlockedMilestones: [],
      },
    },
    expOnlyState
  );
  assert.ok(expOnlyPayload.lines?.includes('工房EXP集計: +15 EXP（工房Lv1 / 20/50 EXP）'));

  // ブーム到来・ブーム継続・ブーム終了・自動生産リザルト
  const boomStartedPayload = createDayResultModalPayload(
    {
      finishedDay: 3,
      revenue: 5000,
      profit: 2000,
      endReason: 'time',
      endTick: 120,
      boomStarted: true,
      boomDaysRemaining: 2,
    },
    clearState
  );
  assert.ok(boomStartedPayload.lines?.includes('🔥 ブーム到来！（あと2日・賑わい100%維持）'));

  const boomStartedAndEndedPayload = createDayResultModalPayload(
    {
      finishedDay: 3,
      revenue: 5000,
      profit: 2000,
      endReason: 'time',
      endTick: 120,
      boomStarted: true,
      boomEnded: true,
    },
    clearState
  );
  assert.ok(
    boomStartedAndEndedPayload.lines?.includes(
      '🔥 本日ブームが到来し、終了しました（店の賑わい 10% から再スタート）'
    )
  );

  const boomContinuePayload = createDayResultModalPayload(
    {
      finishedDay: 4,
      revenue: 5000,
      profit: 2000,
      endReason: 'time',
      endTick: 120,
      boomDaysRemaining: 2,
    },
    clearState
  );
  assert.ok(boomContinuePayload.lines?.includes('🔥 ブーム継続中！（あと2日・賑わい100%維持）'));

  const boomEndPayload = createDayResultModalPayload(
    {
      finishedDay: 6,
      revenue: 4000,
      profit: 1500,
      endReason: 'time',
      endTick: 120,
      boomEnded: true,
      morningAutoProducers: [
        {
          producerName: '水耕バイオ培養槽',
          itemName: '軌道スピルリナ株',
          qty: 5,
          storedToOverflow: false,
          isLucky: true,
        },
        {
          producerName: 'ソーラー蓄電ラック',
          itemName: '太陽光蓄電セル',
          qty: 8,
          storedToOverflow: true,
          isLucky: true,
        },
      ],
    },
    clearState
  );
  assert.ok(boomEndPayload.lines?.includes('ブームが去りました（店の賑わい 10% から再スタート）'));
  assert.ok(boomEndPayload.lines?.includes('自動生産（水耕バイオ培養槽）: 軌道スピルリナ株 ×5（好調！）'));
  assert.ok(
    boomEndPayload.lines?.includes(
      '自動生産（ソーラー蓄電ラック）: 太陽光蓄電セル ×8（好調！）（一時保管ドックへ）'
    )
  );

  // ゴミ回収時: ゴミ回収行と店主のつぶやきが最優先、格納先接尾辞表示
  const scavengeState = createDefaultState();
  scavengeState.day = 3;
  scavengeState.debt = 5000;
  scavengeState.debtCleared = false;
  const scavengePayload = createDayResultModalPayload(
    {
      finishedDay: 2,
      revenue: 0,
      profit: 0,
      endReason: 'soldOut',
      endTick: 45,
      traderArrivedRoutes: ['e1'],
      overdueDebtDeducted: 100,
      overdueDebtInterest: 50,
      overdueDebtRemaining: 5000,
      morningAutoScavenge: {
        itemId: 'food_g_base',
        itemName: '残渣バイオペースト',
        qty: 3,
        destination: 'storage',
      },
    },
    scavengeState
  );
  assert.ok(scavengePayload.lines?.includes('ゴミ回収: 残渣バイオペースト ×3'));
  assert.deepEqual(scavengePayload.dialogue, {
    speaker: 'owner',
    text: OWNER_SCAVENGE_LINES[2],
  });
  openInfoDialog(dialog as unknown as HTMLDialogElement, scavengePayload);
  assert.match(dialog.innerHTML, /ゴミ回収: 残渣バイオペースト ×3/);
  assert.match(dialog.innerHTML, /店主/);
  assert.ok(dialog.innerHTML.includes(OWNER_SCAVENGE_LINES[2]));

  const shelfScavenge = createDayResultModalPayload(
    {
      finishedDay: 4,
      revenue: 0,
      profit: 0,
      endReason: 'time',
      endTick: 120,
      morningAutoScavenge: {
        itemId: 'gad_g_base',
        itemName: '破損コンデンサ屑',
        qty: 3,
        destination: 'shelf_new',
      },
    },
    scavengeState
  );
  assert.ok(shelfScavenge.lines?.includes('ゴミ回収: 破損コンデンサ屑 ×3（陳列棚へ配置）'));

  const dockScavenge = createDayResultModalPayload(
    {
      finishedDay: 5,
      revenue: 0,
      profit: 0,
      endReason: 'time',
      endTick: 120,
      morningAutoScavenge: {
        itemId: 'med_g_base',
        itemName: '濾過済み蒸留液',
        qty: 3,
        destination: 'dock',
      },
    },
    scavengeState
  );
  assert.ok(dockScavenge.lines?.includes('ゴミ回収: 濾過済み蒸留液 ×3（一時保管ドックへ）'));
});

test('ゲート修復・借金返済フィードバックUI: 進捗ミニバー・デルタバッジ・行ハイライト・修復準備パルスを検証', () => {
  const dialog = createMockDialog();

  // 1) 借金返済フィードバック
  const debtState = createDefaultState();
  debtState.cr = 20000;
  repayDebt(debtState, false);
  openGateDialog(dialog as unknown as HTMLDialogElement, debtState, false, {
    kind: 'debt',
    badgeText: '−1,000 CR',
    completed: false,
  });
  assert.match(dialog.innerHTML, /class="gate-debt-gauge is-just-updated"/);
  assert.match(dialog.innerHTML, /<span class="gate-req-delta">−1,000 CR<\/span>/);

  // 2) ゲート修復費用の一部支払いフィードバック（進捗ミニバー＆通常更新）
  const gateState = createDefaultState();
  gateState.debt = 0;
  gateState.debtCleared = true;
  gateState.gateStage = 0;
  gateState.cr = 50000;
  payGateRepairCredits(gateState, false); // 2,000 / 20,000 = 10%
  openGateDialog(dialog as unknown as HTMLDialogElement, gateState, false, {
    kind: 'credits',
    badgeText: '−2,000 CR',
    completed: false,
    stageReadyNow: false,
  });
  assert.match(dialog.innerHTML, /class="gate-req-row gate-req-row--credits is-just-updated"/);
  assert.match(dialog.innerHTML, /<span class="gate-req-delta">−2,000 CR<\/span>/);
  assert.match(dialog.innerHTML, /<div class="gate-req-bar" aria-hidden="true"><i style="width:10%"><\/i><\/div>/);
  assert.doesNotMatch(dialog.innerHTML, /is-ready-pulse/);

  // 3) パーツ納品完了＆段階準備完了パルス
  payGateRepairCredits(gateState, true);
  gateState.inv.food_r1_mid = 5;
  gateState.inv.gad_r1_mid = 5;
  deliverGateRepairPart(gateState, 0);
  deliverGateRepairPart(gateState, 1);
  openGateDialog(dialog as unknown as HTMLDialogElement, gateState, false, {
    kind: 'part',
    partIndex: 1,
    badgeText: '✓ 納品完了',
    completed: true,
    stageReadyNow: true,
  });
  assert.match(dialog.innerHTML, /class="gate-req-row gate-req-row--part is-done is-just-updated is-just-completed"/);
  assert.match(dialog.innerHTML, /<span class="gate-req-delta is-complete">✓ 納品完了<\/span>/);
  assert.match(dialog.innerHTML, /<div class="gate-req-bar" aria-hidden="true"><i style="width:100%"><\/i><\/div>/);
  assert.match(dialog.innerHTML, /class="btn-pri btn-full is-ready-pulse" data-action="repair-gate"/);
});

test('おまけ目標『辺境の星間大宴会』UI: 解禁前非表示・解禁後3品/入手元・達成後バッジと+10%表示を検証', () => {
  const uiState = createUiState();
  const dialog = createMockDialog();
  const drawer = createMockDialog();
  const headerEl = createMockClassListTarget();

  // 1) 解禁前（クリア直後で bonus_banquet_unlock 未発火）はパネル非表示
  const beforeUnlock = createDefaultState();
  beforeUnlock.debt = 0;
  beforeUnlock.debtCleared = true;
  beforeUnlock.gateStage = 6;
  beforeUnlock.end = true;
  const lockedHtml = renderGateContentHtml(beforeUnlock, false);
  assert.doesNotMatch(lockedHtml, /辺境の星間大宴会/);
  assert.doesNotMatch(lockedHtml, /定期行商・外縁便|定期行商・深域便|サルベージ中宙域/);
  renderDrawer(drawer as unknown as HTMLDialogElement, beforeUnlock, uiState);
  assert.doesNotMatch(drawer.innerHTML, /星間大宴会 主催/);

  // 2) 解禁後は準備資金＋3アイテム＋入手元ラベルが表示され、納品可能ならヘッダーに「納品可能」が出ること
  const unlocked = createDefaultState();
  unlocked.debt = 0;
  unlocked.debtCleared = true;
  unlocked.gateStage = 6;
  unlocked.end = true;
  unlocked.cr = 100000;
  unlocked.seenStories.push(BONUS_BANQUET_CONFIG.unlockStoryId);
  unlocked.inv.food_e1_mut = 1;

  renderHeaderTop(headerEl as unknown as HTMLElement, unlocked, uiState);
  assert.match(headerEl.innerHTML, /rank-callout is-subtle[^>]*>納品可能/);

  const unlockedHtml = renderGateContentHtml(unlocked, false);
  assert.match(unlockedHtml, /おまけ目標：辺境の星間大宴会/);
  assert.match(unlockedHtml, /準備資金/);
  assert.match(unlockedHtml, /0 \/ 100,000 CR[\s\S]*?所持[\s\S]*?100,000 CR/);
  assert.doesNotMatch(unlockedHtml, /残り /);
  assert.match(unlockedHtml, /0 \/ 1[\s\S]*?所持[\s\S]*?1/);
  assert.match(unlockedHtml, /data-action="pay-bonus-banquet" data-all="0"/);
  assert.match(unlockedHtml, /data-action="pay-bonus-banquet" data-all="1"/);
  for (const req of BONUS_BANQUET_CONFIG.requiredItems) {
    const item = getItem(req.itemId)!;
    assert.match(unlockedHtml, new RegExp(item.name));
    assert.match(unlockedHtml, new RegExp(req.sourceLabel));
    assert.match(
      unlockedHtml,
      new RegExp(`data-action="deliver-bonus-banquet-item" data-item-id="${req.itemId}"`)
    );
  }

  // 営業中はボタン disabled ＋注記
  const runningHtml = renderGateContentHtml(unlocked, true);
  assert.match(runningHtml, /data-action="pay-bonus-banquet"[^>]*disabled/);
  assert.match(runningHtml, /data-action="deliver-bonus-banquet-item" data-item-id="food_e1_mut"[^>]*disabled/);
  assert.match(runningHtml, /営業中は大宴会の手続きを行えません/);

  // 残り1回支払い時は gate-req-btn--full、一部完納・納品済で gate-req-done-bar が表示される
  unlocked.bonusProgress = {
    banquet: {
      paid: BONUS_BANQUET_CONFIG.cost - BONUS_BANQUET_CONFIG.partialPayStep,
      delivered: {},
      cleared: false,
    },
  };
  const banquetFinalStepHtml = renderGateContentHtml(unlocked, false);
  assert.match(
    banquetFinalStepHtml,
    /class="btn-pri gate-req-btn gate-req-btn--full"[^>]*data-action="pay-bonus-banquet" data-all="1"/
  );
  assert.equal(payBonusBanquet(unlocked, true).ok, true);
  assert.equal(deliverBonusBanquetItem(unlocked, 'food_e1_mut').ok, true);
  const banquetPartialDoneHtml = renderGateContentHtml(unlocked, false);
  assert.match(banquetPartialDoneHtml, /100,000 \/ 100,000 CR ✓/);
  assert.match(banquetPartialDoneHtml, /<div class="gate-req-done-bar">✓ 支払済<\/div>/);
  assert.match(banquetPartialDoneHtml, /1 \/ 1 ✓/);
  assert.match(banquetPartialDoneHtml, /<span class="gate-req-done-bar gate-req-done-bar--compact">✓ 納品済<\/span>/);

  // 3) 達成後は記念バッジ「星間大宴会 主催」と「+10%」ボーナス表示、ドロワー、図鑑詳細に出る
  unlocked.inv.food_e2_mut = 1;
  unlocked.inv.food_f2_vintage_final = 1;
  assert.equal(deliverBonusBanquetItem(unlocked, 'food_e2_mut').ok, true);
  const clearRes = deliverBonusBanquetItem(unlocked, 'food_f2_vintage_final');
  assert.equal(clearRes.cleared, true);

  const clearedHtml = renderGateContentHtml(unlocked, false);
  assert.match(clearedHtml, /星間大宴会 主催/);
  assert.match(clearedHtml, /\+10%/);
  assert.doesNotMatch(clearedHtml, /data-action="pay-bonus-banquet"/);
  assert.doesNotMatch(clearedHtml, /data-action="deliver-bonus-banquet-item"/);

  renderDrawer(drawer as unknown as HTMLDialogElement, unlocked, uiState);
  assert.match(drawer.innerHTML, /記念バッジ[\s\S]*?🏅 星間大宴会 主催/);

  unlocked.disc.food_e1_mut = 1;
  unlocked.disc.food_r1_base = 1;
  openDexDetailDialog(dialog as unknown as HTMLDialogElement, unlocked, 'food_e1_mut', false);
  assert.match(dialog.innerHTML, /大宴会ボーナス/);
  assert.match(dialog.innerHTML, /\+10%/);

  openDexDetailDialog(dialog as unknown as HTMLDialogElement, unlocked, 'food_r1_base', false);
  assert.doesNotMatch(dialog.innerHTML, /大宴会ボーナス/);
});

test('C-7〜C-14: ゲートUI共通化・探索方針単一スイッチ・formatPercentValue・モーダルキー一元化・ニュース/卸表記統一', () => {
  // C-9: formatPercentValue が shared/format と ui/format で同一参照
  assert.equal(sharedFormatPercentValue, uiFormatPercentValue);
  assert.equal(uiFormatPercentValue(12), '12');
  assert.equal(uiFormatPercentValue(12.34), '12.3');

  // C-10: MODAL_IDENTITY_DATASET_KEYS と getActiveInfoModal / clearDialogContext の整合
  const modalDialog = createMockDialog();
  modalDialog.dataset.gateModal = '1';
  assert.deepEqual(getActiveInfoModal(modalDialog as unknown as HTMLDialogElement), { kind: 'gate' });
  clearDialogContext(modalDialog as unknown as HTMLDialogElement);
  assert.equal(getActiveInfoModal(modalDialog as unknown as HTMLDialogElement), null);
  for (const key of MODAL_IDENTITY_DATASET_KEYS) {
    modalDialog.dataset[key] = key === 'shelfMenuSlot' ? '0' : '1';
    assert.notEqual(getActiveInfoModal(modalDialog as unknown as HTMLDialogElement), null);
    clearDialogContext(modalDialog as unknown as HTMLDialogElement);
    assert.equal(getActiveInfoModal(modalDialog as unknown as HTMLDialogElement), null);
  }

  // C-11 & C-12: getGatePanelTitle と resolveNewsDisplayInfo の一致
  const sharedState = createDefaultState();
  assert.equal(getGatePanelTitle(sharedState), '借金返済 ― 正規ショップ認可');
  sharedState.debt = 0;
  sharedState.debtCleared = true;
  sharedState.gateStage = 2;
  assert.equal(getGatePanelTitle(sharedState), '星間ゲート修復（2/6）');
  sharedState.gateStage = 6;
  sharedState.end = true;
  assert.equal(getGatePanelTitle(sharedState), '星間ゲート再起動（6/6）');

  sharedState.newsPhase = 'surprise';
  const newsInfo = resolveNewsDisplayInfo(sharedState);
  const tickerEl = createMockClassListTarget();
  const drawerEl = createMockDialog();
  renderNewsTicker(tickerEl as unknown as HTMLElement, sharedState);
  renderDrawer(drawerEl as unknown as HTMLDialogElement, sharedState, createUiState());
  assert.ok(tickerEl.innerHTML.includes(newsInfo.labeledText));
  assert.ok(drawerEl.innerHTML.includes(newsInfo.labeledText));
  assert.match(drawerEl.innerHTML, new RegExp(`drawer-news-box ${newsInfo.phaseClass}`));

  // C-14: 卸割引の誤読防止表記（55%直書きなし・市場比OFF%と売値比%を正確に算出、自動補充は通常単価）
  const wholesaleState = createDefaultState();
  wholesaleState.disc.food_r1_base = 1;
  wholesaleState.sold.food_r1_base = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  wholesaleState.disc.food_r1_mid = 1;
  wholesaleState.sold.food_r1_mid = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;

  const shopItem = getItem('food_r1_base')!;
  const expectedOffPct = Math.round((1 - shopItem.wholesalePrice / shopItem.buyPrice) * 100);
  openDexDetailDialog(modalDialog as unknown as HTMLDialogElement, wholesaleState, 'food_r1_base', false);
  assert.doesNotMatch(modalDialog.innerHTML, /卸単価（55%）|卸割引 55%/);
  assert.match(modalDialog.innerHTML, new RegExp(`卸割引: 通常比 ${expectedOffPct}%OFF`));
  assert.doesNotMatch(modalDialog.innerHTML, new RegExp(`\\(${expectedOffPct}%OFF\\)|\\(卸価格\\)`));
  assert.match(
    modalDialog.innerHTML,
    new RegExp(`自動補充[\\s\\S]*?${formatNumber(shopItem.buyPrice)} CR/個`)
  );
  assert.match(
    modalDialog.innerHTML,
    new RegExp(`卸発注[\\s\\S]*?卸単価[\\s\\S]*?${formatNumber(shopItem.wholesalePrice)} CR/個`)
  );

  const midItem = getItem('food_r1_mid')!;
  const expectedMidOffPct = Math.round((1 - midItem.wholesalePrice / midItem.buyPrice) * 100);
  openDexDetailDialog(modalDialog as unknown as HTMLDialogElement, wholesaleState, 'food_r1_mid', false);
  assert.doesNotMatch(modalDialog.innerHTML, /卸単価（55%）|卸割引 55%/);
  assert.match(modalDialog.innerHTML, new RegExp(`通常比 ${expectedMidOffPct}%OFF`));
  assert.doesNotMatch(modalDialog.innerHTML, new RegExp(`\\(${expectedMidOffPct}%OFF\\)|\\(卸価格\\)`));
  assert.match(
    modalDialog.innerHTML,
    new RegExp(`自動補充[\\s\\S]*?${formatNumber(midItem.buyPrice)} CR/個`)
  );
  assert.match(
    modalDialog.innerHTML,
    new RegExp(`卸発注[\\s\\S]*?卸単価[\\s\\S]*?${formatNumber(midItem.wholesalePrice)} CR/個`)
  );

  // C-7 & C-8: #facility-gate-body 二重描画防止・data-all === '1' 統一・set-salvage-policy 単一スイッチ切替
  const actionState = createDefaultState();
  actionState.debt = 0;
  actionState.debtCleared = true;
  actionState.gateStage = 0;
  actionState.cr = 20000;
  const runtime = createRuntimeState();
  const uiState = createUiState({ prepTab: 'facility' });
  const appMainEl = createMockClassListTarget();
  let gateBodyInnerSetCount = 0;
  let gateBodyHtml = '';
  const gateBodyEl = {
    get innerHTML() {
      return gateBodyHtml;
    },
    set innerHTML(val: string) {
      gateBodyInnerSetCount += 1;
      gateBodyHtml = val;
    },
  };

  const prevDocument = (globalThis as Record<string, unknown>).document;
  (globalThis as Record<string, unknown>).document = {
    getElementById(id: string) {
      return id === 'facility-gate-body' ? gateBodyEl : null;
    },
  };

  try {
    const ctx = {
      dom: {
        headerTop: createMockClassListTarget(),
        newsTicker: createMockClassListTarget(),
        prepTabs: createMockClassListTarget(),
        appMain: appMainEl,
        opsDock: createMockClassListTarget(),
        opsBox: createMockClassListTarget(),
        navDrawer: createMockDialog(),
        infoDialog: createMockDialog(),
        pickDialog: createMockDialog(),
        fxLayer: createMockClassListTarget(),
        toast: createMockClassListTarget(),
        saveFile: {},
      },
      debugSession: { enabled: false, memoryOnly: false },
      state: actionState,
      runtime,
      uiState,
      droneRuleHistory: createDroneRuleHistory(),
      pendingImportState: null,
      persistState() {},
      activateDebugMemoryMode() {},
      syncBodyClasses() {},
      renderAll() {
        renderMain(appMainEl as unknown as HTMLElement, actionState, runtime, uiState);
        const startMarker = '<div id="facility-gate-body">';
        const idx = appMainEl.innerHTML.indexOf(startMarker);
        if (idx >= 0) {
          gateBodyEl.innerHTML = appMainEl.innerHTML.slice(idx + startMarker.length);
        }
      },
      renderTickFrame() {},
      syncHeaderOnDrawerChange() {},
      scrollToTop() {},
      handleActionResult(res: ActionResult | null | undefined) {
        if (res?.ok) {
          ctx.renderAll();
        }
      },
    } as unknown as AppContext;

    const dispatch = createClickActionDispatcher({
      ctx,
      fx: { showToast() {}, triggerMutationFlash() {}, spawnGateCelebrationFx() {} },
      modals: {
        showInfoDialog() {},
        maybeShowOpeningStory() {},
        async openLazyDebugDialog() {},
        async syncOpenInfoDialog() {},
        refreshOpenAutoDialog() {},
        isShelfMenuOpen: () => false,
        bindDialogListeners() {},
      },
      gameLoop: {
        beginStartBusinessDayFlow() {},
        startBusinessDayNow() {},
        togglePauseBusinessDay() {},
        setGameSpeed() {},
        skipCurrentBusinessDay() {},
      },
      save: {
        exportSave() {},
        triggerImportSave() {},
        confirmImportSave() {},
        handleReset() {},
      },
    } as unknown as ActionDeps);

    // data-all="0" で分割払いのみ行われ、#facility-gate-body の描画が1回だけで feedback バッジを含む
    dispatch({
      dataset: { action: 'pay-gate-credits', all: '0' },
    } as unknown as HTMLButtonElement);
    assert.equal(actionState.gateRepair.creditsPaid, 2000);
    assert.equal(gateBodyInnerSetCount, 1);
    assert.match(gateBodyHtml, /gate-req-delta[^>]*>−2,000 CR/);

    // data-all 未指定では全額払いにならない（btn.dataset.all === '1' 統一）
    dispatch({
      dataset: { action: 'pay-gate-credits' },
    } as unknown as HTMLButtonElement);
    assert.equal(actionState.gateRepair.creditsPaid, 4000);

    // data-all="1" で残額全払
    dispatch({
      dataset: { action: 'pay-gate-credits', all: '1' },
    } as unknown as HTMLButtonElement);
    assert.equal(actionState.gateRepair.creditsPaid, GATE_STAGES[0].cost);

    // C-8: set-salvage-policy は data-policy 指定でもフォールバックトグルでも切り替え可能
    dispatch({
      dataset: { action: 'set-salvage-policy', zone: 'f1', policy: 'deep' },
    } as unknown as HTMLButtonElement);
    assert.equal(actionState.salvagePolicies.f1, 'deep');

    dispatch({
      dataset: { action: 'set-salvage-policy', zone: 'f1' },
    } as unknown as HTMLButtonElement);
    assert.equal(actionState.salvagePolicies.f1, 'normal');

    // deliver-gate-part の itemId / qty 指定納品が actionHandlers 経由で通ること
    actionState.gateStage = 2;
    actionState.gateRepair = { creditsPaid: 0, partsDelivered: [0, 0] };
    actionState.inv.gad_d1_final = 2;
    actionState.inv.gad_d2_final = 3;
    dispatch({
      dataset: { action: 'deliver-gate-part', partIndex: '0', itemId: 'gad_d2_final', qty: '1' },
    } as unknown as HTMLButtonElement);
    assert.equal(actionState.gateRepair.partsDelivered[0], 1);
    assert.equal(actionState.inv.gad_d2_final, 2);
    assert.equal(actionState.inv.gad_d1_final, 2);
  } finally {
    (globalThis as Record<string, unknown>).document = prevDocument;
  }
});

test('C-6 & C-15: Stage6統計と工房成長サマリの共通化およびwrap・ラベル統一', () => {
  // 1) Stage6完了統計が repairGateStage モーダルと gatePanel で一致し、wrap: true が付与される
  const state = createDefaultState();
  state.debt = 0;
  state.debtCleared = true;
  state.gateStage = 5;
  state.day = 45;
  state.cr = GATE_STAGES[5].cost;
  state.total = 12345678;
  state.totalRebuilds = 321;
  state.sold.food_r2_final = 88;
  state.disc.food_r2_final = 1;
  for (const part of GATE_STAGES[5].parts) {
    if (part.kind === 'specific') {
      state.inv[part.itemId] = part.qty;
    }
  }

  const stage6Res = repairGateStage(state);
  assert.equal(stage6Res.ok, true);
  assert.equal(stage6Res.modal?.celebration, 'ending');

  const expectedStats = buildGateCompleteStats(state);
  assert.deepEqual(stage6Res.modal?.stats, expectedStats);

  const topItemRow = expectedStats.find((row) => row.label === '一番売った看板商品');
  assert.equal(topItemRow?.wrap, true);
  const dexRow = expectedStats.find((row) => row.label === '図鑑コンプリート');
  assert.ok(dexRow?.value.endsWith('種'));

  const dialog = createMockDialog();
  openInfoDialog(dialog as unknown as HTMLDialogElement, stage6Res.modal!);
  assert.match(dialog.innerHTML, /dialog-stat-value-wrap[^>]*>[^<]*（88個）/);
  assert.match(dialog.innerHTML, /図鑑コンプリート/);

  const panelHtml = renderGateContentHtml(state, false);
  for (const row of expectedStats) {
    assert.ok(panelHtml.includes(row.label), `panel should include ${row.label}`);
    assert.ok(panelHtml.includes(row.value), `panel should include ${row.value}`);
  }

  // 大宴会クリア時は記念バッジも wrap: true で共通統計に含まれる
  state.bonusProgress = {
    banquet: { paid: BONUS_BANQUET_CONFIG.cost, delivered: {}, cleared: true },
  };
  const banquetStats = buildGateCompleteStats(state);
  const badgeRow = banquetStats.find((row) => row.label === '記念バッジ');
  assert.equal(badgeRow?.wrap, true);
  assert.ok(badgeRow?.value.includes(BONUS_BANQUET_CONFIG.badgeLabel));

  // 2) 工房成長サマリが simulation.ts のログと story.ts のリザルトモーダルで共通フォーマットを使用
  const growthState = createDefaultState();
  growthState.dayWorkshopTp = WORKSHOP_LEVEL_CONFIG.needTpBase;
  const summary = finishBusinessDay(growthState, createRuntimeState(), () => 0);
  assert.ok(summary.workshopGrowth);
  assert.equal(summary.workshopGrowth.levelsGained, 1);

  const sharedDetail = formatWorkshopGrowthItems(summary.workshopGrowth).join('・');
  assert.ok(sharedDetail.length > 0);
  const lvUpLog = growthState.log.find((entry) => entry.t.includes('工房Lvアップ！'));
  assert.ok(lvUpLog?.t.includes(`（${sharedDetail}）`), `unexpected log: ${lvUpLog?.t}`);

  const modalPayload = createDayResultModalPayload(summary, growthState);
  assert.ok(
    modalPayload.lines?.some((line) => line.includes(`（${sharedDetail}）`)),
    `unexpected modal lines: ${JSON.stringify(modalPayload.lines)}`
  );
});

test('A-4: buyPrice=0フォールバックを含む掘り出し物基準価格比較で▼表示となり▲が出ない', () => {
  const salvageItem = getItem('food_f1_base')!;
  const mutItem = getItem('food_r1_mut')!;

  const salvageExpectedRef = Math.max(
    1,
    Math.round(salvageItem.sellPrice * SUPPLY_CONFIG.normalBuyPriceRate)
  );
  const mutExpectedRef = Math.max(
    1,
    Math.round(mutItem.sellPrice * SUPPLY_CONFIG.normalBuyPriceRate)
  );

  // buyPrice === 0 のアイテムが渡されても基準価格へフォールバックする
  assert.equal(getTraderReferenceBuyPrice({ ...salvageItem, buyPrice: 0 }), salvageExpectedRef);
  assert.equal(getTraderReferenceBuyPrice({ ...mutItem, buyPrice: 0 }), mutExpectedRef);

  const salvageRef = getTraderReferenceBuyPrice(salvageItem);
  const mutRef = getTraderReferenceBuyPrice(mutItem);
  assert.equal(salvageRef, salvageExpectedRef);
  assert.equal(mutRef, mutExpectedRef);

  const state = createDefaultState();
  state.traderBeacon = true;
  state.trader.activeRoutes = ['e1'];
  state.trader.route = 'e1';
  state.trader.bargainIds = [salvageItem.id, mutItem.id];
  state.trader.stock = {
    [salvageItem.id]: 3,
    [mutItem.id]: 2,
  };
  state.trader.prices = {
    [salvageItem.id]: Math.max(1, Math.round(salvageRef * 0.7)),
    [mutItem.id]: Math.max(1, Math.round(mutRef * 0.7)),
  };

  const uiState = createUiState();
  uiState.marketVenue = 'trader';
  const html = renderMarketViewHtml(state, uiState);

  assert.match(html, /is-news-down/);
  assert.match(html, /▼/);
  assert.doesNotMatch(html, /is-news-up/);
  assert.doesNotMatch(html, /▲/);
});

test('gameLoop: スキップ時のブーム到来でplayBoomStartSoundとリザルト通知が動作しフラッシュ演出は出ない', () => {
  const oscFreqs: number[] = [];
  const prevWindow = (globalThis as Record<string, unknown>).window;
  class MockAudioContext {
    currentTime = 0;
    state = 'running';
    destination = {};
    resume() {
      return Promise.resolve();
    }
    suspend() {
      return Promise.resolve();
    }
    createOscillator() {
      return {
        type: 'sine',
        frequency: {
          setValueAtTime(freq: number) {
            oscFreqs.push(freq);
          },
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }

  (globalThis as Record<string, unknown>).window = {
    AudioContext: MockAudioContext,
  };

  try {
    const shownModals: Array<{ title?: string; lines?: readonly string[] }> = [];
    const shownToasts: string[] = [];
    const state = createDefaultState();
    state.debt = 0;
    state.debtCleared = true;
    state.shelf[0] = { id: 'food_r1_base', q: 10 };
    state.bustle = 99.9;
    const runtime = createRuntimeState();
    runtime.running = true;
    runtime.dayFactor = 1;

    const ctx = {
      dom: {
        navDrawer: createMockDialog() as unknown as HTMLDialogElement,
      } as AppContext['dom'],
      state,
      runtime,
      uiState: createUiState(),
      persistState() {},
      renderAll() {},
    } as unknown as AppContext;

    const fx = {
      showUnlockNotice() {},
      showToast(msg: string) {
        shownToasts.push(msg);
      },
    } as unknown as ActionDeps['fx'];

    const modals = {
      showInfoDialog(payload: { title?: string; lines?: readonly string[] }) {
        shownModals.push(payload);
      },
    } as unknown as ModalController;

    const gameLoop = createGameLoopController(ctx, fx, modals);

    // スキップ時にブーム到来（アンロック無し）-> playBoomStartSound が鳴り、結果モーダルに「🔥 ブーム到来！」が出る
    gameLoop.skipCurrentBusinessDay();
    assert.ok(oscFreqs.includes(1318.51), `expected boom fanfare freqs, got ${JSON.stringify(oscFreqs)}`);
    assert.ok(!oscFreqs.includes(392), 'playDayEndSound should not play when boomStarted fanfare plays');
    assert.ok(
      shownModals.some((m) => m.lines?.some((line) => line.includes('🔥 ブーム到来！'))),
      `expected boom start line in modal, got ${JSON.stringify(shownModals)}`
    );

    // ステップ時またはアンロック有りの showDaySummary では重複ファンファーレが鳴らない
    oscFreqs.length = 0;
    gameLoop.showDaySummary(
      {
        finishedDay: 2,
        revenue: 1000,
        profit: 500,
        endReason: 'time',
        endTick: 120,
        boomStarted: true,
        boomDaysRemaining: 2,
      },
      { isAutoEnd: true, suppressDayEndSound: true }
    );
    assert.equal(oscFreqs.length, 0);

    // 通常日のスキップ（boomStarted なし）は playDayEndSound (392Hz 含む) が鳴る
    gameLoop.showDaySummary(
      {
        finishedDay: 3,
        revenue: 1000,
        profit: 500,
        endReason: 'time',
        endTick: 120,
      },
      { isAutoEnd: false }
    );
    assert.ok(oscFreqs.includes(392), `expected dayEnd sound freqs, got ${JSON.stringify(oscFreqs)}`);
    assert.equal(shownToasts.length, 0);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

