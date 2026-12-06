import { connectionLabel } from './docker';
import type {
	ContainerSummary,
	DiskUsage,
	ImageSummary,
	NetworkSummary,
	StatsSummary,
	SystemSummary,
	VolumeSummary
} from '$lib/types';

/* eslint-disable @typescript-eslint/no-explicit-any */

const label = (labels: any, key: string): string | undefined =>
	typeof labels?.[key] === 'string' && labels[key] ? labels[key] : undefined;

export function mapContainer(raw: any): ContainerSummary {
	const names: string[] = Array.isArray(raw?.Names) ? raw.Names : [];
	const name = (names[0] ?? '').replace(/^\//, '') || String(raw?.Id ?? '').slice(0, 12);
	const labels = raw?.Labels ?? {};
	return {
		id: String(raw?.Id ?? ''),
		name,
		image: String(raw?.Image ?? ''),
		created: Number(raw?.Created ?? 0),
		state: String(raw?.State ?? 'unknown'),
		status: String(raw?.Status ?? ''),
		ports: (Array.isArray(raw?.Ports) ? raw.Ports : []).map((port: any) => ({
			ip: port?.IP,
			private: Number(port?.PrivatePort ?? 0),
			public: port?.PublicPort ? Number(port.PublicPort) : undefined,
			type: String(port?.Type ?? 'tcp')
		})),
		composeProject: label(labels, 'com.docker.compose.project'),
		composeService: label(labels, 'com.docker.compose.service')
	};
}

export function mapImage(raw: any): ImageSummary {
	const tags: string[] = Array.isArray(raw?.RepoTags)
		? raw.RepoTags.filter((tag: unknown) => typeof tag === 'string' && tag !== '<none>:<none>')
		: [];
	// Docker returns -1 (or nothing) when it cannot work out the container count.
	// Keep that distinct from a real 0 so the UI never calls the image unused.
	const containers =
		typeof raw?.Containers === 'number' && raw.Containers >= 0 ? raw.Containers : undefined;
	return {
		id: String(raw?.Id ?? ''),
		tags,
		digests: Array.isArray(raw?.RepoDigests) ? raw.RepoDigests : [],
		created: Number(raw?.Created ?? 0),
		size: Number(raw?.Size ?? 0),
		containers,
		dangling: tags.length === 0
	};
}

export function mapNetwork(raw: any): NetworkSummary {
	const subnets: string[] = (Array.isArray(raw?.IPAM?.Config) ? raw.IPAM.Config : [])
		.map((config: any) => config?.Subnet)
		.filter((subnet: unknown): subnet is string => typeof subnet === 'string');
	return {
		id: String(raw?.Id ?? ''),
		name: String(raw?.Name ?? ''),
		driver: String(raw?.Driver ?? ''),
		scope: String(raw?.Scope ?? ''),
		subnets,
		internal: Boolean(raw?.Internal),
		containerCount: Object.keys(raw?.Containers ?? {}).length
	};
}

export function mapVolume(raw: any): VolumeSummary {
	const usage = raw?.UsageData;
	return {
		name: String(raw?.Name ?? ''),
		driver: String(raw?.Driver ?? ''),
		mountpoint: String(raw?.Mountpoint ?? ''),
		size: usage && typeof usage.Size === 'number' ? usage.Size : undefined,
		refCount: usage && typeof usage.RefCount === 'number' ? usage.RefCount : undefined
	};
}

export function mapStats(raw: any): StatsSummary {
	const cpu = raw?.cpu_stats ?? {};
	const preCpu = raw?.precpu_stats ?? {};
	const cpuDelta = Number(cpu?.cpu_usage?.total_usage ?? 0) - Number(preCpu?.cpu_usage?.total_usage ?? 0);
	const systemDelta = Number(cpu?.system_cpu_usage ?? 0) - Number(preCpu?.system_cpu_usage ?? 0);
	const onlineCpus =
		Number(cpu?.online_cpus) || (Array.isArray(cpu?.cpu_usage?.percpu_usage) ? cpu.cpu_usage.percpu_usage.length : 0) || 1;
	const cpuPercent = cpuDelta > 0 && systemDelta > 0 ? (cpuDelta / systemDelta) * onlineCpus * 100 : 0;

	const memoryStats = raw?.memory_stats ?? {};
	const cache = Number(
		memoryStats?.stats?.inactive_file ?? memoryStats?.stats?.total_inactive_file ?? memoryStats?.stats?.cache ?? 0
	);
	const memoryLimit = Number(memoryStats?.limit ?? 0);
	const memoryUsage = Math.max(Number(memoryStats?.usage ?? 0) - cache, 0);

	let networkRx = 0;
	let networkTx = 0;
	for (const network of Object.values(raw?.networks ?? {})) {
		const stats = network as { rx_bytes?: number; tx_bytes?: number };
		networkRx += Number(stats.rx_bytes ?? 0);
		networkTx += Number(stats.tx_bytes ?? 0);
	}

	return {
		cpuPercent,
		memoryUsage,
		memoryLimit,
		memoryPercent: memoryLimit > 0 ? (memoryUsage / memoryLimit) * 100 : 0,
		networkRx,
		networkTx,
		pids: Number(raw?.pids_stats?.current ?? 0)
	};
}

export function mapDiskUsage(raw: any): DiskUsage {
	const images: any[] = Array.isArray(raw?.Images) ? raw.Images : [];
	const containers: any[] = Array.isArray(raw?.Containers) ? raw.Containers : [];
	const volumes: any[] = Array.isArray(raw?.Volumes) ? raw.Volumes : [];
	const buildCache: any[] = Array.isArray(raw?.BuildCache) ? raw.BuildCache : [];

	return {
		layersSize: Number(raw?.LayersSize ?? 0),
		images: {
			total: images.length,
			active: images.filter((image) => Number(image?.Containers ?? 0) > 0).length,
			size: images.reduce((sum, image) => sum + Number(image?.Size ?? 0), 0)
		},
		containers: {
			total: containers.length,
			active: containers.filter((container) => container?.State === 'running').length,
			size: containers.reduce((sum, container) => sum + Number(container?.SizeRw ?? 0), 0)
		},
		volumes: {
			total: volumes.length,
			active: volumes.filter((volume) => Number(volume?.UsageData?.RefCount ?? 0) > 0).length,
			size: volumes.reduce((sum, volume) => sum + Number(volume?.UsageData?.Size ?? 0), 0)
		},
		buildCache: {
			total: buildCache.length,
			size: buildCache.reduce((sum, entry) => sum + Number(entry?.Size ?? 0), 0)
		}
	};
}

export function mapSystem(info: any, version: any): SystemSummary {
	return {
		connectionLabel: connectionLabel(),
		name: String(info?.Name ?? 'docker'),
		serverVersion: String(version?.Version ?? info?.ServerVersion ?? 'unknown'),
		apiVersion: String(version?.ApiVersion ?? ''),
		os: String(info?.OperatingSystem ?? ''),
		architecture: String(info?.Architecture ?? ''),
		kernelVersion: String(info?.KernelVersion ?? ''),
		cpus: Number(info?.NCPU ?? 0),
		memoryTotal: Number(info?.MemTotal ?? 0),
		storageDriver: String(info?.Driver ?? ''),
		dockerRootDir: String(info?.DockerRootDir ?? ''),
		containers: {
			total: Number(info?.Containers ?? 0),
			running: Number(info?.ContainersRunning ?? 0),
			paused: Number(info?.ContainersPaused ?? 0),
			stopped: Number(info?.ContainersStopped ?? 0)
		},
		images: Number(info?.Images ?? 0)
	};
}
