<script lang="ts">
	import { onMount } from 'svelte';
	import { findCandidates, type Candidate } from '../lib/images.ts';
	import type { AddResult, ToBackground } from '../lib/messages.ts';

	let { onclose }: { onclose: () => void } = $props();

	interface Box {
		candidate: Candidate;
		x: number;
		y: number;
		w: number;
		h: number;
	}

	let candidates: Candidate[] = $state.raw([]);
	let boxes: Box[] = $state.raw([]);
	let selected = $state(new Set<string>());
	/** images that are already in the collection */
	let collected = $state(new Set<string>());
	let busy = $state(false);
	let message = $state('');

	/** Re-finds images (pages load more as you scroll) and re-measures them. */
	function refresh() {
		candidates = findCandidates();
		measure();
	}

	function measure() {
		const vw = innerWidth;
		const vh = innerHeight;
		boxes = candidates.flatMap((candidate) => {
			const r = candidate.el.getBoundingClientRect();
			const visible = r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
			return visible ? [{ candidate, x: r.left, y: r.top, w: r.width, h: r.height }] : [];
		});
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
		const images = candidates
			.filter((c) => selected.has(c.url))
			.map(({ url, alt }) => ({ url, alt }));
		const request: ToBackground = { type: 'add-images', images };
		const result = (await chrome.runtime.sendMessage(request)) as AddResult;
		const toast = (window as { __lookbookToast?: (text: string) => void }).__lookbookToast;
		const text =
			`Added ${result.added} to Lookbook` +
			(result.failed ? ` · ${result.failed} couldn't be saved` : '') +
			` (${result.total} collected)`;
		toast?.(text);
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
		const schedule = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		};
		const onkey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onclose();
		};
		addEventListener('scroll', schedule, true);
		addEventListener('resize', schedule);
		addEventListener('keydown', onkey, true);
		const timer = setInterval(refresh, 1200); // carousels and lazy-loaded images
		return () => {
			removeEventListener('scroll', schedule, true);
			removeEventListener('resize', schedule);
			removeEventListener('keydown', onkey, true);
			clearInterval(timer);
			cancelAnimationFrame(frame);
		};
	});
</script>

<div class="layer">
	{#each boxes as { candidate, x, y, w, h } (candidate.url)}
		{@const on = selected.has(candidate.url)}
		{@const done = collected.has(candidate.url)}
		<button
			class="box"
			class:on
			class:done
			disabled={done}
			style:transform="translate({x}px, {y}px)"
			style:width="{w}px"
			style:height="{h}px"
			onclick={(e) => {
				e.preventDefault();
				e.stopPropagation();
				toggle(candidate.url);
			}}
			aria-pressed={on}
			aria-label={done ? 'Already collected' : candidate.alt || 'Image'}
		>
			{#if done}
				<span class="tag">Collected</span>
			{:else}
				<span class="check" aria-hidden="true">{on ? '✓' : ''}</span>
			{/if}
		</button>
	{/each}

	<div class="bar" role="toolbar" aria-label="Lookbook picker">
		<span class="title">Lookbook</span>
		<span class="hint">
			{#if message}
				{message}
			{:else if candidates.length === 0}
				No images found on this page
			{:else}
				Click images to select · {selected.size} selected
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
		padding: 0;
		border: 0;
		background: rgb(0 0 0 / 0.08);
		box-shadow:
			inset 0 0 0 2px rgb(255 255 255 / 0.9),
			inset 0 0 0 3px rgb(0 0 0 / 0.35);
		pointer-events: auto;
		cursor: pointer;
		transition: background 120ms;
	}
	.box:hover {
		background: rgb(0 0 0 / 0.18);
	}
	.box.on {
		background: rgb(0 0 0 / 0.3);
		box-shadow:
			inset 0 0 0 3px #fff,
			inset 0 0 0 5px #111;
	}
	.box.done {
		background: rgb(0 0 0 / 0.45);
		box-shadow: none;
		cursor: default;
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
		width: 22px;
		height: 22px;
		font-size: 13px;
		line-height: 1;
		color: #111;
		background: rgb(255 255 255 / 0.25);
		border: 1.5px solid #fff;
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
