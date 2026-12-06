<script lang="ts">
	import type { IconName } from '$lib/types';

	let { name, size = 16 }: { name: IconName; size?: number } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.8"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
>
	{#if name === 'play'}
		<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none" />
	{:else if name === 'stop'}
		<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />
	{:else if name === 'restart'}
		<path d="M3 12a9 9 0 1 0 3-6.7" />
		<path d="M3 4v5h5" />
	{:else if name === 'pause'}
		<rect x="7" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none" />
		<rect x="13.6" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none" />
	{:else if name === 'terminal'}
		<path d="m5 8 4 4-4 4" />
		<path d="M13 16h6" />
	{:else if name === 'trash'}
		<path d="M4 7h16" />
		<path d="M10 11v6M14 11v6" />
		<path d="m6 7 1 13h10l1-13" />
		<path d="M9 7V4h6v3" />
	{:else if name === 'refresh'}
		<path d="M21 12a9 9 0 1 1-3.2-6.9" />
		<path d="M21 3v6h-6" />
	{:else if name === 'search'}
		<circle cx="11" cy="11" r="7" />
		<path d="m20 20-3.5-3.5" />
	{:else if name === 'close'}
		<path d="M6 6l12 12M18 6 6 18" />
	{:else if name === 'download'}
		<path d="M12 3v12" />
		<path d="m7 11 5 5 5-5" />
		<path d="M4 21h16" />
	{:else if name === 'copy'}
		<rect x="9" y="9" width="11" height="11" rx="2" />
		<path d="M5 15V5a2 2 0 0 1 2-2h10" />
	{:else if name === 'code'}
		<path d="m9 18-6-6 6-6" />
		<path d="m15 6 6 6-6 6" />
	{:else if name === 'alert'}
		<path d="M12 3 2 21h20L12 3z" />
		<path d="M12 10v5" />
		<circle cx="12" cy="18.2" r="0.9" fill="currentColor" stroke="none" />
	{:else if name === 'check'}
		<path d="m4 12 5 5L20 6" />
	{:else if name === 'image'}
		<rect x="3" y="4" width="18" height="16" rx="2" />
		<circle cx="9" cy="10" r="2" />
		<path d="m21 16-5-5-9 9" />
	{:else if name === 'network'}
		<circle cx="12" cy="5" r="2.5" />
		<circle cx="5" cy="19" r="2.5" />
		<circle cx="19" cy="19" r="2.5" />
		<path d="M12 7.5v4M12 11.5 6 16.5M12 11.5l6 5" />
	{:else if name === 'volume'}
		<ellipse cx="12" cy="5.5" rx="8" ry="3" />
		<path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" />
	{:else if name === 'box'}
		<path d="m12 2 9 5v10l-9 5-9-5V7z" />
		<path d="m3 7 9 5 9-5M12 12v10" />
	{:else if name === 'server'}
		<rect x="3" y="3" width="18" height="7" rx="2" />
		<rect x="3" y="14" width="18" height="7" rx="2" />
		<path d="M7 6.5h.01M7 17.5h.01" />
	{:else if name === 'layers'}
		<path d="m12 3 9 5-9 5-9-5z" />
		<path d="m3 13 9 5 9-5" />
	{/if}
</svg>
