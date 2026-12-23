import { expect, test } from "bun:test"
import { inferRecordDatetime } from "@/logic/record-defaults"

/** A Statement as the Record editor passes it; index 0 is a row that carried its own time. */
const statement = (description: string, datetime = "2026-10-18 12:30", index = 0) => ({
	description,
	datetime,
	index,
})
const dateOf = (description: string, datetime?: string) =>
	inferRecordDatetime([statement(description, datetime)]).value

test("Record date: a bank date attached to a letter prefix in the description wins, without a time", () => {
	expect(
		inferRecordDatetime([
			statement("DEBIT PURCHASE xx-2563 FRESH LAUNDRY - NUS S28/09/26", "2026-09-30 00:00"),
		]),
	).toMatchObject({ value: "2026-09-28T00:00", source: "description", hasTime: false })
})

test("Record date: 17OCT, 17oct, dd/MM/yy and dd/MM/yyyy in a description all read as 17 October", () => {
	for (const description of ["CARD 17OCT", "CARD 17oct", "CARD 17/10/26", "CARD 17/10/2026"])
		expect(inferRecordDatetime([statement(description)])).toMatchObject({
			value: "2026-10-17T00:00",
			source: "description",
			hasTime: false,
		})
})

test("Record date: a time written after the description date is kept", () => {
	for (const description of [
		"SHOP 17OCT 14:25",
		"SHOP 17/10/26 14:25:30",
		"SHOP 17/10/2026T14:25",
	])
		expect(inferRecordDatetime([statement(description)])).toMatchObject({
			value: "2026-10-17T14:25",
			source: "description",
			hasTime: true,
		})
})

test("Record date: an impossible, malformed or implausible description date falls back to the Statement's", () => {
	// 32nd, 31 Feb, 29 Feb in a non-leap year, digit runs too long, a day after the Statement,
	// a year far back, and one a whole year early.
	for (const description of [
		"32/10/26",
		"31/02/26",
		"29FEB",
		"117/10/26",
		"17/10/266",
		"19/10/26",
		"01/01/99",
		"CARD 17/10/25",
	])
		expect(dateOf(description)).toBe("2026-10-18T12:30")
})

test("Record date: every candidate is tried after an invalid one, and the earliest valid one wins", () => {
	expect(dateOf("32/10/26 17/10/26 16OCT")).toBe("2026-10-16T00:00")
})

test("Record date: a yearless date rolls back across New Year, and a real leap day is accepted", () => {
	expect(dateOf("CARD 31DEC", "2027-01-02 00:00")).toBe("2026-12-31T00:00")
	expect(dateOf("CARD 29/02/24", "2024-03-01 00:00")).toBe("2024-02-29T00:00")
	// Rolling 29 FEB back into 2023 must not turn it into 28 February.
	expect(dateOf("29FEB", "2024-01-15 09:00")).toBe("2024-01-15T09:00")
})

test("Record date: across several Statements the earliest one with a time wins, even over an earlier date-only one", () => {
	expect(
		inferRecordDatetime([
			statement("IDT", "2026-12-23 00:00", 1),
			statement("Top Up", "2026-12-23 07:47"),
		]),
	).toEqual({
		value: "2026-12-23T07:47",
		source: "statement",
		hasTime: true,
		dates: ["2026-12-23"],
		times: ["07:47"],
	})
	expect(
		inferRecordDatetime([
			statement("17/10/26 14:25"),
			statement("SHOP", "2026-10-15 00:00", 2),
		]),
	).toMatchObject({ value: "2026-10-17T14:25", source: "description", hasTime: true })
	expect(
		inferRecordDatetime([statement("SHOP", "2026-10-15 09:00"), statement("16/10/26 08:10")]),
	).toMatchObject({ value: "2026-10-15T09:00", source: "statement", hasTime: true })
	expect(
		inferRecordDatetime([
			statement("SHOP", "2026-10-16 00:00", 1),
			statement("SHOP", "2026-10-15 00:00", 2),
		]),
	).toMatchObject({ value: "2026-10-15T00:00", hasTime: false })
})

test("Record date: every distinct date and clock time is offered in order, and midnight is not a time", () => {
	expect(
		inferRecordDatetime([
			statement("SHOP", "2026-10-16 07:47"),
			statement("SHOP", "2026-10-16 06:30"),
			statement("SHOP", "2026-10-15 09:00"),
			statement("SHOP", "2026-10-15 07:47"),
			statement("SHOP", "2026-10-14 00:00"),
		]),
	).toMatchObject({
		value: "2026-10-15T07:47",
		dates: ["2026-10-14", "2026-10-15", "2026-10-16"],
		times: ["06:30", "07:47", "09:00"],
	})
	expect(inferRecordDatetime([])).toMatchObject({ dates: [], times: [] })
})

test("Record date: no Statements, or none with a valid date, leaves the field empty", () => {
	expect(inferRecordDatetime([]).value).toBe("")
	expect(dateOf("17/10/26", "invalid")).toBe("")
})

test("Record date: a date-only Statement claims no time, but a timed Statement at midnight does", () => {
	expect(inferRecordDatetime([statement("SHOP", "2026-10-18 00:00", 3)])).toMatchObject({
		value: "2026-10-18T00:00",
		source: "statement",
		hasTime: false,
	})
	expect(inferRecordDatetime([statement("SHOP", "2026-10-18 00:00")])).toMatchObject({
		value: "2026-10-18T00:00",
		source: "statement",
		hasTime: true,
	})
	expect(inferRecordDatetime([statement("17/10/26", "2026-10-18 12:30")]).hasTime).toBe(false)
})
