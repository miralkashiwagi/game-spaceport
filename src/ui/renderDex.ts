/**
 * 図鑑タブ・自動補充トグル・入手元ラベル描画。
 */
import { SHOP_CONFIG, SUPPLY_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getGenre } from '../data/registry.ts';
import {
  getItemAnalysisProgress,
  getMorningAutoTargetQty,
  getRealtimeAutoTargetQty,
  getSoldCount,
  getTraderRouteLabel,
  isItemAnalysisComplete,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isWholesaleUnlocked,
} from '../engine/selectors.ts';
import type { DexAnalysisFilter, GameState, ItemDef, ItemSourceFilter, TraderRoute, UiState } from '../types.ts';
import { renderGauge, renderGenreBadge, renderItemLabel } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderItemSource(item: ItemDef): string {
  if (item.source === 'shop') {
    return SHOP_CONFIG.find((shop) => shop.id === item.shopId)?.name ?? '常設店舗';
  }
  if (item.source === 'trader') {
    const route: TraderRoute = item.id.split('_')[1] === 'e2' ? 'e2' : 'e1';
    return `定期行商（${getTraderRouteLabel(route)}）`;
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

export function renderAutoSupplyControlsHtml(
  state: GameState,
  itemId: string,
  idPrefix = 'auto'
): string {
  const morningUnlocked = isMorningAutoUnlocked(state, itemId);
  const realtimeUnlocked = isRealtimeAutoUnlocked(state, itemId);
  if (!morningUnlocked && !realtimeUnlocked) return '';

  const blocks: string[] = [];
  const escapedId = escapeHtml(itemId);

  if (morningUnlocked) {
    const mOn = Boolean(state.autoMorning[itemId]);
    const mQty = getMorningAutoTargetQty(state, itemId);
    const inputId = `${escapeHtml(idPrefix)}-morning-qty`;
    const presetsHtml = SUPPLY_CONFIG.targetQtyPresets
      .map(
        (preset) =>
          `<button type="button" class="btn-sm ${mQty === preset ? 'btn-pri' : ''}" data-action="set-auto-morning-qty" data-id="${escapedId}" data-qty="${preset}">${preset}</button>`
      )
      .join('');
    blocks.push(`<div class="auto-supply-block">
      <div class="auto-supply-head">
        <button type="button" class="btn-sm ${mOn ? 'btn-pri' : ''}" data-action="toggle-auto-morning" data-id="${escapedId}">朝補充 ${mOn ? 'ON' : 'OFF'}</button>
      </div>
      <div class="auto-qty-row">
        <label class="auto-qty-label" for="${inputId}">目標在庫</label>
        <div class="auto-qty-controls">
          ${presetsHtml}
          <input type="number" id="${inputId}" class="auto-qty-input mono" min="${SUPPLY_CONFIG.minTargetQty}" max="${SUPPLY_CONFIG.maxTargetQty}" step="1" inputmode="numeric" value="${mQty}" data-auto-qty-input="morning" data-id="${escapedId}">
        </div>
      </div>
    </div>`);
  }

  if (realtimeUnlocked) {
    const rOn = Boolean(state.autoRealtime[itemId]);
    const rQty = getRealtimeAutoTargetQty(state, itemId);
    const trigger = Math.max(1, Math.floor(rQty / 2));
    const inputId = `${escapeHtml(idPrefix)}-realtime-qty`;
    const presetsHtml = SUPPLY_CONFIG.targetQtyPresets
      .map(
        (preset) =>
          `<button type="button" class="btn-sm ${rQty === preset ? 'btn-pri' : ''}" data-action="set-auto-realtime-qty" data-id="${escapedId}" data-qty="${preset}">${preset}</button>`
      )
      .join('');
    blocks.push(`<div class="auto-supply-block">
      <div class="auto-supply-head">
        <button type="button" class="btn-sm ${rOn ? 'btn-pri' : ''}" data-action="toggle-auto-realtime" data-id="${escapedId}">随時補充 ${rOn ? 'ON' : 'OFF'}</button>
      </div>
      <div class="auto-qty-row">
        <label class="auto-qty-label" for="${inputId}">目標在庫</label>
        <div class="auto-qty-controls">
          ${presetsHtml}
          <input type="number" id="${inputId}" class="auto-qty-input mono" min="${SUPPLY_CONFIG.minTargetQty}" max="${SUPPLY_CONFIG.maxTargetQty}" step="1" inputmode="numeric" value="${rQty}" data-auto-qty-input="realtime" data-id="${escapedId}">
        </div>
      </div>
      <small class="hint">在庫 ${trigger}個未満で目標数まで自動補充</small>
    </div>`);
  }

  return `<div class="auto-supply-list">${blocks.join('')}</div>`;
}

function renderDexCard(state: GameState, item: ItemDef): string {
  const genre = getGenre(item.genre);
  const genreColor = genre?.color ?? '#8b9eb8';
  const discovered = Boolean(state.disc[item.id]);

  if (!discovered) {
    return `<article class="dex-card is-undiscovered" style="--c:${genreColor}">
      <div class="dex-card-head">
        <b class="item-name">？？？</b>
        ${renderGenreBadge(item.genre)}
      </div>
      <small>未発見</small>
    </article>`;
  }

  const sold = getSoldCount(state, item.id);
  const progress = getItemAnalysisProgress(state, item.id);
  const cardClass = progress.completed
    ? 'dex-card is-interactive is-mastered'
    : 'dex-card is-interactive';

  let html = `<button type="button" class="${cardClass}" style="--c:${genreColor}" data-action="open-dex-detail" data-id="${escapeHtml(item.id)}">
    <div class="dex-card-head">
      ${renderItemLabel(item.id, { small: true })}
      ${renderGenreBadge(item.genre)}
    </div>
    <div class="dex-meta-row">
      <small>売値 <span class="mono">${formatNumber(item.sellPrice)} CR</span></small>
      <small>販売 <span class="mono">${formatNumber(sold)}</span>個</small>
    </div>`;

  html += renderGauge(
    progress.current,
    progress.target,
    '#f5c542',
    progress.completed
      ? '★ 解析完了'
      : `解析 ${progress.current} / ${progress.target}`
  );

  const chips: string[] = [];
  if (isWholesaleUnlocked(state, item.id)) {
    chips.push('<span class="dex-chip is-wholesale">卸可</span>');
  }
  if (isMorningAutoUnlocked(state, item.id) && state.autoMorning[item.id]) {
    chips.push('<span class="dex-chip is-auto">朝ON</span>');
  }
  if (isRealtimeAutoUnlocked(state, item.id) && state.autoRealtime[item.id]) {
    chips.push('<span class="dex-chip is-auto">随時ON</span>');
  }
  if (chips.length > 0) {
    html += `<div class="dex-status-chips">${chips.join('')}</div>`;
  }

  return `${html}</button>`;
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

  const sourceItems = genreItems.filter(
    (item) => uiState.sourceFilter === 'all' || item.source === uiState.sourceFilter
  );
  const analysisOptions: readonly [DexAnalysisFilter, string][] = [
    ['all', 'すべて'],
    ['incomplete', '未完了'],
    ['complete', '解析完了'],
  ];
  const matchesAnalysisFilter = (item: ItemDef, filter: DexAnalysisFilter): boolean => {
    if (filter === 'all') return true;
    if (!state.disc[item.id]) return false;
    const complete = isItemAnalysisComplete(state, item.id);
    return filter === 'complete' ? complete : !complete;
  };
  html += `<div class="filter-bar analysis-filter-bar" role="group" aria-label="解析状態の絞り込み">
    ${analysisOptions
      .map(([filter, label]) => {
        const count = sourceItems.filter((item) => matchesAnalysisFilter(item, filter)).length;
        const active = uiState.analysisFilter === filter;
        return `<button type="button" class="btn-sm ${active ? 'is-active' : ''}" data-action="set-analysis-filter" data-analysis="${filter}" aria-pressed="${active}">
          ${label}（${count}）
        </button>`;
      })
      .join('')}
  </div>`;

  const filtered = sourceItems.filter((item) => matchesAnalysisFilter(item, uiState.analysisFilter));
  html += `<div class="dex-grid">${filtered.map((item) => renderDexCard(state, item)).join('')}</div>`;
  if (filtered.length === 0) {
    html += '<small class="hint">該当する商品がありません</small>';
  }
  html += '</section>';

  return html;
}
