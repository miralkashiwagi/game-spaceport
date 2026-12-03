/**
 * ヘッダー（ステータス・進捗・セーブデータ操作・銀河ニュース）描画。
 */
import {
  getCurrentNews,
  getDailyEnergyMax,
  getDaysUntilNewsUpdate,
  getMasteryLevel,
  getRankProgress,
  getStorageCapacity,
  getStorageUsed,
} from '../engine/selectors.ts';
import type { GameState, UiState } from '../types.ts';
import { escapeHtml, formatNumber } from './format.ts';

function renderCompactGoal(state: GameState): string {
  const progress = getRankProgress(state);
  const barColor = progress.ready ? '#f5c542' : '#4de2c5';
  return `<button type="button" class="rank-pill ${progress.ready ? 'is-ready' : ''}" data-action="open-rank-modal" title="店舗ランク・昇格条件を確認">
    <span class="rank-pill-top">
      <span class="rank-badge">[${escapeHtml(progress.badge)}]</span>
      <span class="rank-summary">${escapeHtml(progress.summary)}</span>
      <span class="rank-arrow">▸</span>
    </span>
    <span class="rank-mini-bar">
      <span class="rank-mini-fill" style="width:${progress.pct}%;background:${barColor}"></span>
    </span>
  </button>`;
}

export function renderHeaderTop(container: HTMLElement, state: GameState, uiState: UiState): void {
  const energyMax = getDailyEnergyMax(state);
  const masteryLv = getMasteryLevel(state);
  const storageUsed = getStorageUsed(state);
  const storageCapacity = getStorageCapacity(state);
  const stockedShelves = state.shelf.filter((slot) => slot.id && slot.q > 0).length;

  container.innerHTML = `
    <div><span class="stat-lbl">DAY</span><b class="mono day-val">${state.day}</b></div>
    <div><span class="stat-lbl">CREDITS</span><span class="mono cr-val" id="credits-val">${formatNumber(uiState.displayCredits)}</span><span class="inline-unit">CR</span></div>
    <div><span class="stat-lbl">WORK EN</span><b class="mono">${state.en}/${energyMax}</b><span class="inline-unit">熟練Lv${masteryLv}・XP ${state.xp}</span></div>
    <div class="header-capacity"><span class="stat-lbl">倉庫</span><b class="mono">${storageUsed}/${storageCapacity}</b><span class="inline-unit">枠</span></div>
    <div class="header-capacity"><span class="stat-lbl">棚稼働</span><b class="mono">${stockedShelves}/${state.shelf.length}</b><span class="inline-unit">枠</span></div>
    <div class="header-goal">${renderCompactGoal(state)}</div>
    <div class="header-actions">
      <button type="button" class="btn-sm ${uiState.muted ? '' : 'btn-pri'}" data-action="toggle-mute" aria-pressed="${uiState.muted}" title="効果音のON/OFF">${uiState.muted ? '🔇 消音' : '🔊 音ON'}</button>
      <button type="button" class="btn-sm" data-action="export-save">書き出し</button>
      <button type="button" class="btn-sm" data-action="import-save">読み込み</button>
      <button type="button" class="btn-sm ${uiState.resetArmed ? 'btn-danger is-armed' : ''}" data-action="reset">${uiState.resetArmed ? '確認:初期化' : 'リセット'}</button>
    </div>`;
}

export function renderNewsTicker(container: HTMLElement, state: GameState): void {
  const news = getCurrentNews(state);
  const daysLeft = getDaysUntilNewsUpdate(state);
  const nextText = `${news.text}（更新まであと${daysLeft}日）`;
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
