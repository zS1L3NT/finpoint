// D-100 past mistake. Lines 331-335 of `git show be625b4b:app/settings/page.tsx`, verbatim. Only the
// wrapper is added.
export const Accuracy = () => (
													<span className="text-sm font-medium tabular-nums">
														{total
															? `${Math.round((hits / total) * 100)}%`
															: "–"}
													</span>
)
