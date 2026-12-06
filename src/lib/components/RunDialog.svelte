<script lang="ts">
	import { untrack } from 'svelte';
	import { api } from '$lib/api';
	import { describeError, pushToast } from '$lib/ui.svelte';
	import type { RunContainerInput } from '$lib/types';
	import Drawer from './Drawer.svelte';

	let {
		image = '',
		onclose,
		oncreated
	}: { image?: string; onclose: () => void; oncreated: () => void } = $props();

	type RestartPolicy = NonNullable<RunContainerInput['restartPolicy']>;

	// The dialog is mounted once per image; later prop changes must not overwrite typing.
	let imageRef = $state(untrack(() => image));
	let name = $state('');
	let ports = $state('');
	let env = $state('');
	let volumes = $state('');
	let restartPolicy = $state<RestartPolicy>('unless-stopped');
	let busy = $state(false);
	let error = $state<{ message: string; hint?: string } | null>(null);

	// Ports are often pasted as a comma list; env values may legitimately contain commas.
	const lines = (value: string, separator = /\n/) =>
		value
			.split(separator)
			.map((line) => line.trim())
			.filter(Boolean);

	async function submit() {
		if (!imageRef.trim() || busy) return;
		busy = true;
		error = null;
		try {
			await api.runContainer({
				image: imageRef.trim(),
				name: name.trim() || undefined,
				ports: lines(ports, /[\n,]+/),
				env: lines(env),
				volumes: lines(volumes),
				restartPolicy
			});
			pushToast('success', `Started ${name.trim() || imageRef.trim()}`);
			oncreated();
			onclose();
		} catch (err) {
			error = describeError(err, 'Could not start the container');
		} finally {
			busy = false;
		}
	}
</script>

<Drawer title="Run a container" subtitle="docker run" {onclose} width="520px">
	<form
		class="form"
		onsubmit={(event) => {
			event.preventDefault();
			void submit();
		}}
	>
		<label class="field">
			<span>Image</span>
			<input class="input" bind:value={imageRef} placeholder="nginx:latest" disabled={busy} />
			<small>The image must already exist on this host, or pull it first.</small>
		</label>

		<label class="field">
			<span>Name <em>optional</em></span>
			<input class="input" bind:value={name} placeholder="my-web" disabled={busy} />
		</label>

		<label class="field">
			<span>Ports <em>one per line</em></span>
			<textarea class="input" rows="2" bind:value={ports} placeholder="8080:80" disabled={busy}
			></textarea>
			<small>Use <code>host:container</code>, optionally with <code>/udp</code>.</small>
		</label>

		<label class="field">
			<span>Environment <em>one KEY=value per line</em></span>
			<textarea class="input" rows="3" bind:value={env} placeholder="TZ=UTC" disabled={busy}
			></textarea>
		</label>

		<label class="field">
			<span>Volumes <em>one bind per line</em></span>
			<textarea
				class="input"
				rows="3"
				bind:value={volumes}
				placeholder="/srv/data:/data"
				disabled={busy}
			></textarea>
			<small>Named volumes work too: <code>pgdata:/var/lib/postgresql/data</code>.</small>
		</label>

		<label class="field">
			<span>Restart policy</span>
			<select class="input" bind:value={restartPolicy} disabled={busy}>
				<option value="no">no</option>
				<option value="unless-stopped">unless-stopped</option>
				<option value="always">always</option>
				<option value="on-failure">on-failure</option>
			</select>
		</label>

		{#if error}
			<div class="inline-error">
				<strong>{error.message}</strong>
				{#if error.hint}<p>{error.hint}</p>{/if}
			</div>
		{/if}

		<div class="actions">
			<button class="btn" type="button" onclick={onclose} disabled={busy}>Cancel</button>
			<button class="btn primary" type="submit" disabled={busy || !imageRef.trim()}>
				{#if busy}<span class="spinner"></span>{/if}
				Start container
			</button>
		</div>
	</form>
</Drawer>

<style>
	.form {
		display: flex;
		flex-direction: column;
		gap: 14px;
		overflow-y: auto;
		padding-right: 2px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 5px;
		font-size: 12.5px;
		color: var(--muted);
	}

	.field > span {
		font-weight: 600;
		color: var(--text);
		font-size: 12px;
	}

	.field em {
		font-style: normal;
		font-weight: 400;
		color: var(--dim);
	}

	.field small {
		font-size: 11.5px;
		color: var(--dim);
	}

	.field code {
		color: #bcd3f7;
	}

	textarea.input {
		resize: vertical;
		min-height: 52px;
		line-height: 1.5;
		font-family: var(--mono);
		font-size: 12px;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 2px;
	}
</style>
