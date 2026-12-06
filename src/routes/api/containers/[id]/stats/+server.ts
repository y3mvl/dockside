import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson } from '$lib/server/docker';
import { mapStats } from '$lib/server/mappers';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const raw = await getJson<Record<string, unknown>>(
			`/containers/${encodeURIComponent(params.id)}/stats?stream=false&one-shot=true`
		);
		return json(mapStats(raw));
	} catch (err) {
		return apiErrorResponse(err);
	}
};
