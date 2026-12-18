<!-- Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync. -->
<script lang="ts">
	import {
		CATEGORIES,
		formatTagName,
		slugify,
		type Category,
		type Tag,
		type TagInput
	} from './tags.ts';

	/** A tag only some of the photos being edited have (see PhotoTagEditor). */
	interface PartialTag extends TagInput {
		count: number;
	}

	let {
		tags = $bindable([]),
		suggestions = [],
		partial = [],
		total = 0,
		onfill,
		onremovepartial
	}: {
		tags: TagInput[];
		suggestions?: Tag[];
		/** tags on some but not all of the photos; shown outlined, with a count */
		partial?: PartialTag[];
		/** how many photos are being edited, for the counts */
		total?: number;
		/** give a partial tag to every photo being edited */
		onfill?: (tag: TagInput) => void;
		/** take a partial tag off every photo being edited */
		onremovepartial?: (tag: TagInput) => void;
	} = $props();

	let drafts: Record<string, string> = $state({});
	const uid = $props.id();

	// Autocomplete state: only one category's dropdown is open at a time.
	let openCategory: Category | null = $state(null);
	let highlight = $state(0);
	let dropUp = $state(false);

	interface Option {
		kind: 'existing' | 'similar' | 'new';
		name: string;
	}

	/**
	 * Existing tags first (prefix matches, then anywhere in the name), then the
	 * option to add what was typed, then tags that merely share a word with it,
	 * so "analog/film" still shows that "analog" exists.
	 */
	function optionsFor(category: Category): Option[] {
		const query = (drafts[category] ?? '').trim();
		const q = slugify(query);
		const taken = new Set(tags.filter((t) => t.category === category).map((t) => slugify(t.name)));
		const pool = suggestions.filter((s) => s.category === category && !taken.has(s.slug));

		if (!q) return pool.map((s) => ({ kind: 'existing', name: s.name }));

		const words = q.split('-').filter((w) => w.length >= 3);
		const strong: { s: Tag; rank: number }[] = [];
		const similar: Tag[] = [];
		for (const s of pool) {
			if (s.slug.startsWith(q)) strong.push({ s, rank: 0 });
			else if (s.slug.includes(q)) strong.push({ s, rank: 1 });
			else if (words.some((w) => s.slug.split('-').includes(w))) similar.push(s);
		}
		strong.sort((a, b) => a.rank - b.rank || a.s.name.localeCompare(b.s.name));

		const exists = taken.has(q) || pool.some((s) => s.slug === q);
		return [
			...strong.map(({ s }) => ({ kind: 'existing' as const, name: s.name })),
			...(exists ? [] : [{ kind: 'new' as const, name: query }]),
			...similar.map((s) => ({ kind: 'similar' as const, name: s.name }))
		];
	}

	function addName(category: Category, raw: string) {
		const name = raw.trim().replace(/\s+/g, ' ');
		const slug = slugify(name);
		if (!slug) return;
		if (tags.some((t) => t.category === category && slugify(t.name) === slug)) return;
		// Reuse the existing spelling if this tag is already in the library.
		const known = suggestions.find((s) => s.category === category && s.slug === slug);
		tags = [...tags, { category, name: known?.name ?? formatTagName(category, name) }];
	}

	/** Adds whatever is typed (comma-separated). Used when leaving the field. */
	function commitDraft(category: Category) {
		for (const part of (drafts[category] ?? '').split(',')) addName(category, part);
		drafts[category] = '';
	}

	function choose(category: Category, option: Option) {
		addName(category, option.name);
		drafts[category] = '';
		highlight = 0;
		// close the list once a tag is added, so it doesn't cover what's below;
		// typing (or ↓) opens it again
		openCategory = null;
	}

	function remove(tag: TagInput) {
		const slug = slugify(tag.name);
		tags = tags.filter((t) => t.category !== tag.category || slugify(t.name) !== slug);
	}

	function open(category: Category, input: HTMLInputElement) {
		openCategory = category;
		highlight = 0;
		// open upwards when there isn't room below (e.g. in the photo viewer)
		dropUp = window.innerHeight - input.getBoundingClientRect().bottom < 260;
	}

	function onkeydown(e: KeyboardEvent, category: Category) {
		const options = optionsFor(category);
		const isOpen = openCategory === category && options.length > 0;

		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			if (openCategory !== category) open(category, e.currentTarget as HTMLInputElement);
			else if (options.length) {
				const step = e.key === 'ArrowDown' ? 1 : -1;
				highlight = (highlight + step + options.length) % options.length;
			}
		} else if (e.key === 'Enter' || e.key === ',') {
			e.preventDefault();
			if (isOpen && options[highlight]) choose(category, options[highlight]);
			else {
				commitDraft(category);
				openCategory = null;
			}
		} else if (e.key === 'Escape' && isOpen) {
			e.stopPropagation(); // don't also close the photo viewer
			openCategory = null;
		} else if (e.key === 'Backspace' && !drafts[category]) {
			const last = tags.findLast((t) => t.category === category);
			if (last) remove(last);
		}
	}
</script>

<div class="editor">
	{#each CATEGORIES as category (category.id)}
		{@const own = tags.filter((t) => t.category === category.id)}
		{@const options = openCategory === category.id ? optionsFor(category.id) : []}
		{@const listId = `${uid}-${category.id}-list`}
		<div class="row">
			<label class="label" for="{uid}-{category.id}">{category.label}</label>
			<div class="field">
				{#each own as tag (tag.name)}
					<span class="chip">
						{tag.name}
						<button type="button" onclick={() => remove(tag)} aria-label="Remove {tag.name}">
							×
						</button>
					</span>
				{/each}
				{#each partial.filter((t) => t.category === category.id) as tag (tag.name)}
					<span class="chip partial">
						<button
							type="button"
							class="fill"
							onclick={() => onfill?.(tag)}
							title="On {tag.count} of {total} photos. Click to add it to all {total}."
						>
							{tag.name}<span class="count">{tag.count}/{total}</span>
						</button>
						<button
							type="button"
							onclick={() => onremovepartial?.(tag)}
							aria-label="Remove {tag.name} from all {total}"
						>
							×
						</button>
					</span>
				{/each}
				<div class="combo">
					<input
						id="{uid}-{category.id}"
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={options.length > 0}
						aria-controls={listId}
						aria-activedescendant={options.length ? `${listId}-${highlight}` : undefined}
						placeholder={own.length ? '' : category.placeholder}
						bind:value={drafts[category.id]}
						onfocus={(e) => open(category.id, e.currentTarget)}
						oninput={() => {
							openCategory = category.id;
							highlight = 0;
						}}
						onkeydown={(e) => onkeydown(e, category.id)}
						onblur={() => {
							openCategory = null;
							commitDraft(category.id);
						}}
						autocomplete="off"
					/>
					{#if options.length}
						<ul class="menu" class:up={dropUp} role="listbox" id={listId}>
							{#each options as option, i (option.kind + option.name)}
								<li
									id="{listId}-{i}"
									role="option"
									aria-selected={i === highlight}
									class:on={i === highlight}
									onmousedown={(e) => {
										e.preventDefault(); // keep focus in the input
										choose(category.id, option);
									}}
									onmouseenter={() => (highlight = i)}
								>
									{#if option.kind === 'new'}
										<span class="muted">Add</span> “{formatTagName(category.id, option.name)}”
									{:else}
										{option.name}
										{#if option.kind === 'similar'}<span class="hint">existing</span>{/if}
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>
		</div>
	{/each}
</div>

<style>
	.editor {
		display: grid;
		gap: 0;
		border-top: 1px solid var(--line);
	}
	.row {
		display: grid;
		grid-template-columns: 7.5rem 1fr;
		align-items: center;
		min-height: 2.75rem;
		border-bottom: 1px solid var(--line);
	}
	.field {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.375rem;
		padding: 0.375rem 0;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.2rem 0.25rem 0.2rem 0.5rem;
		background: var(--fg);
		color: var(--bg);
		font-size: 0.8125rem;
	}
	.chip button {
		border: 0;
		background: none;
		color: inherit;
		cursor: pointer;
		padding: 0 0.25rem;
		font-size: 1rem;
		line-height: 1;
	}
	/* on some of the photos being edited, not all */
	.chip.partial {
		background: transparent;
		color: var(--fg);
		box-shadow: inset 0 0 0 1px var(--muted);
		border: 0;
	}
	.chip.partial .fill {
		display: inline-flex;
		align-items: baseline;
		gap: 0.35rem;
		padding: 0;
		font-size: inherit;
	}
	.chip.partial .fill:hover {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.chip .count {
		font-size: 0.6875rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.combo {
		position: relative;
		flex: 1;
		min-width: 8rem;
	}
	input {
		width: 100%;
		border: 0;
		padding: 0.35rem 0;
		background: transparent;
	}
	input:focus {
		outline: none;
	}
	.menu {
		position: absolute;
		top: 100%;
		left: 0;
		z-index: 30;
		min-width: max(100%, 14rem);
		max-height: 15rem;
		overflow-y: auto;
		margin: 0.25rem 0 0;
		padding: 0.25rem 0;
		list-style: none;
		background: var(--bg);
		border: 1px solid var(--line);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
	}
	.menu.up {
		top: auto;
		bottom: 100%;
		margin: 0 0 0.25rem;
	}
	li {
		display: flex;
		align-items: baseline;
		gap: 0.4rem;
		padding: 0.35rem 0.625rem;
		font-size: 0.875rem;
		cursor: pointer;
		white-space: nowrap;
	}
	li.on {
		background: var(--hover);
	}
	.hint {
		margin-left: auto;
		padding-left: 1rem;
		font-size: 0.6875rem;
		color: var(--muted);
	}
	input::placeholder {
		color: var(--muted);
		opacity: 0.6;
	}
	@media (max-width: 520px) {
		.row {
			grid-template-columns: 1fr;
			padding-top: 0.5rem;
		}
	}
</style>
