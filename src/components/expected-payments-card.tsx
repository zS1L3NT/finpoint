"use client"

import { useState } from "react"
import DueDate from "@/components/due-date"
import { UiIcon as IconifyIcon } from "@/components/icon"
import ExpectedPaymentsSheet from "@/components/sheets/expected-payments-sheet"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useUrlParams } from "@/hooks/use-url-params"
import { classForCurrency, cn, formatCurrency, pluralize } from "@/lib/utils"
import { type PersonPayments, paymentTotals } from "@/logic/expected-payments"

const VISIBLE_PEOPLE = 4

export default function ExpectedPaymentsCard({
	people,
	allMonths = false,
}: {
	people: PersonPayments[]
	allMonths?: boolean
}) {
	const { setParams } = useUrlParams()
	const [expanded, setExpanded] = useState(false)
	const { owed_to_me, i_owe, net } = paymentTotals(people.flatMap(group => group.payments))
	const both = owed_to_me > 0 && i_owe > 0
	const largest = people.reduce((max, group) => Math.max(max, group.owed_to_me + group.i_owe), 0)
	return (
		<>
			{people.length ? (
				<Card className="min-w-0">
					<CardHeader>
						<CardTitle>Expected Payments</CardTitle>
						{allMonths ? (
							<CardAction>
								<span className="text-xs text-muted-foreground">All months</span>
							</CardAction>
						) : null}
					</CardHeader>
					<CardContent className="grid gap-4 lg:grid-cols-[minmax(13rem,1fr)_2fr] lg:gap-6">
						<div className="grid content-start gap-3 tabular-nums lg:gap-5">
							<dl className="flex items-baseline justify-between gap-2 lg:grid lg:gap-0.5">
								<dt className="text-muted-foreground">
									{both ? "Net" : i_owe ? "You owe" : "Owed to you"}
								</dt>
								<dd
									className={cn(
										"text-xl font-semibold tracking-tight lg:text-3xl",
										classForCurrency(net),
									)}
								>
									{both && net > 0 ? "+" : ""}
									{formatCurrency(both ? net : Math.abs(net))}
								</dd>
							</dl>
							{both && (
								<div className="grid gap-2">
									<div
										className="flex h-2 gap-0.5 overflow-hidden rounded-full"
										aria-hidden="true"
									>
										<span
											className="min-w-1 bg-creative"
											style={{ flex: owed_to_me }}
										/>
										<span
											className="min-w-1 bg-destructive"
											style={{ flex: i_owe }}
										/>
									</div>
									<dl className="grid grid-cols-2 gap-3 lg:grid-cols-1 lg:gap-2">
										{(
											[
												["Owed to you", owed_to_me],
												["You owe", -i_owe],
											] as const
										).map(([label, amount]) => (
											<div
												key={label}
												className="flex flex-wrap justify-between gap-x-1"
											>
												<dt className="text-muted-foreground">{label}</dt>
												<dd
													className={cn(
														"font-medium",
														classForCurrency(amount),
													)}
												>
													{formatCurrency(Math.abs(amount))}
												</dd>
											</div>
										))}
									</dl>
								</div>
							)}
						</div>
						<div className="min-w-0 border-t pt-2 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
							<ul className="-mx-2 divide-y divide-border/60">
								{(expanded ? people : people.slice(0, VISIBLE_PEOPLE)).map(
									group => (
										<li key={group.person}>
											<PersonRow
												group={group}
												largest={largest}
												onOpen={() =>
													setParams(
														{ expected: group.person },
														{ urgent: true },
													)
												}
											/>
										</li>
									),
								)}
							</ul>
							{people.length > VISIBLE_PEOPLE && (
								<Button
									variant="ghost"
									className="mt-1 w-full"
									aria-expanded={expanded}
									onClick={() => setExpanded(!expanded)}
								>
									{expanded ? "Show fewer" : `Show all ${people.length} people`}
									<IconifyIcon
										icon={
											expanded ? "lucide:chevron-up" : "lucide:chevron-down"
										}
									/>
								</Button>
							)}
						</div>
					</CardContent>
				</Card>
			) : null}
			<ExpectedPaymentsSheet people={people} />
		</>
	)
}

function PersonRow({
	group,
	largest,
	onOpen,
}: {
	group: PersonPayments
	largest: number
	onOpen: () => void
}) {
	const { person, net, payments, owed_to_me, i_owe } = group
	const due = payments[0]?.due_date
	const initials = person
		.split(/\s+/)
		.slice(0, 2)
		.map(word => word[0])
		.join("")
		.toUpperCase()
	return (
		<button
			type="button"
			aria-haspopup="dialog"
			onClick={onOpen}
			className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-2 text-left transition-colors duration-150 ease-out hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted sm:grid-cols-[auto_minmax(0,1fr)_minmax(4rem,1fr)_8.25rem]"
		>
			<span
				className="grid size-8 place-items-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
				aria-hidden="true"
			>
				{initials}
			</span>
			<span className="grid min-w-0">
				<span className="truncate text-sm font-medium">{person}</span>
				<span className="truncate text-xs text-muted-foreground">
					{pluralize(payments.length, "payment")}
					{due && (
						<>
							{" "}
							· <DueDate date={due} />
						</>
					)}
				</span>
			</span>
			<span
				className="hidden h-1.5 overflow-hidden rounded-full bg-muted sm:flex"
				aria-hidden="true"
			>
				{owed_to_me > 0 && (
					<span
						className="min-w-1 rounded-full bg-creative/80"
						style={{ width: `${(100 * owed_to_me) / largest}%` }}
					/>
				)}
				{i_owe > 0 && (
					<span
						className="min-w-1 rounded-full bg-destructive/80"
						style={{ width: `${(100 * i_owe) / largest}%` }}
					/>
				)}
			</span>
			<span className="grid justify-items-end tabular-nums">
				<span className={cn("text-sm font-medium", classForCurrency(net))}>
					{net > 0 ? "+" : ""}
					{formatCurrency(net)}
				</span>
				{owed_to_me && i_owe ? (
					<span className="text-right text-[0.6875rem] text-muted-foreground">
						+{formatCurrency(owed_to_me)} · {formatCurrency(-i_owe)}
					</span>
				) : null}
			</span>
		</button>
	)
}
