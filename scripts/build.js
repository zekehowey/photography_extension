// Builds the extension into dist/. The side panel is a normal Vite page; the
// background worker and the content scripts are each bundled into a single
// self-contained file, because content scripts can't load modules.
import { resolve } from 'node:path';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const root = resolve(import.meta.dirname, '..');
const outDir = resolve(root, 'dist');
const watch = process.argv.includes('--watch') ? {} : null;

const scripts = [
	{ name: 'background', format: 'es' },
	{ name: 'tracker', format: 'iife', entry: 'content/tracker.ts' },
	{ name: 'picker', format: 'iife', entry: 'content/picker.ts' },
	{ name: 'bridge', format: 'iife', entry: 'content/bridge.ts' }
];

await build({
	configFile: false,
	root: resolve(root, 'src/sidepanel'),
	base: './',
	publicDir: resolve(root, 'public'),
	plugins: [svelte()],
	logLevel: 'warn',
	build: {
		outDir,
		emptyOutDir: true,
		watch,
		rollupOptions: { input: resolve(root, 'src/sidepanel/sidepanel.html') }
	}
});

for (const script of scripts) {
	await build({
		configFile: false,
		root,
		publicDir: false,
		// content scripts render into a shadow root, so their CSS travels with the JS
		plugins: [svelte({ compilerOptions: { css: 'injected' } })],
		logLevel: 'warn',
		define: { 'process.env.NODE_ENV': '"production"' },
		build: {
			outDir,
			emptyOutDir: false,
			watch,
			lib: {
				entry: resolve(root, 'src', script.entry ?? `${script.name}.ts`),
				formats: [script.format],
				name: script.name,
				fileName: () => `${script.name}.js`
			}
		}
	});
}

console.log(`Built extension into ${outDir}`);
