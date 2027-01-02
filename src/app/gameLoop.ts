/**
 * 営業日ループ・ティックタイマー・一時停止/再開・倍速・営業終了リザルト制御。
 */
import { BUSINESS_DAY_CONFIG } from '../config/balance.ts';
import { getStartDayShelfWarnings } from '../engine/selectors.ts';
import {
  hasAnyShelfStock,
  skipBusinessDay,
  startBusinessDay,
  stepBusinessTick,
} from '../engine/simulation.ts';
import { collectPendingPostDayStories, createStoryModalPayload } from '../engine/stories.ts';
import type { DaySummary, GameSpeed } from '../types.ts';
import { formatClock } from '../ui/format.ts';
import { createDayResultModalPayload, openStartDayConfirmDialog } from '../ui/modals/story.ts';
import { renderDrawer } from '../ui/renderDrawer.ts';
import { renderMain } from '../ui/renderMain.ts';
import { renderOpsBox } from '../ui/renderOps.ts';
import { playBoomStartSound, playDayEndSound, playSoldOutPauseSound } from '../ui/sound.ts';
import type { AppContext } from './context.ts';
import type { FxController } from './fx.ts';
import type { ModalController } from './modalController.ts';

export interface GameLoopController {
  startTickTimer(): void;
  stopTickTimer(): void;
  beginStartBusinessDayFlow(): void;
  startBusinessDayNow(): void;
  resumeBusinessDay(): boolean;
  pauseBusinessDay(): void;
  togglePauseBusinessDay(): void;
  setGameSpeed(speed: GameSpeed): void;
  toggleGameSpeed(): void;
  handleSpaceKey(): void;
  skipCurrentBusinessDay(): void;
  showDaySummary(
    summary: DaySummary | null | undefined,
    options?: { isAutoEnd?: boolean; hasStepUnlocks?: boolean; suppressDayEndSound?: boolean }
  ): void;
}

export function createGameLoopController(
  ctx: AppContext,
  fx: FxController,
  modals: ModalController
): GameLoopController {
  let tickTimer: ReturnType<typeof setInterval> | null = null;

  function stopTickTimer(): void {
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function showDaySummary(
    summary: DaySummary | null | undefined,
    options?: { isAutoEnd?: boolean; hasStepUnlocks?: boolean; suppressDayEndSound?: boolean }
  ): void {
    if (!summary) return;
    ctx.uiState.lastDaySummary = summary;
    const summaryUnlocks = summary.unlocks ?? [];
    for (const notice of summaryUnlocks) {
      fx.showUnlockNotice(notice);
    }
    const hasUnlocks = Boolean(options?.hasStepUnlocks) || summaryUnlocks.length > 0;
    if (!hasUnlocks) {
      if (!options?.isAutoEnd && summary.boomStarted) {
        playBoomStartSound();
      } else if (!options?.suppressDayEndSound) {
        playDayEndSound();
      }
      if (options?.isAutoEnd === true && summary.endReason === 'soldOut') {
        const message =
          summary.revenue > 0
            ? `${formatClock(summary.endTick)} に全在庫が完売したため営業を自動終了しました`
            : `${formatClock(summary.endTick)} 在庫切れのため営業を自動終了しました`;
        fx.showToast(message, 'unlock');
      }
    }
    const dayResultModal = createDayResultModalPayload(summary, ctx.state);
    modals.showInfoDialog(dayResultModal);

    const pendingStories = collectPendingPostDayStories(ctx.state);
    if (pendingStories.length > 0) {
      ctx.persistState();
      if (ctx.dom.navDrawer.open) {
        renderDrawer(ctx.dom.navDrawer, ctx.state, ctx.uiState);
      }
      for (const beat of pendingStories) {
        modals.showInfoDialog(createStoryModalPayload(beat.id));
      }
    }
  }

  function startTickTimer(): void {
    stopTickTimer();
    const intervalMs = BUSINESS_DAY_CONFIG.tickMsBySpeed[ctx.runtime.speed] ?? 42;
    tickTimer = setInterval(() => {
      const stepResult = stepBusinessTick(ctx.state, ctx.runtime);
      fx.markSaleFlash(stepResult.sales);
      for (const notice of stepResult.unlocks ?? []) {
        fx.showUnlockNotice(notice);
      }
      if (stepResult.boomStarted) {
        playBoomStartSound();
        fx.showToast(
          `🔥 ブーム到来！${ctx.state.boomDaysLeft}日間、店の賑わいが100%持続します`,
          'unlock'
        );
      }
      if (stepResult.pausedForSoldOut) {
        stopTickTimer();
        playSoldOutPauseSound();
        ctx.persistState();
        ctx.renderAll();
        fx.spawnSaleFeedback(stepResult.sales);
        fx.showToast(
          '全棚が完売したため一時停止しました。倉庫から補充するか本日終了できます',
          'unlock'
        );
      } else if (stepResult.ended) {
        stopTickTimer();
        if (stepResult.summary) {
          ctx.uiState.lastDaySummary = stepResult.summary;
        }
        ctx.persistState();
        ctx.renderAll();
        fx.spawnSaleFeedback(stepResult.sales);
        showDaySummary(stepResult.summary, {
          isAutoEnd: true,
          hasStepUnlocks: (stepResult.unlocks?.length ?? 0) > 0,
          suppressDayEndSound: Boolean(stepResult.boomStarted),
        });
      } else {
        ctx.renderTickFrame();
        fx.spawnSaleFeedback(stepResult.sales);
      }
    }, intervalMs);
  }

  function startBusinessDayNow(): void {
    if (startBusinessDay(ctx.state, ctx.runtime)) {
      ctx.renderAll();
      ctx.scrollToTop();
      startTickTimer();
    }
  }

  function beginStartBusinessDayFlow(): void {
    if (ctx.runtime.running) return;
    const warnings = getStartDayShelfWarnings(ctx.state);
    if (warnings.emptySlots.length > 0 || warnings.zeroStockSlots.length > 0) {
      openStartDayConfirmDialog(ctx.dom.infoDialog, warnings);
      return;
    }
    startBusinessDayNow();
  }

  function resumeBusinessDay(): boolean {
    if (!ctx.runtime.running || !ctx.runtime.paused) return false;
    if (!hasAnyShelfStock(ctx.state)) {
      fx.showToast('棚に在庫がありません。倉庫から補充するか「本日終了」を押してください');
      return false;
    }
    ctx.runtime.paused = false;
    ctx.runtime.soldOutPaused = false;
    ctx.syncBodyClasses();
    startTickTimer();
    renderOpsBox(ctx.dom.opsBox, ctx.state, ctx.runtime, ctx.uiState);
    renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
    return true;
  }

  function pauseBusinessDay(): void {
    if (!ctx.runtime.running || ctx.runtime.paused) return;
    ctx.runtime.paused = true;
    ctx.syncBodyClasses();
    stopTickTimer();
    renderOpsBox(ctx.dom.opsBox, ctx.state, ctx.runtime, ctx.uiState);
    renderMain(ctx.dom.appMain, ctx.state, ctx.runtime, ctx.uiState);
  }

  function togglePauseBusinessDay(): void {
    if (!ctx.runtime.running) return;
    if (ctx.runtime.paused) {
      resumeBusinessDay();
    } else {
      pauseBusinessDay();
    }
  }

  function setGameSpeed(speed: GameSpeed): void {
    ctx.runtime.speed = speed;
    if (ctx.runtime.running && !ctx.runtime.paused) {
      startTickTimer();
    }
    renderOpsBox(ctx.dom.opsBox, ctx.state, ctx.runtime, ctx.uiState);
  }

  function toggleGameSpeed(): void {
    setGameSpeed(ctx.runtime.speed === 1 ? 2 : 1);
  }

  function handleSpaceKey(): void {
    if (!ctx.runtime.running) {
      beginStartBusinessDayFlow();
    } else if (ctx.runtime.paused) {
      resumeBusinessDay();
    } else {
      toggleGameSpeed();
    }
  }

  function skipCurrentBusinessDay(): void {
    if (!ctx.runtime.running) return;
    stopTickTimer();
    const summary = skipBusinessDay(ctx.state, ctx.runtime);
    if (summary) {
      ctx.uiState.lastDaySummary = summary;
    }
    ctx.persistState();
    ctx.renderAll();
    showDaySummary(summary, { isAutoEnd: false });
  }

  return {
    startTickTimer,
    stopTickTimer,
    beginStartBusinessDayFlow,
    startBusinessDayNow,
    resumeBusinessDay,
    pauseBusinessDay,
    togglePauseBusinessDay,
    setGameSpeed,
    toggleGameSpeed,
    handleSpaceKey,
    skipCurrentBusinessDay,
    showDaySummary,
  };
}
