import { useState } from "react"
import AmountField from "@/components/form/amount-field"
import DateField from "@/components/form/date-field"
import ForeignAmountField from "@/components/form/foreign-amount-field"
import PeopleField from "@/components/form/people-field"
import TextField from "@/components/form/text-field"
import TextareaField from "@/components/form/textarea-field"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { type ForeignCurrency, formatCurrency } from "@/lib/currencies"
import { checkedPayment, equalShares, splitPayments } from "@/logic/expected-entry"
import type { ExpectedPayment } from "@/types"

/** What the dialog opens on: a payment, a new one with its amount suggested, or a whole to split. */
export type ExpectedPaymentEntry =
	| { kind: "payment"; payment: ExpectedPayment; owed: boolean; isNew: boolean }
	| { kind: "split"; fixed: boolean; total: number; people: string[] }

type FormProps<TKind extends ExpectedPaymentEntry["kind"]> = {
	entry: Extract<ExpectedPaymentEntry, { kind: TKind }>
	currency?: ForeignCurrency
	suggestions: string[]
}

export default function ExpectedPaymentDialog({
	entry,
	currency,
	suggestions,
	baseAt,
	isOpen,
	setIsOpen: onOpenChange,
	onSave,
	onSplit,
	container,
}: {
	entry: ExpectedPaymentEntry
	currency?: ForeignCurrency
	suggestions: string[]
	/** The base value of an amount in the Record's currency; 0 while the Record has no rate. */
	baseAt: (native: number) => number
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	onSave: (payment: ExpectedPayment) => void
	onSplit: (total: number, payments: ExpectedPayment[]) => void
	container?: HTMLElement | null
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			<DialogContent container={container}>
				{entry.kind === "payment" ? (
					<PaymentForm
						entry={entry}
						currency={currency}
						suggestions={suggestions}
						baseAt={baseAt}
						onSave={payment => {
							onSave(payment)
							setIsOpen(false)
						}}
					/>
				) : (
					<SplitForm
						entry={entry}
						currency={currency}
						suggestions={suggestions}
						onSplit={(total, payments) => {
							onSplit(total, payments)
							setIsOpen(false)
						}}
					/>
				)}
			</DialogContent>
		</Dialog>
	)
}

function EntryForm({
	title,
	submit = title,
	onSubmit,
	children,
}: {
	title: string
	submit?: string
	onSubmit: () => void
	children: React.ReactNode
}) {
	return (
		<>
			<DialogHeader>
				<DialogTitle>{title}</DialogTitle>
			</DialogHeader>
			<DialogBody>
				<form
					id="expected-payment-form"
					onSubmit={event => {
						event.preventDefault()
						// React bubbles this through the portal to the Record form around the dialog.
						event.stopPropagation()
						onSubmit()
					}}
				>
					<FieldGroup>{children}</FieldGroup>
				</form>
			</DialogBody>
			<DialogFooter>
				<DialogClose
					render={
						<Button type="button" variant="outline">
							Cancel
						</Button>
					}
				/>
				<Button type="submit" form="expected-payment-form">
					{submit}
				</Button>
			</DialogFooter>
		</>
	)
}

function PaymentForm({
	entry: { payment, owed, isNew },
	currency,
	suggestions,
	baseAt,
	onSave,
}: FormProps<"payment"> & {
	baseAt: (native: number) => number
	onSave: (payment: ExpectedPayment) => void
}) {
	const [values, setValues] = useState(() => ({
		person: payment.person,
		owed,
		amount: Math.abs(payment.amount),
		native: Math.abs(payment.native_amount ?? 0),
		due_date: payment.due_date ?? "",
		notes: payment.notes ?? "",
	}))
	const api = useApiFormErrors()
	const set = (next: Partial<typeof values>) => {
		setValues(current => ({ ...current, ...next }))
		for (const field of Object.keys(next))
			api.clearApiError(field === "native" ? "native_amount" : field)
	}
	const sign = values.owed ? 1 : -1

	return (
		<EntryForm
			title={`${isNew ? "Add" : "Edit"} Expected Payment`}
			submit={isNew ? undefined : "Save changes"}
			onSubmit={() => {
				try {
					onSave(
						checkedPayment(
							{
								id: payment.id,
								person: values.person,
								amount: values.amount * sign || 0,
								...(currency && { native_amount: values.native * sign }),
								due_date: values.due_date,
								notes: values.notes,
							},
							currency,
						),
					)
				} catch (cause) {
					api.failSave(cause, "Unable to save this Expected Payment.")
				}
			}}
		>
			<TextField
				id="expected-person"
				label="Person"
				value={values.person}
				suggestions={suggestions}
				errors={api.getApiFieldErrors("person")}
				onChange={person => set({ person })}
			/>
			<Direction owed={values.owed} onChange={owed => set({ owed })} />
			{currency ? (
				<ForeignAmountField
					id="expected-amount"
					nativeId="expected-native-amount"
					label="Amount"
					placeholder="0"
					min={0}
					currency={currency}
					amount={values.amount || baseAt(values.native)}
					native={values.native || undefined}
					errors={api.getApiFieldErrors("amount")}
					nativeErrors={api.getApiFieldErrors("native_amount")}
					onNativeChange={(native = 0) =>
						// A base value kept from another currency still holds; one at the old figure does not.
						set(payment.native_amount ? { native, amount: 0 } : { native })
					}
					onAmountChange={baseAt(1) ? undefined : amount => set({ amount })}
				/>
			) : (
				<AmountField
					id="expected-amount"
					label="Amount"
					placeholder="0.00"
					min={0}
					value={values.amount || undefined}
					errors={api.getApiFieldErrors("amount")}
					onChange={amount => set({ amount })}
					onClear={() => set({ amount: 0 })}
				/>
			)}
			<DateField
				id="expected-due-date"
				label="Due date"
				placeholder="No date"
				triggerClassName="border-input bg-input/20 text-sm md:text-xs/relaxed"
				value={values.due_date}
				errors={api.getApiFieldErrors("due_date")}
				onChange={due_date => set({ due_date })}
			/>
			<TextareaField
				id="expected-notes"
				label="Notes"
				placeholder="Optional"
				value={values.notes}
				onChange={notes => set({ notes })}
			/>
		</EntryForm>
	)
}

function Direction({ owed, onChange }: { owed: boolean; onChange: (owed: boolean) => void }) {
	return (
		<ToggleGroup
			type="single"
			value={owed ? "owed" : "owe"}
			aria-label="Direction"
			className="w-full"
			onValueChange={direction => {
				if (direction) onChange(direction === "owed")
			}}
		>
			<ToggleGroupItem value="owed" className="flex-1 max-sm:h-9">
				Owes you
			</ToggleGroupItem>
			<ToggleGroupItem value="owe" className="flex-1 max-sm:h-9">
				You owe
			</ToggleGroupItem>
		</ToggleGroup>
	)
}
function SplitForm({
	entry,
	currency,
	suggestions,
	onSplit,
}: FormProps<"split"> & { onSplit: (total: number, payments: ExpectedPayment[]) => void }) {
	const [people, setPeople] = useState(entry.people)
	const [amount, setAmount] = useState(Math.abs(entry.total))
	const [owed, setOwed] = useState(entry.total <= 0)
	const api = useApiFormErrors()
	const shares = equalShares(amount, people.length, currency)

	return (
		<EntryForm
			title="Split equally"
			onSubmit={() => {
				const total = amount * (owed ? -1 : 1)
				try {
					onSplit(total, splitPayments(total, people, currency))
				} catch (cause) {
					api.failSave(cause, "Unable to split this Record.")
				}
			}}
		>
			<PeopleField
				id="split-people"
				label="People"
				placeholder="Add People"
				value={people}
				suggestions={suggestions}
				errors={
					entry.fixed
						? [...api.getApiFieldErrors("people"), ...api.getApiFieldErrors("amount")]
						: api.getApiFieldErrors("people")
				}
				onChange={people => {
					setPeople(people)
					api.clearApiError("people")
					api.clearApiError("amount")
				}}
			/>
			{entry.fixed ? (
				<div className="flex justify-between font-medium">
					<span>{owed ? "Paid" : "Received"}</span>
					{formatCurrency(amount, currency)}
				</div>
			) : (
				<>
					<Direction owed={owed} onChange={setOwed} />
					<AmountField
						id="split-amount"
						label="Total"
						placeholder={currency ? "0" : "0.00"}
						min={0}
						currency={currency}
						value={amount || undefined}
						errors={api.getApiFieldErrors("amount")}
						onChange={amount => {
							setAmount(amount)
							api.clearApiError("amount")
						}}
						onClear={() => setAmount(0)}
					/>
				</>
			)}
			{people.length && amount ? (
				<dl className="divide-y divide-border rounded-lg border tabular-nums">
					{["You", ...people].map((person, i) => (
						<div
							key={`${i}-${person}`}
							className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm"
						>
							<dt className="min-w-0 truncate">{person}</dt>
							<dd className="font-medium">
								{formatCurrency(shares[i] ?? 0, currency)}
							</dd>
						</div>
					))}
				</dl>
			) : null}
		</EntryForm>
	)
}
