import { useEffect, useState } from "react"
import { toast } from "sonner"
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
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { classForCurrency, cn, formatCurrency, formatDatetime, pluralize } from "@/lib/utils"
import { replacementReview, replacePendingStatement } from "@/logic/replacements"
import { ValidationError } from "@/logic/validate"
import type { Statement } from "@/types"

type ReplacementReview = Awaited<ReturnType<typeof replacementReview>>

export default function StatementReplacementReviewDialog({
	statement,
	pendingStatement,
	isOpen,
	setIsOpen,
	onConfirmed,
}: {
	statement: Statement | null
	pendingStatement: Statement | null
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	onConfirmed: () => void
}) {
	const [review, setReview] = useState<ReplacementReview | null>(null)
	const [error, setError] = useState<string | null>(null)
	const { locked, run } = useSubmitLock(isOpen)

	useEffect(() => {
		// While closing, keep the last review on screen; it's cleared once the exit completes.
		if (!isOpen) return
		if (!statement || !pendingStatement) {
			setReview(null)
			setError(null)
			return
		}

		let cancelled = false
		setReview(null)
		setError(null)
		replacementReview(pendingStatement.id, statement.id).then(
			result => {
				if (!cancelled) setReview(result)
			},
			(fetchError: unknown) => {
				if (cancelled) return
				if (fetchError instanceof ValidationError) {
					setError(
						Object.values(fetchError.errors)[0]?.[0] ??
							"The replacement could not be reviewed.",
					)
				} else if (fetchError instanceof Error) {
					setError(fetchError.message)
				} else {
					setError("The replacement could not be reviewed.")
				}
			},
		)

		return () => {
			cancelled = true
		}
	}, [isOpen, statement, pendingStatement])

	const handleReplace = async () => {
		if (!review?.can_replace) return

		await run(async () => {
			try {
				await replacePendingStatement(
					review.statement.id,
					review.pending_statement.id,
					review.removes_allocations,
				)
				toast.success("Pending Statement replaced.", {
					description: review.removes_allocations
						? "The imported Statement kept its own Allocations."
						: "Its Allocations now belong to the imported Statement.",
				})
				setIsOpen(false)
				onConfirmed()
				return true
			} catch (cause) {
				const message =
					cause instanceof ValidationError
						? (Object.values(cause.errors)[0]?.[0] ??
							"The Statements changed while you were reviewing them. Refresh the pair and try again.")
						: "The Statements changed while you were reviewing them. Refresh the pair and try again."
				toast.error("Pending Statement could not be replaced.", { description: message })
				setReview(null)
				setError(message)
				return false
			}
		})
	}

	return (
		<Dialog
			open={isOpen}
			onOpenChange={setIsOpen}
			onOpenChangeComplete={opened => {
				if (!opened) {
					setReview(null)
					setError(null)
				}
			}}
		>
			{review !== null || error !== null ? (
				<DialogContent className="md:max-w-xl">
					<DialogHeader className="gap-1.5 pr-8">
						<DialogTitle>Review Statement replacement</DialogTitle>
						{review ? (
							<DialogDescription className="text-xs">
								{review.pending_statement.account.name}
							</DialogDescription>
						) : null}
					</DialogHeader>

					<DialogBody>
						{error ? (
							<Alert variant="destructive">
								<IconifyIcon icon="lucide:circle-alert" />
								<AlertTitle>Review unavailable</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						) : review ? (
							<div className="flex flex-col gap-4">
								<div className="divide-y rounded-lg border">
									<StatementRow
										statement={review.pending_statement}
										outcome="Removed after replacing"
									/>
									<StatementRow
										statement={review.statement}
										outcome="Kept as is"
									/>
								</div>
								{review.can_replace ? null : (
									<Alert variant="destructive">
										<IconifyIcon icon="lucide:circle-alert" />
										<AlertTitle>This pair cannot be replaced</AlertTitle>
										<AlertDescription>
											{review.disabled_reason}
										</AlertDescription>
									</Alert>
								)}
								<div className="flex flex-wrap gap-x-4 gap-y-3 text-xs *:flex-1 *:whitespace-nowrap">
									{review.allocations.length && !review.removes_allocations ? (
										<div>
											<Amount
												label="Moving"
												amount={review.allocated_amount}
											/>
											<p className="mt-0.5 text-muted-foreground">
												{pluralize(review.allocations.length, "Allocation")}
											</p>
										</div>
									) : null}
									<div className="space-y-0.5">
										<p className="text-muted-foreground">Difference</p>
										<p className="font-semibold tabular-nums">
											{review.is_exact_amount
												? "Same amount"
												: formatCurrency(review.amount_difference)}
										</p>
										<p className="text-muted-foreground">
											{dateDifferenceLabel(review.day_difference)}
										</p>
									</div>
									<Amount
										label="Left to allocate afterward"
										amount={review.remaining_allocable_amount}
									/>
								</div>
								{review.allocations.length ? (
									<section className="space-y-3 border-t pt-3">
										<h3 className="flex gap-1.5 text-sm font-medium">
											{review.removes_allocations ? (
												<IconifyIcon
													icon="lucide:triangle-alert"
													className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400"
												/>
											) : null}
											{review.removes_allocations
												? `${pluralize(review.allocations.length, "Allocation")} removed, because the imported Statement has its own`
												: review.can_replace
													? `${pluralize(review.allocations.length, "Allocation")} ready to move`
													: "Affected Records"}
										</h3>
										{review.allocations.map(record => (
											<div key={record.id}>
												<div className="flex items-baseline justify-between gap-3 text-sm">
													<p className="min-w-0 break-words font-medium">
														{record.title}
													</p>
													<span
														className={cn(
															"shrink-0 font-medium tabular-nums",
															classForCurrency(
																record.allocation_amount,
															),
														)}
													>
														{formatCurrency(record.allocation_amount)}
													</span>
												</div>
												<div className="flex justify-between gap-3 text-xs text-muted-foreground">
													<span className="min-w-0 truncate">
														{record.category.name}
													</span>
													<span className="shrink-0 tabular-nums">
														{formatDatetime(record.datetime)}
													</span>
												</div>
											</div>
										))}
									</section>
								) : (
									<p className="border-t pt-3 text-sm text-muted-foreground">
										No Allocations to transfer.
									</p>
								)}
							</div>
						) : null}
					</DialogBody>

					<DialogFooter>
						<DialogClose
							render={
								<Button type="button" variant="outline">
									Cancel
								</Button>
							}
						/>
						<Button
							disabled={!review?.can_replace || locked}
							onClick={() => void handleReplace()}
						>
							<IconifyIcon
								icon={locked ? "lucide:loader-circle" : "lucide:replace"}
								className={locked ? "animate-spin" : undefined}
								data-icon="inline-start"
							/>
							Replace Pending Statement
						</Button>
					</DialogFooter>
				</DialogContent>
			) : null}
		</Dialog>
	)
}

function StatementRow({ statement, outcome }: { statement: Statement; outcome: string }) {
	return (
		<div className="grid gap-1 px-3 py-2.5">
			<div className="flex items-baseline justify-between gap-3">
				<p className="min-w-0 break-words text-sm font-medium">{statement.description}</p>
				<span
					className={cn(
						"shrink-0 font-semibold tabular-nums",
						classForCurrency(statement.amount),
					)}
				>
					{formatCurrency(statement.amount)}
				</span>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
				<span className="flex items-center gap-2 tabular-nums">
					<Badge variant="secondary">
						{statement.is_pending ? "Pending" : "Imported"}
					</Badge>
					<span>{formatDatetime(statement.datetime)}</span>
				</span>
				<span>{outcome}</span>
			</div>
		</div>
	)
}

function Amount({ label, amount }: { label: string; amount: number }) {
	return (
		<div className="flex flex-col gap-0.5">
			<span className="text-muted-foreground">{label}</span>
			<span className={cn("font-semibold tabular-nums", classForCurrency(amount))}>
				{formatCurrency(amount)}
			</span>
		</div>
	)
}

export function dateDifferenceLabel(days: number) {
	if (days === 0) return "Same day"
	return `${pluralize(Math.abs(days), "day")} ${days < 0 ? "earlier" : "later"}`
}
