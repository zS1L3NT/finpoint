// Owns: what the tools that change something share: adding the change to those waiting, the hints that say
// how risky each is, and the kinds of input and money several take.
// Invariants: a tool only builds core's input; core checks it and the change waits in Drive for Finpoint;
// text sent back as it was read keeps the numbers that were masked in it.

import { z } from "zod"
import type { Write } from "@/core/changes"
import { CURRENCIES, type Currency, type Money } from "@/core/currencies"
import type { OperationInputs, OperationName } from "@/core/operations"
import { ToolError } from "@/mcp/failures"
import type { Privacy } from "@/mcp/privacy"
import { type Call, idInput, moneyInput } from "@/mcp/tool"
import { prepareChange, type View } from "@/mcp/workspace"

export const WAITS = "The change waits in the user's Google Drive until Finpoint next syncs."

export const ADDS = {
	readOnlyHint: false,
	destructiveHint: false,
	idempotentHint: false,
	openWorldHint: false,
}
export const OVERWRITES = { ...ADDS, destructiveHint: true, idempotentHint: true }

export const text = (longest: number) => z.string().max(longest)

export const nameInput = text(100)

export const accountInput = idInput.describe("The Account's reference, from list_accounts.")

export const currencyInput = z.enum(CURRENCIES.map(({ code }) => code))

export const moneyFields = {
	amount: moneyInput.describe("In the base currency. Negative for money out."),
	currency: currencyInput.describe(
		"Only when paid in another currency. Never convert an amount yourself: ask.",
	),
	native_amount: moneyInput.describe("The amount in `currency`, with the same sign."),
}

export const datetimeInput = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use yyyy-MM-ddTHH:mm.")
	.describe("The user's local time, yyyy-MM-ddTHH:mm.")

/** A stored time as `datetimeInput` takes it. */
export const typedTime = (stored: string) => stored.replace(" ", "T")

/** Money in the base currency names no currency. */
export const moneyOf = ({ amount, currency, native_amount }: Money, base: Currency): Money =>
	currency === undefined || currency === base ? { amount } : { amount, currency, native_amount }

export const editedMoney = (edit: Partial<Money>, stored: Money, base: Currency) =>
	moneyOf(
		{
			amount: edit.amount ?? stored.amount,
			currency: edit.currency ?? stored.currency,
			native_amount: edit.native_amount ?? stored.native_amount,
		},
		base,
	)

export const restored = <Text extends string | null>(
	privacy: Privacy,
	edited: Text | undefined,
	stored: Text,
) => (edited === undefined ? stored : edited && privacy.restore(edited, stored ?? ""))

export function checkNamesAField(edit: object) {
	if (!Object.values(edit).some(value => value !== undefined))
		throw new ToolError("Give at least one field to change.")
}

/** Adds the change to those waiting, unless `show` refuses what it does, and answers with what it shows. */
export async function change<Name extends OperationName>(
	{ drive, view }: Call,
	operation: Name,
	input: OperationInputs[Name],
	show: (change: { write: Write; rows: View["rows"] }) => object,
) {
	const { id, save, ...left } = prepareChange(view, operation, input)
	const shown = show(left)
	await save(drive)
	view.waiting.push(id)
	return { change_id: id, status: "waiting for Finpoint to sync", ...shown }
}

/** The id of the one row a create adds to a table. */
export const createdId = (
	{ put }: Write,
	table: "records" | "statements" | "accounts" | "budgets",
) => put[table]?.[0]?.id ?? ""
