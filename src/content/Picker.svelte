<script lang="ts">
	import { onMount } from 'svelte';
	import { findCandidates, visibleRect, type Candidate, type Rect } from '../lib/images.ts';
	import type { AddResult, ToBackground } from '../lib/messages.ts';

	let { onclose }: { onclose: () => void } = $props();

	interface Box extends Rect {
		candidate: Candidate;
	}

	let candidates: Candidate[] = $state.raw([]);
	let boxes: Box[] = $state.raw([]);
	let selected = $state(new Set<string>());
	/** images that are already in the collection */
	let collected = $state(new Set<string>());
	let busy = $state(false);
	let scanned = $state(false);
	let message = $state('');

	/**
	 * Re-finds images: pages load more as you scroll, and carousels as you swipe.
	 * Returns how long the scan took, so slow pages get scanned less often.
	 */
	function refresh(): number {
		const start = performance.now();
		candidates = findCandidates();
		scanned = true;
		return performance.now() - start;
	}

	/**
	 * Where each image shows right now, clipped to its carousel or scroll area.
	 * Runs every frame so the boxes follow sliding carousels and animations, but
	 * only updates the overlay when something actually moved.
	 */
	function measure() {
		const next: Box[] = [];
		for (const candidate of candidates) {
			const r = visibleRect(candidate.el, candidate.clippers);
			if (r) next.push({ candidate, ...r });
		}
		const same =
			next.length === boxes.length &&
			next.every(
				(b, i) =>
					b.candidate === boxes[i].candidate &&
					Math.abs(b.x - boxes[i].x) < 0.5 &&
					Math.abs(b.y - boxes[i].y) < 0.5 &&
					Math.abs(b.w - boxes[i].w) < 0.5 &&
					Math.abs(b.h - boxes[i].h) < 0.5
			);
		if (!same) boxes = next;
	}

	function toggle(url: string) {
		const next = new Set(selected);
		if (next.has(url)) next.delete(url);
		else next.add(url);
		selected = next;
	}

	async function add() {
		busy = true;
		message = 'Saving…';
		// selected images may have slid out of view; they're still remembered
		const byUrl = new Map(candidates.map((c) => [c.url, c]));
		const images = [...selected].map((url) => ({
			url,
			alt: byUrl.get(url)?.alt ?? '',
			photographer: byUrl.get(url)?.photographer
		}));
		const request: ToBackground = { type: 'add-images', images };
		const result = (await chrome.runtime.sendMessage(request)) as AddResult;
		const toast = (window as { __lookbookToast?: (text: string) => void }).__lookbookToast;
		toast?.(
			`Added ${result.added} to Lookbook` +
				(result.failed ? ` · ${result.failed} couldn't be saved` : '') +
				` (${result.total} collected)`
		);
		onclose();
	}

	onMount(() => {
		refresh();
		const request: ToBackground = { type: 'collected-urls' };
		chrome.runtime
			.sendMessage(request)
			.then((urls: string[]) => (collected = new Set(urls)))
			.catch(() => undefined);

		let frame = 0;
		const loop = () => {
			if (!document.hidden) measure();
			frame = requestAnimationFrame(loop);
		};
		loop();
		// scan again every ~0.8s, or less often if scanning this page is slow
		let timer: ReturnType<typeof setTimeout>;
		const rescan = () => {
			const took = document.hidden ? 0 : refresh();
			timer = setTimeout(rescan, Math.min(5000, Math.max(800, took * 10)));
		};
		timer = setTimeout(rescan, 800);
		const onkey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onclose();
		};
		addEventListener('keydown', onkey, true);
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(timer);
			removeEventListener('keydown', onkey, true);
		};
	});
</script>

<!-- The page stays fully usable: only the checkboxes take clicks, so carousel
     arrows, swiping, scrolling and links all keep working. -->
<div class="layer">
	{#each boxes as { candidate, x, y, w, h } (candidate.url)}
		{@const on = selected.has(candidate.url)}
		{@const done = collected.has(candidate.url)}
		<div
			class="box"
			class:on
			class:done
			style:transform="translate({x}px, {y}px)"
			style:width="{w}px"
			style:height="{h}px"
		>
			{#if done}
				<span class="tag">Collected</span>
			{:else}
				<button
					class="check"
					onclick={(e) => {
						e.preventDefault();
						e.stopPropagation();
						toggle(candidate.url);
					}}
					aria-pressed={on}
					aria-label={on ? 'Deselect image' : `Select ${candidate.alt || 'image'}`}
				>
					{on ? '✓' : ''}
				</button>
			{/if}
		</div>
	{/each}

	<div class="bar" role="toolbar" aria-label="Lookbook picker">
		<span class="title">Lookbook</span>
		<span class="hint">
			{#if message}
				{message}
			{:else if candidates.length === 0}
				{scanned ? 'No images found on this page' : 'Looking for images…'}
			{:else}
				Tick the box on each image · {selected.size} selected
			{/if}
		</span>
		<button class="link" onclick={onclose} disabled={busy}>Cancel</button>
		<button class="primary" onclick={add} disabled={busy || selected.size === 0}>
			Add {selected.size || ''}
		</button>
	</div>
</div>

<style>
	.layer {
		--bg: #f4f4f1;
		--fg: #111111;
		--muted: #7a7a76;
		--line: #dcdcd7;
		--ease: cubic-bezier(0.22, 0.75, 0.2, 1);
		position: fixed;
		inset: 0;
		z-index: 2147483646;
		pointer-events: none;
		font:
			400 13px/1.4 ui-sans-serif,
			system-ui,
			-apple-system,
			'Segoe UI',
			Roboto,
			sans-serif;
		color: var(--fg);
	}
	@media (prefers-color-scheme: dark) {
		.layer {
			--bg: #0f0f0f;
			--fg: #ededea;
			--muted: #85857f;
			--line: #262624;
		}
	}
	* {
		box-sizing: border-box;
		border-radius: 0;
	}
	button {
		font: inherit;
		color: inherit;
		margin: 0;
	}
	.box {
		position: absolute;
		top: 0;
		left: 0;
		pointer-events: none;
		box-shadow:
			inset 0 0 0 2px rgb(255 255 255 / 0.85),
			inset 0 0 0 3px rgb(0 0 0 / 0.3);
	}
	.box.on {
		background: rgb(0 0 0 / 0.25);
		box-shadow:
			inset 0 0 0 3px #fff,
			inset 0 0 0 5px #111;
	}
	.box.done {
		background: rgb(0 0 0 / 0.4);
		box-shadow: none;
	}
	.tag {
		position: absolute;
		top: 8px;
		left: 8px;
		padding: 3px 7px;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: #111;
		background: #fff;
	}
	.check {
		position: absolute;
		top: 8px;
		left: 8px;
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		padding: 0;
		font-size: 15px;
		line-height: 1;
		color: #111;
		background: rgb(0 0 0 / 0.3);
		border: 2px solid #fff;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.35);
		pointer-events: auto;
		cursor: pointer;
		transition: background 120ms;
	}
	.check:hover {
		background: rgb(255 255 255 / 0.5);
	}
	.on .check {
		background: #fff;
	}
	.bar {
		position: fixed;
		left: 50%;
		bottom: 24px;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 10px 10px 10px 16px;
		background: var(--bg);
		border: 1px solid var(--line);
		box-shadow: 0 8px 30px rgb(0 0 0 / 0.18);
		pointer-events: auto;
		white-space: nowrap;
	}
	.title {
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.18em;
		text-transform: uppercase;
	}
	.hint {
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.link {
		border: 0;
		background: none;
		padding: 0;
		color: var(--muted);
		cursor: pointer;
	}
	.link:hover {
		color: var(--fg);
	}
	.primary {
		border: 1px solid var(--fg);
		background: var(--fg);
		color: var(--bg);
		padding: 7px 14px;
		cursor: pointer;
		transition: opacity 150ms;
	}
	.primary:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>
