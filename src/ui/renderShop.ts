/**
 * 店頭タブ（陳列棚・港の市場動向・一時保管ドック・保有倉庫＆リビルド＆使う）描画（v2）。
 */
import { BUSTLE_CONFIG, DEBT_CONFIG, SUPPLY_CONFIG } from '../config/balance.ts';
import { GENRES, ITEMS, getItem } from '../data/registry.ts';
import { DEBT_DRONE_MORNING_LINES, DEBT_DRONE_OVERDUE_LINES } from '../data/stories.ts';
import {
  getBoomDaysLeft,
  getBustle,
  getCurrentNews,
  getCurrentPrice,
  getDailyEnergyMax,
  getDebtDeadlineStatus,
  getInventoryCount,
  getItemAnalyzeTp,
  getItemUseActions,
  getMaxEnChargesPerDay,
  getMorningAutoTargetQty,
  getNewsPriceMultiplier,
  getOverflowDockCount,
  getRealtimeAutoTargetQty,
  getRebuildCost,
  getRebuildEnergyCost,
  getRebuildSuccessRate,
  getSoldCount,
  getStorageCapacity,
  getStorageUsed,
  getTurnover,
  hasOverflowDockItems,
  hasStorageSlot,
  isBustleBoomActive,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
  isRebuildEfficient,
  isRebuildUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, ItemUseKind, UiState } from '../types.ts';
import {
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderMutationKindBadge,
  renderScannerSegmentToggle,
  renderSellPriceArrow,
  renderSoldProgress,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';
import { renderSpeakerPortraitSvg } from './portraits.ts';

function renderDebtDroneMorningBanner(state: GameState): string {
  if (state.debtCleared || state.debt <= 0) return '';
  const { dueDay, isOverdue, daysRemaining } = getDebtDeadlineStatus(state);
  const lines = isOverdue ? DEBT_DRONE_OVERDUE_LINES : DEBT_DRONE_MORNING_LINES;
  const lineIdx = Math.max(0, state.day - 1) % lines.length;
  const line = lines[lineIdx] ?? lines[0];
  const overduePct = Math.round(DEBT_CONFIG.overdueDeductionRate * 100);
  const interestPct = Math.round(DEBT_CONFIG.overdueInterestRate * 100);
  const interestCap = formatNumber(DEBT_CONFIG.overdueInterestDailyCap);
  const statusText = isOverdue
    ? `期日超過中（売上${overduePct}%自動天引き＋日利${interestPct}%・上限${interestCap}CRの延滞利息）`
    : `返済期日：Day ${dueDay}（残り${daysRemaining}日）`;
  return `<div class="debt-drone-banner" style="display:flex;align-items:center;gap:8px;padding:6px 8px;margin-bottom:8px;border:1px solid rgba(255,107,122,${isOverdue ? '0.6' : '0.35'});border-left:3px solid #ff6b7a;border-radius:var(--radius-sm);background:rgba(33,18,28,${isOverdue ? '0.82' : '0.65'});font-size:11.5px;line-height:1.4">
    <span style="width:28px;height:28px;flex:0 0 28px;display:inline-block">${renderSpeakerPortraitSvg('debtDrone')}</span>
    <span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px">
      <span style="color:${isOverdue ? '#ff9aa5' : 'var(--warn)'};font-weight:700">${escapeHtml(statusText)}</span>
      <span style="color:var(--text-dim)">${escapeHtml(line)}</span>
    </span>
  </div>`;
}

function renderAutoSupplyChipsHtml(state: GameState, itemId: string): string {
  const autoChips: string[] = [];
  if (isMorningAutoUnlocked(state, itemId) && state.autoMorning[itemId]) {
    autoChips.push(
      `<span class="status-chip is-auto mono">朝${getMorningAutoTargetQty(state, itemId)}</span>`
    );
  }
  if (isRealtimeAutoUnlocked(state, itemId) && state.autoRealtime[itemId]) {
    autoChips.push(
      `<span class="status-chip is-auto mono">随時${getRealtimeAutoTargetQty(state, itemId)}</span>`
    );
  }
  return autoChips.length > 0 ? `<div class="slot-auto-chips">${autoChips.join('')}</div>` : '';
}

export function renderShelfSlotsHtml(
  state: GameState,
  uiState: UiState,
  canEditShelf = true,
  isRunning = false
): string {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  const droneBannerHtml = renderDebtDroneMorningBanner(state);
  const hasAutoArrange = (state.lv.drone || 0) >= 2;
  const toolbarHtml = hasAutoArrange
    ? `<div class="shelf-toolbar">
        <button type="button" class="btn-sm btn-pri lock-run" data-action="auto-arrange-shelves"${isRunning ? ' disabled' : ''}>✨ 自動編成</button>
      </div>`
    : '';

  const slotsHtml = state.shelf
    .map((slot, index) => {
      const item = slot.id ? getItem(slot.id) : null;
      const currentPrice = item ? getCurrentPrice(state, item.id) : 0;
      const priceArrow = item ? renderSellPriceArrow(currentPrice, item.sellPrice) : '';
      const isSoldFlash = now < (uiState.soldFlashUntil[index] ?? 0);
      const isZeroStock = Boolean(item && slot.q <= 0);
      const autoChipsHtml = item ? renderAutoSupplyChipsHtml(state, item.id) : '';

      const cardClasses = [
        'slot-card',
        item ? (isZeroStock ? 'is-zero-stock' : '') : 'is-empty',
        isSoldFlash ? 'is-sold-flash' : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `<div class="${cardClasses}" data-slot-index="${index}">
        <button type="button" class="lock-shelf slot-pick" data-action="open-pick" data-slot="${index}"${canEditShelf ? '' : ' disabled'}>
          <span class="slot-pick-main">${item ? renderItemLabel(item.id) : '<span style="color:var(--text-dim)">＋ 商品をセット</span>'}</span>
          <span class="slot-pick-action">変更 ▾</span>
        </button>
        ${
          item
            ? `<button type="button" class="btn-icon btn-menu-more" data-action="open-shelf-menu" data-slot="${index}" aria-label="棚 #${index + 1} のメニュー">⋮</button>`
            : ''
        }
        ${
          item
            ? `<div class="slot-meta">
                <div class="slot-stats">
                  ${renderGenreBadge(item.genre)}
                  ${renderMutationKindBadge(item.mutationKind)}
                  <span><span class="mono" style="font-weight:700">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  <span>棚在庫 <span class="mono ${slot.q > 0 ? 'qty-accent' : 'qty-zero'}">${slot.q}</span></span>
                  ${isZeroStock ? '<span class="status-chip is-sold-out">在庫切れ</span>' : ''}
                  <span class="slot-stat-sep" aria-hidden="true">/</span>
                  ${renderSoldProgress(getSoldCount(state, item.id), item.id)}
                </div>
                ${autoChipsHtml}
              </div>`
            : ''
        }
      </div>`;
    })
    .join('');

  return `${droneBannerHtml}${toolbarHtml}${slotsHtml}`;
}

function getTurnoverStatus(pct: number): { label: string; toneClass: string } {
  if (pct >= 150) return { label: '特需', toneClass: 'is-boom' };
  if (pct >= 115) return { label: '高需要', toneClass: 'is-high' };
  if (pct >= 85) return { label: '安定', toneClass: 'is-normal' };
  if (pct >= 60) return { label: '低調', toneClass: 'is-low' };
  return { label: '不振', toneClass: 'is-critical' };
}

export function renderBustleHtml(state: GameState): string {
  const bustle = Math.round(getBustle(state));
  const isBoom = isBustleBoomActive(state);
  const boomDaysLeft = getBoomDaysLeft(state);
  const hasSynergy = !isBoom && state.daySoldGenres.length >= 2;
  const bustleToneClass = isBoom
    ? 'is-boom'
    : bustle >= 70
      ? 'is-high'
      : bustle >= 30
        ? 'is-warm'
        : 'is-normal';

  const badgeHtml = isBoom
    ? `<span class="bustle-boom-badge">🔥 ブーム中（あと${boomDaysLeft}日）</span>`
    : hasSynergy
      ? '<span class="bustle-synergy-badge">✨ 複数ジャンル相乗中</span>'
      : '';

  const gaugeText = isBoom
    ? `🔥 ブーム中 100%（あと${boomDaysLeft}日）`
    : `賑わい ${bustle}%`;

  const hintText = isBoom
    ? `ブーム到来中！期間中は賑わい100%が持続し、来客や購入意欲が最大になります。終了後は${BUSTLE_CONFIG.bustlePostBoomValue}%まで落ち着きます。`
    : '商品を売るほど賑わいが積み上がり、100%に達すると2〜4日間のブームが到来します。複数ジャンルが売れるとさらに伸びやすくなります。';

  const bustlePanelHtml = `<div class="bustle-panel${isBoom ? ' is-boom' : ''}">
    <div class="bustle-head">
      <span class="bustle-title">店の賑わい</span>
      ${badgeHtml}
    </div>
    <div class="bustle-gauge ${bustleToneClass}">
      <progress class="bustle-progress" max="${BUSTLE_CONFIG.bustleMax}" value="${bustle}" aria-label="${escapeHtml(isBoom ? `店の賑わい ブーム中 100%（あと${boomDaysLeft}日）` : `店の賑わい ${bustle}%`)}"></progress>
      <b class="gauge-text">${gaugeText}</b>
    </div>
    <small class="hint">${escapeHtml(hintText)}</small>
  </div>`;

  const rowsHtml = GENRES.map((genre) => {
    const turnover = getTurnover(state, genre.id);
    const pct = Math.round(turnover * 100);
    const { label, toneClass } = getTurnoverStatus(pct);
    const priceMult = getNewsPriceMultiplier(state, genre.id);
    const priceBadgeHtml =
      priceMult > 1
        ? '<span class="turnover-price-badge is-up">売値UP</span>'
        : priceMult < 1
          ? '<span class="turnover-price-badge is-down">売値DOWN</span>'
          : '';

    return `<div class="turnover-col ${toneClass}">
      <div class="turnover-main">
        <span class="turnover-genre">${renderGenreBadge(genre.id)}</span>
        <span class="turnover-status">${escapeHtml(label)}</span>
      </div>
      ${priceBadgeHtml}
    </div>`;
  }).join('');

  return `${bustlePanelHtml}
    <div class="demand-subsection">
      <div class="demand-subhead">港の市場動向</div>
      <div class="turnover-row">
      ${rowsHtml}
      </div>
      <small class="hint">銀河ニュースによってジャンルごとの需要や売値が変動します。</small>
    </div>`;
}

export function renderOverflowDockHtml(state: GameState, isRunning = false): string {
  if (!hasOverflowDockItems(state)) return '';

  const entries = Object.entries(state.overflowDock).filter(([, qty]) => qty > 0);
  const totalQty = getOverflowDockCount(state);
  const rowsHtml = entries
    .map(([itemId, qty]) => {
      const item = getItem(itemId);
      if (!item) return '';
      const unitSell = Math.max(
        1,
        Math.round(item.sellPrice * SUPPLY_CONFIG.overflowJunkDisposeRate)
      );
      const totalSell = unitSell * qty;
      const escapedId = escapeHtml(itemId);
      return `<div class="salvage-dock-row" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:6px 0;border-top:1px dashed var(--line)">
        <div style="display:flex;align-items:center;gap:6px;min-width:0">
          ${renderItemLabel(itemId, { small: true })}
          <span class="mono qty-accent">×${qty}</span>
        </div>
        <div class="row-actions">
          <button type="button" class="btn-sm btn-pri lock-run" data-action="claim-dock-item" data-id="${escapedId}" data-qty="${qty}"${isRunning ? ' disabled' : ''}>回収</button>
          <button type="button" class="btn-sm lock-run" data-action="sell-dock-item" data-id="${escapedId}" data-qty="${qty}"${isRunning ? ' disabled' : ''}>50%処分 (+${formatNumber(totalSell)} CR)</button>
          <button type="button" class="btn-sm btn-danger lock-run" data-action="discard-dock-item" data-id="${escapedId}" data-qty="${qty}"${isRunning ? ' disabled' : ''}>破棄</button>
        </div>
      </div>`;
    })
    .join('');

  return `<details class="overflow-dock-bar card-item" open style="border-color:rgba(245,197,66,0.6);background:rgba(36,28,12,0.72);margin-bottom:10px">
    <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:700;color:var(--warn);font-size:12.5px">
      <span>📦 一時保管ドック（${entries.length}種 / ${formatNumber(totalQty)}個）</span>
      <span style="font-size:11px;color:var(--text-dim)">未回収あり ▾</span>
    </summary>
    <div style="margin-top:8px">
      <small class="hint" style="display:block;margin:0 0 6px;color:#ffe27a">倉庫満杯時の受取品を一時保管中（未回収の間は市場での手動購入がロックされます）</small>
      <div class="row-actions" style="margin-bottom:8px">
        <button type="button" class="btn-sm btn-pri lock-run" data-action="claim-all-dock"${isRunning ? ' disabled' : ''}>倉庫へ一括回収</button>
        <button type="button" class="btn-sm btn-warn lock-run" data-action="sell-all-dock"${isRunning ? ' disabled' : ''}>50%処分</button>
        <button type="button" class="btn-sm btn-danger lock-run" data-action="discard-all-dock"${isRunning ? ' disabled' : ''}>破棄</button>
      </div>
      <div class="overflow-dock-list">${rowsHtml}</div>
    </div>
  </details>`;
}

function getUseActionButtonMeta(
  state: GameState,
  item: ItemDef,
  kind: ItemUseKind
): { readonly label: string; readonly disabledReason: string | null } {
  switch (kind) {
    case 'charge_en': {
      const effect = item.useEffect;
      const maxSlots = getMaxEnChargesPerDay(state);
      const remaining = Math.max(0, maxSlots - (state.dayEnChargesUsed || 0));
      const exhausted = remaining <= 0;
      let detail = '給電';
      if (effect?.kind === 'charge_en') {
        if (effect.fullEn) {
          detail = effect.nextDayMaxEnBonus ? '給電(全回復+翌日上限UP)' : '給電(EN全回復)';
        } else {
          detail = `給電(+${effect.enAmount ?? 0}EN)`;
        }
      }
      return {
        label: exhausted ? '⚡ 給電(本日上限)' : `⚡ ${detail} 残${remaining}`,
        disabledReason: exhausted ? '本日の給電上限' : null,
      };
    }
    case 'boost_buzz': {
      if (isBustleBoomActive(state)) {
        return { label: '🔥 ブーム中', disabledReason: 'すでにブーム中です' };
      }
      const effect = item.useEffect;
      let detail = '振る舞い';
      if (effect?.kind === 'boost_buzz') {
        detail = effect.maxBuzz ? '振る舞い(賑わいMAX)' : `振る舞い(+${effect.buzzAmount ?? 0}%)`;
      }
      return {
        label: state.dayFoodUsed ? '🍽 振る舞い済' : `🍽 ${detail}`,
        disabledReason: state.dayFoodUsed ? '本日使用済' : null,
      };
    }
    case 'tune_success': {
      const effect = item.useEffect;
      let detail = '調合';
      if (effect?.kind === 'tune_success') {
        if (effect.guaranteeSuccess) {
          detail = '調合(成功率100%)';
        } else if (effect.enCostMultiplier !== undefined && effect.enCostMultiplier < 1) {
          detail = `調合(消費EN ${Math.round(effect.enCostMultiplier * 100)}%)`;
        } else {
          detail = `調合(成功率+${effect.successBonus ?? 0}%)`;
        }
      }
      return { label: `🧪 ${detail}`, disabledReason: null };
    }
    case 'analyze_tp': {
      const tp = getItemAnalyzeTp(item.id);
      return { label: `🔬 解析(+${tp}TP)`, disabledReason: null };
    }
  }
}

function formatMedBuffChip(state: GameState): string {
  const buff = state.dayMedBuff;
  if (!buff) return '';
  const desc = buff.guaranteeSuccess
    ? '成功率100%'
    : buff.enCostMultiplier < 1
      ? `消費EN${Math.round(buff.enCostMultiplier * 100)}%`
      : `成功率+${buff.successBonus}%`;
  return `<span class="status-chip is-auto" title="${escapeHtml(buff.itemName)}">🧪 ${escapeHtml(desc)}</span>`;
}

export function renderWarehouseBodyHtml(
  state: GameState,
  _uiState?: UiState,
  isRunning = false
): string {
  const energyMax = getDailyEnergyMax(state);
  const used = getStorageUsed(state);
  const cap = getStorageCapacity(state);
  const isEnReduced =
    (getCurrentNews(state).rebuildEnergyMultiplier ?? 1) < 1 ||
    (state.dayMedBuff?.enCostMultiplier ?? 1) < 1;

  const scannerToggleHtml = renderScannerSegmentToggle(state, 'warehouse-scanner-toggle');

  const statusBarHtml = `<div class="warehouse-status-bar" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px">
    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px">
      <span class="status-chip mono">枠 ${used}/${cap}</span>
      ${formatMedBuffChip(state)}
    </div>
    <button type="button" class="btn-sm btn-pri" data-action="open-tp-modal" title="技術ポイント(TP)で恒久強化">TP <span class="mono">${formatNumber(state.tp)}</span></button>
  </div>`;

  let invBody =
    statusBarHtml +
    renderGauge(state.en, energyMax, '#4de2c5', `工房エネルギー ${state.en} / ${energyMax}`) +
    scannerToggleHtml +
    `<div class="warehouse-toolbar">
      <small class="hint">1枠1種類・在庫0で自動消滅（自動補充ONは枠を維持）。棚に出した商品は倉庫枠を使いません。</small>
    </div>`;

  const hasEmptyShelf = state.shelf.some((slot) => !slot.id);
  let hasInventory = false;
  for (const item of ITEMS) {
    const qty = getInventoryCount(state, item.id);
    if (!hasStorageSlot(state, item.id)) continue;
    hasInventory = true;

    const escapedId = escapeHtml(item.id);
    const stockActionLabel = hasEmptyShelf
      ? `${item.name}を陳列`
      : `${item.name}を棚と入れ替え`;
    const sold = getSoldCount(state, item.id);
    const currentPrice = getCurrentPrice(state, item.id);
    const priceArrow = renderSellPriceArrow(currentPrice, item.sellPrice);
    const autoChipsHtml = renderAutoSupplyChipsHtml(state, item.id);

    const useActions = getItemUseActions(state, item.id);
    const useButtonsHtml =
      useActions.length > 0
        ? `<div class="use-actions row-actions" style="margin-top:6px">
            ${useActions
              .map((kind) => {
                const meta = getUseActionButtonMeta(state, item, kind);
                const disabledReason = meta.disabledReason ?? (qty <= 0 ? '在庫がありません' : null);
                const disabled = isRunning || disabledReason !== null;
                return `<button type="button" class="btn-sm lock-run" data-action="use-item" data-id="${escapedId}" data-use-kind="${kind}"${disabledReason ? ` title="${escapeHtml(disabledReason)}"` : ''}${disabled ? ' disabled' : ''}>${escapeHtml(meta.label)}</button>`;
              })
              .join('')}
          </div>`
        : '';

    let rebuildHtml = '';
    if (item.rebuild && isRebuildUnlocked(state, item.id)) {
      const mutIds = item.rebuild.mutationIds ?? [];
      const hasUnknown =
        !state.disc[item.rebuild.to] || mutIds.some((mutId) => !state.disc[mutId]);
      const cost = getRebuildCost(state, item.id);
      const energy = getRebuildEnergyCost(state, item.id);
      const successRate = getRebuildSuccessRate(state, item.id);
      const efficientDone = isRebuildEfficient(state, item.id);
      const remainingToEff = efficientDone
        ? 0
        : Math.max(0, SUPPLY_CONFIG.rebuildEfficiencyUnlockSold - sold);
      const can1 = !isRunning && qty >= cost && state.en >= energy;
      rebuildHtml = `<div class="rebuild-controls">
        <span class="lock-run row-actions">
          <button type="button" class="btn-sm btn-pri" data-action="rebuild" data-id="${escapedId}" data-count="1"${can1 ? '' : ' disabled'}>リビルド（${cost}→1）</button>
          <button type="button" class="btn-sm" data-action="rebuild" data-id="${escapedId}" data-count="all"${can1 ? '' : ' disabled'}>全リビルド</button>
        </span>
        ${hasUnknown ? '<span class="tag-unknown">未知の成果物あり</span>' : ''}
      </div>
      <small class="rebuild-meta">消費 ${cost}個 / <span class="mono${isEnReduced ? ' is-news-down' : ''}">${energy}EN</span> / 成功率 <span class="mono">${successRate}%</span>${remainingToEff > 0 ? ` ・ あと${remainingToEff}個販売で消費2個化` : ''}</small>`;
    }

    const mutCardStyle =
      item.mutationKind === 'profit'
        ? ' style="border-color:rgba(245,197,66,0.5)"'
        : item.mutationKind === 'use'
          ? ' style="border-color:rgba(6,182,212,0.5)"'
          : item.mutationKind === 'key'
            ? ' style="border-color:rgba(244,114,255,0.6)"'
            : '';

    invBody += `<div class="card-item${qty <= 0 ? ' is-zero-stock' : ''}"${mutCardStyle}>
      <div class="card-top">
        <button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="${escapedId}" aria-label="${escapeHtml(stockActionLabel)}">
          ${renderItemLabel(item.id)}
          <span class="mono ${qty > 0 ? 'qty-accent' : 'qty-zero'}">×${qty}</span>
        </button>
        <button type="button" class="btn-icon btn-menu-more" data-action="open-warehouse-menu" data-id="${escapedId}" aria-label="${escapeHtml(item.name)}のメニュー">⋮</button>
      </div>
      <div class="card-meta-line">${renderGenreBadge(item.genre)}${renderMutationKindBadge(item.mutationKind)}<span><span class="mono" style="font-weight:700">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>${renderSoldProgress(sold, item.id)}</div>
      ${autoChipsHtml}
      ${useButtonsHtml}
      ${rebuildHtml}
    </div>`;
  }

  if (!hasInventory) {
    invBody += '<small class="hint">倉庫は空です。市場タブから調達しましょう。</small>';
  }

  return invBody;
}
