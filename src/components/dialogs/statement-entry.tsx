import { DateTime } from "luxon"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { PreviewSection } from "@/components/dialogs/item-preview"
import DatetimeField from "@/components/form/datetime-field"
import MoneyField from "@/components/form/money-field"
import SelectField from "@/components/form/select-field"
import TextareaField from "@/components/form/textarea-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { FieldGroup } from "@/components/ui/field"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { bankMeta } from "@/lib/banks"
import {
	type ForeignCurrency,
	heldMoney,
	type Money,
	moneyIn,
	sgdAtRate,
	spentAtRate,
	usualCurrency,
} from "@/lib/currencies"
import { cn } from "@/lib/utils"
import type { AccountActivity } from "@/logic/accounts"
import { createStatement, deleteStatement, updateStatement } from "@/logic/statements"
import { deleteFailureMessage } from "@/logic/validate"
import type { Account, Statement } from "@/types"

export default function StatementEntryDialog({
	accounts,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	accounts: (Account & AccountActivity)[]
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const { locked, run } = useSubmitLock(isOpen)

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			{trigger ? <DialogTrigger render={trigger} /> : null}
			<DialogContent className="md:max-w-lg">
				{isOpen ? (
					<StatementEntryForm
						accounts={accounts}
						locked={locked}
						run={run}
						onDone={() => setIsOpen(false)}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	)
}

export function StatementEntryForm({
	statement,
	accounts,
	locked,
	run,
	focusFirstField = false,
	onDone,
	onDeleted,
	aside,
}: {
	statement?: Statement
	accounts: (Account & AccountActivity)[]
	locked: boolean
	run: (operation: () => Promise<boolean>) => Promise<void>
	focusFirstField?: boolean
	onDone: () => void
	onDeleted?: () => void
	aside?: React.ReactNode
}) {
	const [values, setValues] = useState(() =>
		statement
			? {
					account_id: statement.account.id,
					datetime: statement.datetime.replace(" ", "T"),
					money: {
						amount: statement.amount,
						currency: statement.currency,
						native_amount: statement.native_amount,
					} as Money,
					description: statement.description,
				}
			: {
					account_id: accounts[0]?.id ?? "",
					datetime: DateTime.now().startOf("day").toFormat("yyyy-MM-dd'T'HH:mm"),
					money: moneyIn(0, usualCurrency(accounts[0])),
					description: "",
				},
	)
	const [armed, setArmed] = useState(false)
	const { getApiFieldErrors, clearApiError, failSave } = useApiFormErrors()
	const formElement = useRef<HTMLFormElement>(null)
	useEffect(() => {
		// Fine pointers only: on touch screens a focused field would raise the keyboard unasked.
		if (focusFirstField && matchMedia("(pointer: fine)").matches) {
			formElement.current?.querySelector<HTMLElement>("button, input")?.focus()
		}
	}, [focusFirstField])

	const selected = accounts.find(account => account.id === values.account_id)
	const defaultAccountId = accounts[0]?.id
	if (!statement && !values.account_id && defaultAccountId) {
		setValues(current => ({
			...current,
			account_id: defaultAccountId,
			money: moneyIn(current.money.amount, usualCurrency(accounts[0])),
		}))
	}
	const convert = (account_id: string) => (native: number, currency: ForeignCurrency) => {
		if (statement?.currency === currency) return sgdAtRate(native, statement)
		const account = accounts.find(account => account.id === account_id)
		return account && spentAtRate(native, heldMoney(account, currency))
	}

	const setValue = <TKey extends keyof typeof values>(
		field: TKey,
		value: (typeof values)[TKey],
	) => {
		setValues(current => ({ ...current, [field]: value }))
		if (field === "money") {
			clearApiError("amount")
			clearApiError("native_amount")
		} else clearApiError(field)
	}

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()

		await run(async () => {
			try {
				const { money, ...details } = values
				const input = { ...details, ...money }
				if (statement) await updateStatement(statement.id, input)
				else await createStatement(input)
				onDone()
				return true
			} catch (cause) {
				return failSave(cause, "Unable to save this Statement.")
			}
		})
	}

	const handleDelete = async () => {
		if (!statement) return
		if (!armed) {
			setArmed(true)
			return
		}

		await run(async () => {
			try {
				await deleteStatement(statement.id)
				onDeleted?.()
				return true
			} catch (cause) {
				setArmed(false)
				toast.error(deleteFailureMessage(cause, "Unable to delete this Statement."))
				return false
			}
		})
	}

	const deletion = (className: string) =>
		statement ? (
			<div
				className={cn("flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center", className)}
			>
				<Button
					type="button"
					variant="destructive"
					className="disabled:bg-muted disabled:text-muted-foreground disabled:opacity-70 dark:disabled:bg-muted"
					disabled={locked}
					onClick={() => void handleDelete()}
				>
					<IconifyIcon icon="lucide:trash-2" data-icon="inline-start" />
					{armed ? "Yes, delete Statement" : "Delete"}
				</Button>
				{statement.allocation_count === 0 ? null : (
					<p className="text-xs text-muted-foreground">
						Deleting also removes it from its Records.
					</p>
				)}
			</div>
		) : null

	const fields = (
		<form
			id="statement-form"
			ref={formElement}
			className="flex flex-col gap-4"
			onSubmit={handleSubmit}
		>
			<FieldGroup>
				<SelectField
					id="account_id"
					label="Account"
					value={values.account_id}
					errors={getApiFieldErrors("account_id")}
					placeholder="Select an Account"
					items={accounts.map(account => ({
						value: account.id,
						label: `${account.name} · ${bankMeta(account.bank).label}`,
					}))}
					onChange={value => {
						setValue("account_id", value)
						if (statement) return
						const { money } = values
						const usual = usualCurrency(selected)
						setValue(
							"money",
							moneyIn(
								money.native_amount ?? money.amount,
								money.currency === usual
									? usualCurrency(accounts.find(a => a.id === value))
									: money.currency,
								convert(value),
							),
						)
					}}
				/>
				<DatetimeField
					id="datetime"
					value={values.datetime}
					errors={getApiFieldErrors("datetime")}
					onChange={value => setValue("datetime", value)}
				/>
				<MoneyField
					key={values.account_id}
					id="amount"
					label="Amount"
					value={values.money}
					currencySelect
					errors={getApiFieldErrors("amount")}
					nativeErrors={getApiFieldErrors("native_amount")}
					convert={convert(values.account_id)}
					onChange={value => setValue("money", value)}
				/>
				<TextareaField
					id="description"
					label="Description"
					value={values.description}
					errors={getApiFieldErrors("description")}
					placeholder="Describe the activity"
					onChange={value => setValue("description", value)}
				/>
			</FieldGroup>
		</form>
	)

	return (
		<>
			{statement ? null : (
				<DialogHeader>
					<div className="flex h-5 items-center gap-2">
						<DialogTitle>Create Statement</DialogTitle>
						{selected && selected.origin !== "manual" ? (
							<Badge
								variant="warning"
								className="fade-in animate-in duration-150 ease-out"
								title="Awaiting bank import"
							>
								Pending
							</Badge>
						) : null}
					</div>
				</DialogHeader>
			)}
			<DialogBody>
				<div
					className={cn(
						"grid gap-6 lg:gap-8",
						aside && "fade-in animate-in duration-150 ease-out lg:grid-cols-[2fr_3fr]",
					)}
				>
					{aside ? (
						<PreviewSection title="Statement information">{fields}</PreviewSection>
					) : (
						fields
					)}
					{aside}
					{deletion("sm:hidden [&>button]:w-full")}
				</div>
			</DialogBody>

			<DialogFooter className="sm:items-center">
				{deletion("mr-auto max-sm:hidden")}
				<Button type="button" variant="outline" onClick={onDone}>
					Cancel
				</Button>
				<Button type="submit" form="statement-form" disabled={locked}>
					{statement ? "Save changes" : "Create Statement"}
				</Button>
			</DialogFooter>
		</>
	)
}
