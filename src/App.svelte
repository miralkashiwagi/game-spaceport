<script lang="ts">
  import { GENRES, NEWS, PRODUCTS, getProduct, type Product } from './game/catalog.ts';
  import { buyInterstellarRoute, buyProduct, claimMissionReward, claimSalvage, discardProduct, dispatchSalvage, promoteRank, rebuildCost, rebuildProduct, removeShelfProduct, repayDebt, setShelfProduct, toggleAutoOrder, toggleFacility, upgradeFacility } from './game/actions.ts';
  import { canPromote, createInitialState, discoveredCount, shelfCapacity, storageCapacity, storageUsed, type FacilityId, type GameState } from './game/model.ts';
  import { exportSave, loadGame, parseSaveFile, saveGame, clearNewSave } from './game/persistence.ts';
  import { FACILITIES, PHASES, SALVAGE_ZONES } from './game/rules.ts';
  import { runBusinessDay } from './game/simulation.ts';

  const initialLoad = loadGame();
  let state: GameState = initialLoad.state;
  let panel: 'market' | 'workshop' | 'catalog' = 'market';
  let marketFilter = 'junk';
  let catalogFilter: string = 'all';
  let rebuildAmount: number | 'all' = 1;
  let message = initialLoad.recovered ? 'セーブの読み込みに失敗しました。新しいゲームを開始します。' : '';
  let summary = '';
  let importInput: HTMLInputElement | undefined;

  let rank = PHASES[state.phase - 1];
  let currentNews = NEWS.find((news) => news.id === state.newsId) ?? NEWS[0];
  let shelfProductIds = new Set(state.shelf.map((slot) => slot.id).filter(Boolean));
  let marketProducts = PRODUCTS.filter((product) => product.source === 'shop' && product.phase <= state.phase && getMarketGroup(product) === marketFilter);
  let traderProducts = PRODUCTS.filter((product) => product.source === 'trader' && (state.traderStock[product.id] ?? 0) > 0);
  let wholesaleProducts = PRODUCTS.filter((product) => state.phase >= 2 && product.source !== 'mutation' && product.wholesalePrice > 0 && (state.sold[product.id] ?? 0) >= 999);
  let rebuildProducts = PRODUCTS.filter((product) => product.recipe && (state.inventory[product.id] ?? 0) > 0);
  let catalogProducts = catalogFilter === 'all' ? PRODUCTS : PRODUCTS.filter((product) => product.genre === catalogFilter);

  $: rank = PHASES[state.phase - 1];
  $: currentNews = NEWS.find((news) => news.id === state.newsId) ?? NEWS[0];
  $: shelfProductIds = new Set(state.shelf.map((slot) => slot.id).filter(Boolean));
  $: marketProducts = PRODUCTS.filter((product) => product.source === 'shop' && product.phase <= state.phase && getMarketGroup(product) === marketFilter);
  $: traderProducts = PRODUCTS.filter((product) => product.source === 'trader' && (state.traderStock[product.id] ?? 0) > 0);
  $: wholesaleProducts = PRODUCTS.filter((product) => state.phase >= 2 && product.source !== 'mutation' && product.wholesalePrice > 0 && (state.sold[product.id] ?? 0) >= 999);
  $: rebuildProducts = PRODUCTS.filter((product) => product.recipe && (state.inventory[product.id] ?? 0) > 0);
  $: catalogProducts = catalogFilter === 'all' ? PRODUCTS : PRODUCTS.filter((product) => product.genre === catalogFilter);

  function getMarketGroup(product: Product): string {
    const section = product.id.split('_')[1];
    if (section === 'r2') return 'deep';
    if (section === 'd1' || section === 'd2') return product.genre === 'food' || product.genre === 'med' ? 'bio' : 'defense';
    return 'junk';
  }

  function persist(): void {
    if (!saveGame(state)) message = 'ブラウザへの保存に失敗しました。セーブデータをエクスポートしてください。';
  }

  function report(result: { ok: boolean; message?: string }): void {
    message = result.message ?? (result.ok ? '操作しました。' : '操作できませんでした。');
    if (result.ok) {
      state = { ...state };
      persist();
    }
  }

  function buy(product: Product): void {
    report(buyProduct(state, product.id, 1));
  }

  function assignShelf(index: number, event: Event): void {
    const id = (event.currentTarget as HTMLSelectElement).value || null;
    report(setShelfProduct(state, index, id));
  }

  function runDay(): void {
    const result = runBusinessDay(state);
    state = { ...state };
    summary = `Day ${result.finishedDay}: ${result.sales}個販売 / 売上 ${result.revenue.toLocaleString()} CR / 経費 ${result.expenses.toLocaleString()} CR`;
    message = `Day ${result.nextDay} が始まりました。`;
    persist();
  }

  function upgrade(id: FacilityId): void {
    report(upgradeFacility(state, id));
  }

  function exportFile(): void {
    const blob = new Blob([exportSave(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `starport-save-day-${state.day}.json`;
    link.click();
    URL.revokeObjectURL(url);
    message = 'セーブデータをファイルに書き出しました。';
  }

  async function importFile(event: Event): Promise<void> {
    const file = (event.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    const imported = parseSaveFile(await file.text());
    message = imported.message;
    if (imported.state && window.confirm('現在の新セーブを、選択したファイルの内容で置き換えますか？')) {
      state = imported.state;
      persist();
      message = 'セーブデータを読み込みました。';
    }
    if (importInput) importInput.value = '';
  }

  function newGame(): void {
    if (!window.confirm('新しいゲームを開始しますか？現在の新セーブを初期化します。')) return;
    clearNewSave();
    state = createInitialState();
    persist();
    summary = '';
    message = '新しいゲームを開始しました。';
  }

  function currentPrice(product: Product): number {
    return Math.round(product.sellPrice * (currentNews.prices[product.genre] ?? 1));
  }

  function marketStock(product: Product): number {
    return state.marketStock[product.id] ?? 0;
  }

  function canPurchase(product: Product): boolean {
    return product.buyPrice > 0 && marketStock(product) > 0 && state.credits >= product.buyPrice && (shelfProductIds.has(product.id) || Object.hasOwn(state.inventory, product.id) || storageUsed(state) < storageCapacity(state));
  }

  function canAutoOrder(product: Product, mode: 'morning' | 'realtime'): boolean {
    const eligibleSource = product.source !== 'trader' && product.source !== 'salvage' && product.source !== 'mutation';
    return Boolean(product.autoBuyPrice && eligibleSource && (state.sold[product.id] ?? 0) >= (mode === 'morning' ? 100 : 999));
  }

  function autoOrderLabel(product: Product, mode: 'morning' | 'realtime'): string {
    const enabled = mode === 'morning' ? state.morningAuto[product.id] : state.realtimeAuto[product.id];
    return `${mode === 'morning' ? '朝補充' : '随時補充'} ${enabled ? 'ON' : 'OFF'}`;
  }

  function toggleAutoOrderSetting(product: Product, mode: 'morning' | 'realtime'): void {
    report(toggleAutoOrder(state, product.id, mode));
  }

  function labelGenre(id: string): string {
    return GENRES.find((genre) => genre.id === id)?.name ?? id;
  }
</script>

<svelte:head>
  <title>スターポート・リビルダー</title>
  <meta name="description" content="廃品を再生して宇宙港のショップを大きくする経営シミュレーション" />
</svelte:head>

<div class="app-shell">
  <header class="topbar">
    <div class="brand-lockup">
      <div class="brand-mark" aria-hidden="true">✦</div>
      <div><p class="eyebrow">OUTER RIM · TRADE SIM</p><h1>STARPORT <span>REBUILDER</span></h1></div>
    </div>
    <div class="topbar-actions">
      <button class="quiet-button" onclick={exportFile}>セーブ書き出し</button>
      <button class="quiet-button" onclick={() => importInput?.click()}>セーブ読込</button>
      <button class="quiet-button" onclick={newGame}>新規ゲーム</button>
      <input bind:this={importInput} class="visually-hidden" type="file" accept="application/json,.json" onchange={importFile} />
    </div>
  </header>

  <section class="command-strip" aria-label="現在の経営状況">
    <div class="rank-badge"><span>PORT RANK</span><strong>{rank.rank}</strong></div>
    <div class="stat-chip"><span>DAY</span><strong>{String(state.day).padStart(3, '0')}</strong></div>
    <div class="stat-chip credits"><span>所持 CR</span><strong>{state.credits.toLocaleString()}</strong></div>
    {#if state.phase === 1}<div class="stat-chip debt"><span>残債</span><strong>{state.debt.toLocaleString()} CR</strong></div>{/if}
    <div class="stat-chip"><span>累計売上</span><strong>{state.totalSales.toLocaleString()} CR</strong></div>
    <div class="stat-chip"><span>図鑑</span><strong>{discoveredCount(state)} / {PRODUCTS.length}</strong></div>
    <div class="stat-chip"><span>加工EN</span><strong>{state.energy}</strong></div>
    <div class="status-pill" class:clear={state.cleared}>{state.cleared ? 'TRADE ROUTE OWNER' : 'PORT STATUS · OPEN'}</div>
  </section>

  <section class="newsbar" aria-label="銀河ニュース">
    <span class="news-label">GALAXY WIRE</span>
    <span class="news-copy">{currentNews.text}</span>
    <span class="news-day">更新まで {3 - ((state.day - 1) % 3)} 日</span>
  </section>

  {#if summary}<div class="day-summary">◈ {summary}</div>{/if}
  {#if message}<div class="notice" role="status" aria-live="polite">{message}<button aria-label="通知を閉じる" onclick={() => (message = '')}>×</button></div>{/if}

  <nav class="work-tabs" aria-label="運営画面">
    <button class:active={panel === 'market'} onclick={() => (panel = 'market')}><span>01</span> 市場・倉庫</button>
    <button class:active={panel === 'workshop'} onclick={() => (panel = 'workshop')}><span>02</span> 工房・設備</button>
    <button class:active={panel === 'catalog'} onclick={() => (panel = 'catalog')}><span>03</span> 商品図鑑 <em>{discoveredCount(state)}/{PRODUCTS.length}</em></button>
  </nav>

  {#if panel === 'market'}
    <main class="dashboard">
      <section class="panel market-panel">
        <div class="panel-heading"><div><p class="eyebrow">SUPPLY TERMINAL</p><h2>市場仕入れ</h2></div><span class="panel-count">{marketProducts.length} ITEMS</span></div>
        <div class="filter-row" role="group" aria-label="市場カテゴリ">
          <button class:chosen={marketFilter === 'junk'} onclick={() => (marketFilter = 'junk')}>ジャンク</button>
          <button class:chosen={marketFilter === 'bio'} onclick={() => (marketFilter = 'bio')}>バイオ・医療</button>
          <button class:chosen={marketFilter === 'defense'} onclick={() => (marketFilter = 'defense')}>武具・機械</button>
          <button class:chosen={marketFilter === 'deep'} onclick={() => (marketFilter = 'deep')}>深宙域</button>
        </div>
        <div class="product-list">
          {#each marketProducts as product (product.id)}
            <article class="product-row" class:locked={marketStock(product) <= 0}>
              <div class="product-glyph" data-genre={product.genre}>{product.genre === 'food' ? '◉' : product.genre === 'med' ? '✚' : product.genre === 'arm' ? '⌁' : '⌘'}</div>
              <div class="product-info"><strong>{product.name}</strong><span>{labelGenre(product.genre)} · 売値 {currentPrice(product).toLocaleString()} CR</span></div>
              <div class="product-buy"><small>{product.buyPrice.toLocaleString()} CR · 在庫 {marketStock(product)}</small><button disabled={!canPurchase(product)} onclick={() => buy(product)}>仕入れ</button></div>
            </article>
          {:else}<p class="empty-state">現在この市場で仕入れられる品はありません。</p>{/each}
        </div>
        {#if traderProducts.length}
          <div class="trader-board"><div class="subheading"><h3>定期行商 · {state.traderRoute?.toUpperCase()} 路線</h3><span>次の入港 Day 4 ごと</span></div>
            {#each traderProducts as product (product.id)}<div class="trader-row"><div><strong>{product.name}</strong><small>{product.buyPrice.toLocaleString()} CR · 在庫 {state.traderStock[product.id]}</small></div><button disabled={state.credits < product.buyPrice || (!shelfProductIds.has(product.id) && !Object.hasOwn(state.inventory, product.id) && storageUsed(state) >= storageCapacity(state))} onclick={() => report(buyProduct(state, product.id, 1, 'trader'))}>仕入れ</button></div>{/each}
          </div>
        {/if}
        <div class="capacity-line"><span>倉庫の種類枠</span><strong>{storageUsed(state)} / {storageCapacity(state)}</strong></div>
      </section>

      <section class="panel shelf-panel">
        <div class="panel-heading"><div><p class="eyebrow">DISPLAY & STOCK</p><h2>陳列棚 <small>{state.shelf.filter((slot) => slot.id).length} / {shelfCapacity(state)}</small></h2></div><button class="text-button" onclick={() => (panel = 'workshop')}>棚を増やす ↗</button></div>
        <div class="shelf-grid">
          {#each state.shelf as slot, index (index)}
            <article class="shelf-card" class:filled={slot.id}>
              <div class="shelf-index">SLOT {String(index + 1).padStart(2, '0')}</div>
              {#if slot.id}
                {@const product = getProduct(slot.id)}
                <div class="shelf-glyph" data-genre={product?.genre}>{product?.genre === 'food' ? '◉' : product?.genre === 'med' ? '✚' : product?.genre === 'arm' ? '⌁' : '⌘'}</div>
                <strong class="shelf-name">{product?.name}</strong>
                <div class="shelf-quantity"><span>在庫</span><b>{slot.quantity}</b></div>
                <p class="shelf-price">{product ? currentPrice(product).toLocaleString() : 0} CR / 個</p>
                {#if product && product.autoBuyPrice && product.source !== 'trader' && product.source !== 'salvage' && product.source !== 'mutation'}
                  <div class="shelf-auto-actions" role="group" aria-label={`${product.name} 自動仕入れ設定`}>
                    <button disabled={!canAutoOrder(product, 'morning')} aria-pressed={Boolean(state.morningAuto[product.id])} class:enabled={state.morningAuto[product.id]} onclick={() => toggleAutoOrderSetting(product, 'morning')}>{autoOrderLabel(product, 'morning')}</button>
                    <button disabled={!canAutoOrder(product, 'realtime')} aria-pressed={Boolean(state.realtimeAuto[product.id])} class:enabled={state.realtimeAuto[product.id]} onclick={() => toggleAutoOrderSetting(product, 'realtime')}>{autoOrderLabel(product, 'realtime')}</button>
                  </div>
                {/if}
                <label class="select-label">棚の商品
                  <select value={slot.id} onchange={(event) => assignShelf(index, event)} aria-label={`棚 ${index + 1} の商品`}>
                    <option value="">倉庫へ戻す</option>
                    {#each Object.keys(state.inventory) as id (id)}<option value={id}>{getProduct(id)?.name} ×{state.inventory[id]}</option>{/each}
                  </select>
                </label>
                <button class="remove-button" onclick={() => {
                  const needsDiscard = slot.quantity > 0 && !Object.hasOwn(state.inventory, slot.id!) && storageUsed(state) >= storageCapacity(state);
                  report(removeShelfProduct(state, index, needsDiscard && window.confirm('倉庫が満杯です。棚の商品を廃棄しますか？')));
                }}>棚から下ろす</button>
              {:else}
                <div class="empty-shelf-mark">＋</div><strong>空きスロット</strong><span>倉庫から商品を陳列</span>
                <label class="select-label">商品を選ぶ
                  <select value="" onchange={(event) => assignShelf(index, event)} aria-label={`棚 ${index + 1} の商品`}>
                    <option value="">選択してください</option>
                    {#each Object.keys(state.inventory) as id (id)}<option value={id}>{getProduct(id)?.name} ×{state.inventory[id]}</option>{/each}
                  </select>
                </label>
              {/if}
            </article>
          {/each}
        </div>
        <div class="inventory-block">
          <div class="subheading"><h3>倉庫在庫</h3><span>{storageUsed(state)} / {storageCapacity(state)} 品種</span></div>
          {#if Object.keys(state.inventory).length}
            <div class="inventory-list">
              {#each Object.entries(state.inventory) as [id, quantity] (id)}
                {@const product = getProduct(id)}
                <div class="inventory-item"><span class="mini-glyph" data-genre={product?.genre}>{product?.genre === 'food' ? '◉' : product?.genre === 'med' ? '✚' : product?.genre === 'arm' ? '⌁' : '⌘'}</span><strong>{product?.name}</strong><span>×{quantity}</span>
                  <div class="inventory-actions">
                    {#if product && product.autoBuyPrice && product.source !== 'trader' && product.source !== 'salvage' && product.source !== 'mutation'}
                      <button title="自動仕入れ（販売100個で解放）" disabled={!canAutoOrder(product, 'morning')} aria-pressed={Boolean(state.morningAuto[id])} class:enabled={state.morningAuto[id]} onclick={() => toggleAutoOrderSetting(product, 'morning')}>{autoOrderLabel(product, 'morning')}</button>
                      <button title="随時自動仕入れ（販売999個で解放）" disabled={!canAutoOrder(product, 'realtime')} aria-pressed={Boolean(state.realtimeAuto[id])} class:enabled={state.realtimeAuto[id]} onclick={() => toggleAutoOrderSetting(product, 'realtime')}>{autoOrderLabel(product, 'realtime')}</button>
                    {/if}
                    <button class="discard" onclick={() => report(discardProduct(state, id))}>廃棄</button>
                  </div>
                </div>
              {/each}
            </div>
          {:else}<p class="empty-state compact">在庫はありません。市場から仕入れましょう。</p>{/if}
          {#if state.phase >= 2 && wholesaleProducts.length}<div class="wholesale-block"><div class="subheading"><h3>メーカー卸契約</h3><span>正規認可後・累計販売999個で解放</span></div>{#each wholesaleProducts as product (product.id)}<div class="trader-row"><div><strong>{product.name}</strong><small>{product.wholesalePrice.toLocaleString()} CR · 販売 {state.sold[product.id]}</small></div><button disabled={state.credits < product.wholesalePrice || (!shelfProductIds.has(product.id) && !Object.hasOwn(state.inventory, product.id) && storageUsed(state) >= storageCapacity(state))} onclick={() => report(buyProduct(state, product.id, 1, 'wholesale'))}>卸仕入れ</button></div>{/each}</div>{/if}
        </div>
      </section>
    </main>
  {:else if panel === 'workshop'}
    <main class="dashboard workshop-dashboard">
      <section class="panel workshop-panel">
        <div class="panel-heading"><div><p class="eyebrow">REBUILD LAB</p><h2>加工ライン</h2></div><span class="energy-chip">⚡ {state.energy} EN</span></div>
        <p class="panel-intro">販売数条件を達成した素材を加工し、より高価な商品や希少な変異品を作ります。</p>
        <div class="quantity-picker" role="group" aria-label="加工回数"><span>加工数</span><button class:chosen={rebuildAmount === 1} onclick={() => (rebuildAmount = 1)}>1回</button><button disabled={!state.facilities.print} class:chosen={rebuildAmount === 5} onclick={() => (rebuildAmount = 5)}>5回</button><button disabled={!state.facilities.print} class:chosen={rebuildAmount === 'all'} onclick={() => (rebuildAmount = 'all')}>可能な限り</button></div>
        {#if rebuildProducts.length}
          <div class="recipe-list">
            {#each rebuildProducts as product (product.id)}
              {@const target = getProduct(product.recipe!.target)}
              <article class="recipe-card"><div class="recipe-input"><span class="recipe-icon" data-genre={product.genre}>◈</span><div><strong>{product.name}</strong><small>所持 ×{state.inventory[product.id]} · 売却 {state.sold[product.id] ?? 0} / {product.recipe!.unlockSold}</small></div></div><span class="recipe-arrow">→</span><div class="recipe-output"><strong>{target?.name}</strong><small>1回 {rebuildCost(state, product.id)} 個消費 · EN {product.recipe!.difficulty * 8}</small></div><button disabled={(state.sold[product.id] ?? 0) < product.recipe!.unlockSold} onclick={() => report(rebuildProduct(state, product.id, rebuildAmount))}>加工</button></article>
            {/each}
          </div>
        {:else}<div class="empty-state">加工可能な素材がありません。商品を陳列し、販売条件を達成するとレシピが解放されます。</div>{/if}
        <div class="toggle-card"><div><strong>変異スキャナ</strong><span>変異率の強化: Lv {state.facilities.scan} · {state.mutOff ? '停止中' : '稼働中'}</span></div><button disabled={!state.facilities.scan} class:enabled={!state.mutOff} onclick={() => report(toggleFacility(state, 'scan'))}>{state.mutOff ? '起動' : '停止'}</button></div>
      </section>

      <section class="panel facilities-panel">
        <div class="panel-heading"><div><p class="eyebrow">PORT INFRASTRUCTURE</p><h2>設備投資</h2></div></div>
        <div class="facility-list">
          {#each FACILITIES as facility (facility.id)}
            {@const level = state.facilities[facility.id]}
            {@const cost = facility.costs[level]}
            {@const locked = state.phase === 1 ? !(facility.maxPhase1 && level === 0) : state.phase < (facility.unlock ?? 2)}
            <article class="facility-row"><div class="facility-icon">{facility.id === 'shelf' ? '▤' : facility.id === 'store' ? '▣' : facility.id === 'print' ? '◩' : facility.id === 'scan' ? '⌕' : facility.id === 'drone' ? '⌘' : facility.id === 'reactor' ? 'ϟ' : facility.id === 'mkt' ? '◉' : '⌖'}</div><div class="facility-copy"><strong>{facility.name}</strong><span>Lv {level}{cost === undefined ? ' · MAX' : locked ? ` · ランク${facility.unlock ?? 2}で解放` : ` · 次回 ${cost.toLocaleString()} CR`}</span></div><button disabled={cost === undefined || locked || state.credits < cost} onclick={() => upgrade(facility.id as FacilityId)}>{cost === undefined ? 'MAX' : locked ? 'LOCK' : '強化'}</button></article>
          {/each}
        </div>
        <div class="toggle-card"><div><strong>自動陳列ドローン</strong><span>{state.droneOff ? '停止中' : '稼働中'} · 棚が空いた時に倉庫から補充</span></div><button disabled={!state.facilities.drone} class:enabled={!state.droneOff} onclick={() => report(toggleFacility(state, 'drone'))}>{state.droneOff ? '起動' : '停止'}</button></div>
      </section>

      <section class="panel salvage-panel">
        <div class="panel-heading"><div><p class="eyebrow">DEEP SPACE RECOVERY</p><h2>サルベージ</h2></div><span class="panel-count">Lv {state.facilities.salvage}</span></div>
        <p class="panel-intro">探査艇を派遣し、翌日の帰港時に回収品を受け取ります。</p>
        <div class="salvage-zones">
          {#each SALVAGE_ZONES as zone (zone.id)}
            <div class="zone-row"><div><strong>{zone.name}</strong><small>管制卓 Lv {zone.level} · 費用 {zone.cost.toLocaleString()} CR</small></div><button disabled={state.facilities.salvage < zone.level || state.credits < zone.cost || state.salvageMissions.length >= Math.min(3, state.facilities.salvage)} onclick={() => report(dispatchSalvage(state, zone.id))}>派遣</button></div>
          {/each}
        </div>
        {#if state.salvageMissions.length}<div class="mission-list"><strong>航行中 / 回収待ち</strong>{#each state.salvageMissions as mission, index (`${mission.zoneId}-${index}`)}<span>{SALVAGE_ZONES.find((zone) => zone.id === mission.zoneId)?.name} · Day {mission.arrivalDay}{mission.rewardId ? ` · ${getProduct(mission.rewardId)?.name}（保管待ち）` : ''}{#if mission.rewardId}<button onclick={() => report(claimMissionReward(state, index))}>倉庫へ</button>{/if}</span>{/each}</div>{/if}
        {#if Object.keys(state.salvageDock).length}<div class="dock-list"><strong>回収品ドック</strong>{#each Object.entries(state.salvageDock) as [id, quantity] (id)}<div><span>{getProduct(id)?.name} ×{quantity}</span><button onclick={() => report(claimSalvage(state, id, quantity))}>倉庫へ</button></div>{/each}</div>{/if}
      </section>
    </main>
  {:else}
    <main class="catalog-page">
      <section class="panel catalog-panel">
        <div class="panel-heading"><div><p class="eyebrow">PORT ARCHIVE</p><h2>商品図鑑 <small>{discoveredCount(state)} / {PRODUCTS.length} DISCOVERED</small></h2></div></div>
        <div class="filter-row catalog-filters"><button class:chosen={catalogFilter === 'all'} onclick={() => (catalogFilter = 'all')}>すべて</button>{#each GENRES as genre (genre.id)}<button class:chosen={catalogFilter === genre.id} onclick={() => (catalogFilter = genre.id)}>{genre.name}</button>{/each}</div>
        <div class="catalog-grid">
          {#each catalogProducts as product (product.id)}
            {@const known = Boolean(state.discovered[product.id])}
            <article class="catalog-card" class:unknown={!known}><span class="catalog-glyph" data-genre={product.genre}>{known ? (product.genre === 'food' ? '◉' : product.genre === 'med' ? '✚' : product.genre === 'arm' ? '⌁' : '⌘') : '？'}</span><strong>{known ? product.name : '未発見データ'}</strong><span>{known ? `${labelGenre(product.genre)} · ${product.sellPrice.toLocaleString()} CR` : `規格 ${product.phase} · 販売で発見`}</span>{#if known}<small>販売数 {state.sold[product.id] ?? 0} · {product.source === 'mutation' ? '変異品' : product.source === 'rebuild' ? '加工品' : product.source === 'salvage' ? 'サルベージ' : product.source === 'trader' ? '行商' : product.source === 'byproduct' ? '副産物' : '市場'}</small>
              {#if product.autoBuyPrice && product.source !== 'trader' && product.source !== 'salvage' && product.source !== 'mutation'}<div class="catalog-auto-actions" role="group" aria-label={`${product.name} 自動仕入れ設定`}><button disabled={!canAutoOrder(product, 'morning')} aria-pressed={Boolean(state.morningAuto[product.id])} class:enabled={state.morningAuto[product.id]} onclick={() => toggleAutoOrderSetting(product, 'morning')}>{autoOrderLabel(product, 'morning')}</button><button disabled={!canAutoOrder(product, 'realtime')} aria-pressed={Boolean(state.realtimeAuto[product.id])} class:enabled={state.realtimeAuto[product.id]} onclick={() => toggleAutoOrderSetting(product, 'realtime')}>{autoOrderLabel(product, 'realtime')}</button></div>{/if}
            {:else}<small>???? / ????</small>{/if}</article>
          {/each}
        </div>
      </section>
    </main>
  {/if}

  <section class="lower-grid">
    <section class="panel progression-panel"><div class="panel-heading"><div><p class="eyebrow">LICENSE & FINANCE</p><h2>ランク進行</h2></div></div>
      {#if state.phase === 1}
        <p class="panel-intro">無認可営業の借金を返済して、正規ショップの認可を取得しましょう。</p><div class="progress-track"><span style={`width: ${Math.max(0, Math.min(100, (10000 - state.debt) / 100))}%`}></span></div><div class="progress-caption"><span>返済進捗</span><b>{(10000 - state.debt).toLocaleString()} / 10,000 CR</b></div><div class="button-row"><button disabled={state.credits < Math.min(1000, state.debt)} onclick={() => report(repayDebt(state, false))}>1,000 CR 返済</button><button class="primary-button" disabled={state.credits < state.debt} onclick={() => report(repayDebt(state, true))}>全額返済</button></div>
      {:else if rank.kind === 'exam'}
        {@const ready = canPromote(state)}<p class="panel-intro">次ランクの審査条件です。すべて満たすと昇格できます。</p><div class="requirement"><span>累計売上</span><b>{state.totalSales.toLocaleString()} / {rank.sales.toLocaleString()} CR</b></div><div class="requirement"><span>発見商品</span><b>{discoveredCount(state)} / {rank.discovered} 種</b></div><div class="requirement"><span>審査費用</span><b>{state.credits.toLocaleString()} / {rank.fee.toLocaleString()} CR</b></div><button class="primary-button wide" disabled={!ready} onclick={() => report(promoteRank(state))}>審査を受ける →</button>
      {:else if rank.kind === 'buyout'}
        <p class="panel-intro">星間交易ルートを買収し、銀河規模の商いを始めましょう。</p><div class="requirement"><span>買収資金</span><b>{state.credits.toLocaleString()} / {rank.price.toLocaleString()} CR</b></div><button class="primary-button wide" disabled={state.credits < rank.price || state.cleared} onclick={() => report(buyInterstellarRoute(state))}>{state.cleared ? '交易ルート運営中' : '交易ルートを買収'}</button>
      {/if}
    </section>
    <section class="panel day-panel"><div class="panel-heading"><div><p class="eyebrow">DAILY OPERATIONS</p><h2>営業開始</h2></div><span class="day-stamp">DAY {state.day}</span></div><p class="panel-intro">棚の商品を選ぶお客様を迎えます。価格・回転率・市場ニュースに応じて売上が変動します。</p><div class="day-facts"><span><b>{rank.customers}</b> 基準来客数</span><span><b>{state.shelf.filter((slot) => slot.id && slot.quantity > 0).length}</b> 販売中の商品</span><span><b>{Object.values(state.sold).reduce((sum, count) => sum + count, 0)}</b> 累計販売個数</span></div><button class="start-day" onclick={runDay}>▶　営業日を進める <span>1 DAY</span></button><p class="auto-save-hint">操作ごとにブラウザへ自動保存されます。</p></section>
    <section class="panel log-panel"><div class="panel-heading"><div><p class="eyebrow">CAPTAIN'S JOURNAL</p><h2>営業ログ</h2></div><span class="panel-count">{state.log.length} ENTRIES</span></div><div class="log-list" aria-live="polite">{#each [...state.log].reverse().slice(0, 12) as entry, index (`${entry.text}-${index}`)}<p class:news-log={entry.tone === 'news'} class:unlock-log={entry.tone === 'unlock'} class:mutation-log={entry.tone === 'mutation'}><span>◈</span>{entry.text}</p>{/each}</div></section>
  </section>

  <footer class="page-footer"><span>STARPORT REBUILDER · NEW SVELTE EDITION</span><span>© OUTER RIM COLONIES · LOCAL SAVE ACTIVE</span></footer>
</div>