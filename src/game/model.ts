import { GENRES, NEWS, PRODUCTS, getProduct, type GenreId } from './catalog.ts';
import { BASE_ENERGY, FACILITIES, FACILITY_TOGGLE_DEFAULTS, INITIAL, PHASES, SAVE_VERSION } from './rules.ts';

export type FacilityId = 'shelf' | 'store' | 'print' | 'scan' | 'drone' | 'reactor' | 'mkt' | 'salvage';
export type SalvageZoneId = 'nearbyDebris' | 'derelictResearch' | 'deepRuin';

export interface ShelfSlot {
  id: string | null;
  quantity: number;
}

export interface LogEntry {
  text: string;
  tone: 'system' | 'unlock' | 'mutation' | 'news';
}

export interface SalvageMission {
  zoneId: SalvageZoneId;
  arrivalDay: number;
  rewardId: string | null;
}

export interface GameState {
  version: number;
  day: number;
  credits: number;
  debt: number;
  phase: number;
  cleared: boolean;
  totalSales: number;
  inventory: Record<string, number>;
  discovered: Record<string, true>;
  sold: Record<string, number>;
  shelf: ShelfSlot[];
  facilities: Record<FacilityId, number>;
  saturation: Record<GenreId, number>;
  newsId: string;
  log: LogEntry[];
  marketStock: Record<string, number>;
  traderRoute: 'e1' | 'e2' | null;
  traderStock: Record<string, number>;
  traderVisits: number;
  salvageMissions: SalvageMission[];
  salvageDock: Record<string, number>;
  energy: number;
  xp: number;
  dayRevenue: number;
  dayExpense: number;
  mutOff: boolean;
  droneOff: boolean;
  morningAuto: Record<string, boolean>;
  realtimeAuto: Record<string, boolean>;
}

export interface ActionResult {
  ok: boolean;
  message?: string;
}

const facilityIds: FacilityId[] = ['shelf', 'store', 'print', 'scan', 'drone', 'reactor', 'mkt', 'salvage'];
const genreIds = GENRES.map((genre) => genre.id);
const defaultFacilityLevels = (): Record<FacilityId, number> => ({
  shelf: 0,
  store: 0,
  print: 0,
  scan: 0,
  drone: 0,
  reactor: 0,
  mkt: 0,
  salvage: 0,
});

function safeCount(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(1_000_000_000, Math.floor(parsed))) : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function marketCap(state: Pick<GameState, 'phase' | 'cleared'>, id: string): number {
  const group = id.split('_')[1];
  const config = state.cleared
    ? { r1: 50, special: 25, r2: 10 }
    : PHASES[Math.max(0, Math.min(7, state.phase - 1))].caps;
  if (group === 'r2') return config.r2;
  if (group === 'sp') return config.special;
  return config.r1;
}

export function createMarketStock(phase: number, cleared = false): Record<string, number> {
  const stock: Record<string, number> = {};
  for (const product of PRODUCTS) {
    if (product.source === 'shop' && product.phase <= phase) {
      const state = { phase, cleared };
      stock[product.id] = marketCap(state, product.id);
    }
  }
  return stock;
}

export function createInitialState(): GameState {
  const state: GameState = {
    version: SAVE_VERSION,
    day: 1,
    credits: INITIAL.credits,
    debt: INITIAL.debt,
    phase: INITIAL.phase,
    cleared: false,
    totalSales: 0,
    inventory: {},
    discovered: {},
    sold: {},
    shelf: Array.from({ length: INITIAL.shelfSlots }, () => ({ id: null, quantity: 0 })),
    facilities: defaultFacilityLevels(),
    saturation: Object.fromEntries(genreIds.map((id) => [id, 0])) as Record<GenreId, number>,
    newsId: INITIAL.news,
    log: [],
    marketStock: {},
    traderRoute: null,
    traderStock: {},
    traderVisits: 0,
    salvageMissions: [],
    salvageDock: {},
    energy: BASE_ENERGY[0],
    xp: 0,
    dayRevenue: 0,
    dayExpense: 0,
    ...FACILITY_TOGGLE_DEFAULTS,
    morningAuto: {},
    realtimeAuto: {},
  };
  state.marketStock = createMarketStock(state.phase);
  appendLog(state, '銀河ニュース: 長距離貨物船団が寄港！【食品・機械類】回転率2倍', 'news');
  appendLog(state, 'まずは市場で仕入れ、陳列棚に並べましょう。', 'system');
  return state;
}

export function normalizeState(raw: unknown): GameState {
  const defaults = createInitialState();
  if (!isRecord(raw)) return defaults;

  const phase = Math.max(1, Math.min(8, safeCount(raw.phase, 1) || 1));
  const levelsRaw = isRecord(raw.facilities) ? raw.facilities : {};
  const facilities = defaultFacilityLevels();
  for (const id of facilityIds) facilities[id] = Math.min(FACILITIES.find((facility) => facility.id === id)?.costs.length ?? 0, safeCount(levelsRaw[id]));

  const inputInventory = raw.inventory;
  const inventory: Record<string, number> = {};
  if (isRecord(inputInventory)) {
    for (const [id, value] of Object.entries(inputInventory)) {
      const count = safeCount(value);
      if (getProduct(id) && count > 0) inventory[id] = count;
    }
  }

  const discoveredInput = raw.discovered;
  const discovered: Record<string, true> = {};
  if (isRecord(discoveredInput)) {
    for (const id of Object.keys(discoveredInput)) if (getProduct(id)) discovered[id] = true;
  }
  for (const id of Object.keys(inventory)) discovered[id] = true;

  const soldInput = raw.sold;
  const sold: Record<string, number> = {};
  if (isRecord(soldInput)) {
    for (const [id, value] of Object.entries(soldInput)) {
      const count = safeCount(value);
      if (getProduct(id) && count > 0) sold[id] = count;
    }
  }

  const saturationInput = raw.saturation;
  const saturation = Object.fromEntries(genreIds.map((id) => [
    id,
    isRecord(saturationInput) ? Math.max(0, Math.min(100, Number(saturationInput[id]) || 0)) : 0,
  ])) as Record<GenreId, number>;

  const shelfInput = raw.shelf;
  const shelfCount = Math.min(6, INITIAL.shelfSlots + facilities.shelf);
  const shelf = Array.isArray(shelfInput)
    ? shelfInput.slice(0, shelfCount).map((value) => {
        const slot = isRecord(value) ? value : {};
        const id = typeof slot.id === 'string' && getProduct(slot.id) ? slot.id : null;
        const quantity = safeCount(slot.quantity);
        return { id, quantity: id ? quantity : 0 };
      })
    : [];
  while (shelf.length < shelfCount) shelf.push({ id: null, quantity: 0 });
  for (const slot of shelf) {
    if (slot.id) discovered[slot.id] = true;
    if (slot.id && inventory[slot.id]) {
      slot.quantity += inventory[slot.id];
      delete inventory[slot.id];
      discovered[slot.id] = true;
    }
  }

  const normalized: GameState = {
    ...defaults,
    version: SAVE_VERSION,
    day: Math.max(1, safeCount(raw.day, 1)),
    credits: safeCount(raw.credits),
    debt: safeCount(raw.debt, INITIAL.debt),
    phase,
    cleared: Boolean(raw.cleared),
    totalSales: safeCount(raw.totalSales),
    inventory,
    discovered,
    sold,
    shelf,
    facilities,
    saturation,
    newsId: typeof raw.newsId === 'string' ? raw.newsId : INITIAL.news,
    log: Array.isArray(raw.log)
      ? raw.log.slice(-100).flatMap((entry): LogEntry[] => {
          if (!isRecord(entry)) return [];
          const text = typeof entry.text === 'string' ? entry.text : '';
          if (!text) return [];
          const tone = entry.tone;
          return [{ text: text.slice(0, 400), tone: tone === 'news' || tone === 'unlock' || tone === 'mutation' ? tone : 'system' }];
        })
      : defaults.log,
    marketStock: isRecord(raw.marketStock)
      ? Object.fromEntries(Object.entries(raw.marketStock).filter(([id]) => getProduct(id)).map(([id, value]) => [id, safeCount(value)]))
      : createMarketStock(phase, Boolean(raw.cleared)),
    traderRoute: raw.traderRoute === 'e1' || raw.traderRoute === 'e2'
      ? raw.traderRoute
      : null,
    traderStock: {},
    traderVisits: safeCount(raw.traderVisits),
    salvageMissions: Array.isArray(raw.salvageMissions)
      ? raw.salvageMissions.flatMap((mission): SalvageMission[] => {
          if (!isRecord(mission) || !['nearbyDebris', 'derelictResearch', 'deepRuin'].includes(String(mission.zoneId))) return [];
          const rewardId = typeof mission.rewardId === 'string' ? mission.rewardId : null;
          return [{ zoneId: mission.zoneId as SalvageZoneId, arrivalDay: Math.max(1, safeCount(mission.arrivalDay, 1)), rewardId: rewardId && getProduct(rewardId) ? rewardId : null }];
        }).slice(0, 3)
      : [],
    salvageDock: {},
    energy: Math.min(BASE_ENERGY[phase - 1] + facilities.reactor * 20, safeCount(raw.energy, BASE_ENERGY[phase - 1])),
    xp: safeCount(raw.xp),
    dayRevenue: safeCount(raw.dayRevenue),
    dayExpense: safeCount(raw.dayExpense),
    mutOff: Boolean(raw.mutOff),
    droneOff: Boolean(raw.droneOff),
    morningAuto: isRecord(raw.morningAuto) ? raw.morningAuto as Record<string, boolean> : {},
    realtimeAuto: isRecord(raw.realtimeAuto) ? raw.realtimeAuto as Record<string, boolean> : {},
  };

  const traderData = isRecord(raw.traderStock) ? raw.traderStock : {};
  if (isRecord(traderData)) {
    for (const [id, value] of Object.entries(traderData)) if (getProduct(id) && safeCount(value) > 0) normalized.traderStock[id] = safeCount(value);
  }
  const dockData = isRecord(raw.salvageDock) ? raw.salvageDock : {};
  for (const [id, value] of Object.entries(dockData)) if (getProduct(id) && safeCount(value) > 0) normalized.salvageDock[id] = safeCount(value);
  return normalized;
}

export function appendLog(state: GameState, text: string, tone: LogEntry['tone'] = 'system'): void {
  state.log.push({ text, tone });
  if (state.log.length > 100) state.log.splice(0, state.log.length - 100);
}

export function storageUsed(state: GameState): number {
  return Object.keys(state.inventory).length;
}

export function storageCapacity(state: GameState): number {
  return Math.min(28, INITIAL.warehouseSlots + state.facilities.store);
}

export function shelfCapacity(state: GameState): number {
  return Math.min(6, INITIAL.shelfSlots + state.facilities.shelf);
}

export function isOnShelf(state: GameState, id: string): boolean {
  return state.shelf.some((slot) => slot.id === id);
}

export function canStore(state: GameState, id: string): boolean {
  return isOnShelf(state, id) || Object.hasOwn(state.inventory, id) || storageUsed(state) < storageCapacity(state);
}

export function grantProduct(state: GameState, id: string, quantity: number): boolean {
  const product = getProduct(id);
  if (!product || !Number.isInteger(quantity) || quantity <= 0 || !canStore(state, id)) return false;
  const slot = state.shelf.find((entry) => entry.id === id);
  if (slot) slot.quantity += quantity;
  else state.inventory[id] = (state.inventory[id] ?? 0) + quantity;
  state.discovered[id] = true;
  return true;
}

export function currentPrice(state: GameState, id: string): number {
  const product = getProduct(id);
  if (!product) return 0;
  const news = NEWS.find((event) => event.id === state.newsId) ?? NEWS[2];
  return Math.round(product.sellPrice * (news.prices[product.genre] ?? 1));
}

export function discoveredCount(state: GameState): number {
  return Object.keys(state.discovered).length;
}

export function canPromote(state: GameState): boolean {
  const target = PHASES[state.phase - 1];
  if (!target || target.kind !== 'exam') return false;
  return state.totalSales >= target.sales && discoveredCount(state) >= target.discovered && state.credits >= target.fee;
}