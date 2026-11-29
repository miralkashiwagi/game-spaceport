/**
 * ヘッダー（DAY・CREDITS・目標フェーズ・リセット・銀河ニュース）描画。
 */
import { PHASE_CONFIG, REBUILD_ENERGY_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import {
  canBuyInterstellarRoute,
  canPromoteToRankA,
  getCurrentNews,
  getDaysUntilNewsUpdate,
  getDiscoveredCount,
} from '../engine/selectors.ts';
import type { GameState, UiState } from '../types.ts';
import { renderGauge } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

function renderGoal(state: GameState): string {
  let title = '';
  let reward = '';
  let gaugeHtml = '';
  let actionsHtml = '';

  if (state.phase === 1) {
    const p1 = PHASE_CONFIG[1];
    const paid = p1.debtTotal - state.debt;
    title = `${p1.code} // ${p1.title}`;
    reward = p1.rewardSummary;
    gaugeHtml = renderGauge(
      paid,
      p1.debtTotal,
      '#4de2c5',
      `${formatNumber(paid)} / ${formatNumber(p1.debtTotal)} CR`
    );
    actionsHtml = `<div class="goal-actions">
      <button type="button" class="lock-run btn-sm btn-pri" data-action="repay" data-all="0">返済 +${formatNumber(p1.partialRepayStep)}</button>
      <button type="button" class="lock-run btn-sm btn-warn" data-action="repay" data-all="1">全額返済</button>
    </div>`;
  } else if (state.phase === 2) {
    const p2 = PHASE_CONFIG[2];
    const disc = getDiscoveredCount(state);
    const progress =
      Math.min(state.total / p2.requiredTotalSales, 1) +
      Math.min(disc / p2.requiredDiscovered, 1) +
      Math.min(state.cr / p2.examFee, 1);
    title = `${p2.code} // ${p2.title}`;
    reward = p2.rewardSummary;
    gaugeHtml = renderGauge(
      progress,
      3,
      '#f5c542',
      `売上 ${formatNumber(state.total)}/${formatNumber(p2.requiredTotalSales)} ・ 図鑑 ${disc}/${p2.requiredDiscovered} ・ 審査費 ${formatNumber(state.cr)}/${formatNumber(p2.examFee)}`
    );
    actionsHtml = `<div class="goal-actions">
      <button type="button" class="lock-run btn-sm btn-warn" data-action="promote"${canPromoteToRankA(state) ? '' : ' disabled'}>昇格審査 −${formatNumber(p2.examFee)} CR</button>
    </div>`;
  } else if (!state.end) {
    const p3 = PHASE_CONFIG[3];
    title = `${p3.code} // ${p3.title}`;
    reward = p3.rewardSummary;
    gaugeHtml = renderGauge(
      state.cr,
      p3.routePrice,
      '#ff5ccf',
      `${formatNumber(state.cr)} / ${formatNumber(p3.routePrice)} CR`
    );
    actionsHtml = `<div class="goal-actions">
      <button type="button" class="lock-run btn-sm btn-warn" data-action="buy-route"${canBuyInterstellarRoute(state) ? '' : ' disabled'}>権利書を購入</button>
    </div>`;
  } else {
    const disc = getDiscoveredCount(state);
    title = 'エンドレス営業モード';
    gaugeHtml = renderGauge(disc, ITEMS.length, '#f5c542', `図鑑コンプリート ${disc} / ${ITEMS.length}`);
  }

  return `<div class="goal-head">
      <span class="goal-title">${escapeHtml(title)}</span>
      ${reward ? `<small class="goal-reward">${escapeHtml(reward)}</small>` : ''}
    </div>
    ${gaugeHtml}
    ${actionsHtml}`;
}

export function renderHeaderTop(container: HTMLElement, state: GameState, uiState: UiState): void {
  container.innerHTML = `
    <div>
      <span class="stat-lbl">DAY</span>
      <b class="mono day-val">${state.day}</b>
    </div>
    <div>
      <span class="stat-lbl">CREDITS</span>
      <span class="mono cr-val" id="credits-val">${formatNumber(uiState.displayCredits)}</span>
      <span class="inline-unit">CR</span>
    </div>
    <div><span class="stat-lbl">WORK EN</span><b class="mono">${state.en}/${REBUILD_ENERGY_CONFIG.baseByPhase[state.phase] + (state.lv.reactor || 0) * REBUILD_ENERGY_CONFIG.reactorBonusPerLevel}</b><span class="inline-unit">熟練Lv${Math.min(REBUILD_ENERGY_CONFIG.maxMasteryLevel, Math.floor(state.xp / REBUILD_ENERGY_CONFIG.masteryXpPerLevel))}・XP ${state.xp}</span></div>
    <div class="header-goal">${renderGoal(state)}</div>
    <div class="header-actions">
      <button type="button" class="btn-sm ${uiState.resetArmed ? 'btn-danger is-armed' : ''}" data-action="reset">
        ${uiState.resetArmed ? '確認:初期化' : 'リセット'}
      </button>
    </div>`;
}

export function renderNewsTicker(container: HTMLElement, state: GameState): void {
  const news = getCurrentNews(state);
  const daysLeft = getDaysUntilNewsUpdate(state);
  const nextText = `${news.text}（更新まであと${daysLeft}日）`;

  if (container.dataset.renderedText === nextText) return;
  container.dataset.renderedText = nextText;
  container.innerHTML = `<div class="news-track"><span class="news-text">${escapeHtml(nextText)}</span></div>`;
}
