<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, confirmAction, pushToast, toastError } from '$lib/ui.svelte';
	import { formatBytes } from '$lib/format';
	import type { DiskUsage, IconName, PruneTarget, SystemSummary } from '$lib/types';
	import Icon from './Icon.svelte';

	let { system, onPruned }: { system: SystemSummary | null; onPruned: () => void } = $props();

	let disk = $state<DiskUsage | null>(null);
	let diskLoading = $state(true);
	let diskError = $state<{ message: string; hint?: string } | null>(null);
	let pruning = $state<PruneTarget | null>(null);

	async function loadDisk() {
		diskLoading = true;
		try {
			disk = await api.disk();
			diskError = null;
		} catch (err) {
			diskError = describeError(err, 'Could not read disk usage');
		} finally {
			diskLoading = false;
		}
	}

	// /system/df walks the whole image store, so measure on open and on demand only.
	$effect(() => {
		void loadDisk();
	});

	interface PruneCard {
		target: PruneTarget;
		title: string;
		description: string;
		warning?: string;
		icon: IconName;
		action: string;
		danger: boolean;
		confirmMessage: string;
	}

	const pruneCards: PruneCard[] = [
		{
			target: 'containers',
			title: 'Stopped containers',
			description: 'Deletes every container that is not running. Running containers are left alone.',
			icon: 'box',
			action: 'Prune stopped containers',
			danger: false,
			confirmMessage:
				'All stopped containers will be permanently removed. Their anonymous volumes are kept. Continue?'
		},
		{
			target: 'dangling-images',
			title: 'Dangling images',
			description: 'Untagged image layers that no container references. Always safe to remove.',
			icon: 'image',
			action: 'Prune dangling images',
			danger: false,
			confirmMessage: 'All dangling (untagged, unused) images will be removed. Continue?'
		},
		{
			target: 'unused-images',
			title: 'All unused images',
			description:
				'Every image that no container uses, including tagged ones. Pull or build them again later.',
			warning: 'Tagged images are removed too. Make sure nothing on a host needs them.',
			icon: 'layers',
			action: 'Prune unused images',
			danger: true,
			confirmMessage:
				'All images not used by a container will be removed, including tagged images. You can pull them again later. Continue?'
		},
		{
			target: 'networks',
			title: 'Unused networks',
			description: 'Networks with no containers attached. Docker keeps its built-in networks.',
			icon: 'network',
			action: 'Prune networks',
			danger: false,
			confirmMessage: 'All unused networks will be removed. Built-in networks are kept. Continue?'
		},
		{
			target: 'volumes',
			title: 'Unused volumes',
			description: 'Volumes not attached to any container.',
			warning: 'Any data inside these volumes is lost permanently.',
			icon: 'volume',
			action: 'Prune volumes',
			danger: true,
			confirmMessage:
				'All unused volumes will be deleted and their data lost permanently. This cannot be undone. Continue?'
		},
		{
			target: 'build-cache',
			title: 'Build cache',
			description: 'Layers cached by docker build. Removing them only makes the next build slower.',
			icon: 'layers',
			action: 'Prune build cache',
			danger: false,
			confirmMessage: 'The Docker build cache will be cleared. Continue?'
		}
	];

	async function prune(card: PruneCard) {
		const confirmed = await confirmAction({
			title: card.title,
			message: card.confirmMessage,
			confirmLabel: card.action,
			danger: card.danger
		});
		if (!confirmed) return;

		pruning = card.target;
		try {
			const result = await api.prune(card.target);
			if (result.removed.length === 0) {
				pushToast('info', `${card.title}: nothing to remove`);
			} else {
				pushToast(
					'success',
					`${card.title}: removed ${result.removed.length} item${result.removed.length === 1 ? '' : 's'}`,
					result.reclaimed > 0 ? `${formatBytes(result.reclaimed)} reclaimed` : undefined
				);
			}
			await loadDisk();
			onPruned();
		} catch (err) {
			toastError(err, `Could not prune ${card.title.toLowerCase()}`);
		} finally {
			pruning = null;
		}
	}
</script>

<div class="view">
	<div class="info-grid">
		<div class="card info-card">
			<div class="card-head">
				<span class="icon-badge"><Icon name="server" size={16} /></span>
				<h3>Daemon</h3>
			</div>
			<dl>
				<div><dt>Connection</dt><dd class="mono">{system?.connectionLabel ?? '—'}</dd></div>
				<div><dt>Host name</dt><dd>{system?.name ?? '—'}</dd></div>
				<div><dt>Server version</dt><dd>{system?.serverVersion ?? '—'}</dd></div>
				<div><dt>API version</dt><dd>{system?.apiVersion ?? '—'}</dd></div>
			</dl>
		</div>

		<div class="card info-card">
			<div class="card-head">
				<span class="icon-badge"><Icon name="box" size={16} /></span>
				<h3>Host</h3>
			</div>
			<dl>
				<div><dt>Operating system</dt><dd>{system?.os || '—'}</dd></div>
				<div><dt>Kernel</dt><dd class="mono">{system?.kernelVersion || '—'}</dd></div>
				<div><dt>Architecture</dt><dd>{system?.architecture || '—'}</dd></div>
				<div>
					<dt>Resources</dt>
					<dd>{system ? `${system.cpus} CPUs · ${formatBytes(system.memoryTotal)} RAM` : '—'}</dd>
				</div>
				<div><dt>Storage driver</dt><dd>{system?.storageDriver || '—'}</dd></div>
				<div><dt>Docker root</dt><dd class="mono ellipsis" title={system?.dockerRootDir}>{system?.dockerRootDir || '—'}</dd></div>
			</dl>
		</div>

		<div class="card info-card">
			<div class="card-head">
				<span class="icon-badge"><Icon name="layers" size={16} /></span>
				<h3>Inventory</h3>
			</div>
			<div class="inventory">
				<div class="inv">
					<strong>{system?.containers.running ?? 0}</strong>
					<span>running</span>
				</div>
				<div class="inv">
					<strong>{system?.containers.paused ?? 0}</strong>
					<span>paused</span>
				</div>
				<div class="inv">
					<strong>{system?.containers.stopped ?? 0}</strong>
					<span>stopped</span>
				</div>
				<div class="inv">
					<strong>{system?.images ?? 0}</strong>
					<span>images</span>
				</div>
			</div>
		</div>
	</div>

	<div class="card disk-card">
		<div class="card-head">
			<span class="icon-badge"><Icon name="server" size={16} /></span>
			<h3>Disk usage</h3>
			<div class="toolbar-spacer"></div>
			<button class="btn sm" onclick={loadDisk} disabled={diskLoading}>
				<Icon name="refresh" size={14} /> Recalculate
			</button>
		</div>

		{#if diskError}
			<div class="inline-error">
				<Icon name="alert" />
				<div><strong>{diskError.message}</strong>{#if diskError.hint}<p>{diskError.hint}</p>{/if}</div>
			</div>
		{:else if !disk && diskLoading}
			<div class="loading-block"><span class="spinner"></span> Measuring disk usage…</div>
		{:else if disk}
			<div class="disk-grid">
				<div class="disk-item">
					<span>Images</span>
					<strong>{formatBytes(disk.images.size)}</strong>
					<em>{disk.images.active} active of {disk.images.total}</em>
				</div>
				<div class="disk-item">
					<span>Containers</span>
					<strong>{formatBytes(disk.containers.size)}</strong>
					<em>{disk.containers.active} running of {disk.containers.total}</em>
				</div>
				<div class="disk-item">
					<span>Volumes</span>
					<strong>{formatBytes(disk.volumes.size)}</strong>
					<em>{disk.volumes.active} in use of {disk.volumes.total}</em>
				</div>
				<div class="disk-item">
					<span>Build cache</span>
					<strong>{formatBytes(disk.buildCache.size)}</strong>
					<em>{disk.buildCache.total} entries</em>
				</div>
				<div class="disk-item">
					<span>Image layers</span>
					<strong>{formatBytes(disk.layersSize)}</strong>
					<em>shared layer storage</em>
				</div>
			</div>
		{/if}
	</div>

	<section class="prune-section">
		<div class="section-head">
			<h2>Reclaim space</h2>
			<p class="muted small">
				Each action calls the matching docker prune command. Only resources Docker reports as unused are
				removed.
			</p>
		</div>
		<div class="prune-grid">
			{#each pruneCards as card (card.target)}
				<div class="card prune-card" class:danger={card.danger}>
					<div class="card-head">
						<span class="icon-badge"><Icon name={card.icon} size={16} /></span>
						<h3>{card.title}</h3>
					</div>
					<p class="prune-desc">{card.description}</p>
					{#if card.warning}
						<p class="prune-warning"><Icon name="alert" size={13} /> {card.warning}</p>
					{/if}
					<div class="prune-action">
						<button
							class="btn sm"
							class:danger={card.danger}
							onclick={() => prune(card)}
							disabled={pruning !== null}
						>
							{#if pruning === card.target}
								<span class="spinner"></span>
							{:else}
								<Icon name="trash" size={14} />
							{/if}
							{card.action}
						</button>
					</div>
				</div>
			{/each}
		</div>
	</section>
</div>

<style>
	.view {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.info-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 14px;
	}

	.card {
		padding: 16px;
	}

	.card-head {
		display: flex;
		align-items: center;
		gap: 9px;
		margin-bottom: 12px;
	}

	.card-head h3 {
		font-size: 13.5px;
	}

	.icon-badge {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 8px;
		background: var(--accent-soft);
		color: #9dc0ff;
		flex: none;
	}

	dl {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin: 0;
	}

	dl > div {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		font-size: 12.5px;
	}

	dt {
		color: var(--dim);
		flex: none;
	}

	dd {
		margin: 0;
		text-align: right;
		color: var(--text);
		min-width: 0;
	}

	.ellipsis {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 11.5px;
	}

	.inventory {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.inv {
		display: flex;
		flex-direction: column;
		gap: 0;
		padding: 10px 12px;
		border: 1px solid var(--border);
		border-radius: 9px;
		background: rgba(255, 255, 255, 0.02);
	}

	.inv strong {
		font-size: 21px;
		font-weight: 600;
		letter-spacing: -0.02em;
	}

	.inv span {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--dim);
	}

	.disk-grid {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 10px;
	}

	.disk-item {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 10px 12px;
		border: 1px solid var(--border);
		border-radius: 9px;
		background: rgba(255, 255, 255, 0.02);
		min-width: 0;
	}

	.disk-item span {
		font-size: 10.5px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--dim);
	}

	.disk-item strong {
		font-size: 15px;
		font-weight: 600;
	}

	.disk-item em {
		font-style: normal;
		font-size: 11px;
		color: var(--dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.section-head {
		display: flex;
		flex-direction: column;
		gap: 3px;
		margin-bottom: 10px;
	}

	.section-head h2 {
		font-size: 15px;
	}

	.prune-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 14px;
	}

	.prune-card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 16px;
	}

	.prune-card.danger {
		border-color: rgba(255, 107, 107, 0.22);
	}

	.prune-card .card-head {
		margin-bottom: 0;
	}

	.prune-desc {
		font-size: 12.5px;
		color: var(--muted);
		line-height: 1.5;
	}

	.prune-warning {
		display: flex;
		align-items: flex-start;
		gap: 6px;
		font-size: 11.5px;
		color: #ffb0b0;
		background: rgba(255, 107, 107, 0.08);
		border: 1px solid rgba(255, 107, 107, 0.22);
		border-radius: 7px;
		padding: 6px 8px;
	}

	.prune-warning :global(svg) {
		flex: none;
		margin-top: 1px;
	}

	.prune-action {
		margin-top: auto;
		padding-top: 4px;
	}

	@media (max-width: 1080px) {
		.info-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.prune-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.disk-grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (max-width: 680px) {
		.info-grid,
		.prune-grid {
			grid-template-columns: minmax(0, 1fr);
		}

		.disk-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
