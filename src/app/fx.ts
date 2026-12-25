/**
 * FXレイヤー演出・フラッシュ・売却フロート・クレジットアニメーション・トースト管理。
 */
import { UI_CONFIG } from '../config/balance.ts';
import type { ItemUnlockNotice, MutationKind, SaleEvent } from '../types.ts';
import { formatNumber } from '../ui/format.ts';
import {
  playBigSaleSound,
  playFanfareSound,
  playSaleSound,
  playUnlockSound,
} from '../ui/sound.ts';
import type { AppContext } from './context.ts';

export const FX_TIMING_CONFIG = Object.freeze({
  saleFlashDurationMs: 420,
  saleFlashCooldownMs: 220,
  mutationBurstCleanupMs: 1000,
  mutationBurstCooldownMs: 1200,
  gateStageCleanupMs: 1450,
  gateEndingCleanupMs: 2200,
  gateEndingModalDelayMs: 420,
  gateStageShakeMs: 260,
  gateEndingShakeMs: 380,
  gateStageSparkCount: 16,
  gateEndingSparkCount: 24,
  gateStageMobileSparkCount: 8,
  gateEndingMobileSparkCount: 12,
});

export type ToastTone = 'default' | 'unlock' | 'mutation';

export interface FxController {
  showToast(message: string, tone?: ToastTone): void;
  showUnlockNotice(notice: ItemUnlockNotice): void;
  triggerMutationFlash(kind: MutationKind, itemId: string, slotIndex?: number): void;
  spawnGateCelebrationFx(
    isEnding: boolean,
    options?: { onRevealModal?: () => void }
  ): void;
  markSaleFlash(sales: readonly SaleEvent[] | undefined): void;
  spawnSaleFeedback(sales: readonly SaleEvent[] | undefined): void;
  scheduleCreditsAnimation(): void;
  clearFx(): void;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

export function isCompactFxDevice(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(max-width: 720px), (pointer: coarse)').matches)
  );
}

export function getDominantMutationKind(kinds?: readonly MutationKind[]): MutationKind {
  if (kinds?.includes('key')) return 'key';
  if (kinds?.includes('use')) return 'use';
  return 'profit';
}

function showTopLayerPopover(el: HTMLElement | null | undefined): void {
  if (!el) return;
  const popoverEl = el as HTMLElement & {
    showPopover?: () => void;
    hidePopover?: () => void;
  };
  if (typeof popoverEl.showPopover !== 'function') return;
  try {
    if (typeof el.matches === 'function' && el.matches(':popover-open')) {
      popoverEl.hidePopover?.();
    }
    popoverEl.showPopover();
  } catch {
    // Top Layer API非対応・未接続要素等の例外は無視する
  }
}

function hideTopLayerPopover(el: HTMLElement | null | undefined): void {
  if (!el) return;
  const popoverEl = el as HTMLElement & {
    hidePopover?: () => void;
  };
  if (typeof popoverEl.hidePopover !== 'function') return;
  try {
    if (typeof el.matches !== 'function' || el.matches(':popover-open')) {
      popoverEl.hidePopover();
    }
  } catch {
    // Top Layer API非対応・未クローズ状態の例外は無視する
  }
}

function mountTransientFxElement(
  fxLayer: HTMLElement,
  el: HTMLElement,
  timeoutMs: number,
  transientTimers: Set<ReturnType<typeof setTimeout>>
): void {
  fxLayer.appendChild(el);
  let removed = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      transientTimers.delete(timerId);
      timerId = null;
    }
    hideTopLayerPopover(el);
    el.remove();
  };
  el.addEventListener('animationend', cleanup, { once: true });
  timerId = setTimeout(cleanup, timeoutMs);
  transientTimers.add(timerId);
}

function applyTransientFlashClass(
  el: HTMLElement | null | undefined,
  className: string,
  transientTimers: Set<ReturnType<typeof setTimeout>>,
  ms = 780
): void {
  if (!el || !el.classList) return;
  el.classList.remove('fx-flash-profit', 'fx-flash-use', 'fx-flash-key');
  void el.offsetWidth;
  el.classList.add(className);
  const timerId = setTimeout(() => {
    transientTimers.delete(timerId);
    el.classList.remove(className);
  }, ms);
  transientTimers.add(timerId);
}

function setCssCustomProp(el: HTMLElement, name: string, value: string): void {
  if (typeof el.style?.setProperty === 'function') {
    el.style.setProperty(name, value);
  } else if (el.style) {
    (el.style as unknown as Record<string, string>)[name] = value;
  }
}

export function createFxController(ctx: AppContext): FxController {
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let flashClearTimer: ReturnType<typeof setTimeout> | null = null;
  let flashClearDueAt = Infinity;
  let creditRafId: number | null = null;
  const transientTimers = new Set<ReturnType<typeof setTimeout>>();
  const transientCleanups = new Set<() => void>();
  let cleanupActiveGateFx: (() => void) | null = null;
  const saleFlashCooldownUntil: Record<number, number> = {};
  let lastMutationBurstAt = -Infinity;

  function showToast(message: string, tone: ToastTone = 'default'): void {
    if (!message) return;
    ctx.dom.toast.classList.toggle('is-unlock', tone === 'unlock');
    ctx.dom.toast.classList.toggle('is-mutation', tone === 'mutation');
    ctx.dom.toast.textContent = message;
    showTopLayerPopover(ctx.dom.toast);
    if (toastTimer !== null) clearTimeout(toastTimer);
    const duration =
      tone === 'unlock' || tone === 'mutation'
        ? UI_CONFIG.unlockToastDurationMs
        : UI_CONFIG.toastDurationMs;
    toastTimer = setTimeout(() => {
      toastTimer = null;
      ctx.dom.toast.textContent = '';
      ctx.dom.toast.classList.remove('is-unlock');
      ctx.dom.toast.classList.remove('is-mutation');
      hideTopLayerPopover(ctx.dom.toast);
    }, duration);
  }

  function showUnlockNotice(notice: ItemUnlockNotice): void {
    showToast(`★ ${notice.itemName}: ${notice.lines.join(' / ')}`, 'unlock');
    if (notice.isMastered) {
      playFanfareSound();
    } else {
      playUnlockSound();
    }
  }

  function triggerMutationFlash(
    kind: MutationKind,
    itemId: string,
    slotIndex?: number
  ): void {
    if (prefersReducedMotion()) return;
    const flashClass = `fx-flash-${kind}`;

    if (ctx.dom.infoDialog.open) {
      applyTransientFlashClass(ctx.dom.infoDialog, flashClass, transientTimers, 900);
    }
    if (typeof document !== 'undefined') {
      if (slotIndex !== undefined) {
        applyTransientFlashClass(
          document.querySelector<HTMLElement>(`.slot-card[data-slot-index="${slotIndex}"]`),
          flashClass,
          transientTimers
        );
      } else {
        const warehouseTrigger = Array.from(
          document.querySelectorAll<HTMLElement>('#warehouse-body [data-action="rebuild"]')
        ).find((el) => el.dataset.id === itemId);
        applyTransientFlashClass(
          warehouseTrigger?.closest<HTMLElement>('.card-item'),
          flashClass,
          transientTimers
        );
      }

      const now = performance.now();
      if (now - lastMutationBurstAt >= FX_TIMING_CONFIG.mutationBurstCooldownMs) {
        lastMutationBurstAt = now;
        const burst = document.createElement('div');
        burst.className = `fx-mutation-burst is-${kind}`;
        const dialogOpen = Boolean(ctx.dom.infoDialog.open);
        if (dialogOpen) {
          burst.setAttribute?.('popover', 'manual');
        }
        mountTransientFxElement(
          ctx.dom.fxLayer,
          burst,
          FX_TIMING_CONFIG.mutationBurstCleanupMs,
          transientTimers
        );
        if (dialogOpen) {
          showTopLayerPopover(burst);
          if (ctx.dom.toast.textContent) {
            showTopLayerPopover(ctx.dom.toast);
          }
        }
      }
    }
  }

  function spawnGateCelebrationFx(
    isEnding: boolean,
    options?: { onRevealModal?: () => void }
  ): void {
    if (prefersReducedMotion()) {
      options?.onRevealModal?.();
      return;
    }
    if (typeof document === 'undefined') {
      options?.onRevealModal?.();
      return;
    }

    cleanupActiveGateFx?.();

    const compactDevice = isCompactFxDevice();
    const bodyEl = document.body;
    bodyEl?.classList?.remove('fx-screen-shake', 'fx-screen-shake-ending');

    let cleanedUp = false;
    const localTimers = new Set<ReturnType<typeof setTimeout>>();

    const addLocalTimer = (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
      const id = setTimeout(() => {
        localTimers.delete(id);
        transientTimers.delete(id);
        fn();
      }, ms);
      localTimers.add(id);
      transientTimers.add(id);
      return id;
    };

    const clearLocalTimer = (id: ReturnType<typeof setTimeout> | null) => {
      if (id === null) return;
      clearTimeout(id);
      localTimers.delete(id);
      transientTimers.delete(id);
    };

    const appendSparks = (
      parent: HTMLElement,
      endingMode: boolean,
      baseDelayMs: number,
      stepDelayMs: number
    ) => {
      const sparkCount = endingMode
        ? compactDevice
          ? FX_TIMING_CONFIG.gateEndingMobileSparkCount
          : FX_TIMING_CONFIG.gateEndingSparkCount
        : compactDevice
          ? FX_TIMING_CONFIG.gateStageMobileSparkCount
          : FX_TIMING_CONFIG.gateStageSparkCount;
      const sparkPalette = endingMode
        ? ['#f472ff', '#f5c542', '#4de2c5', '#f9a8d4', '#fff1a8', '#22d3ee']
        : ['#4de2c5', '#f5c542', '#7dd3fc', '#ffe27a'];

      for (let i = 0; i < sparkCount; i += 1) {
        const spark = document.createElement('div');
        spark.className = 'fx-gate-spark';
        const angleDeg = (360 / sparkCount) * i + (i % 2 === 0 ? -5 : 5);
        const distPx = endingMode ? 115 + ((i * 37) % 130) : 90 + ((i * 29) % 95);
        const delayMs = baseDelayMs + (i % 4) * stepDelayMs;
        const sizePx = endingMode ? 8 + (i % 4) * 3 : 7 + (i % 3) * 3;
        const rotDeg = (i % 2 === 0 ? 1 : -1) * (90 + (i % 3) * 60);
        const color = sparkPalette[i % sparkPalette.length];

        setCssCustomProp(spark, '--fx-angle', `${angleDeg.toFixed(1)}deg`);
        setCssCustomProp(spark, '--fx-dist', `${distPx}px`);
        setCssCustomProp(spark, '--fx-delay', `${delayMs}ms`);
        setCssCustomProp(spark, '--fx-size', `${sizePx}px`);
        setCssCustomProp(spark, '--fx-rot', `${rotDeg}deg`);
        setCssCustomProp(spark, '--fx-color', color);
        parent.appendChild(spark);
      }
    };

    if (isEnding && options?.onRevealModal) {
      const chargeStage = document.createElement('div');
      chargeStage.className = 'fx-gate-stage is-ending is-charging is-waiting-reveal';
      chargeStage.setAttribute?.('popover', 'manual');

      const charge = document.createElement('div');
      charge.className = 'fx-gate-charge';
      chargeStage.appendChild(charge);

      const core = document.createElement('div');
      core.className = 'fx-gate-core';
      chargeStage.appendChild(core);

      ctx.dom.fxLayer.appendChild(chargeStage);
      showTopLayerPopover(chargeStage);
      if (ctx.dom.toast.textContent) {
        showTopLayerPopover(ctx.dom.toast);
      }

      let revealed = false;
      let burstStage: HTMLElement | null = null;
      let revealTimerId: ReturnType<typeof setTimeout> | null = null;

      const onSkipClick = (event: Event) => {
        event.preventDefault?.();
        event.stopPropagation?.();
        revealModal();
      };

      const onSkipKeydown = (event: KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key !== 'Enter' && event.key !== ' ' && event.code !== 'Space') return;
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
        revealModal();
      };

      const detachRevealListeners = () => {
        chargeStage.removeEventListener?.('click', onSkipClick as EventListener);
        document.removeEventListener?.('keydown', onSkipKeydown as EventListener, true);
      };

      const revealModal = () => {
        if (revealed || cleanedUp) return;
        revealed = true;
        clearLocalTimer(revealTimerId);
        revealTimerId = null;
        detachRevealListeners();
        chargeStage.classList?.remove('is-waiting-reveal');
        chargeStage.style.pointerEvents = 'none';

        options.onRevealModal?.();

        burstStage = document.createElement('div');
        burstStage.className = 'fx-gate-stage is-ending is-burst';
        burstStage.setAttribute?.('popover', 'manual');

        const flash = document.createElement('div');
        flash.className = 'fx-gate-flash is-ending';
        burstStage.appendChild(flash);

        const sunburst = document.createElement('div');
        sunburst.className = 'fx-gate-sunburst';
        burstStage.appendChild(sunburst);

        for (let i = 1; i <= 3; i += 1) {
          const ring = document.createElement('div');
          ring.className = `fx-gate-ring ring-${i}`;
          burstStage.appendChild(ring);
        }

        appendSparks(burstStage, true, 0, 50);

        ctx.dom.fxLayer.appendChild(burstStage);
        showTopLayerPopover(burstStage);

        if (!isCompactFxDevice() && bodyEl?.classList) {
          void bodyEl.offsetWidth;
          bodyEl.classList.add('fx-screen-shake-ending');
          addLocalTimer(() => {
            bodyEl.classList.remove('fx-screen-shake-ending');
          }, FX_TIMING_CONFIG.gateEndingShakeMs);
        }

        if (ctx.dom.toast.textContent) {
          showTopLayerPopover(ctx.dom.toast);
        }

        addLocalTimer(() => {
          hideTopLayerPopover(chargeStage);
          chargeStage.remove();
        }, 950);
      };

      chargeStage.addEventListener?.('click', onSkipClick as EventListener);
      document.addEventListener?.('keydown', onSkipKeydown as EventListener, true);
      revealTimerId = addLocalTimer(revealModal, FX_TIMING_CONFIG.gateEndingModalDelayMs);

      const cleanup = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        for (const id of localTimers) {
          clearTimeout(id);
          transientTimers.delete(id);
        }
        localTimers.clear();
        detachRevealListeners();
        chargeStage.classList?.remove('is-waiting-reveal');
        hideTopLayerPopover(chargeStage);
        chargeStage.remove();
        if (burstStage) {
          hideTopLayerPopover(burstStage);
          burstStage.remove();
          burstStage = null;
        }
        bodyEl?.classList?.remove('fx-screen-shake', 'fx-screen-shake-ending');
        transientCleanups.delete(cleanup);
        if (cleanupActiveGateFx === cleanup) {
          cleanupActiveGateFx = null;
        }
      };

      cleanupActiveGateFx = cleanup;
      transientCleanups.add(cleanup);
      addLocalTimer(cleanup, FX_TIMING_CONFIG.gateEndingCleanupMs);
      return;
    }

    const stage = document.createElement('div');
    stage.className = isEnding ? 'fx-gate-stage is-ending' : 'fx-gate-stage';
    stage.setAttribute?.('popover', 'manual');

    const flash = document.createElement('div');
    flash.className = isEnding ? 'fx-gate-flash is-ending' : 'fx-gate-flash';
    stage.appendChild(flash);

    if (isEnding) {
      const charge = document.createElement('div');
      charge.className = 'fx-gate-charge';
      stage.appendChild(charge);

      const core = document.createElement('div');
      core.className = 'fx-gate-core';
      stage.appendChild(core);

      const sunburst = document.createElement('div');
      sunburst.className = 'fx-gate-sunburst';
      stage.appendChild(sunburst);
    }

    for (let i = 1; i <= 3; i += 1) {
      const ring = document.createElement('div');
      ring.className = `fx-gate-ring ring-${i}`;
      stage.appendChild(ring);
    }

    appendSparks(stage, isEnding, isEnding ? 420 : 40, isEnding ? 55 : 45);

    ctx.dom.fxLayer.appendChild(stage);
    showTopLayerPopover(stage);
    if (ctx.dom.toast.textContent) {
      showTopLayerPopover(ctx.dom.toast);
    }

    if (!compactDevice && bodyEl?.classList) {
      if (isEnding) {
        addLocalTimer(() => {
          if (cleanedUp || !bodyEl?.classList) return;
          void bodyEl.offsetWidth;
          bodyEl.classList.add('fx-screen-shake-ending');
          addLocalTimer(() => {
            bodyEl.classList.remove('fx-screen-shake-ending');
          }, FX_TIMING_CONFIG.gateEndingShakeMs);
        }, 420);
      } else {
        void bodyEl.offsetWidth;
        bodyEl.classList.add('fx-screen-shake');
        addLocalTimer(() => {
          bodyEl.classList.remove('fx-screen-shake');
        }, FX_TIMING_CONFIG.gateStageShakeMs);
      }
    }

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      for (const id of localTimers) {
        clearTimeout(id);
        transientTimers.delete(id);
      }
      localTimers.clear();
      hideTopLayerPopover(stage);
      stage.remove();
      bodyEl?.classList?.remove('fx-screen-shake', 'fx-screen-shake-ending');
      transientCleanups.delete(cleanup);
      if (cleanupActiveGateFx === cleanup) {
        cleanupActiveGateFx = null;
      }
    };

    cleanupActiveGateFx = cleanup;
    transientCleanups.add(cleanup);
    addLocalTimer(
      cleanup,
      isEnding ? FX_TIMING_CONFIG.gateEndingCleanupMs : FX_TIMING_CONFIG.gateStageCleanupMs
    );
  }

  function getEarliestSaleFlashExp(): number {
    let earliest = Infinity;
    for (const exp of Object.values(ctx.uiState.soldFlashUntil)) {
      if (exp < earliest) earliest = exp;
    }
    return earliest;
  }

  function scheduleSaleFlashCleanup(now: number): void {
    const earliest = getEarliestSaleFlashExp();
    if (!Number.isFinite(earliest)) {
      if (flashClearTimer !== null) {
        clearTimeout(flashClearTimer);
        flashClearTimer = null;
        flashClearDueAt = Infinity;
      }
      return;
    }

    const delayMs = Math.max(20, Math.ceil(earliest - now) + 20);
    const dueAt = now + delayMs;
    if (flashClearTimer !== null && flashClearDueAt <= dueAt) {
      return;
    }
    if (flashClearTimer !== null) {
      clearTimeout(flashClearTimer);
    }
    flashClearDueAt = dueAt;
    flashClearTimer = setTimeout(() => {
      flashClearTimer = null;
      flashClearDueAt = Infinity;
      const tickNow = performance.now();
      for (const [key, exp] of Object.entries(ctx.uiState.soldFlashUntil)) {
        const slotIndex = Number(key);
        if (tickNow >= exp) {
          delete ctx.uiState.soldFlashUntil[slotIndex];
          if (typeof document !== 'undefined') {
            document
              .querySelector(`.slot-card[data-slot-index="${slotIndex}"]`)
              ?.classList.remove('is-sold-flash');
          }
        }
      }
      scheduleSaleFlashCleanup(tickNow);
    }, delayMs);
  }

  function markSaleFlash(sales: readonly SaleEvent[] | undefined): void {
    if (!sales || sales.length === 0) return;
    const hasBigSale = sales.some((sale) => Boolean(sale.isBulk || sale.isHighValue));
    if (hasBigSale) {
      playBigSaleSound();
    } else {
      playSaleSound();
    }
    if (prefersReducedMotion()) return;

    const now = performance.now();
    let litAny = false;
    for (const sale of sales) {
      if (
        now < (ctx.uiState.soldFlashUntil[sale.slotIndex] ?? 0) ||
        now < (saleFlashCooldownUntil[sale.slotIndex] ?? 0)
      ) {
        continue;
      }
      ctx.uiState.soldFlashUntil[sale.slotIndex] = now + FX_TIMING_CONFIG.saleFlashDurationMs;
      saleFlashCooldownUntil[sale.slotIndex] =
        now + FX_TIMING_CONFIG.saleFlashDurationMs + FX_TIMING_CONFIG.saleFlashCooldownMs;
      litAny = true;
    }
    if (litAny) {
      scheduleSaleFlashCleanup(now);
    }
  }

  function spawnSaleFeedback(sales: readonly SaleEvent[] | undefined): void {
    if (!sales || sales.length === 0) return;
    if (prefersReducedMotion()) return;

    for (const sale of sales) {
      const card = document.querySelector<HTMLElement>(
        `.slot-card[data-slot-index="${sale.slotIndex}"]`
      );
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
        ? `sale-float fx-float-sale mono${sale.isHighValue ? ' is-high-value' : ''}`
        : 'sale-float mono';
      floater.textContent = isHighlight
        ? `+${formatNumber(sale.revenue)} CR!`
        : `+${formatNumber(sale.revenue)} CR`;
      const x = Math.min(window.innerWidth - 56, Math.max(56, rect.left + rect.width * 0.65));
      const y = Math.max(8, rect.top + 8);
      floater.style.left = `${x}px`;
      floater.style.top = `${y}px`;
      mountTransientFxElement(
        ctx.dom.fxLayer,
        floater,
        isHighlight ? 980 : 750,
        transientTimers
      );
    }
  }

  function animateCredits(): void {
    creditRafId = null;
    const el = document.getElementById('credits-val');
    if (!el) return;

    const diff = ctx.state.cr - ctx.uiState.displayCredits;
    if (Math.abs(diff) < 1) {
      ctx.uiState.displayCredits = ctx.state.cr;
    } else {
      ctx.uiState.displayCredits += diff * 0.2;
      creditRafId = requestAnimationFrame(animateCredits);
    }
    const nextText = formatNumber(ctx.uiState.displayCredits);
    if (el.textContent !== nextText) {
      el.textContent = nextText;
    }
  }

  function scheduleCreditsAnimation(): void {
    if (creditRafId !== null) return;
    if (Math.abs(ctx.state.cr - ctx.uiState.displayCredits) < 1) {
      ctx.uiState.displayCredits = ctx.state.cr;
      const el = document.getElementById('credits-val');
      if (el) {
        const nextText = formatNumber(ctx.uiState.displayCredits);
        if (el.textContent !== nextText) {
          el.textContent = nextText;
        }
      }
      return;
    }
    creditRafId = requestAnimationFrame(animateCredits);
  }

  function clearFx(): void {
    for (const cleanup of Array.from(transientCleanups)) {
      cleanup();
    }
    transientCleanups.clear();
    cleanupActiveGateFx = null;
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove('fx-screen-shake', 'fx-screen-shake-ending');
    }
    ctx.dom.fxLayer.innerHTML = '';
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    ctx.dom.toast.textContent = '';
    ctx.dom.toast.classList.remove('is-unlock');
    ctx.dom.toast.classList.remove('is-mutation');
    hideTopLayerPopover(ctx.dom.toast);
    ctx.dom.infoDialog?.classList?.remove?.('fx-flash-profit', 'fx-flash-use', 'fx-flash-key');
    if (flashClearTimer !== null) {
      clearTimeout(flashClearTimer);
      flashClearTimer = null;
    }
    flashClearDueAt = Infinity;
    for (const id of transientTimers) {
      clearTimeout(id);
    }
    transientTimers.clear();
    for (const key of Object.keys(saleFlashCooldownUntil)) {
      delete saleFlashCooldownUntil[Number(key)];
    }
    lastMutationBurstAt = -Infinity;
    if (creditRafId !== null) {
      cancelAnimationFrame(creditRafId);
      creditRafId = null;
    }
  }

  return {
    showToast,
    showUnlockNotice,
    triggerMutationFlash,
    spawnGateCelebrationFx,
    markSaleFlash,
    spawnSaleFeedback,
    scheduleCreditsAnimation,
    clearFx,
  };
}
