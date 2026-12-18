<script lang="ts">
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade, slide } from 'svelte/transition';
	import Cropper from '../shared/Cropper.svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import PhotoTagEditor from '../shared/PhotoTagEditor.svelte';
	import Toggle from '../shared/Toggle.svelte';
	import { cropPreview, FULL, isFull, prepareImage, type Crop } from '../shared/image.ts';
	import { slugify, type Tag, type TagInput } from '../shared/tags.ts';
	import { ApiError, fetchTags, isSignedIn, signIn, signOut, uploadPhoto } from '../lib/api.ts';
	import { getLookbookUrl, setLookbookUrl } from '../lib/settings.ts';
	import {
		clearImages,
		countImages,
		listImages,
		removeImages,
		updateImage,
		type CollectedImage
	} from '../lib/store.ts';

	interface Item {
		image: CollectedImage;
		/** the whole image, for the crop editor */
		source: string;
		/** what the list shows: the cropped image once a crop is applied */
		preview: string;
		/** this photo's own tags */
		tags: TagInput[];
		status: 'waiting' | 'working' | 'done' | 'error';
		message?: string;
	}

	let items: Item[] = $state([]);
	// Tags typed before any photos are collected; the first photos start with these.
	let draft = $state({ tags: [] as TagInput[] });
	// Photos picked to tag on their own. None picked = tagging all of them.
	const selected = new SvelteSet<string>();
	let editing = $derived(
		selected.size
			? items.filter((i) => selected.has(i.image.id))
			: items.length
				? items.filter((i) => i.status !== 'done')
				: [draft]
	);

	const tagKey = (t: TagInput) => `${t.category}:${slugify(t.name)}`;

	/** The tags every photo has: what a newly collected photo starts with. */
	function sharedTags(list: { tags: TagInput[] }[]): TagInput[] {
		if (!list.length) return draft.tags.map((t) => ({ ...t }));
		const [first, ...rest] = list;
		return first.tags
			.filter((t) => rest.every((i) => i.tags.some((u) => tagKey(u) === tagKey(t))))
			.map((t) => ({ ...t }));
	}

	/** A new photo's tags: the shared ones, with its own photographer if the site named one. */
	function startingTags(image: CollectedImage): TagInput[] {
		const start = sharedTags(items);
		if (!image.photographer) return start;
		return [
			...start.filter((t) => t.category !== 'photographer'),
			{ category: 'photographer', name: image.photographer }
		];
	}

	/** How many tags a photo has beyond the ones all photos share (shown on its thumbnail). */
	function extraTags(item: Item): number {
		const shared = new Set(sharedTags(items).map(tagKey));
		return item.tags.filter((t) => !shared.has(tagKey(t))).length;
	}

	function toggleSelected(item: Item) {
		if (selected.has(item.image.id)) selected.delete(item.image.id);
		else selected.add(item.image.id);
	}
	let makePrivate = $state(false);
	let suggestions: Tag[] = $state([]);
	let cropping: Item | null = $state(null);
	let uploading = $state(false);
	let notice = $state('');

	let auth: 'checking' | 'signed-out' | 'signed-in' = $state('checking');
	let password = $state('');
	let signInError = $state('');
	let lookbookUrl = $state('');
	let settingsOpen = $state(false);

	let pending = $derived(items.filter((i) => i.status !== 'done'));
	let doneCount = $derived(items.filter((i) => i.status === 'done').length);

	// ---- the collection ----

	async function load() {
		if (uploading) return; // reloaded when the upload finishes
		const images = await listImages();
		const old = new Map(items.map((i) => [i.image.id, i]));
		const next: Item[] = [];
		for (const image of images) {
			const existing = old.get(image.id);
			if (existing) {
				next.push({ ...existing, image });
				old.delete(image.id);
				continue;
			}
			const source = URL.createObjectURL(image.blob);
			const crop = image.crop ?? FULL;
			const preview = isFull(crop) ? source : await cropPreview(image.blob, crop);
			const tags = image.tags ?? startingTags(image);
			if (!image.tags) await updateImage(image.id, { tags });
			next.push({ image: { ...image, tags }, source, preview, tags, status: 'waiting' });
		}
		for (const gone of old.values()) {
			release(gone);
			selected.delete(gone.image.id);
		}
		items = next;
	}

	function release(item: Item) {
		URL.revokeObjectURL(item.source);
		if (item.preview !== item.source) URL.revokeObjectURL(item.preview);
	}

	async function refreshBadge() {
		const count = await countImages();
		await chrome.action.setBadgeText({ text: count ? String(count) : '' });
	}

	async function remove(item: Item) {
		await removeImages([item.image.id]);
		await refreshBadge();
		await load();
	}

	async function clearAll() {
		await clearImages();
		await refreshBadge();
		await load();
	}

	async function applyCrop(item: Item, crop: Crop) {
		cropping = null;
		await updateImage(item.image.id, { crop });
		if (item.preview !== item.source) URL.revokeObjectURL(item.preview);
		item.image = { ...item.image, crop };
		item.preview = isFull(crop) ? item.source : await cropPreview(item.image.blob, crop);
	}

	async function pick() {
		notice = '';
		const res = await chrome.runtime.sendMessage({ type: 'start-picker' });
		if (res && typeof res === 'object' && 'error' in res) {
			notice = 'Images can’t be picked on this page.';
		}
	}

	// ---- signing in ----

	async function checkAuth() {
		auth = 'checking';
		auth = (await isSignedIn()) ? 'signed-in' : 'signed-out';
		if (auth === 'signed-in')
			fetchTags().then(
				(t) => (suggestions = t),
				() => undefined
			);
	}

	async function submitSignIn(e: SubmitEvent) {
		e.preventDefault();
		signInError = '';
		try {
			await signIn(password);
			password = '';
			await checkAuth();
		} catch (err) {
			signInError = err instanceof Error ? err.message : 'Couldn’t sign in';
		}
	}

	async function doSignOut() {
		await signOut();
		auth = 'signed-out';
	}

	// ---- uploading ----

	async function upload() {
		uploading = true;
		notice = '';
		const uploaded: string[] = [];
		for (const item of items) {
			if (item.status === 'done') continue;
			item.status = 'working';
			item.message = undefined;
			try {
				const image = await prepareImage(item.image.blob, item.image.crop ?? FULL);
				const ext = image.large.type === 'image/webp' ? 'webp' : 'jpg';
				const body = new FormData();
				body.set('large', image.large, `large.${ext}`);
				body.set('thumb', image.thumb, `thumb.${ext}`);
				body.set('width', String(image.width));
				body.set('height', String(image.height));
				body.set('color', image.color);
				body.set('palette', JSON.stringify(image.palette));
				body.set('tags', JSON.stringify(item.tags));
				body.set('private', String(makePrivate));
				if (item.image.pageUrl) body.set('source', item.image.pageUrl);
				await uploadPhoto(body);
				item.status = 'done';
				uploaded.push(item.image.id);
			} catch (err) {
				item.status = 'error';
				item.message = err instanceof Error ? err.message : 'Upload failed';
				if (err instanceof ApiError && err.status === 401) {
					auth = 'signed-out';
					break;
				}
			}
		}
		await removeImages(uploaded);
		await refreshBadge();
		uploading = false;
		if (uploaded.length) {
			notice = `Uploaded ${uploaded.length} ${uploaded.length === 1 ? 'photo' : 'photos'}.`;
			if (items.every((i) => i.status === 'done')) {
				// start the next batch fresh
				draft.tags = [];
				selected.clear();
				makePrivate = false;
				fetchTags().then(
					(t) => (suggestions = t),
					() => undefined
				);
			}
			setTimeout(load, 1200); // let the "Done" marks show for a moment
		}
	}

	/** The old route: open the Lookbook's upload page with everything in it. */
	async function finishOnWebsite() {
		await chrome.runtime.sendMessage({ type: 'send' });
	}

	// ---- keeping the draft while the panel is closed ----

	let draftLoaded = false;
	$effect(() => {
		const saved = { tags: $state.snapshot(draft.tags), makePrivate };
		if (draftLoaded) chrome.storage.local.set({ draft: saved });
	});

	// Each photo's tags are saved with it, so closing the panel loses nothing.
	const savedTags = new Map<string, string>();
	$effect(() => {
		for (const item of items) {
			const json = JSON.stringify(item.tags);
			if (savedTags.get(item.image.id) === json) continue;
			const first = !savedTags.has(item.image.id);
			savedTags.set(item.image.id, json);
			if (!first) updateImage(item.image.id, { tags: $state.snapshot(item.tags) });
		}
	});

	onMount(() => {
		chrome.storage.local.get('draft').then(({ draft: stored }) => {
			const d = stored as { tags?: TagInput[]; makePrivate?: boolean } | undefined;
			if (d?.tags) draft.tags = d.tags;
			if (d?.makePrivate) makePrivate = d.makePrivate;
			draftLoaded = true;
		});
		getLookbookUrl().then((url) => (lookbookUrl = url));
		load();
		checkAuth();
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
		<div class="header-links">
			{#if auth === 'signed-in'}
				<button class="link" onclick={doSignOut}>Sign out</button>
			{/if}
			<button class="link" onclick={() => (settingsOpen = !settingsOpen)}>
				{settingsOpen ? 'Done' : 'Settings'}
			</button>
		</div>
	</header>

	{#if settingsOpen}
		<section class="settings" transition:slide={{ duration: 200 }}>
			<label class="label" for="url">Lookbook address</label>
			<input
				id="url"
				type="url"
				bind:value={lookbookUrl}
				onchange={async () => {
					await setLookbookUrl(lookbookUrl);
					await checkAuth();
				}}
				spellcheck="false"
			/>
		</section>
	{/if}

	{#if auth === 'signed-out'}
		<form class="signin" onsubmit={submitSignIn} transition:slide={{ duration: 200 }}>
			<label class="label" for="password">Sign in to upload</label>
			<input
				id="password"
				type="password"
				bind:value={password}
				placeholder="Lookbook password"
				autocomplete="current-password"
				required
			/>
			<button class="button primary" type="submit">Sign in</button>
			{#if signInError}<p class="error">{signInError}</p>{/if}
		</form>
	{/if}

	<button class="button pick" onclick={pick}>Pick images on this page</button>

	<section>
		<div class="heading">
			<span class="label">Photos</span>
			<span class="count">{items.length}</span>
		</div>
		{#if items.length === 0}
			<p class="muted empty">
				Right-click any image and choose <strong>Add to Lookbook</strong>, or pick several from the
				page. They’ll appear here.
			</p>
		{:else}
			<ul class="grid">
				{#each items as item (item.image.id)}
					<li
						class={item.status}
						animate:flip={{ duration: 250 }}
						transition:fade={{ duration: 150 }}
					>
						<button
							class="choose"
							class:on={selected.has(item.image.id)}
							onclick={() => toggleSelected(item)}
							disabled={uploading || item.status === 'done'}
							aria-pressed={selected.has(item.image.id)}
							aria-label={selected.has(item.image.id)
								? 'Stop tagging this photo on its own'
								: 'Tag this photo on its own'}
							title={item.image.pageUrl}
						>
							<img src={item.preview} alt={item.image.alt} />
							{#if selected.has(item.image.id)}<span class="check" aria-hidden="true">✓</span>{/if}
							{#if extraTags(item)}
								<span class="extra" title="Tags only some photos have">+{extraTags(item)}</span>
							{/if}
						</button>
						{#if item.status === 'waiting' || item.status === 'error'}
							<button
								class="crop"
								onclick={() => (cropping = item)}
								disabled={uploading}
								aria-label="Crop photo"
							>
								{isFull(item.image.crop ?? FULL) ? 'Crop' : 'Cropped'}
							</button>
							<button
								class="remove"
								onclick={() => remove(item)}
								disabled={uploading}
								aria-label="Remove"
							>
								×
							</button>
						{/if}
						{#if item.status !== 'waiting'}
							<span class="status">
								{item.status === 'working'
									? 'Uploading…'
									: item.status === 'done'
										? 'Done'
										: 'Failed'}
							</span>
						{/if}
						{#if item.message}<span class="message" title={item.message}>{item.message}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section>
		<div class="tags-heading">
			<h2 class="label">
				{#if selected.size}
					Tags for {selected.size} selected {selected.size === 1 ? 'photo' : 'photos'}
				{:else if items.length > 1}
					Tags for all {items.length} photos
				{:else}
					Tags for {items.length === 1 ? 'this photo' : 'these photos'}
				{/if}
			</h2>
			{#if selected.size}
				<button class="link" onclick={() => selected.clear()}>All photos</button>
			{/if}
		</div>
		<PhotoTagEditor photos={editing} {suggestions} />
		<p class="hint muted">
			{#if items.length > 1 && !selected.size}
				Tags here go on every photo. Tap photos to tag just those; outlined tags are on only some.
			{:else if selected.size}
				Only the selected photos change. Tap a photo again, or “All photos”, to go back.
			{/if}
		</p>
	</section>

	<Toggle bind:checked={makePrivate} disabled={uploading}>
		Make private <span class="muted small">Only visible when signed in</span>
	</Toggle>

	{#if notice}
		<p class="notice" transition:slide={{ duration: 200 }}>
			{notice}
			{#if notice.startsWith('Uploaded')}
				<a href={lookbookUrl} target="_blank" rel="noreferrer">View the Lookbook ↗</a>
			{/if}
		</p>
	{/if}

	<footer>
		<button
			class="button primary upload"
			onclick={upload}
			disabled={uploading || auth !== 'signed-in' || pending.length === 0}
		>
			{uploading
				? `Uploading ${Math.min(doneCount + 1, items.length)} of ${items.length}…`
				: `Upload ${pending.length || ''} ${pending.length === 1 ? 'photo' : 'photos'}`}
		</button>
		<div class="footer-links">
			{#if items.length && !uploading}
				<button class="link" onclick={clearAll}>Clear</button>
				<button class="link" onclick={finishOnWebsite}>Finish on the website instead</button>
			{/if}
		</div>
	</footer>
</main>

{#if cropping}
	{@const item = cropping}
	<Cropper
		file={item.image.blob}
		src={item.source}
		crop={item.image.crop ?? FULL}
		onapply={(crop) => applyCrop(item, crop)}
		onclose={() => (cropping = null)}
	/>
{/if}

<style>
	main {
		display: grid;
		gap: 1.25rem;
		padding: 0.875rem var(--pad) 1.5rem;
	}
	header,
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
	.header-links,
	.footer-links {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.settings,
	.signin {
		display: grid;
		gap: 0.5rem;
	}
	.signin {
		padding: 0.875rem;
		border: 1px solid var(--line);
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
	h2 {
		margin: 0 0 0.5rem;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		position: relative;
		aspect-ratio: 1;
		background: var(--hover);
		overflow: hidden;
	}
	.choose {
		display: block;
		width: 100%;
		height: 100%;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
	}
	.choose:disabled {
		cursor: default;
	}
	.choose.on::after {
		content: '';
		position: absolute;
		inset: 0;
		box-shadow: inset 0 0 0 3px var(--fg);
		pointer-events: none;
	}
	.check {
		position: absolute;
		top: 0.3rem;
		left: 0.3rem;
		display: grid;
		place-items: center;
		width: 1.2rem;
		height: 1.2rem;
		font-size: 0.75rem;
		color: var(--bg);
		background: var(--fg);
	}
	.extra {
		position: absolute;
		right: 0;
		bottom: 0;
		padding: 0.15rem 0.35rem;
		font-size: 0.6875rem;
		background: var(--bg);
		font-variant-numeric: tabular-nums;
	}
	.tags-heading {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.5rem;
	}
	.tags-heading h2 {
		margin: 0;
	}
	.hint {
		margin-top: 0.5rem;
		font-size: 0.75rem;
	}
	li img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: opacity 200ms;
	}
	li.working img {
		opacity: 0.5;
	}
	li.error {
		outline: 2px solid var(--danger);
		outline-offset: -2px;
	}
	.crop,
	.remove {
		position: absolute;
		border: 0;
		background: var(--bg);
		cursor: pointer;
		transition: background 150ms;
	}
	.crop {
		left: 0;
		bottom: 0;
		padding: 0.25rem 0.5rem;
		font-size: 0.6875rem;
	}
	.remove {
		top: 0;
		right: 0;
		width: 1.5rem;
		height: 1.5rem;
	}
	.crop:hover:not(:disabled),
	.remove:hover:not(:disabled) {
		background: var(--hover);
	}
	.status,
	.message {
		position: absolute;
		left: 0;
		right: 0;
		padding: 0.25rem 0.375rem;
		font-size: 0.6875rem;
		background: var(--bg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.status {
		bottom: 0;
	}
	.message {
		top: 0;
		color: var(--danger);
	}
	.small {
		margin-left: 0.375rem;
		font-size: 0.75rem;
	}
	.notice {
		font-size: 0.8125rem;
	}
	.notice a {
		margin-left: 0.375rem;
	}
	footer {
		position: sticky;
		bottom: 0;
		display: grid;
		gap: 0.75rem;
		padding: 0.75rem 0 0;
		background: var(--bg);
		border-top: 1px solid var(--line);
	}
	.upload {
		width: 100%;
		padding: 0.65rem 1rem;
	}
	.error {
		color: var(--danger);
		font-size: 0.8125rem;
	}
</style>
