/**
 * ヘッダー（1行スリムステータス・看板名称・ゲート修復ピル・銀河ニュース・5タブ）描画（v2）。
 */
import { FACILITIES } from '../data/registry.ts';
import {
  getCurrentNews,
  getCurrentSalvageDispatchCost,
  getDaysUntilNewsUpdate,
  getDebtDeadlineStatus,
  getGateRepairProgress,
  getSalvageMaxSlots,
  getShopSignName,
  hasOverflowDockItems,
  isFacilityLevelUnlocked,
  isSalvageZoneUnlocked,
} from '../engine/selectors.ts';
import type { GameState, NewsPhase, PrepTab, SalvageZoneId, UiState } from '../types.ts';
import { escapeHtml, formatNumber } from './format.ts';

function renderCompactGoal(state: GameState, isRunning = false): string {
  const progress = getGateRepairProgress(state);
  const isOverdueDebt = progress.mode === 'debt' && getDebtDeadlineStatus(state).isOverdue;
  const barColor =
    progress.mode === 'complete'
      ? '#f5c542'
      : progress.mode === 'debt'
        ? progress.creditsReady
          ? '#f5c542'
          : isOverdueDebt
            ? '#ff6b7a'
            : progress.ready
              ? '#f5c542'
              : '#4de2c5'
        : progress.ready
          ? '#f5c542'
          : '#4de2c5';
  const badgeText =
    progress.mode === 'debt' ? `借金 ${formatNumber(state.debt)}` : progress.badge;
  const visibleCallout = isRunning ? null : progress.callout;
  const ariaDetails = [badgeText, progress.summary, visibleCallout].filter(Boolean).join(' / ');
  const actionTitle =
    progress.mode === 'debt'
      ? `借金返済・ゲート修復を確認（${ariaDetails}）`
      : `星間ゲート修復を確認（${ariaDetails}）`;
  const calloutClass =
    progress.calloutTone === 'subtle' ? 'rank-callout is-subtle' : 'rank-callout';
  const calloutHtml = visibleCallout
    ? `<span class="${calloutClass}" aria-label="${escapeHtml(visibleCallout)}">${escapeHtml(visibleCallout)}</span>`
    : '';
  return `<button type="button" class="rank-pill ${progress.ready ? 'is-ready' : ''}" data-action="open-gate-modal" title="${escapeHtml(actionTitle)}" aria-label="${escapeHtml(actionTitle)}">
    <span class="rank-pill-top">
      <span class="rank-badge">${escapeHtml(badgeText)}</span>
      <span class="rank-arrow" aria-hidden="true">▸</span>
    </span>
    <span class="rank-mini-bar">
      <span class="rank-mini-fill" style="width:${progress.pct}%;background:${barColor}"></span>
    </span>
    ${calloutHtml}
  </button>`;
}

function getGateHeaderAccentStyle(gateStage: number): string {
  switch (gateStage) {
    case 1:
      return '--gate-accent: rgba(77, 226, 197, 0.25);';
    case 2:
      return '--gate-accent: rgba(92, 230, 160, 0.35);';
    case 3:
      return '--gate-accent: rgba(125, 211, 252, 0.45);';
    case 4:
      return '--gate-accent: rgba(245, 197, 66, 0.48);';
    case 5:
      return '--gate-accent: rgba(244, 114, 255, 0.55);';
    default:
      return '';
  }
}

export function renderHeaderTop(
  container: HTMLElement,
  state: GameState,
  uiState: UiState,
  isRunning = false
): void {
  const signName = getShopSignName(state);
  const headerEl = container.parentElement;
  if (headerEl?.setAttribute) {
    headerEl.setAttribute('data-gate-stage', String(state.gateStage));
    const accentStyle = getGateHeaderAccentStyle(state.gateStage);
    if (accentStyle && headerEl.style) {
      headerEl.style.borderBottomColor =
        state.gateStage >= 5
          ? 'rgba(244, 114, 255, 0.7)'
          : state.gateStage >= 4
            ? 'rgba(245, 197, 66, 0.6)'
            : state.gateStage >= 2
              ? 'rgba(77, 226, 197, 0.55)'
              : '';
    }
  }
  if (typeof document !== 'undefined' && document.body?.setAttribute) {
    document.body.setAttribute('data-gate-stage', String(state.gateStage));
  }

  const debugBadgeHtml = uiState.debugEnabled
    ? `<button type="button" class="debug-badge${uiState.debugMemoryOnly ? ' is-memory-only' : ''}" data-action="open-debug-modal" title="${escapeHtml(uiState.debugMemoryOnly ? 'デバッグツールを開く（保存OFF・メモリ動作中）' : 'デバッグツールを開く')}" aria-label="デバッグツールを開く">DBG</button>`
    : '';

  container.innerHTML = `
    <div class="header-left">
      <button type="button" class="btn-icon" data-action="open-drawer" aria-label="メニューを開く" aria-controls="nav-drawer" aria-expanded="${uiState.drawerOpen}">☰</button>
      <div class="header-day-wrap" style="display:flex;flex-direction:column;min-width:0;line-height:1.1">
        <div class="header-day"><span class="stat-lbl-inline">DAY</span><b class="mono day-val">${state.day}</b></div>
        <div class="header-shop-sign" title="${escapeHtml(signName)}" style="font-size:10px;color:var(--text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:118px">${escapeHtml(signName)}</div>
      </div>
      ${debugBadgeHtml}
    </div>
    <div class="header-credits">
      <span class="mono cr-val" id="credits-val">${formatNumber(uiState.displayCredits)}</span><span class="inline-unit">CR</span>
    </div>
    <div class="header-goal">${renderCompactGoal(state, isRunning)}</div>`;
}

const NEWS_PHASE_PREFIX: Readonly<Record<NewsPhase, string>> = {
  calm: '【通常】',
  rumor: '【うわさ】',
  active: '【特需】',
  surprise: '【突発】',
};

export function renderNewsTicker(container: HTMLElement, state: GameState): void {
  const news = getCurrentNews(state);
  const phase: NewsPhase = state.newsPhase ?? news.phase ?? 'calm';
  const daysLeft = getDaysUntilNewsUpdate(state);
  const bodyText =
    phase === 'rumor'
      ? (news.rumorText ?? news.text)
      : phase === 'active'
        ? (news.activeText ?? news.text)
        : news.text;
  const prefix = NEWS_PHASE_PREFIX[phase];
  const nextText = `${prefix}${bodyText}（あと${daysLeft}日）`;

  container.classList.toggle('is-calm', phase === 'calm');
  container.classList.toggle('is-rumor', phase === 'rumor');
  container.classList.toggle('is-active', phase === 'active');
  container.classList.toggle('is-surprise', phase === 'surprise');
  container.classList.toggle('is-rare', phase === 'surprise');
  container.setAttribute('role', 'button');
  container.tabIndex = 0;
  const expanded = container.classList.contains('is-expanded');
  container.setAttribute(
    'aria-label',
    expanded ? 'ニュース全文を表示中。閉じるにはクリックまたはEnterキー' : 'ニュース全文を表示'
  );
  container.setAttribute('aria-expanded', String(expanded));
  container.title = expanded
    ? 'クリックまたはEnterキーでニュースを閉じる'
    : 'クリックまたはEnterキーでニュース全文を表示';
  if (container.dataset.renderedText === nextText) return;
  container.dataset.renderedText = nextText;
  container.innerHTML = `<div class="news-track"><span class="news-text">${escapeHtml(nextText)}</span></div>`;
}

export function renderPrepTabs(
  container: HTMLElement,
  state: GameState,
  uiState: UiState,
  isRunning: boolean
): void {
  container.hidden = false;
  container.classList?.toggle('is-running', isRunning);

  const hasShopDot = !isRunning && hasOverflowDockItems(state);
  const hasMarketDot =
    !isRunning && (state.trader.route !== null || state.trader.activeRoutes.length > 0);
  const hasSalvageDispatchReady =
    state.salvageMissions.length < getSalvageMaxSlots(state) &&
    (['f1', 'f2', 'f3'] as SalvageZoneId[]).some(
      (zoneId) =>
        isSalvageZoneUnlocked(state, zoneId) &&
        !state.salvageMissions.some((m) => m.zoneId === zoneId) &&
        state.cr >= getCurrentSalvageDispatchCost(state, zoneId)
    );
  const hasSalvageDot = !isRunning && hasSalvageDispatchReady;
  const hasFacilityDot =
    !isRunning &&
    FACILITIES.some((facility) => {
      const lv = state.lv[facility.id] || 0;
      return (
        lv < facility.costs.length &&
        isFacilityLevelUnlocked(state, facility.id, lv + 1) &&
        state.cr >= facility.costs[lv]
      );
    });

  const tabs: readonly {
    id: PrepTab;
    label: string;
    shortcut: string;
    dot: boolean;
  }[] = [
    { id: 'shop', label: '店頭', shortcut: '1', dot: hasShopDot },
    { id: 'market', label: '市場', shortcut: '2', dot: hasMarketDot },
    { id: 'salvage', label: '探査機', shortcut: '3', dot: hasSalvageDot },
    { id: 'facility', label: '設備', shortcut: '4', dot: hasFacilityDot },
    { id: 'dex', label: '図鑑', shortcut: '5', dot: false },
  ];

  container.innerHTML = tabs
    .map((tab) => {
      const disabled = isRunning;
      const active = !isRunning && uiState.prepTab === tab.id;
      const dotHtml =
        !isRunning && tab.dot ? '<span class="tab-dot" aria-hidden="true"></span>' : '';
      const cls = `prep-tab${active ? ' is-active' : ''}`;
      return `<button type="button" class="${cls}" data-action="switch-prep-tab" data-tab="${tab.id}" data-shortcut-tab="${tab.shortcut}"${active ? ' aria-current="page"' : ''}${disabled ? ' disabled' : ''}>
        <span class="prep-tab-label">${escapeHtml(tab.label)}</span>${dotHtml}
      </button>`;
    })
    .join('');
}
