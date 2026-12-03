/**
 * 陳列棚・市場飽和度・図鑑/卸ビュー描画ヘルパー。
 */
import { SHOP_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getGenre, getItem } from '../data/registry.ts';
import {
  getCurrentPrice,
  getRebuildCost,
  getSoldCount,
  getTurnover,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildUnlocked,
  isWholesaleUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, ItemSourceFilter, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderSoldProgress,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

function renderPriceCompare(item: ItemDef): string {
  const fmt = (v: number) => (v > 0 ? `${formatNumber(v)}` : '—');
  return `<div class="dex-prices">
    <div class="dex-price-cell"><span>卸</span><b class="mono">${fmt(item.wholesalePrice)}</b></div>
    <div class="dex-price-cell"><span>市場</span><b class="mono">${fmt(item.buyPrice)}</b></div>
    <div class="dex-price-cell"><span>自動</span><b class="mono">${fmt(item.autoBuyPrice)}</b></div>
    <div class="dex-price-cell is-sell"><span>売値</span><b class="mono">${fmt(item.sellPrice)}</b></div>
  </div>`;
}

function renderItemSource(item: ItemDef): string {
  if (item.source === 'shop') {
    return SHOP_CONFIG.find((shop) => shop.id === item.shopId)?.name ?? '常設店舗';
  }
  if (item.source === 'trader') {
    return `定期行商 ${item.id.split('_')[1]?.toUpperCase() ?? ''}`;
  }
  if (item.source === 'salvage') return '宙域サルベージ';
  if (item.source === 'byproduct') return 'リビルド副産物';
  if (item.source === 'mutation') {
    const group = item.id.split('_')[1];
    return group === 'f' ? '宙域サルベージ（変異）' : group === 'g' ? 'G系リサイクル' : 'リビルド変異';
  }
  return item.id.split('_')[1] === 'g' ? 'G系リサイクル' : 'リビルド';
}

export function renderAutoTogglePair(state: GameState, itemId: string, compact = false): string {
  const morningUnlocked = isMorningAutoUnlocked(state, itemId);
  const realtimeUnlocked = isRealtimeAutoUnlocked(state, itemId);
  if (!morningUnlocked && !realtimeUnlocked) return '';

  const mOn = Boolean(state.autoMorning[itemId]);
  const rOn = Boolean(state.autoRealtime[itemId]);
  const cls = compact ? 'auto-toggle-pair is-compact' : 'auto-toggle-pair';

  const mBtn = morningUnlocked
    ? `<button type="button" class="btn-sm ${mOn ? 'btn-pri' : ''}" data-action="toggle-auto-morning" data-id="${escapeHtml(itemId)}">朝補充 ${mOn ? 'ON' : 'OFF'}</button>`
    : '';
  const rBtn = realtimeUnlocked
    ? `<button type="button" class="btn-sm ${rOn ? 'btn-pri' : ''}" data-action="toggle-auto-realtime" data-id="${escapeHtml(itemId)}">随時補充 ${rOn ? 'ON' : 'OFF'}</button>`
    : '';

  return `<div class="${cls}">${mBtn}${rBtn}</div>`;
}

function renderDexCard(state: GameState, item: ItemDef): string {
  const genre = getGenre(item.genre);
  const genreColor = genre?.color ?? '#8b9eb8';
  const discovered = Boolean(state.disc[item.id]);
  const sold = getSoldCount(state, item.id);
  const recipe = item.rebuild;

  let html = `<article class="dex-card" style="--c:${genreColor}">`;

  if (discovered) {
    html += `<div class="dex-card-head">
      ${renderItemLabel(item.id, { small: true })}
      ${renderGenreBadge(item.genre)}
    </div>
    <div class="dex-meta-row"><small>販売 <span class="mono">${formatNumber(sold)}</span>個</small></div>
    ${renderPriceCompare(item)}`;
  } else {
    html += `<div class="dex-card-head">
      <b class="item-name">？？？</b>
      ${renderGenreBadge(item.genre)}
    </div>
    <small>未発見</small>`;
  }

  html += `<small class="dex-source">入手元: ${escapeHtml(renderItemSource(item))}</small>`;

  if (recipe) {
    html += renderGauge(
      sold,
      recipe.unlockSold,
      '#f5c542',
      isRebuildUnlocked(state, item.id)
        ? '解析完了'
        : `解析 ${sold} / ${recipe.unlockSold}`
    );
  }

  if (discovered && recipe) {
    const targetItem = getItem(recipe.to);
    const targetName = state.disc[recipe.to] && targetItem ? escapeHtml(targetItem.name) : '？？？';
    const costPrefix = isRebuildUnlocked(state, item.id)
      ? `消費${getRebuildCost(state, item.id)}個 `
      : '';
    let mutLine = '';
    if (recipe.mutation) {
      const mutItem = getItem(recipe.mutation.itemId);
      const mutDisc = Boolean(state.disc[recipe.mutation.itemId]);
      const mutText =
        mutDisc && mutItem
          ? `${escapeHtml(mutItem.name)} ${Math.round(recipe.mutation.baseRate * 100)}%`
          : '？？？';
      mutLine = `<br>変異: ${mutText}`;
    }
    html += `<small>${costPrefix}→ ${targetName}${mutLine}</small>`;
  }

  if (discovered && !item.isMutation) {
    const autoPair = renderAutoTogglePair(state, item.id);
    if (autoPair) {
      html += autoPair;
    }
  }
  if (discovered && item.wholesaleEligible && isWholesaleUnlocked(state, item.id)) {
    html += `<div class="lock-run dex-wholesale">
      <small style="margin:0">卸発注 <span class="mono">${formatNumber(item.wholesalePrice)}</span> CR</small>
      <span class="row-actions">
        <button type="button" class="btn-sm" data-action="buy-wholesale" data-id="${escapeHtml(item.id)}" data-qty="1">+1</button>
        <button type="button" class="btn-sm btn-pri" data-action="buy-wholesale" data-id="${escapeHtml(item.id)}" data-qty="10">+10</button>
        <button type="button" class="btn-sm" data-action="buy-wholesale" data-id="${escapeHtml(item.id)}" data-qty="25">+25</button>
        <button type="button" class="btn-sm" data-action="buy-wholesale" data-id="${escapeHtml(item.id)}" data-qty="50">+50</button>
      </span>
    </div>`;
  }

  return `${html}</article>`;
}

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

export function renderDexViewHtml(state: GameState, uiState: UiState): string {
  const sourceOptions: readonly [ItemSourceFilter, string][] = [
    ['all', 'すべて'],
    ['shop', '常設店'],
    ['trader', '行商'],
    ['salvage', 'サルベージ'],
    ['byproduct', '副産物'],
    ['rebuild', 'リビルド'],
    ['mutation', '変異'],
  ];
  const autoMorningItems = ITEMS.filter((item) => state.disc[item.id] && isMorningAutoUnlocked(state, item.id));
  const autoRealtimeItems = ITEMS.filter((item) => state.disc[item.id] && isRealtimeAutoUnlocked(state, item.id));
  const morningAllOn = autoMorningItems.length > 0 && autoMorningItems.every((item) => Boolean(state.autoMorning[item.id]));
  const realtimeAllOn = autoRealtimeItems.length > 0 && autoRealtimeItems.every((item) => Boolean(state.autoRealtime[item.id]));

  let html = `<section class="pane" aria-label="商品図鑑・卸発注">
    <div class="bulk-auto-controls">
      <span class="hint">自動補充の一括設定</span>
      ${autoMorningItems.length ? `<button type="button" class="btn-sm" data-action="bulk-auto-morning" data-enabled="${morningAllOn ? '0' : '1'}">朝補充を全${morningAllOn ? 'OFF' : 'ON'}</button>` : ''}
      ${autoRealtimeItems.length ? `<button type="button" class="btn-sm" data-action="bulk-auto-realtime" data-enabled="${realtimeAllOn ? '0' : '1'}">随時補充を全${realtimeAllOn ? 'OFF' : 'ON'}</button>` : ''}
      ${!autoMorningItems.length && !autoRealtimeItems.length ? '<small class="hint" style="margin:0">累計100個販売で自動補充が解放されます</small>' : ''}
    </div>`;

  html += `<div class="filter-bar">
    <button type="button" class="btn-sm ${uiState.dexFilter === 'all' ? 'is-active' : ''}" data-action="set-dex-filter" data-filter="all">
      すべて（${ITEMS.length}）
    </button>
    ${GENRES.map(
      (genre) => `<button type="button" class="btn-sm ${uiState.dexFilter === genre.id ? 'is-active' : ''}" data-action="set-dex-filter" data-filter="${escapeHtml(genre.id)}">
        ${escapeHtml(genre.name)}
      </button>`
    ).join('')}
  </div>`;

  const genreItems = ITEMS.filter((item) => uiState.dexFilter === 'all' || item.genre === uiState.dexFilter);
  html += `<div class="filter-bar source-filter-bar">
    ${sourceOptions
      .map(([source, label]) => {
        const count =
          source === 'all'
            ? genreItems.length
            : genreItems.filter((item) => item.source === source).length;
        return `<button type="button" class="btn-sm ${uiState.sourceFilter === source ? 'is-active' : ''}" data-action="set-source-filter" data-source="${source}">
          ${label}（${count}）
        </button>`;
      })
      .join('')}
  </div>`;

  const filtered = genreItems.filter(
    (item) => uiState.sourceFilter === 'all' || item.source === uiState.sourceFilter
  );
  html += `<div class="dex-grid">${filtered.map((item) => renderDexCard(state, item)).join('')}</div></section>`;

  return html;
}
