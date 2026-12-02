import { getProduct, NEWS, type Product } from './catalog.ts';
import { appendLog, canPromote, canStore, createMarketStock, currentPrice, grantProduct, isOnShelf, marketCap, shelfCapacity, storageCapacity, storageUsed, type ActionResult, type FacilityId, type GameState, type SalvageZoneId } from './model.ts';
import { FACILITIES, PHASES, SALVAGE_ZONES } from './rules.ts';

export type BuySource = 'market' | 'trader' | 'wholesale';

function fail(message: string): ActionResult {
  return { ok: false, message };
}

function success(message = ''): ActionResult {
  return { ok: true, message };
}

function addExpense(state: GameState, amount: number): void {
  state.dayExpense += amount;
}

function productCost(product: Product, source: BuySource): number {
  if (source === 'wholesale') return product.wholesalePrice;
  if (source === 'trader') return product.buyPrice;
  return product.buyPrice;
}

export function buyProduct(state: GameState, id: string, quantity: number, source: BuySource = 'market', isRunning = false): ActionResult {
  const product = getProduct(id);
  if (isRunning) return fail('営業中は操作できません');
  if (!product || !Number.isInteger(quantity) || quantity <= 0) return fail('数量または商品が不正です');
  if (product.phase > state.phase) return fail('この商品はまだ解禁されていません');

  const costPerItem = productCost(product, source);
  if (costPerItem <= 0) return fail('この仕入れ方法は利用できません');
  if (source === 'market' && product.source !== 'shop') return fail('市場仕入れ対象外です');
  if (source === 'trader' && (product.source !== 'trader' || product.id.split('_')[1] !== state.traderRoute)) return fail('行商の対象商品ではありません');
  if (source === 'wholesale' && state.phase < 2) return fail('正規ショップ認可後に卸契約を利用できます');
  if (source === 'wholesale' && (product.wholesalePrice <= 0 || product.source === 'mutation' || (state.sold[id] ?? 0) < 999)) return fail('累計販売999個で卸契約が解放されます');

  if (source === 'market') {
    const cap = marketCap(state, id);
    const stock = state.marketStock[id] ?? cap;
    if (cap <= 0 || quantity > stock) return fail(`本日の市場在庫が不足しています（残り ${stock} 個）`);
  }
  if (source === 'trader' && quantity > (state.traderStock[id] ?? 0)) return fail('行商在庫が不足しています');
  if (!canStore(state, id)) return fail('倉庫の枠がいっぱいです');
  const total = costPerItem * quantity;
  if (state.credits < total) return fail('CRが不足しています');
  if (!grantProduct(state, id, quantity)) return fail('倉庫の枠がいっぱいです');

  state.credits -= total;
  addExpense(state, total);
  if (source === 'market') state.marketStock[id] = (state.marketStock[id] ?? marketCap(state, id)) - quantity;
  if (source === 'trader') state.traderStock[id] -= quantity;
  return success(`${product.name} ×${quantity} を仕入れました`);
}

export function setShelfProduct(state: GameState, index: number, id: string | null, isRunning = false): ActionResult {
  if (isRunning) return fail('営業中は棚を変更できません');
  const slot = state.shelf[index];
  if (!slot) return fail('棚の指定が不正です');
  if (id !== null && (!getProduct(id) || (state.inventory[id] ?? 0) <= 0)) return fail('倉庫に商品がありません');

  const previous = slot.id;
  const previousQuantity = slot.quantity;
  const inventoryBefore = { ...state.inventory };
  if (previous && previousQuantity > 0) state.inventory[previous] = (state.inventory[previous] ?? 0) + previousQuantity;
  slot.id = id;
  slot.quantity = id ? (state.inventory[id] ?? 0) : 0;
  if (id) delete state.inventory[id];
  if (storageUsed(state) > storageCapacity(state)) {
    state.inventory = inventoryBefore;
    slot.id = previous;
    slot.quantity = previousQuantity;
    return fail('倉庫の枠が足りません');
  }
  return success(id ? `${getProduct(id)?.name} を陳列しました` : '商品を棚から下ろしました');
}

export function removeShelfProduct(state: GameState, index: number, discardWhenFull = false, isRunning = false): ActionResult {
  if (isRunning) return fail('営業中は棚を変更できません');
  const slot = state.shelf[index];
  if (!slot?.id) return fail('棚に商品がありません');
  const id = slot.id;
  if (slot.quantity === 0) {
    slot.id = null;
    return success();
  }
  if (!Object.hasOwn(state.inventory, id) && storageUsed(state) >= storageCapacity(state)) {
    if (!discardWhenFull) return fail('倉庫満杯: 廃棄確認が必要です');
    appendLog(state, `廃棄: ${getProduct(id)?.name} ×${slot.quantity}`);
  } else {
    state.inventory[id] = (state.inventory[id] ?? 0) + slot.quantity;
  }
  slot.id = null;
  slot.quantity = 0;
  return success();
}

export function discardProduct(state: GameState, id: string, isRunning = false): ActionResult {
  if (isRunning) return fail('営業中は操作できません');
  if (!Object.hasOwn(state.inventory, id)) return fail('倉庫に商品がありません');
  delete state.inventory[id];
  return success(`${getProduct(id)?.name} を廃棄しました`);
}

export function rebuildCost(state: GameState, id: string): number {
  const product = getProduct(id);
  const target = product?.recipe ? getProduct(product.recipe.target) : undefined;
  if (!product?.recipe || !target) return 1;
  const base = Math.max(1, Math.floor(target.sellPrice / product.sellPrice));
  const efficiency = Math.floor(Math.max(0, (state.sold[id] ?? 0) - product.recipe.unlockSold) / 100);
  return Math.max(1, base - efficiency);
}

export function rebuildProduct(state: GameState, id: string, amount: number | 'all', rng: () => number = Math.random, isRunning = false): ActionResult {
  const product = getProduct(id);
  if (isRunning) return fail('営業中は加工できません');
  if (!product?.recipe || (state.sold[id] ?? 0) < product.recipe.unlockSold) return fail('加工条件を満たしていません');
  if (amount !== 'all' && (!Number.isInteger(amount) || amount < 1)) return fail('加工回数が不正です');
  if (amount !== 1 && state.facilities.print <= 0) return fail('量子3Dプリンタの導入でまとめ加工が解放されます');
  const inStorage = state.inventory[id] ?? 0;
  const inShelf = state.shelf.find((slot) => slot.id === id);
  if (inStorage + (inShelf?.quantity ?? 0) < 1) return fail('加工素材がありません');
  if (inShelf && !inStorage) return fail('加工前に商品を棚から下ろしてください');

  const inputCost = rebuildCost(state, id);
  const energyCost = Math.max(1, Math.ceil(product.recipe.difficulty * 8 * (1 - Math.min(0.3, Math.floor(state.xp / 100) * 0.02))));
  const mutation = product.recipe.mutation;
  const scannerScale = state.mutOff ? 0.05 : [0.05, 0.5, 0.8, 1][Math.min(3, state.facilities.scan)];
  const baseRate = mutation ? mutation.rate * scannerScale : 0;
  const news = NEWS.find((entry) => entry.id === state.newsId);
  const mutationChance = Math.min(1, baseRate + (news?.mutation[product.genre] ?? 0));
  let iterations = 0;
  let normal = 0;
  let mutants = 0;
  const requested = amount === 'all' ? 10000 : Math.min(5, Math.max(1, Math.floor(amount)));

  while (iterations < requested && (state.inventory[id] ?? 0) >= inputCost && state.energy >= energyCost) {
    const emptied = state.inventory[id] === inputCost;
    const freeSlots = storageCapacity(state) - storageUsed(state) + (emptied ? 1 : 0);
    const output = mutation && rng() < mutationChance ? mutation.itemId : product.recipe.target;
    const requiredSlots = !isOnShelf(state, output) && !Object.hasOwn(state.inventory, output) ? 1 : 0;
    if (requiredSlots > freeSlots) break;

    state.energy -= energyCost;
    state.inventory[id] -= inputCost;
    if (state.inventory[id] <= 0) delete state.inventory[id];
    if (!grantProduct(state, output, 1)) break;
    if (output === mutation?.itemId) mutants += 1;
    else normal += 1;
    iterations += 1;
    state.xp += product.recipe.difficulty * 10;

    if (rng() < [0.2, 0.23, 0.27, 0.3][Math.min(3, state.facilities.scan)]) {
      const variant = rng() < 0.5 ? 1 : 2;
      const byproduct = getProduct(`${product.genre}_g_by${variant}`);
      if (byproduct) grantProduct(state, byproduct.id, 1);
    }
  }
  if (!iterations) return fail(state.energy < energyCost ? `EN不足（必要 ${energyCost}）` : '倉庫容量または加工素材が不足しています');
  appendLog(state, `加工: ${product.name} ×${iterations * inputCost} → ${normal}個 / 変異 ${mutants}個`, mutants ? 'mutation' : 'system');
  return success(`加工 ${iterations} 回 / EN −${iterations * energyCost}`);
}

export function upgradeFacility(state: GameState, id: FacilityId, isRunning = false): ActionResult {
  if (isRunning) return fail('営業中は設備を強化できません');
  const facility = FACILITIES.find((entry) => entry.id === id);
  if (!facility) return fail('設備が見つかりません');
  const level = state.facilities[id];
  const cost = facility.costs[level];
  if (cost === undefined) return fail('この設備は最大レベルです');
  if (state.phase === 1 ? !(facility.maxPhase1 && level === 0) : state.phase < (facility.unlock ?? 2)) return fail('必要ランクに到達すると解禁されます');
  if (state.credits < cost) return fail('CRが不足しています');
  state.credits -= cost;
  state.facilities[id] += 1;
  if (id === 'shelf') state.shelf.push({ id: null, quantity: 0 });
  addExpense(state, cost);
  appendLog(state, `設備投資: ${facility.name} Lv${state.facilities[id]}`, 'unlock');
  return success(`${facility.name} を強化しました`);
}

export function repayDebt(state: GameState, payAll: boolean, isRunning = false): ActionResult {
  if (isRunning || state.phase !== 1 || state.debt <= 0) return fail('返済できません');
  const amount = payAll ? state.debt : Math.min(1000, state.debt);
  if (state.credits < amount) return fail('CRが不足しています');
  state.credits -= amount;
  state.debt -= amount;
  if (state.debt === 0) {
    state.phase = 2;
    state.marketStock = createMarketStock(state.phase);
    appendLog(state, '借金完済！正規ショップ認可（ランクG）', 'unlock');
  }
  return success(`借金を ${amount.toLocaleString()} CR 返済しました`);
}

export function promoteRank(state: GameState, isRunning = false): ActionResult {
  if (isRunning || !canPromote(state)) return fail('昇格条件を満たしていません');
  const phase = PHASES[state.phase - 1];
  if (phase.kind !== 'exam') return fail('昇格審査はありません');
  state.credits -= phase.fee;
  state.phase += 1;
  state.marketStock = { ...state.marketStock, ...createMarketStock(state.phase) };
  appendLog(state, `${PHASES[state.phase - 1].rank} に昇格しました`, 'unlock');
  return success(`${PHASES[state.phase - 1].rank} に昇格しました`);
}

export function buyInterstellarRoute(state: GameState, isRunning = false): ActionResult {
  const cost = PHASES[7].price;
  if (isRunning || state.phase !== 8 || state.cleared || state.credits < cost) return fail('交易ルート買収の条件を満たしていません');
  state.credits -= cost;
  state.cleared = true;
  state.marketStock = createMarketStock(8, true);
  appendLog(state, '星間交易ルートを買収！エンドレス営業へ', 'unlock');
  return success('ゲームクリア！星間交易オーナーになりました');
}

export function dispatchSalvage(state: GameState, zoneId: SalvageZoneId, isRunning = false): ActionResult {
  const zone = SALVAGE_ZONES.find((entry) => entry.id === zoneId);
  if (!zone || isRunning || state.phase < 2 || state.facilities.salvage < zone.level) return fail('この宙域への派遣条件を満たしていません');
  if (state.salvageMissions.length >= Math.min(3, state.facilities.salvage)) return fail('派遣枠がいっぱいです');
  if (state.credits < zone.cost) return fail('派遣費用が不足しています');
  state.credits -= zone.cost;
  addExpense(state, zone.cost);
  state.salvageMissions.push({ zoneId, arrivalDay: state.day + 1, rewardId: null });
  appendLog(state, `サルベージ派遣: ${zone.name}（Day ${state.day + 1} 到着）`);
  return success('サルベージを派遣しました');
}

export function claimSalvage(state: GameState, id: string, quantity: number): ActionResult {
  const available = state.salvageDock[id] ?? 0;
  if (!getProduct(id) || !Number.isInteger(quantity) || quantity <= 0 || quantity > available) return fail('受け取り数量が不正です');
  if (!canStore(state, id)) return fail('倉庫の枠がいっぱいです');
  grantProduct(state, id, quantity);
  state.salvageDock[id] -= quantity;
  if (state.salvageDock[id] <= 0) delete state.salvageDock[id];
  return success('回収品を倉庫へ移しました');
}

export function claimMissionReward(state: GameState, index: number): ActionResult {
  const mission = state.salvageMissions[index];
  if (!mission?.rewardId) return fail('受け取り待ちの回収品がありません');
  if (!canStore(state, mission.rewardId)) return fail('倉庫の枠がいっぱいです');
  grantProduct(state, mission.rewardId, 1);
  state.salvageMissions.splice(index, 1);
  return success(`${getProduct(mission.rewardId)?.name} を倉庫へ移しました`);
}

export function toggleAutoOrder(state: GameState, id: string, mode: 'morning' | 'realtime'): ActionResult {
  const product = getProduct(id);
  if (!product || !product.autoBuyPrice || product.source === 'trader' || product.source === 'salvage' || product.source === 'mutation') return fail('自動仕入れ対象外です');
  if ((state.sold[id] ?? 0) < (mode === 'morning' ? 100 : 999)) return fail('販売数条件を満たしていません');
  const target = mode === 'morning' ? state.morningAuto : state.realtimeAuto;
  target[id] = !target[id];
  return success('自動仕入れ設定を変更しました');
}

export function toggleFacility(state: GameState, id: 'scan' | 'drone'): ActionResult {
  if (state.facilities[id] <= 0) return fail('設備が設置されていません');
  if (id === 'scan') state.mutOff = !state.mutOff;
  else state.droneOff = !state.droneOff;
  return success('設備の稼働設定を変更しました');
}

export function resolveMarketRefresh(state: GameState): void {
  state.marketStock = createMarketStock(state.phase, state.cleared);
}

export function canBuyFromMarket(state: GameState, id: string): boolean {
  const product = getProduct(id);
  return Boolean(product && product.source === 'shop' && product.phase <= state.phase && marketCap(state, id) > 0);
}

export function storeItem(state: GameState, id: string): boolean {
  return grantProduct(state, id, 1);
}

export function saleValue(state: GameState, id: string): number {
  return currentPrice(state, id);
}

export { shelfCapacity, storageCapacity };