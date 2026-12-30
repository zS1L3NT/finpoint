// Owns: the tools that change Statements and Accounts.
// Invariants: an Account is named by its reference, and an answer shows the reference it has once the change
// is made; an edit keeps every field it does not name, each currency's balance included.

import { z } from "zod"
import type { AccountRow } from "@/core/rows"
import { isReadOnly } from "@/core/statements"
import {
	ADDS,
	accountInput,
	change,
	checkNamesAField,
	createdId,
	currencyInput,
	datetimeInput,
	editedMoney,
	moneyFields,
	moneyOf,
	nameInput,
	OVERWRITES,
	restored,
	text,
	typedTime,
	WAITS,
} from "@/mcp/changes"
import { ToolError } from "@/mcp/failures"
import { privacyOf } from "@/mcp/privacy"
import { accountAnswer, statementAnswer } from "@/mcp/read-tools"
import { showAccount } from "@/mcp/shown"
import { type Call, defineTool, idInput, missing, moneyInput } from "@/mcp/tool"

const kindOf = ({ origin }: AccountRow) => (origin === "manual" ? "Manual" : "Imported")

const WITH_ARTICLE = { Manual: "a Manual", Imported: "an Imported" }

function accountNamed({ view, privacy }: Call, reference: string) {
	const id = privacy.accountId(reference)
	const account = view.rows.accounts.find(account => account.id === id)
	if (!account) throw missing("Account")
	return account
}

/** The Account a new or moved Statement goes to, or a refusal that says what is wrong with it. */
export function openAccount(call: Call, reference: string, kind?: ReturnType<typeof kindOf>) {
	const account = accountNamed(call, reference)
	if (account.closed_at)
		throw new ToolError(
			"account: This Account is closed. It can be reopened in update_account.",
		)
	if (kind && kindOf(account) !== kind)
		throw new ToolError(`account: This needs ${WITH_ARTICLE[kind]} Account, which this is not.`)
	return account
}

/** The stored Statement, or a refusal when it is gone or read-only. */
export function editableStatement({ view }: Call, id: string) {
	const statement = view.rows.statements.find(statement => statement.id === id)
	if (!statement) throw missing("Statement")
	if (isReadOnly(view.rows, statement))
		throw new ToolError(
			"This Statement is read-only: the user's bank confirmed it, and it came from an import. Only Pending Statements and those on Manual Accounts can be edited or deleted. It can still be allocated to Records.",
		)
	return statement
}

const description = text(500).describe("As a bank statement would word it.")

const createStatement = defineTool({
	name: "create_statement",
	title: "Create Statement",
	description: `Adds a Statement by hand. On a Manual Account it is confirmed; on an Imported one it is Pending until the bank's own arrives. For a purchase from a Manual Account, create_record with its account makes both. ${WAITS}`,
	input: z.strictObject({
		account: accountInput,
		datetime: datetimeInput,
		description,
		amount: moneyFields.amount,
		currency: moneyFields.currency.optional(),
		native_amount: moneyFields.native_amount.optional(),
	}),
	annotations: ADDS,
	run({ account, datetime, description, ...money }, call) {
		const statement = {
			account_id: openAccount(call, account).id,
			datetime,
			description,
			...moneyOf(money, call.view.base),
		}
		return change(call, "statement.create", { statement }, ({ write, rows }) => ({
			statement: statementAnswer(call, createdId(write, "statements"), rows),
		}))
	},
})

const updateStatement = defineTool({
	name: "update_statement",
	title: "Edit Statement",
	description: `Changes the fields given of one Statement and keeps the rest, its Allocations included. Confirmed Statements from the bank are read-only. ${WAITS}`,
	input: z.strictObject({
		id: idInput.describe("The Statement's id."),
		...z
			.strictObject({
				account: accountInput.describe("Moves it to another Account of the same kind."),
				datetime: datetimeInput,
				description,
				...moneyFields,
			})
			.partial().shape,
	}),
	annotations: OVERWRITES,
	run({ id, ...edit }, call) {
		checkNamesAField(edit)
		const { view, privacy } = call
		const stored = editableStatement(call, id)
		const own = view.rows.accounts.find(account => account.id === stored.account_id)
		const isMoving =
			edit.account !== undefined && privacy.accountId(edit.account) !== stored.account_id
		const statement = {
			account_id:
				isMoving && edit.account && own
					? openAccount(call, edit.account, kindOf(own)).id
					: stored.account_id,
			datetime: edit.datetime ?? typedTime(stored.datetime),
			description: restored(privacy, edit.description, stored.description),
			...editedMoney(edit, stored, view.base),
		}
		return change(call, "statement.update", { id, statement }, ({ rows }) => ({
			statement: statementAnswer(call, id, rows),
		}))
	},
})

const balances = {
	base_currency_balance: moneyInput.describe(
		"What it holds now in the base currency only, not total_balance. Negative when owed.",
	),
	other_currencies: z
		.array(
			z.strictObject({
				currency: currencyInput,
				native_amount: moneyInput.describe("The balance in `currency`."),
				amount: moneyInput.describe(
					"What that cost in the base currency, with the same sign. Ask the user, never convert.",
				),
			}),
		)
		.max(20)
		.describe("Its balance now in each other currency given."),
}

const createAccount = defineTool({
	name: "create_account",
	title: "Create Manual Account",
	description: `Creates a Manual Account, such as a cash wallet, which the user keeps by hand. Imported Accounts only come from the Importer in Finpoint. The other Accounts' references can change, so the answer lists them all. ${WAITS}`,
	input: z.strictObject({
		name: nameInput.describe("Such as Cash."),
		base_currency_balance: balances.base_currency_balance.default(0),
		other_currencies: balances.other_currencies.default([]),
	}),
	annotations: ADDS,
	run: ({ name, base_currency_balance, other_currencies }, call) =>
		change(
			call,
			"account.create",
			{ account: { name, balance: base_currency_balance, currencies: other_currencies } },
			({ write, rows }) => ({
				account: accountAnswer(call, createdId(write, "accounts"), rows),
				accounts: rows.accounts.map(row => showAccount(row, privacyOf(rows.accounts))),
			}),
		),
})

const updateAccount = defineTool({
	name: "update_account",
	title: "Edit Account",
	description: `Renames, closes or reopens an Account, or corrects its balance. Only what is given changes: other currencies keep their balances, and Statements stay as they are. ${WAITS}`,
	input: z.strictObject({
		account: accountInput,
		name: nameInput.optional().describe("Its new name."),
		is_closed: z
			.boolean()
			.optional()
			.describe("true closes it, keeping its Statements and balance. false reopens it."),
		base_currency_balance: balances.base_currency_balance.optional(),
		other_currencies: balances.other_currencies.optional(),
	}),
	annotations: OVERWRITES,
	run({ account: reference, ...edit }, call) {
		checkNamesAField(edit)
		const stored = accountNamed(call, reference)
		const { id } = stored
		const entered = new Set(edit.other_currencies?.map(({ currency }) => currency))
		const kept = (stored.opening_currencies ?? []).filter(held => !entered.has(held.currency))
		const account = {
			name: restored(call.privacy, edit.name, stored.name),
			closed: edit.is_closed ?? stored.closed_at !== null,
			balance: edit.base_currency_balance,
			currencies: edit.other_currencies && [
				...kept.map(({ currency }) => ({ currency })),
				...edit.other_currencies,
			],
		}
		return change(call, "account.update", { id, account }, ({ rows }) => ({
			account: accountAnswer(call, id, rows),
		}))
	},
})

export const ACCOUNT_TOOLS = [createStatement, updateStatement, createAccount, updateAccount]
