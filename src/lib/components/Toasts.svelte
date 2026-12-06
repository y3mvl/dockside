<script lang="ts">
	import { toasts, removeToast } from '$lib/ui.svelte';
	import Icon from './Icon.svelte';
</script>

<div class="toasts" aria-live="polite">
	{#each toasts as toast (toast.id)}
		<div class="toast {toast.kind}">
			<Icon
				name={toast.kind === 'success' ? 'check' : toast.kind === 'error' ? 'alert' : 'terminal'}
				size={15}
			/>
			<div class="toast-body">
				<span>{toast.message}</span>
				{#if toast.hint}<small>{toast.hint}</small>{/if}
			</div>
			<button class="toast-close" onclick={() => removeToast(toast.id)} aria-label="Dismiss">
				<Icon name="close" size={13} />
			</button>
		</div>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		right: 18px;
		bottom: 18px;
		z-index: 80;
		display: flex;
		flex-direction: column;
		gap: 8px;
		width: min(380px, calc(100vw - 32px));
	}

	.toast {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 11px 12px;
		border-radius: 10px;
		border: 1px solid var(--border-strong);
		background: #151d29;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
		font-size: 13px;
		animation: toast-in 0.18s ease-out;
	}

	.toast.success {
		border-color: rgba(53, 211, 153, 0.35);
		color: #c8f7e4;
	}

	.toast.error {
		border-color: rgba(255, 107, 107, 0.4);
		color: #ffd1d1;
	}

	.toast :global(svg) {
		margin-top: 1px;
		flex: none;
	}

	.toast-body {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}

	.toast-body small {
		color: var(--muted);
		font-size: 12px;
		line-height: 1.45;
	}

	.toast-close {
		border: 0;
		background: transparent;
		color: var(--muted);
		padding: 2px;
		cursor: pointer;
		border-radius: 4px;
		line-height: 0;
	}

	.toast-close:hover {
		color: var(--text);
		background: rgba(255, 255, 255, 0.06);
	}

	@keyframes toast-in {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
</style>
