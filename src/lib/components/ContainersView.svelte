<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, confirmAction, pushToast, toastError } from '$lib/ui.svelte';
	import { formatPorts, formatUnixDate, relativeTime } from '$lib/format';
	import type { ContainerAction, ContainerSummary } from '$lib/types';
	import Icon from './Icon.svelte';
	import RunDialog from './RunDialog.svelte';

	let {
		refreshKey,
		onChanged,
		onLogs,
		onInspect
	}: {
		refreshKey: number;
		onChanged?: () => void;
		onLogs: (container: ContainerSummary) => void;
		onInspect: (container: ContainerSummary) => void;
	} = $props();

	let containers = $state<ContainerSummary[]>([]);
	let loading = $state(true);
	let error = $state<{ message: string; hint?: string } | null>(null);
	let filter = $state<'all' | 'running' | 'stopped'>('all');
	let query = $state('');
	let busy = $state<Record<string, ContainerAction | 'remove'>>({});
	let bulkBusy = $state(false);
	let collapsed = $state<Record<string, boolean>>({});
	let runOpen = $state(false);

	const activeStates = ['running', 'paused', 'restarting'];

	const isStartable = (container: ContainerSummary) =>
		container.state === 'exited' || container.state === 'created' || container.state === 'paused';
	const isStoppable = (container: ContainerSummary) => activeStates.includes(container.state);

	let runningCount = $derived(containers.filter(isStoppable).length);
	let stoppedCount = $derived(containers.length - runningCount);

	let visible = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		return containers.filter((container) => {
			const isActive = activeStates.includes(container.state);
			if (filter === 'running' && !isActive) return false;
			if (filter === 'stopped' && isActive) return false;
			if (!needle) return true;
			return (
				container.name.toLowerCase().includes(needle) ||
				container.image.toLowerCase().includes(needle) ||
				container.state.includes(needle) ||
				container.id.startsWith(needle)
			);
		});
	});

	interface Section {
		project?: string;
		/** Every container in the project, ignoring the current filter. */
		members: ContainerSummary[];
		/** Containers that pass the current filter. */
		shown: ContainerSummary[];
	}

	type Row =
		| { key: string; kind: 'group'; project: string; members: ContainerSummary[] }
		| { key: string; kind: 'container'; container: ContainerSummary; grouped: boolean };

	let sections = $derived.by<Section[]>(() => {
		const projects = new Map<string, ContainerSummary[]>();
		const standalone: ContainerSummary[] = [];
		for (const container of visible) {
			if (!container.composeProject) {
				standalone.push(container);
				continue;
			}
			const list = projects.get(container.composeProject) ?? [];
			list.push(container);
			projects.set(container.composeProject, list);
		}

		const section = (project: string, shown: ContainerSummary[]): Section => ({
			project,
			shown,
			members: containers.filter((container) => container.composeProject === project)
		});

		const sections = [...projects.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([project, shown]) => section(project, shown));
		if (standalone.length > 0) sections.push({ shown: standalone, members: standalone });
		return sections;
	});

	let rows = $derived.by<Row[]>(() => {
		const result: Row[] = [];
		for (const section of sections) {
			if (section.project) {
				result.push({
					key: `group:${section.project}`,
					kind: 'group',
					project: section.project,
					members: section.members
				});
				if (collapsed[section.project]) continue;
			}
			for (const container of section.shown) {
				result.push({
					key: container.id,
					kind: 'container',
					container,
					grouped: Boolean(section.project)
				});
			}
		}
		return result;
	});

	let loadToken = 0;

	async function load() {
		const token = ++loadToken;
		try {
			const data = await api.containers();
			if (token !== loadToken) return;
			containers = data;
			error = null;
		} catch (err) {
			if (token === loadToken) error = describeError(err, 'Failed to load containers');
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

	const doneLabel: Record<ContainerAction, string> = {
		start: 'Started',
		stop: 'Stopped',
		restart: 'Restarted',
		pause: 'Paused',
		unpause: 'Resumed'
	};

	async function act(container: ContainerSummary, action: ContainerAction) {
		busy[container.id] = action;
		try {
			await api.containerAction(container.id, action);
			pushToast('success', `${doneLabel[action]} ${container.name}`);
			await load();
		} catch (err) {
			toastError(err, `Could not ${action} ${container.name}`);
		} finally {
			delete busy[container.id];
		}
	}

	async function bulkAct(
		row: { project: string; members: ContainerSummary[] },
		action: 'start' | 'stop' | 'restart'
	) {
		const targets = row.members.filter(action === 'start' ? isStartable : isStoppable);
		if (targets.length === 0) return;

		bulkBusy = true;
		let failures = 0;
		await Promise.all(
			targets.map(async (container) => {
				busy[container.id] = action;
				try {
					if (container.state === 'paused') {
						await api.containerAction(container.id, 'unpause');
						if (action === 'start') return;
					}
					await api.containerAction(container.id, action);
				} catch (err) {
					failures += 1;
					if (failures === 1) toastError(err, `Could not ${action} ${container.name}`);
				} finally {
					delete busy[container.id];
				}
			})
		);
		bulkBusy = false;
		if (failures === 0) {
			const past = action === 'start' ? 'Started' : action === 'stop' ? 'Stopped' : 'Restarted';
			pushToast(
				'success',
				`${past} ${targets.length} container${targets.length === 1 ? '' : 's'} in ${row.project}`
			);
		}
		afterChange();
	}

	async function remove(container: ContainerSummary) {
		const isActive = activeStates.includes(container.state);
		const confirmed = await confirmAction({
			title: `Remove ${container.name}?`,
			message: isActive
				? 'This container is active. It will be stopped and permanently removed. Anonymous volumes are kept. This cannot be undone.'
				: 'The container will be permanently removed. Anonymous volumes are kept. This cannot be undone.',
			confirmLabel: 'Remove container',
			danger: true
		});
		if (!confirmed) return;

		busy[container.id] = 'remove';
		try {
			await api.removeContainer(container.id, isActive);
			pushToast('success', `Removed ${container.name}`);
			await load();
		} catch (err) {
			toastError(err, `Could not remove ${container.name}`);
		} finally {
			delete busy[container.id];
		}
	}
</script>

<div class="view">
	<div class="toolbar">
		<div class="segmented">
			<button class:active={filter === 'all'} onclick={() => (filter = 'all')}>
				All <span class="count">{containers.length}</span>
			</button>
			<button class:active={filter === 'running'} onclick={() => (filter = 'running')}>
				Active <span class="count">{runningCount}</span>
			</button>
			<button class:active={filter === 'stopped'} onclick={() => (filter = 'stopped')}>
				Stopped <span class="count">{stoppedCount}</span>
			</button>
		</div>
		<div class="search">
			<Icon name="search" size={14} />
			<input class="input" placeholder="Filter by name, image or id" bind:value={query} />
		</div>
		<div class="toolbar-spacer"></div>
		<span class="muted small">{visible.length} shown</span>
		<button class="btn primary" onclick={() => (runOpen = true)}>
			<Icon name="play" size={14} /> Run container
		</button>
	</div>

	{#if error}
		<div class="inline-error">
			<Icon name="alert" />
			<div>
				<strong>{error.message}</strong>
				{#if error.hint}<p>{error.hint}</p>{/if}
			</div>
		</div>
	{:else if loading && containers.length === 0}
		<div class="loading-block"><span class="spinner"></span> Reading container list…</div>
	{:else if visible.length === 0}
		<div class="empty">
			<Icon name="box" size={26} />
			<h3>{containers.length === 0 ? 'No containers found' : 'Nothing matches that filter'}</h3>
			<p>
				{containers.length === 0
					? 'Run one from an image, or start a compose project, and it will show up here.'
					: 'Try a different filter or clear the search box.'}
			</p>
		</div>
	{:else}
		<div class="list">
			<div class="list-head row">
				<span></span>
				<span>Container</span>
				<span>Status</span>
				<span class="ports-col">Ports</span>
				<span class="actions-col">Actions</span>
			</div>

			{#each rows as row (row.key)}
				{#if row.kind === 'group'}
					<div class="group-head">
						<button
							class="group-toggle"
							onclick={() => (collapsed[row.project] = !collapsed[row.project])}
							aria-expanded={!collapsed[row.project]}
							title={collapsed[row.project] ? 'Expand project' : 'Collapse project'}
						>
							<span class="chevron" class:open={!collapsed[row.project]}></span>
							<span class="strong">{row.project}</span>
							<span class="badge tone-accent">compose</span>
							<span class="muted small">
								{row.members.filter(isStoppable).length} of {row.members.length} up
							</span>
						</button>
						<div class="group-actions">
							<button
								class="btn sm"
								disabled={bulkBusy || !row.members.some(isStartable)}
								onclick={() => bulkAct(row, 'start')}
								title="Start every container in {row.project}"
							>
								<Icon name="play" size={13} /> Start
							</button>
							<button
								class="btn sm"
								disabled={bulkBusy || !row.members.some(isStoppable)}
								onclick={() => bulkAct(row, 'stop')}
								title="Stop every container in {row.project}"
							>
								<Icon name="stop" size={13} /> Stop
							</button>
							<button
								class="btn sm"
								disabled={bulkBusy || !row.members.some(isStoppable)}
								onclick={() => bulkAct(row, 'restart')}
								title="Restart every container in {row.project}"
							>
								<Icon name="restart" size={13} /> Restart
							</button>
						</div>
					</div>
				{:else}
					{@const container = row.container}
					{@const ports = formatPorts(container.ports)}
					<div class="row" class:grouped={row.grouped} class:inactive={container.state === 'exited' || container.state === 'created'}>
						<span class="dot state-{container.state}" title={container.state}></span>
						<div class="cell name">
							<div class="line">
								<span class="name-text">{container.name}</span>
								<span class="badge state-{container.state}">{container.state}</span>
							</div>
							<div class="sub mono" title={container.image}>{container.image}</div>
						</div>
						<div class="cell status">
							<span class="status-text">{container.status || container.state}</span>
							<span class="muted small" title={formatUnixDate(container.created)}>
								created {relativeTime(container.created)}
							</span>
						</div>
						<div class="cell ports ports-col">
							{#each ports.slice(0, 2) as port (port)}
								<span class="chip mono">{port}</span>
							{/each}
							{#if ports.length > 2}
								<span class="chip mono">+{ports.length - 2} more</span>
							{/if}
							{#if ports.length === 0}
								<span class="muted small">no published ports</span>
							{/if}
						</div>
						<div class="cell actions">
							<button class="btn sm" onclick={() => onLogs(container)} title="View logs">
								<Icon name="terminal" size={14} /> Logs
							</button>
							{#if container.state === 'running'}
								<button
									class="btn sm icon"
									title="Stop"
									aria-label="Stop {container.name}"
									onclick={() => act(container, 'stop')}
									disabled={!!busy[container.id]}><Icon name="stop" size={14} /></button
								>
								<button
									class="btn sm icon"
									title="Restart"
									aria-label="Restart {container.name}"
									onclick={() => act(container, 'restart')}
									disabled={!!busy[container.id]}><Icon name="restart" size={14} /></button
								>
								<button
									class="btn sm icon"
									title="Pause"
									aria-label="Pause {container.name}"
									onclick={() => act(container, 'pause')}
									disabled={!!busy[container.id]}><Icon name="pause" size={14} /></button
								>
							{:else if container.state === 'paused'}
								<button
									class="btn sm"
									onclick={() => act(container, 'unpause')}
									disabled={!!busy[container.id]}
								>
									<Icon name="play" size={14} /> Resume
								</button>
								<button
									class="btn sm icon"
									title="Stop"
									aria-label="Stop {container.name}"
									onclick={() => act(container, 'stop')}
									disabled={!!busy[container.id]}><Icon name="stop" size={14} /></button
								>
							{:else}
								<button
									class="btn sm"
									onclick={() => act(container, 'start')}
									disabled={!!busy[container.id]}
								>
									<Icon name="play" size={14} /> Start
								</button>
							{/if}
							<button
								class="btn sm icon"
								title="Inspect JSON"
								aria-label="Inspect {container.name}"
								onclick={() => onInspect(container)}><Icon name="code" size={14} /></button
							>
							<button
								class="btn sm icon danger"
								title="Remove"
								aria-label="Remove {container.name}"
								onclick={() => remove(container)}
								disabled={!!busy[container.id]}><Icon name="trash" size={14} /></button
							>
							{#if busy[container.id] && busy[container.id] !== 'remove'}
								<span class="spinner"></span>
							{/if}
						</div>
					</div>
				{/if}
			{/each}
		</div>
	{/if}
</div>

{#if runOpen}
			<RunDialog onclose={() => (runOpen = false)} oncreated={afterChange} />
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
		min-width: 210px;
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

	.list {
		border: 1px solid var(--border);
		border-radius: 12px;
		background: var(--panel);
		overflow: hidden;
	}

	.row {
		display: grid;
		grid-template-columns: 10px minmax(180px, 1.3fr) minmax(150px, 1.1fr) minmax(150px, 1fr) auto;
		gap: 14px;
		align-items: center;
		padding: 12px 16px;
		border-bottom: 1px solid rgba(29, 39, 52, 0.7);
	}

	.row:last-child {
		border-bottom: 0;
	}

	.row.grouped {
		box-shadow: inset 2px 0 0 rgba(77, 141, 255, 0.22);
	}

	.row.inactive .name-text {
		color: #b7c2d2;
	}

	.row:not(.list-head):hover {
		background: rgba(255, 255, 255, 0.016);
	}

	.list-head {
		position: sticky;
		top: 0;
		z-index: 1;
		padding-top: 9px;
		padding-bottom: 9px;
		background: #0d131b;
		font-size: 10.5px;
		font-weight: 600;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--dim);
	}

	.list-head .actions-col,
	.list-head .ports-col {
		pointer-events: none;
	}

	.actions-col {
		text-align: right;
	}

	.group-head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 7px 12px 7px 10px;
		border-bottom: 1px solid rgba(29, 39, 52, 0.7);
		background: rgba(255, 255, 255, 0.025);
	}

	.group-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		padding: 3px 5px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--text);
		cursor: pointer;
	}

	.group-toggle:hover {
		background: rgba(255, 255, 255, 0.05);
	}

	.chevron {
		width: 0;
		height: 0;
		flex: none;
		border-left: 5px solid var(--dim);
		border-top: 4px solid transparent;
		border-bottom: 4px solid transparent;
		transition: transform 0.15s ease;
	}

	.chevron.open {
		transform: rotate(90deg);
	}

	.group-actions {
		margin-left: auto;
		display: flex;
		gap: 4px;
		flex: none;
	}

	.cell {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.line {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	.name-text {
		font-weight: 600;
		font-size: 13.5px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sub {
		font-size: 11.5px;
		color: var(--dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.status-text {
		font-size: 12.5px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ports {
		flex-direction: row;
		flex-wrap: wrap;
		gap: 4px;
	}

	.actions {
		flex-direction: row;
		align-items: center;
		justify-content: flex-end;
		gap: 5px;
		flex-wrap: nowrap;
	}

	@media (max-width: 1100px) {
		.row {
			grid-template-columns: 10px minmax(160px, 1.4fr) minmax(140px, 1fr) auto;
		}

		.ports-col {
			display: none;
		}
	}

	@media (max-width: 760px) {
		.row {
			grid-template-columns: 10px minmax(0, 1fr) auto;
			row-gap: 8px;
		}

		.name,
		.status,
		.actions {
			grid-column: 2 / 4;
		}

		.actions {
			justify-content: flex-start;
			flex-wrap: wrap;
		}

		.group-head {
			flex-wrap: wrap;
		}

		.group-actions {
			margin-left: 0;
		}
	}
</style>
