/**
 * 下部操作ドック・時計表示・営業ログ描画（v2）。
 */
import { BUSINESS_DAY_CONFIG, UI_CONFIG } from '../config/balance.ts';
import { getBoomDaysLeft, getBustle, isBustleBoomActive } from '../engine/selectors.ts';
import type { GameState, RuntimeState, UiState } from '../types.ts';
import { renderGauge } from './components.ts';
import { escapeHtml, formatClock, formatNumber } from './format.ts';

function getLiveBustleDisplay(state: GameState): {
  readonly isBoom: boolean;
  readonly boomDaysLeft: number;
  readonly bustle: number;
  readonly hasSynergy: boolean;
  readonly liveText: string;
} {
  const isBoom = isBustleBoomActive(state);
  const boomDaysLeft = getBoomDaysLeft(state);
  const bustle = Math.round(getBustle(state));
  const hasSynergy = !isBoom && state.daySoldGenres.length >= 2;
  const liveText = isBoom
    ? `🔥 ブーム中 残${boomDaysLeft}日`
    : `賑わい ${bustle}%${hasSynergy ? ' ✨' : ''}`;
  return { isBoom, boomDaysLeft, bustle, hasSynergy, liveText };
}

export function renderOpsBox(
  container: HTMLElement,
  state: GameState,
  runtime: RuntimeState,
  uiState: UiState
): void {
  const showOps = runtime.running || uiState.prepTab === 'shop';
  container.hidden = !showOps;
  if (container.parentElement?.classList?.contains('ops-dock')) {
    container.parentElement.hidden = !showOps;
  }
  if (!showOps) {
    container.classList.remove('is-soldout-paused');
    container.innerHTML = '';
    return;
  }

  const { isBoom, boomDaysLeft, bustle, hasSynergy, liveText } = getLiveBustleDisplay(state);

  if (runtime.running) {
    container.classList.toggle('is-soldout-paused', runtime.soldOutPaused);
    const alertHtml = runtime.soldOutPaused
      ? '<div class="ops-alert">⚠ 全棚完売で一時停止中：倉庫から棚を入れ替えて「再開」するか、「本日終了」してください</div>'
      : '';
    const liveClass = `live-bustle mono${isBoom ? ' is-boom' : hasSynergy ? ' is-synergy' : ''}`;
    container.innerHTML = `
      <div class="ops-run-row">
        <div class="ops-btns">
          <button type="button" class="${runtime.paused ? 'btn-pri' : ''}" data-action="toggle-pause">
            ${runtime.paused ? '▶ 再開' : '⏸ 停止'}
          </button>
          <button type="button" class="ops-speed-btn" data-action="set-speed" data-speed="1"${runtime.speed === 1 ? ' disabled' : ''}>×1</button>
          <button type="button" class="ops-speed-btn" data-action="set-speed" data-speed="2"${runtime.speed === 2 ? ' disabled' : ''}>×2</button>
          <button type="button" class="btn-warn ops-skip-btn" data-action="skip-day">${runtime.soldOutPaused ? '⏭ 本日終了' : '⏭ スキップ'}</button>
        </div>
        <div class="clock-row">
          <div class="clock-time mono" id="clock-time">${formatClock(runtime.tick)}</div>
          <div class="clock-bar">
            ${renderGauge(runtime.tick, BUSINESS_DAY_CONFIG.totalTicks, '#4de2c5', '営業時間 10:00 - 22:00', 'clock-bar-fill')}
          </div>
          <div class="live-metrics">
            <div class="live-rev mono" id="live-rev">+${formatNumber(state.dayRev)} CR</div>
            <div class="${liveClass}" id="live-bustle">${liveText}</div>
          </div>
        </div>
      </div>
      ${alertHtml}`;
  } else {
    container.classList.remove('is-soldout-paused');
    const summary = uiState.lastDaySummary;
    const endBadgeHtml =
      summary?.endReason === 'soldOut'
        ? ` <span class="ops-end-badge">${escapeHtml(formatClock(summary.endTick))} 完売終了</span>`
        : '';
    const summaryHtml = summary
      ? `<div class="ops-summary mono">前日(Day ${summary.finishedDay}): 売上 ${formatNumber(summary.revenue)} CR / 純利益 <span style="color:${summary.profit >= 0 ? 'var(--accent)' : 'var(--err)'}">${summary.profit >= 0 ? '+' : ''}${formatNumber(summary.profit)} CR</span>${endBadgeHtml}</div>`
      : '';
    const inlineBustleHtml = isBoom
      ? `<span class="mono ops-bustle-inline is-boom">🔥 ブーム中 100%（残${boomDaysLeft}日）</span>`
      : `<span class="mono ops-bustle-inline">${bustle}%</span>`;
    container.innerHTML = `
      <div class="ops-prep-row">
        <button type="button" class="btn-go" data-action="start-day">▶ 営業開始（Day ${state.day}）</button>
        <div class="ops-prep-meta">
          ${summaryHtml}
          <small class="ops-meta-line">本日支出: <span class="mono">${formatNumber(state.dayExp)} CR</span> <span class="ops-meta-sep" aria-hidden="true">・</span> 店の賑わい: ${inlineBustleHtml}</small>
        </div>
      </div>`;
  }
}

export function updateClockDisplay(state: GameState, runtime: RuntimeState): void {
  const clockEl = document.getElementById('clock-time');
  const fillEl = document.getElementById('clock-bar-fill');
  const liveRevEl = document.getElementById('live-rev');
  const liveBustleEl = document.getElementById('live-bustle');
  if (clockEl) {
    clockEl.textContent = formatClock(runtime.tick);
  }
  if (fillEl) {
    const pct = Math.min(100, (runtime.tick / BUSINESS_DAY_CONFIG.totalTicks) * 100);
    fillEl.style.width = `${pct}%`;
  }
  if (liveRevEl) {
    liveRevEl.textContent = `+${formatNumber(state.dayRev)} CR`;
  }
  if (liveBustleEl) {
    const { isBoom, hasSynergy, liveText } = getLiveBustleDisplay(state);
    liveBustleEl.textContent = liveText;
    liveBustleEl.classList.toggle('is-boom', isBoom);
    liveBustleEl.classList.toggle('is-synergy', hasSynergy);
  }
}

export function renderLogEntriesHtml(state: GameState): string {
  const entries = state.log.slice(-UI_CONFIG.visibleLogEntries).reverse();
  const listMarkup = entries.length
    ? entries
        .map((entry) => {
          const toneClass = entry.c ? ` ${escapeHtml(entry.c)}` : '';
          return `<div class="log-entry${toneClass}">${escapeHtml(entry.t)}</div>`;
        })
        .join('')
    : '<small class="hint">営業ログはまだありません。</small>';
  return `<div class="log-entries">${listMarkup}</div>`;
}

export function renderLogBox(container: HTMLElement, state: GameState): void {
  container.innerHTML = renderLogEntriesHtml(state);
}
