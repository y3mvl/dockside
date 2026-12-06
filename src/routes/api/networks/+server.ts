import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson } from '$lib/server/docker';
import { mapNetwork } from '$lib/server/mappers';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async () => {
	try {
		const raw = await getJson<unknown[]>('/networks');
		return json({ networks: (Array.isArray(raw) ? raw : []).map(mapNetwork) });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
