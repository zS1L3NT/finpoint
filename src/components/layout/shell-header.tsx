"use client"

import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import AppHeader from "@/components/layout/app-header"
import { useMonthParams } from "@/hooks/use-month-params"
import {
	pathAccounts,
	pathAllocator,
	pathBudgets,
	pathCategories,
	pathDashboard,
	pathDataSettings,
	pathImporter,
	pathPrivacy,
	pathRecords,
	pathSettings,
	pathStatementRules,
	pathStatements,
	pathTerms,
} from "@/routes"

const TITLES: { match: (pathname: string) => boolean; title: string }[] = [
	{ match: pathname => pathname === pathDashboard(), title: "Dashboard" },
	{ match: pathname => pathname.startsWith(`${pathRecords()}/`), title: "Record" },
	{ match: pathname => pathname.startsWith(pathRecords()), title: "Records" },
	{ match: pathname => pathname.startsWith(`${pathStatements()}/`), title: "Statement" },
	{ match: pathname => pathname.startsWith(pathStatements()), title: "Statements" },
	{ match: pathname => pathname.startsWith(`${pathAccounts()}/`), title: "Account" },
	{ match: pathname => pathname.startsWith(pathAccounts()), title: "Accounts" },
	{ match: pathname => pathname.startsWith(`${pathBudgets()}/`), title: "Budget" },
	{ match: pathname => pathname.startsWith(pathBudgets()), title: "Budgets" },
	{ match: pathname => pathname.startsWith(pathStatementRules()), title: "Statement Rules" },
	{ match: pathname => pathname.startsWith(pathCategories()), title: "Categories" },
	{ match: pathname => pathname.startsWith(pathImporter()), title: "Importer" },
	{ match: pathname => pathname.startsWith(pathAllocator()), title: "Workflows" },
	{ match: pathname => pathname.startsWith(pathDataSettings()), title: "Data" },
	{ match: pathname => pathname.startsWith(pathSettings()), title: "Settings" },
	{ match: pathname => pathname.startsWith(pathPrivacy()), title: "Privacy Policy" },
	{ match: pathname => pathname.startsWith(pathTerms()), title: "Terms of Service" },
]

function DashboardTabTitle() {
	const { date } = useMonthParams()
	const tabTitle = `${date.toFormat("MMM yyyy")} Overview · Finpoint`
	const [seenTitle, setSeenTitle] = useState(tabTitle)
	const [monthChanged, setMonthChanged] = useState(false)
	if (seenTitle !== tabTitle) {
		setSeenTitle(tabTitle)
		setMonthChanged(true)
	}

	// Set imperatively and only here: the root metadata deliberately has no title, since Next
	// re-applies a metadata title over this one on every client navigation.
	useEffect(() => {
		document.title = tabTitle
	}, [tabTitle])

	// Next announces the routes it commits; a month change only edits the address, so say it here.
	return monthChanged ? (
		<p role="alert" className="sr-only">
			{tabTitle}
		</p>
	) : null
}

function PageTabTitle({ title }: { title: string }) {
	const tabTitle = `${title} · Finpoint`

	useEffect(() => {
		document.title = tabTitle
	}, [tabTitle])

	return null
}

export default function ShellHeader() {
	const pathname = usePathname()
	const title = TITLES.find(entry => entry.match(pathname))?.title ?? "Page not found"

	return (
		<>
			{pathname === pathDashboard() ? <DashboardTabTitle /> : <PageTabTitle title={title} />}
			<AppHeader title={title} />
		</>
	)
}
