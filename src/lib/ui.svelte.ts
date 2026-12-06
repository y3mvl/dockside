import { ApiError } from './api';

export type ToastKind = 'success' | 'error' | 'info';

export interface Toast {
	id: number;
	kind: ToastKind;
	message: string;
	hint?: string;
}

export const toasts = $state<Toast[]>([]);
let nextToastId = 1;

export function pushToast(kind: ToastKind, message: string, hint?: string): void {
	const id = nextToastId++;
	toasts.push({ id, kind, message, hint });
	setTimeout(() => removeToast(id), kind === 'error' ? 9000 : 4200);
}

export function removeToast(id: number): void {
	const index = toasts.findIndex((toast) => toast.id === id);
	if (index >= 0) toasts.splice(index, 1);
}

export interface ConfirmOptions {
	title: string;
	message: string;
	confirmLabel?: string;
	danger?: boolean;
}

interface ConfirmState extends ConfirmOptions {
	open: boolean;
	resolve?: (value: boolean) => void;
}

export const confirmState = $state<ConfirmState>({
	open: false,
	title: '',
	message: ''
});

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
	confirmState.title = options.title;
	confirmState.message = options.message;
	confirmState.confirmLabel = options.confirmLabel;
	confirmState.danger = options.danger;
	confirmState.open = true;
	return new Promise<boolean>((resolve) => {
		confirmState.resolve = resolve;
	});
}

export function settleConfirm(value: boolean): void {
	confirmState.open = false;
	const resolve = confirmState.resolve;
	confirmState.resolve = undefined;
	resolve?.(value);
}

export function describeError(
	err: unknown,
	fallback = 'Something went wrong'
): { message: string; hint?: string } {
	if (err instanceof ApiError) return { message: err.message || fallback, hint: err.hint };
	if (err instanceof Error) return { message: err.message || fallback };
	return { message: fallback };
}

export function toastError(err: unknown, fallback: string): void {
	const { message, hint } = describeError(err, fallback);
	pushToast('error', message, hint);
}
