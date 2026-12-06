<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, pushToast } from '$lib/ui.svelte';
	import type { ContainerSummary } from '$lib/types';
	import Drawer from './Drawer.svelte';
	import Icon from './Icon.svelte';

	let { container, onclose }: { container: ContainerSummary; onclose: () => void } = $props();

	let data = $state<Record<string, unknown> | null>(null);
	let error = $state<{ message: string; hint?: string } | null>(null);
	let loading = $state(true);

	async function load() {
		loading = true;
		try {
			data = await api.inspectContainer(container.id);
			error = null;
		} catch (err) {
			error = describeError(err, 'Could not inspect this container');
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		void container.id;
		void load();
	});

	let json = $derived(data ? JSON.stringify(data, null, 2) : '');

	async function copy() {
		try {
			await navigator.clipboard.writeText(json);
			pushToast('success', 'Inspect JSON copied to clipboard');
		} catch {
			pushToast('error', 'Could not access the clipboard');
		}
	}
</script>

<Drawer title={container.name} subtitle={`inspect · ${container.id}`} {onclose} width="760px">
	<div class="inspect-bar">
		<span class="muted small">Full JSON returned by the Docker daemon.</span>
		<div class="toolbar-spacer"></div>
		<button class="btn sm" onclick={load} disabled={loading}>
			<Icon name="refresh" size={14} /> Reload
		</button>
		<button class="btn sm" onclick={copy} disabled={!json}>
			<Icon name="copy" size={14} /> Copy
		</button>
	</div>

	{#if error}
		<div class="inline-error">
			<Icon name="alert" />
			<div><strong>{error.message}</strong>{#if error.hint}<p>{error.hint}</p>{/if}</div>
		</div>
	{:else if loading}
		<div class="loading-block"><span class="spinner"></span> Reading container details…</div>
	{:else}
		<div class="json-frame">
			<pre class="json">{json}</pre>
		</div>
	{/if}
</Drawer>

<style>
	.inspect-bar {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 10px;
	}

	.json-frame {
		flex: 1;
		min-height: 0;
		overflow: auto;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: #070a0f;
	}

	.json {
		margin: 0;
		padding: 14px;
		font-size: 12px;
		line-height: 1.55;
		color: #c8d4e4;
		white-space: pre;
	}
</style>
