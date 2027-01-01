"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import MoneyField from "@/components/form/money-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { bankMeta } from "@/lib/banks"
import {
	type ForeignCurrency,
	type ForeignMoney,
	formatMoney,
	isForeignCurrency,
} from "@/lib/currencies"
import { themeColor } from "@/lib/palette"
import {
	classForCurrency,
	cn,
	formatCurrency,
	formatDatetime,
	parseDatetime,
	pluralize,
} from "@/lib/utils"
import {
	commitImport,
	type ImportInput,
	type ImportPreview,
	type ImportReceipt,
	type ImportRow,
	previewImport,
} from "@/logic/importer"
import { ValidationError } from "@/logic/validate"
import { pathAllocator, pathStatements } from "@/routes"

export type ImportReview = { key: number; input: ImportInput; preview: ImportPreview }

type Change = Exclude<ImportRow["kind"], "skipped">

const INITIAL_PREVIEW = 10
const BATCH = 100
const RECALCULATE_DELAY_MS = 250

const CHANGE_FILTERS: Record<Change, string> = {
	new: "New",
	confirmed: "Confirmed",
	removed: "Pending copy removed",
	reindexed: "Updated",
}
const CHANGE_BADGES: Record<Change, string | null> = {
	...CHANGE_FILTERS,
	new: null,
}
const SKIP_REASONS: Record<NonNullable<ImportRow["reason"]>, string> = {
	already_here: "Already in Finpoint",
	duplicate_in_files: "Repeated in another file",
	reverted: "Reverted",
}

const isExceptionalSkip = (row: ImportRow) =>
	row.kind === "skipped" && row.reason !== "already_here"

function exceptionalSkipLabel(rows: ImportRow[]) {
	const reasons = new Set(rows.map(row => row.reason))
	if (reasons.size === 1 && reasons.has("reverted")) return "View reverted Statements"
	if (reasons.size === 1 && reasons.has("duplicate_in_files")) return "View repeated Statements"
	return "View skipped Statements"
}

export default function ImportReviewDialog({
	review,
	isOpen,
	setIsOpen,
	onImported,
	onClearFiles,
	finalFocus,
}: {
	review: ImportReview | null
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	onImported: () => void
	onClearFiles: () => void
	finalFocus: () => HTMLElement | null
}) {
	const popup = useRef<HTMLDivElement>(null)
	const [completed, setCompleted] = useState<{ key: number; receipt: ImportReceipt } | null>(null)
	const receipt = completed && completed.key === review?.key ? completed.receipt : null
	const { locked, run } = useSubmitLock(isOpen)
	const isNoChange = !!review && !receipt && !actionLabel(review.preview)

	return (
		<Dialog
			open={isOpen}
			onOpenChange={next => {
				if (!next && locked && !receipt) return
				if (!next && isNoChange) onClearFiles()
				setIsOpen(next)
			}}
		>
			{review ? (
				<DialogContent
					ref={popup}
					initialFocus={popup}
					finalFocus={finalFocus}
					className={isNoChange ? "md:max-w-md" : "md:max-w-xl"}
				>
					{receipt ? (
						<Receipt receipt={receipt} />
					) : (
						<Review
							key={review.key}
							input={review.input}
							initialPreview={review.preview}
							locked={locked}
							run={run}
							onCompleted={receipt => {
								setCompleted({ key: review.key, receipt })
								onImported()
							}}
						/>
					)}
				</DialogContent>
			) : null}
		</Dialog>
	)
}

function Review({
	input,
	initialPreview,
	locked,
	run,
	onCompleted,
}: {
	input: ImportInput
	initialPreview: ImportPreview
	locked: boolean
	run: (operation: () => Promise<boolean>) => Promise<void>
	onCompleted: (receipt: ImportReceipt) => void
}) {
	const [preview, setPreview] = useState(initialPreview)
	const [rates, setRates] = useState(() => withCurrencies([], initialPreview.missing_rates))
	const [previewedRates, setPreviewedRates] = useState(rates)
	const [accountId, setAccountId] = useState("all")
	const [failure, setFailure] = useState<{ title: string; message: string } | null>(null)
	const alert = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (rates === previewedRates || input.bank !== "revolut") return
		let cancelled = false
		const timer = setTimeout(async () => {
			try {
				const next = await previewImport({ ...input, rates })
				if (cancelled) return
				const asked = withCurrencies(rates, next.missing_rates)
				setPreview(next)
				setRates(asked)
				setPreviewedRates(asked)
			} catch (cause) {
				if (cancelled) return
				setFailure({ title: "Unable to update the review", message: failureMessage(cause) })
			}
		}, RECALCULATE_DELAY_MS)
		return () => {
			cancelled = true
			clearTimeout(timer)
		}
	}, [input, rates, previewedRates])

	useEffect(() => {
		if (failure) alert.current?.scrollIntoView({ block: "nearest" })
	}, [failure])

	const action = actionLabel(preview)
	const exceptionalSkipped = preview.rows.filter(isExceptionalSkip)

	const handleConfirm = () =>
		run(async () => {
			setFailure(null)
			try {
				onCompleted(
					await commitImport(input.bank === "revolut" ? { ...input, rates } : input),
				)
				return true
			} catch (cause) {
				const asked =
					cause instanceof ValidationError
						? Object.keys(cause.errors)
								.map(field => field.replace("rates.", ""))
								.filter(isForeignCurrency)
						: []
				if (asked.length) setRates(prev => withCurrencies([...prev], asked))
				else setFailure({ title: "Unable to import", message: failureMessage(cause) })
				return false
			}
		})

	if (!action) {
		return (
			<>
				<ImportHeader
					title={preview.rows.length ? "Nothing to import" : "No Statements found"}
					result={preview}
				/>
				{exceptionalSkipped.length ? (
					<DialogBody>
						<div className="flex flex-col gap-4">
							<p className="text-sm text-muted-foreground">
								{nothingReason(preview)}
							</p>
							<Disclosure
								label={exceptionalSkipLabel(exceptionalSkipped)}
								rows={exceptionalSkipped}
								showAccount={preview.accounts.length > 1}
							/>
						</div>
					</DialogBody>
				) : (
					<p className="text-sm text-muted-foreground">{nothingReason(preview)}</p>
				)}
				<DialogFooter className={exceptionalSkipped.length ? undefined : "py-3"}>
					<DialogClose render={<Button type="button">Done</Button>} />
				</DialogFooter>
			</>
		)
	}

	return (
		<>
			<ImportHeader title="Review import" result={preview} />
			<DialogBody>
				<div className="flex flex-col gap-4">
					<Summary result={preview} />
					<Accounts
						result={preview}
						selectedId={accountId}
						onSelect={
							preview.accounts.length > 1
								? id => setAccountId(prev => (prev === id ? "all" : id))
								: undefined
						}
					/>
					{rates.length ? (
						<PaidRates
							rates={rates}
							errors={rates === previewedRates ? preview.rate_errors : {}}
							isMissing={preview.missing_rates.length > 0}
							disabled={locked}
							onChange={rate => {
								setFailure(null)
								setRates(
									rates.map(item =>
										item.currency === rate.currency ? rate : item,
									),
								)
							}}
						/>
					) : null}
					{failure ? (
						<Alert ref={alert} variant="destructive">
							<IconifyIcon icon="lucide:circle-alert" />
							<AlertTitle>{failure.title}</AlertTitle>
							<AlertDescription>{failure.message}</AlertDescription>
						</Alert>
					) : null}
					<Statements
						result={preview}
						accountId={accountId}
						exceptionalSkipped={exceptionalSkipped}
					/>
				</div>
			</DialogBody>
			<DialogFooter>
				<DialogClose
					render={
						<Button type="button" variant="outline" disabled={locked}>
							Cancel
						</Button>
					}
				/>
				<Button
					type="button"
					disabled={
						locked || rates !== previewedRates || preview.missing_rates.length > 0
					}
					onClick={() => void handleConfirm()}
				>
					<IconifyIcon
						icon={locked ? "lucide:loader-circle" : "lucide:import"}
						className={locked ? "animate-spin" : undefined}
						data-icon="inline-start"
					/>
					{locked ? "Importing…" : action}
				</Button>
			</DialogFooter>
		</>
	)
}

function Receipt({ receipt }: { receipt: ImportReceipt }) {
	const title = useRef<HTMLHeadingElement>(null)
	const showAccount = receipt.accounts.length > 1
	const changes = receipt.rows.filter(row => row.kind !== "skipped")
	const exceptionalSkipped = receipt.rows.filter(isExceptionalSkip)

	useEffect(() => {
		title.current?.focus({ preventScroll: true })
	}, [])

	return (
		<>
			<ImportHeader title="Import complete" titleRef={title} result={receipt} isComplete />
			<DialogBody>
				<div className="fade-in animate-in flex flex-col gap-4 duration-150 ease-out">
					<Summary result={receipt} isComplete />
					<Accounts result={receipt} isComplete />
					<div className="grid gap-2">
						{changes.length ? (
							<Disclosure
								label="View changes"
								rows={changes}
								showAccount={showAccount}
							/>
						) : null}
						{exceptionalSkipped.length ? (
							<Disclosure
								label={exceptionalSkipLabel(exceptionalSkipped)}
								rows={exceptionalSkipped}
								showAccount={showAccount}
							/>
						) : null}
					</div>
				</div>
			</DialogBody>
			<DialogFooter>
				{receipt.imported ? (
					<>
						<DialogClose
							render={
								<Button type="button" variant="outline">
									Done
								</Button>
							}
						/>
						<Button asChild>
							<Link href={pathAllocator()}>
								Allocate to Records
								<IconifyIcon icon="lucide:arrow-right" data-icon="inline-end" />
							</Link>
						</Button>
					</>
				) : (
					<>
						<Button asChild variant="outline">
							<Link href={pathStatements()}>
								View Statements
								<IconifyIcon icon="lucide:arrow-right" data-icon="inline-end" />
							</Link>
						</Button>
						<DialogClose render={<Button type="button">Done</Button>} />
					</>
				)}
			</DialogFooter>
		</>
	)
}

function ImportHeader({
	title,
	titleRef,
	result,
	isComplete,
}: {
	title: string
	titleRef?: React.Ref<HTMLHeadingElement>
	result: ImportReceipt
	isComplete?: boolean
}) {
	const bank = bankMeta(result.bank)
	const [account, ...others] = result.accounts
	const parts = [
		bank.label,
		account && !others.length && !account.is_new ? account.name : null,
		result.file_count > 1 ? pluralize(result.file_count, "file") : null,
		dateRange(result.rows),
	].filter(Boolean)

	return (
		<DialogHeader className="gap-1.5 pr-8">
			<DialogTitle
				ref={titleRef}
				tabIndex={titleRef ? -1 : undefined}
				className={cn("outline-none", isComplete && "flex items-center gap-2")}
			>
				{isComplete ? (
					<IconifyIcon
						icon="lucide:circle-check"
						aria-hidden="true"
						className="size-4 shrink-0 text-creative"
					/>
				) : null}
				{title}
			</DialogTitle>
			<DialogDescription className="text-xs">{parts.join(" · ")}</DialogDescription>
		</DialogHeader>
	)
}

function Summary({ result, isComplete = false }: { result: ImportReceipt; isComplete?: boolean }) {
	const stats = summaryStats(result, isComplete)
	if (!stats.length) return null
	const isSingle = stats.length === 1
	const cols =
		stats.length === 1
			? "grid-cols-1"
			: stats.length === 2
				? "grid-cols-2"
				: stats.length === 3
					? "grid-cols-3"
					: stats.length === 4
						? "grid-cols-2 sm:grid-cols-4"
						: "grid-cols-2 sm:grid-cols-5"

	return (
		<dl
			aria-label="Import summary"
			className={cn(
				"grid gap-px overflow-hidden rounded-xl border bg-border tabular-nums",
				cols,
			)}
		>
			{stats.map((stat, index) => (
				<div
					key={stat.label}
					className={cn(
						"bg-card px-3 py-2.5",
						isSingle
							? "flex items-center justify-between gap-3"
							: "grid content-start gap-1",
						stats.length === 5 && index === 4 && "max-sm:col-span-2",
					)}
				>
					<dt className="text-xs font-medium text-muted-foreground">{stat.label}</dt>
					<dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
						{isSingle && stat.pending ? (
							<>
								<Badge variant="pending">{stat.pending} Pending</Badge>{" "}
							</>
						) : null}
						<span
							className={cn(
								"text-lg leading-tight font-semibold tracking-tight",
								stat.muted ? "text-muted-foreground" : "text-foreground",
							)}
						>
							{stat.value}
						</span>
						{!isSingle && stat.pending ? (
							<>
								{" "}
								<Badge variant="pending">{stat.pending} Pending</Badge>
							</>
						) : null}
					</dd>
				</div>
			))}
		</dl>
	)
}

function Accounts({
	result,
	isComplete,
	selectedId,
	onSelect,
}: {
	result: ImportReceipt
	isComplete?: boolean
	selectedId?: string
	onSelect?: (id: string) => void
}) {
	const { accounts, rows } = result
	if (accounts.length === 1 && !accounts[0]?.is_new) return null
	const bank = bankMeta(result.bank)
	const heading = accounts.length === 1 ? "Account" : "Accounts"

	return (
		<section className="grid gap-2">
			<div className="flex items-center justify-between gap-2">
				<h3 className="text-xs font-medium text-muted-foreground">{heading}</h3>
				{onSelect && selectedId && selectedId !== "all" ? (
					<Button
						type="button"
						variant="ghost"
						size="xs"
						onClick={() => onSelect(selectedId)}
					>
						Show all
					</Button>
				) : null}
			</div>
			<div
				aria-label={heading}
				className={cn("grid gap-2", accounts.length > 1 && "sm:grid-cols-2")}
			>
				{accounts.map(account => {
					const changes = rows.filter(
						row => row.account_id === account.id && row.kind !== "skipped",
					)
					const added = changes.filter(row => row.kind === "new").length
					const updated = changes.length - added
					const summary =
						[
							added ? `${added} ${isComplete ? "imported" : "new"}` : null,
							updated ? `${updated} updated` : null,
						]
							.filter(Boolean)
							.join(" · ") || "No changes"
					const isSelected = selectedId === account.id
					const content = (
						<>
							<span
								aria-hidden="true"
								className="grid size-8 shrink-0 place-items-center rounded-md text-[0.625rem] font-bold text-white"
								style={{ backgroundColor: themeColor(bank.color) }}
							>
								{bank.short}
							</span>
							<span className="grid min-w-0 flex-1 gap-0.5">
								<span className="flex min-w-0 items-center gap-1.5">
									<span className="truncate text-sm font-semibold text-foreground">
										{account.name}
									</span>
									{account.is_new ? (
										<Badge variant="secondary">
											{isComplete ? "Created" : "New"}
										</Badge>
									) : null}
								</span>
								<span className="truncate text-xs text-muted-foreground tabular-nums">
									{summary}
								</span>
							</span>
						</>
					)

					return onSelect ? (
						<button
							key={account.id}
							type="button"
							aria-pressed={isSelected}
							onClick={() => onSelect(account.id)}
							className={cn(
								"flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border bg-card p-2.5 text-left transition-[background-color,border-color,box-shadow] duration-150 ease-out outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50",
								isSelected && "border-foreground ring-1 ring-foreground",
							)}
						>
							{content}
						</button>
					) : (
						<div
							key={account.id}
							className="flex min-w-0 items-center gap-2.5 rounded-xl border bg-card p-2.5"
						>
							{content}
						</div>
					)
				})}
			</div>
		</section>
	)
}

function PaidRates({
	rates,
	errors,
	isMissing,
	disabled,
	onChange,
}: {
	rates: ForeignMoney[]
	errors: Record<string, string[]>
	isMissing: boolean
	disabled: boolean
	onChange: (rate: ForeignMoney) => void
}) {
	return (
		<section
			className={cn(
				"rounded-lg border p-3",
				isMissing ? "border-warning/40 bg-warning/5" : "bg-card",
			)}
		>
			<fieldset disabled={disabled} className="grid min-w-0 gap-3">
				<legend className="mb-2 text-sm font-medium">What you paid</legend>
				{rates.map(rate => {
					const id = `rates.${rate.currency}`
					const messages = errors[id] ?? []
					const isEntered = !!rate.amount && !!rate.native_amount
					return (
						<div key={rate.currency} className="grid gap-2">
							{isEntered
								? null
								: messages.map(message => (
										<p key={message} className="text-xs text-muted-foreground">
											{message}
										</p>
									))}
							<MoneyField
								id={id}
								label={`${rate.currency} amount`}
								errors={
									isEntered ? messages.map(message => ({ message })) : undefined
								}
								value={rate}
								onChange={({ amount, native_amount = 0 }) =>
									onChange({ currency: rate.currency, amount, native_amount })
								}
							/>
						</div>
					)
				})}
			</fieldset>
		</section>
	)
}

function Statements({
	result,
	accountId,
	exceptionalSkipped,
}: {
	result: ImportReceipt
	accountId: string
	exceptionalSkipped: ImportRow[]
}) {
	const [change, setChange] = useState("all")

	const changes = result.rows.filter(row => row.kind !== "skipped")
	const kinds = Object.entries(CHANGE_FILTERS).filter(([kind]) =>
		changes.some(row => row.kind === kind),
	)
	const hasAccounts = result.accounts.length > 1
	const selectedAccount =
		accountId === "all" ? null : result.accounts.find(account => account.id === accountId)
	const rows = changes.filter(
		row =>
			(change === "all" || row.kind === change) &&
			(accountId === "all" || row.account_id === accountId),
	)

	return (
		<section className="grid gap-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 className="text-xs font-medium text-muted-foreground">
					{selectedAccount ? `Statements · ${selectedAccount.name}` : "Statements"}
				</h3>
				{kinds.length > 1 ? (
					<ListFilter
						label="Outcome"
						value={change}
						items={[["all", "All changes"], ...kinds]}
						onChange={setChange}
					/>
				) : null}
			</div>
			{rows.length ? (
				<StatementList
					key={`${change}-${accountId}`}
					label="Changes"
					rows={rows}
					initialLimit={INITIAL_PREVIEW}
					showAccount={hasAccounts && accountId === "all"}
				/>
			) : (
				<p className="py-4 text-center text-xs text-muted-foreground">
					No matching Statements.
				</p>
			)}
			{exceptionalSkipped.length ? (
				<Disclosure
					label={exceptionalSkipLabel(exceptionalSkipped)}
					rows={exceptionalSkipped}
					showAccount={hasAccounts}
				/>
			) : null}
		</section>
	)
}

function ListFilter({
	label,
	value,
	items,
	onChange,
}: {
	label: string
	value: string
	items: [value: string, label: string][]
	onChange: (value: string) => void
}) {
	return (
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger aria-label={label} className="max-w-40">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					{items.map(([value, label]) => (
						<SelectItem key={value} value={value}>
							{label}
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	)
}

function Disclosure({
	label,
	rows,
	showAccount,
}: {
	label: string
	rows: ImportRow[]
	showAccount: boolean
}) {
	const [open, setOpen] = useState(false)
	const showReason = new Set(rows.map(row => row.reason).filter(Boolean)).size > 1
	return (
		<div className="grid gap-2">
			<button
				type="button"
				aria-expanded={open}
				onClick={() => setOpen(open => !open)}
				className="flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-xs font-medium tabular-nums transition-colors duration-150 ease-out outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50"
			>
				{label} ({rows.length})
				<IconifyIcon
					icon="lucide:chevron-down"
					className={cn(
						"size-4 text-muted-foreground transition-transform duration-150 ease-out motion-reduce:transition-none",
						open && "rotate-180",
					)}
				/>
			</button>
			{open ? (
				<StatementList
					label={label}
					rows={rows}
					initialLimit={BATCH}
					showAccount={showAccount}
					showReason={showReason}
				/>
			) : null}
		</div>
	)
}

function StatementList({
	label,
	rows,
	initialLimit,
	showAccount,
	showReason = true,
}: {
	label: string
	rows: ImportRow[]
	initialLimit: number
	showAccount: boolean
	showReason?: boolean
}) {
	const [limit, setLimit] = useState(initialLimit)
	return (
		<div className="grid gap-3">
			<ul aria-label={label} className="divide-y rounded-lg border bg-card">
				{rows.slice(0, limit).map(row => (
					<StatementRow
						key={row.key}
						row={row}
						showAccount={showAccount}
						showReason={showReason}
					/>
				))}
			</ul>
			{rows.length > limit ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="justify-self-center"
					onClick={() => setLimit(limit => limit + BATCH)}
				>
					Show {pluralize(Math.min(BATCH, rows.length - limit), "more Statement")}
				</Button>
			) : null}
		</div>
	)
}

function StatementRow({
	row,
	showAccount,
	showReason,
}: {
	row: ImportRow
	showAccount: boolean
	showReason: boolean
}) {
	const isRemoved = row.kind === "removed"
	const isSkipped = row.kind === "skipped"
	const isMuted = isRemoved || isSkipped
	const outcome = row.kind === "skipped" ? null : CHANGE_BADGES[row.kind]
	const updateNote =
		row.kind === "reindexed"
			? row.is_renamed
				? "Description updated"
				: "Same-day order corrected"
			: null
	const badges =
		outcome || row.is_pending ? (
			<>
				{row.is_pending && !isRemoved ? <Badge variant="pending">Pending</Badge> : null}
				{outcome ? <Badge variant="outline">{outcome}</Badge> : null}
			</>
		) : null

	return (
		<li className="flex items-start justify-between gap-3 px-3 py-2.5">
			<div className="grid min-w-0 gap-1">
				<div className="flex min-w-0 items-start gap-2">
					<p
						className={cn(
							"line-clamp-2 min-w-0 text-sm font-medium [overflow-wrap:anywhere]",
							isMuted && "text-muted-foreground",
							isRemoved && "line-through",
						)}
						title={row.description}
					>
						{row.description || "No description"}
					</p>
					{badges ? <span className="flex gap-1.5 max-sm:hidden">{badges}</span> : null}
				</div>
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
					{badges ? (
						<span className="flex flex-wrap gap-1.5 sm:hidden">{badges}</span>
					) : null}
					<span className="tabular-nums">{formatDatetime(row.datetime)}</span>
					{showAccount ? (
						<span className="min-w-0 [overflow-wrap:anywhere]">{row.account_name}</span>
					) : null}
					{updateNote ? <span>{updateNote}</span> : null}
					{showReason && row.reason ? <span>{SKIP_REASONS[row.reason]}</span> : null}
					{row.allocation_count ? (
						<span>
							{pluralize(row.allocation_count, "Allocation")}{" "}
							{isRemoved ? "moved" : "kept"}
						</span>
					) : null}
				</div>
			</div>

			<div className="grid shrink-0 justify-items-end gap-0.5 text-right tabular-nums">
				<span
					className={cn(
						"text-sm font-medium",
						isSkipped
							? "text-muted-foreground"
							: classForCurrency(row.native_amount ?? row.amount),
					)}
				>
					{formatMoney(row)}
				</span>
				{row.currency ? (
					<span className="text-[0.6875rem] text-muted-foreground">
						{row.has_base_value ? formatCurrency(row.amount) : "-"}
					</span>
				) : null}
			</div>
		</li>
	)
}

/** `rates` with an empty one for each currency it lacks, or `rates` itself when it lacks none. */
function withCurrencies(rates: ForeignMoney[], currencies: ForeignCurrency[]) {
	const lacking = currencies.filter(currency => !rates.some(rate => rate.currency === currency))
	return lacking.length
		? [...rates, ...lacking.map(currency => ({ currency, amount: 0, native_amount: 0 }))]
		: rates
}

const failureMessage = (cause: unknown) =>
	(cause instanceof ValidationError ? Object.values(cause.errors)[0]?.[0] : undefined) ??
	"Import failed. Check your files and try again."

const pendingCopies = (count: number) => `${count} Pending ${count === 1 ? "copy" : "copies"}`

/** What confirming does, or null when there is nothing to confirm. */
function actionLabel({ imported, confirmed, removed, reindexed, rows }: ImportReceipt) {
	const hasRename = rows.some(row => row.is_renamed)
	const labels = [
		imported ? `Import ${pluralize(imported, "Statement")}` : null,
		confirmed > removed
			? `Confirm ${pluralize(confirmed - removed, "Pending Statement")}`
			: null,
		removed ? `Remove ${pendingCopies(removed)}` : null,
		reindexed
			? hasRename
				? `Update ${pluralize(reindexed, "Statement")}`
				: "Update Statement order"
			: null,
	].filter(label => label !== null)
	return labels.length > 1 ? "Confirm changes" : (labels[0] ?? null)
}

type SummaryStat = {
	label: string
	value: number
	pending?: number
	muted?: boolean
}

function summaryStats(result: ImportReceipt, isComplete: boolean): SummaryStat[] {
	const { imported, confirmed, removed, reindexed, skipped, pending_imported } = result
	return [
		imported
			? {
					label: isComplete ? "Imported" : "New",
					value: imported,
					pending: pending_imported || undefined,
				}
			: null,
		confirmed > removed
			? { label: isComplete ? "Confirmed" : "To confirm", value: confirmed - removed }
			: null,
		removed ? { label: isComplete ? "Removed" : "To remove", value: removed } : null,
		reindexed ? { label: isComplete ? "Updated" : "To update", value: reindexed } : null,
		skipped ? { label: "Skipped", value: skipped, muted: true } : null,
	].filter(stat => stat !== null)
}

function nothingReason({ rows, file_count }: ImportReceipt) {
	if (!rows.length)
		return `${file_count === 1 ? "This file contains" : "These files contain"} no Statements.`
	const count = (reason: ImportRow["reason"]) => rows.filter(row => row.reason === reason).length
	const here = count("already_here")
	const repeated = count("duplicate_in_files")
	const reverted = count("reverted")
	return [
		here
			? `${here > 1 && here === rows.length ? "All " : ""}${pluralize(here, "Statement")} ${here === 1 ? "is" : "are"} already in Finpoint.`
			: null,
		repeated
			? `${pluralize(repeated, "Statement")} ${repeated === 1 ? "is" : "are"} repeated in another file.`
			: null,
		reverted
			? `${reverted > 1 && reverted === rows.length ? "All " : ""}${pluralize(reverted, "Statement")} ${reverted === 1 ? "was" : "were"} reverted.`
			: null,
	]
		.filter(Boolean)
		.join(" ")
}

/** The days the rows span; they come newest first. */
function dateRange(rows: ImportRow[]) {
	const first = parseDatetime(rows.at(-1)?.datetime ?? "")
	const last = parseDatetime(rows[0]?.datetime ?? "")
	if (!first.isValid || !last.isValid) return null
	if (first.hasSame(last, "day")) return last.toFormat("d MMM y")
	return `${first.toFormat(first.hasSame(last, "year") ? "d MMM" : "d MMM y")} - ${last.toFormat("d MMM y")}`
}
