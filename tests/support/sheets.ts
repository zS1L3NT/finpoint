import { expect, type Page } from "@playwright/test"
import { getScenario, IDS } from "./data"
import { imported } from "./editors"

/**
 * Opens the Pending queue with the fixture Pending Statement picked and only one import listed,
 * and returns that import's Replace button and the review it opens. `query` finds the import
 * when a test has renamed it.
 */
export async function openReplacementCandidate(
	page: Page,
	importId: string = imported.id,
	query?: string,
) {
	const description =
		query ??
		getScenario("populated").tables.statements.find(statement => statement.id === importId)
			?.description
	if (!description) throw new Error(`Missing import fixture ${importId}`)
	const params = new URLSearchParams({
		pending_statement_id: IDS.statements.pending,
		candidate_scope: "all",
		candidate_query: description,
	})
	await page.goto(`/allocator/pending?${params}`)
	const replace = page.getByRole("button", { name: "Replace", exact: true })
	await expect(replace).toHaveCount(1)
	const review = page.getByRole("dialog", { name: "Review Statement replacement", exact: true })
	return { replace, review }
}
