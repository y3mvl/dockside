import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson } from '$lib/server/docker';
import { mapVolume } from '$lib/server/mappers';
import { apiErrorResponse } from '$lib/server/http';

export const GET: RequestHandler = async () => {
	try {
		// `verbose` adds UsageData (size and ref count) on API 1.42+; older daemons ignore it.
		const raw = await getJson<{ Volumes?: unknown[] }>('/volumes?verbose=true');
		const volumes = Array.isArray(raw?.Volumes) ? raw.Volumes.map(mapVolume) : [];
		return json({ volumes });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
