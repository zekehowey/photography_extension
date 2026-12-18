<!-- Copied from the Lookbook (zekehowey/photography, src/lib). Keep the two in sync. -->
<script lang="ts">
	/**
	 * Edits the tags of several photos at once. Tags every photo has show as
	 * normal chips; tags only some have show outlined with a count, and can be
	 * given to all of them or taken off all of them. Anything added goes on
	 * every photo being edited.
	 */
	import { slugify, type Tag, type TagInput } from './tags.ts';
	import TagEditor from './TagEditor.svelte';

	let {
		photos,
		suggestions = []
	}: {
		/** the photos being edited; their `tags` are changed in place */
		photos: { tags: TagInput[] }[];
		suggestions?: Tag[];
	} = $props();

	const key = (t: TagInput) => `${t.category}:${slugify(t.name)}`;

	let summary = $derived.by(() => {
		const counts = new Map<string, { tag: TagInput; count: number }>();
		for (const photo of photos) {
			for (const tag of photo.tags) {
				const entry = counts.get(key(tag)) ?? { tag, count: 0 };
				entry.count++;
				counts.set(key(tag), entry);
			}
		}
		const shared: TagInput[] = [];
		const partial: (TagInput & { count: number })[] = [];
		for (const { tag, count } of counts.values()) {
			if (count === photos.length) shared.push(tag);
			else partial.push({ ...tag, count });
		}
		return { shared, partial };
	});

	function addToAll(tag: TagInput) {
		const k = key(tag);
		for (const photo of photos) {
			if (!photo.tags.some((t) => key(t) === k)) {
				photo.tags = [...photo.tags, { category: tag.category, name: tag.name }];
			}
		}
	}

	function removeFromAll(tag: TagInput) {
		const k = key(tag);
		for (const photo of photos) photo.tags = photo.tags.filter((t) => key(t) !== k);
	}

	/** The editor changed the shared tags: apply the difference to every photo. */
	function setShared(next: TagInput[]) {
		const before = new Set(summary.shared.map(key));
		const after = new Set(next.map(key));
		for (const tag of next) if (!before.has(key(tag))) addToAll(tag);
		for (const tag of summary.shared) if (!after.has(key(tag))) removeFromAll(tag);
	}
</script>

<TagEditor
	bind:tags={() => summary.shared, setShared}
	partial={summary.partial}
	total={photos.length}
	onfill={addToAll}
	onremovepartial={removeFromAll}
	{suggestions}
/>
