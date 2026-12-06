<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, confirmAction, pushToast, toastError } from '$lib/ui.svelte';
	import { formatBytes, formatUnixDate, relativeTime, shortId } from '$lib/format';
	import type { ImageSummary } from '$lib/types';
	import Icon from './Icon.svelte';
	import PullDialog from './PullDialog.svelte';
	import RunDialog from './RunDialog.svelte';

	let { refreshKey, onChanged }: { refreshKey: number; onChanged?: () => void } = $props();

	let images = $state<ImageSummary[]>([]);
	let pullOpen = $state(false);
	let runImage = $state<string | null>(null);
	let loading = $state(true);
	let error = $state<{ message: string; hint?: string } | null>(null);
	let query = $state('');
	let scope = $state<'all' | 'used' | 'unused'>('all');
	let busy = $state<Record<string, boolean>>({});

	let visible = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		return images.filter((image) => {
			const used = image.containers !== undefined && image.containers > 0;
			// Unknown counts stay in All only: never report them as used or unused.
			if (scope === 'used' && !used) return false;
			if (scope === 'unused' && image.containers !== 0) return false;
			if (!needle) return true;
			return (
				image.tags.some((tag) => tag.toLowerCase().includes(needle)) ||
				image.id.startsWith(needle) ||
				image.digests.some((digest) => digest.toLowerCase().includes(needle))
			);
		});
	});

	let totalSize = $derived(images.reduce((sum, image) => sum + image.size, 0));
	let loadToken = 0;

	async function load() {
		const token = ++loadToken;
		try {
			const data = await api.images();
			if (token !== loadToken) return;
			images = data;
			error = null;
		} catch (err) {
			if (token === loadToken) error = describeError(err, 'Failed to load images');
		} finally {
			if (token === loadToken) loading = false;
		}
	}

	$effect(() => {
		void refreshKey;
		void load();
	});

	// The page owns a refresh key; only fall back to a local reload when used stand-alone.
	function afterChange() {
		if (onChanged) onChanged();
		else void load();
	}

	async function remove(image: ImageSummary) {
		const label = image.tags[0] ?? shortId(image.id);
		const confirmed = await confirmAction({
			title: `Remove image ${label}?`,
			message:
				image.containers === undefined
					? 'Docker did not report which containers use this image, so removal may be refused. The image and its layers will be deleted from this host. This cannot be undone.'
					: image.containers > 0
						? `This image is used by ${image.containers} container(s). Docker will refuse to remove it while those containers exist.`
						: 'The image and its layers will be deleted from this host. This cannot be undone.',
			confirmLabel: 'Remove image',
			danger: true
		});
		if (!confirmed) return;

		busy[image.id] = true;
		try {
			await api.removeImage(image.id, false);
			pushToast('success', `Removed image ${label}`);
			await load();
		} catch (err) {
			toastError(err, `Could not remove ${label}`);
		} finally {
			delete busy[image.id];
		}
	}
</script>

<div class="view">
	<div class="toolbar">
		<div class="segmented">
			<button class:active={scope === 'all'} onclick={() => (scope = 'all')}>
				All <span class="count">{images.length}</span>
			</button>
			<button class:active={scope === 'used'} onclick={() => (scope = 'used')}>
				In use
			</button>
			<button class:active={scope === 'unused'} onclick={() => (scope = 'unused')}>
				Unused
			</button>
		</div>
		<div class="search">
			<Icon name="search" size={14} />
			<input class="input" placeholder="Filter by tag, digest or id" bind:value={query} />
		</div>
		<div class="toolbar-spacer"></div>
		<span class="muted small">{formatBytes(totalSize)} on disk</span>
		<button class="btn primary" onclick={() => (pullOpen = true)}>
			<Icon name="download" size={14} /> Pull image
		</button>
	</div>

	{#if error}
		<div class="inline-error">
			<Icon name="alert" />
			<div><strong>{error.message}</strong>{#if error.hint}<p>{error.hint}</p>{/if}</div>
		</div>
	{:else if loading && images.length === 0}
		<div class="loading-block"><span class="spinner"></span> Reading images…</div>
	{:else if visible.length === 0}
		<div class="empty">
			<Icon name="image" size={26} />
			<h3>{images.length === 0 ? 'No images on this host' : 'No images match'}</h3>
			<p>
				{images.length === 0
					? 'Pull an image with docker pull, or build one with docker build.'
					: 'Try another filter or clear the search box.'}
			</p>
		</div>
	{:else}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Repository</th>
						<th>Image ID</th>
						<th>Size</th>
						<th>Created</th>
						<th>Used by</th>
						<th class="actions-cell">Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each visible as image (image.id)}
						<tr>
							<td>
								<div class="tags">
									{#each image.tags.slice(0, 3) as tag (tag)}
										<span class="chip mono">{tag}</span>
									{/each}
									{#if image.tags.length > 3}
										<span class="chip mono">+{image.tags.length - 3}</span>
									{/if}
									{#if image.dangling}
										<span class="badge tone-warn">untagged</span>
									{/if}
								</div>
							</td>
							<td class="mono id" title={image.id}>{shortId(image.id)}</td>
							<td class="mono">{formatBytes(image.size)}</td>
							<td title={formatUnixDate(image.created)}>{relativeTime(image.created)}</td>
							<td>
								{#if image.containers === undefined}
									<span
										class="badge tone-warn"
										title="Docker returned no container count for this image"
										>unknown</span
									>
								{:else if image.containers > 0}
									<span class="muted">{image.containers} container{image.containers === 1 ? '' : 's'}</span>
								{:else}
									<span class="badge">unused</span>
								{/if}
							</td>
							<td class="actions-cell">
								<button
									class="btn sm icon"
									title="Run a container from this image"
									aria-label="Run a container from {image.tags[0] ?? shortId(image.id)}"
									onclick={() => (runImage = image.tags[0] ?? image.id)}
								>
									<Icon name="play" size={14} />
								</button>
								<button
									class="btn sm icon danger"
									title="Remove image"
									aria-label="Remove image {image.tags[0] ?? shortId(image.id)}"
									disabled={!!busy[image.id]}
									onclick={() => remove(image)}><Icon name="trash" size={14} /></button
								>
								{#if busy[image.id]}<span class="spinner"></span>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

{#if pullOpen}
	<PullDialog onclose={() => (pullOpen = false)} onpulled={afterChange} />
{/if}

{#if runImage}
	<RunDialog image={runImage} onclose={() => (runImage = null)} oncreated={afterChange} />
{/if}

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
		min-width: 220px;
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

	.count {
		margin-left: 4px;
		color: var(--dim);
		font-size: 11px;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		align-items: center;
	}

	.id {
		color: var(--muted);
		font-size: 12px;
	}

	@media (max-width: 900px) {
		.table th:nth-child(5),
		.table td:nth-child(5) {
			display: none;
		}
	}

	@media (max-width: 720px) {
		.table th:nth-child(4),
		.table td:nth-child(4) {
			display: none;
		}
	}
</style>
