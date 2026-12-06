<script lang="ts">
	import { confirmState, settleConfirm } from '$lib/ui.svelte';
	import Icon from './Icon.svelte';

	function onKeydown(event: KeyboardEvent) {
		if (!confirmState.open) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			settleConfirm(false);
		} else if (event.key === 'Enter' && !confirmState.danger) {
			event.preventDefault();
			settleConfirm(true);
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

{#if confirmState.open}
	<div class="modal-overlay">
		<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
			<div class="modal-head">
				<span class="modal-icon" class:danger={confirmState.danger}>
					<Icon name={confirmState.danger ? 'alert' : 'check'} size={16} />
				</span>
				<h2 id="confirm-title">{confirmState.title}</h2>
			</div>
			<p class="modal-message">{confirmState.message}</p>
			<div class="modal-actions">
				<button class="btn" onclick={() => settleConfirm(false)}>Cancel</button>
				<button
					class="btn"
					class:danger={confirmState.danger}
					class:primary={!confirmState.danger}
					onclick={() => settleConfirm(true)}
				>
					{confirmState.confirmLabel ?? 'Confirm'}
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.modal-overlay {
		position: fixed;
		inset: 0;
		z-index: 90;
		display: grid;
		place-items: center;
		padding: 20px;
		background: rgba(4, 6, 10, 0.66);
		backdrop-filter: blur(3px);
	}

	.modal {
		width: min(430px, 100%);
		background: var(--panel);
		border: 1px solid var(--border-strong);
		border-radius: 14px;
		padding: 20px;
		box-shadow: 0 30px 80px rgba(0, 0, 0, 0.55);
		animation: modal-in 0.16s ease-out;
	}

	.modal-head {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 10px;
	}

	.modal-head h2 {
		font-size: 15px;
	}

	.modal-icon {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 8px;
		background: var(--accent-soft);
		color: var(--accent);
		flex: none;
	}

	.modal-icon.danger {
		background: rgba(255, 107, 107, 0.14);
		color: #ff9b9b;
	}

	.modal-message {
		color: var(--muted);
		font-size: 13px;
		line-height: 1.55;
		padding-left: 40px;
	}

	.modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 20px;
	}

	@keyframes modal-in {
		from {
			opacity: 0;
			transform: translateY(6px) scale(0.985);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}
</style>
