<!-- Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		checked = $bindable(false),
		disabled = false,
		children
	}: { checked?: boolean; disabled?: boolean; children: Snippet } = $props();
</script>

<label class="toggle" class:disabled>
	<input type="checkbox" role="switch" bind:checked {disabled} />
	<span class="track" aria-hidden="true"><span class="knob"></span></span>
	<span>{@render children()}</span>
</label>

<style>
	.toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.75rem;
		cursor: pointer;
		font-size: 0.875rem;
	}
	.toggle input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.track {
		position: relative;
		width: 2.25rem;
		height: 1.25rem;
		border: 1px solid var(--fg);
		transition: background 150ms;
	}
	.knob {
		position: absolute;
		top: 2px;
		left: 2px;
		width: calc(1.25rem - 6px);
		height: calc(1.25rem - 6px);
		background: var(--fg);
		transition:
			transform 200ms var(--ease),
			background 150ms;
	}
	.toggle input:checked + .track {
		background: var(--fg);
	}
	.toggle input:checked + .track .knob {
		background: var(--bg);
		transform: translateX(1rem);
	}
	.toggle input:focus-visible + .track {
		outline: 2px solid var(--fg);
		outline-offset: 2px;
	}
	.disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
