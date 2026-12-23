/**
 * セーブデータのエクスポート・インポート・初期化・共通セッションリセット制御。
 */
import { SCHEMA_VERSION, STORAGE_KEY, UI_CONFIG } from '../config/balance.ts';
import { clearDroneRuleHistory } from '../engine/droneRuleHistory.ts';
import {
  clearState,
  createDefaultState,
  ensureInitialLogs,
  normalizeState,
} from '../engine/state.ts';
import type { GameState } from '../types.ts';
import { openImportSaveConfirmDialog } from '../ui/modals/story.ts';
import { renderDrawer } from '../ui/renderDrawer.ts';
import type { AppContext } from './context.ts';
import type { FxController } from './fx.ts';
import type { GameLoopController } from './gameLoop.ts';
import type { ModalController } from './modalController.ts';

export interface ResetSessionOptions {
  readonly resetFilters?: boolean;
  readonly ensureLogs?: boolean;
  readonly persist?: boolean;
}

export interface SaveController {
  resetSession(nextState: GameState, options?: ResetSessionOptions): void;
  exportSave(): void;
  triggerImportSave(): void;
  handleSaveFileSelected(): Promise<void>;
  confirmImportSave(): void;
  handleReset(): void;
}

export function createSaveController(
  ctx: AppContext,
  fx: FxController,
  modals: ModalController,
  gameLoop: GameLoopController
): SaveController {
  let resetTimer: ReturnType<typeof setTimeout> | null = null;

  function syncResetButtonState(): void {
    if (!ctx.dom.navDrawer.open) return;
    const resetBtn = ctx.dom.navDrawer.querySelector<HTMLButtonElement>('[data-action="reset"]');
    if (!resetBtn) {
      renderDrawer(ctx.dom.navDrawer, ctx.state, ctx.uiState);
      return;
    }
    resetBtn.classList.toggle('is-armed', ctx.uiState.resetArmed);
    resetBtn.textContent = ctx.uiState.resetArmed ? '確認: 本当に初期化' : 'リセット';
  }

  function resetSession(nextState: GameState, options: ResetSessionOptions = {}): void {
    if (resetTimer !== null) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    gameLoop.stopTickTimer();
    ctx.runtime.running = false;
    ctx.runtime.paused = false;
    ctx.runtime.soldOutPaused = false;
    ctx.runtime.tick = 0;
    ctx.runtime.dayItemRevenue = {};
    ctx.runtime.dayItemQty = {};

    ctx.state = nextState;
    if (options.ensureLogs !== false) {
      ensureInitialLogs(ctx.state);
    }

    ctx.uiState.resetArmed = false;
    ctx.uiState.prepTab = 'shop';
    ctx.uiState.marketVenue = 'lobby';
    ctx.uiState.lastMarketVisitDay = null;
    ctx.uiState.salvageOpenZone = null;
    ctx.uiState.drawerOpen = false;
    ctx.uiState.lastDaySummary = null;
    ctx.uiState.soldFlashUntil = {};
    ctx.uiState.displayCredits = ctx.state.cr;
    clearDroneRuleHistory(ctx.droneRuleHistory);

    if (options.resetFilters) {
      ctx.uiState.dexFilter = 'all';
      ctx.uiState.sourceFilter = 'all';
      ctx.uiState.analysisFilter = 'all';
      ctx.uiState.closedSections = {};
    }

    fx.clearFx();
    if (ctx.dom.navDrawer.open) {
      ctx.dom.navDrawer.close();
    }
    if (options.persist !== false) {
      ctx.persistState();
    }
    ctx.renderAll();
  }

  function exportSave(): void {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      fx.showToast('保存データが見つかりません');
      return;
    }
    const blob = new Blob([raw], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `starport-rebuilder-day-${ctx.state.day}.json`;
    link.click();
    URL.revokeObjectURL(url);
    fx.showToast('セーブデータを書き出しました');
  }

  function triggerImportSave(): void {
    ctx.dom.saveFile.click();
  }

  async function handleSaveFileSelected(): Promise<void> {
    const file = ctx.dom.saveFile.files?.[0];
    ctx.dom.saveFile.value = '';
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        (parsed as Record<string, unknown>).version !== SCHEMA_VERSION
      ) {
        fx.showToast(`スキーマv${SCHEMA_VERSION}のセーブデータを選択してください`);
        return;
      }
      const imported = normalizeState(parsed);
      ctx.pendingImportState = imported;
      openImportSaveConfirmDialog(ctx.dom.infoDialog, file.name, imported);
    } catch {
      fx.showToast('JSONを読み込めません。ファイル形式を確認してください');
    }
  }

  function confirmImportSave(): void {
    const imported = ctx.pendingImportState;
    ctx.pendingImportState = null;
    if (ctx.dom.infoDialog.open) {
      ctx.dom.infoDialog.close();
    }
    if (!imported) return;
    resetSession(imported, { resetFilters: false, ensureLogs: true, persist: true });
    fx.showToast('セーブデータを読み込みました');
  }

  function handleReset(): void {
    if (!ctx.uiState.resetArmed) {
      ctx.uiState.resetArmed = true;
      syncResetButtonState();
      if (resetTimer !== null) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (ctx.uiState.resetArmed) {
          ctx.uiState.resetArmed = false;
          syncResetButtonState();
        }
      }, UI_CONFIG.confirmArmTimeoutMs);
      return;
    }

    if (!ctx.debugSession.memoryOnly) {
      clearState();
    }
    resetSession(createDefaultState(), {
      resetFilters: true,
      ensureLogs: true,
      persist: true,
    });
    fx.showToast('セーブデータを初期化しました');
    modals.maybeShowOpeningStory();
  }

  return {
    resetSession,
    exportSave,
    triggerImportSave,
    handleSaveFileSelected,
    confirmImportSave,
    handleReset,
  };
}
