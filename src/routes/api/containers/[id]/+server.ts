import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson, removeResource } from '$lib/server/docker';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const data = await getJson<Record<string, unknown>>(
			`/containers/${encodeURIComponent(params.id)}/json`
		);
		return json(data);
	} catch (err) {
		return apiErrorResponse(err);
	}
};

export const DELETE: RequestHandler = async ({ params, url }) => {
	const force = url.searchParams.get('force') === 'true';
	try {
		await removeResource(`/containers/${encodeURIComponent(params.id)}?force=${force}`);
		return json({ ok: true });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
