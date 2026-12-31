import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// UI development runs against a live `sqt dev` backend on :8000. SQT_DEV_API
// overrides the target so several checkouts can iterate on different ports.
const API_TARGET = process.env.SQT_DEV_API ?? 'http://127.0.0.1:8000';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	// The shared packages ship Svelte and TypeScript source, which the dev server's dependency
	// pre-bundler cannot parse; the Svelte plugin compiles them like the app's own files instead.
	optimizeDeps: { exclude: ['@sqlstack/ui-kit', '@sqlstack/dagnet-ui'] },
	server: {
		proxy: { '/api': API_TARGET }
	}
});
