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

export interface FxController {
  showToast(message: string, tone?: 'default' | 'unlock'): void;
  showUnlockNotice(notice: ItemUnlockNotice): void;
  triggerMutationFlash(kind: MutationKind, itemId: string, slotIndex?: number): void;
  spawnGateCelebrationFx(isEnding: boolean): void;
  markSaleFlash(sales: readonly SaleEvent[] | undefined): void;
  spawnSaleFeedback(sales: readonly SaleEvent[] | undefined): void;
  scheduleCreditsAnimation(): void;
  clearFx(): void;
}

export function prefersReducedMotion(): boolean {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export function getDominantMutationKind(kinds?: readonly MutationKind[]): MutationKind {
  if (kinds?.includes('key')) return 'key';
  if (kinds?.includes('use')) return 'use';
  return 'profit';
}

function mountTransientFxElement(
  fxLayer: HTMLElement,
  el: HTMLElement,
  timeoutMs: number
): void {
  fxLayer.appendChild(el);
  let removed = false;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    el.remove();
  };
  el.addEventListener('animationend', cleanup, { once: true });
  setTimeout(cleanup, timeoutMs);
}

function applyTransientFlashClass(
  el: HTMLElement | null | undefined,
  className: string,
  ms = 780
): void {
  if (!el) return;
  el.classList.remove('fx-flash-profit', 'fx-flash-use', 'fx-flash-key');
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => {
    el.classList.remove(className);
  }, ms);
}

export function createFxController(ctx: AppContext): FxController {
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let flashClearTimer: ReturnType<typeof setTimeout> | null = null;
  let creditRafId: number | null = null;

  function showToast(message: string, tone: 'default' | 'unlock' = 'default'): void {
    if (!message) return;
    ctx.dom.toast.classList.toggle('is-unlock', tone === 'unlock');
    ctx.dom.toast.textContent = message;
    if (toastTimer !== null) clearTimeout(toastTimer);
    const duration =
      tone === 'unlock' ? UI_CONFIG.unlockToastDurationMs : UI_CONFIG.toastDurationMs;
    toastTimer = setTimeout(() => {
      ctx.dom.toast.textContent = '';
      ctx.dom.toast.classList.remove('is-unlock');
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
      applyTransientFlashClass(
        ctx.dom.infoDialog.querySelector<HTMLElement>('.dialog-inner'),
        flashClass,
        850
      );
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
    mountTransientFxElement(ctx.dom.fxLayer, burst, 750);
  }

  function spawnGateCelebrationFx(isEnding: boolean): void {
    if (prefersReducedMotion()) return;
    const ring = document.createElement('div');
    ring.className = isEnding ? 'fx-gate-celebrate is-ending' : 'fx-gate-celebrate';
    mountTransientFxElement(ctx.dom.fxLayer, ring, 1100);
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
      ctx.uiState.soldFlashUntil[sale.slotIndex] = until;
    }
    if (flashClearTimer !== null) clearTimeout(flashClearTimer);
    flashClearTimer = setTimeout(() => {
      const now = performance.now();
      let anyActive = false;
      for (const [key, exp] of Object.entries(ctx.uiState.soldFlashUntil)) {
        if (now >= exp) {
          delete ctx.uiState.soldFlashUntil[Number(key)];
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
        ? `sale-float fx-float-sale mono${sale.isHighValue ? ' is-high-value' : ''}${sale.isBulk ? ' is-bulk' : ''}`
        : 'sale-float mono';
      floater.textContent = isHighlight
        ? `+${formatNumber(sale.revenue)} CR!`
        : `+${formatNumber(sale.revenue)} CR`;
      const x = Math.min(window.innerWidth - 56, Math.max(56, rect.left + rect.width * 0.65));
      const y = Math.max(8, rect.top + 8);
      floater.style.left = `${x}px`;
      floater.style.top = `${y}px`;
      mountTransientFxElement(ctx.dom.fxLayer, floater, isHighlight ? 980 : 750);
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
    ctx.dom.fxLayer.innerHTML = '';
    if (flashClearTimer !== null) {
      clearTimeout(flashClearTimer);
      flashClearTimer = null;
    }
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
