/**
 * ナビゲーションドロワー（<dialog id="nav-drawer">）描画（v2）。
 * 店の看板名称・ゲート修復状況・経営ステータス・銀河ニュース全文・効果音設定・セーブ管理を提供する。
 */
import { BONUS_BANQUET_CONFIG } from '../config/balance.ts';
import { ITEMS } from '../data/registry.ts';
import {
  getCurrentNews,
  getDailyEnergyMax,
  getDaysUntilNewsUpdate,
  getDebtDeadlineStatus,
  getDiscoveredCount,
  getGateRepairProgress,
  getNeedWorkshopTp,
  getShopSignName,
  getStorageCapacity,
  getStorageUsed,
  isBonusBanquetCleared,
} from '../engine/selectors.ts';
import type { GameState, NewsPhase, UiState } from '../types.ts';
import { NEWS_PHASE_LABEL, renderSegmentToggle, renderStatList, type StatRow } from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';

export function renderDrawer(
  dialogEl: HTMLDialogElement,
  state: GameState,
  uiState: UiState
): void {
  const hasExistingContent = Boolean(dialogEl.innerHTML);
  const prevScrollTop =
    hasExistingContent && typeof dialogEl.scrollTop === 'number' ? dialogEl.scrollTop : 0;
  const closeAutofocusAttr = dialogEl.open ? '' : ' autofocus';
  const signName = getShopSignName(state);
  const gateProgress = getGateRepairProgress(state);
  const energyMax = getDailyEnergyMax(state);
  const storageUsed = getStorageUsed(state);
  const storageCap = getStorageCapacity(state);
  const stockedShelves = state.shelf.filter((slot) => slot.id && slot.q > 0).length;
  const discovered = getDiscoveredCount(state);
  const discPct = ITEMS.length > 0 ? Math.round((discovered / ITEMS.length) * 100) : 0;

  const news = getCurrentNews(state);
  const newsPhase: NewsPhase = state.newsPhase ?? news.phase ?? 'calm';
  const daysLeft = getDaysUntilNewsUpdate(state);
  const newsText =
    newsPhase === 'rumor'
      ? (news.rumorText ?? news.text)
      : newsPhase === 'active'
        ? (news.activeText ?? news.text)
        : news.text;

  const debtDeadline = gateProgress.mode === 'debt' ? getDebtDeadlineStatus(state) : null;
  const gateStatusText =
    gateProgress.mode === 'debt' && debtDeadline
      ? debtDeadline.isOverdue
        ? `借金残 ${formatNumber(state.debt)} CR（期日超過中）`
        : `借金残 ${formatNumber(state.debt)} CR（期日Day ${debtDeadline.dueDay}・残り${debtDeadline.daysRemaining}日）`
      : gateProgress.mode === 'complete'
        ? '100% 再起動完了'
        : `${gateProgress.pct}%（${gateProgress.nextStage?.name ?? '修復中'}）`;

  const newsBoxClasses = [
    'drawer-news-box',
    newsPhase === 'calm' ? 'is-calm' : '',
    newsPhase === 'rumor' ? 'is-rumor' : '',
    newsPhase === 'active' ? 'is-active' : '',
    newsPhase === 'surprise' ? 'is-surprise is-rare' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const debugSectionHtml = uiState.debugEnabled
    ? `<section class="drawer-section" aria-label="デバッグ">
      <div class="drawer-section-title">デバッグ</div>
      <div class="debug-save-status ${uiState.debugMemoryOnly ? 'is-memory-only' : 'is-persistent'}">
        ${uiState.debugMemoryOnly ? '保存OFF（メモリ専用動作中）' : '通常保存中（操作時に保存OFFへ切替）'}
      </div>
      <div class="drawer-actions-col">
        <button type="button" class="btn-full btn-warn" data-action="open-debug-modal">デバッグツールを開く</button>
      </div>
    </section>`
    : '';

  const drawerStats: StatRow[] = [
    { label: '看板名称', value: signName, wrap: true },
    { label: 'ゲート修復', value: gateStatusText, mono: true, wrap: true },
  ];
  if (isBonusBanquetCleared(state)) {
    drawerStats.push({
      label: '記念バッジ',
      value: `🏅 ${BONUS_BANQUET_CONFIG.badgeLabel}`,
      wrap: true,
    });
  }
  const needWorkshopTp = getNeedWorkshopTp(state.workshopLevel);
  drawerStats.push(
    { label: '累計売上', value: `${formatNumber(state.total)} CR`, mono: true },
    { label: '累計リビルド', value: `${formatNumber(state.totalRebuilds)} 回`, mono: true },
    {
      label: '工房レベル',
      value: `Lv${state.workshopLevel}（${formatNumber(state.workshopExp)}/${formatNumber(needWorkshopTp)} EXP${state.dayWorkshopTp > 0 ? `・本日+${formatNumber(state.dayWorkshopTp)} EXP` : ''}）`,
      mono: true,
      wrap: true,
    },
    { label: '工房エネルギー', value: `${state.en} / ${energyMax}`, mono: true },
    { label: '倉庫枠', value: `${storageUsed} / ${storageCap} 枠`, mono: true },
    { label: '棚稼働', value: `${stockedShelves} / ${state.shelf.length} 枠`, mono: true },
    { label: '図鑑達成率', value: `${discovered} / ${ITEMS.length} (${discPct}%)`, mono: true }
  );

  dialogEl.innerHTML = `<div class="drawer-inner">
    <div class="drawer-head">
      <div>
        <h2 class="drawer-title">宇宙港メニュー</h2>
        <small class="hint drawer-subtitle">${escapeHtml(signName)}</small>
      </div>
      <form method="dialog">
        <button type="submit" class="btn-sm" aria-label="メニューを閉じる"${closeAutofocusAttr}>✕</button>
      </form>
    </div>

    <section class="drawer-section" aria-label="経営ステータス">
      <div class="drawer-section-title">経営ステータス</div>
      ${renderStatList(drawerStats)}
      <div class="drawer-actions-col">
        <button type="button" class="btn-sm btn-full btn-pri" data-action="open-gate-modal">${gateProgress.mode === 'debt' ? '借金返済・正規認可を確認' : '星間ゲート修復状況を確認'}</button>
        <button type="button" class="btn-sm btn-full" data-action="open-workshop-modal">工房ステータス（Lv${state.workshopLevel}）</button>
        <button type="button" class="btn-sm btn-full" data-action="open-log-modal">営業ログを確認</button>
        <button type="button" class="btn-sm btn-full" data-action="open-story-log">店舗日誌を読む（${state.seenStories.length}件）</button>
      </div>
    </section>

    <section class="drawer-section" aria-label="銀河ニュース">
      <div class="drawer-section-title">銀河ニュース（あと${daysLeft}日）</div>
      <div class="${newsBoxClasses}">${escapeHtml(`${NEWS_PHASE_LABEL[newsPhase]}${newsText}`)}</div>
    </section>

    <section class="drawer-section" aria-label="サウンド設定">
      <div class="drawer-section-title">サウンド設定</div>
      ${renderSegmentToggle({
        labelHtml: `${uiState.muted ? '🔇' : '🔊'} 効果音`,
        ariaLabel: '効果音',
        action: 'toggle-mute',
        enabled: !uiState.muted,
      })}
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

    ${debugSectionHtml}
  </div>`;

  if (hasExistingContent && typeof dialogEl.scrollTop === 'number') {
    dialogEl.scrollTop = prevScrollTop;
  }
}
