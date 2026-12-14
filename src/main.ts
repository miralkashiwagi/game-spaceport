/**
 * アプリケーションのエントリポイント。
 * イベント委譲・タイマー制御・描画同期・ストレージ永続化を束ねる。
 */
import { BUSINESS_DAY_CONFIG, SCHEMA_VERSION, STORAGE_KEY, UI_CONFIG } from './config/balance.ts';
import { createDebugSession } from './debug/debugMode.ts';
import {
  DEBUG_PRESETS,
  createDebugPresetState,
  debugAddCredits,
  debugAddTp,
  debugMaxBustle,
  debugRestoreEnergy,
  prepareNextMilestone,
  type DebugPresetId,
} from './debug/presets.ts';
import {
  autoArrangeShelves,
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  changeSalvagePolicy,
  changeSalvageTarget,
  claimAllOverflowDock,
  claimOverflowDockItem,
  deliverGateRepairPart,
  discardAllOverflowDock,
  discardInventoryItem,
  discardOverflowDockItem,
  discardShelfSlot,
  dispatchSalvage,
  installTraderBeacon,
  payGateRepairCredits,
  rebuildItem,
  removeShelfSlot,
  repairGateStage,
  repayDebt,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  setShelfSlot,
  sortWarehouseInventory,
  toggleAutoProducer,
  toggleAutoShelfLock,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  toggleSalvageAutoDispatch,
  unlockShop,
  upgradeFacility,
  upgradeTpStat,
  useItem,
} from './engine/actions.ts';
import { cleanupZeroInventory } from './engine/inventory.ts';
import {
  createRuntimeState,
  hasAnyShelfStock,
  skipBusinessDay,
  startBusinessDay,
  stepBusinessTick,
} from './engine/simulation.ts';
import {
  clearState,
  createDefaultState,
  ensureInitialLogs,
  loadState,
  normalizeState,
  saveState,
} from './engine/state.ts';
import {
  collectPendingPostDayStories,
  createStoryModalPayload,
  hasSeenStory,
  markStorySeen,
} from './engine/stories.ts';
import type {
  ActionResult,
  AutoProducerId,
  DaySummary,
  DexAnalysisFilter,
  DexFilter,
  FacilityId,
  GameState,
  InfoModalPayload,
  ItemSourceFilter,
  ItemUnlockNotice,
  ItemUseKind,
  MarketVenue,
  MutationKind,
  PrepTab,
  RebuildActionResult,
  SaleEvent,
  SalvagePolicy,
  SalvageZoneId,
  ShopId,
  TpUpgradeId,
  UiState,
} from './types.ts';
import { ITEMS, getFacility, getItem, hasFinalMutation } from './data/registry.ts';
import {
  canReturnShelfSlotToStorage,
  getInventoryCount,
  getStartDayShelfWarnings,
  hasStorageSlot,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
} from './engine/selectors.ts';
import { formatClock, formatNumber } from './ui/format.ts';
import {
  createDayResultModalPayload,
  openDebugDialog,
  openDexDetailDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openGateDialog,
  openImportSaveConfirmDialog,
  openInfoDialog,
  openLogDialog,
  openPickDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openStartDayConfirmDialog,
  openStoryLogDialog,
  openSwapShelfDialog,
  openTpUpgradeDialog,
  openWarehouseMenuDialog,
} from './ui/modals.ts';
import { renderDrawer } from './ui/renderDrawer.ts';
import { renderHeaderTop, renderNewsTicker, renderPrepTabs } from './ui/renderHeader.ts';
import { enterMarketTab } from './ui/renderMarket.ts';
import { renderMain, renderMainTickFrame } from './ui/renderMain.ts';
import {
  renderOpsBox,
  updateClockDisplay,
} from './ui/renderOps.ts';
import {
  isMuted,
  playBigSaleSound,
  playDayEndSound,
  playFanfareSound,
  playMutationSound,
  playRebuildFailSound,
  playRebuildSound,
  playSaleSound,
  playSoldOutPauseSound,
  playUnlockSound,
  playUseItemSound,
  toggleMute,
} from './ui/sound.ts';

function requireElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Required DOM element "#${id}" not found`);
  }
  return el as T;
}

const dom = {
  headerTop: requireElement<HTMLElement>('header-top'),
  newsTicker: requireElement<HTMLElement>('news-ticker'),
  prepTabs: requireElement<HTMLElement>('prep-tabs'),
  appMain: requireElement<HTMLElement>('app-main'),
  opsDock: requireElement<HTMLElement>('ops-dock'),
  opsBox: requireElement<HTMLElement>('ops-box'),
  navDrawer: requireElement<HTMLDialogElement>('nav-drawer'),
  infoDialog: requireElement<HTMLDialogElement>('info-dialog'),
  pickDialog: requireElement<HTMLDialogElement>('pick-dialog'),
  fxLayer: requireElement<HTMLElement>('fx-layer'),
  toast: requireElement<HTMLElement>('toast'),
  saveFile: requireElement<HTMLInputElement>('save-file'),
};

const debugSession = createDebugSession({ isDev: import.meta.env.DEV });
let state = loadState();
const runtime = createRuntimeState();
const uiState: UiState = {
  prepTab: 'shop',
  marketVenue: 'lobby',
  lastMarketVisitDay: null,
  drawerOpen: false,
  dexFilter: 'all',
  sourceFilter: 'all',
  analysisFilter: 'all',
  resetArmed: false,
  displayCredits: state.cr,
  closedSections: {},
  lastDaySummary: null,
  soldFlashUntil: {},
  muted: isMuted(),
  debugEnabled: debugSession.enabled,
  debugMemoryOnly: debugSession.memoryOnly,
};

function persistState(): void {
  if (!debugSession.memoryOnly) {
    saveState(state);
  }
}

function activateDebugMemoryMode(): void {
  debugSession.activateMemoryOnly();
  uiState.debugMemoryOnly = debugSession.memoryOnly;
}

let tickTimer: ReturnType<typeof setInterval> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let resetTimer: ReturnType<typeof setTimeout> | null = null;
let flashClearTimer: ReturnType<typeof setTimeout> | null = null;
let creditRafId: number | null = null;
let lastTickHeaderKey = '';
let pendingImportState: GameState | null = null;
const infoDialogQueue: InfoModalPayload[] = [];

function showInfoDialog(payload: InfoModalPayload, options?: { replace?: boolean }): void {
  if (dom.infoDialog.open && !options?.replace) {
    infoDialogQueue.push(payload);
    return;
  }
  openInfoDialog(dom.infoDialog, payload);
}

function maybeShowOpeningStory(): void {
  if (state.day === 1 && state.total === 0 && !hasSeenStory(state, 'opening')) {
    markStorySeen(state, 'opening');
    persistState();
    showInfoDialog(createStoryModalPayload('opening'));
  }
}

function showUnlockNotice(notice: ItemUnlockNotice): void {
  showToast(`★ ${notice.itemName}: ${notice.lines.join(' / ')}`, 'unlock');
  if (notice.isMastered) {
    playFanfareSound();
  } else {
    playUnlockSound();
  }
}

dom.infoDialog.addEventListener('close', () => {
  delete dom.infoDialog.dataset.dexItemId;
  delete dom.infoDialog.dataset.shelfMenuSlot;
  delete dom.infoDialog.dataset.warehouseMenuItemId;
  delete dom.infoDialog.dataset.rebuildItemId;
  delete dom.infoDialog.dataset.returnMenu;
  delete dom.infoDialog.dataset.gateModal;
  delete dom.infoDialog.dataset.tpModal;
  delete dom.infoDialog.dataset.debugModal;
  pendingImportState = null;

  const prevInvKeyCount = Object.keys(state.inv).length;
  cleanupZeroInventory(state);
  if (Object.keys(state.inv).length !== prevInvKeyCount) {
    persistState();
    renderAll();
  }

  const next = infoDialogQueue.shift();
  if (next) openInfoDialog(dom.infoDialog, next);
});

dom.navDrawer.addEventListener('close', () => {
  uiState.drawerOpen = false;
  if (uiState.resetArmed) {
    uiState.resetArmed = false;
  }
  renderHeaderTop(dom.headerTop, state, uiState, runtime.running);
  lastTickHeaderKey = getTickHeaderKey();
});

// Fallback light-dismiss for browsers without <dialog closedby="any"> support (e.g. Safari)
if (!('closedBy' in HTMLDialogElement.prototype)) {
  for (const dialog of [dom.navDrawer, dom.infoDialog, dom.pickDialog]) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isInside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!isInside) {
        dialog.close();
      }
    });
  }
}

function showToast(message: string, tone: 'default' | 'unlock' = 'default'): void {
  if (!message) return;
  dom.toast.classList.toggle('is-unlock', tone === 'unlock');
  dom.toast.textContent = message;
  if (toastTimer !== null) clearTimeout(toastTimer);
  const duration = tone === 'unlock' ? UI_CONFIG.unlockToastDurationMs : UI_CONFIG.toastDurationMs;
  toastTimer = setTimeout(() => {
    dom.toast.textContent = '';
    dom.toast.classList.remove('is-unlock');
  }, duration);
}

function syncBodyClasses(): void {
  const showOps = runtime.running || uiState.prepTab === 'shop';
  document.body.classList.toggle('is-running', runtime.running);
  document.body.classList.toggle('is-paused', runtime.paused);
  document.body.classList.toggle('has-ops-dock', showOps);
  document.body.classList.toggle('is-gate-cleared', state.end);
  document.body.dataset.gateStage = String(state.gateStage);
  dom.opsDock.hidden = !showOps;
}

function scrollToTop(): void {
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function getTickHeaderKey(): string {
  return `${state.cr}|${state.debt}|${state.day}|${state.gateStage}|${runtime.running ? 1 : 0}|${uiState.drawerOpen ? 1 : 0}|${uiState.debugMemoryOnly ? 1 : 0}`;
}

function renderAll(): void {
  syncBodyClasses();
  renderHeaderTop(dom.headerTop, state, uiState, runtime.running);
  lastTickHeaderKey = getTickHeaderKey();
  renderNewsTicker(dom.newsTicker, state);
  renderPrepTabs(dom.prepTabs, state, uiState, runtime.running);
  renderMain(dom.appMain, state, runtime, uiState);
  renderOpsBox(dom.opsBox, state, runtime, uiState);
  if (dom.navDrawer.open) {
    renderDrawer(dom.navDrawer, state, uiState);
  }
  scheduleCreditsAnimation();
}

function renderTickFrame(): void {
  updateClockDisplay(state, runtime);
  const headerKey = getTickHeaderKey();
  if (headerKey !== lastTickHeaderKey) {
    lastTickHeaderKey = headerKey;
    renderHeaderTop(dom.headerTop, state, uiState, runtime.running);
  }
  renderMainTickFrame(state, uiState);
  scheduleCreditsAnimation();
}

function shouldApplySegmentToggle(btn: HTMLButtonElement, currentEnabled: boolean): boolean {
  const value = btn.dataset.value;
  if (value === 'on') return !currentEnabled;
  if (value === 'off') return currentEnabled;
  return true;
}

function syncOpenInfoDialog(): void {
  if (!dom.infoDialog.open) return;
  if (dom.infoDialog.dataset.gateModal === '1') {
    openGateDialog(dom.infoDialog, state, runtime.running);
  } else if (dom.infoDialog.dataset.tpModal === '1') {
    openTpUpgradeDialog(dom.infoDialog, state, runtime.running);
  } else if (dom.infoDialog.dataset.debugModal === '1') {
    openDebugDialog(dom.infoDialog, state, debugSession.memoryOnly);
  } else if (dom.infoDialog.dataset.rebuildItemId) {
    openRebuildDialog(
      dom.infoDialog,
      state,
      dom.infoDialog.dataset.rebuildItemId,
      runtime.running,
      dom.infoDialog.dataset.returnMenu
    );
  } else if (dom.infoDialog.dataset.dexItemId) {
    openDexDetailDialog(
      dom.infoDialog,
      state,
      dom.infoDialog.dataset.dexItemId,
      runtime.running,
      dom.infoDialog.dataset.returnMenu
    );
  } else if (dom.infoDialog.dataset.shelfMenuSlot !== undefined) {
    const slotIndex = Number(dom.infoDialog.dataset.shelfMenuSlot);
    if (Number.isInteger(slotIndex) && state.shelf[slotIndex]?.id) {
      openShelfMenuDialog(dom.infoDialog, state, slotIndex, runtime.running, runtime.paused);
    } else {
      dom.infoDialog.close();
    }
  } else if (dom.infoDialog.dataset.warehouseMenuItemId) {
    const itemId = dom.infoDialog.dataset.warehouseMenuItemId;
    if (hasStorageSlot(state, itemId)) {
      openWarehouseMenuDialog(dom.infoDialog, state, itemId, runtime.running, runtime.paused);
    } else {
      dom.infoDialog.close();
    }
  }
}

function refreshOpenAutoDialog(itemId: string): void {
  if (!dom.infoDialog.open) return;
  if (
    dom.infoDialog.dataset.dexItemId === itemId ||
    dom.infoDialog.dataset.shelfMenuSlot !== undefined ||
    dom.infoDialog.dataset.warehouseMenuItemId === itemId
  ) {
    syncOpenInfoDialog();
  }
}

function prefersReducedMotion(): boolean {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function getDominantMutationKind(kinds?: readonly MutationKind[]): MutationKind {
  if (kinds?.includes('key')) return 'key';
  if (kinds?.includes('use')) return 'use';
  return 'profit';
}

function applyTransientFlashClass(el: HTMLElement | null | undefined, className: string, ms = 780): void {
  if (!el) return;
  el.classList.remove('fx-flash-profit', 'fx-flash-use', 'fx-flash-key');
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => {
    el.classList.remove(className);
  }, ms);
}

function triggerMutationFlash(kind: MutationKind, itemId: string, slotIndex?: number): void {
  if (prefersReducedMotion()) return;
  const flashClass = `fx-flash-${kind}`;

  if (dom.infoDialog.open) {
    applyTransientFlashClass(dom.infoDialog.querySelector<HTMLElement>('.dialog-inner'), flashClass, 850);
  }
  if (slotIndex !== undefined) {
    applyTransientFlashClass(
      document.querySelector<HTMLElement>(`.slot-card[data-slot-index="${slotIndex}"]`),
      flashClass
    );
  } else {
    const warehouseTrigger = Array.from(
      document.querySelectorAll<HTMLElement>('#warehouse-body [data-action="rebuild"]')
    ).find((el) => el.dataset.id === itemId);
    applyTransientFlashClass(warehouseTrigger?.closest<HTMLElement>('.card-item'), flashClass);
  }

  const burst = document.createElement('div');
  burst.className = `fx-mutation-burst is-${kind}`;
  dom.fxLayer.appendChild(burst);
  let removed = false;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    burst.remove();
  };
  burst.addEventListener('animationend', cleanup, { once: true });
  setTimeout(cleanup, 750);
}

function spawnGateCelebrationFx(isEnding: boolean): void {
  if (prefersReducedMotion()) return;
  const ring = document.createElement('div');
  ring.className = isEnding ? 'fx-gate-celebrate is-ending' : 'fx-gate-celebrate';
  dom.fxLayer.appendChild(ring);
  let removed = false;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    ring.remove();
  };
  ring.addEventListener('animationend', cleanup, { once: true });
  setTimeout(cleanup, 1100);
}

function handleRebuildAction(
  itemId: string,
  count: number | 'all',
  options?: { syncModal?: boolean; slotIndex?: number }
): void {
  const res: RebuildActionResult = rebuildItem(state, itemId, count, runtime.running);
  handleActionResult(res);
  if (!res.ok) return;

  if (options?.syncModal) {
    syncOpenInfoDialog();
  }

  const mutCount = res.mutationCount ?? 0;
  const normCount = res.normalCount ?? 0;
  const failCount = res.failCount ?? 0;

  if (mutCount > 0) {
    const kind = getDominantMutationKind(res.mutationKinds);
    if (hasFinalMutation(itemId)) {
      playMutationSound(kind);
      triggerMutationFlash(kind, itemId, options?.slotIndex);
    } else {
      playRebuildSound();
    }
  } else if (normCount === 0 && failCount > 0) {
    playRebuildFailSound();
  } else {
    playRebuildSound();
  }
}

function handleStockItemToShelf(itemId: string): void {
  const canEditShelf = !runtime.running || runtime.paused;
  if (!canEditShelf) {
    showToast('営業を停止または一時停止すると陳列できます');
    return;
  }
  const slotIndex = state.shelf.findIndex((slot) => !slot.id);
  if (slotIndex >= 0) {
    const res = setShelfSlot(state, slotIndex, itemId, canEditShelf);
    if (res.ok && runtime.soldOutPaused && hasAnyShelfStock(state)) {
      runtime.soldOutPaused = false;
    }
    handleActionResult(res);
  } else {
    openSwapShelfDialog(dom.pickDialog, state, itemId);
  }
}

function handleActionResult(
  result: ActionResult | null | undefined,
  options?: { replaceModal?: boolean }
): void {
  if (result && !result.ok) {
    showToast(result.toast || '実行できません。必要条件・所持数・資金・倉庫の空きを確認してください');
  } else if (result?.toast) {
    showToast(result.toast);
  }
  if (result?.ok) {
    persistState();
    renderAll();
  }
  if (result?.modal) {
    playFanfareSound();
    showInfoDialog(result.modal, { replace: options?.replaceModal });
  }
}

function stopTickTimer(): void {
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function markSaleFlash(sales: readonly SaleEvent[] | undefined): void {
  if (!sales || sales.length === 0) return;
  const hasBigSale = sales.some((sale) => Boolean(sale.isBulk || sale.isHighValue));
  if (hasBigSale) {
    playBigSaleSound();
  } else {
    playSaleSound();
  }
  const until = performance.now() + 260;
  for (const sale of sales) {
    uiState.soldFlashUntil[sale.slotIndex] = until;
  }
  if (flashClearTimer !== null) clearTimeout(flashClearTimer);
  flashClearTimer = setTimeout(() => {
    const now = performance.now();
    let anyActive = false;
    for (const [key, exp] of Object.entries(uiState.soldFlashUntil)) {
      if (now >= exp) {
        delete uiState.soldFlashUntil[Number(key)];
      } else {
        anyActive = true;
      }
    }
    if (!anyActive) {
      for (const el of document.querySelectorAll('.slot-card.is-sold-flash')) {
        el.classList.remove('is-sold-flash');
      }
    }
  }, 280);
}

function spawnSaleFeedback(sales: readonly SaleEvent[] | undefined): void {
  if (!sales || sales.length === 0) return;
  if (prefersReducedMotion()) return;

  for (const sale of sales) {
    const card = document.querySelector<HTMLElement>(`.slot-card[data-slot-index="${sale.slotIndex}"]`);
    if (!card) continue;
    const rect = card.getBoundingClientRect();
    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      rect.bottom < 0 ||
      rect.top > window.innerHeight ||
      rect.right < 0 ||
      rect.left > window.innerWidth
    ) {
      continue;
    }

    const isHighlight = Boolean(sale.isBulk || sale.isHighValue);
    const floater = document.createElement('span');
    floater.className = isHighlight
      ? `sale-float fx-float-sale mono${sale.isHighValue ? ' is-high-value' : ''}${sale.isBulk ? ' is-bulk' : ''}`
      : 'sale-float mono';
    floater.textContent = isHighlight
      ? `+${formatNumber(sale.revenue)} CR!`
      : `+${formatNumber(sale.revenue)} CR`;
    const x = Math.min(window.innerWidth - 56, Math.max(56, rect.left + rect.width * 0.65));
    const y = Math.max(8, rect.top + 8);
    floater.style.left = `${x}px`;
    floater.style.top = `${y}px`;
    dom.fxLayer.appendChild(floater);

    let removed = false;
    const cleanup = () => {
      if (removed) return;
      removed = true;
      floater.remove();
    };
    floater.addEventListener('animationend', cleanup, { once: true });
    setTimeout(cleanup, isHighlight ? 980 : 750);
  }
}

function showDaySummary(
  summary: DaySummary | null | undefined,
  options?: { isAutoEnd?: boolean; hasStepUnlocks?: boolean }
): void {
  if (!summary) return;
  uiState.lastDaySummary = summary;
  const summaryUnlocks = summary.unlocks ?? [];
  for (const notice of summaryUnlocks) {
    showUnlockNotice(notice);
  }
  const hasUnlocks = Boolean(options?.hasStepUnlocks) || summaryUnlocks.length > 0;
  if (!hasUnlocks) {
    playDayEndSound();
    if (options?.isAutoEnd === true && summary.endReason === 'soldOut') {
      const message =
        summary.revenue > 0
          ? `${formatClock(summary.endTick)} に全在庫が完売したため営業を自動終了しました`
          : `${formatClock(summary.endTick)} 在庫切れのため営業を自動終了しました`;
      showToast(message, 'unlock');
    }
  }
  const dayResultModal = createDayResultModalPayload(summary, state);
  showInfoDialog(dayResultModal);

  const pendingStories = collectPendingPostDayStories(state);
  if (pendingStories.length > 0) {
    persistState();
    if (dom.navDrawer.open) {
      renderDrawer(dom.navDrawer, state, uiState);
    }
    for (const beat of pendingStories) {
      showInfoDialog(createStoryModalPayload(beat.id));
    }
  }
}

function startTickTimer(): void {
  stopTickTimer();
  const intervalMs = BUSINESS_DAY_CONFIG.tickMsBySpeed[runtime.speed] ?? 42;
  tickTimer = setInterval(() => {
    const stepResult = stepBusinessTick(state, runtime);
    markSaleFlash(stepResult.sales);
    for (const notice of stepResult.unlocks ?? []) {
      showUnlockNotice(notice);
    }
    if (stepResult.boomStarted) {
      showToast(`🔥 ブーム到来！${state.boomDaysLeft}日間、店の賑わいが100%持続します`, 'unlock');
    }
    if (stepResult.pausedForSoldOut) {
      stopTickTimer();
      playSoldOutPauseSound();
      persistState();
      renderAll();
      spawnSaleFeedback(stepResult.sales);
      showToast('全棚が完売したため一時停止しました。倉庫から補充するか本日終了できます', 'unlock');
    } else if (stepResult.ended) {
      stopTickTimer();
      if (stepResult.summary) {
        uiState.lastDaySummary = stepResult.summary;
      }
      persistState();
      renderAll();
      spawnSaleFeedback(stepResult.sales);
      showDaySummary(stepResult.summary, {
        isAutoEnd: true,
        hasStepUnlocks: (stepResult.unlocks?.length ?? 0) > 0,
      });
    } else {
      renderTickFrame();
      spawnSaleFeedback(stepResult.sales);
    }
  }, intervalMs);
}

function syncResetButtonState(): void {
  if (!dom.navDrawer.open) return;
  const resetBtn = dom.navDrawer.querySelector<HTMLButtonElement>('[data-action="reset"]');
  if (!resetBtn) {
    renderDrawer(dom.navDrawer, state, uiState);
    return;
  }
  resetBtn.classList.toggle('is-armed', uiState.resetArmed);
  resetBtn.textContent = uiState.resetArmed ? '確認: 本当に初期化' : 'リセット';
}

function handleReset(): void {
  if (!uiState.resetArmed) {
    uiState.resetArmed = true;
    syncResetButtonState();
    if (resetTimer !== null) clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      if (uiState.resetArmed) {
        uiState.resetArmed = false;
        syncResetButtonState();
      }
    }, UI_CONFIG.confirmArmTimeoutMs);
    return;
  }

  if (resetTimer !== null) clearTimeout(resetTimer);
  stopTickTimer();
  if (!debugSession.memoryOnly) {
    clearState();
  }
  runtime.running = false;
  runtime.paused = false;
  runtime.soldOutPaused = false;
  runtime.tick = 0;
  uiState.resetArmed = false;
  uiState.prepTab = 'shop';
  uiState.marketVenue = 'lobby';
  uiState.lastMarketVisitDay = null;
  uiState.drawerOpen = false;
  uiState.dexFilter = 'all';
  uiState.sourceFilter = 'all';
  uiState.analysisFilter = 'all';
  uiState.closedSections = {};
  uiState.lastDaySummary = null;
  uiState.soldFlashUntil = {};
  dom.fxLayer.innerHTML = '';
  if (dom.navDrawer.open) {
    dom.navDrawer.close();
  }
  state = createDefaultState();
  ensureInitialLogs(state);
  uiState.displayCredits = state.cr;
  persistState();
  renderAll();
  showToast('セーブデータを初期化しました');
  maybeShowOpeningStory();
}

function beginStartBusinessDayFlow(): void {
  if (runtime.running) return;
  const warnings = getStartDayShelfWarnings(state);
  if (warnings.emptySlots.length > 0 || warnings.zeroStockSlots.length > 0) {
    openStartDayConfirmDialog(dom.infoDialog, warnings);
    return;
  }
  if (startBusinessDay(state, runtime)) {
    renderAll();
    scrollToTop();
    startTickTimer();
  }
}

// イベント委譲：全アクションを data-action で集約
document.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const btn = target.closest<HTMLButtonElement>('[data-action]');
  if (!btn || btn.disabled) return;

  const { action } = btn.dataset;
  const canEditShelf = !runtime.running || runtime.paused;

  switch (action) {
    case 'open-drawer': {
      uiState.drawerOpen = true;
      renderHeaderTop(dom.headerTop, state, uiState, runtime.running);
      lastTickHeaderKey = getTickHeaderKey();
      renderDrawer(dom.navDrawer, state, uiState);
      if (!dom.navDrawer.open) {
        dom.navDrawer.showModal();
      }
      break;
    }

    case 'switch-prep-tab': {
      if (runtime.running) break;
      const nextTab = btn.dataset.tab as PrepTab | undefined;
      if (
        nextTab === 'shop' ||
        nextTab === 'market' ||
        nextTab === 'salvage' ||
        nextTab === 'facility' ||
        nextTab === 'dex'
      ) {
        uiState.prepTab = nextTab;
        if (nextTab === 'market') {
          enterMarketTab(state, uiState);
        }
        renderAll();
        scrollToTop();
      }
      break;
    }

    case 'enter-venue': {
      const venue = btn.dataset.venue as MarketVenue | undefined;
      if (
        venue === 'lobby' ||
        venue === 'junk' ||
        venue === 'bio' ||
        venue === 'defense' ||
        venue === 'deepSpace' ||
        venue === 'trader'
      ) {
        uiState.marketVenue = venue;
        renderMain(dom.appMain, state, runtime, uiState);
      }
      break;
    }

    case 'buy': {
      const id = btn.dataset.id;
      if (id) {
        handleActionResult(buyItem(state, id, Number(btn.dataset.qty), runtime.running));
      }
      break;
    }

    case 'buy-wholesale': {
      const id = btn.dataset.id;
      if (id) {
        handleActionResult(buyWholesaleItem(state, id, Number(btn.dataset.qty), runtime.running));
        syncOpenInfoDialog();
      }
      break;
    }

    case 'install-trader-beacon': {
      const res = installTraderBeacon(state, runtime.running);
      handleActionResult(res);
      if (res.ok) {
        playUnlockSound();
      }
      break;
    }

    case 'unlock-shop': {
      const shopId = btn.dataset.shopId as ShopId | undefined;
      if (shopId) {
        const res = unlockShop(state, shopId, runtime.running);
        if (res.ok) {
          uiState.marketVenue = shopId;
          playUnlockSound();
        }
        handleActionResult(res);
      }
      break;
    }

    case 'bulk-auto-morning':
    case 'bulk-auto-realtime': {
      const enabled = btn.dataset.enabled === '1';
      const mode = action === 'bulk-auto-morning' ? 'morning' : 'realtime';
      let changed = false;
      const eligibleItems = ITEMS.filter((item) =>
        Boolean(state.disc[item.id]) &&
        (mode === 'morning' ? isMorningAutoUnlocked(state, item.id) : isRealtimeAutoUnlocked(state, item.id))
      );
      for (const item of eligibleItems) {
        const current = mode === 'morning' ? Boolean(state.autoMorning[item.id]) : Boolean(state.autoRealtime[item.id]);
        if (current === enabled) continue;
        const result = mode === 'morning'
          ? toggleMorningAuto(state, item.id)
          : toggleRealtimeAuto(state, item.id);
        changed = changed || result.ok;
      }
      if (changed) {
        persistState();
        renderAll();
        showToast(enabled ? '対象商品の自動補充をONにしました' : '対象商品の自動補充をOFFにしました');
      } else {
        showToast('一括変更できる対象商品がありません');
      }
      break;
    }

    case 'buy-trader': {
      const id = btn.dataset.id;
      if (id) {
        handleActionResult(buyTraderItem(state, id, Number(btn.dataset.qty), runtime.running));
      }
      break;
    }

    case 'set-salvage-policy': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      const policy = btn.dataset.policy as SalvagePolicy | undefined;
      if (zoneId && (policy === 'normal' || policy === 'deep')) {
        if (state.salvagePolicies[zoneId] !== policy) {
          handleActionResult(changeSalvagePolicy(state, zoneId, policy, runtime.running));
        }
      }
      break;
    }

    case 'set-salvage-target': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      const rawItemId = btn.dataset.itemId;
      const itemId = rawItemId ? rawItemId : null;
      if (zoneId && state.salvageTargets[zoneId] !== itemId) {
        handleActionResult(changeSalvageTarget(state, zoneId, itemId, runtime.running));
      }
      break;
    }

    case 'dispatch-salvage': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      if (zoneId) {
        handleActionResult(dispatchSalvage(state, zoneId, undefined, runtime.running));
      }
      break;
    }

    case 'toggle-salvage-auto': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      if (zoneId && shouldApplySegmentToggle(btn, Boolean(state.salvageAutoDispatch?.[zoneId]))) {
        handleActionResult(toggleSalvageAutoDispatch(state, zoneId, runtime.running));
      }
      break;
    }

    case 'claim-all-dock':
      handleActionResult(claimAllOverflowDock(state, runtime.running));
      break;

    case 'discard-all-dock':
      handleActionResult(discardAllOverflowDock(state, runtime.running));
      break;

    case 'claim-dock-item': {
      const id = btn.dataset.id;
      const rawQty = btn.dataset.qty !== undefined ? Number(btn.dataset.qty) : undefined;
      const qty = rawQty !== undefined && Number.isFinite(rawQty) ? rawQty : undefined;
      if (id) {
        handleActionResult(claimOverflowDockItem(state, id, qty, runtime.running));
      }
      break;
    }

    case 'discard-dock-item': {
      const id = btn.dataset.id;
      const rawQty = btn.dataset.qty !== undefined ? Number(btn.dataset.qty) : undefined;
      const qty = rawQty !== undefined && Number.isFinite(rawQty) ? rawQty : undefined;
      if (id) {
        handleActionResult(discardOverflowDockItem(state, id, qty, runtime.running));
      }
      break;
    }

    case 'open-gate-modal':
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      openGateDialog(dom.infoDialog, state, runtime.running);
      break;

    case 'open-tp-modal':
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      openTpUpgradeDialog(dom.infoDialog, state, runtime.running);
      break;

    case 'open-log-modal':
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      openLogDialog(dom.infoDialog, state);
      break;

    case 'open-story-log':
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      openStoryLogDialog(dom.infoDialog, state);
      break;

    case 'open-debug-modal':
      if (!debugSession.enabled) break;
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      openDebugDialog(dom.infoDialog, state, debugSession.memoryOnly);
      break;

    case 'debug-apply-preset': {
      if (!debugSession.enabled) break;
      const presetId = btn.dataset.preset as DebugPresetId | undefined;
      const meta = DEBUG_PRESETS.find((entry) => entry.id === presetId);
      if (!presetId || !meta) break;
      activateDebugMemoryMode();
      if (runtime.running) {
        stopTickTimer();
      }
      runtime.running = false;
      runtime.paused = false;
      runtime.soldOutPaused = false;
      runtime.tick = 0;
      runtime.dayItemRevenue = {};
      runtime.dayItemQty = {};
      state = createDebugPresetState(presetId);
      uiState.prepTab = 'shop';
      uiState.marketVenue = 'lobby';
      uiState.lastMarketVisitDay = null;
      uiState.displayCredits = state.cr;
      uiState.lastDaySummary = null;
      uiState.soldFlashUntil = {};
      dom.fxLayer.innerHTML = '';
      renderAll();
      syncOpenInfoDialog();
      showToast(`[DEBUG] プリセット「${meta.label}」を適用しました`);
      break;
    }

    case 'debug-prepare-milestone': {
      if (!debugSession.enabled) break;
      activateDebugMemoryMode();
      const res = prepareNextMilestone(state);
      if (res.toast) showToast(res.toast);
      renderAll();
      syncOpenInfoDialog();
      break;
    }

    case 'debug-add-cr': {
      if (!debugSession.enabled) break;
      activateDebugMemoryMode();
      const res = debugAddCredits(state, Number(btn.dataset.amount));
      if (res.toast) showToast(res.toast);
      renderAll();
      syncOpenInfoDialog();
      break;
    }

    case 'debug-add-tp': {
      if (!debugSession.enabled) break;
      activateDebugMemoryMode();
      const res = debugAddTp(state, Number(btn.dataset.amount));
      if (res.toast) showToast(res.toast);
      renderAll();
      syncOpenInfoDialog();
      break;
    }

    case 'debug-restore-en': {
      if (!debugSession.enabled) break;
      activateDebugMemoryMode();
      const res = debugRestoreEnergy(state);
      if (res.toast) showToast(res.toast);
      renderAll();
      syncOpenInfoDialog();
      break;
    }

    case 'debug-max-bustle': {
      if (!debugSession.enabled) break;
      activateDebugMemoryMode();
      const res = debugMaxBustle(state);
      if (res.toast) showToast(res.toast);
      renderAll();
      syncOpenInfoDialog();
      break;
    }

    case 'open-rebuild': {
      const id = btn.dataset.id;
      if (id) openRebuildDialog(dom.infoDialog, state, id, runtime.running, btn.dataset.returnMenu);
      break;
    }

    case 'open-dex-detail': {
      const id = btn.dataset.id;
      if (id) openDexDetailDialog(dom.infoDialog, state, id, runtime.running, btn.dataset.returnMenu);
      break;
    }

    case 'return-to-menu': {
      const returnMenu = btn.dataset.returnMenu ?? '';
      if (returnMenu.startsWith('shelf:')) {
        const slotIndex = Number(returnMenu.slice('shelf:'.length));
        if (Number.isInteger(slotIndex) && state.shelf[slotIndex]?.id) {
          openShelfMenuDialog(dom.infoDialog, state, slotIndex, runtime.running, runtime.paused);
        } else if (dom.infoDialog.open) {
          dom.infoDialog.close();
        }
      } else if (returnMenu.startsWith('warehouse:')) {
        const itemId = returnMenu.slice('warehouse:'.length);
        if (itemId && hasStorageSlot(state, itemId)) {
          openWarehouseMenuDialog(dom.infoDialog, state, itemId, runtime.running, runtime.paused);
        } else if (dom.infoDialog.open) {
          dom.infoDialog.close();
        }
      } else if (dom.infoDialog.open) {
        dom.infoDialog.close();
      }
      break;
    }

    case 'rebuild-dialog-run': {
      const id = btn.dataset.id;
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        handleRebuildAction(id, count, { syncModal: true });
      }
      break;
    }

    case 'rebuild': {
      const id = btn.dataset.id;
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        handleRebuildAction(id, count);
      }
      break;
    }

    case 'warehouse-menu-rebuild': {
      const id = btn.dataset.id;
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        handleRebuildAction(id, count, { syncModal: true });
      }
      break;
    }

    case 'shelf-rebuild': {
      const id = btn.dataset.id;
      const rawSlot = btn.dataset.slot;
      const slotIndex = rawSlot !== undefined && rawSlot !== '' ? Number(rawSlot) : Number.NaN;
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        handleRebuildAction(id, count, {
          syncModal: true,
          slotIndex: Number.isInteger(slotIndex) ? slotIndex : undefined,
        });
      }
      break;
    }

    case 'use-item': {
      const id = btn.dataset.id;
      const kind = btn.dataset.useKind as ItemUseKind | undefined;
      if (id && kind) {
        const res = useItem(state, id, kind, runtime.running);
        handleActionResult(res);
        if (res.ok) {
          playUseItemSound();
          syncOpenInfoDialog();
        }
      }
      break;
    }

    case 'upgrade-tp': {
      const id = btn.dataset.id as TpUpgradeId | undefined;
      if (id) {
        const res = upgradeTpStat(state, id, runtime.running);
        handleActionResult(res);
        if (res.ok) {
          playUnlockSound();
          syncOpenInfoDialog();
        }
      }
      break;
    }

    case 'open-shelf-menu': {
      const slotIndex = Number(btn.dataset.slot);
      if (Number.isInteger(slotIndex)) {
        openShelfMenuDialog(dom.infoDialog, state, slotIndex, runtime.running, runtime.paused);
      }
      break;
    }

    case 'open-warehouse-menu': {
      const id = btn.dataset.id;
      if (id) openWarehouseMenuDialog(dom.infoDialog, state, id, runtime.running, runtime.paused);
      break;
    }

    case 'shelf-menu-pick': {
      const slotIndex = Number(btn.dataset.slot);
      if (!canEditShelf) {
        showToast('営業を停止または一時停止すると棚を変更できます');
        break;
      }
      if (Number.isInteger(slotIndex) && state.shelf[slotIndex]) {
        if (dom.infoDialog.open) {
          dom.infoDialog.close();
        }
        openPickDialog(dom.pickDialog, state, slotIndex);
      }
      break;
    }

    case 'warehouse-menu-stock': {
      const id = btn.dataset.id;
      if (!canEditShelf) {
        showToast('営業を停止または一時停止すると陳列できます');
        break;
      }
      if (dom.infoDialog.open) {
        dom.infoDialog.close();
      }
      if (id) handleStockItemToShelf(id);
      break;
    }

    case 'confirm-discard-dialog': {
      const id = btn.dataset.id;
      if (!runtime.running && id) {
        if (getInventoryCount(state, id) <= 0) {
          if (dom.infoDialog.open) {
            dom.infoDialog.close();
          }
          const item = getItem(id);
          const res = discardInventoryItem(state, id, runtime.running);
          handleActionResult(
            res.ok && !res.toast
              ? { ...res, toast: `${item?.name ?? id} を撤去しました` }
              : res
          );
        } else {
          openDiscardInventoryConfirmDialog(dom.infoDialog, state, id, btn.dataset.returnMenu);
        }
      }
      break;
    }

    case 'auto-arrange-shelves':
      handleActionResult(autoArrangeShelves(state, runtime.running));
      break;

    case 'sort-warehouse':
      handleActionResult(sortWarehouseInventory(state));
      break;

    case 'toggle-auto-shelf-lock': {
      const id = btn.dataset.id;
      if (id && shouldApplySegmentToggle(btn, Boolean(state.autoShelfLock?.[id]))) {
        handleActionResult(toggleAutoShelfLock(state, id));
        syncOpenInfoDialog();
      }
      break;
    }

    case 'confirm-discard-item': {
      if (dom.infoDialog.open) {
        dom.infoDialog.close();
      }
      const id = btn.dataset.id;
      if (id) {
        handleActionResult(discardInventoryItem(state, id, runtime.running));
      }
      break;
    }

    case 'open-pick':
      if (canEditShelf) {
        openPickDialog(dom.pickDialog, state, Number(btn.dataset.slot));
      }
      break;

    case 'stock-to-shelf': {
      const id = btn.dataset.id;
      if (id) handleStockItemToShelf(id);
      break;
    }

    case 'swap-shelf-slot': {
      const rawSlot = btn.dataset.slot;
      const slotIndex = rawSlot !== undefined && rawSlot !== '' ? Number(rawSlot) : Number.NaN;
      const nextItemId = btn.dataset.id || null;
      if (!Number.isInteger(slotIndex) || !nextItemId) break;
      const res = setShelfSlot(state, slotIndex, nextItemId, canEditShelf);
      dom.pickDialog.close();
      if (res.ok && runtime.soldOutPaused && hasAnyShelfStock(state)) {
        runtime.soldOutPaused = false;
      }
      if (res.ok && !res.toast) {
        const item = getItem(nextItemId);
        handleActionResult({
          ...res,
          toast: `棚 #${slotIndex + 1} を「${item?.name ?? nextItemId}」に入れ替えました`,
        });
      } else {
        handleActionResult(res);
      }
      break;
    }

    case 'pick-slot-item': {
      const slotIndex = Number(btn.dataset.slot);
      const nextItemId = btn.dataset.id || null;
      if (
        nextItemId === null &&
        canEditShelf &&
        Number.isInteger(slotIndex) &&
        state.shelf[slotIndex]?.id
      ) {
        const slot = state.shelf[slotIndex];
        if (slot.q <= 0) {
          const prevId = slot.id!;
          const item = getItem(prevId);
          const res = discardShelfSlot(state, slotIndex, canEditShelf);
          dom.pickDialog.close();
          if (res.ok) {
            const baseToast = `${item?.name ?? prevId} を撤去しました`;
            handleActionResult({
              ...res,
              toast: res.toast ? `${baseToast}（${res.toast}）` : baseToast,
            });
          } else {
            handleActionResult(res);
          }
          break;
        }
        if (!canReturnShelfSlotToStorage(state, slotIndex)) {
          dom.pickDialog.close();
          openDiscardShelfConfirmDialog(dom.infoDialog, state, slotIndex);
          break;
        }
      }
      const res = setShelfSlot(state, slotIndex, nextItemId, canEditShelf);
      dom.pickDialog.close();
      if (res.ok && runtime.soldOutPaused && hasAnyShelfStock(state)) {
        runtime.soldOutPaused = false;
      }
      handleActionResult(res);
      break;
    }

    case 'remove-slot': {
      const slotIndex = Number(btn.dataset.slot);
      if (
        canEditShelf &&
        Number.isInteger(slotIndex) &&
        state.shelf[slotIndex]?.id
      ) {
        const slot = state.shelf[slotIndex];
        if (slot.q <= 0) {
          const prevId = slot.id!;
          const item = getItem(prevId);
          const res = discardShelfSlot(state, slotIndex, canEditShelf);
          if (res.ok && dom.infoDialog.open && dom.infoDialog.dataset.shelfMenuSlot !== undefined) {
            dom.infoDialog.close();
          }
          if (res.ok) {
            const baseToast = `${item?.name ?? prevId} を撤去しました`;
            handleActionResult({
              ...res,
              toast: res.toast ? `${baseToast}（${res.toast}）` : baseToast,
            });
          } else {
            handleActionResult(res);
          }
          break;
        }
        if (!canReturnShelfSlotToStorage(state, slotIndex)) {
          openDiscardShelfConfirmDialog(dom.infoDialog, state, slotIndex, btn.dataset.returnMenu);
          break;
        }
      }
      const res = removeShelfSlot(state, slotIndex, canEditShelf);
      if (res.ok && dom.infoDialog.open && dom.infoDialog.dataset.shelfMenuSlot !== undefined) {
        dom.infoDialog.close();
      }
      handleActionResult(res);
      break;
    }

    case 'confirm-discard-shelf-slot': {
      if (dom.infoDialog.open) {
        dom.infoDialog.close();
      }
      const slotIndex = Number(btn.dataset.slot);
      if (Number.isInteger(slotIndex)) {
        handleActionResult(discardShelfSlot(state, slotIndex, canEditShelf));
      }
      break;
    }

    case 'toggle-auto-morning': {
      const id = btn.dataset.id;
      if (id && shouldApplySegmentToggle(btn, Boolean(state.autoMorning[id]))) {
        handleActionResult(
          toggleMorningAuto(state, id, { deferZeroCleanup: dom.infoDialog.open })
        );
        refreshOpenAutoDialog(id);
      }
      break;
    }

    case 'toggle-auto-realtime': {
      const id = btn.dataset.id;
      if (id && shouldApplySegmentToggle(btn, Boolean(state.autoRealtime[id]))) {
        handleActionResult(
          toggleRealtimeAuto(state, id, { deferZeroCleanup: dom.infoDialog.open })
        );
        refreshOpenAutoDialog(id);
      }
      break;
    }

    case 'set-auto-morning-qty': {
      const id = btn.dataset.id;
      const qty = Number(btn.dataset.qty);
      if (id && Number.isFinite(qty)) {
        handleActionResult(setMorningAutoTargetQty(state, id, qty));
        refreshOpenAutoDialog(id);
      }
      break;
    }

    case 'set-auto-realtime-qty': {
      const id = btn.dataset.id;
      const qty = Number(btn.dataset.qty);
      if (id && Number.isFinite(qty)) {
        handleActionResult(setRealtimeAutoTargetQty(state, id, qty));
        refreshOpenAutoDialog(id);
      }
      break;
    }

    case 'set-dex-filter':
      uiState.dexFilter = (btn.dataset.filter ?? 'all') as DexFilter;
      renderMain(dom.appMain, state, runtime, uiState);
      break;

    case 'set-source-filter':
      uiState.sourceFilter = (btn.dataset.source ?? 'all') as ItemSourceFilter;
      renderMain(dom.appMain, state, runtime, uiState);
      break;

    case 'set-analysis-filter': {
      const next = btn.dataset.analysis;
      if (next === 'all' || next === 'incomplete' || next === 'complete') {
        uiState.analysisFilter = next as DexAnalysisFilter;
        renderMain(dom.appMain, state, runtime, uiState);
      }
      break;
    }

    case 'upgrade-facility': {
      const id = btn.dataset.id as FacilityId | undefined;
      if (id) {
        handleActionResult(upgradeFacility(state, id, runtime.running));
      }
      break;
    }

    case 'toggle-facility': {
      const id = btn.dataset.id as FacilityId | undefined;
      if (!id) break;
      const facility = getFacility(id);
      const currentEnabled = facility?.toggle ? !state[facility.toggle.stateKey] : true;
      if (!shouldApplySegmentToggle(btn, currentEnabled)) break;
      handleActionResult(toggleFacilitySwitch(state, id));
      if (id === 'scan') {
        syncOpenInfoDialog();
      }
      break;
    }

    case 'buy-auto-producer': {
      const id = btn.dataset.id as AutoProducerId | undefined;
      if (id) {
        const res = buyAutoProducer(state, id, runtime.running);
        handleActionResult(res);
        if (res.ok) {
          playUnlockSound();
        }
      }
      break;
    }

    case 'toggle-auto-producer': {
      const id = btn.dataset.id as AutoProducerId | undefined;
      if (id && shouldApplySegmentToggle(btn, Boolean(state.autoProducerEnabled[id]))) {
        handleActionResult(toggleAutoProducer(state, id));
      }
      break;
    }

    case 'repay-debt': {
      const res = repayDebt(state, btn.dataset.all === '1', runtime.running);
      handleActionResult(res, { replaceModal: Boolean(res.modal) });
      if (res.ok && res.modal) {
        spawnGateCelebrationFx(false);
      } else if (res.ok) {
        syncOpenInfoDialog();
      }
      break;
    }

    case 'pay-gate-credits': {
      const res = payGateRepairCredits(state, btn.dataset.all !== '0', runtime.running);
      handleActionResult(res);
      if (res.ok) {
        syncOpenInfoDialog();
      }
      break;
    }

    case 'deliver-gate-part': {
      const rawPartIndex = btn.dataset.partIndex;
      const partIndex =
        rawPartIndex !== undefined && rawPartIndex !== '' ? Number(rawPartIndex) : Number.NaN;
      const res = deliverGateRepairPart(state, partIndex, runtime.running);
      handleActionResult(res);
      if (res.ok) {
        syncOpenInfoDialog();
      }
      break;
    }

    case 'repair-gate': {
      const res = repairGateStage(state, runtime.running);
      handleActionResult(res, { replaceModal: Boolean(res.modal) });
      if (res.ok) {
        spawnGateCelebrationFx(state.end);
      }
      break;
    }

    case 'start-day':
      beginStartBusinessDayFlow();
      break;

    case 'confirm-start-day':
      if (dom.infoDialog.open) {
        dom.infoDialog.close();
      }
      if (startBusinessDay(state, runtime)) {
        renderAll();
        scrollToTop();
        startTickTimer();
      }
      break;

    case 'toggle-pause':
      if (!runtime.running) break;
      if (runtime.paused) {
        if (!hasAnyShelfStock(state)) {
          showToast('棚に在庫がありません。倉庫から補充するか「本日終了」を押してください');
          break;
        }
        runtime.paused = false;
        runtime.soldOutPaused = false;
        syncBodyClasses();
        startTickTimer();
      } else {
        runtime.paused = true;
        syncBodyClasses();
        stopTickTimer();
      }
      renderOpsBox(dom.opsBox, state, runtime, uiState);
      renderMain(dom.appMain, state, runtime, uiState);
      break;

    case 'set-speed': {
      const parsed = Number(btn.dataset.speed);
      runtime.speed = parsed === 2 ? 2 : 1;
      if (runtime.running && !runtime.paused) {
        startTickTimer();
      }
      renderOpsBox(dom.opsBox, state, runtime, uiState);
      break;
    }

    case 'skip-day': {
      if (!runtime.running) break;
      stopTickTimer();
      const summary = skipBusinessDay(state, runtime);
      if (summary) {
        uiState.lastDaySummary = summary;
      }
      persistState();
      renderAll();
      showDaySummary(summary, { isAutoEnd: false });
      break;
    }

    case 'toggle-mute': {
      if (!shouldApplySegmentToggle(btn, !uiState.muted)) break;
      uiState.muted = toggleMute();
      if (dom.navDrawer.open) {
        renderDrawer(dom.navDrawer, state, uiState);
      }
      break;
    }

    case 'export-save': {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) { showToast('保存データが見つかりません'); break; }
      const blob = new Blob([raw], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'starport-rebuilder-day-' + state.day + '.json';
      link.click();
      URL.revokeObjectURL(url);
      showToast('セーブデータを書き出しました');
      break;
    }

    case 'import-save':
      dom.saveFile.click();
      break;

    case 'confirm-import-save': {
      const imported = pendingImportState;
      pendingImportState = null;
      if (dom.infoDialog.open) {
        dom.infoDialog.close();
      }
      if (!imported) break;
      stopTickTimer();
      runtime.running = false;
      runtime.paused = false;
      runtime.soldOutPaused = false;
      runtime.tick = 0;
      state = imported;
      ensureInitialLogs(state);
      uiState.prepTab = 'shop';
      uiState.marketVenue = 'lobby';
      uiState.lastMarketVisitDay = null;
      uiState.drawerOpen = false;
      uiState.displayCredits = state.cr;
      uiState.lastDaySummary = null;
      uiState.soldFlashUntil = {};
      dom.fxLayer.innerHTML = '';
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      persistState();
      renderAll();
      showToast('セーブデータを読み込みました');
      break;
    }

    case 'reset':
      handleReset();
      break;

    default:
      break;
  }
});

dom.infoDialog.addEventListener('input', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const mode = target.dataset.autoQtyInput;
  const id = target.dataset.id;
  if ((mode !== 'morning' && mode !== 'realtime') || !id) return;
  if (target.value.trim() === '') return;
  const val = Number(target.value);
  if (!Number.isFinite(val)) return;
  const res =
    mode === 'morning'
      ? setMorningAutoTargetQty(state, id, val)
      : setRealtimeAutoTargetQty(state, id, val);
  if (res.ok) {
    persistState();
    if (runtime.running) {
      renderMainTickFrame(state, uiState);
    } else {
      renderMain(dom.appMain, state, runtime, uiState);
    }
  }
});

dom.infoDialog.addEventListener('change', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  const mode = target.dataset.autoQtyInput;
  const id = target.dataset.id;
  if ((mode !== 'morning' && mode !== 'realtime') || !id) return;
  const val = Number(target.value);
  if (target.value.trim() !== '' && Number.isFinite(val)) {
    const res =
      mode === 'morning'
        ? setMorningAutoTargetQty(state, id, val)
        : setRealtimeAutoTargetQty(state, id, val);
    if (res.ok) {
      persistState();
      renderAll();
    }
  }
  refreshOpenAutoDialog(id);
});

dom.infoDialog.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.dataset.autoQtyInput) return;
  event.preventDefault();
  target.dispatchEvent(new Event('change', { bubbles: true }));
});

dom.saveFile.addEventListener('change', async () => {
  const file = dom.saveFile.files?.[0];
  dom.saveFile.value = '';
  if (!file) return;
  try {
    const parsed: unknown = JSON.parse(await file.text());
    if (!parsed || typeof parsed !== 'object' ||
        (parsed as Record<string, unknown>).version !== SCHEMA_VERSION) {
      showToast('スキーマv' + SCHEMA_VERSION + 'のセーブデータを選択してください');
      return;
    }
    const imported = normalizeState(parsed);
    pendingImportState = imported;
    openImportSaveConfirmDialog(dom.infoDialog, file.name, imported);
  } catch {
    showToast('JSONを読み込めません。ファイル形式を確認してください');
  }
});

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (target instanceof HTMLElement &&
      (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (dom.navDrawer.open || dom.infoDialog.open || dom.pickDialog.open) return;

  if (event.code === 'Space') {
    event.preventDefault();
    if (!runtime.running) {
      beginStartBusinessDayFlow();
    } else if (runtime.paused) {
      if (hasAnyShelfStock(state)) {
        runtime.paused = false;
        runtime.soldOutPaused = false;
        syncBodyClasses();
        startTickTimer();
        renderOpsBox(dom.opsBox, state, runtime, uiState);
        renderMain(dom.appMain, state, runtime, uiState);
      } else {
        showToast('棚に在庫がありません。倉庫から補充するか「本日終了」を押してください');
      }
    } else {
      runtime.speed = runtime.speed === 1 ? 2 : 1;
      startTickTimer();
      renderOpsBox(dom.opsBox, state, runtime, uiState);
    }
    return;
  }

  if (!runtime.running && /^[1-5]$/.test(event.key)) {
    const shortcut = document.querySelector<HTMLButtonElement>('[data-shortcut-tab="' + event.key + '"]');
    if (shortcut && !shortcut.disabled) {
      event.preventDefault();
      shortcut.click();
    }
  }
});

// <details> の開閉状態を保持（toggleはバブリングしないためcaptureで取得）
document.addEventListener(
  'toggle',
  (event) => {
    const el = event.target;
    if (!(el instanceof HTMLDetailsElement)) return;
    const secKey = el.dataset.sec;
    if (!secKey) return;
    uiState.closedSections[secKey] = !el.open;
  },
  true
);

function toggleNewsTicker(): void {
  const expanded = dom.newsTicker.classList.toggle('is-expanded');
  dom.newsTicker.setAttribute('aria-expanded', String(expanded));
  dom.newsTicker.setAttribute('aria-label', expanded ? 'ニュース全文を表示中。閉じるにはクリックまたはEnterキー' : 'ニュース全文を表示');
}

dom.newsTicker.addEventListener('click', toggleNewsTicker);
dom.newsTicker.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  toggleNewsTicker();
});

function scheduleCreditsAnimation(): void {
  if (creditRafId !== null) return;
  if (Math.abs(state.cr - uiState.displayCredits) < 1) {
    uiState.displayCredits = state.cr;
    const el = document.getElementById('credits-val');
    if (el) {
      const nextText = formatNumber(uiState.displayCredits);
      if (el.textContent !== nextText) {
        el.textContent = nextText;
      }
    }
    return;
  }
  creditRafId = requestAnimationFrame(animateCredits);
}

// クレジット数値の滑らかなカウントアップアニメーション
function animateCredits(): void {
  creditRafId = null;
  const el = document.getElementById('credits-val');
  if (!el) return;

  const diff = state.cr - uiState.displayCredits;
  if (Math.abs(diff) < 1) {
    uiState.displayCredits = state.cr;
  } else {
    uiState.displayCredits += diff * 0.2;
    creditRafId = requestAnimationFrame(animateCredits);
  }
  const nextText = formatNumber(uiState.displayCredits);
  if (el.textContent !== nextText) {
    el.textContent = nextText;
  }
}

renderAll();
maybeShowOpeningStory();
