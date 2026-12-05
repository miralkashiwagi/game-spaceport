/**
 * アプリケーションのエントリポイント。
 * イベント委譲・タイマー制御・描画同期・ストレージ永続化を束ねる。
 */
import { BUSINESS_DAY_CONFIG, SALVAGE_CONFIG, SCHEMA_VERSION, STORAGE_KEY, UI_CONFIG } from './config/balance.ts';
import {
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  claimSalvageDockItem,
  clearZeroStockShelfSlots,
  dispatchSalvage,
  discardInventoryItem,
  discardShelfSlot,
  discardZeroStockItems,
  promoteRank,
  purchaseInterstellarRoute,
  rebuildItem,
  removeShelfSlot,
  repayDebt,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  setShelfSlot,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  upgradeFacility,
} from './engine/actions.ts';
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
  DaySummary,
  DexAnalysisFilter,
  DexFilter,
  FacilityId,
  GameState,
  InfoModalPayload,
  ItemSourceFilter,
  ItemUnlockNotice,
  MarketVenue,
  PrepTab,
  SaleEvent,
  SalvageZoneId,
  UiState,
} from './types.ts';
import { ITEMS, getFacility, getItem } from './data/registry.ts';
import {
  canReturnShelfSlotToStorage,
  getInventoryCount,
  getStartDayShelfWarnings,
  isMorningAutoUnlocked,
  isRealtimeAutoUnlocked,
} from './engine/selectors.ts';
import { formatClock, formatNumber } from './ui/format.ts';
import {
  createDayResultModalPayload,
  openDexDetailDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openImportSaveConfirmDialog,
  openInfoDialog,
  openLogDialog,
  openPickDialog,
  openRankDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openStartDayConfirmDialog,
  openStoryLogDialog,
  openSwapShelfDialog,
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
  playDayEndSound,
  playFanfareSound,
  playMutationSound,
  playRebuildSound,
  playSaleSound,
  playSoldOutPauseSound,
  playUnlockSound,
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
};

let tickTimer: ReturnType<typeof setInterval> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let resetTimer: ReturnType<typeof setTimeout> | null = null;
let flashClearTimer: ReturnType<typeof setTimeout> | null = null;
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
    saveState(state);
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
  pendingImportState = null;
  const next = infoDialogQueue.shift();
  if (next) openInfoDialog(dom.infoDialog, next);
});

dom.navDrawer.addEventListener('close', () => {
  uiState.drawerOpen = false;
  if (uiState.resetArmed) {
    uiState.resetArmed = false;
  }
  renderHeaderTop(dom.headerTop, state, uiState);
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
  dom.opsDock.hidden = !showOps;
}

function scrollToTop(): void {
  if (typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
}

function renderAll(): void {
  syncBodyClasses();
  renderHeaderTop(dom.headerTop, state, uiState);
  renderNewsTicker(dom.newsTicker, state);
  renderPrepTabs(dom.prepTabs, state, uiState, runtime.running);
  renderMain(dom.appMain, state, runtime, uiState);
  renderOpsBox(dom.opsBox, state, runtime, uiState);
  if (dom.navDrawer.open) {
    renderDrawer(dom.navDrawer, state, uiState);
  }
}

function renderTickFrame(): void {
  updateClockDisplay(state, runtime);
  renderHeaderTop(dom.headerTop, state, uiState);
  renderMainTickFrame(state, uiState);
}

function shouldApplySegmentToggle(btn: HTMLButtonElement, currentEnabled: boolean): boolean {
  const value = btn.dataset.value;
  if (value === 'on') return !currentEnabled;
  if (value === 'off') return currentEnabled;
  return true;
}

function refreshOpenAutoDialog(itemId: string): void {
  if (!dom.infoDialog.open) return;
  if (dom.infoDialog.dataset.dexItemId === itemId) {
    openDexDetailDialog(dom.infoDialog, state, itemId, runtime.running);
  } else if (dom.infoDialog.dataset.shelfMenuSlot !== undefined) {
    const slotIndex = Number(dom.infoDialog.dataset.shelfMenuSlot);
    if (Number.isInteger(slotIndex)) {
      openShelfMenuDialog(dom.infoDialog, state, slotIndex, runtime.running, runtime.paused);
    }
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
    saveState(state);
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
  playSaleSound();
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
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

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

    const floater = document.createElement('span');
    floater.className = 'sale-float mono';
    floater.textContent = `+${formatNumber(sale.revenue)} CR`;
    const x = Math.min(window.innerWidth - 48, Math.max(48, rect.left + rect.width * 0.65));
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
    setTimeout(cleanup, 750);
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
    saveState(state);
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
    if (stepResult.pausedForSoldOut) {
      stopTickTimer();
      playSoldOutPauseSound();
      saveState(state);
      renderAll();
      spawnSaleFeedback(stepResult.sales);
      showToast('全棚が完売したため一時停止しました。倉庫から補充するか本日終了できます', 'unlock');
    } else if (stepResult.ended) {
      stopTickTimer();
      if (stepResult.summary) {
        uiState.lastDaySummary = stepResult.summary;
      }
      saveState(state);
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

function handleReset(): void {
  if (!uiState.resetArmed) {
    uiState.resetArmed = true;
    if (dom.navDrawer.open) {
      renderDrawer(dom.navDrawer, state, uiState);
    }
    if (resetTimer !== null) clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      if (uiState.resetArmed) {
        uiState.resetArmed = false;
        if (dom.navDrawer.open) {
          renderDrawer(dom.navDrawer, state, uiState);
        }
      }
    }, UI_CONFIG.confirmArmTimeoutMs);
    return;
  }

  if (resetTimer !== null) clearTimeout(resetTimer);
  stopTickTimer();
  clearState();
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
  saveState(state);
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
      renderHeaderTop(dom.headerTop, state, uiState);
      renderDrawer(dom.navDrawer, state, uiState);
      if (!dom.navDrawer.open) {
        dom.navDrawer.showModal();
      }
      break;
    }

    case 'switch-prep-tab': {
      if (runtime.running) break;
      const nextTab = btn.dataset.tab as PrepTab | undefined;
      if (nextTab === 'salvage' && state.phase < SALVAGE_CONFIG.unlockPhase) break;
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
        if (dom.infoDialog.open && dom.infoDialog.dataset.dexItemId === id) {
          openDexDetailDialog(dom.infoDialog, state, id, runtime.running);
        }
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
        saveState(state);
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

    case 'dispatch-salvage': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      if (zoneId) {
        handleActionResult(dispatchSalvage(state, zoneId, runtime.running));
      }
      break;
    }

    case 'claim-salvage-item': {
      const id = btn.dataset.id;
      if (id) {
        handleActionResult(claimSalvageDockItem(state, id, Number(btn.dataset.qty), runtime.running));
      }
      break;
    }

    case 'claim-salvage-all': {
      if (runtime.running) break;
      let claimed = 0;
      let firstFailure = '';
      for (const [id, qty] of Object.entries({ ...state.salvageDock })) {
        if (qty <= 0) continue;
        const result = claimSalvageDockItem(state, id, qty, runtime.running);
        if (result.ok) claimed += qty;
        else if (!firstFailure && result.toast) firstFailure = result.toast;
      }
      if (claimed > 0) {
        saveState(state);
        renderAll();
        showToast(`サルベージ回収品 ${claimed}個を受け取りました`);
      } else {
        showToast(firstFailure || '受け取れる回収品がありません');
      }
      break;
    }

    case 'open-rank-modal':
      if (dom.navDrawer.open) {
        dom.navDrawer.close();
      }
      openRankDialog(dom.infoDialog, state, runtime.running);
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

    case 'open-rebuild': {
      const id = btn.dataset.id;
      if (id) openRebuildDialog(dom.infoDialog, state, id, runtime.running);
      break;
    }

    case 'open-dex-detail': {
      const id = btn.dataset.id;
      if (id) openDexDetailDialog(dom.infoDialog, state, id, runtime.running);
      break;
    }

    case 'rebuild-dialog-run': {
      const id = btn.dataset.id;
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        const res = rebuildItem(state, id, count, runtime.running);
        handleActionResult(res);
        if (res.ok) {
          if (res.mutationCount && res.mutationCount > 0) playMutationSound();
          else playRebuildSound();
        }
        openRebuildDialog(dom.infoDialog, state, id, runtime.running);
      }
      break;
    }

    case 'rebuild': {
      const id = btn.dataset.id;
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        const res = rebuildItem(state, id, count, runtime.running);
        handleActionResult(res);
        if (res.ok) {
          if (res.mutationCount && res.mutationCount > 0) playMutationSound();
          else playRebuildSound();
        }
      }
      break;
    }

    case 'shelf-rebuild': {
      const id = btn.dataset.id;
      const slotIndex = Number(btn.dataset.slot);
      if (id) {
        const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
        const res = rebuildItem(state, id, count, runtime.running);
        handleActionResult(res);
        if (res.ok) {
          if (res.mutationCount && res.mutationCount > 0) playMutationSound();
          else playRebuildSound();
        }
        if (dom.infoDialog.open && Number.isInteger(slotIndex)) {
          openShelfMenuDialog(dom.infoDialog, state, slotIndex, runtime.running, runtime.paused);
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
      if (id) openWarehouseMenuDialog(dom.infoDialog, state, id, runtime.running);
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
          openDiscardInventoryConfirmDialog(dom.infoDialog, state, id);
        }
      }
      break;
    }

    case 'discard-zero-stock': {
      handleActionResult(discardZeroStockItems(state, runtime.running));
      break;
    }

    case 'clear-zero-stock-shelf': {
      handleActionResult(clearZeroStockShelfSlots(state, canEditShelf));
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
      const slotIndex = state.shelf.findIndex((slot) => !slot.id);
      if (!canEditShelf) {
        showToast('営業を停止または一時停止すると陳列できます');
      } else if (id && slotIndex >= 0) {
        const res = setShelfSlot(state, slotIndex, id, canEditShelf);
        if (res.ok && runtime.soldOutPaused && hasAnyShelfStock(state)) {
          runtime.soldOutPaused = false;
        }
        handleActionResult(res);
      } else if (id && slotIndex < 0) {
        openSwapShelfDialog(dom.pickDialog, state, id);
      }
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
          openDiscardShelfConfirmDialog(dom.infoDialog, state, slotIndex);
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
        handleActionResult(toggleMorningAuto(state, id));
        refreshOpenAutoDialog(id);
      }
      break;
    }

    case 'toggle-auto-realtime': {
      const id = btn.dataset.id;
      if (id && shouldApplySegmentToggle(btn, Boolean(state.autoRealtime[id]))) {
        handleActionResult(toggleRealtimeAuto(state, id));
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
      if (
        id === 'scan' &&
        dom.infoDialog.open &&
        dom.infoDialog.dataset.rebuildItemId
      ) {
        openRebuildDialog(
          dom.infoDialog,
          state,
          dom.infoDialog.dataset.rebuildItemId,
          runtime.running
        );
      }
      break;
    }

    case 'repay': {
      const res = repayDebt(state, btn.dataset.all === '1', runtime.running);
      handleActionResult(res, { replaceModal: Boolean(res.modal) });
      if (res.ok && !res.modal && dom.infoDialog.open) {
        openRankDialog(dom.infoDialog, state, runtime.running);
      }
      break;
    }

    case 'promote':
      handleActionResult(promoteRank(state, runtime.running), { replaceModal: true });
      break;

    case 'buy-route':
      handleActionResult(purchaseInterstellarRoute(state, runtime.running), { replaceModal: true });
      break;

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
      saveState(state);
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
      saveState(state);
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
    saveState(state);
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
      saveState(state);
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

// クレジット数値の滑らかなカウントアップアニメーション
function animateCredits(): void {
  const el = document.getElementById('credits-val');
  if (el) {
    const diff = state.cr - uiState.displayCredits;
    if (Math.abs(diff) < 1) {
      uiState.displayCredits = state.cr;
    } else {
      uiState.displayCredits += diff * 0.2;
    }
    el.textContent = formatNumber(uiState.displayCredits);
  }
  requestAnimationFrame(animateCredits);
}

renderAll();
maybeShowOpeningStory();
requestAnimationFrame(animateCredits);
