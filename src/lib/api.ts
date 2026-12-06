import type {
	ApiErrorBody,
	ContainerAction,
	ContainerSummary,
	DiskUsage,
	ImageSummary,
	NetworkSummary,
	PruneResult,
	PruneTarget,
	PullEvent,
	RunContainerInput,
	StatsSummary,
	SystemSummary,
	VolumeSummary
} from './types';

export class ApiError extends Error {
	readonly status: number;
	readonly hint?: string;

	constructor(message: string, status: number, hint?: string) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
		this.hint = hint;
	}
}

interface RequestOptions {
	method?: string;
	body?: string;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
	const response = await fetch(path, {
		method: options.method ?? 'GET',
		body: options.body,
		headers: options.body ? { 'content-type': 'application/json' } : undefined,
		cache: 'no-store'
	});

	const contentType = response.headers.get('content-type') ?? '';
	const payload: unknown = contentType.includes('application/json')
		? await response.json().catch(() => null)
		: await response.text();

	if (!response.ok) {
		const body = (payload ?? {}) as Partial<ApiErrorBody>;
		throw new ApiError(
			typeof body.error === 'string' ? body.error : `Request failed (${response.status})`,
			response.status,
			typeof body.hint === 'string' ? body.hint : undefined
		);
	}

	return payload as T;
}

async function errorFrom(response: Response): Promise<ApiError> {
	let message = `Request failed (${response.status})`;
	let hint: string | undefined;
	try {
		const body = (await response.json()) as Partial<ApiErrorBody>;
		if (typeof body.error === 'string') message = body.error;
		if (typeof body.hint === 'string') hint = body.hint;
	} catch {
		// plain-text error body
	}
	return new ApiError(message, response.status, hint);
}

async function requestText(path: string): Promise<string> {
	const response = await fetch(path, { cache: 'no-store' });
	if (!response.ok) throw await errorFrom(response);
	return response.text();
}

async function streamReader(path: string, init: RequestInit, signal: AbortSignal) {
	const response = await fetch(path, { ...init, cache: 'no-store', signal });
	if (!response.ok) throw await errorFrom(response);
	if (!response.body) throw new ApiError('This browser cannot stream responses', 501);
	return response.body.getReader();
}

async function streamLines(
	path: string,
	init: RequestInit,
	signal: AbortSignal,
	onLine: (line: string) => void
): Promise<void> {
	const reader = await streamReader(path, init, signal);
	const decoder = new TextDecoder();
	let buffer = '';
	for (;;) {
		const { value, done } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		let index: number;
		while ((index = buffer.indexOf('\n')) >= 0) {
			const line = buffer.slice(0, index).trim();
			buffer = buffer.slice(index + 1);
			if (line) onLine(line);
		}
	}
	const last = buffer.trim();
	if (last) onLine(last);
}

async function streamText(
	path: string,
	signal: AbortSignal,
	onChunk: (chunk: string) => void
): Promise<void> {
	const reader = await streamReader(path, {}, signal);
	const decoder = new TextDecoder();
	for (;;) {
		const { value, done } = await reader.read();
		if (done) break;
		onChunk(decoder.decode(value, { stream: true }));
	}
}

const id = (value: string) => encodeURIComponent(value);

export const api = {
	system: () => request<SystemSummary>('/api/system'),

	disk: () => request<DiskUsage>('/api/disk'),

	containers: () =>
		request<{ containers: ContainerSummary[] }>('/api/containers?all=1').then((data) => data.containers),

	containerAction: (containerId: string, action: ContainerAction) =>
		request<{ ok: boolean }>(`/api/containers/${id(containerId)}/action`, {
			method: 'POST',
			body: JSON.stringify({ action })
		}),

	removeContainer: (containerId: string, force: boolean) =>
		request<{ ok: boolean }>(`/api/containers/${id(containerId)}?force=${force}`, { method: 'DELETE' }),

	inspectContainer: (containerId: string) =>
		request<Record<string, unknown>>(`/api/containers/${id(containerId)}`),

	logs: (containerId: string, tail: number, timestamps: boolean) =>
		requestText(
			`/api/containers/${id(containerId)}/logs?tail=${tail}&timestamps=${timestamps ? 'true' : 'false'}`
		),

	followLogs: (
		containerId: string,
		tail: number,
		timestamps: boolean,
		signal: AbortSignal,
		onChunk: (chunk: string) => void
	) =>
		streamText(
			`/api/containers/${id(containerId)}/logs?follow=true&tail=${tail}&timestamps=${timestamps ? 'true' : 'false'}`,
		signal,
		onChunk
		),

	stats: (containerId: string) => request<StatsSummary>(`/api/containers/${id(containerId)}/stats`),

	images: () => request<{ images: ImageSummary[] }>('/api/images').then((data) => data.images),

	removeImage: (imageId: string, force = false) =>
		request<{ ok: boolean }>(`/api/images/${id(imageId)}?force=${force}`, { method: 'DELETE' }),

	networks: () => request<{ networks: NetworkSummary[] }>('/api/networks').then((data) => data.networks),

	removeNetwork: (networkId: string) =>
		request<{ ok: boolean }>(`/api/networks/${id(networkId)}`, { method: 'DELETE' }),

	volumes: () => request<{ volumes: VolumeSummary[] }>('/api/volumes').then((data) => data.volumes),

	removeVolume: (name: string, force = false) =>
		request<{ ok: boolean }>(`/api/volumes/${id(name)}?force=${force}`, { method: 'DELETE' }),

	prune: (target: PruneTarget) =>
		request<PruneResult>('/api/prune', { method: 'POST', body: JSON.stringify({ target }) }),

	pullImage: (reference: string, signal: AbortSignal, onEvent: (event: PullEvent) => void) =>
		streamLines(
			'/api/images/pull',
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ reference })
			},
			signal,
			(line) => {
				try {
					onEvent(JSON.parse(line) as PullEvent);
				} catch {
					onEvent({ status: line });
				}
			}
		),

	runContainer: (input: RunContainerInput) =>
		request<{ id: string }>('/api/containers', { method: 'POST', body: JSON.stringify(input) })
};
