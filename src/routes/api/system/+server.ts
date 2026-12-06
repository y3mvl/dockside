import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson } from '$lib/server/docker';
import { mapSystem } from '$lib/server/mappers';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async () => {
	try {
		const [info, version] = await Promise.all([
			getJson<Record<string, unknown>>('/info'),
			getJson<Record<string, unknown>>('/version')
		]);
		return json(mapSystem(info, version));
	} catch (err) {
		return apiErrorResponse(err);
	}
};
