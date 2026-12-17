<!-- Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import { detectBorder, FULL, isFull, type Crop } from './image.ts';

	let {
		file,
		src,
		crop: initial,
		onapply,
		onclose
	}: {
		file: Blob;
		src: string;
		crop: Crop;
		onapply: (crop: Crop) => void;
		onclose: () => void;
	} = $props();

	// edges as fractions of the image: left, top, right, bottom
	const toBox = (c: Crop) => ({ l: c.x, t: c.y, r: c.x + c.w, b: c.y + c.h });
	// the editor starts from the photo's current crop and keeps its own copy
	let box = $state(untrack(() => toBox(initial)));
	let frame: HTMLDivElement;
	let detecting = $state(false);
	let note = $state('');

	const MIN = 0.05;
	type Mode = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
	let drag: { mode: Mode; x: number; y: number; start: typeof box } | null = null;

	function start(e: PointerEvent, mode: Mode) {
		e.preventDefault();
		e.stopPropagation();
		drag = { mode, x: e.clientX, y: e.clientY, start: { ...box } };
	}

	function move(e: PointerEvent) {
		if (!drag) return;
		const rect = frame.getBoundingClientRect();
		const dx = (e.clientX - drag.x) / rect.width;
		const dy = (e.clientY - drag.y) / rect.height;
		const s = drag.start;
		const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

		if (drag.mode === 'move') {
			const w = s.r - s.l;
			const h = s.b - s.t;
			const l = clamp(s.l + dx, 0, 1 - w);
			const t = clamp(s.t + dy, 0, 1 - h);
			box = { l, t, r: l + w, b: t + h };
			return;
		}
		const next = { ...s };
		if (drag.mode.includes('n')) next.t = clamp(s.t + dy, 0, s.b - MIN);
		if (drag.mode.includes('s')) next.b = clamp(s.b + dy, s.t + MIN, 1);
		if (drag.mode.includes('w')) next.l = clamp(s.l + dx, 0, s.r - MIN);
		if (drag.mode.includes('e')) next.r = clamp(s.r + dx, s.l + MIN, 1);
		box = next;
	}

	function set(crop: Crop) {
		box = toBox(crop);
	}

	async function auto() {
		detecting = true;
		note = '';
		try {
			const found = await detectBorder(file);
			if (isFull(found)) note = 'No border found.';
			set(found);
		} finally {
			detecting = false;
		}
	}

	function apply() {
		const crop = { x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t };
		// treat a near-full crop as no crop
		onapply(isFull(crop) ? FULL : crop);
	}

	const HANDLES: Mode[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
</script>

<svelte:window
	onpointermove={move}
	onpointerup={() => (drag = null)}
	onkeydown={(e) => {
		if (e.key === 'Escape') onclose();
		if (e.key === 'Enter') apply();
	}}
/>

<div
	class="cropper"
	role="dialog"
	aria-modal="true"
	aria-label="Crop photo"
	transition:fade={{ duration: 150 }}
>
	<div class="stage">
		<div class="frame" bind:this={frame}>
			<img {src} alt="" draggable="false" />
			<!-- dim everything outside the crop -->
			<div class="shade" style:inset="0 0 {(1 - box.t) * 100}% 0"></div>
			<div class="shade" style:inset="{box.b * 100}% 0 0 0"></div>
			<div
				class="shade"
				style:inset="{box.t * 100}% {(1 - box.l) * 100}% {(1 - box.b) * 100}% 0"
			></div>
			<div class="shade" style:inset="{box.t * 100}% 0 {(1 - box.b) * 100}% {box.r * 100}%"></div>
			<div
				class="box"
				role="presentation"
				style:left="{box.l * 100}%"
				style:top="{box.t * 100}%"
				style:width="{(box.r - box.l) * 100}%"
				style:height="{(box.b - box.t) * 100}%"
				onpointerdown={(e) => start(e, 'move')}
			>
				<span class="third v1"></span><span class="third v2"></span>
				<span class="third h1"></span><span class="third h2"></span>
				{#each HANDLES as h (h)}
					<span class="handle {h}" role="presentation" onpointerdown={(e) => start(e, h)}></span>
				{/each}
			</div>
		</div>
	</div>

	<div class="actions">
		<button class="button" onclick={auto} disabled={detecting}>
			{detecting ? 'Detecting…' : 'Auto-trim border'}
		</button>
		<button class="link" onclick={() => set(FULL)}>Reset</button>
		{#if note}<span class="muted note">{note}</span>{/if}
		<span class="spacer"></span>
		<button class="link" onclick={onclose}>Cancel</button>
		<button class="button primary" onclick={apply}>Apply</button>
	</div>
</div>

<style>
	.cropper {
		position: fixed;
		inset: 0;
		z-index: 60;
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		background: var(--bg);
	}
	.stage {
		display: grid;
		place-items: center;
		min-height: 0;
		padding: 2rem;
	}
	.frame {
		position: relative;
		line-height: 0;
		touch-action: none;
		user-select: none;
	}
	.shade {
		position: absolute;
		background: rgb(0 0 0 / 0.55);
		pointer-events: none;
	}
	img {
		display: block;
		max-width: calc(100vw - 4rem);
		max-height: calc(100vh - 9rem);
	}
	.box {
		position: absolute;
		cursor: move;
		outline: 1px solid rgb(255 255 255 / 0.9);
	}
	.third {
		position: absolute;
		background: rgb(255 255 255 / 0.35);
		pointer-events: none;
	}
	.v1,
	.v2 {
		top: 0;
		bottom: 0;
		width: 1px;
	}
	.v1 {
		left: 33.33%;
	}
	.v2 {
		left: 66.66%;
	}
	.h1,
	.h2 {
		left: 0;
		right: 0;
		height: 1px;
	}
	.h1 {
		top: 33.33%;
	}
	.h2 {
		top: 66.66%;
	}
	.handle {
		position: absolute;
		width: 14px;
		height: 14px;
		background: #fff;
		border: 1px solid rgb(0 0 0 / 0.4);
		transform: translate(-50%, -50%);
	}
	/* larger invisible hit area for touch */
	.handle::after {
		content: '';
		position: absolute;
		inset: -10px;
	}
	.nw {
		left: 0;
		top: 0;
		cursor: nwse-resize;
	}
	.n {
		left: 50%;
		top: 0;
		cursor: ns-resize;
	}
	.ne {
		left: 100%;
		top: 0;
		cursor: nesw-resize;
	}
	.e {
		left: 100%;
		top: 50%;
		cursor: ew-resize;
	}
	.se {
		left: 100%;
		top: 100%;
		cursor: nwse-resize;
	}
	.s {
		left: 50%;
		top: 100%;
		cursor: ns-resize;
	}
	.sw {
		left: 0;
		top: 100%;
		cursor: nesw-resize;
	}
	.w {
		left: 0;
		top: 50%;
		cursor: ew-resize;
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 1rem var(--pad) 1.25rem;
		border-top: 1px solid var(--line);
	}
	.spacer {
		flex: 1;
	}
	.note {
		font-size: 0.8125rem;
	}
</style>
