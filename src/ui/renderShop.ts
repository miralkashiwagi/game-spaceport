/**
 * 店頭タブ（陳列棚・市場飽和度・保有倉庫＆リビルド）描画。
 */
import { REBUILD_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getItem } from '../data/registry.ts';
import {
  getCurrentNews,
  getCurrentPrice,
  getDailyEnergyMax,
  getInventoryCount,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildRemainingToImprove,
  getSoldCount,
  getTurnover,
  hasStorageSlot,
  isRebuildUnlocked,
} from '../engine/selectors.ts';
import type { GameState, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderSoldProgress,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';
import { renderAutoTogglePair } from './renderDex.ts';

export function renderShelfSlotsHtml(state: GameState, uiState: UiState): string {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  return state.shelf
    .map((slot, index) => {
      const item = slot.id ? getItem(slot.id) : null;
      const currentPrice = item ? getCurrentPrice(state, item.id) : 0;
      const priceArrow = item
        ? currentPrice > item.sellPrice
          ? ' <span class="price-up">▲</span>'
          : currentPrice < item.sellPrice
            ? ' <span class="price-down">▼</span>'
            : ''
        : '';
      const isSoldFlash = now < (uiState.soldFlashUntil[index] ?? 0);

      return `<div class="slot-card ${item ? '' : 'is-empty'}${isSoldFlash ? ' is-sold-flash' : ''}" data-slot-index="${index}">
        <span class="slot-num mono">#${index + 1}</span>
        <button type="button" class="lock-shelf slot-pick" data-action="open-pick" data-slot="${index}">
          <span>${item ? `${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}` : '<span style="color:var(--text-dim)">＋ 商品をセット</span>'}</span>
          <span style="font-size:11px;color:var(--accent)">変更 ▾</span>
        </button>
        ${
          item
            ? `<div class="slot-meta">
                <div class="slot-stats">
                  <span><span class="mono" style="font-weight:700">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  <span>棚在庫 <span class="mono qty-accent">${slot.q}</span></span>
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  ${renderSoldProgress(getSoldCount(state, item.id))}
                </div>
                <div class="row-actions">
                  ${renderAutoTogglePair(state, item.id, true)}
                  <button type="button" class="lock-shelf btn-sm" data-action="remove-slot" data-slot="${index}">外す</button>
                </div>
              </div>`
            : ''
        }
      </div>`;
    })
    .join('');
}

export function renderSaturationHtml(state: GameState): string {
  return (
    GENRES.map((genre) => {
      const satVal = state.sat[genre.id] || 0;
      const turnover = getTurnover(state, genre.id);
      return renderGauge(
        satVal,
        100,
        genre.color,
        `${genre.name} 飽和 ${Math.round(satVal)}% 回転率 ×${turnover.toFixed(2)}`
      );
    }).join('') +
    '<small class="hint">同ジャンルを売り続けると回転率が低下。別ジャンル販売や日次経過で回復します。</small>'
  );
}

export function renderWarehouseBodyHtml(state: GameState, uiState: UiState): string {
  const energyMax = getDailyEnergyMax(state);
  const isEnReduced = (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;
  const batchSize = REBUILD_CONFIG.bulkBatchSize;

  let invBody =
    renderGauge(state.en, energyMax, '#4de2c5', `工房エネルギー ${state.en} / ${energyMax}`) +
    '<small class="hint" style="margin-bottom:8px">1枠1種類（個数上限なし）。棚に出した商品は枠を使いません。</small>';

  let hasInventory = false;
  for (const item of ITEMS) {
    const qty = getInventoryCount(state, item.id);
    if (!hasStorageSlot(state, item.id)) continue;
    hasInventory = true;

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
      const canBatch = qty >= cost * batchSize && state.en >= energy * batchSize;
      const canAll = state.lv.print > 0 && can1;
      rebuildHtml = `<div class="rebuild-controls">
        <span class="rebuild-label">リビルド</span>
        <span class="lock-run row-actions">
          <button type="button" class="btn-sm btn-pri" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="1"${can1 ? '' : ' disabled'}>×1</button>
          <button type="button" class="btn-sm" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="${batchSize}"${canBatch ? '' : ' disabled'}>×${batchSize}</button>
          <button type="button" class="btn-sm" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="all"${canAll ? '' : ' disabled'}${state.lv.print > 0 ? '' : ' title="量子3Dプリンタで解放"'}>All</button>
          <button type="button" class="btn-sm" data-action="open-rebuild" data-id="${escapeHtml(item.id)}">詳細</button>
        </span>
        ${hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : ''}
      </div>
      <small class="rebuild-meta">消費 ${cost}個 / <span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span>${remaining > 0 ? ` ・ あと${remaining}個販売で消費-1` : ' ・ 最小消費'}</small>`;
    }

    const armed = uiState.discardArmedId === item.id;
    invBody += `<div class="card-item">
      <div class="card-top">
        <button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}を陳列" ${state.shelf.some((slot) => !slot.id) ? '' : 'disabled'}>
          ${renderItemLabel(item.id)}
          <span class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'}">×${qty}</span>
          ${renderGenreBadge(item.genre)}
        </button>
        <span class="lock-run row-actions">
          <button type="button" class="btn-danger ${armed ? 'is-armed' : ''}" data-action="discard" data-id="${escapeHtml(item.id)}">
            ${armed ? '本当に廃棄？' : '廃棄'}
          </button>
        </span>
      </div>
      <div class="card-meta-line">${renderSoldProgress(sold)}</div>
      ${rebuildHtml}
    </div>`;
  }

  if (!hasInventory) {
    invBody += '<small class="hint">倉庫は空です。市場タブから調達しましょう。</small>';
  }

  return invBody;
}
