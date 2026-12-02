<script lang="ts">
  import { getItem, getItemIconUrl } from '../data/registry.ts';
  import { UI_CONFIG } from '../config/balance.ts';

  export let itemId: string;
  export let small = false;

  $: item = getItem(itemId);
  $: size = small ? 18 : UI_CONFIG.itemIconSize;
</script>

{#if item}
  <span class="item-label">
    <img class:item-icon--sm={small} class="item-icon" src={getItemIconUrl(item)} width={size} height={size} alt="" decoding="async">
    <span class="item-name">{item.name}</span>
  </span>
{/if}