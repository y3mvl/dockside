import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { openStream } from '$lib/server/docker';
import { apiErrorResponse, readJsonBody } from '$lib/server/http';

/** Splits "ghcr.io/team/app:1.2" into repository and tag; digests are passed through. */
function splitReference(reference: string): { fromImage: string; tag?: string } {
	if (reference.includes('@')) return { fromImage: reference };
	const slash = reference.lastIndexOf('/');
	const colon = reference.lastIndexOf(':');
	if (colon > slash) {
		return { fromImage: reference.slice(0, colon), tag: reference.slice(colon + 1) };
	}
	return { fromImage: reference, tag: 'latest' };
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody(request);
	const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
	if (!reference) return json({ error: 'An image reference is required' }, { status: 400 });

	const { fromImage, tag } = splitReference(reference);
	const query = new URLSearchParams({ fromImage });
	if (tag) query.set('tag', tag);

	try {
		const upstream = await openStream(`/images/create?${query}`, { method: 'POST' });
		request.signal.addEventListener('abort', upstream.close, { once: true });
		return new Response(upstream.stream, {
			headers: {
				'content-type': 'application/x-ndjson; charset=utf-8',
				'cache-control': 'no-store',
				// Ask proxies such as nginx not to buffer the stream.
				'x-accel-buffering': 'no'
			}
		});
	} catch (err) {
		return apiErrorResponse(err);
	}
};
