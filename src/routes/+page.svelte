<script lang="ts">
	import { api, ApiError } from '$lib/api';
	import type { ContainerSummary, IconName, SystemSummary } from '$lib/types';
	import ContainersView from '$lib/components/ContainersView.svelte';
	import ImagesView from '$lib/components/ImagesView.svelte';
	import NetworksView from '$lib/components/NetworksView.svelte';
	import VolumesView from '$lib/components/VolumesView.svelte';
	import SystemView from '$lib/components/SystemView.svelte';
	import LogsDrawer from '$lib/components/LogsDrawer.svelte';
	import InspectDrawer from '$lib/components/InspectDrawer.svelte';
	import ConfirmHost from '$lib/components/ConfirmHost.svelte';
	import Toasts from '$lib/components/Toasts.svelte';
	import Icon from '$lib/components/Icon.svelte';

	type Tab = 'containers' | 'images' | 'networks' | 'volumes' | 'system';

	const tabs: { id: Tab; label: string; icon: IconName; description: string }[] = [
		{
			id: 'containers',
			label: 'Containers',
			icon: 'box',
			description: 'Start, stop, inspect and clean up containers on this host.'
		},
		{
			id: 'images',
			label: 'Images',
			icon: 'image',
			description: 'Images stored by the Docker daemon.'
		},
		{
			id: 'networks',
			label: 'Networks',
			icon: 'network',
			description: 'Networks available to your containers.'
		},
		{
			id: 'volumes',
			label: 'Volumes',
			icon: 'volume',
			description: 'Persistent volumes managed by Docker.'
		},
		{
			id: 'system',
			label: 'System',
			icon: 'server',
			description: 'Daemon details, disk usage and safe cleanup.'
		}
	];

	let tab = $state<Tab>('containers');
	let refreshKey = $state(0);
	let autoRefresh = $state(true);
	let system = $state<SystemSummary | null>(null);
	let connectionError = $state<{ message: string; hint?: string } | null>(null);
	let logsFor = $state<ContainerSummary | null>(null);
	let inspectFor = $state<ContainerSummary | null>(null);

	let activeTab = $derived(tabs.find((item) => item.id === tab) ?? tabs[0]);

	async function loadSystem() {
		try {
			system = await api.system();
			connectionError = null;
		} catch (err) {
			system = null;
			connectionError =
				err instanceof ApiError
					? { message: err.message, hint: err.hint }
					: {
							message: err instanceof Error ? err.message : 'Cannot reach the Docker daemon'
						};
		}
	}

	$effect(() => {
		void refreshKey;
		void loadSystem();
	});

	$effect(() => {
		if (!autoRefresh) return;
		const timer = setInterval(() => {
			refreshKey += 1;
		}, 6000);
		return () => clearInterval(timer);
	});

	function refresh() {
		refreshKey += 1;
	}
</script>

<svelte:head>
	<title>Dockside · Docker control panel</title>
	<meta
		name="description"
		content="A lightweight browser UI for Docker on Linux and WSL2: containers, images, networks, volumes, logs and pruning."
	/>
</svelte:head>

<div class="shell">
	<aside class="sidebar">
		<div class="brand">
			<div class="brand-mark"><Icon name="box" size={19} /></div>
			<div class="brand-text">
				<span class="brand-name">Dockside</span>
				<span class="brand-sub">Docker control panel</span>
			</div>
		</div>

		<nav class="nav" aria-label="Sections">
			{#each tabs as item (item.id)}
				<button
					class="nav-item"
					class:active={tab === item.id}
					onclick={() => (tab = item.id)}
					aria-current={tab === item.id ? 'page' : undefined}
				>
					<Icon name={item.icon} size={16} />
					<span class="nav-label">{item.label}</span>
					{#if item.id === 'containers' && system}
						<span class="nav-count">{system.containers.running}/{system.containers.total}</span>
					{:else if item.id === 'images' && system}
						<span class="nav-count">{system.images}</span>
					{/if}
				</button>
			{/each}
		</nav>

		<div class="sidebar-foot">
			<span class="dot {connectionError ? 'state-dead' : 'state-running'}"></span>
			<div class="foot-text">
				<span>
					{connectionError
						? 'Docker unreachable'
						: system
							? `Docker ${system.serverVersion}`
							: 'Connecting…'}
				</span>
				<code title={system?.connectionLabel}>{system?.connectionLabel ?? 'checking socket'}</code>
			</div>
		</div>
	</aside>

	<main>
		<header class="topbar">
			<div class="topbar-titles">
				<h1>{activeTab.label}</h1>
				<p>{activeTab.description}</p>
			</div>
			<div class="topbar-actions">
				{#if system}
					<span class="host-pill mono" title="Connected Docker host">
						<Icon name="server" size={13} /> {system.name}
					</span>
				{/if}
				<label class="check">
					<input type="checkbox" bind:checked={autoRefresh} />
					Auto refresh
				</label>
				<button class="btn icon" onclick={refresh} title="Refresh now" aria-label="Refresh now">
					<Icon name="refresh" />
				</button>
			</div>
		</header>

		<section class="content">
			{#if connectionError}
				<div class="offline card">
					<div class="offline-icon"><Icon name="box" size={30} /></div>
					<h2>Can’t reach the Docker daemon</h2>
					<p class="offline-message mono">{connectionError.message}</p>
					{#if connectionError.hint}
						<p class="offline-hint">{connectionError.hint}</p>
					{/if}
					<button class="btn primary" onclick={refresh}>
						<Icon name="refresh" size={14} /> Try again
					</button>
					<div class="offline-tips">
						<span class="section-title">Things to check</span>
						<ul>
							<li>Docker is running — <code>docker info</code> should work in a terminal.</li>
							<li>
								Your user can access the socket. Add it with
								<code>sudo usermod -aG docker $USER</code>, then log out and back in.
							</li>
							<li>
								Custom socket: start with
								<code>DOCKER_HOST=unix:///path/to/docker.sock npm start</code>.
							</li>
							<li>
								WSL2: enable your distro under Docker Desktop → Settings → Resources → WSL
								integration.
							</li>
						</ul>
					</div>
				</div>
			{:else if tab === 'containers'}
				<ContainersView
					{refreshKey}
					onChanged={refresh}
					onLogs={(container) => (logsFor = container)}
					onInspect={(container) => (inspectFor = container)}
				/>
			{:else if tab === 'images'}
				<ImagesView {refreshKey} onChanged={refresh} />
			{:else if tab === 'networks'}
				<NetworksView {refreshKey} />
			{:else if tab === 'volumes'}
				<VolumesView {refreshKey} />
			{:else}
				<SystemView {system} onPruned={refresh} />
			{/if}
		</section>
	</main>
</div>

{#if logsFor}
	<LogsDrawer container={logsFor} onclose={() => (logsFor = null)} />
{/if}
{#if inspectFor}
	<InspectDrawer container={inspectFor} onclose={() => (inspectFor = null)} />
{/if}

<ConfirmHost />
<Toasts />

<style>
	.shell {
		display: grid;
		grid-template-columns: 236px minmax(0, 1fr);
		min-height: 100vh;
	}

	/* ---------- sidebar ---------- */

	.sidebar {
		position: sticky;
		top: 0;
		height: 100vh;
		display: flex;
		flex-direction: column;
		gap: 22px;
		padding: 20px 14px 16px;
		border-right: 1px solid var(--border);
		background: rgba(8, 11, 17, 0.72);
		backdrop-filter: blur(14px);
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 0 6px;
	}

	.brand-mark {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 9px;
		background: linear-gradient(160deg, rgba(77, 141, 255, 0.28), rgba(77, 141, 255, 0.08));
		border: 1px solid rgba(77, 141, 255, 0.35);
		color: #cfe0ff;
		flex: none;
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.2;
	}

	.brand-name {
		font-weight: 650;
		font-size: 14.5px;
		letter-spacing: -0.01em;
	}

	.brand-sub {
		font-size: 10.5px;
		color: var(--dim);
		letter-spacing: 0.02em;
	}

	.nav {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}

	.nav-item {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 8px 10px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: transparent;
		color: var(--muted);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		text-align: left;
		transition:
			background 0.13s ease,
			color 0.13s ease,
			border-color 0.13s ease;
	}

	.nav-item:hover {
		background: rgba(255, 255, 255, 0.035);
		color: var(--text);
	}

	.nav-item.active {
		background: linear-gradient(90deg, rgba(77, 141, 255, 0.16), rgba(77, 141, 255, 0.05));
		border-color: rgba(77, 141, 255, 0.28);
		color: #eaf2ff;
	}

	.nav-item.active :global(svg) {
		color: #8fb5ff;
	}

	.nav-label {
		flex: 1;
	}

	.nav-count {
		font-size: 10.5px;
		font-weight: 600;
		color: var(--dim);
		background: rgba(255, 255, 255, 0.05);
		border-radius: 5px;
		padding: 1px 5px;
	}

	.sidebar-foot {
		margin-top: auto;
		display: flex;
		align-items: center;
		gap: 9px;
		padding: 10px;
		border: 1px solid var(--border);
		border-radius: 9px;
		background: rgba(255, 255, 255, 0.02);
	}

	.foot-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		gap: 1px;
		font-size: 11.5px;
	}

	.foot-text code {
		font-size: 10px;
		color: var(--dim);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* ---------- main ---------- */

	main {
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 18px;
		padding: 20px 28px 16px;
		border-bottom: 1px solid var(--border);
		background: rgba(8, 11, 17, 0.4);
	}

	.topbar-titles h1 {
		font-size: 19px;
	}

	.topbar-titles p {
		margin-top: 2px;
		font-size: 12.5px;
		color: var(--muted);
	}

	.topbar-actions {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}

	.host-pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 11.5px;
		color: var(--muted);
		padding: 4px 8px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.02);
	}

	.content {
		padding: 20px 28px 64px;
	}

	/* ---------- offline ---------- */

	.offline {
		max-width: 640px;
		margin: 32px auto 0;
		padding: 32px;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 10px;
	}

	.offline-icon {
		display: grid;
		place-items: center;
		width: 58px;
		height: 58px;
		border-radius: 16px;
		background: rgba(240, 181, 69, 0.12);
		border: 1px solid rgba(240, 181, 69, 0.3);
		color: #ffd28a;
		margin-bottom: 4px;
	}

	.offline h2 {
		font-size: 18px;
	}

	.offline-message {
		font-size: 12px;
		color: #ffc9c9;
		background: rgba(255, 107, 107, 0.08);
		border: 1px solid rgba(255, 107, 107, 0.25);
		padding: 6px 10px;
		border-radius: 7px;
		word-break: break-word;
	}

	.offline-hint {
		color: var(--muted);
		font-size: 13px;
		max-width: 460px;
	}

	.offline .btn {
		margin-top: 6px;
	}

	.offline-tips {
		width: 100%;
		margin-top: 14px;
		padding: 14px 16px;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(255, 255, 255, 0.015);
		text-align: left;
	}

	.offline-tips ul {
		margin: 8px 0 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		color: var(--muted);
		font-size: 12.5px;
	}

	.offline-tips code {
		color: #bcd3f7;
		background: rgba(255, 255, 255, 0.05);
		padding: 1px 4px;
		border-radius: 4px;
		font-size: 11.5px;
	}

	/* ---------- responsive ---------- */

	@media (max-width: 900px) {
		.shell {
			grid-template-columns: minmax(0, 1fr);
		}

		.sidebar {
			position: static;
			height: auto;
			flex-direction: row;
			align-items: center;
			gap: 12px;
			padding: 10px 14px;
			border-right: 0;
			border-bottom: 1px solid var(--border);
			overflow-x: auto;
		}

		.brand {
			padding: 0;
		}

		.brand-text {
			display: none;
		}

		.nav {
			flex-direction: row;
			gap: 2px;
		}

		.nav-item {
			width: auto;
			padding: 7px 9px;
			white-space: nowrap;
		}

		.nav-count {
			display: none;
		}

		.sidebar-foot {
			display: none;
		}

		.topbar {
			padding: 16px;
			align-items: flex-start;
			flex-direction: column;
			gap: 12px;
		}

		.topbar-actions {
			width: 100%;
			justify-content: space-between;
		}

		.content {
			padding: 16px 16px 56px;
		}

		.offline {
			margin-top: 8px;
			padding: 22px 18px;
		}
	}

	@media (max-width: 520px) {
		.nav-label {
			display: none;
		}

		.nav-item {
			padding: 8px;
		}
	}
</style>
