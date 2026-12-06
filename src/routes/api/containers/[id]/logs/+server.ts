import type { RequestHandler } from './$types';
import { getLogs, openLogStream } from '$lib/server/docker';
import { apiErrorResponse } from '$lib/server/http';

const MAX_TAIL = 10_000;

export const GET: RequestHandler = async ({ params, url, request }) => {
	const requestedTail = Number(url.searchParams.get('tail') ?? 500);
	const tail = Number.isFinite(requestedTail)
		? Math.min(Math.max(Math.trunc(requestedTail), 1), MAX_TAIL)
		: 500;
	const timestamps = url.searchParams.get('timestamps') === 'true';
	const follow = url.searchParams.get('follow') === 'true';

	const path = `/containers/${encodeURIComponent(params.id)}/logs?stdout=1&stderr=1&timestamps=${
		timestamps ? 1 : 0
	}&tail=${tail}${follow ? '&follow=1' : ''}`;

	if (!follow) {
		try {
			return new Response(await getLogs(path), {
				headers: {
					'content-type': 'text/plain; charset=utf-8',
					'cache-control': 'no-store'
				}
			});
		} catch (err) {
			return apiErrorResponse(err);
		}
	}

	try {
		const upstream = await openLogStream(path);
		request.signal.addEventListener('abort', upstream.close, { once: true });
		return new Response(upstream.stream, {
			headers: {
				'content-type': 'text/plain; charset=utf-8',
				'cache-control': 'no-store',
				// Ask proxies such as nginx not to buffer the stream.
				'x-accel-buffering': 'no'
			}
		});
	} catch (err) {
		return apiErrorResponse(err);
	}
};
