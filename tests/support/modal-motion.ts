import type { Page } from "@playwright/test"
import { expectModalEntrance, expectModalExit } from "./motion"

/**
 * Opens and closes a modal twice: with motion it must enter and exit through rendered frames
 * over a fading backdrop; under reduced motion it must appear and leave without moving.
 * Tag the test @motion and annotate it { type: "modal", description: "<source file>" }; the
 * modals check in scripts/check-tests.ts needs both.
 */
export async function expectModalMotion(
	page: Page,
	selector: string,
	{ open, close }: { open: () => Promise<unknown>; close: () => Promise<unknown> },
) {
	for (const reducedMotion of ["no-preference", "reduce"] as const) {
		await page.emulateMedia({ reducedMotion })
		await expectModalEntrance(page, selector, open)
		await expectModalExit(page, selector, close)
	}
}
