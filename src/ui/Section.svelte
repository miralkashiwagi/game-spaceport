<script lang="ts">
  import { createEventDispatcher } from 'svelte';

  export let sectionKey: string;
  export let title: string;
  export let closedSections: Record<string, boolean>;

  const dispatch = createEventDispatcher<{ toggle: { key: string; closed: boolean } }>();

  function onToggle(event: Event): void {
    const element = event.currentTarget as HTMLDetailsElement;
    dispatch('toggle', { key: sectionKey, closed: !element.open });
  }
</script>

<details class="sec" id={`sec-${sectionKey}`} data-sec={sectionKey} open={!closedSections[sectionKey]} on:toggle={onToggle}>
  <summary class="sec-hd">
    <span class="sec-title">{title}</span>
    <span class="sec-caret" aria-hidden="true">▼</span>
  </summary>
  <div class="sec-body"><slot /></div>
</details>