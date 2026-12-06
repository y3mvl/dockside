<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, confirmAction, pushToast, toastError } from '$lib/ui.svelte';
	import { formatBytes } from '$lib/format';
	import type { VolumeSummary } from '$lib/types';
	import Icon from './Icon.svelte';

	let { refreshKey }: { refreshKey: number } = $props();

	let volumes = $state<VolumeSummary[]>([]);
	let loading = $state(true);
	let error = $state<{ message: string; hint?: string } | null>(null);
	let query = $state('');
	let busy = $state<Record<string, boolean>>({});

	let visible = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		if (!needle) return volumes;
		return volumes.filter(
			(volume) =>
				volume.name.toLowerCase().includes(needle) || volume.driver.toLowerCase().includes(needle)
		);
	});

	let totalSize = $derived(volumes.reduce((sum, volume) => sum + (volume.size ?? 0), 0));
	// UsageData is only present on API 1.42+ daemons; don't claim "0 B" when sizes are unknown.
	let sizesKnown = $derived(volumes.some((volume) => volume.size !== undefined));
	let loadToken = 0;

	async function load() {
		const token = ++loadToken;
		try {
			const data = await api.volumes();
			if (token !== loadToken) return;
			volumes = data;
			error = null;
		} catch (err) {
			if (token === loadToken) error = describeError(err, 'Failed to load volumes');
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	$effect(() => {
		void refreshKey;
		void load();
	});

	async function remove(volume: VolumeSummary) {
		const inUse = (volume.refCount ?? 0) > 0;
		const confirmed = await confirmAction({
			title: `Remove volume ${volume.name}?`,
			message: inUse
				? `This volume is attached to ${volume.refCount} container(s). Delete those containers first.`
				: 'Everything stored in this volume will be lost. This cannot be undone.',
			confirmLabel: 'Remove volume',
			danger: true
		});
		if (!confirmed) return;

		busy[volume.name] = true;
		try {
			await api.removeVolume(volume.name, false);
			pushToast('success', `Removed volume ${volume.name}`);
			await load();
		} catch (err) {
			toastError(err, `Could not remove ${volume.name}`);
		} finally {
			delete busy[volume.name];
		}
	}
</script>

<div class="view">
	<div class="toolbar">
		<div class="search">
			<Icon name="search" size={14} />
			<input class="input" placeholder="Filter by volume name" bind:value={query} />
		</div>
		<div class="toolbar-spacer"></div>
		<span class="muted small">
			{#if sizesKnown}{formatBytes(totalSize)} in {/if}{volumes.length} volumes
		</span>
	</div>

	{#if error}
		<div class="inline-error">
			<Icon name="alert" />
			<div><strong>{error.message}</strong>{#if error.hint}<p>{error.hint}</p>{/if}</div>
		</div>
	{:else if loading && volumes.length === 0}
		<div class="loading-block"><span class="spinner"></span> Reading volumes…</div>
	{:else if visible.length === 0}
		<div class="empty">
			<Icon name="volume" size={26} />
			<h3>{volumes.length === 0 ? 'No volumes' : 'No volumes match'}</h3>
			<p>Volumes keep container data between restarts. docker run -v or a compose file creates them.</p>
		</div>
	{:else}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Name</th>
						<th>Driver</th>
						<th>Size</th>
						<th>In use</th>
						<th>Mountpoint</th>
						<th class="actions-cell">Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each visible as volume (volume.name)}
						<tr>
							<td class="strong">{volume.name}</td>
							<td><span class="chip">{volume.driver}</span></td>
							<td class="mono">{formatBytes(volume.size)}</td>
							<td>
								{#if (volume.refCount ?? 0) > 0}
									<span class="muted">{volume.refCount} container{volume.refCount === 1 ? '' : 's'}</span>
								{:else}
									<span class="badge">unused</span>
								{/if}
							</td>
							<td class="mono path" title={volume.mountpoint}>{volume.mountpoint || '—'}</td>
							<td class="actions-cell">
								<button
									class="btn sm icon danger"
									title="Remove volume"
									aria-label="Remove volume {volume.name}"
									disabled={!!busy[volume.name]}
									onclick={() => remove(volume)}><Icon name="trash" size={14} /></button
								>
								{#if busy[volume.name]}<span class="spinner"></span>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.view {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.search {
		position: relative;
		display: flex;
		align-items: center;
		min-width: 230px;
		color: var(--dim);
	}

	.search :global(svg) {
		position: absolute;
		left: 9px;
		pointer-events: none;
	}

	.search .input {
		padding-left: 29px;
		width: 100%;
	}

	.path {
		max-width: 260px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 11.5px;
		color: var(--dim);
	}

	@media (max-width: 960px) {
		.table th:nth-child(5),
		.table td:nth-child(5) {
			display: none;
		}
	}

	@media (max-width: 720px) {
		.table th:nth-child(2),
		.table td:nth-child(2),
		.table th:nth-child(4),
		.table td:nth-child(4) {
			display: none;
		}
	}
</style>
