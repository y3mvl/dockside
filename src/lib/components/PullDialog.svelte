<script lang="ts">
	import { api } from '$lib/api';
	import { describeError } from '$lib/ui.svelte';
	import type { PullEvent } from '$lib/types';
	import Drawer from './Drawer.svelte';

	let { onclose, onpulled }: { onclose: () => void; onpulled: () => void } = $props();

	interface Layer {
		id: string;
		status: string;
		current: number;
		total: number;
	}

	let reference = $state('nginx:latest');
	let layers = $state<Layer[]>([]);
	let message = $state('');
	let error = $state<{ message: string; hint?: string } | null>(null);
	let pulling = $state(false);
	let finished = $state(false);
	let controller: AbortController | null = null;

	// Pull emits one JSON line per layer event; keep a plain map and only copy it
	// into reactive state a few times a second.
	const progress = new Map<string, Layer>();
	let flushTimer = 0;

	function flush() {
		flushTimer = 0;
		layers = [...progress.values()].sort((a, b) => a.id.localeCompare(b.id));
	}

	function scheduleFlush() {
		if (flushTimer) return;
		flushTimer = window.setTimeout(flush, 150);
	}

	function apply(event: PullEvent) {
		const failure = event.errorDetail?.message ?? event.error;
		if (failure) error = { message: failure };

		if (event.id) {
			const layer = progress.get(event.id) ?? { id: event.id, status: '', current: 0, total: 0 };
			if (event.status) layer.status = event.status;
			if (event.progressDetail?.current !== undefined) layer.current = event.progressDetail.current;
			if (event.progressDetail?.total !== undefined) layer.total = event.progressDetail.total;
			progress.set(event.id, layer);
			scheduleFlush();
			return;
		}

		if (event.status) message = event.status;
	}

	async function pull() {
		if (!reference.trim() || pulling) return;
		pulling = true;
		finished = false;
		error = null;
		message = '';
		progress.clear();
		layers = [];

		const ctrl = new AbortController();
		controller = ctrl;
		try {
			await api.pullImage(reference.trim(), ctrl.signal, apply);
			if (flushTimer) {
				clearTimeout(flushTimer);
				flush();
			}
			if (!error) {
				finished = true;
				onpulled();
			}
		} catch (err) {
			if (!ctrl.signal.aborted) error = describeError(err, 'Pull failed');
		} finally {
			if (controller === ctrl) controller = null;
			pulling = false;
		}
	}

	function close() {
		controller?.abort();
		onclose();
	}

	const percent = (layer: Layer) =>
		layer.total > 0 ? Math.min(100, Math.round((layer.current / layer.total) * 100)) : 0;
</script>

<Drawer title="Pull an image" subtitle="docker pull" onclose={close} width="580px">
	<form
		class="pull-form"
		onsubmit={(event) => {
			event.preventDefault();
			void pull();
		}}
	>
		<input class="input" bind:value={reference} placeholder="nginx:latest" disabled={pulling} />
		<button class="btn primary" type="submit" disabled={pulling || !reference.trim()}>
			{#if pulling}<span class="spinner"></span>{:else}Pull{/if}
		</button>
	</form>

	{#if error}
		<div class="inline-error pull-error">
			<strong>{error.message}</strong>
			{#if error.hint}<p>{error.hint}</p>{/if}
		</div>
	{/if}

	{#if message}
		<p class="muted small">{message}</p>
	{/if}

	{#if layers.length > 0}
		<ul class="layers">
			{#each layers as layer (layer.id)}
				<li>
					<div class="layer-row">
						<span class="mono layer-id">{layer.id.slice(0, 12)}</span>
						<span class="muted layer-status">{layer.status}</span>
						{#if layer.total > 0}
							<span class="mono layer-percent">{percent(layer)}%</span>
						{/if}
					</div>
					<div class="bar"><span style="width: {percent(layer)}%"></span></div>
				</li>
			{/each}
		</ul>
	{/if}

	{#if finished && !error}
		<div class="done">
			<strong>Pulled {reference.trim()}</strong>
			<button class="btn" type="button" onclick={close}>Done</button>
		</div>
	{/if}
</Drawer>

<style>
	.pull-form {
		display: flex;
		gap: 8px;
	}

	.pull-form .input {
		flex: 1;
		min-width: 0;
	}

	.pull-error {
		margin-top: 12px;
	}

	.layers {
		list-style: none;
		margin: 12px 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
		overflow-y: auto;
		min-height: 0;
	}

	.layer-row {
		display: flex;
		align-items: baseline;
		gap: 10px;
		font-size: 11.5px;
	}

	.layer-id {
		color: var(--dim);
	}

	.layer-status {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.layer-percent {
		color: var(--text);
	}

	.bar {
		margin-top: 4px;
		height: 4px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.06);
		overflow: hidden;
	}

	.bar span {
		display: block;
		height: 100%;
		background: var(--accent);
		transition: width 0.2s ease;
	}

	.done {
		margin-top: 16px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 12px;
		border: 1px solid rgba(53, 211, 153, 0.28);
		border-radius: 9px;
		background: rgba(53, 211, 153, 0.08);
		color: #c8f7e4;
		font-size: 13px;
	}
</style>
