import { ITEMS } from '../src/data/registry.ts';
import { getStorageCapacity, getStorageUsed } from '../src/engine/selectors.ts';
import { createDefaultState } from '../src/engine/state.ts';
import type { GameState, RngFn, StorageLike, UiState } from '../src/types.ts';

export function createUiState(overrides: Partial<UiState> = {}): UiState {
  return {
    prepTab: 'shop',
    marketVenue: 'lobby',
    lastMarketVisitDay: null,
    salvageOpenZone: null,
    drawerOpen: false,
    dexFilter: 'all',
    sourceFilter: 'all',
    analysisFilter: 'all',
    resetArmed: false,
    displayCredits: 1000,
    lastDaySummary: null,
    soldFlashUntil: {},
    muted: false,
    ...overrides,
  };
}

export interface MockDialogOptions {
  readonly withInnerScroll?: boolean;
}

export function createMockDialog(options: MockDialogOptions = {}) {
  const innerMock = options.withInnerScroll ? { scrollTop: 0 } : null;
  const dialogState = {
    open: false,
    innerHTML: '',
    scrollTop: 0,
    dataset: {} as Record<string, string>,
    innerMock,
    parentElement: {
      setAttribute() {},
      style: {} as Record<string, string>,
    },
    showModal() {
      dialogState.open = true;
    },
    close() {
      dialogState.open = false;
    },
    querySelector(selector: string) {
      if (innerMock && (selector === '.dialog-inner' || selector === '.drawer-inner')) {
        return innerMock;
      }
      return null;
    },
  };
  return dialogState;
}

export function createMockClassListTarget() {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  return {
    classes,
    attrs,
    dataset: {} as Record<string, string>,
    tabIndex: -1,
    title: '',
    hidden: false,
    innerHTML: '',
    parentElement: {
      setAttribute() {},
      style: {} as Record<string, string>,
      classList: { contains: () => false },
      hidden: false,
    },
    classList: {
      toggle(name: string, force?: boolean) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return force;
      },
      add(...names: string[]) {
        for (const name of names) classes.add(name);
      },
      contains(name: string) {
        return classes.has(name);
      },
      remove(...names: string[]) {
        for (const name of names) classes.delete(name);
      },
    },
    setAttribute(k: string, v: string) {
      attrs.set(k, v);
    },
  };
}

export function createSequenceRng(values: readonly number[], fallback = 0.5): RngFn {
  let index = 0;
  return () => {
    if (index < values.length) {
      const val = values[index];
      index += 1;
      return val;
    }
    return fallback;
  };
}

export function createMulberry32(seed: number): RngFn {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

export function fillShelfAndStorage(
  state: GameState = createDefaultState(),
  fillerPrefix = 'med_r1'
): void {
  const fillers = ITEMS.filter(
    (item) => item.id !== `${fillerPrefix}_base` && item.id !== 'food_g_base'
  );
  let idx = 0;
  for (let i = 0; i < state.shelf.length; i += 1) {
    if (state.shelf[i].id === null) {
      state.shelf[i] = { id: fillers[idx].id, q: 1 };
      idx += 1;
    }
  }
  const cap = getStorageCapacity(state);
  while (getStorageUsed(state) < cap && idx < fillers.length) {
    const id = fillers[idx].id;
    idx += 1;
    if (!state.shelf.some((s) => s.id === id) && !(id in state.inv)) {
      state.inv[id] = 1;
    }
  }
}
