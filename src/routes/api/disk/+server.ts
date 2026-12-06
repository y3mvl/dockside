import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson } from '$lib/server/docker';
import { mapDiskUsage } from '$lib/server/mappers';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async () => {
	try {
		const raw = await getJson<Record<string, unknown>>('/system/df', 60_000);
		return json(mapDiskUsage(raw));
	} catch (err) {
		return apiErrorResponse(err);
	}
};
