import { expect, test } from "../support/browser"
import { expectModalMotion } from "../support/modal-motion"

test("Account editor: opens and closes with motion, and without movement under reduced motion", {
	tag: "@motion",
	annotation: { type: "modal", description: "src/components/dialogs/account.tsx" },
}, async ({ page }) => {
	await page.goto("/accounts")
	const rename = page.getByRole("button", { name: "Rename Everyday Savings" })
	await expect(rename).toBeVisible()
	await expectModalMotion(page, '[role="dialog"]', {
		open: () => rename.click(),
		close: () => page.keyboard.press("Escape"),
	})
})
