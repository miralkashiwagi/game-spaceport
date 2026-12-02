import { getProduct, GENRES, NEWS, PRODUCTS, type GenreId } from './catalog.ts';
import { appendLog, createMarketStock, currentPrice, grantProduct, type GameState, type SalvageZoneId } from './model.ts';
import { BASE_ENERGY, PHASES, SALVAGE_ZONES } from './rules.ts';

export interface DaySummary {
  finishedDay: number;
  nextDay: number;
  customers: number;
  sales: number;
  revenue: number;
  expenses: number;
}

function randomUnit(rng: () => number): number {
  const value = Number(rng());
  return Number.isFinite(value) ? Math.min(1 - Number.EPSILON, Math.max(0, value)) : 0;
}

function turnoverMultiplier(state: GameState, genre: GenreId): number {
  return NEWS.find((news) => news.id === state.newsId)?.turnover[genre] ?? 1;
}

function turnover(state: GameState, genre: GenreId): number {
  return Math.max(0.3, 1 - (state.saturation[genre] ?? 0) * 0.007) * turnoverMultiplier(state, genre);
}

function refreshShelf(state: GameState, slot: GameState['shelf'][number]): void {
  if (state.droneOff || state.facilities.drone <= 0 || !slot.id || slot.quantity > 0) return;
  const current = getProduct(slot.id);
  if (!current) return;
  const candidate = Object.entries(state.inventory)
    .map(([id, quantity]) => ({ item: getProduct(id), quantity }))
    .filter((entry) => entry.item && entry.item.genre === current.genre && entry.item.id !== current.id)
    .sort((a, b) => currentPrice(state, b.item!.id) - currentPrice(state, a.item!.id))[0];
  if (candidate?.item) {
    slot.id = candidate.item.id;
    slot.quantity = candidate.quantity;
    delete state.inventory[candidate.item.id];
    appendLog(state, `ドローン入替: ${current.name} → ${candidate.item.name}`);
  }
}

function autoOrder(state: GameState): void {
  for (const slot of state.shelf) {
    const id = slot.id;
    if (!id) continue;
    const product = getProduct(id);
    if (!product || !product.autoBuyPrice) continue;
    if (state.morningAuto[id] && (state.sold[id] ?? 0) >= 100 && slot.quantity < 20) {
      const quantity = Math.min(20 - slot.quantity, Math.floor(state.credits / product.autoBuyPrice));
      if (quantity > 0) {
        const cost = quantity * product.autoBuyPrice;
        slot.quantity += quantity;
        state.credits -= cost;
        state.dayExpense += cost;
        appendLog(state, `朝補充: ${product.name} ×${quantity}`);
      }
    }
  }
}

export function processCustomer(state: GameState, rng: () => number = Math.random): boolean {
  const available = state.shelf.filter((slot) => slot.id && slot.quantity > 0);
  if (!available.length) return false;
  const weights = available.map((slot) => {
    const product = getProduct(slot.id!);
    return product ? turnover(state, product.genre) * product.turnover : 0;
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (!totalWeight) return false;
  let selection = randomUnit(rng) * totalWeight;
  let chosen = available[0];
  for (let index = 0; index < available.length; index += 1) {
    selection -= weights[index];
    if (selection <= 0) {
      chosen = available[index];
      break;
    }
  }

  const product = getProduct(chosen.id!);
  if (!product) return false;
  const probability = Math.min(1, (0.9 + state.facilities.mkt * 0.04) * turnover(state, product.genre) * Math.pow(product.turnover, 0.4));
  if (randomUnit(rng) > probability) return false;
  const phase = PHASES[state.phase - 1];
  const quantity = Math.min(chosen.quantity, 1 + Math.floor(randomUnit(rng) * phase.maxPurchase));
  const revenue = currentPrice(state, product.id) * quantity;
  chosen.quantity -= quantity;
  state.credits += revenue;
  state.totalSales += revenue;
  state.dayRevenue += revenue;
  state.sold[product.id] = (state.sold[product.id] ?? 0) + quantity;
  state.discovered[product.id] = true;

  for (const genre of GENRES) {
    state.saturation[genre.id] = genre.id === product.genre
      ? Math.min(100, state.saturation[genre.id] + 1.5 * quantity)
      : Math.max(0, state.saturation[genre.id] - quantity);
  }
  appendLog(state, `${product.name} ×${quantity}  +${revenue.toLocaleString()} CR`);
  if ((state.sold[product.id] ?? 0) === product.recipe?.unlockSold) appendLog(state, `${product.name} の加工が解放されました`, 'unlock');

  if (state.realtimeAuto[product.id] && (state.sold[product.id] ?? 0) >= 999 && chosen.quantity < 10 && product.autoBuyPrice) {
    const restock = Math.min(20 - chosen.quantity, Math.floor(state.credits / product.autoBuyPrice));
    if (restock > 0) {
      const cost = restock * product.autoBuyPrice;
      chosen.quantity += restock;
      state.credits -= cost;
      state.dayExpense += cost;
    }
  }
  if (!chosen.quantity) refreshShelf(state, chosen);
  return true;
}

function rollReward(zoneId: SalvageZoneId, rng: () => number): string | null {
  const zone = SALVAGE_ZONES.find((entry) => entry.id === zoneId);
  if (!zone) return null;
  const outcomes = ['base1', 'base2', 'legacy', 'processed', 'final', 'mutation', 'none'] as const;
  let roll = randomUnit(rng);
  let outcome: (typeof outcomes)[number] = 'none';
  for (let index = 0; index < zone.weights.length; index += 1) {
    roll -= zone.weights[index];
    if (roll < 0) {
      outcome = outcomes[index];
      break;
    }
  }
  if (outcome === 'none') return null;
  const genre = GENRES[Math.floor(randomUnit(rng) * GENRES.length)].id;
  const suffix = {
    base1: 'f_base1',
    base2: 'f_base2',
    legacy: 'g_by1',
    processed: 'f_mid',
    final: 'f_final',
    mutation: 'f_mut',
  }[outcome];
  return PRODUCTS.find((product) => product.id === `${genre}_${suffix}`)?.id ?? null;
}

function resolveSalvage(state: GameState, rng: () => number): void {
  const pending = [];
  for (const mission of state.salvageMissions) {
    if (mission.arrivalDay > state.day) {
      pending.push(mission);
      continue;
    }
    const rewardId = mission.rewardId ?? rollReward(mission.zoneId, rng);
    if (!rewardId) {
      appendLog(state, 'サルベージ帰還: 回収品はありませんでした');
      continue;
    }
    if (grantProduct(state, rewardId, 1)) {
      appendLog(state, `サルベージ回収: ${getProduct(rewardId)?.name}`, 'unlock');
    } else if (Object.hasOwn(state.salvageDock, rewardId) || Object.keys(state.salvageDock).length < 10) {
      state.salvageDock[rewardId] = (state.salvageDock[rewardId] ?? 0) + 1;
      appendLog(state, `サルベージ回収品を一時ドックへ: ${getProduct(rewardId)?.name}`, 'unlock');
    } else {
      pending.push({ ...mission, rewardId });
      appendLog(state, 'サルベージ回収品を保管できません。倉庫枠を空けてください');
    }
  }
  state.salvageMissions = pending;
}

function refreshTrader(state: GameState, rng: () => number): void {
  state.traderRoute = null;
  state.traderStock = {};
  if (state.day % 4 !== 0 || state.phase < 2) return;
  state.traderVisits += 1;
  const route: 'e1' | 'e2' = state.phase >= 5 && state.traderVisits % 2 === 0 ? 'e2' : 'e1';
  state.traderRoute = route;
  for (const product of PRODUCTS.filter((entry) => entry.source === 'trader' && entry.id.split('_')[1] === route && entry.phase <= state.phase)) {
    state.traderStock[product.id] = (route === 'e1' ? 6 : 4) + Math.floor(randomUnit(rng) * 3);
  }
  appendLog(state, `定期行商が入港しました（${route.toUpperCase()}路線）`, 'news');
}

export function advanceDay(state: GameState, rng: () => number = Math.random): void {
  const finishedDay = state.day;
  state.saturation = Object.fromEntries(GENRES.map((genre) => [genre.id, Math.max(0, state.saturation[genre.id] - 30)])) as GameState['saturation'];
  state.energy = BASE_ENERGY[state.phase - 1] + state.facilities.reactor * 20;
  state.day += 1;
  state.dayRevenue = 0;
  state.dayExpense = 0;
  state.marketStock = createMarketStock(state.phase, state.cleared);
  appendLog(state, `Day ${finishedDay} 営業終了`, 'system');

  if ((state.day - 1) % 3 === 0) {
    const options = NEWS.filter((news) => news.id !== state.newsId);
    state.newsId = options[Math.floor(randomUnit(rng) * options.length)].id;
    appendLog(state, `銀河ニュース: ${NEWS.find((news) => news.id === state.newsId)?.text}`, 'news');
  }
  refreshTrader(state, rng);
  resolveSalvage(state, rng);
}

export function runBusinessDay(state: GameState, rng: () => number = Math.random): DaySummary {
  const openingDay = state.day;
  autoOrder(state);
  const phase = PHASES[state.phase - 1];
  const baseCustomers = state.cleared ? 60 : phase.customers;
  const customers = Math.max(1, Math.round(baseCustomers * (1 + state.facilities.mkt * 0.15) * (0.8 + randomUnit(rng) * 0.4)));
  const startingSales = Object.values(state.sold).reduce((sum, count) => sum + count, 0);
  for (let index = 0; index < customers; index += 1) processCustomer(state, rng);
  const revenue = state.dayRevenue;
  const expenses = state.dayExpense;
  const sales = Object.values(state.sold).reduce((sum, count) => sum + count, 0) - startingSales;
  advanceDay(state, rng);
  return { finishedDay: openingDay, nextDay: state.day, customers, sales, revenue, expenses };
}