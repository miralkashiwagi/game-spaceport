/**
 * 店頭タブ（陳列棚・ジャンル別売れ行き・保有倉庫＆リビルド）描画。
 */
import { GENRES, ITEMS, getItem } from '../data/registry.ts';
import {
  getCurrentNews,
  getCurrentPrice,
  getDailyEnergyMax,
  getInventoryCount,
  getMorningAutoTargetQty,
  getRealtimeAutoTargetQty,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildRemainingToImprove,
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
  renderSoldProgress,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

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

      const autoChips: string[] = [];
      if (item && isMorningAutoUnlocked(state, item.id) && state.autoMorning[item.id]) {
        autoChips.push(
          `<span class="dex-chip is-auto mono">朝${getMorningAutoTargetQty(state, item.id)}</span>`
        );
      }
      if (item && isRealtimeAutoUnlocked(state, item.id) && state.autoRealtime[item.id]) {
        autoChips.push(
          `<span class="dex-chip is-auto mono">随時${getRealtimeAutoTargetQty(state, item.id)}</span>`
        );
      }

      return `<div class="slot-card ${item ? '' : 'is-empty'}${isSoldFlash ? ' is-sold-flash' : ''}" data-slot-index="${index}">
        <span class="slot-num mono">#${index + 1}</span>
        <button type="button" class="lock-shelf slot-pick" data-action="open-pick" data-slot="${index}">
          <span>${item ? `${renderItemLabel(item.id)} ${renderGenreBadge(item.genre)}` : '<span style="color:var(--text-dim)">＋ 商品をセット</span>'}</span>
          <span style="font-size:11px;color:var(--accent)">変更 ▾</span>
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
                  <span><span class="mono" style="font-weight:700">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  <span>棚在庫 <span class="mono qty-accent">${slot.q}</span></span>
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  ${renderSoldProgress(getSoldCount(state, item.id))}
                </div>
                ${autoChips.length > 0 ? `<div class="slot-auto-chips">${autoChips.join('')}</div>` : ''}
              </div>`
            : ''
        }
      </div>`;
    })
    .join('');
}

function getTurnoverStatus(pct: number): { label: string; toneClass: string } {
  if (pct >= 115) return { label: '好調', toneClass: 'is-high' };
  if (pct >= 85) return { label: '通常', toneClass: 'is-normal' };
  if (pct >= 60) return { label: 'やや低下', toneClass: 'is-low' };
  return { label: '低下', toneClass: 'is-critical' };
}

export function renderSaturationHtml(state: GameState): string {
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
      <div class="turnover-row-head">
        <span class="turnover-genre">${renderGenreBadge(genre.id)}</span>
        <span class="turnover-status">${escapeHtml(label)}</span>
      </div>
      <div class="turnover-meter" aria-label="${escapeHtml(genre.name)} 売れ行き ${escapeHtml(label)}">
        <span class="turnover-center-line" aria-hidden="true"></span>
        ${barHtml}
      </div>
    </div>`;
  }).join('');

  return `${rowsHtml}<small class="hint">同ジャンルを売り続けると回転率が低下。別ジャンル販売や日次経過で回復します。</small>`;
}

export function renderWarehouseBodyHtml(state: GameState, _uiState?: UiState): string {
  const energyMax = getDailyEnergyMax(state);
  const isEnReduced = (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1;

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
      const allBtnHtml =
        state.lv.print > 0
          ? `<button type="button" class="btn-sm" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="all"${can1 ? '' : ' disabled'}>All</button>`
          : '';
      rebuildHtml = `<div class="rebuild-controls">
        <span class="rebuild-label">リビルド</span>
        <span class="lock-run row-actions">
          <button type="button" class="btn-sm btn-pri" data-action="rebuild" data-id="${escapeHtml(item.id)}" data-count="1"${can1 ? '' : ' disabled'}>×1</button>
          ${allBtnHtml}
        </span>
        ${hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : ''}
      </div>
      <small class="rebuild-meta">消費 ${cost}個 / <span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span>${remaining > 0 ? ` ・ あと${remaining}個販売で消費-1個` : ''}</small>`;
    }

    invBody += `<div class="card-item">
      <div class="card-top">
        <button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}を陳列" ${state.shelf.some((slot) => !slot.id) ? '' : 'disabled'}>
          ${renderItemLabel(item.id)}
          <span class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'}">×${qty}</span>
          ${renderGenreBadge(item.genre)}
        </button>
        <button type="button" class="btn-icon btn-menu-more" data-action="open-warehouse-menu" data-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)}のメニュー">⋮</button>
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
