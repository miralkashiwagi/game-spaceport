/**
 * クリックイベント委譲のドメイン別アクションハンドラ群と共通ヘルパー。
 */
import { getFacility, getItem, hasFinalMutation } from '../data/registry.ts';
import type { DebugPresetId } from '../debug/presets.ts';
import {
  bulkSetAutoSupply,
  buyAutoProducer,
  buyItem,
  buyTraderItem,
  buyWholesaleItem,
  cancelSalvage,
  changeSalvagePolicy,
  changeSalvageTarget,
  claimAllOverflowDock,
  claimOverflowDockItem,
  deliverBonusBanquetItem,
  deliverGateRepairPart,
  discardAllOverflowDock,
  discardInventoryItem,
  discardOverflowDockItem,
  discardShelfSlot,
  dispatchSalvage,
  installTraderBeacon,
  payBonusBanquet,
  payGateRepairCredits,
  rebuildItem,
  removeShelfSlot,
  repairGateStage,
  repayDebt,
  setAutoShelfOverride,
  setDroneProtectGateParts,
  setDroneProtectRebuildable,
  setMorningAutoTargetQty,
  setRealtimeAutoTargetQty,
  setShelfSlot,
  sortWarehouseInventory,
  toggleAutoProducer,
  toggleFacilitySwitch,
  toggleMorningAuto,
  toggleRealtimeAuto,
  toggleSalvageAutoDispatch,
  unlockShop,
  upgradeFacility,
  useItem,
} from '../engine/actions.ts';
import {
  captureDroneRuleSnapshot,
  getDroneRuleHistoryCounts,
  recordDroneRuleChange,
  redoDroneRuleChange,
  undoDroneRuleChange,
} from '../engine/droneRuleHistory.ts';
import {
  canReturnShelfSlotToStorage,
  getAutoShelfOverride,
  getGateRepairProgress,
  getInventoryCount,
  getSalvageMaxSlots,
  hasOverflowDockItems,
  hasStorageSlot,
} from '../engine/selectors.ts';
import { hasAnyShelfStock } from '../engine/simulation.ts';
import type {
  ActionResult,
  AutoProducerId,
  AutoShelfOverride,
  DexAnalysisFilter,
  DexFilter,
  DroneRebuildProtectMode,
  FacilityId,
  GameState,
  ItemSourceFilter,
  ItemUseKind,
  MarketVenue,
  PrepTab,
  RebuildActionResult,
  SalvagePolicy,
  SalvageZoneId,
  ShopId,
} from '../types.ts';
import { formatNumber } from '../ui/format.ts';
import { openDroneProtectDialog } from '../ui/modals/drone.ts';
import {
  openGateDialog,
  openWorkshopStatusDialog,
  renderGateContentHtml,
  type GateDialogFeedback,
} from '../ui/modals/gate.ts';
import {
  openDexDetailDialog,
  openDiscardAllDockConfirmDialog,
  openDiscardDockItemConfirmDialog,
  openDiscardInventoryConfirmDialog,
  openDiscardShelfConfirmDialog,
  openPickDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openSwapShelfDialog,
  openWarehouseMenuDialog,
} from '../ui/modals/item.ts';
import { openLogDialog, openStoryLogDialog } from '../ui/modals/story.ts';
import { renderDrawer } from '../ui/renderDrawer.ts';
import { enterMarketTab } from '../ui/renderMarket.ts';
import { renderMain } from '../ui/renderMain.ts';
import {
  playDeliverSound,
  playGateReadySound,
  playGreatSuccessSound,
  playMutationSound,
  playPaymentSound,
  playRebuildFailSound,
  playRebuildSound,
  playUnlockSound,
  playUseItemSound,
  toggleMute,
} from '../ui/sound.ts';
import type { AppContext } from './context.ts';
import {
  getDominantMutationKind,
  prefersReducedMotion,
  type FxController,
} from './fx.ts';
import type { GameLoopController } from './gameLoop.ts';
import type { ModalController } from './modalController.ts';
import type { SaveController } from './saveController.ts';

type DebugPresetsModule = typeof import('../debug/presets.ts');

export interface ActionDeps {
  readonly ctx: AppContext;
  readonly fx: FxController;
  readonly modals: ModalController;
  readonly gameLoop: GameLoopController;
  readonly save: SaveController;
}

function shouldApplySegmentToggle(
  btn: HTMLButtonElement,
  currentEnabled: boolean
): boolean {
  const value = btn.dataset.value;
  if (value === 'on') return !currentEnabled;
  if (value === 'off') return currentEnabled;
  return true;
}

function openModalFromDrawer(ctx: AppContext, openFn: () => void): void {
  if (ctx.dom.navDrawer.open) {
    ctx.dom.navDrawer.close();
  }
  openFn();
}

function handleDockItemAction(
  deps: ActionDeps,
  btn: HTMLButtonElement,
  actionFn: (state: GameState, id: string, qty: number | undefined, isRunning: boolean) => ActionResult
): void {
  const { ctx } = deps;
  const id = btn.dataset.id;
  if (!id) return;
  const rawQty = btn.dataset.qty !== undefined ? Number(btn.dataset.qty) : undefined;
  const qty = rawQty !== undefined && Number.isFinite(rawQty) ? rawQty : undefined;
  ctx.handleActionResult(actionFn(ctx.state, id, qty, ctx.runtime.running));
}

function handleRebuildAction(
  deps: ActionDeps,
  itemId: string,
  count: number | 'all',
  options?: { syncModal?: boolean; slotIndex?: number }
): void {
  const { ctx, fx, modals } = deps;
  const res: RebuildActionResult = rebuildItem(
    ctx.state,
    itemId,
    count,
    ctx.runtime.running
  );
  const mutCount = res.mutationCount ?? 0;
  ctx.handleActionResult(res, {
    replaceModal: Boolean(res.modal),
    toastTone: mutCount > 0 ? 'mutation' : 'default',
  });
  if (!res.ok) return;

  if (options?.syncModal && !res.modal) {
    void modals.syncOpenInfoDialog();
  }

  const normCount = res.normalCount ?? 0;
  const greatCount = res.greatSuccessCount ?? 0;
  const failCount = res.failCount ?? 0;

  if (mutCount > 0 && hasFinalMutation(itemId)) {
    const kind = getDominantMutationKind(res.mutationKinds);
    playMutationSound(kind);
    fx.triggerMutationFlash(kind, itemId, options?.slotIndex);
  } else if (greatCount > 0) {
    playGreatSuccessSound();
  } else if (mutCount > 0) {
    playRebuildSound();
  } else if (normCount === 0 && failCount > 0) {
    playRebuildFailSound();
  } else {
    playRebuildSound();
  }
}

function handleRebuildClick(
  deps: ActionDeps,
  btn: HTMLButtonElement,
  options: { syncModal: boolean; withSlot?: boolean }
): void {
  const id = btn.dataset.id;
  if (!id) return;
  const count = btn.dataset.count === 'all' ? 'all' : Number(btn.dataset.count);
  let slotIndex: number | undefined;
  if (options.withSlot) {
    const rawSlot = btn.dataset.slot;
    const parsedSlot =
      rawSlot !== undefined && rawSlot !== '' ? Number(rawSlot) : Number.NaN;
    if (Number.isInteger(parsedSlot)) {
      slotIndex = parsedSlot;
    }
  }
  handleRebuildAction(deps, id, count, {
    syncModal: options.syncModal,
    slotIndex,
  });
}

function handleStockItemToShelf(deps: ActionDeps, itemId: string): void {
  const { ctx, fx } = deps;
  const canEditShelf = !ctx.runtime.running || ctx.runtime.paused;
  if (!canEditShelf) {
    fx.showToast('営業を停止または一時停止すると陳列できます');
    return;
  }
  const slotIndex = ctx.state.shelf.findIndex((slot) => !slot.id);
  if (slotIndex >= 0) {
    const res = setShelfSlot(ctx.state, slotIndex, itemId, canEditShelf);
    if (res.ok && ctx.runtime.soldOutPaused && hasAnyShelfStock(ctx.state)) {
      ctx.runtime.soldOutPaused = false;
    }
    ctx.handleActionResult(res);
  } else {
    openSwapShelfDialog(ctx.dom.pickDialog, ctx.state, itemId);
  }
}

function tryClearShelfSlot(
  deps: ActionDeps,
  slotIndex: number,
  options: { fromPickDialog: boolean; returnMenu?: string }
): 'handled' | 'can-return' {
  const { ctx, modals } = deps;
  const canEditShelf = !ctx.runtime.running || ctx.runtime.paused;
  if (!canEditShelf || !Number.isInteger(slotIndex) || !ctx.state.shelf[slotIndex]?.id) {
    return 'can-return';
  }
  const slot = ctx.state.shelf[slotIndex];
  if (slot.q <= 0) {
    const prevId = slot.id!;
    const item = getItem(prevId);
    const res = discardShelfSlot(ctx.state, slotIndex, canEditShelf);
    if (options.fromPickDialog) {
      ctx.dom.pickDialog.close();
    } else if (res.ok && modals.isShelfMenuOpen()) {
      ctx.dom.infoDialog.close();
    }
    if (res.ok) {
      const baseToast = `${item?.name ?? prevId} を撤去しました`;
      ctx.handleActionResult({
        ...res,
        toast: res.toast ? `${baseToast}（${res.toast}）` : baseToast,
      });
    } else {
      ctx.handleActionResult(res);
    }
    return 'handled';
  }
  if (!canReturnShelfSlotToStorage(ctx.state, slotIndex)) {
    if (options.fromPickDialog) {
      ctx.dom.pickDialog.close();
    }
    openDiscardShelfConfirmDialog(
      ctx.dom.infoDialog,
      ctx.state,
      slotIndex,
      options.returnMenu
    );
    return 'handled';
  }
  return 'can-return';
}

function handleToggleAutoSupply(
  deps: ActionDeps,
  btn: HTMLButtonElement,
  mode: 'morning' | 'realtime'
): void {
  const { ctx, modals } = deps;
  const id = btn.dataset.id;
  if (!id) return;
  const currentEnabled = Boolean(
    mode === 'morning' ? ctx.state.autoMorning[id] : ctx.state.autoRealtime[id]
  );
  if (!shouldApplySegmentToggle(btn, currentEnabled)) return;
  const toggleFn = mode === 'morning' ? toggleMorningAuto : toggleRealtimeAuto;
  ctx.handleActionResult(
    toggleFn(ctx.state, id, { deferZeroCleanup: ctx.dom.infoDialog.open })
  );
  modals.refreshOpenAutoDialog(id);
}

function handleSetAutoSupplyQty(
  deps: ActionDeps,
  btn: HTMLButtonElement,
  mode: 'morning' | 'realtime'
): void {
  const { ctx, modals } = deps;
  const id = btn.dataset.id;
  const qty = Number(btn.dataset.qty);
  if (!id || !Number.isFinite(qty)) return;
  const setQtyFn =
    mode === 'morning' ? setMorningAutoTargetQty : setRealtimeAutoTargetQty;
  ctx.handleActionResult(setQtyFn(ctx.state, id, qty));
  modals.refreshOpenAutoDialog(id);
}

const debugActionInFlight = new WeakSet<AppContext>();

async function runDebugAction(
  deps: ActionDeps,
  actionFn: (presetsMod: DebugPresetsModule) => ActionResult
): Promise<void> {
  const { ctx, fx, modals } = deps;
  if (!ctx.debugSession.enabled || debugActionInFlight.has(ctx)) return;
  debugActionInFlight.add(ctx);
  try {
    const presetsMod = await import('../debug/presets.ts');
    ctx.activateDebugMemoryMode();
    const res = actionFn(presetsMod);
    if (res.toast) fx.showToast(res.toast);
    ctx.renderAll();
    await modals.syncOpenInfoDialog();
  } catch (error) {
    console.error('Failed to run debug action:', error);
    fx.showToast('デバッグツールの読み込みに失敗しました');
  } finally {
    debugActionInFlight.delete(ctx);
  }
}

function handleNavigationAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx, modals } = deps;
  switch (action) {
    case 'open-drawer':
      ctx.uiState.drawerOpen = true;
      ctx.syncHeaderOnDrawerChange();
      renderDrawer(ctx.dom.navDrawer, ctx.state, ctx.uiState);
      if (!ctx.dom.navDrawer.open) {
        ctx.dom.navDrawer.showModal();
      }
      return true;

    case 'switch-prep-tab': {
      if (ctx.runtime.running) return true;
      const nextTab = btn.dataset.tab as PrepTab | undefined;
      if (
        nextTab === 'shop' ||
        nextTab === 'market' ||
        nextTab === 'salvage' ||
        nextTab === 'facility' ||
        nextTab === 'dex'
      ) {
        ctx.uiState.prepTab = nextTab;
        if (nextTab === 'market') {
          enterMarketTab(ctx.state, ctx.uiState);
        }
        ctx.renderAll();
        ctx.scrollToTop();
      }
      return true;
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
        ctx.uiState.marketVenue = venue;
        renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
      }
      return true;
    }

    case 'open-gate-modal':
      openModalFromDrawer(ctx, () =>
        openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running)
      );
      return true;

    case 'open-workshop-modal':
      openModalFromDrawer(ctx, () =>
        openWorkshopStatusDialog(ctx.dom.infoDialog, ctx.state)
      );
      return true;

    case 'open-drone-protect-modal':
      if ((ctx.state.lv.drone || 0) > 0) {
        openDroneProtectDialog(
          ctx.dom.infoDialog,
          ctx.state,
          getDroneRuleHistoryCounts(ctx.droneRuleHistory)
        );
      }
      return true;

    case 'open-log-modal':
      openModalFromDrawer(ctx, () => openLogDialog(ctx.dom.infoDialog, ctx.state));
      return true;

    case 'open-story-log':
      openModalFromDrawer(ctx, () => openStoryLogDialog(ctx.dom.infoDialog, ctx.state));
      return true;

    case 'open-debug-modal':
      if (!ctx.debugSession.enabled) return true;
      openModalFromDrawer(ctx, () => {
        void modals.openLazyDebugDialog();
      });
      return true;

    case 'open-rebuild': {
      const id = btn.dataset.id;
      if (id) {
        openRebuildDialog(
          ctx.dom.infoDialog,
          ctx.state,
          id,
          ctx.runtime.running,
          btn.dataset.returnMenu
        );
      }
      return true;
    }

    case 'open-dex-detail': {
      const id = btn.dataset.id;
      if (id) {
        openDexDetailDialog(
          ctx.dom.infoDialog,
          ctx.state,
          id,
          ctx.runtime.running,
          btn.dataset.returnMenu
        );
      }
      return true;
    }

    case 'return-to-menu': {
      const returnMenu = btn.dataset.returnMenu ?? '';
      if (returnMenu.startsWith('shelf:')) {
        const slotIndex = Number(returnMenu.slice('shelf:'.length));
        if (Number.isInteger(slotIndex) && ctx.state.shelf[slotIndex]?.id) {
          openShelfMenuDialog(
            ctx.dom.infoDialog,
            ctx.state,
            slotIndex,
            ctx.runtime.running,
            ctx.runtime.paused
          );
        } else if (ctx.dom.infoDialog.open) {
          ctx.dom.infoDialog.close();
        }
      } else if (returnMenu.startsWith('warehouse:')) {
        const itemId = returnMenu.slice('warehouse:'.length);
        if (itemId && hasStorageSlot(ctx.state, itemId)) {
          openWarehouseMenuDialog(
            ctx.dom.infoDialog,
            ctx.state,
            itemId,
            ctx.runtime.running,
            ctx.runtime.paused
          );
        } else if (ctx.dom.infoDialog.open) {
          ctx.dom.infoDialog.close();
        }
      } else if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      return true;
    }

    default:
      return false;
  }
}

function handleMarketAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx, modals } = deps;
  switch (action) {
    case 'buy': {
      const id = btn.dataset.id;
      if (id) {
        ctx.handleActionResult(
          buyItem(ctx.state, id, Number(btn.dataset.qty), ctx.runtime.running)
        );
      }
      return true;
    }

    case 'buy-wholesale': {
      const id = btn.dataset.id;
      if (id) {
        ctx.handleActionResult(
          buyWholesaleItem(ctx.state, id, Number(btn.dataset.qty), ctx.runtime.running)
        );
        void modals.syncOpenInfoDialog();
      }
      return true;
    }

    case 'install-trader-beacon': {
      const res = installTraderBeacon(ctx.state, ctx.runtime.running);
      ctx.handleActionResult(res);
      if (res.ok) {
        playUnlockSound();
      }
      return true;
    }

    case 'unlock-shop': {
      const shopId = btn.dataset.shopId as ShopId | undefined;
      if (shopId) {
        const res = unlockShop(ctx.state, shopId, ctx.runtime.running);
        if (res.ok) {
          ctx.uiState.marketVenue = shopId;
          playUnlockSound();
        }
        ctx.handleActionResult(res);
      }
      return true;
    }

    case 'bulk-auto-morning':
    case 'bulk-auto-realtime': {
      const enabled = btn.dataset.enabled === '1';
      const mode = action === 'bulk-auto-morning' ? 'morning' : 'realtime';
      ctx.handleActionResult(bulkSetAutoSupply(ctx.state, mode, enabled));
      return true;
    }

    case 'buy-trader': {
      const id = btn.dataset.id;
      if (id) {
        ctx.handleActionResult(
          buyTraderItem(ctx.state, id, Number(btn.dataset.qty), ctx.runtime.running)
        );
      }
      return true;
    }

    default:
      return false;
  }
}

function handleSalvageAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx } = deps;
  switch (action) {
    case 'set-salvage-policy': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      const policy = btn.dataset.policy as SalvagePolicy | undefined;
      if (zoneId && (policy === 'normal' || policy === 'deep')) {
        if (ctx.state.salvagePolicies[zoneId] !== policy) {
          ctx.handleActionResult(
            changeSalvagePolicy(ctx.state, zoneId, policy, ctx.runtime.running)
          );
        }
      }
      return true;
    }

    case 'set-salvage-target': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      const rawItemId = btn.dataset.itemId;
      const itemId = rawItemId ? rawItemId : null;
      if (zoneId && ctx.state.salvageTargets[zoneId] !== itemId) {
        ctx.handleActionResult(
          changeSalvageTarget(ctx.state, zoneId, itemId, ctx.runtime.running)
        );
      }
      return true;
    }

    case 'toggle-salvage-zone': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      if (zoneId === 'f1' || zoneId === 'f2' || zoneId === 'f3') {
        ctx.uiState.salvageOpenZone =
          ctx.uiState.salvageOpenZone === zoneId ? null : zoneId;
        renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
      }
      return true;
    }

    case 'dispatch-salvage': {
      const zoneId = btn.dataset.zone as SalvageZoneId | undefined;
      if (zoneId) {
        const res = dispatchSalvage(ctx.state, zoneId, undefined, ctx.runtime.running);
        if (
          res.ok &&
          ctx.state.salvageMissions.length >= getSalvageMaxSlots(ctx.state)
        ) {
          ctx.uiState.salvageOpenZone = null;
        }
        ctx.handleActionResult(res);
      }
      return true;
    }

    case 'cancel-salvage': {
      const missionId = btn.dataset.missionId;
      if (missionId) {
        ctx.handleActionResult(cancelSalvage(ctx.state, missionId, ctx.runtime.running));
      }
      return true;
    }

    case 'toggle-salvage-auto': {
      const missionId = btn.dataset.missionId;
      if (!missionId) return true;
      const mission = ctx.state.salvageMissions.find((m) => m.id === missionId);
      if (mission && shouldApplySegmentToggle(btn, Boolean(mission.autoDispatch))) {
        ctx.handleActionResult(
          toggleSalvageAutoDispatch(ctx.state, missionId, ctx.runtime.running)
        );
      }
      return true;
    }

    default:
      return false;
  }
}

function handleShopAndInventoryAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx, fx, modals } = deps;
  const canEditShelf = !ctx.runtime.running || ctx.runtime.paused;

  switch (action) {
    case 'claim-all-dock':
      ctx.handleActionResult(claimAllOverflowDock(ctx.state, ctx.runtime.running));
      return true;

    case 'discard-all-dock':
      if (ctx.runtime.running) return true;
      if (!hasOverflowDockItems(ctx.state)) {
        ctx.handleActionResult(discardAllOverflowDock(ctx.state, ctx.runtime.running));
      } else {
        openDiscardAllDockConfirmDialog(ctx.dom.infoDialog, ctx.state);
      }
      return true;

    case 'confirm-discard-all-dock':
      if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      ctx.handleActionResult(discardAllOverflowDock(ctx.state, ctx.runtime.running));
      return true;

    case 'claim-dock-item':
      handleDockItemAction(deps, btn, claimOverflowDockItem);
      return true;

    case 'discard-dock-item': {
      if (ctx.runtime.running) return true;
      const id = btn.dataset.id;
      if (!id) return true;
      const rawQty = btn.dataset.qty !== undefined ? Number(btn.dataset.qty) : undefined;
      const qty = rawQty !== undefined && Number.isFinite(rawQty) ? rawQty : undefined;
      openDiscardDockItemConfirmDialog(ctx.dom.infoDialog, ctx.state, id, qty);
      return true;
    }

    case 'confirm-discard-dock-item':
      if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      handleDockItemAction(deps, btn, discardOverflowDockItem);
      return true;

    case 'rebuild-dialog-run':
    case 'warehouse-menu-rebuild':
      handleRebuildClick(deps, btn, { syncModal: true });
      return true;

    case 'rebuild':
      handleRebuildClick(deps, btn, { syncModal: false });
      return true;

    case 'shelf-rebuild':
      handleRebuildClick(deps, btn, { syncModal: true, withSlot: true });
      return true;

    case 'use-item': {
      const id = btn.dataset.id;
      const kind = btn.dataset.useKind as ItemUseKind | undefined;
      if (id && kind) {
        const res = useItem(ctx.state, id, kind, ctx.runtime.running);
        ctx.handleActionResult(res);
        if (res.ok) {
          playUseItemSound();
          void modals.syncOpenInfoDialog();
        }
      }
      return true;
    }

    case 'open-shelf-menu': {
      const slotIndex = Number(btn.dataset.slot);
      if (Number.isInteger(slotIndex)) {
        openShelfMenuDialog(
          ctx.dom.infoDialog,
          ctx.state,
          slotIndex,
          ctx.runtime.running,
          ctx.runtime.paused
        );
      }
      return true;
    }

    case 'open-warehouse-menu': {
      const id = btn.dataset.id;
      if (id) {
        openWarehouseMenuDialog(
          ctx.dom.infoDialog,
          ctx.state,
          id,
          ctx.runtime.running,
          ctx.runtime.paused
        );
      }
      return true;
    }

    case 'shelf-menu-pick': {
      const slotIndex = Number(btn.dataset.slot);
      if (!canEditShelf) {
        fx.showToast('営業を停止または一時停止すると棚を変更できます');
        return true;
      }
      if (Number.isInteger(slotIndex) && ctx.state.shelf[slotIndex]) {
        if (ctx.dom.infoDialog.open) {
          ctx.dom.infoDialog.close();
        }
        openPickDialog(ctx.dom.pickDialog, ctx.state, slotIndex);
      }
      return true;
    }

    case 'warehouse-menu-stock': {
      const id = btn.dataset.id;
      if (!canEditShelf) {
        fx.showToast('営業を停止または一時停止すると陳列できます');
        return true;
      }
      if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      if (id) handleStockItemToShelf(deps, id);
      return true;
    }

    case 'confirm-discard-dialog': {
      const id = btn.dataset.id;
      if (!ctx.runtime.running && id) {
        if (getInventoryCount(ctx.state, id) <= 0) {
          if (ctx.dom.infoDialog.open) {
            ctx.dom.infoDialog.close();
          }
          const item = getItem(id);
          const res = discardInventoryItem(ctx.state, id, ctx.runtime.running);
          ctx.handleActionResult(
            res.ok && !res.toast
              ? { ...res, toast: `${item?.name ?? id} を撤去しました` }
              : res
          );
        } else {
          openDiscardInventoryConfirmDialog(
            ctx.dom.infoDialog,
            ctx.state,
            id,
            btn.dataset.returnMenu
          );
        }
      }
      return true;
    }

    case 'sort-warehouse':
      ctx.handleActionResult(sortWarehouseInventory(ctx.state));
      return true;

    case 'set-auto-shelf-override': {
      const id = btn.dataset.id;
      const mode = btn.dataset.mode as AutoShelfOverride | 'auto' | undefined;
      if (id && (mode === 'auto' || mode === 'lock' || mode === 'allow')) {
        if ((getAutoShelfOverride(ctx.state, id) ?? 'auto') !== mode) {
          const before = captureDroneRuleSnapshot(ctx.state);
          const res = setAutoShelfOverride(ctx.state, id, mode);
          if (res.ok) {
            const name = getItem(id)?.name ?? id;
            const modeLabel =
              mode === 'auto'
                ? 'ルールに戻す'
                : mode === 'lock'
                  ? '自動陳列しない'
                  : '陳列OK';
            recordDroneRuleChange(
              ctx.droneRuleHistory,
              before,
              captureDroneRuleSnapshot(ctx.state),
              `「${name}」を${modeLabel}`
            );
          }
          ctx.handleActionResult(res);
          void modals.syncOpenInfoDialog();
        }
      }
      return true;
    }

    case 'confirm-discard-item': {
      if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      const id = btn.dataset.id;
      if (id) {
        ctx.handleActionResult(discardInventoryItem(ctx.state, id, ctx.runtime.running));
      }
      return true;
    }

    case 'open-pick':
      if (canEditShelf) {
        openPickDialog(ctx.dom.pickDialog, ctx.state, Number(btn.dataset.slot));
      }
      return true;

    case 'stock-to-shelf': {
      const id = btn.dataset.id;
      if (id) handleStockItemToShelf(deps, id);
      return true;
    }

    case 'swap-shelf-slot': {
      const rawSlot = btn.dataset.slot;
      const slotIndex =
        rawSlot !== undefined && rawSlot !== '' ? Number(rawSlot) : Number.NaN;
      const nextItemId = btn.dataset.id || null;
      if (!Number.isInteger(slotIndex) || !nextItemId) return true;
      const res = setShelfSlot(ctx.state, slotIndex, nextItemId, canEditShelf);
      ctx.dom.pickDialog.close();
      if (res.ok && ctx.runtime.soldOutPaused && hasAnyShelfStock(ctx.state)) {
        ctx.runtime.soldOutPaused = false;
      }
      if (res.ok && !res.toast) {
        const item = getItem(nextItemId);
        ctx.handleActionResult({
          ...res,
          toast: `棚 #${slotIndex + 1} を「${item?.name ?? nextItemId}」に入れ替えました`,
        });
      } else {
        ctx.handleActionResult(res);
      }
      return true;
    }

    case 'pick-slot-item': {
      const slotIndex = Number(btn.dataset.slot);
      const nextItemId = btn.dataset.id || null;
      if (
        nextItemId === null &&
        tryClearShelfSlot(deps, slotIndex, { fromPickDialog: true }) === 'handled'
      ) {
        return true;
      }
      const res = setShelfSlot(ctx.state, slotIndex, nextItemId, canEditShelf);
      ctx.dom.pickDialog.close();
      if (res.ok && ctx.runtime.soldOutPaused && hasAnyShelfStock(ctx.state)) {
        ctx.runtime.soldOutPaused = false;
      }
      ctx.handleActionResult(res);
      return true;
    }

    case 'remove-slot': {
      const slotIndex = Number(btn.dataset.slot);
      if (
        tryClearShelfSlot(deps, slotIndex, {
          fromPickDialog: false,
          returnMenu: btn.dataset.returnMenu,
        }) === 'handled'
      ) {
        return true;
      }
      const res = removeShelfSlot(ctx.state, slotIndex, canEditShelf);
      if (res.ok && modals.isShelfMenuOpen()) {
        ctx.dom.infoDialog.close();
      }
      ctx.handleActionResult(res);
      return true;
    }

    case 'confirm-discard-shelf-slot': {
      if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      const slotIndex = Number(btn.dataset.slot);
      if (Number.isInteger(slotIndex)) {
        ctx.handleActionResult(discardShelfSlot(ctx.state, slotIndex, canEditShelf));
      }
      return true;
    }

    case 'toggle-auto-morning':
      handleToggleAutoSupply(deps, btn, 'morning');
      return true;

    case 'toggle-auto-realtime':
      handleToggleAutoSupply(deps, btn, 'realtime');
      return true;

    case 'set-auto-morning-qty':
      handleSetAutoSupplyQty(deps, btn, 'morning');
      return true;

    case 'set-auto-realtime-qty':
      handleSetAutoSupplyQty(deps, btn, 'realtime');
      return true;

    default:
      return false;
  }
}

function handleFacilityAndGateAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx, fx, modals } = deps;
  switch (action) {
    case 'upgrade-facility': {
      const id = btn.dataset.id as FacilityId | undefined;
      if (id) {
        ctx.handleActionResult(upgradeFacility(ctx.state, id, ctx.runtime.running));
      }
      return true;
    }

    case 'toggle-facility': {
      const id = btn.dataset.id as FacilityId | undefined;
      if (!id) return true;
      const facility = getFacility(id);
      const currentEnabled = facility?.toggle
        ? !ctx.state[facility.toggle.stateKey]
        : true;
      if (!shouldApplySegmentToggle(btn, currentEnabled)) return true;
      ctx.handleActionResult(toggleFacilitySwitch(ctx.state, id));
      if (id === 'scan') {
        void modals.syncOpenInfoDialog();
      }
      return true;
    }

    case 'set-drone-protect-gate-parts': {
      const value = btn.dataset.value;
      if (value === 'on' || value === 'off') {
        const enabled = value === 'on';
        if (ctx.state.droneProtect.gateParts !== enabled) {
          const before = captureDroneRuleSnapshot(ctx.state);
          const res = setDroneProtectGateParts(ctx.state, enabled);
          if (res.ok) {
            recordDroneRuleChange(
              ctx.droneRuleHistory,
              before,
              captureDroneRuleSnapshot(ctx.state),
              `未納品ゲートパーツ保護を${enabled ? 'ON' : 'OFF'}`
            );
          }
          ctx.handleActionResult(res);
          void modals.syncOpenInfoDialog();
        }
      }
      return true;
    }

    case 'set-drone-protect-rebuildable': {
      const mode = btn.dataset.value as DroneRebuildProtectMode | undefined;
      if (mode === 'off' || mode === 'unlocked' || mode === 'efficient') {
        if (ctx.state.droneProtect.rebuildable !== mode) {
          const before = captureDroneRuleSnapshot(ctx.state);
          const res = setDroneProtectRebuildable(ctx.state, mode);
          if (res.ok) {
            const modeLabel =
              mode === 'off' ? 'OFF' : mode === 'unlocked' ? '解放済' : '効率化済';
            recordDroneRuleChange(
              ctx.droneRuleHistory,
              before,
              captureDroneRuleSnapshot(ctx.state),
              `リビルド保護を${modeLabel}`
            );
          }
          ctx.handleActionResult(res);
          void modals.syncOpenInfoDialog();
        }
      }
      return true;
    }

    case 'undo-drone-rules': {
      const res = undoDroneRuleChange(ctx.state, ctx.droneRuleHistory);
      ctx.handleActionResult(res);
      if (res.ok) {
        void modals.syncOpenInfoDialog();
      }
      return true;
    }

    case 'redo-drone-rules': {
      const res = redoDroneRuleChange(ctx.state, ctx.droneRuleHistory);
      ctx.handleActionResult(res);
      if (res.ok) {
        void modals.syncOpenInfoDialog();
      }
      return true;
    }

    case 'buy-auto-producer': {
      const id = btn.dataset.id as AutoProducerId | undefined;
      if (id) {
        const res = buyAutoProducer(ctx.state, id, ctx.runtime.running);
        ctx.handleActionResult(res);
        if (res.ok) {
          playUnlockSound();
        }
      }
      return true;
    }

    case 'toggle-auto-producer': {
      const id = btn.dataset.id as AutoProducerId | undefined;
      if (
        id &&
        shouldApplySegmentToggle(btn, Boolean(ctx.state.autoProducerEnabled[id]))
      ) {
        ctx.handleActionResult(toggleAutoProducer(ctx.state, id));
      }
      return true;
    }

    case 'repay-debt': {
      const res = repayDebt(ctx.state, btn.dataset.all === '1', ctx.runtime.running);
      ctx.handleActionResult(res, { replaceModal: Boolean(res.modal) });
      if (res.ok && res.modal) {
        fx.spawnGateCelebrationFx(false);
      } else if (res.ok) {
        playPaymentSound(false);
        const feedback: GateDialogFeedback = {
          kind: 'debt',
          badgeText: `−${formatNumber(res.repaidAmount ?? 0)} CR`,
          completed: false,
        };
        if (ctx.dom.infoDialog.open) {
          openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running, feedback);
        } else {
          const inlineGateBody =
            typeof document !== 'undefined'
              ? document.getElementById('facility-gate-body')
              : null;
          if (inlineGateBody) {
            inlineGateBody.innerHTML = renderGateContentHtml(
              ctx.state,
              ctx.runtime.running,
              feedback
            );
          }
        }
      }
      return true;
    }

    case 'pay-gate-credits': {
      const wasReady = getGateRepairProgress(ctx.state).ready;
      const res = payGateRepairCredits(
        ctx.state,
        btn.dataset.all !== '0',
        ctx.runtime.running
      );
      ctx.handleActionResult(res);
      if (res.ok) {
        const isReadyNow = !wasReady && getGateRepairProgress(ctx.state).ready;
        if (isReadyNow) {
          playGateReadySound();
        } else {
          playPaymentSound(Boolean(res.completed));
        }
        const feedback: GateDialogFeedback = {
          kind: 'credits',
          badgeText: res.completed ? '✓ 完納！' : `−${formatNumber(res.paidAmount ?? 0)} CR`,
          completed: Boolean(res.completed),
          stageReadyNow: isReadyNow,
        };
        if (ctx.dom.infoDialog.open) {
          openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running, feedback);
        } else {
          const inlineGateBody =
            typeof document !== 'undefined'
              ? document.getElementById('facility-gate-body')
              : null;
          if (inlineGateBody) {
            inlineGateBody.innerHTML = renderGateContentHtml(
              ctx.state,
              ctx.runtime.running,
              feedback
            );
          }
        }
      }
      return true;
    }

    case 'deliver-gate-part': {
      const rawPartIndex = btn.dataset.partIndex;
      const partIndex =
        rawPartIndex !== undefined && rawPartIndex !== ''
          ? Number(rawPartIndex)
          : Number.NaN;
      const wasReady = getGateRepairProgress(ctx.state).ready;
      const res = deliverGateRepairPart(
        ctx.state,
        partIndex,
        ctx.runtime.running
      );
      ctx.handleActionResult(res);
      if (res.ok) {
        const isReadyNow = !wasReady && getGateRepairProgress(ctx.state).ready;
        if (isReadyNow) {
          playGateReadySound();
        } else {
          playDeliverSound(Boolean(res.completed));
        }
        const feedback: GateDialogFeedback = {
          kind: 'part',
          partIndex,
          badgeText: res.completed ? '✓ 納品完了' : `+${formatNumber(res.deliveredQty ?? 0)} 納品`,
          completed: Boolean(res.completed),
          stageReadyNow: isReadyNow,
        };
        if (ctx.dom.infoDialog.open) {
          openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running, feedback);
        } else {
          const inlineGateBody =
            typeof document !== 'undefined'
              ? document.getElementById('facility-gate-body')
              : null;
          if (inlineGateBody) {
            inlineGateBody.innerHTML = renderGateContentHtml(
              ctx.state,
              ctx.runtime.running,
              feedback
            );
          }
        }
      }
      return true;
    }

    case 'repair-gate': {
      const res = repairGateStage(ctx.state, ctx.runtime.running);
      if (res.ok && ctx.state.end && res.modal) {
        const endingModal = res.modal;
        ctx.handleActionResult(res, { replaceModal: true, deferModal: true });
        if (ctx.dom.infoDialog.open && !prefersReducedMotion()) {
          ctx.dom.infoDialog.close();
        }
        fx.spawnGateCelebrationFx(true, {
          onRevealModal: () => modals.showInfoDialog(endingModal, { replace: true }),
        });
      } else {
        ctx.handleActionResult(res, { replaceModal: Boolean(res.modal) });
        if (res.ok) {
          fx.spawnGateCelebrationFx(false);
        }
      }
      return true;
    }

    case 'pay-bonus-banquet': {
      const res = payBonusBanquet(
        ctx.state,
        btn.dataset.all !== '0',
        ctx.runtime.running
      );
      ctx.handleActionResult(res, { replaceModal: Boolean(res.modal) });
      if (res.ok && res.modal) {
        fx.spawnGateCelebrationFx(false);
      } else if (res.ok) {
        playPaymentSound(Boolean(res.creditsCompleted));
        const feedback: GateDialogFeedback = {
          kind: 'banquetCredits',
          badgeText: res.creditsCompleted
            ? '✓ 完納！'
            : `−${formatNumber(res.paidAmount ?? 0)} CR`,
          completed: Boolean(res.creditsCompleted),
        };
        if (ctx.dom.infoDialog.open) {
          openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running, feedback);
        } else {
          const inlineGateBody =
            typeof document !== 'undefined'
              ? document.getElementById('facility-gate-body')
              : null;
          if (inlineGateBody) {
            inlineGateBody.innerHTML = renderGateContentHtml(
              ctx.state,
              ctx.runtime.running,
              feedback
            );
          }
        }
      }
      return true;
    }

    case 'deliver-bonus-banquet-item': {
      const itemId = btn.dataset.itemId;
      if (!itemId) return true;
      const res = deliverBonusBanquetItem(ctx.state, itemId, ctx.runtime.running);
      ctx.handleActionResult(res, { replaceModal: Boolean(res.modal) });
      if (res.ok && res.modal) {
        fx.spawnGateCelebrationFx(false);
      } else if (res.ok) {
        playDeliverSound(true);
        const feedback: GateDialogFeedback = {
          kind: 'banquetItem',
          itemId,
          badgeText: '✓ 納品完了',
          completed: true,
        };
        if (ctx.dom.infoDialog.open) {
          openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running, feedback);
        } else {
          const inlineGateBody =
            typeof document !== 'undefined'
              ? document.getElementById('facility-gate-body')
              : null;
          if (inlineGateBody) {
            inlineGateBody.innerHTML = renderGateContentHtml(
              ctx.state,
              ctx.runtime.running,
              feedback
            );
          }
        }
      }
      return true;
    }

    default:
      return false;
  }
}

function handleDexFilterAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx } = deps;
  switch (action) {
    case 'set-dex-filter':
      ctx.uiState.dexFilter = (btn.dataset.filter ?? 'all') as DexFilter;
      renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
      return true;

    case 'set-source-filter':
      ctx.uiState.sourceFilter = (btn.dataset.source ?? 'all') as ItemSourceFilter;
      renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
      return true;

    case 'set-analysis-filter': {
      const next = btn.dataset.analysis;
      if (next === 'all' || next === 'incomplete' || next === 'complete') {
        ctx.uiState.analysisFilter = next as DexAnalysisFilter;
        renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
      }
      return true;
    }

    default:
      return false;
  }
}

function handleDayAndSystemAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx, gameLoop, save } = deps;
  switch (action) {
    case 'start-day':
      gameLoop.beginStartBusinessDayFlow();
      return true;

    case 'confirm-start-day':
      if (ctx.dom.infoDialog.open) {
        ctx.dom.infoDialog.close();
      }
      gameLoop.startBusinessDayNow();
      return true;

    case 'toggle-pause':
      gameLoop.togglePauseBusinessDay();
      return true;

    case 'set-speed': {
      const parsed = Number(btn.dataset.speed);
      gameLoop.setGameSpeed(parsed === 2 ? 2 : 1);
      return true;
    }

    case 'skip-day':
      gameLoop.skipCurrentBusinessDay();
      return true;

    case 'toggle-mute':
      if (!shouldApplySegmentToggle(btn, !ctx.uiState.muted)) return true;
      ctx.uiState.muted = toggleMute();
      if (ctx.dom.navDrawer.open) {
        renderDrawer(ctx.dom.navDrawer, ctx.state, ctx.uiState);
      }
      return true;

    case 'export-save':
      save.exportSave();
      return true;

    case 'import-save':
      save.triggerImportSave();
      return true;

    case 'confirm-import-save':
      save.confirmImportSave();
      return true;

    case 'reset':
      save.handleReset();
      return true;

    default:
      return false;
  }
}

async function applyDebugPresetAction(
  deps: ActionDeps,
  presetId: DebugPresetId
): Promise<void> {
  const { ctx, fx, modals, save } = deps;
  if (!ctx.debugSession.enabled || debugActionInFlight.has(ctx)) return;
  debugActionInFlight.add(ctx);
  try {
    const { DEBUG_PRESETS, createDebugPresetState } = await import(
      '../debug/presets.ts'
    );
    const meta = DEBUG_PRESETS.find((entry) => entry.id === presetId);
    if (!meta) return;
    ctx.activateDebugMemoryMode();
    save.resetSession(createDebugPresetState(presetId), {
      resetFilters: false,
      ensureLogs: false,
      persist: false,
    });
    await modals.syncOpenInfoDialog();
    fx.showToast(`[DEBUG] プリセット「${meta.label}」を適用しました`);
  } catch (error) {
    console.error('Failed to apply debug preset:', error);
    fx.showToast('デバッグプリセットの読み込みに失敗しました');
  } finally {
    debugActionInFlight.delete(ctx);
  }
}

function handleDebugAction(
  deps: ActionDeps,
  action: string,
  btn: HTMLButtonElement
): boolean {
  const { ctx } = deps;
  switch (action) {
    case 'debug-apply-preset': {
      if (!ctx.debugSession.enabled) return true;
      const presetId = btn.dataset.preset as DebugPresetId | undefined;
      if (!presetId) return true;
      void applyDebugPresetAction(deps, presetId);
      return true;
    }

    case 'debug-prepare-milestone':
      void runDebugAction(deps, (m) => m.prepareNextMilestone(ctx.state));
      return true;

    case 'debug-add-cr':
      void runDebugAction(deps, (m) =>
        m.debugAddCredits(ctx.state, Number(btn.dataset.amount))
      );
      return true;

    case 'debug-add-tp':
      void runDebugAction(deps, (m) =>
        m.debugAddTp(ctx.state, Number(btn.dataset.amount))
      );
      return true;

    case 'debug-restore-en':
      void runDebugAction(deps, (m) => m.debugRestoreEnergy(ctx.state));
      return true;

    case 'debug-max-bustle':
      void runDebugAction(deps, (m) => m.debugMaxBustle(ctx.state));
      return true;

    default:
      return false;
  }
}

const DOMAIN_HANDLERS = [
  handleNavigationAction,
  handleMarketAction,
  handleSalvageAction,
  handleShopAndInventoryAction,
  handleFacilityAndGateAction,
  handleDexFilterAction,
  handleDayAndSystemAction,
  handleDebugAction,
] as const;

export function createClickActionDispatcher(
  deps: ActionDeps
): (btn: HTMLButtonElement) => void {
  return (btn: HTMLButtonElement) => {
    const action = btn.dataset.action;
    if (!action) return;
    for (const handler of DOMAIN_HANDLERS) {
      if (handler(deps, action, btn)) return;
    }
  };
}
