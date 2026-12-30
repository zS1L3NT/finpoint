// Client-side route paths.
// Keep all route strings in one place so pages/components never hardcode URLs.

export const pathDashboard = (query?: Record<string, string | undefined>) => withQuery("/", query)
export const pathImporter = () => "/importer"
export const pathAllocator = (query?: Record<string, string | undefined>) =>
	withQuery("/allocator", query)
export const pathAllocatorPending = (query?: Record<string, string | undefined>) =>
	withQuery("/allocator/pending", query)
export const pathAllocatorDuplicates = (query?: Record<string, string | undefined>) =>
	withQuery("/allocator/duplicates", query)
export const pathStatements = (query?: Record<string, string | undefined>) =>
	withQuery("/statements", query)
// Statements and Records have no pages of their own: these open one in a preview over its list.
export const pathStatement = (id: string) => pathStatements({ statement: id })
export const pathAccounts = (query?: Record<string, string | undefined>) =>
	withQuery("/accounts", query)
export const pathAccount = (id: string) => `/accounts/${id}`
export const pathRecords = (query?: Record<string, string | undefined>) =>
	withQuery("/records", query)
export const pathRecord = (id: string) => pathRecords({ record: id })
export const pathBudgets = (query?: Record<string, string | undefined>) =>
	withQuery("/budgets", query)
export const pathBudget = (id: string) => `/budgets/${id}`
export const pathStatementRules = (query?: Record<string, string | undefined>) =>
	withQuery("/statement-rules", query)
export const pathCategories = () => "/categories"
export const pathDataSettings = () => "/sync"
export const pathSettings = () => "/settings"
/** Where an AI app sends the user to agree. */
export const pathConnect = () => "/connect"
export const pathPrivacy = () => "/privacy"
export const pathTerms = () => "/terms"

function withQuery(path: string, query?: Record<string, string | undefined>): string {
	if (!query) return path
	const params = new URLSearchParams()
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined && value !== "") params.set(key, value)
	}
	const suffix = params.toString()
	return suffix ? `${path}?${suffix}` : path
}
