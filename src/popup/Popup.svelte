<script lang="ts">
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade } from 'svelte/transition';
	import { getLookbookUrl, setLookbookUrl } from '../lib/settings.ts';
	import { clearImages, listImages, removeImages, type CollectedImage } from '../lib/store.ts';

	interface Shown {
		image: CollectedImage;
		url: string;
	}

	let shown: Shown[] = $state([]);
	let lookbookUrl = $state('');
	let settingsOpen = $state(false);
	let errorMessage = $state('');

	async function load() {
		const images = await listImages();
		for (const s of shown) URL.revokeObjectURL(s.url);
		shown = images.map((image) => ({ image, url: URL.createObjectURL(image.blob) }));
	}

	async function call(message: { type: string }) {
		errorMessage = '';
		const res = await chrome.runtime.sendMessage(message);
		if (res && typeof res === 'object' && 'error' in res) throw new Error(String(res.error));
		return res;
	}

	async function pick() {
		try {
			await call({ type: 'start-picker' });
			window.close();
		} catch {
			errorMessage = 'Images can’t be picked on this page.';
		}
	}

	async function send() {
		await call({ type: 'send' });
		window.close();
	}

	async function remove(id: string) {
		await removeImages([id]);
		await chrome.runtime.sendMessage({ type: 'collection-changed' }).catch(() => undefined);
		await load();
		await refreshBadge();
	}

	async function clear() {
		await clearImages();
		await load();
		await refreshBadge();
	}

	async function refreshBadge() {
		await chrome.action.setBadgeText({ text: shown.length ? String(shown.length) : '' });
	}

	function host(url: string) {
		try {
			return new URL(url).hostname.replace(/^www\./, '');
		} catch {
			return '';
		}
	}

	onMount(() => {
		load();
		getLookbookUrl().then((url) => (lookbookUrl = url));
		const listener = (message: { type?: string }) => {
			if (message?.type === 'collection-changed') load();
		};
		chrome.runtime.onMessage.addListener(listener);
		return () => chrome.runtime.onMessage.removeListener(listener);
	});
</script>

<main>
	<header>
		<span class="brand">Lookbook</span>
		<button class="link" onclick={() => (settingsOpen = !settingsOpen)}>
			{settingsOpen ? 'Done' : 'Settings'}
		</button>
	</header>

	{#if settingsOpen}
		<section class="settings" transition:fade={{ duration: 120 }}>
			<label class="label" for="url">Lookbook address</label>
			<input
				id="url"
				type="url"
				bind:value={lookbookUrl}
				onchange={() => setLookbookUrl(lookbookUrl)}
				spellcheck="false"
			/>
		</section>
	{/if}

	<button class="button pick" onclick={pick}>Pick images on this page</button>
	{#if errorMessage}<p class="error">{errorMessage}</p>{/if}

	<section>
		<div class="heading">
			<span class="label">Collected</span>
			<span class="count">{shown.length}</span>
		</div>
		{#if shown.length === 0}
			<p class="muted empty">
				Right-click any image and choose <strong>Add to Lookbook</strong>, or pick several from the
				page.
			</p>
		{:else}
			<ul class="grid">
				{#each shown as { image, url } (image.id)}
					<li animate:flip={{ duration: 200 }} transition:fade={{ duration: 150 }}>
						<img src={url} alt={image.alt} title={host(image.pageUrl)} />
						<button class="remove" onclick={() => remove(image.id)} aria-label="Remove">×</button>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<footer>
		{#if shown.length}<button class="link" onclick={clear}>Clear</button>{/if}
		<span class="spacer"></span>
		<button class="button primary" onclick={send} disabled={shown.length === 0}>
			Send {shown.length || ''} to Lookbook
		</button>
	</footer>
</main>

<style>
	main {
		display: grid;
		gap: 1rem;
		padding: 0.875rem 1rem 1rem;
	}
	header,
	footer,
	.heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}
	header {
		padding-bottom: 0.75rem;
		border-bottom: 1px solid var(--line);
	}
	.brand {
		font-size: 0.75rem;
		font-weight: 600;
		letter-spacing: 0.18em;
		text-transform: uppercase;
	}
	.settings {
		display: grid;
		gap: 0.375rem;
	}
	.pick {
		width: 100%;
	}
	.heading {
		margin-bottom: 0.5rem;
	}
	.count {
		font-size: 0.75rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.empty {
		font-size: 0.8125rem;
		line-height: 1.5;
	}
	.empty strong {
		font-weight: 500;
		color: var(--fg);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 4px;
		max-height: 300px;
		overflow-y: auto;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		position: relative;
		aspect-ratio: 1;
		background: var(--hover);
	}
	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.remove {
		position: absolute;
		top: 0;
		right: 0;
		width: 1.5rem;
		height: 1.5rem;
		border: 0;
		background: var(--bg);
		cursor: pointer;
		opacity: 0;
		transition: opacity 150ms;
	}
	li:hover .remove,
	.remove:focus-visible {
		opacity: 1;
	}
	.spacer {
		flex: 1;
	}
	.error {
		color: var(--danger);
		font-size: 0.8125rem;
	}
</style>
