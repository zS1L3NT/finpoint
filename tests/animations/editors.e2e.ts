import type { Page } from "@playwright/test"
import { expectPointerCursor } from "../support/assertions"
import { IDS, learnedCoffee, statementRules } from "../support/data"
import {
	account,
	budget,
	chooseCategory,
	longText,
	openEditor,
	pending,
	pickOption,
	record,
} from "../support/editors"
import { expect, seedWorkspace, test } from "../support/fixtures"
import {
	expectModalExit,
	expectPopupEntrance,
	expectReducedRowMovement,
	sampleVisibleRowAnimations,
} from "../support/motion"

// Each opening is its own step in the shared entrance test below: a motion
// failure aborts later openings fail-fast, so entrance regressions surface
// one editor at a time in step order.
const editors = [
	{
		name: "Account editor",
		route: "/accounts",
		trigger: `Rename ${account.name}`,
		title: "Edit Account",
		field: "Name",
		value: account.name,
	},
	{
		name: "Budget creator",
		route: "/budgets",
		trigger: "New Budget",
		title: "Create Budget",
		field: "Name",
		value: "",
	},
	{
		name: "Budget editor",
		route: `/budgets/${budget.id}`,
		trigger: "Edit Budget",
		title: "Edit Budget",
		field: "Name",
		value: budget.name,
	},
	{
		name: "Category creator",
		route: "/categories",
		trigger: "Create Category",
		title: "Create Category",
		field: "Name",
		value: "",
	},
	{
		name: "Category editor",
		route: "/categories",
		trigger: "Edit Groceries",
		title: "Edit Category",
		field: "Name",
		value: "Groceries",
	},
	{
		name: "Monthly Budget creator",
		route: "/?month=October&year=2026",
		trigger: "New",
		title: "Create monthly budget",
		field: "Name",
		value: "",
	},
	{
		name: "Monthly Budget editor",
		route: "/?month=October&year=2026",
		trigger: "Edit Daily",
		title: "Edit Daily",
		field: "Name",
		value: "Daily",
	},
	{
		name: "Pending Statement creator",
		route: "/statements",
		trigger: "Create Pending Statement",
		title: "Create Pending Statement",
		field: "Description",
		value: "",
	},
	{
		name: "Pending Statement editor",
		route: "/statements",
		preview: { name: "Statement", href: `/statements?statement=${pending.id}` },
		trigger: "Edit",
		title: "Edit Pending Statement",
		field: "Description",
		value: pending.description,
	},
	{
		name: "Record creator",
		route: "/records",
		trigger: "Create Pending Record",
		title: "Create New Record",
		field: "Title",
		value: "",
	},
	{
		name: "Record editor",
		route: "/records",
		preview: { name: "Record", href: `/records?record=${record.id}` },
		trigger: "Edit",
		title: "Edit Record",
		field: "Title",
		value: record.title,
	},
	{
		name: "Statement rule creator",
		route: "/statement-rules",
		trigger: "New rule",
		title: "New rule",
		field: "Name",
		value: "",
	},
	{
		name: "Statement rule editor",
		route: "/statement-rules",
		trigger: "Edit Starbucks coffee",
		title: "Edit rule",
		field: "Name",
		value: "Starbucks coffee",
	},
]

type Editor = (typeof editors)[number]

/**
 * A Record or Statement editor is its preview's Edit: the form swaps in place, so the popup
 * that enters and exits is the preview's, opened from its row.
 */
function previewOf(editor: Editor) {
	return "preview" in editor ? editor.preview : undefined
}

async function openPreview(page: Page, href: string) {
	await page.locator(`main a[href="${href}"]`).filter({ visible: true }).first().click()
}

test("editor popups: every create and update dialog enters as a whole", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	test.setTimeout(150_000)
	void workspace
	for (const editor of editors) {
		// The rule dialogs need seeded rules; earlier steps run rule-free so
		// late rule suggestions cannot disturb their whole-popup invariants.
		if (editor.name === "Statement rule creator")
			await seedWorkspace(page, "populated", { statement_rules: statementRules() })
		await test.step(`${editor.name}: popup enters as a whole`, async () => {
			void workspace
			await page.goto(editor.route)
			const preview = previewOf(editor)
			if (preview) {
				await expectPopupEntrance(page, () => openPreview(page, preview.href))
				const edit = page.getByRole("button", { name: editor.trigger, exact: true })
				await expectPointerCursor(edit)
				await edit.click()
				await expect(
					page
						.getByRole("dialog", { name: editor.title, exact: true })
						.getByLabel(editor.field, { exact: true }),
				).toHaveValue(editor.value)
				return
			}
			const trigger = page.getByRole("button", { name: editor.trigger, exact: true })
			await expectPointerCursor(trigger)
			const children = await sampleVisibleRowAnimations(
				page,
				'[data-slot="dialog-content"] [data-slot="field"], [data-slot="dialog-content"] div.overflow-hidden',
				() =>
					expectPopupEntrance(
						page,
						() => trigger.click(),
						// The rule preview lists matches from a live query, so it fills in after opening.
						editor.name === "Statement rule editor"
							? '[data-slot="dialog-content"] aside ul'
							: undefined,
					),
			)
			for (const child of children) {
				expect(
					Math.min(...child.frames.map(frame => frame.opacity)),
					`${child.text}: initial fields must not separately fade`,
				).toBeGreaterThan(0.99)
			}
		})
	}
})

test("Monthly Budget editor: inherited amount reveals smoothly after override action", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	void workspace
	const dialog = await openEditor(page, "/?month=October&year=2026", "Edit Daily", "Edit Daily")
	// The amount section mounts after the amount-source live query resolves.
	await expect(dialog.getByText("Amount for October 2026", { exact: true })).toBeVisible()
	await dialog
		.getByRole("group", { name: "Amount rule", exact: true })
		.getByRole("radio", { name: "Default", exact: true })
		.check()
	await expect(dialog.getByLabel("Monthly amount", { exact: true })).toHaveCount(0)
	const samples = await sampleVisibleRowAnimations(
		page,
		'[data-slot="dialog-content"] div.overflow-hidden:has(#monthly-budget-amount)',
		() =>
			dialog
				.getByRole("group", { name: "Amount rule", exact: true })
				.getByRole("radio", { name: "Override one month", exact: true })
				.check(),
	)
	await expect(dialog.getByLabel("Monthly amount", { exact: true })).toBeVisible()
	expect(samples.length).toBe(1)
	const frames = samples[0]?.frames ?? []
	expect(
		frames.length,
		"Conditional amount wrapper is sampled over multiple frames",
	).toBeGreaterThan(2)
	if (!(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches))) {
		expect(
			Math.min(...frames.map(frame => frame.opacity)),
			"Newly revealed amount fades in after action",
		).toBeLessThan(0.95)
		expect(frames.at(-1)?.opacity).toBeGreaterThan(0.99)
	}
})

test("Record creator: the pending status changes in place without resizing", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	test.setTimeout(90_000)
	void workspace
	for (const amount of ["-12.34", "0"]) {
		await test.step(`Record creator: the pending status changes in place without resizing for amount ${amount}`, async () => {
			void workspace
			const text = `${longText}(${amount})`
			const dialog = await openEditor(
				page,
				"/records",
				"Create Pending Record",
				"Create New Record",
			)
			await dialog.getByLabel("Title", { exact: true }).fill(text)
			await dialog.getByLabel("Description", { exact: true }).fill(longText)
			await dialog.getByLabel("Amount", { exact: true }).fill(amount)
			// A fresh creator defaults to no date; typing a time stamps today at that time.
			await dialog.locator("#datetime-time").fill("12:00")
			await chooseCategory(page, dialog)
			// The trigger shows the Category's default value, with where it comes from under it.
			await expect(dialog.getByLabel("Treatment", { exact: true })).toHaveText("Spending")
			await expect(
				dialog
					.getByLabel("Treatment", { exact: true })
					.locator('xpath=ancestor::*[@data-slot="field"][1]'),
			).toContainText(/Set by |Category default/)
			// The trigger shows the Category's default value, with where it comes from under it.
			await expect(dialog.getByLabel("Monthly budget", { exact: true })).toHaveText("Daily")
			await expect(
				dialog
					.getByLabel("Monthly budget", { exact: true })
					.locator('xpath=ancestor::*[@data-slot="field"][1]'),
			).toContainText(/Set by |Category default/)
			// The status line under Amount is always there: the amount changes its words in place,
			// so the creator never grows, shrinks or animates a line in or out as the user types.
			const mismatch = dialog.getByText(
				"This Record stays Pending until its amount equals its Allocations.",
			)
			const status = dialog.getByRole("status").filter({ hasText: "No Statements allocated" })
			await expect(status).toHaveCount(1)
			await status.evaluate(element => {
				element.setAttribute("data-original", "")
			})
			const height = () =>
				dialog.evaluate(element => Math.round(element.getBoundingClientRect().height))
			const before = await height()
			const expectInPlace = async (value: string, pending: boolean) => {
				const samples = await sampleVisibleRowAnimations(
					page,
					'[data-slot="dialog-content"] [role="status"]',
					() => dialog.getByLabel("Amount", { exact: true }).fill(value),
				)
				if (pending) await expect(mismatch).toHaveCount(1)
				else await expect(mismatch).toHaveCount(0)
				// The same element, never remounted, and it never fades.
				await expect(dialog.locator("[role=status][data-original]")).toHaveCount(1)
				for (const sample of samples)
					expect(
						Math.min(...sample.frames.map(frame => frame.opacity)),
						"the status line does not fade",
					).toBeGreaterThan(0.99)
				expect(await height(), "the creator keeps its height").toBe(before)
			}
			if (amount === "0") {
				await expect(mismatch).toHaveCount(0)
				await expectInPlace("-12.34", true)
				await expectInPlace("0", false)
			} else {
				await expect(mismatch).toHaveCount(1)
				await expectInPlace("0", false)
				await expectInPlace(amount, true)
			}
		})
	}
})

test("Record creator: an allocation card grows for its error without squashing", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	void workspace
	// A tall viewport keeps the allocation card on screen while it grows.
	const size = page.viewportSize() ?? { width: 1440, height: 900 }
	await page.setViewportSize({ width: size.width, height: 1400 })
	await page.goto("/allocator?select=1")
	const box = page.getByRole("checkbox", {
		name: `Select statement ${IDS.statements.unallocated[2]}`,
		exact: true,
	})
	await expect(box).toBeVisible()
	await box.click()
	await page.getByRole("button", { name: "Create Record", exact: true }).click()
	const dialog = page.getByRole("dialog", { name: "Create New Record", exact: true })
	await expect(dialog).toBeVisible()
	// Valid details let submission reach the allocation amount's own rule.
	await dialog.getByLabel("Title", { exact: true }).fill("Allocation error")
	await chooseCategory(page, dialog)
	await dialog.locator('[id="statements[0].amount"]').fill("0")
	const samples = await sampleVisibleRowAnimations(
		page,
		'[data-slot="dialog-content"] div:has(> [data-slot="card"] [id="statements[0].amount"])',
		() => dialog.getByRole("button", { name: "Create Record", exact: true }).click(),
	)
	await expect(dialog.getByText(/^The amount must be (positive|negative)\.$/)).toBeVisible()
	expect(samples).toHaveLength(1)
	const frames = samples[0]?.frames ?? []
	expect(
		(frames.at(-1)?.layoutHeight ?? 0) - (frames[0]?.layoutHeight ?? 0),
		"The error grows the card",
	).toBeGreaterThan(4)
	// Full layout animation would scale-correct the resize, squashing the card's text.
	const scales = frames.map(frame => {
		const values = /^matrix\(([^)]+)\)$/.exec(frame.transform)?.[1]?.split(",").map(Number)
		return values ? [values[0], values[3]] : [1, 1]
	})
	expect(
		scales.every(([x, y]) => Math.abs((x ?? 1) - 1) < 0.001 && Math.abs((y ?? 1) - 1) < 0.001),
		"Allocation card never scales while it grows",
	).toBe(true)
})

test("Record creator: learned chips rise in after the creator opens", {
	tag: ["@reduced-motion"],
}, async ({ page }) => {
	await seedWorkspace(page, "populated", {
		...learnedCoffee(),
		statement_rules: statementRules(),
	})
	// A tall viewport fits the whole creator, so every late chip occupies the
	// viewport while it enters.
	const size = page.viewportSize() ?? { width: 1440, height: 900 }
	await page.setViewportSize({ width: size.width, height: 1400 })
	await page.goto("/allocator?select=1")
	const box = page.getByRole("checkbox", {
		name: `Select statement ${IDS.statements.unallocated[2]}`,
		exact: true,
	})
	await expect(box).toBeVisible()
	await box.click()
	// Warm the creator once so route compile and live queries settle; the
	// sampled second opening then reveals chips promptly even under load.
	await page.getByRole("button", { name: "Create Record" }).click()
	const warm = page.getByRole("dialog", { name: "Create New Record" })
	await expect(warm).toBeVisible()
	await expect(warm.getByRole("button", { name: "Raffles Place", exact: true })).toHaveCount(1)
	await warm.getByRole("button", { name: "Close", exact: true }).click()
	await expect(warm).toHaveCount(0)
	const samples = await sampleVisibleRowAnimations(
		page,
		'[aria-label="Suggestions from past Records"] button',
		() => page.getByRole("button", { name: "Create Record" }).click(),
	)
	const late = samples
	expect(late.length, "the learned chips are all sampled").toBeGreaterThanOrEqual(3)
	if (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)) {
		expectReducedRowMovement(samples, 3)
	} else {
		for (const sample of late) {
			const frames = sample.frames
			expect(
				Math.min(...frames.map(frame => frame.opacity)),
				`${sample.text}: late content fades in`,
			).toBeLessThan(1)
			expect(
				frames.at(-1)?.opacity,
				`${sample.text}: late content settles visible`,
			).toBeGreaterThan(0.99)
			expect(
				frames.some(frame => frame.transform !== "none" || frame.translate !== "none"),
				`${sample.text}: late content rises with a translate on some frame`,
			).toBe(true)
		}
	}
	await test.info().attach("rule-suggestion-frames", {
		body: JSON.stringify(samples),
		contentType: "application/json",
	})
})

test("editor popups: every create and update dialog exits before removal and reopens", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	test.setTimeout(180_000)
	void workspace
	for (const editor of editors) {
		if (editor.name === "Statement rule creator")
			await seedWorkspace(page, "populated", { statement_rules: statementRules() })
		await test.step(`${editor.name}: closing animates popup and backdrop exits, and it reopens`, async () => {
			await page.goto(editor.route)
			const preview = previewOf(editor)
			if (preview) {
				const edit = page.getByRole("button", { name: editor.trigger, exact: true })
				await openPreview(page, preview.href)
				await edit.click()
				await page
					.getByRole("dialog", { name: editor.title, exact: true })
					.getByRole("button", { name: "Cancel", exact: true })
					.click()
				await expect(
					page.getByRole("dialog", { name: preview.name, exact: true }),
				).toBeVisible()
				await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1)
				await expectModalExit(page, '[data-slot="dialog-content"]', () =>
					page.keyboard.press("Escape"),
				)
				await expectPopupEntrance(page, () => openPreview(page, preview.href))
				await edit.click()
				await expect(
					page
						.getByRole("dialog", { name: editor.title, exact: true })
						.getByLabel(editor.field, { exact: true }),
				).toHaveValue(editor.value)
				await expectModalExit(page, '[data-slot="dialog-content"]', () =>
					page.keyboard.press("Escape"),
				)
				return
			}
			const trigger = page.getByRole("button", { name: editor.trigger, exact: true })
			await trigger.click()
			const dialog = page.getByRole("dialog", { name: editor.title, exact: true })
			await expect(dialog).toBeVisible()
			await expectModalExit(page, '[data-slot="dialog-content"]', () =>
				dialog.getByRole("button", { name: "Cancel", exact: true }).click(),
			)
			await expectPopupEntrance(
				page,
				() => trigger.click(),
				editor.name === "Statement rule editor"
					? '[data-slot="dialog-content"] aside ul'
					: undefined,
			)
			await expect(dialog.getByLabel(editor.field, { exact: true })).toHaveValue(editor.value)
			await expectModalExit(page, '[data-slot="dialog-content"]', () =>
				page.keyboard.press("Escape"),
			)
		})
	}
})

test("editor popups: saving every existing editor preserves its popup and backdrop exit", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	test.setTimeout(120_000)
	void workspace
	for (const editor of editors.filter(editor => editor.name.endsWith("editor"))) {
		if (editor.name === "Statement rule editor")
			await seedWorkspace(page, "populated", { statement_rules: statementRules() })
		await test.step(`${editor.name}: a save animates out, or swaps back to its preview in place`, async () => {
			await page.goto(editor.route)
			const preview = previewOf(editor)
			if (preview) await openPreview(page, preview.href)
			await page.getByRole("button", { name: editor.trigger, exact: true }).click()
			const dialog = page.getByRole("dialog", { name: editor.title, exact: true })
			await expect(dialog).toBeVisible()
			await expect(dialog.getByLabel(editor.field, { exact: true })).toHaveValue(editor.value)
			await dialog.getByLabel(editor.field, { exact: true }).fill(`${editor.value} motion`)
			await dialog.getByLabel(editor.field, { exact: true }).press("Tab")
			if (preview) {
				// Saving swaps the same popup back to the preview: nothing exits or remounts.
				const popup = await page.locator('[data-slot="dialog-content"]').elementHandle()
				await dialog.getByRole("button", { name: "Save changes", exact: true }).click()
				const shown = page.getByRole("dialog", { name: preview.name, exact: true })
				await expect(shown).toContainText(`${editor.value} motion`)
				await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1)
				expect(await popup?.evaluate(element => element.isConnected)).toBe(true)
				await expect(page.locator('[data-slot="dialog-content"]')).toHaveCSS("opacity", "1")
				// Deleting from the form is what removes it, and that exit animates.
				if (editor.name === "Record editor") {
					await shown.getByRole("button", { name: "Edit", exact: true }).click()
					const remove = dialog
						.getByRole("button", { name: "Delete", exact: true })
						.filter({ visible: true })
					await remove.click()
					await expectModalExit(page, '[data-slot="dialog-content"]', () =>
						dialog
							.getByRole("button", { name: "Yes, delete Record", exact: true })
							.filter({ visible: true })
							.click(),
					)
				}
				return
			}
			await expectModalExit(page, '[data-slot="dialog-content"]', () =>
				dialog.getByRole("button", { name: "Save changes", exact: true }).click(),
			)
		})
	}
})

test("editor popups: successful creation preserves every creator exit", {
	tag: ["@reduced-motion"],
}, async ({ page, workspace }) => {
	test.setTimeout(120_000)
	void workspace
	for (const editor of editors.filter(editor => editor.name.endsWith("creator"))) {
		await test.step(`${editor.name}: successful creation animates before removal`, async () => {
			await page.goto(editor.route)
			await page.getByRole("button", { name: editor.trigger, exact: true }).click()
			const dialog = page.getByRole("dialog", { name: editor.title, exact: true })
			await expect(dialog.getByLabel(editor.field, { exact: true })).toHaveValue("")
			await dialog.getByLabel(editor.field, { exact: true }).fill(`Motion ${editor.name}`)
			await dialog.getByLabel(editor.field, { exact: true }).press("Tab")
			if (editor.name === "Budget creator") {
				await dialog.getByLabel("Date range", { exact: true }).click()
				const calendar = page.locator('[data-slot="popover-content"]')
				await calendar
					.locator("button[data-day]")
					.filter({ hasNot: page.locator("[disabled]") })
					.first()
					.click()
				await calendar.getByRole("button", { name: "Apply", exact: true }).click()
			}
			if (editor.name === "Category creator") {
				await dialog.getByLabel("Icon", { exact: true }).fill("apple")
				await pickOption(page.getByRole("option", { name: "apple", exact: true }))
				await dialog.getByLabel("Colour", { exact: true }).fill("#123456")
			}
			if (editor.name === "Pending Statement creator")
				await dialog.getByLabel("Amount", { exact: true }).fill("-1")
			if (editor.name === "Record creator") {
				await chooseCategory(page, dialog)
				await dialog.locator("#datetime-time").fill("12:00")
			}
			if (editor.name === "Statement rule creator") {
				await dialog.getByLabel("Text to look for", { exact: true }).fill("motion")
				await dialog.getByLabel("Title", { exact: true }).fill("Motion rule")
				await dialog.getByLabel("Title", { exact: true }).press("Tab")
			}
			await expectModalExit(page, '[data-slot="dialog-content"]', () =>
				dialog.locator('button[type="submit"]').click(),
			)
		})
	}
})
