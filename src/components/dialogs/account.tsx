import { DateTime } from "luxon"
import { useState } from "react"
import AmountField from "@/components/form/amount-field"
import MoneyField from "@/components/form/money-field"
import TextField from "@/components/form/text-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSeed } from "@/hooks/use-seed"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import {
	baseCurrency,
	CURRENCIES,
	type ForeignCurrency,
	formatCurrency,
	formatNative,
	heldMoney,
	isForeignCurrency,
	type Money,
	sgdAtRate,
} from "@/lib/currencies"
import { round2 } from "@/lib/utils"
import { type AccountActivity, createManualAccount, updateAccount } from "@/logic/accounts"
import type { Account } from "@/types"

type CurrencyBalance = { currency: ForeignCurrency; entered?: Money; removable: boolean }

const savedCurrencies = (account?: AccountActivity): CurrencyBalance[] =>
	(account?.currencies ?? []).map(({ currency, statements_count }) => ({
		currency,
		removable: statements_count === 0,
	}))

export default function AccountDialog({
	account,
	isOpen,
	setIsOpen: onOpenChange,
	trigger,
}: {
	account?: Account & AccountActivity
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
	trigger?: React.ReactElement
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [name, setName] = useState(account?.name ?? "")
	const [entered, setEntered] = useState<number>()
	const [currencies, setCurrencies] = useState(() => savedCurrencies(account))
	const [closed, setClosed] = useState(!!account?.closed_at)
	const { getApiFieldErrors, clearApiError, resetApiErrors, failSave } = useApiFormErrors()

	const { locked, run } = useSubmitLock(isOpen)

	useSeed(isOpen ? (account?.id ?? "create") : null, () => {
		setName(account?.name ?? "")
		setEntered(undefined)
		setCurrencies(savedCurrencies(account))
		setClosed(!!account?.closed_at)
		resetApiErrors()
	})

	const current = account ? heldMoney(account).amount : 0
	const balance = entered ?? current
	const saved = savedCurrencies(account)
	const changed =
		currencies.length !== saved.length ||
		currencies.some(({ entered }) => entered !== undefined)
	const available = CURRENCIES.filter(
		({ code }) =>
			code !== baseCurrency() && !currencies.some(({ currency }) => currency === code),
	)

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				if (account)
					await updateAccount(account.id, {
						name,
						balance: entered,
						currencies: changed
							? currencies.map(({ currency, entered }) => ({ ...entered, currency }))
							: undefined,
						closed,
					})
				else
					await createManualAccount({
						name,
						balance,
						currencies: currencies.map(({ currency, entered }) => ({
							currency,
							amount: entered?.amount ?? 0,
							native_amount: entered?.native_amount ?? 0,
						})),
					})
				setIsOpen(false)
				return true
			} catch (cause) {
				return failSave(cause, "Unable to save this Account.")
			}
		})
	}

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			{trigger ? <DialogTrigger render={trigger} /> : null}
			<DialogContent className="md:max-w-md">
				<DialogHeader>
					<DialogTitle>{account ? "Edit Account" : "Create Manual Account"}</DialogTitle>
				</DialogHeader>

				<form id="account-form" className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<TextField
						id="name"
						label="Name"
						value={name}
						errors={getApiFieldErrors("name")}
						onChange={value => {
							setName(value)
							clearApiError("name")
						}}
					/>
					<div className="grid gap-2">
						<AmountField
							id="balance"
							label={
								currencies.length
									? `${baseCurrency()} balance`
									: account
										? "Current balance"
										: "Opening balance"
							}
							description={
								!account || account.origin === "manual"
									? undefined
									: account.last_activity
										? `At your bank after its latest Statement here, ${DateTime.fromSQL(account.last_activity).toFormat("d MMM yyyy")}${account.pending_count ? ", counting Pending ones" : ""}.`
										: "At your bank, before any Statement is imported."
							}
							value={balance}
							errors={getApiFieldErrors("balance")}
							onChange={value => {
								setEntered(value)
								clearApiError("balance")
							}}
						/>
						{account ? (
							<OpeningBalance
								money={{
									amount: round2(account.opening_balance + balance - current),
								}}
							/>
						) : null}
					</div>
					{currencies.map(({ currency, entered, removable }) => {
						const held = account
							? heldMoney(account, currency)
							: { currency, amount: 0, native_amount: 0 }
						const value = entered ?? held
						const opening = account?.opening_currencies?.find(
							opening => opening.currency === currency,
						)
						const field = `currencies.${currency}`
						return (
							<div key={currency} className="grid gap-2">
								<div className="flex items-start gap-1">
									<div className="min-w-0 flex-1">
										<MoneyField
											id={field}
											label={`${currency} balance`}
											value={value}
											errors={getApiFieldErrors(`${field}.amount`)}
											nativeErrors={getApiFieldErrors(
												`${field}.native_amount`,
											)}
											convert={native => sgdAtRate(native, held)}
											onChange={value => {
												setCurrencies(all =>
													all.map(row =>
														row.currency === currency
															? { ...row, entered: value }
															: row,
													),
												)
												clearApiError(`${field}.amount`)
												clearApiError(`${field}.native_amount`)
											}}
										/>
									</div>
									{removable ? (
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											title={`Remove ${currency}`}
											aria-label={`Remove ${currency}`}
											className="mt-6 text-muted-foreground"
											onClick={() =>
												setCurrencies(all =>
													all.filter(row => row.currency !== currency),
												)
											}
										>
											<IconifyIcon icon="lucide:x" />
										</Button>
									) : null}
								</div>
								{account ? (
									<OpeningBalance
										money={{
											currency,
											amount: round2(
												(opening?.amount ?? 0) + value.amount - held.amount,
											),
											native_amount: round2(
												(opening?.native_amount ?? 0) +
													(value.native_amount ?? 0) -
													(held.native_amount ?? 0),
											),
										}}
									/>
								) : null}
							</div>
						)
					})}
					{available.length ? (
						<Select
							value=""
							onValueChange={value => {
								if (isForeignCurrency(value))
									setCurrencies(all => [
										...all,
										{ currency: value, removable: true },
									])
							}}
						>
							<SelectTrigger
								aria-label="Add currency"
								className="text-sm md:text-xs/relaxed"
							>
								<SelectValue placeholder="Add currency" />
							</SelectTrigger>
							<SelectContent>
								<SelectGroup>
									{available.map(({ code, name }) => (
										<SelectItem key={code} value={code}>
											{`${code} · ${name}`}
										</SelectItem>
									))}
								</SelectGroup>
							</SelectContent>
						</Select>
					) : null}
					{account ? (
						<Field orientation="horizontal" className="border-t pt-4">
							<Checkbox
								id="account-closed"
								checked={closed}
								onCheckedChange={value => setClosed(value === true)}
							/>
							<div>
								<FieldLabel htmlFor="account-closed">Close Account</FieldLabel>
								<p className="text-xs text-muted-foreground">
									Its Statements and balance stay.
								</p>
							</div>
						</Field>
					) : null}
				</form>

				<DialogFooter>
					<DialogClose
						render={
							<Button type="button" variant="outline">
								Cancel
							</Button>
						}
					/>
					<Button type="submit" form="account-form" disabled={locked}>
						{account ? "Save changes" : "Create Manual Account"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

function OpeningBalance({ money }: { money: Money }) {
	return (
		<p className="flex justify-between gap-3 text-xs text-muted-foreground">
			Opening balance
			<span className="tabular-nums">
				{[formatNative(money), formatCurrency(money.amount)].filter(Boolean).join(" · ")}
			</span>
		</p>
	)
}
