/**
 * メイン領域（#app-main）のフェーズ連動オーケストレーション。
 * 準備フェーズ4タブ（店頭 / 市場 / 設備 / 図鑑）と営業フェーズ（ライブビュー）を切り替える。
 */
import {
  getDailyEnergyMax,
  getEffectivePhaseConfig,
  getMasteryLevel,
  getStorageCapacity,
  getStorageUsed,
} from '../engine/selectors.ts';
import type { GameState, RuntimeState, UiState } from '../types.ts';
import { renderSection } from './components.ts';
import { escapeHtml } from './format.ts';
import { renderRankContentHtml } from './modals.ts';
import {
  renderDexViewHtml,
  renderSaturationHtml,
  renderShelfSlotsHtml,
} from './renderCenter.ts';
import {
  renderLiveRestockPanelHtml,
  renderMarketViewHtml,
  renderWarehouseBodyHtml,
} from './renderLeft.ts';
import { renderFacilityListHtml, renderLogBox } from './renderRight.ts';

function renderShopView(container: HTMLElement, state: GameState, uiState: UiState): void {
  const energyMax = getDailyEnergyMax(state);
  const masteryLv = getMasteryLevel(state);
  const used = getStorageUsed(state);
  const cap = getStorageCapacity(state);
  const stocked = state.shelf.filter((slot) => slot.id && slot.q > 0).length;
  const filledSlots = state.shelf.filter((slot) => slot.id !== null).length;

  const statusBarHtml = `<div class="shop-status-bar">
    <span class="status-chip">WORK EN <b class="mono">${state.en}/${energyMax}</b><span class="inline-unit">（熟練Lv${masteryLv}）</span></span>
    <span class="status-chip">倉庫 <b class="mono">${used}/${cap}</b><span class="inline-unit">枠</span></span>
    <span class="status-chip">棚稼働 <b class="mono">${stocked}/${state.shelf.length}</b><span class="inline-unit">枠</span></span>
  </div>`;

  const shelfSection = renderSection(
    'shelf',
    `陳列棚（${filledSlots}/${state.shelf.length}）`,
    renderShelfSlotsHtml(state, uiState),
    uiState.closedSections
  );
  const satSection = renderSection(
    'sat',
    'ジャンル別 市場飽和度',
    renderSaturationHtml(state),
    uiState.closedSections
  );
  const warehouseSection = renderSection(
    'inv',
    `保有倉庫・リビルド（${used}/${cap}）`,
    renderWarehouseBodyHtml(state, uiState),
    uiState.closedSections
  );

  container.innerHTML = `${statusBarHtml}
    <div class="view-grid-2col view-shop-grid">
      <section class="pane shop-col-shelf" aria-label="陳列棚と市場飽和度">
        ${shelfSection}
        ${satSection}
      </section>
      <section class="pane shop-col-warehouse" aria-label="保有倉庫とリビルド">
        ${warehouseSection}
      </section>
    </div>`;
}

function renderFacilityView(
  container: HTMLElement,
  state: GameState,
  isRunning: boolean
): void {
  const rankCfg = getEffectivePhaseConfig(state);
  container.innerHTML = `<div class="view-grid-2col view-facility-grid">
    <section class="pane" aria-label="設備投資">
      <div class="pane-head">
        <h2 class="pane-title">設備投資</h2>
        <small class="hint">店舗設備の導入・強化を行います</small>
      </div>
      <div class="facility-list">${renderFacilityListHtml(state)}</div>
    </section>
    <section class="pane" aria-label="店舗ランクと昇格">
      <div class="pane-head">
        <h2 class="pane-title">店舗ランク: ${escapeHtml(rankCfg.rankLabel)}</h2>
      </div>
      ${renderRankContentHtml(state, isRunning)}
    </section>
  </div>`;
}

function renderLiveView(
  container: HTMLElement,
  state: GameState,
  runtime: RuntimeState,
  uiState: UiState
): void {
  const filledSlots = state.shelf.filter((slot) => slot.id !== null).length;
  const shelfSec = renderSection(
    'live-shelf',
    `陳列棚（${filledSlots}/${state.shelf.length}）`,
    `<div id="live-shelf-body">${renderShelfSlotsHtml(state, uiState)}</div>`,
    uiState.closedSections
  );
  const restockHtml = runtime.paused
    ? renderLiveRestockPanelHtml(state, runtime.soldOutPaused)
    : '';
  const logOpenAttr = uiState.closedSections.log ? '' : ' open';
  const logSec = `<details class="sec" id="sec-log" data-sec="log"${logOpenAttr}>
    <summary class="sec-hd">
      <span class="sec-title">営業ログ</span>
      <span class="sec-caret" aria-hidden="true">▼</span>
    </summary>
    <div class="sec-body">
      <div id="log-box" class="log-box" aria-live="off"></div>
    </div>
  </details>`;
  const satSec = renderSection(
    'live-sat',
    'ジャンル別 市場飽和度',
    `<div id="live-sat-body">${renderSaturationHtml(state)}</div>`,
    uiState.closedSections
  );

  container.innerHTML = `<div class="view-grid-2col view-live-grid">
    <div class="live-col-left">
      <section class="pane" aria-label="営業中の陳列棚">
        ${shelfSec}
      </section>
      ${restockHtml}
    </div>
    <div class="live-col-right">
      <section class="pane" aria-label="営業ログと市場飽和度">
        ${logSec}
        ${satSec}
      </section>
    </div>
  </div>`;

  const logBox = document.getElementById('log-box');
  if (logBox) {
    renderLogBox(logBox, state);
  }
}

export function renderMain(
  container: HTMLElement,
  state: GameState,
  runtime: RuntimeState,
  uiState: UiState
): void {
  if (runtime.running) {
    renderLiveView(container, state, runtime, uiState);
    return;
  }

  switch (uiState.prepTab) {
    case 'market':
      container.innerHTML = renderMarketViewHtml(state, uiState);
      break;
    case 'facility':
      renderFacilityView(container, state, runtime.running);
      break;
    case 'dex':
      container.innerHTML = renderDexViewHtml(state, uiState);
      break;
    case 'shop':
    default:
      renderShopView(container, state, uiState);
      break;
  }
}

export function renderMainTickFrame(state: GameState, uiState: UiState): void {
  const shelfBody = document.getElementById('live-shelf-body');
  if (shelfBody) {
    shelfBody.innerHTML = renderShelfSlotsHtml(state, uiState);
    const shelfSecTitle = document.querySelector('#sec-live-shelf .sec-title');
    if (shelfSecTitle) {
      const filled = state.shelf.filter((slot) => slot.id !== null).length;
      shelfSecTitle.textContent = `陳列棚（${filled}/${state.shelf.length}）`;
    }
  }
  const logBox = document.getElementById('log-box');
  if (logBox) {
    renderLogBox(logBox, state);
  }
  const satBody = document.getElementById('live-sat-body');
  if (satBody) {
    satBody.innerHTML = renderSaturationHtml(state);
  }
}
