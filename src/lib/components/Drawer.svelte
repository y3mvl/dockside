<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';

	let {
		title,
		subtitle,
		onclose,
		children,
		width = '620px'
	}: {
		title: string;
		subtitle?: string;
		onclose: () => void;
		children: Snippet;
		width?: string;
	} = $props();

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') onclose();
	}
</script>

<svelte:window onkeydown={onKeydown} />

<button class="overlay" aria-label="Close panel" onclick={onclose}></button>

<aside class="drawer" style="width: min({width}, 100vw)">
	<header class="drawer-head">
		<div class="titles">
			<h2>{title}</h2>
			{#if subtitle}<p class="mono">{subtitle}</p>{/if}
		</div>
		<button class="btn icon ghost" onclick={onclose} aria-label="Close">
			<Icon name="close" />
		</button>
	</header>
	<div class="drawer-body">
		{@render children()}
	</div>
</aside>

<style>
	.overlay {
		position: fixed;
		inset: 0;
		z-index: 50;
		background: rgba(4, 6, 10, 0.55);
		border: 0;
		padding: 0;
		cursor: default;
		backdrop-filter: blur(2px);
	}

	.drawer {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 51;
		display: flex;
		flex-direction: column;
		background: #0c1219;
		border-left: 1px solid var(--border-strong);
		box-shadow: -24px 0 60px rgba(0, 0, 0, 0.45);
		animation: drawer-in 0.2s ease-out;
	}

	.drawer-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding: 16px 18px;
		border-bottom: 1px solid var(--border);
	}

	.titles h2 {
		font-size: 15px;
		word-break: break-word;
	}

	.titles p {
		margin-top: 2px;
		font-size: 11.5px;
		color: var(--dim);
		word-break: break-all;
	}

	.drawer-body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		padding: 14px 18px 18px;
		overflow: hidden;
	}

	@keyframes drawer-in {
		from {
			transform: translateX(24px);
			opacity: 0;
		}
		to {
			transform: translateX(0);
			opacity: 1;
		}
	}

	@media (max-width: 640px) {
		.drawer {
			width: 100vw !important;
		}
	}
</style>
