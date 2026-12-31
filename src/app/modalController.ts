/**
 * 情報モーダルキュー・型付きアクティブモーダル状態・ライトディスミス・再描画同期コントローラ。
 */
import { setMorningAutoTargetQty, setRealtimeAutoTargetQty } from '../engine/actions.ts';
import { getDroneRuleHistoryCounts } from '../engine/droneRuleHistory.ts';
import { cleanupZeroInventory } from '../engine/inventory.ts';
import { hasStorageSlot } from '../engine/selectors.ts';
import { createStoryModalPayload, hasSeenStory, markStorySeen } from '../engine/stories.ts';
import type { InfoModalPayload } from '../types.ts';
import {
  MODAL_IDENTITY_DATASET_KEYS,
  clearDialogContext,
} from '../ui/modals/base.ts';
import { openDroneProtectDialog } from '../ui/modals/drone.ts';
import { openGateDialog, openWorkshopStatusDialog } from '../ui/modals/gate.ts';
import {
  openDexDetailDialog,
  openRebuildDialog,
  openShelfMenuDialog,
  openWarehouseMenuDialog,
} from '../ui/modals/item.ts';
import { openQuickUseDialog } from '../ui/modals/quickUse.ts';
import { openInfoDialog } from '../ui/modals/story.ts';
import { renderMain, renderMainTickFrame } from '../ui/renderMain.ts';
import type { AppContext } from './context.ts';
import type { FxController } from './fx.ts';

export type ActiveInfoModal =
  | { readonly kind: 'gate' }
  | { readonly kind: 'workshop' }
  | { readonly kind: 'droneProtect' }
  | { readonly kind: 'quickUse' }
  | { readonly kind: 'debug' }
  | { readonly kind: 'rebuild'; readonly itemId: string; readonly returnMenu?: string }
  | { readonly kind: 'dex'; readonly itemId: string; readonly returnMenu?: string }
  | { readonly kind: 'shelfMenu'; readonly slotIndex: number }
  | { readonly kind: 'warehouseMenu'; readonly itemId: string };

export function getActiveInfoModal(dialogEl: HTMLDialogElement): ActiveInfoModal | null {
  const ds = dialogEl.dataset;
  if (!ds) return null;
  for (const key of MODAL_IDENTITY_DATASET_KEYS) {
    const val = ds[key];
    if (val === undefined || val === '') continue;
    switch (key) {
      case 'gateModal':
        if (val === '1') return { kind: 'gate' };
        break;
      case 'workshopModal':
        if (val === '1') return { kind: 'workshop' };
        break;
      case 'droneProtectModal':
        if (val === '1') return { kind: 'droneProtect' };
        break;
      case 'quickUseModal':
        if (val === '1') return { kind: 'quickUse' };
        break;
      case 'debugModal':
        if (val === '1') return { kind: 'debug' };
        break;
      case 'rebuildItemId':
        return { kind: 'rebuild', itemId: val, returnMenu: ds.returnMenu };
      case 'dexItemId':
        return { kind: 'dex', itemId: val, returnMenu: ds.returnMenu };
      case 'shelfMenuSlot':
        return { kind: 'shelfMenu', slotIndex: Number(val) };
      case 'warehouseMenuItemId':
        return { kind: 'warehouseMenu', itemId: val };
    }
  }
  return null;
}

export interface ModalController {
  showInfoDialog(payload: InfoModalPayload, options?: { replace?: boolean }): void;
  maybeShowOpeningStory(): void;
  openLazyDebugDialog(options?: { syncOnly?: boolean }): Promise<void>;
  syncOpenInfoDialog(): Promise<void>;
  refreshOpenAutoDialog(itemId: string): void;
  isShelfMenuOpen(): boolean;
  bindDialogListeners(): void;
}

function isOutsideDialogRect(
  dialog: HTMLDialogElement,
  clientX: number,
  clientY: number
): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    clientY < rect.top ||
    clientY > rect.top + rect.height ||
    clientX < rect.left ||
    clientX > rect.left + rect.width
  );
}

export function createModalController(
  ctx: AppContext,
  fx: FxController
): ModalController {
  const infoDialogQueue: InfoModalPayload[] = [];
  let debugLoadSeq = 0;

  function showInfoDialog(
    payload: InfoModalPayload,
    options?: { replace?: boolean }
  ): void {
    if (ctx.dom.infoDialog.open && !options?.replace) {
      infoDialogQueue.push(payload);
      return;
    }
    openInfoDialog(ctx.dom.infoDialog, payload);
  }

  function maybeShowOpeningStory(): void {
    if (ctx.state.day === 1 && ctx.state.total === 0 && !hasSeenStory(ctx.state, 'opening')) {
      markStorySeen(ctx.state, 'opening');
      ctx.persistState();
      showInfoDialog(createStoryModalPayload('opening'));
    }
  }

  async function openLazyDebugDialog(options?: { syncOnly?: boolean }): Promise<void> {
    if (!ctx.debugSession.enabled) return;
    const seq = ++debugLoadSeq;
    try {
      const { openDebugDialog } = await import('../ui/modals/debug.ts');
      if (seq !== debugLoadSeq) return;
      if (
        options?.syncOnly &&
        (!ctx.dom.infoDialog.open || getActiveInfoModal(ctx.dom.infoDialog)?.kind !== 'debug')
      ) {
        return;
      }
      openDebugDialog(ctx.dom.infoDialog, ctx.state, ctx.debugSession.memoryOnly);
    } catch (error) {
      console.error('Failed to load debug dialog module:', error);
      fx.showToast('デバッグツールの読み込みに失敗しました');
    }
  }

  async function syncOpenInfoDialog(): Promise<void> {
    if (!ctx.dom.infoDialog.open) return;
    const active = getActiveInfoModal(ctx.dom.infoDialog);
    if (!active) return;

    switch (active.kind) {
      case 'gate':
        openGateDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running);
        break;
      case 'workshop':
        openWorkshopStatusDialog(ctx.dom.infoDialog, ctx.state);
        break;
      case 'droneProtect':
        if ((ctx.state.lv.drone || 0) > 0) {
          openDroneProtectDialog(
            ctx.dom.infoDialog,
            ctx.state,
            getDroneRuleHistoryCounts(ctx.droneRuleHistory)
          );
        } else {
          ctx.dom.infoDialog.close();
        }
        break;
      case 'quickUse':
        openQuickUseDialog(ctx.dom.infoDialog, ctx.state, ctx.runtime.running);
        break;
      case 'debug':
        await openLazyDebugDialog({ syncOnly: true });
        break;
      case 'rebuild':
        openRebuildDialog(
          ctx.dom.infoDialog,
          ctx.state,
          active.itemId,
          ctx.runtime.running,
          active.returnMenu
        );
        break;
      case 'dex':
        openDexDetailDialog(
          ctx.dom.infoDialog,
          ctx.state,
          active.itemId,
          ctx.runtime.running,
          active.returnMenu
        );
        break;
      case 'shelfMenu':
        if (Number.isInteger(active.slotIndex) && ctx.state.shelf[active.slotIndex]?.id) {
          openShelfMenuDialog(
            ctx.dom.infoDialog,
            ctx.state,
            active.slotIndex,
            ctx.runtime.running,
            ctx.runtime.paused
          );
        } else {
          ctx.dom.infoDialog.close();
        }
        break;
      case 'warehouseMenu':
        if (hasStorageSlot(ctx.state, active.itemId)) {
          openWarehouseMenuDialog(
            ctx.dom.infoDialog,
            ctx.state,
            active.itemId,
            ctx.runtime.running,
            ctx.runtime.paused
          );
        } else {
          ctx.dom.infoDialog.close();
        }
        break;
    }
  }

  function refreshOpenAutoDialog(itemId: string): void {
    if (!ctx.dom.infoDialog.open) return;
    const active = getActiveInfoModal(ctx.dom.infoDialog);
    if (!active) return;
    if (
      (active.kind === 'dex' && active.itemId === itemId) ||
      active.kind === 'shelfMenu' ||
      (active.kind === 'warehouseMenu' && active.itemId === itemId)
    ) {
      void syncOpenInfoDialog();
    }
  }

  function isShelfMenuOpen(): boolean {
    return (
      ctx.dom.infoDialog.open &&
      getActiveInfoModal(ctx.dom.infoDialog)?.kind === 'shelfMenu'
    );
  }

  function bindDialogListeners(): void {
    ctx.dom.infoDialog.addEventListener('close', () => {
      if (!ctx.dom.infoDialog.open) {
        clearDialogContext(ctx.dom.infoDialog);
      }
      ctx.pendingImportState = null;

      const prevInvKeyCount = Object.keys(ctx.state.inv).length;
      cleanupZeroInventory(ctx.state);
      if (Object.keys(ctx.state.inv).length !== prevInvKeyCount) {
        ctx.persistState();
        ctx.renderAll();
      }

      if (!ctx.dom.infoDialog.open) {
        const next = infoDialogQueue.shift();
        if (next) openInfoDialog(ctx.dom.infoDialog, next);
      }
    });

    ctx.dom.navDrawer.addEventListener('close', () => {
      ctx.uiState.drawerOpen = false;
      if (ctx.uiState.resetArmed) {
        ctx.uiState.resetArmed = false;
      }
      ctx.syncHeaderOnDrawerChange();
    });

    // Backdrop click light-dismiss (guarded by pointerdown outside rect to prevent
    // closing when inner DOM shrinks/replaces on click or dragging out from inside)
    for (const dialog of [ctx.dom.navDrawer, ctx.dom.infoDialog, ctx.dom.pickDialog]) {
      let backdropDismissArmed = false;

      dialog.addEventListener('pointerdown', (event) => {
        backdropDismissArmed =
          dialog.open &&
          event.target === dialog &&
          isOutsideDialogRect(dialog, event.clientX, event.clientY);
      });

      dialog.addEventListener('pointercancel', () => {
        backdropDismissArmed = false;
      });

      dialog.addEventListener('close', () => {
        backdropDismissArmed = false;
      });

      dialog.addEventListener('click', (event) => {
        const armed = backdropDismissArmed;
        backdropDismissArmed = false;
        if (!armed || !dialog.open || event.target !== dialog) return;
        if (isOutsideDialogRect(dialog, event.clientX, event.clientY)) {
          dialog.close();
        }
      });
    }

    ctx.dom.infoDialog.addEventListener('input', (event) => {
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
          ? setMorningAutoTargetQty(ctx.state, id, val)
          : setRealtimeAutoTargetQty(ctx.state, id, val);
      if (res.ok) {
        ctx.persistState();
        if (ctx.runtime.running) {
          renderMainTickFrame(ctx.state, ctx.uiState, ctx.runtime.paused);
        } else {
          renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
        }
      }
    });

    ctx.dom.infoDialog.addEventListener('change', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement)) return;
      const mode = target.dataset.autoQtyInput;
      const id = target.dataset.id;
      if ((mode !== 'morning' && mode !== 'realtime') || !id) return;
      const val = Number(target.value);
      if (target.value.trim() !== '' && Number.isFinite(val)) {
        const res =
          mode === 'morning'
            ? setMorningAutoTargetQty(ctx.state, id, val)
            : setRealtimeAutoTargetQty(ctx.state, id, val);
        if (res.ok) {
          ctx.persistState();
          ctx.renderAll();
        }
      }
      refreshOpenAutoDialog(id);
    });

    ctx.dom.infoDialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || !target.dataset.autoQtyInput) return;
      event.preventDefault();
      target.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  return {
    showInfoDialog,
    maybeShowOpeningStory,
    openLazyDebugDialog,
    syncOpenInfoDialog,
    refreshOpenAutoDialog,
    isShelfMenuOpen,
    bindDialogListeners,
  };
}
