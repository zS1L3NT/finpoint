import { useLiveQuery } from "dexie-react-hooks"
import Link from "next/link"
import { useState } from "react"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { cn, formatCurrency, formatDatetime, pluralize } from "@/lib/utils"
import {
	allocationOutcome,
	duplicateReview,
	type FixDuplicatesInput,
	fixDuplicates,
} from "@/logic/duplicates"
import { pathRecord } from "@/routes"

export default function DuplicateReviewDialog({
	input,
	isOpen,
	setIsOpen,
	onFixed,
}: {
	input: FixDuplicatesInput | null
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	onFixed: () => void
}) {
	const inputIds = input ? [input.keep_id, ...input.delete_ids] : null
	const review = useLiveQuery(
		() => (inputIds ? duplicateReview(inputIds) : Promise.resolve(null)),
		[JSON.stringify(inputIds)],
	)
	const [source, setSource] = useState("")
	const { locked, run } = useSubmitLock(isOpen)
	const [error, setError] = useState("")
	const [snapshot, setSnapshot] = useState<{
		input: FixDuplicatesInput
		review: Awaited<ReturnType<typeof duplicateReview>>
	} | null>(null)

	// Mount the popup only once the review for the CURRENT input resolves;
	// a cold read arriving after an empty shell would shift the footer.
	const reviewReady =
		!!input &&
		!!review &&
		review.statements.length === inputIds?.length &&
		!!inputIds?.every(id => review.statements.some(s => s.id === id))
	// The page clears input synchronously on close; keep the last ready pair
	// so the popup and backdrop stay mounted for the exit fade. Reopening
	// with a new input stays empty until its own review resolves (no stale).
	if (isOpen && reviewReady && input && review) {
		if (snapshot?.input !== input || snapshot?.review !== review) setSnapshot({ input, review })
	}
	const displayInput = isOpen ? input : (snapshot?.input ?? null)
	const displayReview = isOpen ? review : (snapshot?.review ?? null)
	const showContent = isOpen ? reviewReady : snapshot !== null

	const {
		keptAllocated,
		sources,
		mustChoose,
		source: effectiveSource,
	} = allocationOutcome(
		displayInput?.keep_id ?? "",
		displayReview?.allocations ?? [],
		source || undefined,
	)
	const kept = displayReview?.statements.find(s => s.id === displayInput?.keep_id)
	const deleted = displayReview?.statements.filter(s => s.id !== displayInput?.keep_id) ?? []
	const countFor = (id: string) =>
		displayReview?.allocations.filter(a => a.statement_id === id).length ?? 0
	const descriptionFor = (id: string) =>
		displayReview?.statements.find(s => s.id === id)?.description

	const handleConfirm = async () => {
		if (!input || (mustChoose && !source)) return

		await run(async () => {
			setError("")
			try {
				await fixDuplicates({ ...input, allocation_source_id: effectiveSource })
				setIsOpen(false)
				onFixed()
				return true
			} catch (cause) {
				setError(cause instanceof Error ? cause.message : "Unable to fix duplicates.")
				return false
			}
		})
	}

	return (
		<Dialog
			open={isOpen}
			onOpenChange={next => {
				if (!next && locked) return
				setIsOpen(next)
			}}
			onOpenChangeComplete={opened => {
				if (!opened) {
					setSource("")
					setError("")
					setSnapshot(null)
				}
			}}
		>
			{showContent ? (
				<DialogContent className="md:max-w-xl">
					<DialogHeader className="gap-1.5 pr-8">
						<DialogTitle>Delete duplicate Statements</DialogTitle>
						<DialogDescription className="text-xs">
							Re-importing an old export can recreate deleted Statements. Records stay
							intact.
						</DialogDescription>
					</DialogHeader>

					<DialogBody>
						{displayReview ? (
							<div className="flex flex-col gap-4">
								<div className="divide-y rounded-lg border">
									{kept ? (
										<ReviewStatementRow
											description={kept.description}
											datetime={kept.datetime}
											allocationCount={countFor(kept.id)}
											outcome="Kept"
										/>
									) : null}
									{deleted.map(s => (
										<ReviewStatementRow
											key={s.id}
											description={s.description}
											datetime={s.datetime}
											allocationCount={countFor(s.id)}
											outcome="Deleted"
											muted
										/>
									))}
								</div>

								<p className="text-xs text-muted-foreground">
									{keptAllocated
										? "Keep the kept Statement’s Allocations. Remove every deleted Statement’s Allocations."
										: sources.length === 0
											? "No Allocations to move or remove."
											: sources.length === 1
												? "Move the duplicate’s Allocations to the kept Statement."
												: "Choose one Statement’s Allocations to move. All other deleted Statements’ Allocations will be removed."}
								</p>

								{mustChoose ? (
									<fieldset className="flex flex-col gap-2">
										<legend className="text-sm font-medium">
											Allocation source
										</legend>
										<div className="divide-y overflow-hidden rounded-lg border">
											{sources.map(id => {
												const statement = displayReview.statements.find(
													s => s.id === id,
												)
												const isSelected = source === id
												return (
													<button
														key={id}
														type="button"
														aria-pressed={isSelected}
														onClick={() => setSource(id)}
														className={cn(
															"relative flex w-full cursor-pointer flex-col gap-1 px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
															isSelected &&
																"bg-muted/70 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary",
														)}
													>
														<p className="break-words text-sm font-medium text-foreground">
															{statement?.description ?? ""}
														</p>
														<div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
															{statement?.datetime ? (
																<span className="tabular-nums">
																	{formatDatetime(
																		statement.datetime,
																	)}
																</span>
															) : null}
															<span>
																{pluralize(
																	countFor(id),
																	"Allocation",
																)}
															</span>
														</div>
													</button>
												)
											})}
										</div>
									</fieldset>
								) : null}

								{displayReview.records.length ? (
									<section className="space-y-3">
										<h3 className="text-sm font-medium">Affected Records</h3>
										{displayReview.records.map(record => (
											<div
												key={record.id}
												className="flex items-baseline justify-between gap-3 text-sm"
											>
												<Link
													href={pathRecord(record.id)}
													className="min-w-0 break-words font-medium underline-offset-4 hover:underline"
												>
													{record.title}
												</Link>
												<div className="flex shrink-0 flex-col items-end gap-0.5">
													{displayReview.allocations
														.filter(a => a.record_id === record.id)
														.map(a => (
															<div
																key={a.statement_id}
																title={descriptionFor(
																	a.statement_id,
																)}
																className="flex items-baseline gap-2"
															>
																<span className="text-xs text-muted-foreground">
																	{a.statement_id !==
																	effectiveSource
																		? "Removed"
																		: a.statement_id ===
																				displayInput?.keep_id
																			? "Stays"
																			: "Moves"}
																</span>
																<span className="font-medium tabular-nums">
																	{formatCurrency(a.amount)}
																</span>
															</div>
														))}
												</div>
											</div>
										))}
									</section>
								) : null}

								{error ? (
									<Alert variant="destructive">
										<IconifyIcon icon="lucide:circle-alert" />
										<AlertTitle>Unable to delete</AlertTitle>
										<AlertDescription>{error}</AlertDescription>
									</Alert>
								) : null}
							</div>
						) : null}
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
							variant="destructive"
							disabled={!displayReview || locked || (mustChoose && !source)}
							onClick={() => void handleConfirm()}
						>
							<IconifyIcon
								icon={locked ? "lucide:loader-circle" : "lucide:trash-2"}
								className={locked ? "animate-spin" : undefined}
								data-icon="inline-start"
							/>
							Delete {pluralize(displayInput?.delete_ids.length ?? 0, "Statement")}
						</Button>
					</DialogFooter>
				</DialogContent>
			) : null}
		</Dialog>
	)
}

function ReviewStatementRow({
	description,
	datetime,
	allocationCount,
	outcome,
	muted = false,
}: {
	description: string
	datetime?: string
	allocationCount: number
	outcome: string
	muted?: boolean
}) {
	return (
		<div className="grid gap-1 px-3 py-2.5">
			<p
				className={cn(
					"line-clamp-2 min-w-0 text-sm font-medium [overflow-wrap:anywhere]",
					muted && "text-muted-foreground line-through",
				)}
				title={description}
			>
				{description}
			</p>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
				<span className="flex flex-wrap items-center gap-x-3">
					{datetime ? (
						<span className="tabular-nums">{formatDatetime(datetime)}</span>
					) : null}
					{allocationCount ? (
						<span>{pluralize(allocationCount, "Allocation")}</span>
					) : null}
				</span>
				<span className={cn(!muted && "font-medium text-foreground")}>{outcome}</span>
			</div>
		</div>
	)
}
