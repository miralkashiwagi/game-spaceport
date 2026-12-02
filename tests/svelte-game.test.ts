import assert from 'node:assert/strict';
import test from 'node:test';
import { buyProduct, claimMissionReward, claimSalvage, dispatchSalvage, promoteRank, rebuildCost, rebuildProduct, removeShelfProduct, repayDebt, setShelfProduct, toggleAutoOrder, upgradeFacility } from '../src/game/actions.ts';
import { GENRES, NEWS, PRODUCTS, getProduct } from '../src/game/catalog.ts';
import { canPromote, createInitialState, currentPrice, normalizeState, shelfCapacity, storageCapacity, storageUsed } from '../src/game/model.ts';
import { clearNewSave, loadGame, parseSaveFile, saveGame } from '../src/game/persistence.ts';
import { SAVE_KEY } from '../src/game/rules.ts';
import { advanceDay, processCustomer, runBusinessDay } from '../src/game/simulation.ts';

class MemoryStorage {
  private readonly values = new Map<string, string>();
  readonly reads: string[] = [];

  getItem(key: string): string | null {
    this.reads.push(key);
    return this.values.get(key) ?? null;
  }

  peek(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

test('catalog is complete and every recipe points to a known product', () => {
  assert.equal(PRODUCTS.length, 136);
  assert.deepEqual(GENRES.map((genre) => PRODUCTS.filter((product) => product.genre === genre.id).length), [34, 34, 34, 34]);
  assert.equal(new Set(PRODUCTS.map((product) => product.id)).size, PRODUCTS.length);
  for (const product of PRODUCTS) {
    assert.ok(product.name.length > 0);
    assert.ok(Number.isFinite(product.sellPrice) && product.sellPrice > 0);
    if (product.recipe) assert.ok(getProduct(product.recipe.target), `${product.id} should point to a known recipe output`);
  }
});

test('market purchase validates quantity, credits, stock, and warehouse kinds', () => {
  const state = createInitialState();
  const stock = state.marketStock.food_r1_base;
  assert.equal(buyProduct(state, 'food_r1_base', 1).ok, true);
  assert.equal(state.credits, 1970);
  assert.equal(state.marketStock.food_r1_base, stock - 1);
  assert.equal(state.inventory.food_r1_base, 1);

  assert.equal(buyProduct(state, 'food_r1_base', 0).ok, false);
  assert.equal(buyProduct(state, 'food_r1_base', 1.5).ok, false);
  assert.equal(buyProduct(state, 'missing_item', 1).ok, false);
  assert.equal(buyProduct(state, 'med_r1_base', 1).ok, true);
  assert.equal(buyProduct(state, 'arm_r1_base', 1).ok, true);
  assert.match(buyProduct(state, 'gad_r1_base', 1).message ?? '', /倉庫/);
  assert.equal(storageUsed(state), 3);

  const poor = createInitialState();
  poor.credits = 1;
  assert.match(buyProduct(poor, 'food_r1_base', 1).message ?? '', /CR/);
  assert.equal(poor.credits, 1);
});

test('wholesale requires official shop authorization and an individual sales license', () => {
  const state = createInitialState();
  state.sold.food_r1_base = 999;
  assert.match(buyProduct(state, 'food_r1_base', 1, 'wholesale').message ?? '', /正規ショップ認可後/);
  assert.equal(state.inventory.food_r1_base, undefined);

  state.phase = 2;
  state.sold.med_r1_base = 998;
  assert.match(buyProduct(state, 'med_r1_base', 1, 'wholesale').message ?? '', /999個/);
  state.sold.med_r1_base = 999;
  assert.equal(buyProduct(state, 'med_r1_base', 1, 'wholesale').ok, true);
  assert.equal(state.inventory.med_r1_base, 1);
});

test('market stock is phase-limited and the day refresh restores its daily cap', () => {
  const state = createInitialState();
  assert.equal(state.marketStock.food_r2_base, undefined);
  assert.equal(buyProduct(state, 'food_r2_base', 1).ok, false);
  state.phase = 6;
  state.marketStock = { food_r2_base: 0 };
  assert.equal(buyProduct(state, 'food_r2_base', 1).ok, false);
  advanceDay(state, () => 0.8);
  assert.ok((state.marketStock.food_r2_base ?? 0) > 0);
});

test('shelf assignment moves stock from warehouse and a deterministic customer sale updates totals', () => {
  const state = createInitialState();
  assert.equal(buyProduct(state, 'food_r1_base', 1).ok, true);
  assert.equal(setShelfProduct(state, 0, 'food_r1_base').ok, true);
  assert.equal(state.inventory.food_r1_base, undefined);
  assert.equal(state.shelf[0].quantity, 1);
  assert.equal(processCustomer(state, () => 0), true);
  assert.equal(state.shelf[0].quantity, 0);
  assert.equal(state.sold.food_r1_base, 1);
  assert.equal(state.totalSales, 36);
  assert.equal(state.credits, 2006);
  assert.equal(state.discovered.food_r1_base, true);
});

test('a business day simulates customers and advances the daily market and calendar', () => {
  const state = createInitialState();
  buyProduct(state, 'food_r1_base', 1);
  setShelfProduct(state, 0, 'food_r1_base');
  const result = runBusinessDay(state, () => 0);
  assert.equal(result.finishedDay, 1);
  assert.equal(result.nextDay, 2);
  assert.ok(result.customers > 0);
  assert.equal(state.dayRevenue, 0);
  assert.equal(state.day, 2);
  assert.equal(state.totalSales, 36);
});

test('daily report includes purchases made before opening', () => {
  const state = createInitialState();
  buyProduct(state, 'food_r1_base', 1);
  assert.equal(runBusinessDay(state, () => 0).expenses, 30);
});

test('removing a sold-out shelf never occupies a warehouse slot', () => {
  const state = createInitialState();
  state.shelf[0] = { id: 'food_r1_base', quantity: 0 };
  state.inventory = { med_r1_base: 1, arm_r1_base: 1, gad_r1_base: 1 };
  assert.equal(removeShelfProduct(state, 0).ok, true);
  assert.equal(storageUsed(state), 3);
  assert.equal(state.inventory.food_r1_base, undefined);
});

test('rebuild consumes the recipe quantity, spends energy, and can produce a mutation and byproduct', () => {
  const state = createInitialState();
  state.inventory.food_r1_mid = 3;
  state.sold.food_r1_mid = 15;
  state.facilities.scan = 3;
  assert.equal(rebuildCost(state, 'food_r1_mid'), 3);
  const result = rebuildProduct(state, 'food_r1_mid', 1, () => 0);
  assert.equal(result.ok, true);
  assert.equal(state.inventory.food_r1_mid, undefined);
  assert.equal(state.inventory.food_r1_mut, 1);
  assert.equal(state.inventory.food_g_by1, 1);
  assert.equal(state.energy, 64);
  assert.equal(state.xp, 20);
  assert.equal(rebuildProduct(state, 'food_r1_mid', 1).ok, false);
});

test('rebuilding can generate either byproduct variant', () => {
  const state = createInitialState();
  state.inventory.food_r1_base = 3;
  state.sold.food_r1_base = 10;
  const values = [0, 0.9];
  assert.equal(rebuildProduct(state, 'food_r1_base', 1, () => values.shift() ?? 0.9).ok, true);
  assert.equal(state.inventory.food_g_by2, 1);
});

test('baseline mutation chance stays nonzero and news adds chance without scanner investment', () => {
  const baseline = createInitialState();
  baseline.inventory.med_r1_mid = 3;
  baseline.sold.med_r1_mid = 15;
  baseline.mutOff = true;
  assert.equal(rebuildProduct(baseline, 'med_r1_mid', 1, () => 0.005).ok, true);
  assert.equal(baseline.inventory.med_r1_mut, 1);

  const withNews = createInitialState();
  withNews.inventory.med_r1_mid = 3;
  withNews.sold.med_r1_mid = 15;
  withNews.mutOff = true;
  withNews.newsId = 'interstellar_virus';
  assert.equal(rebuildProduct(withNews, 'med_r1_mid', 1, () => 0.105).ok, true);
  assert.equal(withNews.inventory.med_r1_mut, 1);

  const withoutNews = createInitialState();
  withoutNews.inventory.med_r1_mid = 3;
  withoutNews.sold.med_r1_mid = 15;
  withoutNews.mutOff = true;
  withoutNews.newsId = 'cargo_convoy';
  assert.equal(rebuildProduct(withoutNews, 'med_r1_mid', 1, () => 0.105).ok, true);
  assert.equal(withoutNews.inventory.med_r1_mut, undefined);
});

test('rebuild rejects missing unlocks, insufficient energy, and malformed amount without consuming material', () => {
  const state = createInitialState();
  state.inventory.food_r1_mid = 3;
  assert.equal(rebuildProduct(state, 'food_r1_mid', 1, () => 0).ok, false);
  state.sold.food_r1_mid = 15;
  state.energy = 0;
  assert.equal(rebuildProduct(state, 'food_r1_mid', 1, () => 0).ok, false);
  state.energy = 100;
  assert.equal(rebuildProduct(state, 'food_r1_mid', Number.NaN, () => 0).ok, false);
  assert.equal(state.inventory.food_r1_mid, 3);
});

test('batch rebuild requires the printer and is limited to five items per batch', () => {
  const state = createInitialState();
  state.phase = 2;
  state.energy = 100;
  state.inventory.food_r1_mid = 15;
  state.sold.food_r1_mid = 15;
  assert.equal(rebuildProduct(state, 'food_r1_mid', 5, () => 0.5).ok, false);
  assert.equal(state.inventory.food_r1_mid, 15);
  state.facilities.print = 1;
  assert.equal(rebuildProduct(state, 'food_r1_mid', 9, () => 0.5).ok, true);
  assert.equal(state.inventory.food_r1_mid, undefined);
  assert.equal(state.inventory.food_r1_final, 5);
  assert.equal(state.energy, 20);
});

test('facility upgrades expand slots and phase one locks advanced equipment', () => {
  const state = createInitialState();
  assert.equal(storageCapacity(state), 3);
  assert.equal(shelfCapacity(state), 2);
  assert.equal(upgradeFacility(state, 'shelf').ok, true);
  assert.equal(shelfCapacity(state), 3);
  assert.equal(state.shelf.length, 3);
  assert.equal(upgradeFacility(state, 'store').ok, true);
  assert.equal(storageCapacity(state), 4);
  assert.match(upgradeFacility(state, 'print').message ?? '', /ランク/);
});

test('auto-order settings remain toggleable for shelfed and out-of-stock products', () => {
  const state = createInitialState();
  state.shelf[0] = { id: 'food_r1_base', quantity: 0 };
  state.sold.food_r1_base = 100;
  assert.equal(toggleAutoOrder(state, 'food_r1_base', 'morning').ok, true);
  assert.equal(state.morningAuto.food_r1_base, true);
  assert.equal(toggleAutoOrder(state, 'food_r1_base', 'morning').ok, true);
  assert.equal(state.morningAuto.food_r1_base, false);
  assert.equal(toggleAutoOrder(state, 'food_r1_base', 'realtime').ok, false);

  state.sold.food_r1_base = 999;
  assert.equal(toggleAutoOrder(state, 'food_r1_base', 'realtime').ok, true);
  assert.equal(state.realtimeAuto.food_r1_base, true);
  state.shelf[0] = { id: null, quantity: 0 };
  assert.equal(toggleAutoOrder(state, 'food_r1_base', 'realtime').ok, true);
  assert.equal(state.realtimeAuto.food_r1_base, false);
});

test('debt repayment unlocks rank G and promotion uses the strict in-code requirements', () => {
  const state = createInitialState();
  state.credits = 15000;
  assert.equal(repayDebt(state, false).ok, true);
  assert.equal(state.debt, 9000);
  assert.equal(repayDebt(state, true).ok, true);
  assert.equal(state.phase, 2);
  assert.equal(state.debt, 0);

  state.credits = 5000;
  state.totalSales = 40000;
  for (const product of PRODUCTS.slice(0, 14)) state.discovered[product.id] = true;
  assert.equal(canPromote(state), true);
  assert.equal(promoteRank(state).ok, true);
  assert.equal(state.phase, 3);
  assert.equal(state.credits, 0);
  assert.equal(promoteRank(state).ok, false);
});

test('news price multipliers are applied and invalid news falls back safely', () => {
  const state = createInitialState();
  state.newsId = 'gourmet_fest';
  assert.equal(currentPrice(state, 'food_r1_base'), 54);
  state.newsId = 'not_a_news_event';
  assert.equal(currentPrice(state, 'food_r1_base'), 36);
  assert.equal(NEWS.length, 7);
});

test('day refresh rotates news, refreshes the trader, and resolves salvage missions', () => {
  const state = createInitialState();
  state.phase = 2;
  state.day = 3;
  state.facilities.salvage = 1;
  state.credits = 5000;
  assert.equal(dispatchSalvage(state, 'nearbyDebris').ok, true);
  advanceDay(state, () => 0);
  assert.equal(state.day, 4);
  assert.notEqual(state.newsId, 'cargo_convoy');
  assert.equal(state.traderRoute, 'e1');
  assert.ok(Object.keys(state.traderStock).length > 0);
  assert.equal(state.salvageMissions.length, 0);
  assert.equal(state.inventory.food_f_base1, 1);
});

test('trader alternates available routes and supplies the legacy stock range', () => {
  const state = createInitialState();
  state.phase = 5;
  state.day = 3;
  advanceDay(state, () => 0.9);
  assert.equal(state.traderRoute, 'e1');
  assert.ok(Object.values(state.traderStock).every((count) => count >= 6 && count <= 8));
  state.day = 7;
  advanceDay(state, () => 0);
  assert.equal(state.traderRoute, 'e2');
  assert.ok(Object.values(state.traderStock).every((count) => count >= 4 && count <= 6));
});

test('save restoration preserves sold-out shelf assignments and bounds facility levels', () => {
  const state = createInitialState();
  state.shelf[0] = { id: 'food_r1_base', quantity: 0 };
  state.facilities.scan = 999;
  state.facilities.shelf = 999;
  const restored = normalizeState(state);
  assert.deepEqual(restored.shelf[0], { id: 'food_r1_base', quantity: 0 });
  assert.equal(restored.facilities.scan, 3);
  assert.equal(restored.facilities.shelf, 4);
});

test('salvage reward goes to the recovery dock when storage is full', () => {
  const state = createInitialState();
  state.phase = 2;
  state.day = 1;
  state.facilities.salvage = 1;
  state.inventory = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  state.credits = 5000;
  dispatchSalvage(state, 'nearbyDebris');
  advanceDay(state, () => 0);
  assert.equal(state.salvageDock.food_f_base1, 1);
  assert.match(claimSalvage(state, 'food_f_base1', 1).message ?? '', /倉庫/);
  delete state.inventory.arm_r1_base;
  assert.equal(claimSalvage(state, 'food_f_base1', 1).ok, true);
  assert.equal(state.inventory.food_f_base1, 1);
  assert.equal(state.salvageMissions.length, 0);
});

test('salvage reward remains on its mission when both storage and recovery dock are full', () => {
  const state = createInitialState();
  state.day = 1;
  state.inventory = { food_r1_base: 1, med_r1_base: 1, arm_r1_base: 1 };
  state.salvageDock = Object.fromEntries(PRODUCTS.slice(0, 10).map((product) => [product.id, 1]));
  state.salvageMissions = [{ zoneId: 'nearbyDebris', arrivalDay: 2, rewardId: 'food_f_base1' }];
  advanceDay(state, () => 0);
  assert.equal(state.salvageMissions[0]?.rewardId, 'food_f_base1');
  delete state.inventory.arm_r1_base;
  assert.equal(claimMissionReward(state, 0).ok, true);
  assert.equal(state.inventory.food_f_base1, 1);
  assert.equal(state.salvageMissions.length, 0);
});

test('normalization clamps and filters untrusted save data', () => {
  const state = normalizeState({
    version: 1,
    phase: Number.POSITIVE_INFINITY,
    credits: -100,
    inventory: { food_r1_base: 5, unknown: 70, med_r1_base: 'not-a-number' },
    shelf: [{ id: 'food_r1_base', quantity: 2 }, { id: 'unknown', quantity: 90 }],
    marketStock: { food_r1_base: -4, unknown: 99 },
  });
  assert.equal(state.phase, 1);
  assert.equal(state.credits, 0);
  assert.equal(state.shelf[0].quantity, 7);
  assert.equal(state.inventory.food_r1_base, undefined);
  assert.equal(state.inventory.unknown, undefined);
  assert.equal(state.marketStock.food_r1_base, 0);
  assert.equal(state.marketStock.unknown, undefined);
});

test('normalization ignores fields from the pre-Svelte save schema', () => {
  const state = normalizeState({
    version: 1,
    phase: 4,
    cr: 5555,
    total: 7000,
    inv: { food_r1_base: 2 },
    disc: { med_r1_base: true },
    lv: { shelf: 2 },
    sat: { food: 80 },
    end: true,
    news: 'old_news',
    shelf: [{ id: 'food_r1_base', q: 5 }],
  });

  assert.equal(state.credits, 0);
  assert.equal(state.totalSales, 0);
  assert.equal(state.inventory.food_r1_base, undefined);
  assert.equal(state.discovered.med_r1_base, undefined);
  assert.equal(state.facilities.shelf, 0);
  assert.equal(state.saturation.food, 0);
  assert.equal(state.cleared, false);
  assert.notEqual(state.newsId, 'old_news');
  assert.deepEqual(state.shelf[0], { id: 'food_r1_base', quantity: 0 });
});

test('pre-Svelte save keys are ignored and old save files are rejected', () => {
  const storage = new MemoryStorage();
  const legacyKey = 'starport_rebuilder_v1';
  const legacy = JSON.stringify({ version: 5, phase: 3, cr: 5555, debt: 0, total: 7000, inv: { food_r1_base: 2 }, disc: { food_r1_base: true } });
  storage.setItem(legacyKey, legacy);
  const readsBeforeLoad = storage.reads.length;
  const fresh = loadGame(storage);
  assert.equal(fresh.state.credits, 2000);
  assert.deepEqual(storage.reads.slice(readsBeforeLoad), [SAVE_KEY]);
  assert.equal(storage.peek(legacyKey), legacy);
  assert.equal(parseSaveFile(legacy).state, null);
  assert.equal(parseSaveFile(JSON.stringify({ version: 1, phase: 3, cr: 5555, inv: { food_r1_base: 2 } })).state, null);

  clearNewSave(storage);
  assert.equal(storage.getItem(SAVE_KEY), null);
  assert.equal(storage.peek(legacyKey), legacy);
});

test('current save files round-trip state and reject mismatched versions', () => {
  assert.equal(parseSaveFile('{').state, null);
  assert.equal(parseSaveFile('{"unexpected":true}').state, null);
  const state = createInitialState();
  state.credits = 4321;
  state.day = 12;
  state.shelf[0] = { id: 'food_r1_base', quantity: 4 };
  state.facilities.scan = 2;
  state.traderRoute = 'e2';
  state.traderStock = { med_f_base1: 3 };
  state.salvageDock = { arm_r1_base: 2 };
  const parsed = parseSaveFile(JSON.stringify(state));
  assert.equal(parsed.state?.credits, 4321);
  assert.equal(parsed.state?.day, 12);
  assert.deepEqual(parsed.state?.shelf[0], { id: 'food_r1_base', quantity: 4 });
  assert.equal(parsed.state?.facilities.scan, 2);
  assert.equal(parsed.state?.traderRoute, 'e2');
  assert.equal(parsed.state?.traderStock.med_f_base1, 3);
  assert.equal(parsed.state?.salvageDock.arm_r1_base, 2);
  assert.equal(parseSaveFile(JSON.stringify({ ...state, version: 2 })).state, null);

  const storage = new MemoryStorage();
  assert.equal(saveGame(state, storage), true);
  const restored = loadGame(storage).state;
  assert.equal(restored.credits, 4321);
  assert.equal(restored.day, 12);
  assert.deepEqual(restored.shelf[0], { id: 'food_r1_base', quantity: 4 });
  assert.equal(restored.facilities.scan, 2);
  assert.equal(restored.traderRoute, 'e2');
  assert.equal(restored.traderStock.med_f_base1, 3);
  assert.equal(restored.salvageDock.arm_r1_base, 2);

  const invalidStorage = new MemoryStorage();
  const oldSave = JSON.stringify({ version: 5, phase: 3, cr: 5555, inv: { food_r1_base: 2 } });
  invalidStorage.setItem(SAVE_KEY, oldSave);
  const recovered = loadGame(invalidStorage);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.state.credits, 2000);
  assert.equal(invalidStorage.peek(SAVE_KEY), oldSave);
});