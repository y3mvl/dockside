import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { removeResource } from '$lib/server/docker';
import { apiErrorResponse } from '$lib/server/http';

export const DELETE: RequestHandler = async ({ params, url }) => {
	const force = url.searchParams.get('force') === 'true';
	try {
		await removeResource(`/volumes/${encodeURIComponent(params.name)}?force=${force}`);
		return json({ ok: true });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
