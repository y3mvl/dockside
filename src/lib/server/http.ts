import { json } from '@sveltejs/kit';
import { DockerApiError, DockerUnavailableError } from './docker';

export function apiErrorResponse(err: unknown): Response {
	if (err instanceof DockerUnavailableError) {
		return json({ error: err.message, hint: err.hint }, { status: 503 });
	}
	if (err instanceof DockerApiError) {
		const status = err.status >= 400 && err.status < 500 ? err.status : 502;
		return json({ error: err.message }, { status });
	}
	const message = err instanceof Error ? err.message : 'Unexpected error';
	return json({ error: message }, { status: 500 });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
	try {
		const body = await request.json();
		return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}
