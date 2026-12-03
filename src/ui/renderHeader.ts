/**
 * ヘッダー（1行スリムステータス・銀河ニュース・準備フェーズ用4タブ）描画。
 */
import { FACILITIES, ITEMS } from '../data/registry.ts';
import {
  getCurrentNews,
  getDaysUntilNewsUpdate,
  getDiscoveredCount,
  getRankProgress,
  isFacilityLocked,
} from '../engine/selectors.ts';
import type { GameState, PrepTab, UiState } from '../types.ts';
import { escapeHtml, formatNumber } from './format.ts';

function renderCompactGoal(state: GameState): string {
  const progress = getRankProgress(state);
  const barColor = progress.ready ? '#f5c542' : '#4de2c5';
  const ariaDetails = [progress.badge, progress.summary, progress.callout]
    .filter(Boolean)
    .join(' / ');
  const label = `店舗ランク・昇格条件を確認（${ariaDetails}）`;
  const calloutClass = progress.calloutTone === 'subtle' ? 'rank-callout is-subtle' : 'rank-callout';
  const calloutHtml = progress.callout
    ? `<span class="${calloutClass}" aria-label="${escapeHtml(progress.callout)}">${escapeHtml(progress.callout)}</span>`
    : '';
  return `<button type="button" class="rank-pill ${progress.ready ? 'is-ready' : ''}" data-action="open-rank-modal" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
    <span class="rank-pill-top">
      <span class="rank-badge">${escapeHtml(progress.badge)}</span>
      <span class="rank-arrow" aria-hidden="true">▸</span>
    </span>
    <span class="rank-mini-bar">
      <span class="rank-mini-fill" style="width:${progress.pct}%;background:${barColor}"></span>
    </span>
    ${calloutHtml}
  </button>`;
}

export function renderHeaderTop(container: HTMLElement, state: GameState, uiState: UiState): void {
  container.innerHTML = `
    <div class="header-left">
      <button type="button" class="btn-icon" data-action="open-drawer" aria-label="メニューを開く" aria-controls="nav-drawer" aria-expanded="${uiState.drawerOpen}">☰</button>
      <div class="header-day"><span class="stat-lbl-inline">DAY</span><b class="mono day-val">${state.day}</b></div>
    </div>
    <div class="header-credits">
      <span class="mono cr-val" id="credits-val">${formatNumber(uiState.displayCredits)}</span><span class="inline-unit">CR</span>
    </div>
    <div class="header-goal">${renderCompactGoal(state)}</div>`;
}

export function renderNewsTicker(container: HTMLElement, state: GameState): void {
  const news = getCurrentNews(state);
  const daysLeft = getDaysUntilNewsUpdate(state);
  const nextText = `${news.text}（更新まであと${daysLeft}日）`;
  container.classList.toggle('is-rare', Boolean(news.isRare));
  container.setAttribute('role', 'button');
  container.tabIndex = 0;
  const expanded = container.classList.contains('is-expanded');
  container.setAttribute('aria-label', expanded ? 'ニュース全文を表示中。閉じるにはクリックまたはEnterキー' : 'ニュース全文を表示');
  container.setAttribute('aria-expanded', String(expanded));
  container.title = expanded ? 'クリックまたはEnterキーでニュースを閉じる' : 'クリックまたはEnterキーでニュース全文を表示';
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

  const discoveredCount = getDiscoveredCount(state);
  const hasMarketDot =
    !isRunning &&
    (Boolean(state.trader.route) ||
      Object.values(state.salvageDock).some((qty) => qty > 0));
  const hasFacilityDot =
    !isRunning &&
    FACILITIES.some((facility) => {
      const lv = state.lv[facility.id] || 0;
      return (
        !isFacilityLocked(state, facility) &&
        lv < facility.costs.length &&
        state.cr >= facility.costs[lv]
      );
    });

  const tabs: readonly {
    id: PrepTab;
    label: string;
    shortcut: string;
    dot: boolean;
    count?: string;
  }[] = [
    { id: 'shop', label: '店頭', shortcut: '1', dot: false },
    { id: 'market', label: '市場', shortcut: '2', dot: hasMarketDot },
    { id: 'facility', label: '設備', shortcut: '3', dot: hasFacilityDot },
    { id: 'dex', label: '図鑑', shortcut: '4', dot: false, count: `${discoveredCount}/${ITEMS.length}` },
  ];

  container.innerHTML = tabs
    .map((tab) => {
      const active = !isRunning && uiState.prepTab === tab.id;
      const dotHtml = !isRunning && tab.dot ? '<span class="tab-dot" aria-hidden="true"></span>' : '';
      const countHtml = tab.count ? `<span class="tab-count mono">${tab.count}</span>` : '';
      return `<button type="button" class="prep-tab${active ? ' is-active' : ''}" data-action="switch-prep-tab" data-tab="${tab.id}" data-shortcut-tab="${tab.shortcut}"${active ? ' aria-current="page"' : ''}${isRunning ? ' disabled' : ''}>
        <span class="prep-tab-label">${escapeHtml(tab.label)}</span>${countHtml}${dotHtml}
      </button>`;
    })
    .join('');
}
