/**
 * メイン領域（#app-main）のフェーズ連動オーケストレーション（v2）。
 * 準備フェーズ5タブ（店頭 / 市場 / 探査機 / 設備 / 図鑑）と営業中の店頭ビューを切り替える。
 */
import {
  getGateRepairProgress,
  getStorageCapacity,
  getStorageUsed,
} from '../engine/selectors.ts';
import type { GameState, RuntimeState, UiState } from '../types.ts';
import { renderSection } from './components.ts';
import { escapeHtml } from './format.ts';
import { renderGateContentHtml } from './modals/gate.ts';
import { renderDexViewHtml } from './renderDex.ts';
import { renderFacilitiesLeftPaneHtml } from './renderFacilities.ts';
import { renderMarketViewHtml } from './renderMarket.ts';
import { renderSalvageViewHtml } from './renderSalvage.ts';
import {
  renderBustleHtml,
  renderOverflowDockHtml,
  renderShelfSlotsHtml,
  renderShopStatusBannerHtml,
  renderWarehouseBodyHtml,
  syncShelfSlotsDom,
} from './renderShop.ts';

function renderShopView(
  container: HTMLElement,
  state: GameState,
  uiState: UiState,
  isRunning = false,
  canEditShelf = !isRunning
): void {
  const used = getStorageUsed(state);
  const cap = getStorageCapacity(state);
  const filledSlots = state.shelf.filter((slot) => slot.id !== null).length;

  const shelfSection = renderSection(
    'shelf',
    `陳列棚（${filledSlots}/${state.shelf.length}）`,
    `<div id="shelf-body">${renderShelfSlotsHtml(state, uiState, canEditShelf)}</div>`,
    uiState.closedSections
  );
  const bustleSection = renderSection(
    'bustle',
    '店の賑わい・港の需要',
    `<div id="bustle-body">${renderBustleHtml(state)}</div>`,
    uiState.closedSections
  );
  const overflowDockHtml = `<div id="overflow-dock-body">${renderOverflowDockHtml(state, isRunning)}</div>`;
  const warehouseSection = renderSection(
    'inv',
    `保有倉庫（${used}/${cap}）`,
    `<div id="warehouse-body">${renderWarehouseBodyHtml(state, uiState, isRunning)}</div>`,
    uiState.closedSections
  );

  container.innerHTML = `<div class="view-grid-2col view-shop-grid">
      <section class="pane shop-col-shelf" aria-label="陳列棚と店の賑わい">
        <div id="shop-status-banner">${renderShopStatusBannerHtml(state)}</div>
        ${shelfSection}
        ${bustleSection}
      </section>
      <section class="pane shop-col-warehouse" aria-label="保有倉庫">
        ${overflowDockHtml}
        ${warehouseSection}
      </section>
    </div>`;
}

function renderFacilityView(
  container: HTMLElement,
  state: GameState,
  isRunning: boolean
): void {
  const gateProgress = getGateRepairProgress(state);
  const rightTitle =
    gateProgress.mode === 'debt'
      ? '借金返済 ― 正規ショップ認可'
      : gateProgress.mode === 'complete'
        ? '星間ゲート再起動（100%）'
        : `星間ゲート修復（${gateProgress.pct}%）`;

  container.innerHTML = `<div class="view-grid-2col view-facility-grid">
    <section class="pane" aria-label="設備と自動生産">
      <div class="pane-head">
        <h2 class="pane-title">設備・自動生産</h2>
        <small class="hint">店舗・工房設備の拡張と自動生産ユニットの導入を行います</small>
      </div>
      ${renderFacilitiesLeftPaneHtml(state)}
    </section>
    <section class="pane" aria-label="星間ゲート修復">
      <div class="pane-head">
        <h2 class="pane-title">${escapeHtml(rightTitle)}</h2>
      </div>
      <div id="facility-gate-body">${renderGateContentHtml(state, isRunning)}</div>
    </section>
  </div>`;
}

export function renderMain(
  container: HTMLElement,
  state: GameState,
  runtime: RuntimeState,
  uiState: UiState
): void {
  if (runtime.running) {
    renderShopView(container, state, uiState, true, runtime.paused);
    return;
  }

  switch (uiState.prepTab) {
    case 'market':
      container.innerHTML = renderMarketViewHtml(state, uiState);
      break;
    case 'salvage':
      container.innerHTML = renderSalvageViewHtml(state, uiState);
      break;
    case 'facility':
      renderFacilityView(container, state, runtime.running);
      break;
    case 'dex':
      container.innerHTML = renderDexViewHtml(state, uiState);
      break;
    case 'shop':
    default:
      renderShopView(container, state, uiState, false, true);
      break;
  }
}

const lastTickHtml = new WeakMap<HTMLElement, string>();

function setInnerHtmlIfChanged(el: HTMLElement, html: string): void {
  if (lastTickHtml.get(el) === html && el.childNodes.length > 0) return;
  el.innerHTML = html;
  lastTickHtml.set(el, html);
}

export function renderMainTickFrame(state: GameState, uiState: UiState): void {
  const shopStatusBanner = document.getElementById('shop-status-banner');
  if (shopStatusBanner) {
    setInnerHtmlIfChanged(shopStatusBanner, renderShopStatusBannerHtml(state));
  }
  const shelfBody = document.getElementById('shelf-body');
  if (shelfBody) {
    if (syncShelfSlotsDom(shelfBody, state, uiState, false)) {
      lastTickHtml.delete(shelfBody);
    } else {
      setInnerHtmlIfChanged(shelfBody, renderShelfSlotsHtml(state, uiState, false));
    }
    const shelfSecTitle = document.querySelector('#sec-shelf .sec-title');
    if (shelfSecTitle) {
      const filled = state.shelf.filter((slot) => slot.id !== null).length;
      const nextTitle = `陳列棚（${filled}/${state.shelf.length}）`;
      if (shelfSecTitle.textContent !== nextTitle) {
        shelfSecTitle.textContent = nextTitle;
      }
    }
  }
  const bustleBody = document.getElementById('bustle-body');
  if (bustleBody) {
    setInnerHtmlIfChanged(bustleBody, renderBustleHtml(state));
  }
  const overflowDockBody = document.getElementById('overflow-dock-body');
  if (overflowDockBody) {
    setInnerHtmlIfChanged(overflowDockBody, renderOverflowDockHtml(state, true));
  }
  const warehouseBody = document.getElementById('warehouse-body');
  if (warehouseBody) {
    setInnerHtmlIfChanged(warehouseBody, renderWarehouseBodyHtml(state, uiState, true));
    const invSecTitle = document.querySelector('#sec-inv .sec-title');
    if (invSecTitle) {
      const nextTitle = `保有倉庫（${getStorageUsed(state)}/${getStorageCapacity(state)}）`;
      if (invSecTitle.textContent !== nextTitle) {
        invSecTitle.textContent = nextTitle;
      }
    }
  }
}
