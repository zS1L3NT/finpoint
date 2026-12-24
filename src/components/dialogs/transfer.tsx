import { useLiveQuery } from "dexie-react-hooks"
import { DateTime } from "luxon"
import { useState } from "react"
import AmountField from "@/components/form/amount-field"
import DatetimeField from "@/components/form/datetime-field"
import MoneyField from "@/components/form/money-field"
import SelectField from "@/components/form/select-field"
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
	baseCurrency,
	CURRENCIES,
	type Currency,
	formatMoney,
	formatRate,
	heldMoney,
	isCurrency,
	type Money,
	sgdAtRate,
} from "@/lib/currencies"
import { type AccountActivity, listAccounts } from "@/logic/accounts"
import { createTransfer, transferSides } from "@/logic/transfers"
import type { Account } from "@/types"

export default function TransferDialog({
	accountId,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	accountId: string
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const { locked, run } = useSubmitLock(isOpen)
	const accounts = useLiveQuery(() => listAccounts(), [])

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			{trigger ? <DialogTrigger render={trigger} /> : null}
			<DialogContent className="md:max-w-lg">
				{isOpen && accounts ? (
					<TransferForm
						accountId={accountId}
						accounts={accounts.filter(account => !account.closed_at)}
						locked={locked}
						run={run}
						onDone={() => setIsOpen(false)}
					/>
				) : null}
			</DialogContent>
		</Dialog>
	)
}

function TransferForm({
	accountId,
	accounts,
	locked,
	run,
	onDone,
}: {
	accountId: string
	accounts: (Account & AccountActivity)[]
	locked: boolean
	run: (operation: () => Promise<boolean>) => Promise<void>
	onDone: () => void
}) {
	const [values, setValues] = useState(() => {
		const foreign = accounts.find(account => account.id === accountId)?.currencies?.[0]
		return {
			from_account_id: accountId,
			money: { amount: 0 } as Money,
			fee: 0,
			to_account_id: foreign ? accountId : "",
			to_currency: (foreign?.currency ?? baseCurrency()) as Currency,
			to_amount: 0,
			datetime: DateTime.now().toFormat("yyyy-MM-dd'T'HH:mm"),
		}
	})
	const { getApiFieldErrors, resetApiErrors, failSave } = useApiFormErrors()

	const { money, fee, to_currency, to_amount } = values
	const fromCurrency = money.currency ?? baseCurrency()
	const converted = to_currency !== fromCurrency
	const source = accounts.find(account => account.id === values.from_account_id)
	const transfer = {
		from: { account_id: values.from_account_id, ...money },
		fee,
		to: { account_id: values.to_account_id, currency: to_currency, amount: to_amount },
	}
	const { out, into } = transferSides(transfer)
	const options = accounts.map(account => ({
		value: account.id,
		label: `${account.name} · ${bankMeta(account.bank).label}`,
	}))

	const change = (changes: Partial<typeof values>) => {
		setValues(current => ({ ...current, ...changes }))
		resetApiErrors()
	}

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				await createTransfer({ ...transfer, datetime: values.datetime })
				onDone()
				return true
			} catch (cause) {
				return failSave(cause, "Unable to save this Transfer.")
			}
		})
	}

	return (
		<>
			<DialogHeader>
				<DialogTitle>Create Transfer</DialogTitle>
			</DialogHeader>
			<DialogBody>
				<form id="transfer-form" className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<div className="divide-y rounded-lg border">
						<FieldGroup className="p-3">
							<SelectField
								id="from_account_id"
								label="From"
								value={values.from_account_id}
								errors={getApiFieldErrors("from_account_id")}
								placeholder="Select an Account"
								items={options}
								onChange={from_account_id => change({ from_account_id })}
							/>
							<MoneyField
								key={values.from_account_id}
								id="amount"
								label="Amount"
								value={money}
								min={0}
								currencySelect
								errors={getApiFieldErrors("amount")}
								nativeErrors={getApiFieldErrors("native_amount")}
								convert={(native, currency) =>
									source && sgdAtRate(native, heldMoney(source, currency))
								}
								onChange={money => change({ money })}
							/>
							<AmountField
								key={fromCurrency}
								id="fee"
								label="Fee"
								value={fee}
								currency={fromCurrency}
								min={0}
								errors={getApiFieldErrors("fee")}
								hint={
									fee && source
										? `${formatMoney(out)} leaves ${source.name}`
										: null
								}
								onChange={fee => change({ fee })}
							/>
						</FieldGroup>
						<FieldGroup className="p-3">
							<SelectField
								id="to_account_id"
								label="To"
								value={values.to_account_id}
								errors={getApiFieldErrors("to_account_id")}
								placeholder="Select an Account"
								items={options}
								onChange={to_account_id => change({ to_account_id })}
							/>
							<div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-3">
								<SelectField
									id="to_currency"
									label="Currency"
									value={to_currency}
									errors={getApiFieldErrors("to_currency")}
									items={CURRENCIES.map(({ code, name }) => ({
										value: code,
										label: `${code} · ${name}`,
										short: code,
									}))}
									onChange={value => {
										if (isCurrency(value))
											change({ to_currency: value, to_amount: 0 })
									}}
								/>
								<AmountField
									key={`${to_currency}-${converted}`}
									id="to_amount"
									label="Amount received"
									value={
										converted
											? to_amount
											: (money.native_amount ?? money.amount)
									}
									currency={to_currency}
									min={0}
									disabled={!converted}
									errors={getApiFieldErrors("to_amount")}
									hint={
										converted
											? formatRate(
													into.currency
														? into
														: { ...money, amount: to_amount },
												)
											: null
									}
									onChange={to_amount => change({ to_amount })}
								/>
							</div>
						</FieldGroup>
					</div>
					<DatetimeField
						id="datetime"
						value={values.datetime}
						errors={getApiFieldErrors("datetime")}
						onChange={datetime => change({ datetime })}
					/>
				</form>
			</DialogBody>

			<DialogFooter>
				<Button type="button" variant="outline" onClick={onDone}>
					Cancel
				</Button>
				<Button type="submit" form="transfer-form" disabled={locked}>
					Create Transfer
				</Button>
			</DialogFooter>
		</>
	)
}
