// D-025 past mistake. Lines 364-366 of `git show 8e7562d2:app/allocator/page.tsx` and lines
// 738-739 of `git show 8e7562d2:'app/(month)/page.tsx'`, verbatim. Only the wrappers are added.
export const Search = () => (
	<RecordSearchSheet
		title="Allocate to pending record"
		placeholder="Search pending records..."
	/>
)

export const Review = () => (
	<Button>
		{data.review.pending_records} Pending Record
		{data.review.pending_records === 1 ? "" : "s"}
	</Button>
)
