/**
 * 店頭タブ（陳列棚・港の需要動向・保有倉庫＆リビルド）描画。
 */
import { BUSTLE_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getItem } from '../data/registry.ts';
import {
  getBustle,
  getCurrentNews,
  getCurrentPrice,
  getDailyEnergyMax,
  getInventoryCount,
  getMorningAutoTargetQty,
  getRealtimeAutoTargetQty,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildRemainingToImprove,
  getRemovableZeroStockShelfSlotIndices,
  getRemovableZeroStockStorageItemIds,
  getSoldCount,
  getTurnover,
  hasStorageSlot,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
} from '../engine/selectors.ts';
import type { GameState, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderScannerSegmentToggle,
  renderSellPriceArrow,
  renderSoldProgress,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderShelfSlotsHtml(
  state: GameState,
  uiState: UiState,
  canEditShelf = true
): string {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  const removableIndices = getRemovableZeroStockShelfSlotIndices(state);
  const toolbarHtml =
    removableIndices.length > 0
      ? `<div class="shelf-toolbar"><button type="button" class="btn-sm lock-shelf shelf-cleanup-btn" data-action="clear-zero-stock-shelf"${canEditShelf ? '' : ' disabled'}>在庫0を一括撤去（${removableIndices.length}件）</button></div>`
      : '';

  const slotsHtml = state.shelf
    .map((slot, index) => {
      const item = slot.id ? getItem(slot.id) : null;
      const currentPrice = item ? getCurrentPrice(state, item.id) : 0;
      const priceArrow = item ? renderSellPriceArrow(currentPrice, item.sellPrice) : '';
      const isSoldFlash = now < (uiState.soldFlashUntil[index] ?? 0);
      const isZeroStock = Boolean(item && slot.q <= 0);

      const autoChips: string[] = [];
      if (item && isMorningAutoUnlocked(state, item.id) && state.autoMorning[item.id]) {
        autoChips.push(
          `<span class="status-chip is-auto mono">朝${getMorningAutoTargetQty(state, item.id)}</span>`
        );
      }
      if (item && isRealtimeAutoUnlocked(state, item.id) && state.autoRealtime[item.id]) {
        autoChips.push(
          `<span class="status-chip is-auto mono">随時${getRealtimeAutoTargetQty(state, item.id)}</span>`
        );
      }

      const cardClasses = [
        'slot-card',
        item ? (isZeroStock ? 'is-zero-stock' : '') : 'is-empty',
        isSoldFlash ? 'is-sold-flash' : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `<div class="${cardClasses}" data-slot-index="${index}">
        <button type="button" class="lock-shelf slot-pick" data-action="open-pick" data-slot="${index}">
          <span class="slot-pick-main">${item ? renderItemLabel(item.id) : '<span style="color:var(--text-dim)">＋ 商品をセット</span>'}</span>
          <span class="slot-pick-action">変更 ▾</span>
        </button>
        ${
          item
            ? `<button type="button" class="btn-icon btn-menu-more" data-action="open-shelf-menu" data-slot="${index}" aria-label="棚 #${index + 1} のメニュー">⋮</button>`
            : ''
        }
        ${
          item
            ? `<div class="slot-meta">
                <div class="slot-stats">
                  ${renderGenreBadge(item.genre)}
                  <span><span class="mono" style="font-weight:700">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  <span>棚在庫 <span class="mono ${slot.q > 0 ? 'qty-accent' : 'qty-zero'}">${slot.q}</span></span>
                  ${isZeroStock ? '<span class="status-chip is-sold-out">在庫切れ</span>' : ''}
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  ${renderSoldProgress(getSoldCount(state, item.id), item.id)}
                </div>
                ${autoChips.length > 0 ? `<div class="slot-auto-chips">${autoChips.join('')}</div>` : ''}
              </div>`
            : ''
        }
      </div>`;
    })
    .join('');

  return `${toolbarHtml}${slotsHtml}`;
}

function getTurnoverStatus(pct: number): { label: string; toneClass: string } {
  if (pct >= 150) return { label: '特需', toneClass: 'is-boom' };
  if (pct >= 115) return { label: '高需要', toneClass: 'is-high' };
  if (pct >= 85) return { label: '安定', toneClass: 'is-normal' };
  if (pct >= 60) return { label: '低調', toneClass: 'is-low' };
  return { label: '不振', toneClass: 'is-critical' };
}

export function renderBustleHtml(state: GameState): string {
  const bustle = Math.round(getBustle(state));
  const hasSynergy = state.daySoldGenres.length >= 2;
  const bustleToneClass =
    bustle >= 70 ? 'is-high' : bustle >= 30 ? 'is-warm' : 'is-normal';

  const bustlePanelHtml = `<div class="bustle-panel">
    <div class="bustle-head">
      <span class="bustle-title">店の賑わい</span>
      ${hasSynergy ? '<span class="bustle-synergy-badge">✨ 複数ジャンル相乗中</span>' : ''}
    </div>
    <div class="bustle-gauge ${bustleToneClass}">
      <progress class="bustle-progress" max="${BUSTLE_CONFIG.bustleMax}" value="${bustle}" aria-label="店の賑わい ${bustle}%"></progress>
      <b class="gauge-text">賑わい ${bustle}%</b>
    </div>
    <small class="hint">商品を売るほど賑わいが高まり、来客や購入意欲がアップします。複数ジャンルが売れると相乗効果でさらに盛り上がります。</small>
  </div>`;

  const rowsHtml = GENRES.map((genre) => {
    const turnover = getTurnover(state, genre.id);
    const pct = Math.round(turnover * 100);
    const { label, toneClass } = getTurnoverStatus(pct);
    const barHtml =
      pct > 100
        ? `<span class="turnover-bar is-positive" style="left:50%;width:${Math.min(50, ((pct - 100) / 100) * 50).toFixed(1)}%"></span>`
        : pct < 100
          ? `<span class="turnover-bar is-negative" style="right:50%;width:${Math.min(50, ((100 - pct) / 100) * 50).toFixed(1)}%"></span>`
          : '<span class="turnover-bar is-neutral" style="left:50%;width:0%"></span>';

    return `<div class="turnover-row ${toneClass}">
      <span class="turnover-genre">${renderGenreBadge(genre.id)}</span>
      <div class="turnover-meter" aria-label="${escapeHtml(genre.name)} 需要 ${escapeHtml(label)}">
        <span class="turnover-center-line" aria-hidden="true"></span>
        ${barHtml}
      </div>
      <span class="turnover-status">${escapeHtml(label)}</span>
    </div>`;
  }).join('');

  return `${bustlePanelHtml}
    <div class="demand-subsection">
      <div class="demand-subhead">港の需要動向</div>
      ${rowsHtml}
      <small class="hint">銀河ニュースによってジャンルごとの需要が変動します。</small>
    </div>`;
}

export function renderWarehouseBodyHtml(
  state: GameState,
  _uiState?: UiState,
  isRunning = false
): string {
  const energyMax = getDailyEnergyMax(state);
  const isEnReduced = (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
  const emptySlotIds = getRemovableZeroStockStorageItemIds(state);
  const cleanupBtnHtml =
    emptySlotIds.length > 0
      ? `<button type="button" class="btn-sm lock-run warehouse-cleanup-btn" data-action="discard-zero-stock"${isRunning ? ' disabled' : ''}>在庫0を一括撤去（${emptySlotIds.length}件）</button>`
      : '';

  const scannerToggleHtml = renderScannerSegmentToggle(state, 'warehouse-scanner-toggle');

  let invBody =
    renderGauge(state.en, energyMax, '#4de2c5', `工房エネルギー ${state.en} / ${energyMax}`) +
    scannerToggleHtml +
    `<div class="warehouse-toolbar">
      <small class="hint">1枠1種類（個数上限なし）。棚に出した商品は枠を使いません。</small>
      ${cleanupBtnHtml}
    </div>`;

  const hasEmptyShelf = state.shelf.some((slot) => !slot.id);
  let hasInventory = false;
  for (const item of ITEMS) {
    const qty = getInventoryCount(state, item.id);
    if (!hasStorageSlot(state, item.id)) continue;
    hasInventory = true;
    const stockActionLabel = hasEmptyShelf
      ? `${item.name}を陳列`
      : `${item.name}を棚と入れ替え`;

    const sold = getSoldCount(state, item.id);
    let rebuildHtml = '';
    if (item.rebuild && isRebuildUnlocked(state, item.id)) {
      const hasUnknown =
        !state.disc[item.rebuild.to] ||
        (item.rebuild.mutation && !state.disc[item.rebuild.mutation.itemId]);
      const cost = getRebuildCost(state, item.id);
      const energy = getRebuildEnergyCost(state, item.id);
      const remaining = getRebuildRemainingToImprove(state, item.id);
      const can1 = qty >= cost && state.en >= energy;
      rebuildHtml = `<div class="rebuild-controls">
        <span class="lock-run row-actions">
          <button type="button" class="btn-sm btn-pri" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="1"${can1 ? '' : ' disabled'}>リビルド（${cost}→1）</button>
          <button type="button" class="btn-sm" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="all"${can1 ? '' : ' disabled'}>全リビルド</button>
        </span>
        ${hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : ''}
      </div>
      <small class="rebuild-meta">消費 ${cost}個 / <span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span>${remaining > 0 ? ` ・ あと${remaining}個販売で消費-1個` : ''}</small>`;
    }

    invBody += `<div class="card-item">
      <div class="card-top">
        <button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(stockActionLabel)}">
          ${renderItemLabel(item.id)}
          <span class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'}">×${qty}</span>
        </button>
        <button type="button" class="btn-icon btn-menu-more" data-action="open-warehouse-menu" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}のメニュー">⋮</button>
      </div>
      <div class="card-meta-line">${renderGenreBadge(item.genre)}${renderSoldProgress(sold, item.id)}</div>
      ${rebuildHtml}
    </div>`;
  }

  if (!hasInventory) {
    invBody += '<small class="hint">倉庫は空です。市場タブから調達しましょう。</small>';
  }

  return invBody;
}
