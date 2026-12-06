<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, confirmAction, pushToast, toastError } from '$lib/ui.svelte';
	import { shortId } from '$lib/format';
	import type { NetworkSummary } from '$lib/types';
	import Icon from './Icon.svelte';

	let { refreshKey }: { refreshKey: number } = $props();

	let networks = $state<NetworkSummary[]>([]);
	let loading = $state(true);
	let error = $state<{ message: string; hint?: string } | null>(null);
	let query = $state('');
	let busy = $state<Record<string, boolean>>({});

	const builtin = ['bridge', 'host', 'none'];

	let visible = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		if (!needle) return networks;
		return networks.filter(
			(network) =>
				network.name.toLowerCase().includes(needle) ||
				network.driver.toLowerCase().includes(needle) ||
				network.id.startsWith(needle)
		);
	});

	let loadToken = 0;

	async function load() {
		const token = ++loadToken;
		try {
			const data = await api.networks();
			if (token !== loadToken) return;
			networks = data;
			error = null;
		} catch (err) {
			if (token === loadToken) error = describeError(err, 'Failed to load networks');
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	$effect(() => {
		void refreshKey;
		void load();
	});

	async function remove(network: NetworkSummary) {
		const confirmed = await confirmAction({
			title: `Remove network ${network.name}?`,
			message:
				network.containerCount > 0
					? `This network is attached to ${network.containerCount} container(s). Disconnect or remove them first.`
					: 'The network will be permanently deleted. This cannot be undone.',
			confirmLabel: 'Remove network',
			danger: true
		});
		if (!confirmed) return;

		busy[network.id] = true;
		try {
			await api.removeNetwork(network.id);
			pushToast('success', `Removed network ${network.name}`);
			await load();
		} catch (err) {
			toastError(err, `Could not remove ${network.name}`);
		} finally {
			delete busy[network.id];
		}
	}
</script>

<div class="view">
	<div class="toolbar">
		<div class="search">
			<Icon name="search" size={14} />
			<input class="input" placeholder="Filter by name or driver" bind:value={query} />
		</div>
		<div class="toolbar-spacer"></div>
		<span class="muted small">{networks.length} networks</span>
	</div>

	{#if error}
		<div class="inline-error">
			<Icon name="alert" />
			<div><strong>{error.message}</strong>{#if error.hint}<p>{error.hint}</p>{/if}</div>
		</div>
	{:else if loading && networks.length === 0}
		<div class="loading-block"><span class="spinner"></span> Reading networks…</div>
	{:else if visible.length === 0}
		<div class="empty">
			<Icon name="network" size={26} />
			<h3>{networks.length === 0 ? 'No networks found' : 'No networks match'}</h3>
			<p>Docker creates a default bridge network. Compose projects add their own networks.</p>
		</div>
	{:else}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Name</th>
						<th>Driver</th>
						<th>Scope</th>
						<th>Subnet</th>
						<th>Containers</th>
						<th class="actions-cell">Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each visible as network (network.id)}
						<tr>
							<td>
								<div class="name-cell">
									<span class="strong">{network.name}</span>
									{#if builtin.includes(network.name)}
										<span class="badge">built-in</span>
									{/if}
									{#if network.internal}<span class="badge tone-accent">internal</span>{/if}
									<span class="mono muted tiny">{shortId(network.id, 10)}</span>
								</div>
							</td>
							<td><span class="chip">{network.driver}</span></td>
							<td class="muted">{network.scope}</td>
							<td class="mono small">
								{network.subnets.length ? network.subnets.join(', ') : '—'}
							</td>
							<td class="muted">{network.containerCount}</td>
							<td class="actions-cell">
								<button
									class="btn sm icon danger"
									title={builtin.includes(network.name) ? 'Built-in networks cannot be removed' : 'Remove network'}
									aria-label="Remove network {network.name}"
									disabled={builtin.includes(network.name) || !!busy[network.id]}
									onclick={() => remove(network)}><Icon name="trash" size={14} /></button
								>
								{#if busy[network.id]}<span class="spinner"></span>{/if}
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

	.name-cell {
		display: flex;
		align-items: center;
		gap: 7px;
		flex-wrap: wrap;
	}

	.tiny {
		font-size: 11px;
	}

	@media (max-width: 900px) {
		.table th:nth-child(3),
		.table td:nth-child(3),
		.table th:nth-child(5),
		.table td:nth-child(5) {
			display: none;
		}
	}

	@media (max-width: 680px) {
		.table th:nth-child(4),
		.table td:nth-child(4) {
			display: none;
		}
	}
</style>
