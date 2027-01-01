"use client"

import { useRef, useState } from "react"
import DueDate from "@/components/due-date"
import { UiIcon as IconifyIcon } from "@/components/icon"
import ExpectedPaymentsSheet from "@/components/sheets/expected-payments-sheet"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from "@/components/ui/popover"
import { useUrlParams } from "@/hooks/use-url-params"
import { classForCurrency, cn, formatCurrency, pluralize } from "@/lib/utils"
import { type PersonPayments, paymentTotals } from "@/logic/expected-payments"

/** Compact Dashboard entry point; picking a person opens `ExpectedPaymentsSheet` via `expected`. */
export function ExpectedPaymentsMenu({ people }: { people: PersonPayments[] }) {
	const { setParams } = useUrlParams()
	const [open, setOpen] = useState(false)
	const openingSheet = useRef(false)
	if (!people.length) return null

	const totals = paymentTotals(people.flatMap(({ payments }) => payments))
	const hasBoth = totals.owed_to_me > 0 && totals.i_owe > 0

	return (
		<Popover
			open={open}
			onOpenChange={next => {
				if (next) openingSheet.current = false
				setOpen(next)
			}}
		>
			<PopoverTrigger
				render={
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="max-w-full active:not-aria-[haspopup]:scale-100"
					/>
				}
			>
				<IconifyIcon icon="lucide:hand-coins" />
				<span className="min-w-0 truncate">Expected Payments</span>
				{totals.owed_to_me > 0 || totals.i_owe > 0 ? (
					<>
						<span className="text-muted-foreground/60" aria-hidden="true">
							·
						</span>
						<span className="inline-flex items-center gap-1.5 tabular-nums">
							{totals.owed_to_me > 0 ? (
								<span className="text-creative">
									<span className="sr-only">Owed to you </span>+
									{formatCurrency(totals.owed_to_me)}
								</span>
							) : null}
							{totals.i_owe > 0 ? (
								<span className="text-destructive">
									<span className="sr-only">You owe </span>
									{formatCurrency(-totals.i_owe)}
								</span>
							) : null}
						</span>
					</>
				) : null}
				<IconifyIcon
					icon="lucide:chevron-down"
					className="text-muted-foreground transition-transform duration-150 ease-out group-aria-expanded/button:rotate-180 motion-reduce:transition-none"
				/>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				variant="filter"
				finalFocus={() => !openingSheet.current}
				className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden text-xs/relaxed"
			>
				<PopoverHeader className="gap-1 border-b px-3.5 py-3">
					<div className="flex items-baseline justify-between gap-2">
						<PopoverTitle className="text-sm font-semibold">
							Expected Payments
						</PopoverTitle>
						<span className="text-xs text-muted-foreground">All months</span>
					</div>
					<PopoverDescription className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums">
						{totals.owed_to_me > 0 ? (
							<span>
								Owed to you{" "}
								<span className="font-medium text-creative">
									{formatCurrency(totals.owed_to_me)}
								</span>
							</span>
						) : null}
						{hasBoth ? (
							<span className="text-muted-foreground/60" aria-hidden="true">
								·
							</span>
						) : null}
						{totals.i_owe > 0 ? (
							<span>
								You owe{" "}
								<span className="font-medium text-destructive">
									{formatCurrency(totals.i_owe)}
								</span>
							</span>
						) : null}
						{hasBoth ? (
							<>
								<span className="text-muted-foreground/60" aria-hidden="true">
									·
								</span>
								<span>
									Net{" "}
									<span
										className={cn("font-medium", classForCurrency(totals.net))}
									>
										{formatCurrency(totals.net)}
									</span>
								</span>
							</>
						) : null}
					</PopoverDescription>
				</PopoverHeader>
				<ul className="grid max-h-72 gap-0.5 overflow-y-auto overscroll-contain p-1.5">
					{people.map(group => (
						<li key={group.person}>
							<PersonRow
								group={group}
								onOpen={() => {
									openingSheet.current = true
									setOpen(false)
									setParams({ expected: group.person }, { urgent: true })
								}}
							/>
						</li>
					))}
				</ul>
			</PopoverContent>
		</Popover>
	)
}

/** What each person owes and is owed. The person whose sheet is open is in the URL (`expected`). */
export default function ExpectedPaymentsCard({ people }: { people: PersonPayments[] }) {
	const { setParams } = useUrlParams()
	const totals = paymentTotals(people.flatMap(({ payments }) => payments))

	return (
		<>
			{people.length ? (
				<Card>
					<CardHeader>
						<CardTitle>Expected Payments</CardTitle>
					</CardHeader>
					<CardContent className="grid gap-3">
						{people.length > 1 && (
							<dl className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border bg-border">
								<Total label="Owed to you" amount={totals.owed_to_me} />
								<Total label="You owe" amount={-totals.i_owe} />
								<Total label="Net" amount={totals.net} />
							</dl>
						)}
						<ul className="grid gap-0.5">
							{people.map(group => (
								<li key={group.person}>
									<PersonRow
										group={group}
										onOpen={() =>
											setParams({ expected: group.person }, { urgent: true })
										}
									/>
								</li>
							))}
						</ul>
					</CardContent>
				</Card>
			) : null}
			<ExpectedPaymentsSheet people={people} />
		</>
	)
}

function Total({ label, amount }: { label: string; amount: number }) {
	return (
		<div className="grid min-w-0 gap-0.5 bg-card p-2.5 sm:p-3">
			<dt className="text-muted-foreground">{label}</dt>
			<dd
				className={cn(
					"truncate text-sm font-semibold tabular-nums sm:text-base",
					classForCurrency(amount),
				)}
			>
				{formatCurrency(label === "Net" ? amount : Math.abs(amount))}
			</dd>
		</div>
	)
}

function PersonRow({ group, onOpen }: { group: PersonPayments; onOpen: () => void }) {
	const { person, owed_to_me, i_owe, net, payments } = group
	const due = payments[0]?.due_date
	return (
		<button
			type="button"
			aria-haspopup="dialog"
			onClick={onOpen}
			className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors duration-150 ease-out hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted"
		>
			<span className="grid min-w-0">
				<span className="truncate text-sm font-medium">{person}</span>
				<span className="truncate text-muted-foreground">
					{payments.length === 1
						? payments[0]?.record_title
						: pluralize(payments.length, "payment")}
					{due ? (
						<>
							{" · "}
							<DueDate date={due} />
						</>
					) : null}
				</span>
			</span>
			<span className="grid justify-items-end tabular-nums">
				<span className={cn("text-sm font-semibold", classForCurrency(net))}>
					{formatCurrency(owed_to_me && i_owe ? net : Math.abs(net))}
				</span>
				<span className="text-muted-foreground">
					{owed_to_me && i_owe
						? `${formatCurrency(owed_to_me)} in · ${formatCurrency(i_owe)} out`
						: i_owe
							? "You owe"
							: "Owes you"}
				</span>
			</span>
		</button>
	)
}
