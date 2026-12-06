import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { postJson } from '$lib/server/docker';
import { apiErrorResponse, readJsonBody } from '$lib/server/http';
import type { PruneTarget } from '$lib/types';

const filters = (value: Record<string, string[]>) => encodeURIComponent(JSON.stringify(value));

const targets: Record<PruneTarget, string> = {
	containers: '/containers/prune',
	// `docker image prune` and `docker image prune -a` respectively.
	'dangling-images': `/images/prune?filters=${filters({ dangling: ['true'] })}`,
	'unused-images': `/images/prune?filters=${filters({ dangling: ['false'] })}`,
	networks: '/networks/prune',
	volumes: '/volumes/prune',
	'build-cache': '/build/prune'
};

function removedItems(target: PruneTarget, raw: any): string[] {
	switch (target) {
		case 'containers':
			return raw?.ContainersDeleted ?? [];
		case 'dangling-images':
		case 'unused-images':
			return (raw?.ImagesDeleted ?? [])
				.map((entry: any) => entry?.Deleted ?? entry?.Untagged)
				.filter(Boolean);
		case 'networks':
			return raw?.NetworksDeleted ?? [];
		case 'volumes':
			return raw?.VolumesDeleted ?? [];
		case 'build-cache':
			return raw?.CachesDeleted ?? [];
		default:
			return [];
	}
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody(request);
	const target = typeof body.target === 'string' ? body.target : '';
	if (!(target in targets)) {
		return json({ error: `Unsupported prune target "${target}"` }, { status: 400 });
	}
	try {
		const raw = await postJson<any>(targets[target as PruneTarget], undefined, 120_000);
		return json({
			removed: removedItems(target as PruneTarget, raw),
			reclaimed: Number(raw?.SpaceReclaimed ?? 0)
		});
	} catch (err) {
		return apiErrorResponse(err);
	}
};
