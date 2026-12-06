import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { postAction } from '$lib/server/docker';
import { apiErrorResponse, readJsonBody } from '$lib/server/http';

const paths: Record<string, (id: string) => string> = {
	start: (id) => `/containers/${id}/start`,
	stop: (id) => `/containers/${id}/stop?t=10`,
	restart: (id) => `/containers/${id}/restart?t=10`,
	pause: (id) => `/containers/${id}/pause`,
	unpause: (id) => `/containers/${id}/unpause`
};

export const POST: RequestHandler = async ({ params, request }) => {
	const body = await readJsonBody(request);
	const action = typeof body.action === 'string' ? body.action : '';
	if (!(action in paths)) {
		return json({ error: `Unsupported container action "${action}"` }, { status: 400 });
	}
	try {
		await postAction(paths[action](encodeURIComponent(params.id)));
		return json({ ok: true });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
