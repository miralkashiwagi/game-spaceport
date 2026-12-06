/**
 * 図鑑タブ・自動補充トグル・入手元ラベル・「使う」効果説明描画（v2・全167種対応）。
 */
import { SALVAGE_CONFIG, SHOP_CONFIG, SUPPLY_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getGenre } from '../data/registry.ts';
import {
  getDiscoveredCount,
  getItemAnalysisProgress,
  getItemAnalyzeTp,
  getMorningAutoTargetQty,
  getRealtimeAutoTargetQty,
  getSoldCount,
  getSoldItemCount,
  getTraderRouteLabel,
  isItemAnalysisComplete,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isWholesaleUnlocked,
} from '../engine/selectors.ts';
import type {
  DexAnalysisFilter,
  GameState,
  ItemDef,
  ItemSourceFilter,
  SalvageZoneId,
  UiState,
} from '../types.ts';
import {
  renderFilterBar,
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderMutationKindBadge,
  renderSegmentToggle,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

function isSalvageRoute(route: string): route is SalvageZoneId {
  return route === 'f1' || route === 'f2' || route === 'f3';
}

export function renderItemSource(item: ItemDef): string {
  if (item.source === 'shop') {
    return SHOP_CONFIG.find((shop) => shop.id === item.shopId)?.name ?? '常設店舗';
  }
  if (item.source === 'trader') {
    const route = item.route === 'e2' ? 'e2' : 'e1';
    return `定期行商（${getTraderRouteLabel(route)}）`;
  }
  if (item.source === 'salvage') {
    if (isSalvageRoute(item.route)) {
      return `宙域サルベージ（${SALVAGE_CONFIG.zones[item.route].name}）`;
    }
    return '宙域サルベージ';
  }
  if (item.source === 'byproduct') {
    return '失敗副産物 / 回収ドローン';
  }
  if (item.source === 'producer') {
    return '自動生産ユニット';
  }
  if (item.source === 'mutation') {
    if (item.route === 'g') {
      return '失敗副産物（変異）';
    }
    if (item.route === 'p1' || item.route === 'p2') {
      return '自動生産（変異）';
    }
    if (isSalvageRoute(item.route)) {
      return `宙域サルベージ（${SALVAGE_CONFIG.zones[item.route].name}）・変異`;
    }
    if (item.route === 'e1' || item.route === 'e2') {
      return `定期行商（${getTraderRouteLabel(item.route)}）・変異`;
    }
    return 'リビルド変異';
  }
  if (item.route === 'g') {
    return '失敗副産物（リビルド）';
  }
  if (item.route === 'p1' || item.route === 'p2') {
    return '自動生産（リビルド）';
  }
  return 'リビルド';
}

export function getItemUseEffectDescriptions(item: ItemDef): string[] {
  const lines: string[] = [];
  const effect = item.useEffect;

  if (effect) {
    switch (effect.kind) {
      case 'charge_en': {
        const parts: string[] = [];
        if (effect.fullEn) {
          parts.push('加工ENを全回復');
        } else if (effect.enAmount) {
          parts.push(`加工ENを +${effect.enAmount} 回復`);
        }
        if (effect.nextDayMaxEnBonus) {
          parts.push(`翌日最大EN +${effect.nextDayMaxEnBonus}`);
        }
        lines.push(`⚡ リアクター給電: ${parts.join('・')}`);
        break;
      }
      case 'boost_buzz': {
        const desc = effect.maxBuzz
          ? '当日の店の賑わいを100%（MAX）にする'
          : `当日の店の賑わいを +${effect.buzzAmount ?? 0}% 加算`;
        lines.push(`🍽 店頭振る舞い: ${desc}（1日1回）`);
        break;
      }
      case 'tune_success': {
        const desc = effect.guaranteeSuccess
          ? '当日のリビルド成功率を100%にする'
          : effect.enCostMultiplier !== undefined && effect.enCostMultiplier < 1
            ? `当日のリビルド消費ENを ${Math.round(effect.enCostMultiplier * 100)}% に軽減`
            : `当日のリビルド成功率 +${effect.successBonus ?? 0}%`;
        lines.push(`🧪 工房チューニング: ${desc}（上書き可）`);
        break;
      }
      case 'analyze_tp': {
        lines.push(`🔬 技術解析: ${getItemAnalyzeTp(item.id)} TP を獲得`);
        break;
      }
    }
  }

  const canAnalyze =
    item.isMutation ||
    item.genre === 'arm' ||
    item.genre === 'gad' ||
    item.analyzeTpMultiplier !== undefined;
  if (canAnalyze && effect?.kind !== 'analyze_tp') {
    lines.push(`🔬 技術解析: ${getItemAnalyzeTp(item.id)} TP を獲得`);
  }

  return lines;
}

interface AutoSupplyBlockOptions {
  readonly itemId: string;
  readonly idPrefix: string;
  readonly kind: 'morning' | 'realtime';
  readonly enabled: boolean;
  readonly targetQty: number;
  readonly toggleAction: 'toggle-auto-morning' | 'toggle-auto-realtime';
  readonly toggleLabel: string;
  readonly qtyAction: 'set-auto-morning-qty' | 'set-auto-realtime-qty';
  readonly hintHtml?: string;
}

function renderAutoSupplyBlock(options: AutoSupplyBlockOptions): string {
  const escapedId = escapeHtml(options.itemId);
  const inputId = `${escapeHtml(options.idPrefix)}-${options.kind}-qty`;
  const presetsHtml = SUPPLY_CONFIG.targetQtyPresets
    .map(
      (preset) =>
        `<button type="button" class="btn-sm ${options.targetQty === preset ? 'btn-pri' : ''}" data-action="${options.qtyAction}" data-id="${escapedId}" data-qty="${preset}">${preset}</button>`
    )
    .join('');

  return `<div class="auto-supply-block">
    <div class="auto-supply-head">
      ${renderSegmentToggle({
        labelHtml: escapeHtml(options.toggleLabel),
        ariaLabel: options.toggleLabel,
        action: options.toggleAction,
        enabled: options.enabled,
        attrs: { 'data-id': options.itemId },
      })}
    </div>
    <div class="auto-qty-row">
      <label class="auto-qty-label" for="${inputId}">目標在庫</label>
      <div class="auto-qty-controls">
        ${presetsHtml}
        <input type="number" id="${inputId}" class="auto-qty-input mono" min="${SUPPLY_CONFIG.minTargetQty}" max="${SUPPLY_CONFIG.maxTargetQty}" step="1" inputmode="numeric" value="${options.targetQty}" data-auto-qty-input="${options.kind}" data-id="${escapedId}">
      </div>
    </div>
    ${options.hintHtml ?? ''}
  </div>`;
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

  if (morningUnlocked) {
    blocks.push(
      renderAutoSupplyBlock({
        itemId,
        idPrefix,
        kind: 'morning',
        enabled: Boolean(state.autoMorning[itemId]),
        targetQty: getMorningAutoTargetQty(state, itemId),
        toggleAction: 'toggle-auto-morning',
        toggleLabel: '朝補充',
        qtyAction: 'set-auto-morning-qty',
      })
    );
  }

  if (realtimeUnlocked) {
    const rQty = getRealtimeAutoTargetQty(state, itemId);
    const trigger = Math.max(1, Math.floor(rQty / 2));
    blocks.push(
      renderAutoSupplyBlock({
        itemId,
        idPrefix,
        kind: 'realtime',
        enabled: Boolean(state.autoRealtime[itemId]),
        targetQty: rQty,
        toggleAction: 'toggle-auto-realtime',
        toggleLabel: '随時補充',
        qtyAction: 'set-auto-realtime-qty',
        hintHtml: `<small class="hint">在庫 ${trigger}個未満で目標数まで自動補充</small>`,
      })
    );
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
      <span style="display:inline-flex;align-items:center;gap:4px;flex-shrink:0">
        ${renderMutationKindBadge(item.mutationKind)}
        ${renderGenreBadge(item.genre)}
      </span>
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
      ? '★ 解析完了（卸解放）'
      : `次: ${progress.nextGoal} (${progress.current}/${progress.target})`
  );

  const chips: string[] = [];
  if (sold <= 0) {
    chips.push('<span class="status-chip is-unsold">未販売</span>');
  }
  if (isWholesaleUnlocked(state, item.id)) {
    chips.push('<span class="status-chip is-wholesale">卸可</span>');
  }
  if (isMorningAutoUnlocked(state, item.id) && state.autoMorning[item.id]) {
    chips.push('<span class="status-chip is-auto">朝ON</span>');
  }
  if (isRealtimeAutoUnlocked(state, item.id) && state.autoRealtime[item.id]) {
    chips.push('<span class="status-chip is-auto">随時ON</span>');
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
    ['producer', '自動生産'],
    ['rebuild', 'リビルド'],
    ['mutation', '変異'],
  ];
  const autoMorningItems = ITEMS.filter(
    (item) => state.disc[item.id] && isMorningAutoUnlocked(state, item.id)
  );
  const autoRealtimeItems = ITEMS.filter(
    (item) => state.disc[item.id] && isRealtimeAutoUnlocked(state, item.id)
  );
  const morningAllOn =
    autoMorningItems.length > 0 &&
    autoMorningItems.every((item) => Boolean(state.autoMorning[item.id]));
  const realtimeAllOn =
    autoRealtimeItems.length > 0 &&
    autoRealtimeItems.every((item) => Boolean(state.autoRealtime[item.id]));

  let html = `<section class="pane" aria-label="商品図鑑・卸発注">
    <div class="pane-head dex-pane-head">
      <h2 class="pane-title">商品図鑑</h2>
      <span class="dex-count mono">登録 ${getDiscoveredCount(state)} / ${ITEMS.length} ・ 販売済 ${getSoldItemCount(state)}</span>
    </div>
    <div class="bulk-auto-controls">
      <span class="hint">自動補充の一括設定</span>
      ${autoMorningItems.length ? `<button type="button" class="btn-sm" data-action="bulk-auto-morning" data-enabled="${morningAllOn ? '0' : '1'}">朝補充を全${morningAllOn ? 'OFF' : 'ON'}</button>` : ''}
      ${autoRealtimeItems.length ? `<button type="button" class="btn-sm" data-action="bulk-auto-realtime" data-enabled="${realtimeAllOn ? '0' : '1'}">随時補充を全${realtimeAllOn ? 'OFF' : 'ON'}</button>` : ''}
      ${!autoMorningItems.length && !autoRealtimeItems.length ? `<small class="hint" style="margin:0">累計${SUPPLY_CONFIG.autoMorningUnlockSold}個販売で「朝補充」、${SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold}個販売で「随時補充」と卸割引が解放されます</small>` : ''}
    </div>`;

  html += renderFilterBar({
    items: [
      {
        label: `すべて（${ITEMS.length}）`,
        active: uiState.dexFilter === 'all',
        attrs: { 'data-action': 'set-dex-filter', 'data-filter': 'all' },
      },
      ...GENRES.map((genre) => ({
        label: genre.name,
        active: uiState.dexFilter === genre.id,
        attrs: { 'data-action': 'set-dex-filter', 'data-filter': genre.id },
      })),
    ],
  });

  const genreItems = ITEMS.filter(
    (item) => uiState.dexFilter === 'all' || item.genre === uiState.dexFilter
  );
  html += renderFilterBar({
    className: 'source-filter-bar',
    items: sourceOptions.map(([source, label]) => {
      const count =
        source === 'all'
          ? genreItems.length
          : genreItems.filter((item) => item.source === source).length;
      return {
        label: `${label}（${count}）`,
        active: uiState.sourceFilter === source,
        attrs: { 'data-action': 'set-source-filter', 'data-source': source },
      };
    }),
  });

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
  html += renderFilterBar({
    className: 'analysis-filter-bar',
    role: 'group',
    ariaLabel: '解析状態の絞り込み',
    items: analysisOptions.map(([filter, label]) => {
      const count = sourceItems.filter((item) => matchesAnalysisFilter(item, filter)).length;
      const active = uiState.analysisFilter === filter;
      return {
        label: `${label}（${count}）`,
        active,
        attrs: { 'data-action': 'set-analysis-filter', 'data-analysis': filter },
        ariaPressed: active,
      };
    }),
  });

  const filtered = sourceItems.filter((item) =>
    matchesAnalysisFilter(item, uiState.analysisFilter)
  );
  html += `<div class="dex-grid">${filtered.map((item) => renderDexCard(state, item)).join('')}</div>`;
  if (filtered.length === 0) {
    html += '<small class="hint">該当する商品がありません</small>';
  }
  html += '</section>';

  return html;
}
