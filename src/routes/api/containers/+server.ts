import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getJson, postAction, postJson } from '$lib/server/docker';
import { mapContainer } from '$lib/server/mappers';
import { apiErrorResponse, readJsonBody } from '$lib/server/http';

const RESTART_POLICIES = ['no', 'always', 'unless-stopped', 'on-failure'];

const stringList = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
		: [];

const validPort = (value: number) => Number.isInteger(value) && value > 0 && value <= 65535;

interface PortMapping {
	host: number;
	container: number;
	type: string;
}

/** Accepts "8080:80" and "8080:80/udp". */
function parsePort(spec: string): PortMapping | null {
	const [mapping, protocol] = spec.trim().split('/');
	const [hostPart, containerPart] = mapping.split(':');
	const host = Number(hostPart);
	const container = Number(containerPart);
	if (!containerPart || !validPort(host) || !validPort(container)) return null;
	return { host, container, type: protocol === 'udp' ? 'udp' : 'tcp' };
}

export const GET: RequestHandler = async () => {
	try {
		const raw = await getJson<unknown[]>('/containers/json?all=1');
		return json({ containers: (Array.isArray(raw) ? raw : []).map(mapContainer) });
	} catch (err) {
		return apiErrorResponse(err);
	}
};

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody(request);
	const image = typeof body.image === 'string' ? body.image.trim() : '';
	if (!image) return json({ error: 'An image reference is required' }, { status: 400 });

	const name = typeof body.name === 'string' ? body.name.trim() : '';
	const policy = typeof body.restartPolicy === 'string' ? body.restartPolicy : 'no';
	const restartPolicy = RESTART_POLICIES.includes(policy) ? policy : 'no';

	const env = stringList(body.env).filter((item) => item.includes('='));
	const volumes = stringList(body.volumes).filter((item) => item.includes(':'));

	const exposedPorts: Record<string, Record<string, never>> = {};
	const portBindings: Record<string, { HostPort: string }[]> = {};
	for (const spec of stringList(body.ports)) {
		const port = parsePort(spec);
		if (!port) return json({ error: `Invalid port mapping "${spec}"` }, { status: 400 });
		const key = `${port.container}/${port.type}`;
		exposedPorts[key] = {};
		portBindings[key] = [{ HostPort: String(port.host) }];
	}

	const config = {
		Image: image,
		...(env.length ? { Env: env } : {}),
		...(Object.keys(exposedPorts).length ? { ExposedPorts: exposedPorts } : {}),
		HostConfig: {
			...(volumes.length ? { Binds: volumes } : {}),
			...(Object.keys(portBindings).length ? { PortBindings: portBindings } : {}),
			RestartPolicy: { Name: restartPolicy }
		}
	};

	try {
		const created = await postJson<{ Id?: string; Warnings?: string[] }>(
			`/containers/create${name ? `?name=${encodeURIComponent(name)}` : ''}`,
			config
		);
		if (!created?.Id) return json({ error: 'Docker did not return a container id' }, { status: 502 });
		await postAction(`/containers/${encodeURIComponent(created.Id)}/start`);
		return json({ id: created.Id, warnings: created.Warnings ?? [] });
	} catch (err) {
		return apiErrorResponse(err);
	}
};
