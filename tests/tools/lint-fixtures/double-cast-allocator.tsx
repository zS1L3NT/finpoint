// Double cast past mistake: UI laundering a logic read's type. Lines 59 and 313 of
// `git show 504ea048^:app/allocator/page.tsx` (the commit before "type logic reads, use live
// queries, remove dead code"), verbatim. Only the wrapper is added.
export function AllocatorPage() {
		useLiveQuery(() => listCategories() as unknown as Promise<CategoryWithChildren[]>, []) ?? []
	const open = () => {
						setEditingRecord(data as unknown as Record & { statements: Statement[] })
	}
}
