/**
 * 店頭タブ（陳列棚・港の市場動向・一時保管ドック・保有倉庫＆リビルド＆使う）描画（v2）。
 */
import { BUSTLE_CONFIG } from '../config/balance.ts';
import { GENRES, getItem, isFinalMutationItem } from '../data/registry.ts';
import {
  DEBT_DRONE_MORNING_LINES,
  DEBT_DRONE_OVERDUE_LINES,
  buildOwnerGateHintLine,
} from '../data/stories.ts';
import {
  getBonusBanquetProgress,
  getBustle,
  getCurrentPrice,
  getDailyEnergyMax,
  getDebtRepaySummary,
  getGateRepairProgress,
  getInventoryCount,
  getItemUseActions,
  getMorningAutoTargetQty,
  getNewsPriceMultiplier,
  getOverflowDockCount,
  getRealtimeAutoTargetQty,
  getSoldCount,
  getStorageCapacity,
  getStorageUsed,
  getNewsDemandMultiplier,
  getUndiscoveredGatePartSourceHintEntries,
  getWarehouseItemIds,
  hasOverflowDockItems,
  hasStorageSlot,
  isBustleBoomActive,
  isDayMedBuffMaxed,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
} from '../engine/selectors.ts';
import type { GameState, ItemDef, UiState, WarehouseFilter } from '../types.ts';
import {
  renderAutoShelfLockIconChip,
  renderDroneProtectButton,
  renderEmptyHint,
  renderFilterBar,
  renderGauge,
  renderGenreBadge,
  renderItemLabel,
  renderScannerSegmentToggle,
  renderSellPriceArrow,
  renderSoldMilestoneTag,
  renderSoldProgress,
} from './components.ts';
import { escapeHtml, formatNumber } from './format.ts';
import { renderIcon } from './icons.ts';
import { getUseActionButtonMeta, renderRebuildActionBlockHtml } from './itemActions.ts';
import { renderSpeakerPortraitSvg } from './portraits.ts';

export function renderShopStatusBannerHtml(state: GameState): string {
  if (!state.debtCleared && state.debt > 0) {
    const debt = getDebtRepaySummary(state);
    const lines = debt.isOverdue ? DEBT_DRONE_OVERDUE_LINES : DEBT_DRONE_MORNING_LINES;
    const lineIdx = Math.max(0, state.day - 1) % lines.length;
    const line = lines[lineIdx] ?? lines[0];
    const interestCap = formatNumber(debt.overdueInterestCap);
    const statusText = debt.isOverdue
      ? `期日超過中（売上${debt.overdueDeductionPct}%自動天引き＋日利${debt.overdueInterestPct}%・上限${interestCap}CRの延滞利息）`
      : `返済期日：Day ${debt.dueDay}（残り${debt.daysRemaining}日）`;
    return `<button type="button" class="debt-drone-banner shop-status-banner${debt.isOverdue ? ' is-overdue' : ''}" data-action="open-gate-modal" aria-label="借金返済モーダルを開く">
      <span class="shop-status-portrait">${renderSpeakerPortraitSvg('debtDrone')}</span>
      <span class="shop-status-body">
        <span class="shop-status-title">${escapeHtml(statusText)}</span>
        <span class="shop-status-text">${escapeHtml(line)}</span>
      </span>
    </button>`;
  }

  const progress = getGateRepairProgress(state);
  const banquet = getBonusBanquetProgress(state);
  const remainingCr = progress.remainingCredits;
  const remainingParts = progress.parts.map((part) => ({
    name: part.requirement.hintLabel ?? part.label,
    remaining: part.remaining,
    isCategory: part.requirement.kind === 'category',
  }));
  const hintLine = buildOwnerGateHintLine(
    {
      gateStage: state.gateStage,
      remainingCr,
      remainingParts,
      undiscoveredPartSourceHints: getUndiscoveredGatePartSourceHintEntries(state),
      bonusBanquetPending: !banquet.cleared,
    },
    state.day
  );

  return `<button type="button" class="owner-hint-banner shop-status-banner" data-action="open-gate-modal" aria-label="星間ゲート修復モーダルを開く">
    <span class="shop-status-portrait">${renderSpeakerPortraitSvg('owner')}</span>
    <span class="shop-status-body">
      <span class="shop-status-title">店主のつぶやき</span>
      <span class="shop-status-text">${escapeHtml(hintLine)}</span>
    </span>
  </button>`;
}

function getAutoSupplyChips(state: GameState, itemId: string): string[] {
  const autoChips: string[] = [];
  if (isMorningAutoUnlocked(state, itemId)) {
    autoChips.push(
      state.autoMorning[itemId]
        ? `<span class="status-chip is-auto">朝${getMorningAutoTargetQty(state, itemId)}</span>`
        : '<span class="status-chip is-auto-off">朝OFF</span>'
    );
  }
  if (isRealtimeAutoUnlocked(state, itemId) && state.autoRealtime[itemId]) {
    autoChips.push(
      `<span class="status-chip is-auto">随時${getRealtimeAutoTargetQty(state, itemId)}</span>`
    );
  }
  return autoChips;
}

function renderAutoSupplyChipsHtml(state: GameState, itemId: string, sold: number): string {
  const autoChips = getAutoSupplyChips(state, itemId);
  const milestoneTag = renderSoldMilestoneTag(sold, itemId);
  if (milestoneTag) {
    autoChips.push(milestoneTag);
  }
  return autoChips.length > 0 ? `<div class="slot-auto-chips">${autoChips.join('')}</div>` : '';
}

const lastShelfSlotInnerHtml = new WeakMap<Element, string>();

function getShelfSlotFlags(
  slot: GameState['shelf'][number],
  index: number,
  uiState: UiState,
  now: number
): {
  isEmpty: boolean;
  isZeroStock: boolean;
  isSoldFlash: boolean;
} {
  const item = slot.id ? getItem(slot.id) : null;
  const isEmpty = !item;
  const isZeroStock = Boolean(item && slot.q <= 0);
  const isSoldFlash = now < (uiState.soldFlashUntil[index] ?? 0);
  return { isEmpty, isZeroStock, isSoldFlash };
}

function renderShelfSlotInnerHtml(
  state: GameState,
  slot: GameState['shelf'][number],
  index: number,
  canEditShelf: boolean
): string {
  const item = slot.id ? getItem(slot.id) : null;
  const currentPrice = item ? getCurrentPrice(state, item.id) : 0;
  const priceArrow = item ? renderSellPriceArrow(currentPrice, item.sellPrice) : '';
  const isZeroStock = Boolean(item && slot.q <= 0);
  const sold = item ? getSoldCount(state, item.id) : 0;
  const autoChipsHtml = item ? renderAutoSupplyChipsHtml(state, item.id, sold) : '';
  const pickAriaLabel = item ? `${item.name}を変更` : '商品をセット';

  return `
        <button type="button" class="lock-shelf slot-pick" data-action="open-pick" data-slot="${index}" aria-label="${escapeHtml(pickAriaLabel)}"${canEditShelf ? '' : ' disabled'}>
          <span class="slot-pick-main">${item ? `${renderItemLabel(item.id)}<span class="card-title-qty ${slot.q > 0 ? 'qty-accent' : 'qty-zero'}">×${slot.q}</span>` : `<span class="slot-pick-placeholder">${renderIcon('plus')} 商品をセット</span>`}</span>
          <span class="slot-pick-action">${renderIcon('caret-down')}</span>
        </button>
        ${
          item
            ? `<button type="button" class="btn-icon btn-menu-more" data-action="open-shelf-menu" data-slot="${index}" aria-label="棚 #${index + 1} のメニュー">${renderIcon('dots-three-vertical')}</button>`
            : ''
        }
        ${
          item
            ? `<div class="slot-meta">
                <div class="slot-stats">
                  ${renderGenreBadge(item.genre)}
                  <span><span class="price-val">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>
                  ${isZeroStock ? '<span class="status-chip is-sold-out">在庫切れ</span>' : ''}
                  ${renderSoldProgress(sold, item.id, { includeMilestone: false })}
                </div>
                ${autoChipsHtml}
              </div>`
            : ''
        }
      `;
}

export function renderShelfSlotsHtml(
  state: GameState,
  uiState: UiState,
  canEditShelf = true
): string {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;

  return state.shelf
    .map((slot, index) => {
      const { isEmpty, isZeroStock, isSoldFlash } = getShelfSlotFlags(slot, index, uiState, now);

      const cardClasses = [
        'slot-card',
        isEmpty ? 'is-empty' : isZeroStock ? 'is-zero-stock' : '',
        isSoldFlash ? 'is-sold-flash' : '',
      ]
        .filter(Boolean)
        .join(' ');

      return `<div class="${cardClasses}" data-slot-index="${index}">${renderShelfSlotInnerHtml(state, slot, index, canEditShelf)}</div>`;
    })
    .join('');
}

export function syncShelfSlotsDom(
  shelfBody: HTMLElement,
  state: GameState,
  uiState: UiState,
  canEditShelf = false
): boolean {
  const children = shelfBody.children
    ? Array.from(shelfBody.children)
    : Array.from(shelfBody.querySelectorAll(':scope > .slot-card'));
  const cards = children.filter((el) => el.classList.contains('slot-card'));

  if (cards.length !== state.shelf.length) return false;
  for (let index = 0; index < state.shelf.length; index += 1) {
    if (cards[index].getAttribute('data-slot-index') !== String(index)) {
      return false;
    }
  }

  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  for (let index = 0; index < state.shelf.length; index += 1) {
    const card = cards[index];
    const slot = state.shelf[index];
    const { isEmpty, isZeroStock, isSoldFlash } = getShelfSlotFlags(slot, index, uiState, now);

    card.classList.toggle('is-empty', isEmpty);
    card.classList.toggle('is-zero-stock', isZeroStock);
    card.classList.toggle('is-sold-flash', isSoldFlash);

    const nextInnerHtml = renderShelfSlotInnerHtml(state, slot, index, canEditShelf);
    if (lastShelfSlotInnerHtml.get(card) !== nextInnerHtml) {
      card.innerHTML = nextInnerHtml;
      lastShelfSlotInnerHtml.set(card, nextInnerHtml);
    }
  }

  return true;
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
  const hasSynergy = !isBoom && state.daySoldGenres.length >= 2;
  const bustleToneClass = isBoom
    ? 'is-boom'
    : bustle >= 70
      ? 'is-high'
      : bustle >= 30
        ? 'is-warm'
        : 'is-normal';

  const badgeHtml = isBoom
    ? `<span class="bustle-boom-badge">🔥 ブーム中</span>`
    : hasSynergy
      ? '<span class="bustle-synergy-badge">✨ 複数ジャンル相乗中</span>'
      : '';

  const hintText = isBoom
    ? `ブーム到来中！期間中は賑わい100%が持続し、来客や購入意欲が最大になります。終了後は${BUSTLE_CONFIG.bustlePostBoomValue}%まで落ち着きます。`
    : '商品を売るほど賑わいが積み上がり、100%に達するとブームが到来します。複数ジャンルが売れるとさらに伸びやすくなります。';

  const bustlePanelHtml = `<div class="bustle-panel">
    <div class="bustle-head">
      <span class="demand-subhead">店の賑わい</span>
      ${badgeHtml}
    </div>
    <div class="bustle-gauge ${bustleToneClass}">
      <progress class="bustle-progress" max="${BUSTLE_CONFIG.bustleMax}" value="${bustle}" aria-label="${escapeHtml(isBoom ? `ブーム中 100%` : `${bustle}%`)}"></progress>
    </div>
    <small class="hint">${escapeHtml(hintText)}</small>
  </div>`;

  const rowsHtml = GENRES.map((genre) => {
    const turnover = getNewsDemandMultiplier(state, genre.id);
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
        ${renderGenreBadge(genre.id)}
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
      const escapedId = escapeHtml(itemId);
      return `<div class="salvage-dock-row">
        <div>
          ${renderItemLabel(itemId, { small: true })}
          <span class="qty-accent">×${qty}</span>
        </div>
        <div class="row-actions">
          <button type="button" class="btn-sm btn-pri lock-run" data-action="claim-dock-item" data-id="${escapedId}" data-qty="${qty}"${isRunning ? ' disabled' : ''}>回収</button>
          <button type="button" class="btn-sm btn-danger lock-run" data-action="discard-dock-item" data-id="${escapedId}" data-qty="${qty}"${isRunning ? ' disabled' : ''}>破棄</button>
        </div>
      </div>`;
    })
    .join('');

  return `<div class="overflow-dock-bar card-item info-banner is-warn">
    <div class="overflow-dock-summary">
      <span>📦 一時保管ドック（${entries.length}種 / ${formatNumber(totalQty)}個）</span>
      <span class="overflow-dock-status">未回収あり</span>
    </div>
    <div class="overflow-dock-body">
      <small class="hint overflow-dock-hint">倉庫満杯時の受取品を一時保管中（未回収の間は新規商品の仕入れがロックされます）</small>
      <div class="row-actions overflow-dock-actions">
        <button type="button" class="btn-sm btn-pri lock-run" data-action="claim-all-dock"${isRunning ? ' disabled' : ''}>倉庫へ一括回収</button>
        <button type="button" class="btn-sm btn-danger lock-run" data-action="discard-all-dock"${isRunning ? ' disabled' : ''}>すべて破棄</button>
      </div>
      <div class="overflow-dock-list">${rowsHtml}</div>
    </div>
  </div>`;
}

function formatMedBuffChip(state: GameState): string {
  const buff = state.dayMedBuff;
  if (!buff) return '';
  const maxSuffix = isDayMedBuffMaxed(state) ? ' MAX' : '';
  return `<span class="status-chip is-accent" title="${escapeHtml(`当日薬品バフ（成功率 +${buff.successBonus}%）`)}">🧪 成功率+${buff.successBonus}%${maxSuffix}</span>`;
}

interface WarehouseItemEntry {
  readonly item: ItemDef;
  readonly qty: number;
}

function getChargeEnSortRank(effect: Extract<NonNullable<ItemDef['useEffect']>, { kind: 'charge_en' }>): number {
  if (effect.fullEn && effect.nextDayMaxEnBonus) return 3;
  if (effect.fullEn) return 2;
  if (effect.nextDayMaxEnBonus) return 1;
  return 0;
}

function formatChargeEnShortEffect(
  effect: Extract<NonNullable<ItemDef['useEffect']>, { kind: 'charge_en' }>
): string {
  if (effect.fullEn && effect.nextDayMaxEnBonus) {
    return `全回復+翌${effect.nextDayMaxEnBonus}`;
  }
  if (effect.fullEn) {
    return '全回復';
  }
  if (effect.nextDayMaxEnBonus) {
    return `+${effect.enAmount ?? 0}+翌${effect.nextDayMaxEnBonus}`;
  }
  return `+${effect.enAmount ?? 0}`;
}

function renderWarehouseQuickUseHtml(
  state: GameState,
  entries: readonly WarehouseItemEntry[],
  isRunning: boolean
): string {
  const quickEntries = entries.filter(
    ({ item, qty }) =>
      qty > 0 &&
      (item.useEffect?.kind === 'tune_success' || item.useEffect?.kind === 'charge_en')
  );
  if (quickEntries.length === 0) return '';

  const sorted = [...quickEntries].sort((a, b) => {
    const ae = a.item.useEffect!;
    const be = b.item.useEffect!;
    if (ae.kind !== be.kind) {
      return ae.kind === 'tune_success' ? -1 : 1;
    }
    if (ae.kind === 'tune_success' && be.kind === 'tune_success') {
      return ae.successBonus - be.successBonus;
    }
    if (ae.kind === 'charge_en' && be.kind === 'charge_en') {
      const rankDiff = getChargeEnSortRank(ae) - getChargeEnSortRank(be);
      if (rankDiff !== 0) return rankDiff;
      const amountDiff = (ae.enAmount ?? 0) - (be.enAmount ?? 0);
      if (amountDiff !== 0) return amountDiff;
      return (ae.nextDayMaxEnBonus ?? 0) - (be.nextDayMaxEnBonus ?? 0);
    }
    return 0;
  });

  const buttonsHtml = sorted
    .map(({ item, qty }) => {
      const effect = item.useEffect;
      if (!effect || (effect.kind !== 'tune_success' && effect.kind !== 'charge_en')) {
        return '';
      }
      const kind = effect.kind;
      const meta = getUseActionButtonMeta(state, item, kind, 'compact');
      const disabled = isRunning || meta.disabledReason !== null;
      const titleText = meta.disabledReason ?? `${item.name}: ${meta.label}`;
      const escapedId = escapeHtml(item.id);
      const innerHtml =
        effect.kind === 'tune_success'
          ? `🧪 <span class="quick-use-name">${escapeHtml(item.name)}</span> <span class="quick-use-effect">+${effect.successBonus}%</span> <span class="quick-use-qty">×${qty}</span>`
          : `⚡ <span class="quick-use-name">${escapeHtml(item.name)}</span> <span class="quick-use-effect">${escapeHtml(formatChargeEnShortEffect(effect))}</span> <span class="quick-use-qty">×${qty}</span>`;
      return `<button type="button" class="btn-sm warehouse-quick-use-btn lock-run" data-action="use-item" data-id="${escapedId}" data-use-kind="${kind}" title="${escapeHtml(titleText)}"${disabled ? ' disabled' : ''}>${innerHtml}</button>`;
    })
    .join('');

  return `<div class="warehouse-quick-use" aria-label="クイック使用"><span class="warehouse-quick-use-label">クイック使用</span>${buttonsHtml}</div>`;
}

const WAREHOUSE_FILTER_OPTIONS: readonly {
  readonly id: WarehouseFilter;
  readonly label: string;
  readonly matches: (item: ItemDef) => boolean;
}[] = [
  { id: 'all', label: 'すべて', matches: () => true },
  { id: 'rebuild', label: 'リビルド', matches: (item) => Boolean(item.rebuild) },
  { id: 'usable', label: '使える', matches: (item) => getItemUseActions(item.id).length > 0 },
];

export function renderWarehouseBodyHtml(
  state: GameState,
  isRunning = false,
  uiState?: UiState
): string {
  const energyMax = getDailyEnergyMax(state);
  const used = getStorageUsed(state);
  const cap = getStorageCapacity(state);
  const warehouseIds = getWarehouseItemIds(state);

  const warehouseEntries: WarehouseItemEntry[] = [];
  for (const itemId of warehouseIds) {
    const item = getItem(itemId);
    if (!item || !hasStorageSlot(state, item.id)) continue;
    warehouseEntries.push({
      item,
      qty: getInventoryCount(state, item.id),
    });
  }

  const quickUseHtml = renderWarehouseQuickUseHtml(state, warehouseEntries, isRunning);
  const scannerToggleHtml = renderScannerSegmentToggle(state, 'warehouse-scanner-toggle');
  const droneProtectToggleHtml = renderDroneProtectButton(
    state,
    'warehouse-drone-protect-bar'
  );

  const statusBarHtml = `<div class="warehouse-status-bar">
    <div class="warehouse-status-chips">
      <span class="status-chip">枠 ${used}/${cap}</span>
      ${formatMedBuffChip(state)}
    </div>
    <button type="button" class="btn-sm btn-pri" data-action="open-workshop-modal" title="工房レベル・自動成長ボーナスを確認">工房Lv ${state.workshopLevel}</button>
  </div>`;

  const activeFilter: WarehouseFilter = uiState?.warehouseFilter ?? 'all';
  const filterBarHtml =
    warehouseEntries.length > 0
      ? renderFilterBar({
          className: 'warehouse-filter-bar',
          role: 'group',
          ariaLabel: '倉庫フィルタ',
          items: WAREHOUSE_FILTER_OPTIONS.map((opt) => {
            const count = warehouseEntries.filter(({ item }) => opt.matches(item)).length;
            const active = activeFilter === opt.id;
            return {
              label: `${opt.label}（${count}）`,
              active,
              ariaPressed: active,
              attrs: { 'data-action': 'set-warehouse-filter', 'data-filter': opt.id },
            };
          }),
        })
      : '';

  let invBody =
    statusBarHtml +
    renderGauge(state.en, energyMax, '#4de2c5', `工房エネルギー ${state.en} / ${energyMax}`) +
    quickUseHtml +
    scannerToggleHtml +
    droneProtectToggleHtml +
    `<div class="warehouse-toolbar">
      <small class="hint">1枠1種類・在庫0で自動消滅（自動補充ONは枠を維持）。棚に出した商品は倉庫枠を使いません。</small>
      <button type="button" class="btn-sm warehouse-sort-btn" data-action="sort-warehouse"${warehouseIds.length < 2 ? ' disabled' : ''}>整頓</button>
    </div>` +
    filterBarHtml;

  const activeFilterOption =
    WAREHOUSE_FILTER_OPTIONS.find((opt) => opt.id === activeFilter) ?? WAREHOUSE_FILTER_OPTIONS[0];
  const filteredEntries = warehouseEntries.filter(({ item }) => activeFilterOption.matches(item));
  const hasEmptyShelf = state.shelf.some((slot) => !slot.id);

  for (const { item, qty } of filteredEntries) {
    const escapedId = escapeHtml(item.id);
    const stockActionLabel = hasEmptyShelf
      ? `${item.name}を陳列`
      : `${item.name}を棚と入れ替え`;
    const sold = getSoldCount(state, item.id);
    const currentPrice = getCurrentPrice(state, item.id);
    const priceArrow = renderSellPriceArrow(currentPrice, item.sellPrice);
    const warehouseChips = getAutoSupplyChips(state, item.id);
    const milestoneTag = renderSoldMilestoneTag(sold, item.id);
    if (milestoneTag) {
      warehouseChips.push(milestoneTag);
    }
    const lockChip = renderAutoShelfLockIconChip(state, item.id);
    if (lockChip) {
      warehouseChips.push(lockChip);
    }
    const autoChipsHtml =
      warehouseChips.length > 0 ? `<div class="slot-auto-chips">${warehouseChips.join('')}</div>` : '';

    const useActions = getItemUseActions(item.id);
    const useButtonsHtml =
      useActions.length > 0
        ? `<div class="use-actions row-actions">
            ${useActions
              .map((kind) => {
                const meta = getUseActionButtonMeta(state, item, kind, 'compact');
                const disabledReason = meta.disabledReason ?? (qty <= 0 ? '在庫がありません' : null);
                const disabled = isRunning || disabledReason !== null;
                return `<button type="button" class="btn-sm lock-run" data-action="use-item" data-id="${escapedId}" data-use-kind="${kind}"${disabledReason ? ` title="${escapeHtml(disabledReason)}"` : ''}${disabled ? ' disabled' : ''}>${escapeHtml(meta.label)}</button>`;
              })
              .join('')}
          </div>`
        : '';

    const rebuildHtml = renderRebuildActionBlockHtml(state, {
      item,
      qty,
      isRunning,
      action: 'rebuild',
    });

    const mutCardClass =
      item.mutationKind === 'profit' && isFinalMutationItem(item.id)
        ? ' is-mut-profit'
        : item.mutationKind === 'use'
          ? ' is-mut-use'
          : item.mutationKind === 'key'
            ? ' is-mut-key'
            : '';

    invBody += `<div class="card-item${qty <= 0 ? ' is-zero-stock' : ''}${mutCardClass}">
      <div class="card-top">
        <button type="button" class="card-title-group stock-to-shelf" data-action="stock-to-shelf" data-id="${escapedId}" aria-label="${escapeHtml(stockActionLabel)}">
          ${renderItemLabel(item.id)}
          <span class="card-title-qty ${qty > 0 ? 'qty-accent' : 'qty-zero'}">×${qty}</span>
        </button>
        <button type="button" class="btn-icon btn-menu-more" data-action="open-warehouse-menu" data-id="${escapedId}" aria-label="${escapeHtml(item.name)}のメニュー">${renderIcon('dots-three-vertical')}</button>
      </div>
      <div class="card-meta-line">
        <div class="card-meta-stats">${renderGenreBadge(item.genre)}<span><span class="price-val">${formatNumber(currentPrice)} CR</span>${priceArrow}</span>${renderSoldProgress(sold, item.id, { includeMilestone: false })}</div>
        ${autoChipsHtml}
      </div>
      ${useButtonsHtml}
      ${rebuildHtml}
    </div>`;
  }

  if (warehouseEntries.length === 0) {
    invBody += renderEmptyHint('倉庫は空です。市場タブから調達しましょう。');
  } else if (filteredEntries.length === 0) {
    invBody += renderEmptyHint('この条件に一致する商品はありません。「すべて」に戻すと確認できます。');
  }

  return invBody;
}
