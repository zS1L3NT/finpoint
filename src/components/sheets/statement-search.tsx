import { useEffect, useState } from "react"
import SearchSheetShell from "@/components/sheets/search-sheet-shell"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { classForCurrency, cn, formatCurrency, parseDatetime, pluralize, round2 } from "@/lib/utils"
import { listStatements, type StatementFilters } from "@/logic/statements"
import type { Statement } from "@/types"

export default function StatementSearchSheet({
	title,
	placeholder,
	filters,
	target,
	isOpen,
	setIsOpen,
	handler,
	trigger,
}: {
	title: string
	placeholder?: string
	filters?: StatementFilters
	/** Amount the record still needs; statements whose allocable amount equals it are surfaced first. */
	target?: number
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	handler: (statement: Statement) => Promise<void>
	trigger?: React.ReactNode
}) {
	const [includeOlder, setIncludeOlder] = useState(false)
	const [attachedIds, setAttachedIds] = useState<string[]>([])
	useEffect(() => {
		if (!isOpen) {
			setIncludeOlder(false)
			setAttachedIds([])
		}
	}, [isOpen])
	const accountId = filters?.account_id ?? null
	const excludeIds = filters?.exclude_ids
	// A list is new on every render; its ids key the cache and the query.
	const excludeKey = excludeIds?.join(",") ?? ""
	const startDate = includeOlder ? null : (filters?.start_date ?? null)
	const endDate = filters?.end_date ?? null
	const isAllocable = filters?.is_allocable
	const isPending = filters?.is_pending
	const isUnallocated = filters?.is_unallocated

	const attach = async (statement: Statement) => {
		setAttachedIds(previous =>
			previous.includes(statement.id) ? previous : [...previous, statement.id],
		)
		await handler(statement)
	}

	return (
		<SearchSheetShell
			title={title}
			description={matches =>
				target !== undefined && target !== 0 ? (
					<>
						This Record still needs{" "}
						<span className="font-medium text-foreground tabular-nums">
							{formatCurrency(target)}
						</span>
						{matches
							? ` · ${pluralize(matches, "Statement")} with exactly this amount remaining`
							: ". Select the statements to allocate to this record."}
					</>
				) : (
					"Select the statements to allocate to this record."
				)
			}
			searchLabel="Search statements"
			placeholder={placeholder ?? "Search descriptions..."}
			empty="No allocable Statements."
			isOpen={isOpen}
			setIsOpen={setIsOpen}
			read={query =>
				listStatements({
					query,
					account_id: accountId,
					exclude_ids: excludeIds,
					start_date: startDate,
					end_date: endDate,
					is_allocable: isAllocable,
					is_pending: isPending,
					is_unallocated: isUnallocated,
				})
			}
			filterKey={`${includeOlder}|${accountId ?? ""}|${excludeKey}|${startDate ?? ""}|${endDate ?? ""}|${isAllocable ?? ""}|${isPending ?? ""}|${isUnallocated ?? ""}`}
			isMatch={statement =>
				target !== undefined &&
				target !== 0 &&
				round2(statement.allocable_amount) === round2(target)
			}
			hiddenIds={attachedIds}
			widen={
				filters?.start_date
					? {
							icon: "lucide:history",
							label: "Include older",
							short: "Older",
							empty: "Search older Statements too",
							pressed: includeOlder,
							onToggle: () => setIncludeOlder(value => !value),
						}
					: undefined
			}
			renderRow={(statement, match) => (
				<StatementOption
					statement={statement}
					match={match}
					onSelect={() => void attach(statement)}
				/>
			)}
			footer={
				attachedIds.length ? (
					<div className="flex items-center justify-between gap-3 border-t px-4 py-3 text-sm md:px-6">
						<span className="text-muted-foreground">
							{pluralize(attachedIds.length, "Statement")} selected for allocation
						</span>
						<Button onClick={() => setIsOpen(false)}>Done</Button>
					</div>
				) : null
			}
			trigger={trigger}
		/>
	)
}

function StatementOption({
	statement,
	match,
	onSelect,
}: {
	statement: Statement
	match: boolean
	onSelect: () => void
}) {
	const allocable = round2(statement.allocable_amount)
	const partly = allocable !== round2(statement.amount)
	const date = parseDatetime(statement.datetime)
	return (
		<button
			type="button"
			onClick={onSelect}
			className={cn(
				"grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-muted active:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none",
				match && "bg-emerald-500/5 ring-1 ring-emerald-500/30 ring-inset",
			)}
		>
			<span className="min-w-0">
				<span className="flex items-center gap-1.5">
					<span
						className="min-w-0 truncate text-sm font-medium"
						title={statement.description}
					>
						{statement.description || "No description"}
					</span>
					{statement.is_pending ? (
						<Badge variant="warning" className="shrink-0">
							Pending
						</Badge>
					) : null}
					{match ? (
						<Badge className="shrink-0 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
							Exact match
						</Badge>
					) : null}
				</span>
				<span className="block truncate text-xs text-muted-foreground">
					{statement.account.name} ·{" "}
					{date.isValid
						? date.toFormat(
								date.toFormat("h:mm a") === "12:00 AM"
									? "d MMM yyyy"
									: "d MMM yyyy, h:mm a",
							)
						: statement.datetime}
				</span>
			</span>
			<span className="grid justify-items-end gap-0.5">
				<span
					className={cn(
						"text-sm font-semibold tabular-nums",
						classForCurrency(allocable),
					)}
				>
					{formatCurrency(allocable)}
				</span>
				<span className="text-[0.6875rem] text-muted-foreground tabular-nums">
					{partly ? `of ${formatCurrency(statement.amount)}` : "Unallocated"}
				</span>
			</span>
		</button>
	)
}
