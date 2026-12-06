import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Vite only adds `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` entries when
// server.allowedHosts is an array. This lets a proxied preview hostname through
// without hardcoding it in the repository.
const extraAllowedHosts = (process.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS ?? '')
	.split(',')
	.map((host) => host.trim())
	.filter(Boolean);

export default defineConfig({
	plugins: [sveltekit()],
	server:
		extraAllowedHosts.length > 0
			? { allowedHosts: ['localhost', '127.0.0.1', '::1', ...extraAllowedHosts] }
			: {}
});
