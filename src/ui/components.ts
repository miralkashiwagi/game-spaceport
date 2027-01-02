/**
 * 再利用可能なUIパーツ生成関数群（v2）。
 */
import { SUPPLY_CONFIG, UI_CONFIG } from '../config/balance.ts';
import { getGenre, getItem, getItemIconUrl } from '../data/registry.ts';
import { getStorySpeaker } from '../data/stories.ts';
import {
  getAutoShelfOverride,
  getCurrentNews,
  getCurrentPrice,
  getDaysUntilNewsUpdate,
  getScannerMutationSummary,
  isAutoProtectedFromAutoShelf,
  type AutoShelfProtectReason,
  type ItemAnalysisProgress,
} from '../engine/selectors.ts';
import type {
  GameState,
  GenreId,
  ItemDef,
  MutationKind,
  NewsPhase,
  StorySpeakerId,
} from '../types.ts';
import { escapeHtml, formatNumber, formatPercentValue } from './format.ts';
import { renderIcon, type UiIconName } from './icons.ts';
import { renderSpeakerPortraitSvg } from './portraits.ts';

export const NEWS_PHASE_LABEL: Readonly<Record<NewsPhase, string>> = {
  calm: '【通常】',
  rumor: '【うわさ】',
  active: '【特需】',
  surprise: '【突発】',
};

export interface NewsDisplayInfo {
  readonly phase: NewsPhase;
  readonly daysLeft: number;
  readonly bodyText: string;
  readonly label: string;
  readonly labeledText: string;
  readonly phaseClass: string;
}

export function resolveNewsDisplayInfo(state: GameState): NewsDisplayInfo {
  const news = getCurrentNews(state);
  const phase: NewsPhase = state.newsPhase ?? news.phase ?? 'calm';
  const daysLeft = getDaysUntilNewsUpdate(state);
  const bodyText =
    phase === 'rumor'
      ? (news.rumorText ?? news.text)
      : phase === 'active'
        ? (news.activeText ?? news.text)
        : news.text;
  const label = NEWS_PHASE_LABEL[phase];
  const phaseClass = `is-${phase}`;
  return {
    phase,
    daysLeft,
    bodyText,
    label,
    labeledText: `${label}${bodyText}`,
    phaseClass,
  };
}

export function renderDialogueCardHtml(dialogue: {
  readonly speaker: StorySpeakerId;
  readonly text: string;
}): string {
  const speaker = getStorySpeaker(dialogue.speaker);
  const toneClass = speaker.tone === 'owner' ? 'is-owner' : 'is-visitor';
  return `<div class="story-card is-compact ${toneClass}">
    <div class="story-card-main">
      <div class="story-portrait">${renderSpeakerPortraitSvg(dialogue.speaker)}</div>
      <div class="story-body">
        <div class="story-speaker">${escapeHtml(speaker.name)}<span class="story-role">${escapeHtml(speaker.role)}</span></div>
        <p class="story-text">${escapeHtml(dialogue.text)}</p>
      </div>
    </div>
  </div>`;
}

export function renderEmptyHint(text: string, className?: string): string {
  const cls = className ? `hint ${className}` : 'hint';
  return `<small class="${escapeHtml(cls)}">${escapeHtml(text)}</small>`;
}

export type InfoBannerTone = 'accent' | 'warn' | 'danger';

export interface InfoBannerOptions {
  readonly tone?: InfoBannerTone;
  readonly titleHtml: string;
  readonly bodyHtml?: string;
  readonly portraitHtml?: string;
  readonly actionHtml?: string;
  readonly className?: string;
}

/** 情報・警告バナー（.info-banner）を描画する。 */
export function renderInfoBanner(options: InfoBannerOptions): string {
  const cls = [
    'card-item',
    'info-banner',
    options.tone ? `is-${options.tone}` : '',
    options.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const leadHtml = options.portraitHtml
    ? `<div class="info-banner-lead">
        <span class="info-banner-portrait">${options.portraitHtml}</span>
        <div class="info-banner-body">
          <div class="info-banner-title">${options.titleHtml}</div>
          ${options.bodyHtml ?? ''}
        </div>
      </div>`
    : `<div class="info-banner-body">
        <div class="info-banner-title">${options.titleHtml}</div>
        ${options.bodyHtml ?? ''}
      </div>`;

  return `<div class="${escapeHtml(cls)}">
    <div class="info-banner-main">
      ${leadHtml}
      ${options.actionHtml ?? ''}
    </div>
  </div>`;
}

export interface UpgradeRowOptions {
  readonly title: string;
  readonly levelText: string;
  readonly levelAccent?: boolean;
  readonly description: string;
  readonly affordable?: boolean;
  readonly locked?: boolean;
  readonly extraHtml?: string;
  readonly actionHtml?: string;
}

/** 設備・自動生産の共通行を描画する。 */
export function renderUpgradeRow(options: UpgradeRowOptions): string {
  const rowCls = [
    'row',
    'upgrade-row',
    options.affordable ? 'is-affordable' : '',
    options.locked ? 'is-locked-teaser' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const levelHtml =
    options.levelAccent === false
      ? `<span>${escapeHtml(options.levelText)}</span>`
      : `<span class="qty-accent">${escapeHtml(options.levelText)}</span>`;
  const actionHtml = options.actionHtml
    ? `<div class="upgrade-row-action">${options.actionHtml}</div>`
    : '';
  const extraHtml = options.extraHtml
    ? `<div class="upgrade-row-extra">${options.extraHtml}</div>`
    : '';
  const descHtml = options.description
    ? `\n        <small class="upgrade-row-desc">${escapeHtml(options.description)}</small>`
    : '';
  return `<div class="${rowCls}">
    <div class="upgrade-row-top">
      <div class="row-main">
        <b>${escapeHtml(options.title)}</b>
        ${levelHtml}${descHtml}
      </div>
      ${actionHtml}
    </div>
    ${extraHtml}
  </div>`;
}

export function renderSoldMilestoneTag(sold: number, itemId?: string): string {
  const count = Math.max(0, Math.floor(sold));
  const item = itemId ? getItem(itemId) : null;
  if (count < SUPPLY_CONFIG.autoMorningUnlockSold) {
    return `<span class="rebuild-remain-tag">朝補充あと${SUPPLY_CONFIG.autoMorningUnlockSold - count}個</span>`;
  }
  if (item?.rebuild && count < SUPPLY_CONFIG.rebuildUnlockSold) {
    return `<span class="rebuild-remain-tag">リビルドあと${SUPPLY_CONFIG.rebuildUnlockSold - count}個</span>`;
  }
  if (item?.rebuild && count < SUPPLY_CONFIG.rebuildEfficiencyUnlockSold) {
    return `<span class="rebuild-remain-tag">効率化あと${SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - count}個</span>`;
  }
  return '';
}

export function renderSoldProgress(
  sold: number,
  itemId?: string,
  options?: { includeMilestone?: boolean }
): string {
  const count = Math.max(0, Math.floor(sold));
  const target = SUPPLY_CONFIG.autoRealtimeAndWholesaleUnlockSold;
  const includeMilestone = options?.includeMilestone ?? true;

  if (count >= target) {
    return `<span class="sold-progress is-mastered">販売 <span class="sold-progress-count">${formatNumber(count)}/${target}</span> ★卸解放</span>`;
  }
  const milestoneTagHtml = includeMilestone ? renderSoldMilestoneTag(count, itemId) : '';
  return `<span class="sold-progress">販売 <span class="sold-progress-count">${formatNumber(count)}/${target}</span></span>${milestoneTagHtml}`;
}

export function renderMutationKindBadge(kind: MutationKind | null | undefined): string {
  if (!kind) return '';
  switch (kind) {
    case 'profit':
      return '<span class="status-chip is-mutation-profit" title="利益型変異">[利]</span>';
    case 'use':
      return '<span class="status-chip is-mutation-use" title="使う型変異">[使]</span>';
    case 'key':
      return '<span class="status-chip is-mutation-key" title="星間ゲート最終パーツ">[鍵]</span>';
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
  bodyHtml: string
): string {
  return `<div class="sec" id="sec-${escapeHtml(sectionKey)}">
    <h2 class="sec-hd"><span class="sec-title">${escapeHtml(title)}</span></h2>
    <div class="sec-body">${bodyHtml}</div>
  </div>`;
}

export interface StatRow {
  readonly label: string;
  readonly value?: string | number;
  readonly valueHtml?: string;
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

/** アイテム解析進捗の次目標テキストを整形する。 */
export function formatAnalysisNextGoalText(progress: ItemAnalysisProgress): string {
  if (progress.completed) {
    return '★ 解析完了（卸解放済み）';
  }
  const remain = Math.max(0, progress.target - progress.current);
  return `${progress.nextGoal}まであと${formatNumber(remain)}個`;
}

export interface MetricCardCell {
  readonly label: string;
  readonly value?: string | number;
  readonly valueHtml?: string;
  readonly color?: string;
  readonly className?: string;
  readonly span?: 2;
}

export interface MetricCardFooter {
  readonly text?: string;
  readonly html?: string;
  readonly className?: string;
}

/** コンパクトな複数列メトリクスカード（.dialog-metric-card）を描画する。 */
export function renderMetricCard(
  cells: readonly MetricCardCell[],
  footers: readonly MetricCardFooter[] = []
): string {
  if (cells.length === 0 && footers.length === 0) return '';
  const cellsHtml = cells
    .map((cell) => {
      const cellCls = cell.span === 2 ? 'dialog-metric-cell is-span-2' : 'dialog-metric-cell';
      const valueClasses = [
        'dialog-metric-value',
        cell.className ?? '',
      ]
        .filter(Boolean)
        .join(' ');
      const styleAttr = cell.color ? ` style="color:${escapeHtml(cell.color)}"` : '';
      const valueHtml = cell.valueHtml ?? escapeHtml(cell.value ?? '');
      return `<div class="${cellCls}">
        <span class="dialog-metric-label">${escapeHtml(cell.label)}</span>
        <b class="${escapeHtml(valueClasses)}"${styleAttr}>${valueHtml}</b>
      </div>`;
    })
    .join('');

  const gridHtml = cells.length > 0 ? `<div class="dialog-metric-grid">${cellsHtml}</div>` : '';
  const footersHtml =
    footers.length > 0
      ? `<div class="dialog-metric-footers">${footers
          .map((footer) => {
            const footerCls = ['dialog-metric-footer', footer.className ?? '']
              .filter(Boolean)
              .join(' ');
            const contentHtml = footer.html ?? escapeHtml(footer.text ?? '');
            return `<div class="${escapeHtml(footerCls)}">${contentHtml}</div>`;
          })
          .join('')}</div>`
      : '';

  return `<div class="dialog-metric-card">
    ${gridHtml}
    ${footersHtml}
  </div>`;
}

export interface DetailSectionOptions {
  readonly tag?: 'section' | 'div';
  readonly titleBadgeHtml?: string;
  readonly headerMetaHtml?: string;
}

/** モーダルや詳細ペイン内の見出し付きセクションを描画する。 */
export function renderDetailSection(
  title: string,
  bodyHtml: string,
  { tag = 'section', titleBadgeHtml = '', headerMetaHtml = '' }: DetailSectionOptions = {}
): string {
  const metaHtml = headerMetaHtml
    ? `<div class="detail-section-meta">${headerMetaHtml}</div>`
    : '';
  return `<${tag} class="detail-section">
    <div class="detail-section-head">
      <div class="detail-section-title-group">
        <div class="detail-section-title">${escapeHtml(title)}</div>
        ${titleBadgeHtml}
      </div>
      ${metaHtml}
    </div>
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
  readonly disabled?: boolean;
  readonly className?: string;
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
      const disabledAttr = item.disabled ? ' disabled' : '';
      const btnCls = ['btn-sm', item.className ?? '', item.active ? 'is-active' : '']
        .filter(Boolean)
        .join(' ');
      return `<button type="button" class="${escapeHtml(btnCls)}"${attrsHtml}${pressedAttr}${disabledAttr}>${escapeHtml(item.label)}</button>`;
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
    <button type="button" class="seg-toggle" role="switch" aria-label="${escapeHtml(options.ariaLabel)}" aria-checked="${options.enabled}" data-action="${actionAttr}"${attrsHtml}${disabledAttr}>
      <span class="seg-toggle-opt is-off${!options.enabled ? ' is-active' : ''}" aria-hidden="true">OFF</span>
      <span class="seg-toggle-opt is-on${options.enabled ? ' is-active' : ''}" aria-hidden="true">ON</span>
    </button>
  </div>`;
}

/** 高精度スキャナ導入時のみ、現在の効果目安付きセグメントトグルを描画する。 */
export function renderScannerSegmentToggle(state: GameState, className?: string): string {
  const summary = getScannerMutationSummary(state);
  if (summary.scanLv <= 0) return '';
  const label = summary.enabled
    ? `スキャナ（基礎変異率${formatPercentValue(summary.totalPct)}%）`
    : `スキャナ（基本${summary.basePct}%）`;
  return renderSegmentToggle({
    labelHtml: escapeHtml(label),
    ariaLabel: '高精度スキャナ',
    action: 'toggle-facility',
    enabled: summary.enabled,
    attrs: { 'data-id': 'scan' },
    className,
  });
}

export interface SegmentGroupOption {
  readonly label: string;
  readonly icon?: UiIconName;
  readonly active: boolean;
  readonly attrs: Readonly<Record<string, string | number>>;
  readonly tone?: 'default' | 'off' | 'lock' | 'allow';
}

export interface SegmentGroupOptions {
  readonly ariaLabel: string;
  readonly options: readonly SegmentGroupOption[];
  readonly className?: string;
}

/** 複数択のセグメントボタングループを描画する。 */
export function renderSegmentGroup(config: SegmentGroupOptions): string {
  const cls = config.className ? `seg-group ${config.className}` : 'seg-group';
  const buttonsHtml = config.options
    .map((option) => {
      const attrsHtml = Object.entries(option.attrs)
        .map(([key, val]) => ` ${escapeHtml(key)}="${escapeHtml(val)}"`)
        .join('');
      const btnCls = [
        'seg-group-btn',
        option.tone ? `is-${option.tone}` : '',
        option.active ? 'is-active' : '',
      ]
        .filter(Boolean)
        .join(' ');
      const contentHtml = option.icon
        ? `${renderIcon(option.icon)}${escapeHtml(option.label)}`
        : escapeHtml(option.label);
      return `<button type="button" class="${escapeHtml(btnCls)}"${attrsHtml} aria-pressed="${option.active}">${contentHtml}</button>`;
    })
    .join('');
  return `<div class="${escapeHtml(cls)}" role="group" aria-label="${escapeHtml(config.ariaLabel)}">${buttonsHtml}</div>`;
}

export function formatAutoShelfProtectReasonLabel(reason: AutoShelfProtectReason): string {
  switch (reason) {
    case 'gate_part':
      return '納品パーツ';
    case 'rebuildable':
      return 'リビルド対象';
  }
}

export function formatDroneProtectSummary(state: GameState): string {
  const rules: string[] = [];
  if (state.droneProtect?.gateParts) {
    rules.push('納品パーツ');
  }
  if (state.droneProtect?.rebuildable === 'unlocked') {
    rules.push('リビルド(解放済)');
  } else if (state.droneProtect?.rebuildable === 'efficient') {
    rules.push('リビルド(効率化済)');
  }

  const ruleSummary = rules.length > 0 ? rules.join(' / ') : 'ルールなし';
  const overrideCount = Object.keys(state.autoShelfOverride ?? {}).filter(
    (id) => getAutoShelfOverride(state, id) !== null
  ).length;
  return overrideCount > 0 ? `${ruleSummary} ・ 個別${overrideCount}件` : ruleSummary;
}

export function renderAutoShelfLockIconChip(state: GameState, itemId: string): string {
  const override = getAutoShelfOverride(state, itemId);
  if (override === 'lock') {
    return `<span class="status-chip is-icon-only is-shelf-lock" role="img" aria-label="自動陳列しない（個別）" title="自動陳列しない（個別）">${renderIcon('lock-simple-fill')}</span>`;
  }
  if (override === 'allow') {
    return `<span class="status-chip is-icon-only is-shelf-allow" role="img" aria-label="自動陳列OK" title="自動陳列OK">${renderIcon('lock-simple-open-fill')}</span>`;
  }
  if ((state.lv.drone || 0) > 0 && isAutoProtectedFromAutoShelf(state, itemId)) {
    return `<span class="status-chip is-icon-only is-auto-protect" role="img" aria-label="自動陳列しない" title="自動陳列しない">${renderIcon('lock-simple-fill')}</span>`;
  }
  return '';
}

/** 自動陳列ドローン導入時のみ、保護ルール設定モーダルを開くボタンを描画する。 */
export function renderDroneProtectButton(state: GameState, className?: string): string {
  if ((state.lv.drone || 0) <= 0) return '';
  const summary = formatDroneProtectSummary(state);
  const cls = className ? `drone-protect-bar ${className}` : 'drone-protect-bar';
  return `<div class="${escapeHtml(cls)}">
    <button type="button" class="drone-protect-trigger" data-action="open-drone-protect-modal">
      <span class="drone-protect-trigger-main">
        <span class="drone-protect-trigger-title">${renderIcon('gear-six')} ドローン陳列ルール設定</span>
        <span class="drone-protect-trigger-summary">${escapeHtml(summary)}</span>
      </span>
      <span class="drone-protect-trigger-action" aria-hidden="true">変更 ${renderIcon('caret-right')}</span>
    </button>
  </div>`;
}

/** 変異枠のネタバレ防止フォーマット（なし: 「変異なし」、未発見: 「？？？ / ？？？」等）。 */
export function formatMutationTargetsText(
  state: GameState,
  item: ItemDef,
  {
    includeKindTag = true,
    includeSellPrice = false,
  }: { includeKindTag?: boolean; includeSellPrice?: boolean } = {}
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
      const tag =
        !includeKindTag || !mutItem.mutationKind
          ? ''
          : mutItem.mutationKind === 'profit'
            ? '[利] '
            : mutItem.mutationKind === 'use'
              ? '[使] '
              : '[鍵] ';
      const priceSuffix = includeSellPrice
        ? `（売値 ${formatNumber(getCurrentPrice(state, mutItem.id))} CR）`
        : '';
      return `${tag}${mutItem.name}${priceSuffix}`;
    })
    .join(' / ');
}
