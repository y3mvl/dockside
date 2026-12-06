import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson } from '$lib/server/docker';
import { mapImage } from '$lib/server/mappers';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async () => {
	try {
		const raw = await getJson<unknown[]>('/images/json');
		return json({ images: (Array.isArray(raw) ? raw : []).map(mapImage) });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
