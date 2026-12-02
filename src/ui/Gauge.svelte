<script lang="ts">
  export let value: number;
  export let max: number;
  export let color = '#4de2c5';
  export let text: string;
  export let fillId = '';

  $: ratio = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
</script>

<div class="gauge">
  <i id={fillId || undefined} class="gauge-fill" style={`width:${ratio}%;background:linear-gradient(90deg,${color}66,${color}aa)`}></i>
  <b class="gauge-text">{text}</b>
</div>