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
	type Currency,
	type ForeignCurrency,
	heldMoney,
	isForeignCurrency,
	type Money,
	sgdAtRate,
} from "@/lib/currencies"
import { pluralize } from "@/lib/utils"
import { type AccountActivity, createManualAccount, updateAccount } from "@/logic/accounts"
import type { Account } from "@/types"

type CurrencyBalance = { currency: ForeignCurrency; entered?: Money; statements_count: number }

const savedCurrencies = (account?: AccountActivity): CurrencyBalance[] =>
	(account?.currencies ?? []).map(({ currency, statements_count }) => ({
		currency,
		statements_count,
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
						<div className="flex min-h-7 items-center justify-between gap-3">
							<p className="text-sm font-medium md:text-xs/relaxed">
								{account ? "Balances" : "Opening balances"}
								{account?.last_activity ? (
									<span className="font-normal text-muted-foreground">
										{` as of ${DateTime.fromSQL(account.last_activity).toFormat("d MMM yyyy")}`}
									</span>
								) : null}
							</p>
							{available.length ? (
								<Select
									value=""
									onValueChange={value => {
										if (isForeignCurrency(value))
											setCurrencies(all => [
												...all,
												{ currency: value, statements_count: 0 },
											])
									}}
								>
									<SelectTrigger
										aria-label="Add currency"
										className="text-sm md:text-xs/relaxed"
									>
										<SelectValue placeholder="Add currency" />
									</SelectTrigger>
									<SelectContent align="end">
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
						</div>
						<div className="divide-y rounded-lg border">
							<div className="p-3">
								<div className="mb-2 flex min-h-6 items-center">
									<CurrencyName code={baseCurrency()} />
								</div>
								<AmountField
									id="balance"
									label={`${baseCurrency()} balance`}
									value={balance}
									errors={getApiFieldErrors("balance")}
									onChange={value => {
										setEntered(value)
										clearApiError("balance")
									}}
								/>
							</div>
							{currencies.map(({ currency, entered, statements_count }) => {
								const held = account
									? heldMoney(account, currency)
									: { currency, amount: 0, native_amount: 0 }
								const field = `currencies.${currency}`
								return (
									<div key={currency} className="p-3">
										<div className="mb-2 flex min-h-6 items-center gap-1">
											<CurrencyName code={currency} />
											{statements_count ? (
												<span className="text-xs text-muted-foreground tabular-nums">
													{pluralize(statements_count, "Statement")}
												</span>
											) : null}
											<Button
												type="button"
												variant="ghost"
												size="icon-sm"
												title={`Remove ${currency}`}
												aria-label={`Remove ${currency}`}
												disabled={!!statements_count}
												className="text-muted-foreground"
												onClick={() =>
													setCurrencies(all =>
														all.filter(
															row => row.currency !== currency,
														),
													)
												}
											>
												<IconifyIcon icon="lucide:x" />
											</Button>
										</div>
										<MoneyField
											id={field}
											label={`${currency} balance`}
											value={entered ?? held}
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
								)
							})}
						</div>
					</div>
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

function CurrencyName({ code }: { code: Currency }) {
	return (
		<p className="mr-auto min-w-0 truncate text-xs text-muted-foreground">
			{CURRENCIES.find(currency => currency.code === code)?.name}
		</p>
	)
}
