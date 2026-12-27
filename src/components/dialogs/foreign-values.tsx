import { useLiveQuery } from "dexie-react-hooks"
import { DateTime } from "luxon"
import { useState } from "react"
import { toast } from "sonner"
import SelectField from "@/components/form/select-field"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useRetainedWhileClosing } from "@/hooks/use-retained-while-closing"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import {
	baseCurrency,
	type ForeignMoney,
	formatCurrency,
	formatMoney,
	formatRate,
} from "@/lib/currencies"
import { pluralize } from "@/lib/utils"
import {
	keepValues,
	type RateSource,
	ratePlan,
	setRate,
	updateValues,
	type ValuePlan,
} from "@/logic/foreign-values"
import { ConflictError } from "@/logic/records"

const day = (datetime: string) => DateTime.fromSQL(datetime).toFormat("d MMM yyyy")

export const paymentLabel = (payment: { datetime: string; description: string } & ForeignMoney) =>
	`${payment.description} · ${day(payment.datetime)} · ${formatMoney(payment)}`

const saveFailure = (cause: unknown) =>
	toast.error(
		cause instanceof ConflictError
			? "These values changed while this was open. Check them again."
			: "Unable to save these values.",
	)

function ValueChanges({ plan }: { plan: ValuePlan }) {
	const changed = plan.statements.filter(({ amount, value }) => amount !== value)
	return [
		{
			title: "Statements",
			items: changed.map(statement => ({
				...statement,
				name: statement.description,
				details: (
					<>
						{day(statement.datetime)} ·{" "}
						<span className="whitespace-nowrap">{formatMoney(statement)}</span>
					</>
				),
			})),
		},
		{
			title: "Records",
			items: plan.records.map(record => ({ ...record, name: record.title, details: null })),
		},
	].map(({ title, items }) =>
		items.length ? (
			<section key={title} aria-label={title} className="grid gap-2">
				<h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
				<ul className="divide-y overflow-hidden rounded-lg border">
					{items.map(({ id, name, details, amount, value }) => (
						<li
							key={id}
							className="flex items-center justify-between gap-4 px-3 py-2 text-sm"
						>
							<span className="grid min-w-0">
								<span className="truncate font-medium">{name}</span>
								{details ? (
									<span className="text-xs text-muted-foreground tabular-nums">
										{details}
									</span>
								) : null}
							</span>
							<span className="shrink-0 tabular-nums">
								<span className="text-muted-foreground">
									{formatCurrency(amount)}
								</span>{" "}
								→ <span className="font-medium">{formatCurrency(value)}</span>
							</span>
						</li>
					))}
				</ul>
			</section>
		) : null,
	)
}

export function ReviewValuesDialog({
	accountId,
	plan: latest,
	isOpen,
	setIsOpen: onOpenChange,
}: {
	accountId: string
	plan: ValuePlan
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const { locked, run } = useSubmitLock(isOpen)
	const plan = useRetainedWhileClosing(latest, open && !locked)
	const save = (action: () => Promise<void>) =>
		run(async () => {
			try {
				await action()
				setIsOpen(false)
				return true
			} catch (cause) {
				saveFailure(cause)
				return false
			}
		})

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			<DialogContent className="md:max-w-lg">
				<DialogHeader>
					<DialogTitle>Review {baseCurrency()} values</DialogTitle>
					<DialogDescription>
						Your exchanges or earlier payments changed after these were saved.
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<div className="grid gap-4">
						<ValueChanges plan={plan} />
					</div>
				</DialogBody>
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						disabled={locked}
						onClick={() => void save(() => keepValues(plan))}
					>
						Keep current values
					</Button>
					<Button
						type="button"
						disabled={locked}
						onClick={() => void save(() => updateValues(accountId, plan))}
					>
						Update {pluralize(plan.statements.length, "Statement")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

const AUTOMATIC = "automatic"

export function ChooseRateDialog({
	statement,
	sources,
	isOpen,
	setIsOpen: onOpenChange,
	container,
}: {
	statement: { id: string; amount: number; rate_from?: string }
	sources: RateSource[]
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	container?: HTMLElement | null
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const { locked, run } = useSubmitLock(isOpen)
	const paidBack = statement.amount > 0
	const items = [
		{ value: AUTOMATIC, label: paidBack ? "No payment" : "Oldest money first" },
		...sources.map(source =>
			"lot" in source
				? {
						value: source.lot.id,
						label: `${source.lot.datetime ? day(source.lot.datetime) : "Opening balance"} · ${formatMoney(source.lot)} at ${formatRate(source.lot)}`,
					}
				: { value: source.payment.id, label: paymentLabel(source.payment) },
		),
	]
	const [picked, setPicked] = useState(
		items.find(({ value }) => value === statement.rate_from)?.value ?? AUTOMATIC,
	)
	const rateFrom = picked === AUTOMATIC ? undefined : picked
	const latest = useLiveQuery(
		async () => ({ picked, plan: await ratePlan(statement.id, rateFrom) }),
		[statement.id, picked],
	)
	const live = latest?.picked === picked ? latest.plan : undefined
	const plan = useRetainedWhileClosing(live, open && !locked)

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			<DialogContent container={container} className="md:max-w-lg">
				<DialogHeader>
					<DialogTitle>{paidBack ? "Choose payment" : "Change exchange"}</DialogTitle>
				</DialogHeader>
				<DialogBody>
					<div className="grid gap-4">
						<SelectField
							id="rate_from"
							label={paidBack ? "Paid back for" : "Money from"}
							value={picked}
							items={items}
							onChange={setPicked}
						/>
						{plan ? <ValueChanges plan={plan} /> : null}
					</div>
				</DialogBody>
				<DialogFooter>
					<Button type="button" variant="outline" onClick={() => setIsOpen(false)}>
						Cancel
					</Button>
					<Button
						type="button"
						disabled={locked || !plan}
						onClick={() =>
							void run(async () => {
								if (!plan) return false
								try {
									await setRate(statement.id, rateFrom, plan)
									setIsOpen(false)
									return true
								} catch (cause) {
									saveFailure(cause)
									return false
								}
							})
						}
					>
						Save changes
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
