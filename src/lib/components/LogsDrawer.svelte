<script lang="ts">
	import { api } from '$lib/api';
	import { describeError, pushToast } from '$lib/ui.svelte';
	import { formatBytes } from '$lib/format';
	import type { ContainerSummary, StatsSummary } from '$lib/types';
	import Drawer from './Drawer.svelte';
	import Icon from './Icon.svelte';

	let { container, onclose }: { container: ContainerSummary; onclose: () => void } = $props();

	// A follow stream can run for days; keep the newest output and drop the rest.
	const MAX_LOG_CHARS = 2_000_000;
	// Chatty containers emit many small chunks: update the DOM at most ~12 times a second.
	const FLUSH_MS = 80;

	let tail = $state('500');
	let timestamps = $state(true);
	let follow = $state(true);
	let logs = $state('');
	let error = $state<{ message: string; hint?: string } | null>(null);
	let status = $state<'loading' | 'live' | 'ended' | 'ready'>('loading');
	let stats = $state<StatsSummary | null>(null);
	let preEl = $state<HTMLPreElement | null>(null);
	let autoScroll = $state(true);
	let updatedAt = $state('');
	let copied = $state(false);

	let controller: AbortController | null = null;
	let runId = 0;
	let statsBusy = false;
	let scrollFrame = 0;
	let pending = '';
	let flushTimer = 0;

	let isActive = $derived(['running', 'paused', 'restarting'].includes(container.state));
	let lineCount = $derived(logs ? logs.replace(/\n$/, '').split('\n').length : 0);

	function cancelFlush() {
		if (flushTimer) {
			clearTimeout(flushTimer);
			flushTimer = 0;
		}
	}

	function trim() {
		if (logs.length <= MAX_LOG_CHARS) return;
		const cut = logs.indexOf('\n', logs.length - MAX_LOG_CHARS);
		logs = cut >= 0 ? logs.slice(cut + 1) : logs.slice(-MAX_LOG_CHARS);
	}

	function flush() {
		cancelFlush();
		if (!pending) return;
		logs += pending;
		pending = '';
		trim();
		updatedAt = new Date().toLocaleTimeString();
		scrollToEnd();
	}

	function queue(chunk: string) {
		pending += chunk;
		if (!flushTimer) flushTimer = window.setTimeout(flush, FLUSH_MS);
	}

	function scrollToEnd() {
		if (!autoScroll || scrollFrame) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = 0;
			if (preEl && autoScroll) preEl.scrollTop = preEl.scrollHeight;
		});
	}

	function stop() {
		controller?.abort();
		controller = null;
		runId += 1;
		cancelFlush();
		pending = '';
	}

	async function load() {
		stop();
		const current = runId;
		const tailLines = Number(tail) || 500;
		error = null;
		logs = '';
		updatedAt = '';
		status = 'loading';

		if (follow && isActive) {
			const ctrl = new AbortController();
			controller = ctrl;
			status = 'live';
			try {
				await api.followLogs(container.id, tailLines, timestamps, ctrl.signal, (chunk) => {
					if (current === runId) queue(chunk);
				});
				if (current !== runId || ctrl.signal.aborted) return;
				flush();
				status = 'ended';
			} catch (err) {
				if (current !== runId || ctrl.signal.aborted) return;
				flush();
				status = 'ready';
				error = describeError(err, 'Could not stream logs');
			}
			return;
		}

		try {
			logs = await api.logs(container.id, tailLines, timestamps);
			updatedAt = new Date().toLocaleTimeString();
			status = 'ready';
			scrollToEnd();
		} catch (err) {
			status = 'ready';
			error = describeError(err, 'Could not load logs');
		}
	}

	async function loadStats() {
		if (!isActive || statsBusy) return;
		statsBusy = true;
		try {
			stats = await api.stats(container.id);
		} catch {
			// Stats are a nicety; the log stream still works without them.
		} finally {
			statsBusy = false;
		}
	}

	$effect(() => {
		void container.id;
		void tail;
		void timestamps;
		void follow;
		void isActive;
		void load();
		return stop;
	});

	$effect(() => {
		if (!isActive) return;
		void loadStats();
		const timer = setInterval(() => void loadStats(), 4000);
		return () => clearInterval(timer);
	});

	function onScroll() {
		if (!preEl) return;
		autoScroll = preEl.scrollHeight - preEl.scrollTop - preEl.clientHeight < 48;
	}

	async function copyLogs() {
		try {
			await navigator.clipboard.writeText(logs);
			copied = true;
			pushToast('success', 'Logs copied to clipboard');
			setTimeout(() => (copied = false), 1600);
		} catch {
			pushToast('error', 'Could not access the clipboard');
		}
	}

	function downloadLogs() {
		const blob = new Blob([logs], { type: 'text/plain' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `${container.name}-logs.txt`;
		link.click();
		URL.revokeObjectURL(url);
	}
</script>

<Drawer title={container.name} subtitle={container.image} {onclose} width="720px">
	<div class="log-controls">
		<label class="control">
			<span>Tail</span>
			<select class="input" bind:value={tail}>
				<option value="100">100 lines</option>
				<option value="500">500 lines</option>
				<option value="1000">1 000 lines</option>
				<option value="5000">5 000 lines</option>
			</select>
		</label>
		<label class="check">
			<input type="checkbox" bind:checked={timestamps} />
			Timestamps
		</label>
		<label
			class="check"
			title={isActive ? 'Stream new output as Docker writes it' : 'Container is not running'}
		>
			<input type="checkbox" bind:checked={follow} disabled={!isActive} />
			Follow
		</label>
		<div class="toolbar-spacer"></div>
		<button class="btn sm" onclick={load} title="Reload logs">
			<Icon name="refresh" size={14} /> Refresh
		</button>
		<button class="btn sm" onclick={copyLogs} title="Copy logs">
			<Icon name={copied ? 'check' : 'copy'} size={14} /> Copy
		</button>
		<button class="btn sm" onclick={downloadLogs} title="Download logs">
			<Icon name="download" size={14} /> Save
		</button>
	</div>

	{#if stats}
		<div class="stat-strip">
			<div class="stat">
				<span>CPU</span>
				<strong>{stats.cpuPercent.toFixed(1)}%</strong>
			</div>
			<div class="stat">
				<span>Memory</span>
				<strong>{formatBytes(stats.memoryUsage)}</strong>
				<em>{stats.memoryPercent.toFixed(1)}% of {formatBytes(stats.memoryLimit)}</em>
			</div>
			<div class="stat">
				<span>Network I/O</span>
				<strong>{formatBytes(stats.networkRx)} ↓ {formatBytes(stats.networkTx)} ↑</strong>
			</div>
			<div class="stat">
				<span>PIDs</span>
				<strong>{stats.pids}</strong>
			</div>
		</div>
	{/if}

	{#if error}
		<div class="inline-error log-error">
			<Icon name="alert" />
			<div><strong>{error.message}</strong>{#if error.hint}<p>{error.hint}</p>{/if}</div>
		</div>
	{/if}

	<div class="log-frame">
		<div class="log-frame-head">
			<span class="mono">{container.state}</span>
			<span class="muted">{lineCount} lines</span>
			{#if status === 'loading'}
				<span class="spinner"></span>
			{:else if status === 'live'}
				<span class="live"><span class="dot state-running"></span>live</span>
			{:else if status === 'ended'}
				<span
					class="ended"
					title="Docker closed the log stream — the container probably stopped. Press Refresh to reconnect."
					>stream ended</span
				>
			{:else if updatedAt}
				<span class="muted">updated {updatedAt}</span>
			{/if}
		</div>
		<pre class="logs" bind:this={preEl} onscroll={onScroll}>{logs ||
			(status === 'loading' ? 'Loading logs…' : 'No log output captured yet.')}</pre>
	</div>
</Drawer>

<style>
	.log-controls {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
		margin-bottom: 12px;
	}

	.control {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-size: 13px;
		color: var(--muted);
	}

	.control .input {
		padding: 5px 8px;
		font-size: 12px;
	}

	.stat-strip {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
		margin-bottom: 12px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 8px 10px;
		border: 1px solid var(--border);
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.02);
		min-width: 0;
	}

	.stat span {
		font-size: 10px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--dim);
	}

	.stat strong {
		font-size: 12.5px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.stat em {
		font-style: normal;
		font-size: 10.5px;
		color: var(--dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.log-error {
		margin-bottom: 10px;
	}

	.log-frame {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		border: 1px solid var(--border);
		border-radius: 10px;
		overflow: hidden;
		background: #070a0f;
	}

	.log-frame-head {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 7px 12px;
		border-bottom: 1px solid var(--border);
		font-size: 11px;
		color: var(--dim);
		background: #0b1017;
	}

	.log-frame-head .mono {
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--muted);
	}

	.live {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: #8df0c2;
	}

	.ended {
		color: #ffd28a;
	}

	.logs {
		flex: 1;
		margin: 0;
		padding: 12px 14px;
		overflow: auto;
		font-size: 12px;
		line-height: 1.6;
		white-space: pre-wrap;
		word-break: break-word;
		color: #c8d4e4;
		tab-size: 4;
	}

	@media (max-width: 560px) {
		.stat-strip {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
