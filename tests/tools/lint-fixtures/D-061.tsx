// D-061 past mistake. Line 61 of `git show 5b93e3c1^:src/components/form/rule-suggestions.tsx`,
// verbatim (`5b93e3c1` dropped its `-mt-1` hack for a shared field wrapper). The wrapper is added, and
// the source's opening `<div ...>` is closed (`/>`) so the excerpt parses on its own.
export const Suggestions = () => (
	<div className="-mt-1 flex flex-wrap gap-1.5" aria-label="Suggestions from past Records" />
)
