import { useEffect, useState } from "react"
import { NativeAmount } from "@/components/dialogs/item-preview"
import SearchSheetShell from "@/components/sheets/search-sheet-shell"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	classForCurrency,
	cn,
	formatCurrency,
	hasTime,
	parseDatetime,
	pluralize,
	round2,
} from "@/lib/utils"
import { isOverAllocated } from "@/logic/statement-enrichment"
import { filterStatements, listStatements, type StatementFilters } from "@/logic/statements"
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

	const attach = async (statement: Statement) => {
		setAttachedIds(previous =>
			previous.includes(statement.id) ? previous : [...previous, statement.id],
		)
		await handler(statement)
	}

	return (
		<SearchSheetShell<Statement, StatementFilters>
			title={title}
			description={matches =>
				target !== undefined && target !== 0 ? (
					<>
						Needs{" "}
						<span className="font-medium text-foreground tabular-nums">
							{formatCurrency(target)}
						</span>
						{matches
							? ` · ${matches} exact ${matches === 1 ? "match" : "matches"}`
							: null}
					</>
				) : null
			}
			searchLabel="Search Statements"
			placeholder={placeholder ?? "Search descriptions..."}
			empty="No Statements available to allocate."
			isOpen={isOpen}
			setIsOpen={setIsOpen}
			filters={{
				account_id: filters?.account_id ?? null,
				start_date: includeOlder ? null : (filters?.start_date ?? null),
				end_date: filters?.end_date ?? null,
				is_pending: filters?.is_pending,
				is_unallocated: filters?.is_unallocated,
			}}
			read={listStatements}
			search={(statements, query) => filterStatements(statements, { query })}
			isMatch={statement =>
				target !== undefined &&
				target !== 0 &&
				round2(statement.allocable_amount) === round2(target)
			}
			hiddenIds={[...(filters?.exclude_ids ?? []), ...attachedIds]}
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
							{pluralize(attachedIds.length, "Statement")} selected for Allocation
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
	const isOver = isOverAllocated(statement.amount, allocable)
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
						<Badge variant="pending" className="shrink-0">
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
						? date.toFormat(hasTime(date) ? "d MMM yyyy, h:mm a" : "d MMM yyyy")
						: statement.datetime}
					<NativeAmount statement={statement} />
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
				<span
					className={cn(
						"text-[0.6875rem] tabular-nums",
						isOver ? "font-medium text-foreground" : "text-muted-foreground",
					)}
				>
					{isOver
						? `${formatCurrency(Math.abs(allocable))} over`
						: partly
							? `of ${formatCurrency(statement.amount)}`
							: "Unallocated"}
				</span>
			</span>
		</button>
	)
}
