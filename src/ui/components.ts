/**
 * 再利用可能なUIパーツ生成関数群（v2）。
 */
import { REBUILD_CONFIG, SUPPLY_CONFIG, UI_CONFIG } from '../config/balance.ts';
import { getGenre, getItem, getItemIconUrl, getTpUpgrade } from '../data/registry.ts';
import type { GameState, GenreId, ItemDef, MutationKind } from '../types.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderSoldProgress(sold: number, itemId?: string): string {
  const count = Math.max(0, Math.floor(sold));
  const target = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  const item = itemId ? getItem(itemId) : null;

  let milestoneTagHtml = '';
  if (count < SUPPLY_CONFIG.autoMorningUnlockSold) {
    milestoneTagHtml = `<span class="rebuild-remain-tag">朝補充あと${SUPPLY_CONFIG.autoMorningUnlockSold - count}個</span>`;
  } else if (item?.rebuild && count < SUPPLY_CONFIG.rebuildUnlockSold) {
    milestoneTagHtml = `<span class="rebuild-remain-tag">リビルドあと${SUPPLY_CONFIG.rebuildUnlockSold - count}個</span>`;
  } else if (item?.rebuild && count < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) {
    milestoneTagHtml = `<span class="rebuild-remain-tag">効率化あと${SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - count}個</span>`;
  }

  if (count >= target) {
    return `<span class="sold-progress is-mastered">販売 <span class="mono">${formatNumber(count)}/${target}</span> ★卸解放</span>`;
  }
  return `<span class="sold-progress">販売 <span class="mono">${formatNumber(count)}/${target}</span></span>${milestoneTagHtml}`;
}

export function renderMutationKindBadge(kind: MutationKind | null | undefined): string {
  if (!kind) return '';
  switch (kind) {
    case 'profit':
      return '<span class="status-chip is-wholesale" title="利益型変異">[利]</span>';
    case 'use':
      return '<span class="status-chip is-auto" title="使う型変異">[使]</span>';
    case 'key':
      return '<span class="status-chip" style="color:#f472ff;border-color:rgba(244,114,255,0.6);background:rgba(244,114,255,0.12)" title="星間ゲート最終パーツ">[鍵]</span>';
  }
}

export function renderGauge(
  value: number,
  max: number,
  color: string,
  text: string,
  fillId = ''
): string {
  const ratio = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const idAttr = fillId ? ` id="${escapeHtml(fillId)}"` : '';
  return `<div class="gauge">
    <i${idAttr} class="gauge-fill" style="width:${ratio}%;background:linear-gradient(90deg,${color}66,${color}aa)"></i>
    <b class="gauge-text">${escapeHtml(text)}</b>
  </div>`;
}

export function renderGenreBadge(genreId: GenreId): string {
  const genre = getGenre(genreId);
  if (!genre) return '';
  return `<span class="badge" style="--c:${genre.color}">${escapeHtml(genre.name)}</span>`;
}

export function renderItemLabel(itemId: string, { small = false }: { small?: boolean } = {}): string {
  const item = getItem(itemId);
  if (!item) return '';
  const iconUrl = getItemIconUrl(item);
  const size = small ? 18 : UI_CONFIG.itemIconSize;
  const iconClass = small ? 'item-icon item-icon--sm' : 'item-icon';
  return `<span class="item-label">
    <img class="${iconClass}" src="${escapeHtml(iconUrl)}" width="${size}" height="${size}" alt="" decoding="async">
    <span class="item-name">${escapeHtml(item.name)}</span>
  </span>`;
}

export function renderSection(
  sectionKey: string,
  title: string,
  bodyHtml: string,
  closedSections: Record<string, boolean>
): string {
  const openAttr = closedSections[sectionKey] ? '' : ' open';
  return `<details class="sec" id="sec-${escapeHtml(sectionKey)}" data-sec="${escapeHtml(sectionKey)}"${openAttr}>
    <summary class="sec-hd">
      <span class="sec-title">${escapeHtml(title)}</span>
      <span class="sec-caret" aria-hidden="true">▼</span>
    </summary>
    <div class="sec-body">${bodyHtml}</div>
  </details>`;
}

export interface StatRow {
  readonly label: string;
  readonly value?: string | number;
  readonly valueHtml?: string;
  readonly mono?: boolean;
  readonly color?: string;
  readonly className?: string;
  readonly wrap?: boolean;
}

/** ステータス行リスト（ラベル＋値）を描画する。 */
export function renderStatList(rows: readonly StatRow[]): string {
  if (rows.length === 0) return '';
  const rowsHtml = rows
    .map((row) => {
      const classes = [
        row.mono ? 'mono' : '',
        row.wrap ? 'dialog-stat-value-wrap' : '',
        row.className ?? '',
      ]
        .filter(Boolean)
        .join(' ');
      const classAttr = classes ? ` class="${escapeHtml(classes)}"` : '';
      const styleAttr = row.color ? ` style="color:${escapeHtml(row.color)}"` : '';
      const valueHtml = row.valueHtml ?? escapeHtml(row.value ?? '');
      return `<div class="dialog-stat-row"><span>${escapeHtml(row.label)}</span><b${classAttr}${styleAttr}>${valueHtml}</b></div>`;
    })
    .join('');
  return `<div class="dialog-stats">${rowsHtml}</div>`;
}

/** モーダルや詳細ペイン内の見出し付きセクションを描画する。 */
export function renderDetailSection(
  title: string,
  bodyHtml: string,
  { tag = 'section' }: { tag?: 'section' | 'div' } = {}
): string {
  return `<${tag} class="detail-section">
    <div class="detail-section-title">${escapeHtml(title)}</div>
    ${bodyHtml}
  </${tag}>`;
}

/** 売値変動の矢印HTMLを返す（高い=良 / 安い=悪）。 */
export function renderSellPriceArrow(currentPrice: number, basePrice: number): string {
  if (currentPrice > basePrice) return ' <span class="price-up">▲</span>';
  if (currentPrice < basePrice) return ' <span class="price-down">▼</span>';
  return '';
}

export interface CostDiffMeta {
  readonly diffClass: string;
  readonly arrow: string;
}

/** 仕入れ・派遣コストの変動クラスと矢印を返す（安い=良 / 高い=悪）。 */
export function getCostDiffMeta(currentCost: number, baseCost: number): CostDiffMeta {
  if (currentCost < baseCost) {
    return { diffClass: ' is-news-down', arrow: ' ▼' };
  }
  if (currentCost > baseCost) {
    return { diffClass: ' is-news-up', arrow: ' ▲' };
  }
  return { diffClass: '', arrow: '' };
}

export interface FilterBarItem {
  readonly label: string;
  readonly active: boolean;
  readonly attrs: Readonly<Record<string, string | number>>;
  readonly ariaPressed?: boolean;
}

export interface FilterBarOptions {
  readonly className?: string;
  readonly role?: string;
  readonly ariaLabel?: string;
  readonly items: readonly FilterBarItem[];
}

/** フィルタボタン列を描画する。 */
export function renderFilterBar(options: FilterBarOptions): string {
  const cls = options.className ? `filter-bar ${options.className}` : 'filter-bar';
  const roleAttr = options.role ? ` role="${escapeHtml(options.role)}"` : '';
  const ariaLabelAttr = options.ariaLabel ? ` aria-label="${escapeHtml(options.ariaLabel)}"` : '';
  const itemsHtml = options.items
    .map((item) => {
      const attrsHtml = Object.entries(item.attrs)
        .map(([key, val]) => ` ${escapeHtml(key)}="${escapeHtml(val)}"`)
        .join('');
      const pressedAttr =
        item.ariaPressed !== undefined ? ` aria-pressed="${item.ariaPressed}"` : '';
      return `<button type="button" class="btn-sm${item.active ? ' is-active' : ''}"${attrsHtml}${pressedAttr}>${escapeHtml(item.label)}</button>`;
    })
    .join('');
  return `<div class="${escapeHtml(cls)}"${roleAttr}${ariaLabelAttr}>${itemsHtml}</div>`;
}

export interface SegmentToggleOptions {
  readonly labelHtml: string;
  readonly ariaLabel: string;
  readonly action: string;
  readonly enabled: boolean;
  readonly disabled?: boolean;
  readonly attrs?: Readonly<Record<string, string | number>>;
  readonly className?: string;
}

/** 2択セグメントトグル（[ OFF | ON ]）を描画する。 */
export function renderSegmentToggle(options: SegmentToggleOptions): string {
  const rowCls = [
    'seg-toggle-row',
    options.disabled ? 'is-disabled' : '',
    options.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const attrsHtml = Object.entries(options.attrs ?? {})
    .map(([key, val]) => ` ${escapeHtml(key)}="${escapeHtml(val)}"`)
    .join('');
  const actionAttr = escapeHtml(options.action);
  const disabledAttr = options.disabled ? ' disabled' : '';
  return `<div class="${escapeHtml(rowCls)}">
    <span class="seg-toggle-label">${options.labelHtml}</span>
    <div class="seg-toggle" role="group" aria-label="${escapeHtml(options.ariaLabel)}">
      <button type="button" class="seg-toggle-opt is-off${!options.enabled ? ' is-active' : ''}" data-action="${actionAttr}"${attrsHtml} data-value="off" aria-pressed="${!options.enabled}"${disabledAttr}>OFF</button>
      <button type="button" class="seg-toggle-opt is-on${options.enabled ? ' is-active' : ''}" data-action="${actionAttr}"${attrsHtml} data-value="on" aria-pressed="${options.enabled}"${disabledAttr}>ON</button>
    </div>
  </div>`;
}

/** 高精度スキャナ導入時のみ、現在の効果目安付きセグメントトグルを描画する。 */
export function renderScannerSegmentToggle(state: GameState, className?: string): string {
  const scanLv = Math.max(0, Math.floor(state.lv.scan || 0));
  if (scanLv <= 0) return '';
  const enabled = !state.mutOff;
  const tpStep = getTpUpgrade('techMutation')?.effectPerLevel ?? 0.01;
  const tpBonus = (state.tpLv.techMutation || 0) * tpStep;
  const basePct = Math.round((REBUILD_CONFIG.baseMutationRate + (enabled ? tpBonus : 0)) * 100);
  const scanBonusPct = Math.round(scanLv * REBUILD_CONFIG.scannerBonusPerLevel * 100);
  const totalPct = basePct + scanBonusPct;
  const label = enabled ? `スキャナ（基礎変異率${totalPct}%）` : `スキャナ（基本${Math.round(REBUILD_CONFIG.baseMutationRate * 100)}%）`;
  return renderSegmentToggle({
    labelHtml: escapeHtml(label),
    ariaLabel: '高精度スキャナ',
    action: 'toggle-facility',
    enabled,
    attrs: { 'data-id': 'scan' },
    className,
  });
}

/** 変異枠のネタバレ防止フォーマット（なし: 「変異なし」、未発見: 「？？？ / ？？？」等）。 */
export function formatMutationTargetsText(
  state: GameState,
  item: ItemDef,
  { includeKindTag = true }: { includeKindTag?: boolean } = {}
): string {
  const mutIds = item.rebuild?.mutationIds;
  if (!mutIds || mutIds.length === 0) {
    return '変異なし';
  }
  return mutIds
    .map((mutId) => {
      const mutItem = getItem(mutId);
      if (!mutItem || !state.disc[mutItem.id]) {
        return '？？？';
      }
      if (!includeKindTag || !mutItem.mutationKind) {
        return mutItem.name;
      }
      const tag =
        mutItem.mutationKind === 'profit'
          ? '[利]'
          : mutItem.mutationKind === 'use'
            ? '[使]'
            : '[鍵]';
      return `${tag} ${mutItem.name}`;
    })
    .join(' / ');
}
