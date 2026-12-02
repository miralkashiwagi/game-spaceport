/**
 * 右ペイン（営業操作・営業ログ・設備投資）描画。
 */
import { BUSINESS_DAY_CONFIG, UI_CONFIG } from '../config/balance.ts';
import { FACILITIES } from '../data/registry.ts';
import { getFacilityUnlockPhase, getPhaseConfig, isFacilityLocked } from '../engine/selectors.ts';
import type { GameState, RuntimeState, UiState } from '../types.ts';
import { renderGauge, renderSection } from './components.ts';
import { escapeHtml, formatClock, formatNumber } from './format.ts';

type LogFilter = 'all' | 'important' | 'news' | 'system';
let activeLogFilter: LogFilter = 'all';

export function setLogFilter(filter: string): void {
  if (filter === 'important' || filter === 'news' || filter === 'system' || filter === 'all') {
    activeLogFilter = filter;
  }
}

export function renderOpsBox(
  container: HTMLElement,
  state: GameState,
  runtime: RuntimeState
): void {
  if (runtime.running) {
    container.innerHTML = `
      <div class="clock-row">
        <div class="clock-time mono" id="clock-time">${formatClock(runtime.tick)}</div>
        <div class="clock-bar">
          ${renderGauge(runtime.tick, BUSINESS_DAY_CONFIG.totalTicks, '#4de2c5', '営業時間 10:00 - 22:00', 'clock-bar-fill')}
        </div>
      </div>
      <div class="ops-btns">
        <button type="button" class="${runtime.paused ? 'btn-pri' : ''}" data-action="toggle-pause">
          ${runtime.paused ? '▶ 再開' : '⏸ 停止'}
        </button>
        <button type="button" data-action="set-speed" data-speed="1"${runtime.speed === 1 ? ' disabled' : ''}>×1</button>
        <button type="button" data-action="set-speed" data-speed="2"${runtime.speed === 2 ? ' disabled' : ''}>×2</button>
        <button type="button" class="btn-warn" data-action="skip-day">⏭ スキップ</button>
      </div>
      <small class="hint">${runtime.paused ? '一時停止中：陳列の入れ替えができます' : '停止ボタンを押すと営業中でも陳列を入替可能'}</small>`;
  } else {
    const phaseCfg = getPhaseConfig(state.phase);
    container.innerHTML = `
      <button type="button" class="btn-go" data-action="start-day">▶ 営業開始（Day ${state.day}）</button>
      <small class="hint">本日支出: ${formatNumber(state.dayExp)} CR ／ 客の購入上限: ${phaseCfg.maxPurchaseQty}個</small>`;
  }
}

export function updateClockDisplay(runtime: RuntimeState): void {
  const clockEl = document.getElementById('clock-time');
  const fillEl = document.getElementById('clock-bar-fill');
  if (clockEl) {
    clockEl.textContent = formatClock(runtime.tick);
  }
  if (fillEl) {
    const pct = Math.min(100, (runtime.tick / BUSINESS_DAY_CONFIG.totalTicks) * 100);
    fillEl.style.width = `${pct}%`;
  }
}

export function renderLogBox(container: HTMLElement, state: GameState): void {
  const entries = state.log.slice(-UI_CONFIG.visibleLogEntries).reverse();
  const important = entries.filter((entry) => entry.c === 'unl' || entry.c === 'mut');
  const filtered = entries.filter((entry) => {
    if (activeLogFilter === 'important') return entry.c === 'unl' || entry.c === 'mut';
    if (activeLogFilter === 'news') return entry.c === 'news';
    if (activeLogFilter === 'system') return entry.c === 'sys' || entry.c === '';
    return true;
  });
  const pinned = activeLogFilter === 'all' ? important.slice(0, 3) : [];
  const listEntries = activeLogFilter === 'all' ? filtered.filter((entry) => !pinned.includes(entry)) : filtered;
  const pinnedMarkup = pinned.length
    ? `<div class="log-pinned"><b>重要イベント</b>${pinned.map((entry) =>
        `<div class="log-entry ${escapeHtml(entry.c)}">${escapeHtml(entry.t)}</div>`
      ).join('')}</div>`
    : '';
  const listMarkup = listEntries.length
    ? listEntries.map((entry) =>
        `<div class="log-entry ${escapeHtml(entry.c)}">${escapeHtml(entry.t)}</div>`
      ).join('')
    : '<small class="hint">該当するログはありません。</small>';
  container.innerHTML = `
    <div class="filter-bar log-filter-bar" role="group" aria-label="営業ログの絞り込み">
      <button type="button" class="btn-sm ${activeLogFilter === 'all' ? 'is-active' : ''}" data-action="set-log-filter" data-filter="all" aria-pressed="${activeLogFilter === 'all'}">すべて</button>
      <button type="button" class="btn-sm ${activeLogFilter === 'important' ? 'is-active' : ''}" data-action="set-log-filter" data-filter="important" aria-pressed="${activeLogFilter === 'important'}">重要</button>
      <button type="button" class="btn-sm ${activeLogFilter === 'news' ? 'is-active' : ''}" data-action="set-log-filter" data-filter="news" aria-pressed="${activeLogFilter === 'news'}">ニュース</button>
      <button type="button" class="btn-sm ${activeLogFilter === 'system' ? 'is-active' : ''}" data-action="set-log-filter" data-filter="system" aria-pressed="${activeLogFilter === 'system'}">システム</button>
    </div>
    ${pinnedMarkup}
    <div class="log-entries">${listMarkup}</div>`;
}

export function renderFacilityBox(
  container: HTMLElement,
  state: GameState,
  uiState: UiState
): void {
  const body = FACILITIES.map((facility) => {
    const lv = state.lv[facility.id] || 0;
    const maxLv = facility.costs.length;
    const locked = isFacilityLocked(state, facility);
    const isMax = lv >= maxLv;
    const requiredRank = getPhaseConfig(getFacilityUnlockPhase(facility)).rankLabel;

    let toggleHtml = '';
    if (facility.toggle && lv > 0) {
      const isOff = Boolean(state[facility.toggle.stateKey]);
      toggleHtml = `<button type="button" class="btn-sm ${isOff ? '' : 'btn-pri'}" style="margin-top:5px" data-action="toggle-facility" data-id="${escapeHtml(facility.id)}">
        ${escapeHtml(facility.toggle.label)} ${isOff ? 'OFF' : 'ON'}
      </button>`;
    }

    const actionHtml = isMax
      ? '<span class="mono qty-accent">MAX</span>'
      : `<span class="lock-run">
          <button type="button" class="${locked ? '' : 'btn-pri'}" data-action="upgrade-facility" data-id="${escapeHtml(facility.id)}"${locked ? ' disabled' : ''}>
            ${locked ? `要${requiredRank}` : `${formatNumber(facility.costs[lv])} CR`}
          </button>
        </span>`;

    return `<div class="row">
      <div class="row-main">
        <b>${escapeHtml(facility.name)}</b>
        <span class="mono qty-accent">Lv${lv}/${maxLv}</span>
        <small>${escapeHtml(facility.description)}</small>
        ${toggleHtml}
      </div>
      ${actionHtml}
    </div>`;
  }).join('');

  container.innerHTML = renderSection('eq', '設備投資', body, uiState.closedSections);
}
