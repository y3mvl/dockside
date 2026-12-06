import type { PortMapping } from './types';

export function formatBytes(bytes?: number): string {
	if (bytes === undefined || bytes === null || Number.isNaN(bytes) || bytes < 0) return '—';
	if (bytes === 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
	const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
	const value = bytes / Math.pow(1024, exponent);
	return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`;
}

const relativeFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

export function relativeTime(unixSeconds: number): string {
	const deltaSeconds = Math.round((unixSeconds * 1000 - Date.now()) / 1000);
	const abs = Math.abs(deltaSeconds);
	if (abs < 45) return 'just now';
	if (abs < 3600) return relativeFormat.format(Math.round(deltaSeconds / 60), 'minute');
	if (abs < 86400) return relativeFormat.format(Math.round(deltaSeconds / 3600), 'hour');
	if (abs < 2592000) return relativeFormat.format(Math.round(deltaSeconds / 86400), 'day');
	if (abs < 31536000) return relativeFormat.format(Math.round(deltaSeconds / 2592000), 'month');
	return relativeFormat.format(Math.round(deltaSeconds / 31536000), 'year');
}

export function formatUnixDate(unixSeconds: number): string {
	if (!unixSeconds) return 'unknown';
	return new Date(unixSeconds * 1000).toLocaleString();
}

export function shortId(id: string, length = 12): string {
	const bare = id.replace(/^sha256:/, '');
	return bare.slice(0, length);
}

export function formatPorts(ports: PortMapping[]): string[] {
	const rendered = new Set<string>();
	for (const port of ports) {
		// No IP, `0.0.0.0` or `::` means "published on every interface": show the port alone.
		const host = port.ip && port.ip !== '0.0.0.0' && port.ip !== '::' ? `${port.ip}:` : '';
		rendered.add(
			port.public ? `${host}${port.public} → ${port.private}/${port.type}` : `${port.private}/${port.type}`
		);
	}
	return [...rendered];
}
