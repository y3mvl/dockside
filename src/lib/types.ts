export type IconName =
	| 'play'
	| 'stop'
	| 'restart'
	| 'pause'
	| 'terminal'
	| 'trash'
	| 'refresh'
	| 'search'
	| 'close'
	| 'download'
	| 'copy'
	| 'code'
	| 'alert'
	| 'check'
	| 'image'
	| 'network'
	| 'volume'
	| 'box'
	| 'server'
	| 'layers';

export interface PortMapping {
	ip?: string;
	private: number;
	public?: number;
	type: string;
}

export interface ContainerSummary {
	id: string;
	name: string;
	image: string;
	created: number;
	state: string;
	status: string;
	ports: PortMapping[];
	/** Set when the container belongs to a Docker Compose project. */
	composeProject?: string;
	composeService?: string;
}

export interface RunContainerInput {
	image: string;
	name?: string;
	ports?: string[];
	env?: string[];
	volumes?: string[];
	restartPolicy?: 'no' | 'always' | 'unless-stopped' | 'on-failure';
}

export interface PullEvent {
	status?: string;
	id?: string;
	progressDetail?: { current?: number; total?: number };
	error?: string;
	errorDetail?: { message?: string };
}

export interface ImageSummary {
	id: string;
	tags: string[];
	digests: string[];
	created: number;
	size: number;
	/** Undefined when Docker reports -1 or omits the count: usage is unknown, not zero. */
	containers?: number;
	dangling: boolean;
}

export interface NetworkSummary {
	id: string;
	name: string;
	driver: string;
	scope: string;
	subnets: string[];
	internal: boolean;
	containerCount: number;
}

export interface VolumeSummary {
	name: string;
	driver: string;
	mountpoint: string;
	size?: number;
	refCount?: number;
}

export interface StatsSummary {
	cpuPercent: number;
	memoryUsage: number;
	memoryLimit: number;
	memoryPercent: number;
	networkRx: number;
	networkTx: number;
	pids: number;
}

export interface DiskUsage {
	layersSize: number;
	images: { total: number; active: number; size: number };
	containers: { total: number; active: number; size: number };
	volumes: { total: number; active: number; size: number };
	buildCache: { total: number; size: number };
}

export interface SystemSummary {
	connectionLabel: string;
	name: string;
	serverVersion: string;
	apiVersion: string;
	os: string;
	architecture: string;
	kernelVersion: string;
	cpus: number;
	memoryTotal: number;
	storageDriver: string;
	dockerRootDir: string;
	containers: { total: number; running: number; paused: number; stopped: number };
	images: number;
}

export type PruneTarget =
	| 'containers'
	| 'dangling-images'
	| 'unused-images'
	| 'networks'
	| 'volumes'
	| 'build-cache';

export interface PruneResult {
	removed: string[];
	reclaimed: number;
}

export type ContainerAction = 'start' | 'stop' | 'restart' | 'pause' | 'unpause';

export interface ApiErrorBody {
	error: string;
	hint?: string;
}
