import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { removeResource } from '$lib/server/docker';
import { apiErrorResponse } from '$lib/server/http';

export const DELETE: RequestHandler = async ({ params }) => {
	try {
		await removeResource(`/networks/${encodeURIComponent(params.id)}`);
		return json({ ok: true });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
