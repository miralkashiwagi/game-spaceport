/**
 * ナビゲーションドロワー（<dialog id="nav-drawer">）描画。
 * 経営ステータスサマリー・銀河ニュース全文・効果音設定・セーブ管理を提供する。
 */
import { ITEMS } from '../data/registry.ts';
import {
  getCurrentNews,
  getDailyEnergyMax,
  getDaysUntilNewsUpdate,
  getDiscoveredCount,
  getEffectivePhaseConfig,
  getMasteryLevel,
  getStorageCapacity,
  getStorageUsed,
} from '../engine/selectors.ts';
import type { GameState, UiState } from '../types.ts';
import { renderStatList } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderDrawer(
  dialogEl: HTMLDialogElement,
  state: GameState,
  uiState: UiState
): void {
  const rankCfg = getEffectivePhaseConfig(state);
  const masteryLv = getMasteryLevel(state);
  const energyMax = getDailyEnergyMax(state);
  const storageUsed = getStorageUsed(state);
  const storageCap = getStorageCapacity(state);
  const stockedShelves = state.shelf.filter((slot) => slot.id && slot.q > 0).length;
  const discovered = getDiscoveredCount(state);
  const discPct = ITEMS.length > 0 ? Math.round((discovered / ITEMS.length) * 100) : 0;
  const news = getCurrentNews(state);
  const daysLeft = getDaysUntilNewsUpdate(state);

  dialogEl.innerHTML = `<div class="drawer-inner">
    <div class="drawer-head">
      <h2 class="drawer-title">宇宙港メニュー</h2>
      <form method="dialog">
        <button type="submit" class="btn-sm" aria-label="メニューを閉じる" autofocus>✕</button>
      </form>
    </div>

    <section class="drawer-section" aria-label="経営ステータス">
      <div class="drawer-section-title">経営ステータス</div>
      ${renderStatList([
        { label: '店舗ランク', value: rankCfg.rankLabel, mono: true },
        { label: '累計売上', value: `${formatNumber(state.total)} CR`, mono: true },
        { label: '熟練Lv / XP', value: `Lv${masteryLv} / ${formatNumber(state.xp)} XP`, mono: true },
        { label: '工房エネルギー', value: `${state.en} / ${energyMax}`, mono: true },
        { label: '倉庫枠', value: `${storageUsed} / ${storageCap} 枠`, mono: true },
        { label: '棚稼働', value: `${stockedShelves} / ${state.shelf.length} 枠`, mono: true },
        { label: '図鑑達成率', value: `${discovered} / ${ITEMS.length} (${discPct}%)`, mono: true },
      ])}
      <div class="drawer-actions-col">
        <button type="button" class="btn-sm btn-full" data-action="open-rank-modal">店舗ランク・昇格条件を確認</button>
        <button type="button" class="btn-sm btn-full" data-action="open-log-modal">営業ログを確認</button>
        <button type="button" class="btn-sm btn-full" data-action="open-story-log">店舗日誌を読む（${state.seenStories.length}件）</button>
      </div>
    </section>

    <section class="drawer-section" aria-label="銀河ニュース">
      <div class="drawer-section-title">銀河ニュース（更新まであと${daysLeft}日）</div>
      <div class="drawer-news-box${news.isRare ? ' is-rare' : ''}">${escapeHtml(news.text)}</div>
    </section>

    <section class="drawer-section" aria-label="サウンド設定">
      <div class="drawer-section-title">サウンド設定</div>
      <button type="button" class="btn-full ${uiState.muted ? '' : 'btn-pri'}" data-action="toggle-mute" aria-pressed="${!uiState.muted}">
        ${uiState.muted ? '🔇 効果音 OFF' : '🔊 効果音 ON'}
      </button>
    </section>

    <section class="drawer-section" aria-label="セーブ管理">
      <div class="drawer-section-title">セーブ管理</div>
      <div class="drawer-actions-col">
        <button type="button" class="btn-full" data-action="export-save">書き出し</button>
        <button type="button" class="btn-full" data-action="import-save">読み込み</button>
        <button type="button" class="btn-full btn-danger ${uiState.resetArmed ? 'is-armed' : ''}" data-action="reset">
          ${uiState.resetArmed ? '確認: 本当に初期化' : 'リセット'}
        </button>
      </div>
    </section>
  </div>`;
}
