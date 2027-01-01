"use client"

import DueDate from "@/components/due-date"
import ExpectedPaymentsSheet from "@/components/sheets/expected-payments-sheet"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useUrlParams } from "@/hooks/use-url-params"
import { classForCurrency, cn, formatCurrency, pluralize } from "@/lib/utils"
import { type PersonPayments, paymentTotals } from "@/logic/expected-payments"

/** What each person owes and is owed. The person whose sheet is open is in the URL (`expected`). */
export default function ExpectedPaymentsCard({
	people,
	description,
}: {
	people: PersonPayments[]
	description?: string
}) {
	const { setParams } = useUrlParams()
	const totals = paymentTotals(people.flatMap(({ payments }) => payments))

	return (
		<>
			{people.length ? (
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							Expected Payments
							{description && (
								<span className="text-xs font-normal text-muted-foreground">
									{description}
								</span>
							)}
						</CardTitle>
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
