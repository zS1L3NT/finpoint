// D-005 past mistake. Lines 77-99 of `git show 69f09dca^:src/components/table/filter-bar.tsx`,
// verbatim: the Clear button before "make Clear a quiet ghost button" (#55). It was an
// `outline` button, not a ghost. No commit in history ever held `variant="destructive"` here.
export function ClearFiltersButton({
	count,
	onClear,
	className,
}: {
	count: number
	onClear: () => void
	className?: string
}) {
	return (
		<Button
			type="button"
			variant="outline"
			data-filter-clear
			className={cn("w-full", FILTER_CONTROL_CLASS, className)}
			disabled={!count}
			onClick={onClear}
		>
			<IconifyIcon icon="lucide:list-filter-x" /> Clear
			{count ? <Badge variant="secondary">{count}</Badge> : null}
		</Button>
	)
}
