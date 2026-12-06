import http from 'node:http';
import { Readable } from 'node:stream';

export class DockerUnavailableError extends Error {
	readonly hint: string;

	constructor(message: string, hint: string) {
		super(message);
		this.name = 'DockerUnavailableError';
		this.hint = hint;
	}
}

export class DockerApiError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = 'DockerApiError';
		this.status = status;
	}
}

type Connection = { socketPath: string } | { host: string; port: number } | { unsupported: string };

const DEFAULT_SOCKET = '/var/run/docker.sock';

function resolveConnection(): Connection {
	const dockerHost = process.env.DOCKER_HOST?.trim();
	if (!dockerHost) {
		return { socketPath: process.env.DOCKER_SOCKET?.trim() || DEFAULT_SOCKET };
	}
	if (dockerHost.startsWith('unix://')) {
		return { socketPath: dockerHost.slice('unix://'.length) || DEFAULT_SOCKET };
	}
	if (dockerHost.startsWith('tcp://') || dockerHost.startsWith('http://')) {
		try {
			const url = new URL(dockerHost.replace(/^tcp:\/\//, 'http://'));
			return { host: url.hostname, port: Number(url.port || 2375) };
		} catch {
			return { unsupported: dockerHost };
		}
	}
	// ssh://, npipe:// and anything else: falling back to the local socket would
	// silently talk to the wrong daemon, so report the host we cannot speak to.
	return { unsupported: dockerHost };
}

export function connectionLabel(): string {
	const connection = resolveConnection();
	if ('unsupported' in connection) return connection.unsupported;
	return 'socketPath' in connection ? connection.socketPath : `${connection.host}:${connection.port}`;
}

function unsupportedHostError(dockerHost: string): DockerUnavailableError {
	return new DockerUnavailableError(
		`Unsupported DOCKER_HOST: ${dockerHost}`,
		'Dockside reaches Docker through unix:// or tcp://, for example DOCKER_HOST=unix:///var/run/docker.sock. ssh:// and npipe:// hosts are not supported.'
	);
}

function connectionError(err: NodeJS.ErrnoException, label: string): DockerUnavailableError {
	if (err.code === 'ENOENT') {
		return new DockerUnavailableError(
			`Docker socket not found at ${label}`,
			'Docker does not look like it is running. Start it (on WSL2 open Docker Desktop and enable WSL integration for this distro), then retry.'
		);
	}
	if (err.code === 'EACCES' || err.code === 'EPERM') {
		return new DockerUnavailableError(
			`Permission denied for ${label}`,
			'Your user cannot access the Docker socket. Run "sudo usermod -aG docker $USER", then sign out and back in (or run "newgrp docker").'
		);
	}
	if (err.code === 'ECONNREFUSED') {
		return new DockerUnavailableError(
			`Connection refused at ${label}`,
			'The Docker daemon is not accepting connections. Start Docker and try again.'
		);
	}
	return new DockerUnavailableError(`Cannot reach Docker at ${label}`, err.message);
}

interface DockerResponse {
	status: number;
	body: Buffer;
	contentType: string;
}

interface RequestOptions {
	method?: string;
	body?: unknown;
	timeoutMs?: number;
}

export interface DockerStream {
	stream: ReadableStream<Uint8Array>;
	close: () => void;
}

function readBody(res: http.IncomingMessage): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		res.on('data', (chunk: Buffer) => chunks.push(chunk));
		res.on('end', () => resolve(Buffer.concat(chunks)));
		res.on('error', reject);
	});
}

/** Opens a request and resolves as soon as response headers arrive. */
function openUpstream(
	path: string,
	init: RequestOptions = {}
): Promise<{ res: http.IncomingMessage; status: number }> {
	const connection = resolveConnection();
	if ('unsupported' in connection) return Promise.reject(unsupportedHostError(connection.unsupported));

	const label = connectionLabel();
	const payload = init.body === undefined ? undefined : Buffer.from(JSON.stringify(init.body));
	const headers: http.OutgoingHttpHeaders = { host: 'docker', accept: 'application/json' };
	if (payload) {
		headers['content-type'] = 'application/json';
		headers['content-length'] = payload.byteLength;
	} else if (init.method && init.method !== 'GET') {
		// Bodiless POST/DELETE actions still need an explicit length for some daemons.
		headers['content-length'] = 0;
	}

	const req = http.request({
		...('socketPath' in connection
			? { socketPath: connection.socketPath }
			: { host: connection.host, port: connection.port }),
		method: init.method ?? 'GET',
		path,
		headers
	});

	if (init.timeoutMs) {
		req.setTimeout(init.timeoutMs, () => {
			req.destroy(new DockerApiError('The Docker daemon took too long to respond', 504));
		});
	}

	return new Promise((resolve, reject) => {
		req.once('response', (res) => resolve({ res, status: res.statusCode ?? 500 }));
		req.once('error', (err: NodeJS.ErrnoException) => {
			reject(err instanceof DockerApiError ? err : connectionError(err, label));
		});
		req.end(payload);
	});
}

async function request(path: string, init: RequestOptions = {}): Promise<DockerResponse> {
	const { res, status } = await openUpstream(path, {
		...init,
		timeoutMs: init.timeoutMs ?? 30_000
	});
	return {
		status,
		body: await readBody(res),
		contentType: String(res.headers['content-type'] ?? '')
	};
}

function parseBody(res: DockerResponse): unknown {
	const text = res.body.toString('utf8');
	if (!text.trim()) return null;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

function apiError(res: DockerResponse): DockerApiError {
	let message = `Docker daemon returned ${res.status}`;
	const parsed = parseBody(res);
	if (parsed && typeof parsed === 'object' && 'message' in parsed) {
		const value = (parsed as { message: unknown }).message;
		if (typeof value === 'string' && value.trim()) message = value;
	} else if (typeof parsed === 'string' && parsed.trim()) {
		message = parsed.trim().slice(0, 500);
	}
	return new DockerApiError(message, res.status);
}

/** Opens a streamed request, turning daemon error statuses into DockerApiError. */
async function openBody(path: string, init: RequestOptions = {}): Promise<http.IncomingMessage> {
	const { res, status } = await openUpstream(path, init);
	if (status >= 400) {
		const body = await readBody(res);
		throw apiError({ status, body, contentType: String(res.headers['content-type'] ?? '') });
	}
	return res;
}

export async function openStream(path: string, init: RequestOptions = {}): Promise<DockerStream> {
	const res = await openBody(path, init);
	return {
		stream: Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>,
		close: () => res.destroy()
	};
}

export async function getJson<T>(path: string, timeoutMs?: number): Promise<T> {
	const res = await request(path, { timeoutMs });
	if (res.status >= 400) throw apiError(res);
	return parseBody(res) as T;
}

export async function postJson<T>(
	path: string,
	body?: unknown,
	timeoutMs?: number
): Promise<T> {
	const res = await request(path, { method: 'POST', body, timeoutMs });
	if (res.status >= 400) throw apiError(res);
	return parseBody(res) as T;
}

export async function postAction(path: string): Promise<void> {
	const res = await request(path, { method: 'POST' });
	if (res.status >= 400) throw apiError(res);
}

export async function removeResource(path: string): Promise<unknown> {
	const res = await request(path, { method: 'DELETE' });
	if (res.status >= 400) throw apiError(res);
	return parseBody(res);
}

// Colours and cursor sequences from apps that think they own a terminal.
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g;

function stripAnsi(text: string): string {
	return text.replace(ANSI, '');
}

// Non-TTY containers stream frames: [stream id, 0,0,0, uint32 size, payload...].
// TTY containers send raw bytes, which can start with bytes that look like a
// frame header, so trust the content type first and only sniff as a fallback.
const MULTIPLEXED = 'application/vnd.docker.multiplexed-stream';

function looksMultiplexed(buffer: Buffer): boolean {
	return buffer.length >= 8 && buffer[0] <= 2 && buffer[1] === 0 && buffer[2] === 0 && buffer[3] === 0;
}

function decodeDockerStream(buffer: Buffer, multiplexed: boolean): string {
	if (buffer.length === 0) return '';
	if (!multiplexed && !looksMultiplexed(buffer)) return buffer.toString('utf8');

	const parts: string[] = [];
	let offset = 0;
	while (offset + 8 <= buffer.length) {
		const size = buffer.readUInt32BE(offset + 4);
		const start = offset + 8;
		const end = start + size;
		if (end > buffer.length) break;
		parts.push(buffer.subarray(start, end).toString('utf8'));
		offset = end;
	}
	return parts.length > 0 ? parts.join('') : buffer.toString('utf8');
}

export async function getLogs(path: string): Promise<string> {
	const res = await request(path, { timeoutMs: 60_000 });
	if (res.status >= 400) throw apiError(res);
	return stripAnsi(decodeDockerStream(res.body, res.contentType.includes(MULTIPLEXED)));
}

/** Strips Docker frame headers and ANSI codes from a log stream, preserving UTF-8. */
function logDemuxer(contentType: string): TransformStream<Uint8Array, Uint8Array> {
	const decoder = new TextDecoder();
	const encoder = new TextEncoder();
	let mode: boolean | null = contentType.includes(MULTIPLEXED) ? true : null;
	let pending: Buffer = Buffer.alloc(0);

	const toText = (bytes: Buffer) => {
		const text = stripAnsi(decoder.decode(bytes, { stream: true }));
		return text ? encoder.encode(text) : null;
	};

	return new TransformStream({
		transform(chunk, controller) {
			const buffer = Buffer.from(chunk);
			pending = pending.length ? Buffer.concat([pending, buffer]) : buffer;

			if (mode === null) {
				if (pending.length < 8) return;
				mode = looksMultiplexed(pending);
			}

			if (!mode) {
				const text = toText(pending);
				pending = Buffer.alloc(0);
				if (text) controller.enqueue(text);
				return;
			}

			const frames: Buffer[] = [];
			let offset = 0;
			while (offset + 8 <= pending.length) {
				const size = pending.readUInt32BE(offset + 4);
				const start = offset + 8;
				const end = start + size;
				if (end > pending.length) break;
				frames.push(pending.subarray(start, end));
				offset = end;
			}
			if (offset === 0) return;
			pending = pending.subarray(offset);
			const text = toText(Buffer.concat(frames));
			if (text) controller.enqueue(text);
		},
		flush(controller) {
			const trailing = mode === null && pending.length ? toText(pending) : null;
			if (trailing) controller.enqueue(trailing);
			const rest = stripAnsi(decoder.decode());
			if (rest) controller.enqueue(encoder.encode(rest));
		}
	});
}

export async function openLogStream(path: string): Promise<DockerStream> {
	const res = await openBody(path);
	const body = Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>;
	return {
		stream: body.pipeThrough(logDemuxer(String(res.headers['content-type'] ?? ''))),
		close: () => res.destroy()
	};
}
