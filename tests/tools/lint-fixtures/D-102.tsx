// D-102 past mistake. Lines 739-740, 781-782 and 798-799 of `git show be625b4b:'app/(month)/page.tsx'`
// and lines 343 and 483 of `git show be625b4b:app/allocator/pending/page.tsx`, verbatim. Only the
// wrappers are added.
export const Review = () => (
	<>
						{data.review.pending_records} incomplete Record
						{data.review.pending_records === 1 ? "" : "s"}
						{data.review.unallocated_statements} unallocated Statement
						{data.review.unallocated_statements === 1 ? "" : "s"}
						{data.summary.unbudgeted_count} unbudgeted spending Record
						{data.summary.unbudgeted_count === 1 ? "" : "s"}
	</>
)

export const Back = () => (
	<>
										Back to pending Statements
											<EmptyTitle>Select a pending Statement</EmptyTitle>
	</>
)
