import { useStore } from "@tanstack/react-form"
import { AnimatePresence, motion } from "framer-motion"
import { useState } from "react"
import ExpectedPaymentDialog, {
	type ExpectedPaymentEntry,
} from "@/components/dialogs/expected-payment"
import { PreviewSection } from "@/components/dialogs/item-preview"
import {
	expectedPaymentId,
	missingAmounts,
	type RecordFormValues,
	withFieldGroup,
} from "@/components/dialogs/record-form-fields"
import DueDate from "@/components/due-date"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import type { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { type ForeignCurrency, formatMoney } from "@/lib/currencies"
import { COLLAPSE_MOTION } from "@/lib/motion"
import { classForCurrency, cn, formatCurrency } from "@/lib/utils"
import { amountWith, baseAtRate, pricePayments, unexplained } from "@/logic/expected-entry"
import { sumMoney } from "@/logic/record-currency"
import { newId } from "@/logic/shared"
import type { ExpectedPayment } from "@/types"

const ROW_MOTION = {
	...COLLAPSE_MOTION,
	initial: { ...COLLAPSE_MOTION.initial, marginTop: 0 },
	exit: { ...COLLAPSE_MOTION.exit, marginTop: 0 },
}

const ERROR_FIELDS = ["person", "amount", "native_amount", "due_date"]

/** The form's Expected Payments, each opening its own dialog. */
export const RecordExpectedPayments = withFieldGroup<
	RecordFormValues,
	unknown,
	{
		suggestions: string[]
		api: Pick<ReturnType<typeof useApiFormErrors>, "getApiFieldErrors" | "clearApiError">
		/** Saving allocates whatever the payments leave, so nothing is unexplained. */
		manual?: boolean
		/** The Amount is kept at the total of the Allocations and payments. */
		follows?: boolean
		container?: HTMLElement | null
	}
>({
	render: ({ group, suggestions, api, manual, follows, container }) => {
		const people = useStore(group.store, state => state.values.people)
		const amount = useStore(group.store, state => state.values.amount)
		const currency = useStore(group.store, state => state.values.currency)
		const native_amount = useStore(group.store, state => state.values.native_amount)
		const statements = useStore(group.store, state => state.values.statements)
		const expected_payments = useStore(group.store, state => state.values.expected_payments)
		const [entry, setEntry] = useState<ExpectedPaymentEntry | null>(null)

		const record = { amount, ...(currency && { currency, native_amount }) }
		const payments = pricePayments(
			{ amount, currency, native_amount, statements, expected_payments },
			follows,
		)
		const typed = (money: { amount: number; native_amount?: number }) =>
			currency ? (money.native_amount ?? 0) : money.amount
		const covered = statements.length
			? sumMoney([...statements, ...payments], currency)
			: record
		const missing = missingAmounts([...statements, ...payments], currency).length > 0
		const newPeople = people.filter(
			person => !payments.some(payment => payment.person === person),
		)

		const change = (next: ExpectedPayment[]) => {
			group.setFieldValue("expected_payments", next)
			payments.forEach((_, i) => {
				for (const field of ERROR_FIELDS)
					api.clearApiError(`expected_payments[${i}].${field}`)
			})
		}
		const add = () => {
			const gap = manual || missing ? 0 : typed(unexplained(record, statements, payments))
			setEntry({
				kind: "payment",
				isNew: true,
				// Money paid out comes back, and money received goes out, until the Amount says more.
				owed: gap ? gap > 0 : typed(covered) <= 0,
				payment: {
					id: newId(),
					person: newPeople.length === 1 ? (newPeople[0] ?? "") : "",
					amount: currency ? 0 : gap,
					...(currency && { native_amount: gap }),
				},
			})
		}
		const split = (total: number, added: ExpectedPayment[]) => {
			const whole = currency
				? { currency, native_amount: total, amount: baseAtRate(total, covered, statements) }
				: { amount: total }
			const own = amountWith(whole, added, statements)
			change([...expected_payments, ...added])
			group.setFieldValue("amount", own.amount)
			group.setFieldValue("native_amount", own.native_amount ?? 0)
			api.clearApiError("amount")
			api.clearApiError("native_amount")
		}

		return (
			<PreviewSection
				title="Expected Payments"
				action={
					<div className="flex gap-2">
						<Button
							type="button"
							variant="outline"
							disabled={missing}
							onClick={() =>
								setEntry({
									kind: "split",
									total: typed(covered),
									fixed: statements.length > 0 && !!typed(covered),
									people: newPeople,
								})
							}
						>
							Split equally
						</Button>
						<Button
							type="button"
							variant="outline"
							aria-label="Add Expected Payment"
							onClick={add}
						>
							<IconifyIcon icon="lucide:plus" data-icon="inline-start" />
							Add
						</Button>
					</div>
				}
			>
				<AnimatePresence initial={false}>
					{payments.length ? (
						<motion.div key="payments" {...COLLAPSE_MOTION}>
							<ExpectedPaymentRows
								payments={payments}
								currency={currency}
								errors={i =>
									ERROR_FIELDS.flatMap(field =>
										api.getApiFieldErrors(`expected_payments[${i}].${field}`),
									)
								}
								onEdit={i => {
									const payment = expected_payments[i]
									if (payment)
										setEntry({
											kind: "payment",
											isNew: false,
											owed: (payment.native_amount || payment.amount) > 0,
											payment,
										})
								}}
								onRemove={id =>
									change(expected_payments.filter(payment => payment.id !== id))
								}
							/>
						</motion.div>
					) : null}
				</AnimatePresence>

				{entry ? (
					<ExpectedPaymentDialog
						entry={entry}
						currency={currency}
						suggestions={[
							...new Set([
								...people,
								...expected_payments.map(payment => payment.person),
								...suggestions,
							]),
						]}
						baseAt={native => baseAtRate(native, record, statements)}
						isOpen
						setIsOpen={isOpen => {
							if (!isOpen) setEntry(null)
						}}
						onSave={payment =>
							change(
								expected_payments.some(({ id }) => id === payment.id)
									? expected_payments.map(item =>
											item.id === payment.id ? payment : item,
										)
									: [...expected_payments, payment],
							)
						}
						onSplit={split}
						container={container}
					/>
				) : null}
			</PreviewSection>
		)
	},
})

/** Expected Payments as a list; each row opens and can be removed only where it can be edited. */
export function ExpectedPaymentRows({
	payments,
	currency,
	errors,
	onEdit,
	onRemove,
}: {
	payments: ExpectedPayment[]
	currency?: ForeignCurrency
	errors?: (index: number) => { message?: string }[]
	onEdit?: (index: number) => void
	onRemove?: (id: string) => void
}) {
	return (
		<ul className="divide-y divide-border overflow-hidden rounded-lg border bg-muted/40">
			<AnimatePresence initial={false}>
				{payments.map((payment, index) => {
					const { id, person, amount, native_amount, due_date, notes } = payment
					const missing = missingAmounts([payment], currency).length > 0
					const content = (
						<>
							<span className="grid min-w-0 gap-0.5">
								<span className="text-sm leading-5 font-medium break-words">
									{person}
								</span>
								<span className="line-clamp-2 min-w-0 text-xs break-words text-muted-foreground">
									{(native_amount || amount) < 0 ? "You owe" : "Owes you"}
									{due_date ? (
										<>
											{" · "}
											<DueDate date={due_date} />
										</>
									) : null}
									{notes ? ` · ${notes}` : null}
								</span>
							</span>
							<span
								aria-hidden="true"
								className="min-w-3 flex-1 border-t border-dashed border-muted-foreground/25"
							/>
							<span className="grid shrink-0 justify-items-end gap-0.5 text-right tabular-nums">
								<span
									className={cn(
										"text-sm leading-5 font-medium whitespace-nowrap",
										missing
											? "text-warning"
											: classForCurrency(native_amount || amount),
									)}
								>
									{missing
										? `Enter ${currency} amount`
										: formatMoney({ amount, currency, native_amount })}
								</span>
								{currency && amount ? (
									<span className="text-xs whitespace-nowrap text-muted-foreground">
										{formatCurrency(amount)}
									</span>
								) : null}
							</span>
						</>
					)
					const rowClass = "flex w-full min-w-0 items-center gap-3 px-3.5 py-3 text-left"
					return (
						<motion.li key={id} {...ROW_MOTION}>
							<div className="flex items-start">
								{onEdit ? (
									<button
										type="button"
										id={expectedPaymentId(index)}
										aria-label={`Edit Expected Payment for ${person}`}
										className={cn(
											rowClass,
											"flex-1 cursor-pointer pr-2 outline-none transition-colors duration-150 ease-out hover:bg-muted/80 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted",
										)}
										onClick={() => onEdit(index)}
									>
										{content}
									</button>
								) : (
									<div className={rowClass}>{content}</div>
								)}
								{onRemove ? (
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										aria-label={`Remove Expected Payment for ${person}`}
										className="mt-2.5 mr-1.5 text-muted-foreground hover:text-destructive max-sm:mt-1 max-sm:size-9 [&_svg]:size-4"
										onClick={() => onRemove(id)}
									>
										<IconifyIcon icon="lucide:x" />
									</Button>
								) : null}
							</div>
							<FieldError className="px-3.5 pb-2.5" errors={errors?.(index)} />
						</motion.li>
					)
				})}
			</AnimatePresence>
		</ul>
	)
}
