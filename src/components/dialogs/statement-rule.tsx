import { useLiveQuery } from "dexie-react-hooks"
import { useState } from "react"
import { toast } from "sonner"
import CategoryField from "@/components/form/category-field"
import LocationField from "@/components/form/location-field"
import PeopleField from "@/components/form/people-field"
import SelectField from "@/components/form/select-field"
import TextField from "@/components/form/text-field"
import { UiIcon } from "@/components/icon"
import { amountTone } from "@/components/table/record-columns"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogBody,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useSeed } from "@/hooks/use-seed"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import { TREATMENTS } from "@/lib/analytics"
import {
	cn,
	formatCurrency,
	formatDatetime,
	pluralize,
	selectableMonthlyBudgets,
} from "@/lib/utils"
import type { listMonthlyBudgets } from "@/logic/monthly-budgets"
import { recordCompletions } from "@/logic/records"
import {
	conditionPattern,
	deleteStatementRule,
	previewStatementRule,
	RULE_FIELDS,
	RULE_OPERATORS,
	type RuleInput,
	saveStatementRule,
} from "@/logic/statement-rules"
import { deleteFailureMessage } from "@/logic/validate"
import type {
	CategoryWithChildren,
	RuleActions,
	RuleCondition,
	RuleField,
	RuleValue,
} from "@/types"

/** A saved rule to edit, or a suggested draft (no id) to review before creating it. */
type Rule = RuleInput & { id?: string }

const UNSET = "unset"
const UNBUDGETED = "unbudgeted"
const PREVIEW_LIMIT = 50

export default function StatementRuleDialog({
	rule: ruleProp,
	categories,
	monthlyBudgets,
	isOpen,
	setIsOpen,
}: {
	rule: Rule | null
	categories: CategoryWithChildren[]
	monthlyBudgets: Awaited<ReturnType<typeof listMonthlyBudgets>>
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
}) {
	const completions = useLiveQuery(() => recordCompletions(), [])

	// Keep the last open rule so the title and fields hold still during the exit animation.
	const [snapshot, setSnapshot] = useState(ruleProp)
	if (isOpen && snapshot !== ruleProp) setSnapshot(ruleProp)
	const rule = isOpen ? ruleProp : snapshot

	const [name, setName] = useState("")
	const [mode, setMode] = useState<"all" | "any">("all")
	const [conditions, setConditions] = useState<(RuleCondition & { key: string })[]>([])
	const [actions, setActions] = useState<RuleActions>({})
	const { apiErrors, getApiFieldErrors, clearApiError, resetApiErrors, failSave } =
		useApiFormErrors()

	const { locked, run } = useSubmitLock(isOpen)

	// Seeds on open and for a different rule, not for a background write to the same one.
	useSeed(isOpen ? (rule ? (rule.id ?? "draft") : "new") : null, () => {
		setName(rule?.name ?? "")
		setMode(rule?.conditions.mode ?? "all")
		setConditions(
			(rule?.conditions.items ?? [{ operator: "contains", value: "" }]).map(c => ({
				...c,
				key: crypto.randomUUID(),
			})),
		)
		setActions(rule?.actions ?? {})
		resetApiErrors()
	})

	const input = {
		name,
		enabled: rule?.enabled ?? true,
		conditions: { mode, items: conditions.map(({ operator, value }) => ({ operator, value })) },
		actions,
	}
	const ready = conditions.some(c => c.value.trim())
	// Key the preview by its conditions: a live query keeps its previous result while the next
	// one loads, and showing that stale result would flash "No Statements match" on open.
	const previewKey = `${isOpen}:${JSON.stringify(input.conditions)}`
	const preview = useLiveQuery(
		async () => ({
			key: previewKey,
			items: isOpen && ready ? await previewStatementRule(input) : [],
		}),
		[previewKey],
	)
	const matches = preview?.key === previewKey ? preview.items : undefined
	const patterns = conditions.flatMap(c => conditionPattern(c) ?? [])

	const setCondition = (key: string, patch: Partial<RuleCondition>) => {
		setConditions(rows => rows.map(row => (row.key === key ? { ...row, ...patch } : row)))
		clearApiError("conditions")
	}
	const setAction = (field: RuleField, value: RuleValue | null | undefined) => {
		setActions(current => {
			const { [field]: _, ...rest } = current
			return value === undefined ? rest : { ...rest, [field]: { value } }
		})
		clearApiError(`actions.${field}.value`)
		clearApiError("actions")
	}

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				await saveStatementRule(input, rule?.id)
				setIsOpen(false)
				return true
			} catch (cause) {
				return failSave(cause, "Unable to save this rule.")
			}
		})
	}
	const handleDelete = async () => {
		const id = rule?.id
		if (!id) return
		await run(async () => {
			try {
				await deleteStatementRule(id)
				setIsOpen(false)
				return true
			} catch (cause) {
				toast.error(deleteFailureMessage(cause, "Unable to delete this rule."))
				return false
			}
		})
	}

	const conditionErrors = Object.entries(apiErrors)
		.filter(([key]) => key.startsWith("conditions"))
		.flatMap(([, messages]) => messages)
	const valueInput = (field: RuleField) => {
		const value = actions[field]?.value
		const place = actions.location?.value
		const select = (items: { value: string; label: string; disabled?: boolean }[]) => (
			<SelectField
				id={`rule-${field}`}
				value={value === undefined ? UNSET : typeof value === "string" ? value : UNBUDGETED}
				items={[{ value: UNSET, label: "Not set" }, ...items]}
				errors={getApiFieldErrors(`actions.${field}.value`)}
				onChange={next =>
					setAction(field, next === UNSET ? undefined : next === UNBUDGETED ? null : next)
				}
			/>
		)
		return field === "category_id" ? (
			<CategoryField
				id={`rule-${field}`}
				value={actions.category_id?.value ?? ""}
				categories={categories}
				placeholder="Not set"
				errors={getApiFieldErrors(`actions.${field}.value`)}
				onChange={category => setAction(field, category?.id)}
			/>
		) : field === "analytics_treatment" ? (
			select(TREATMENTS)
		) : field === "monthly_budget_id" ? (
			select([
				{ value: UNBUDGETED, label: "Unbudgeted" },
				...selectableMonthlyBudgets(monthlyBudgets, actions.monthly_budget_id?.value).map(
					b => ({
						value: b.id,
						label: b.name,
						disabled: b.archived,
					}),
				),
			])
		) : field === "people" ? (
			<PeopleField
				id={`rule-${field}`}
				placeholder="Not set"
				value={actions.people?.value ?? []}
				suggestions={completions?.people ?? []}
				errors={getApiFieldErrors(`actions.${field}.value`)}
				onChange={people => setAction(field, people.length ? people : undefined)}
			/>
		) : field === "location" ? (
			// An empty "to" keeps the switch on until it is turned off.
			<LocationField
				id={`rule-${field}`}
				placeholder="Not set"
				value={{
					location: place?.from ?? "",
					to_location: place?.to ?? "",
					split_location: (place?.to ?? null) !== null,
				}}
				places={completions?.locations ?? []}
				tree={completions?.locationTree}
				suggestions={completions?.locations.map(option => option.text) ?? []}
				errors={{ location: getApiFieldErrors(`actions.${field}.value`), to_location: [] }}
				// On phones the row's grid places the toggle beside the label and the input under both.
				className="max-sm:contents max-sm:*:last:col-span-2"
				onChange={next =>
					setAction(
						field,
						next.location || next.split_location
							? {
									from: next.location,
									to: next.split_location ? next.to_location : null,
								}
							: undefined,
					)
				}
			/>
		) : (
			<TextField
				id={`rule-${field}`}
				placeholder="Not set"
				value={actions.title?.value ?? ""}
				suggestions={completions?.titles ?? []}
				errors={getApiFieldErrors(`actions.${field}.value`)}
				onChange={next => setAction(field, next || undefined)}
			/>
		)
	}

	return (
		<Dialog open={isOpen} onOpenChange={setIsOpen}>
			<DialogContent className="md:max-w-4xl">
				<DialogHeader>
					<DialogTitle>{rule?.id ? "Edit rule" : "New rule"}</DialogTitle>
					<DialogDescription>
						Recognise a Statement by its description, then prepare the Record you create
						from it.
					</DialogDescription>
				</DialogHeader>

				<DialogBody>
					<div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
						<form
							id="statement-rule-form"
							className="grid content-start gap-6"
							onSubmit={handleSubmit}
						>
							<TextField
								id="rule-name"
								label="Name"
								placeholder="e.g. Spotify subscription"
								value={name}
								errors={getApiFieldErrors("name")}
								onChange={value => {
									setName(value)
									clearApiError("name")
								}}
							/>

							<section className="grid gap-3">
								<header className="flex min-h-8 items-center justify-between gap-3">
									<h3 className="text-sm font-medium">When the description</h3>
									{conditions.length > 1 ? (
										<ToggleGroup
											type="single"
											aria-label="How conditions combine"
											value={mode}
											onValueChange={value => {
												if (value) setMode(value as "all" | "any")
											}}
										>
											<ToggleGroupItem value="all">
												Matches all
											</ToggleGroupItem>
											<ToggleGroupItem value="any">
												Matches any
											</ToggleGroupItem>
										</ToggleGroup>
									) : null}
								</header>
								{conditions.map((condition, i) => (
									<div key={condition.key} className="grid gap-2">
										{i > 0 ? (
											<span className="text-xs text-muted-foreground">
												{mode === "all" ? "and" : "or"}
											</span>
										) : null}
										<div className="flex items-start gap-2">
											<SelectField
												id={`rule-operator-${condition.key}`}
												className="w-36 shrink-0 sm:w-40"
												value={condition.operator}
												items={RULE_OPERATORS}
												onChange={value =>
													setCondition(condition.key, {
														operator:
															value as RuleCondition["operator"],
													})
												}
											/>
											<Input
												aria-label="Text to look for"
												placeholder={
													condition.operator === "regex"
														? "e.g. grab|gojek|tada|ryde"
														: "e.g. spotify"
												}
												className="font-mono"
												value={condition.value}
												aria-invalid={
													!!apiErrors[`conditions.items.${i}.value`] ||
													(condition.operator === "regex" &&
														!!condition.value.trim() &&
														!conditionPattern(condition))
												}
												onChange={event =>
													setCondition(condition.key, {
														value: event.target.value,
													})
												}
											/>
											<Button
												type="button"
												variant="ghost"
												size="icon"
												aria-label="Remove condition"
												className={cn(
													conditions.length === 1 && "invisible",
												)}
												onClick={() =>
													setConditions(rows =>
														rows.filter(
															row => row.key !== condition.key,
														),
													)
												}
											>
												<UiIcon icon="lucide:x" />
											</Button>
										</div>
									</div>
								))}
								<FieldError
									errors={[...new Set(conditionErrors)].map(message => ({
										message,
									}))}
								/>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									className="w-fit"
									onClick={() =>
										setConditions(rows => [
											...rows,
											{
												operator: "contains",
												value: "",
												key: crypto.randomUUID(),
											},
										])
									}
								>
									<UiIcon icon="lucide:plus" /> Add condition
								</Button>
							</section>

							<section className="grid gap-3">
								<header>
									<h3 className="text-sm font-medium">Prepare the Record</h3>
									<p className="text-xs text-muted-foreground">
										These fields fill in when the Record creator opens. Past
										Records still suggest the rest.
									</p>
								</header>
								<div className="grid gap-3">
									{RULE_FIELDS.map(({ value: field, label }) => (
										<div
											key={field}
											className={cn(
												"grid grid-cols-1 items-start gap-x-3 gap-y-1.5 sm:grid-cols-[7rem_minmax(0,1fr)]",
												// The Location toggle sits on its label's line, as in the Record editor.
												field === "location" &&
													"max-sm:grid-cols-[minmax(0,1fr)_auto]",
											)}
										>
											<label
												htmlFor={`rule-${field}`}
												className="self-center text-sm sm:self-start sm:pt-1.5 sm:text-muted-foreground"
											>
												{label}
											</label>
											{valueInput(field)}
										</div>
									))}
								</div>
								<FieldError errors={getApiFieldErrors("actions")} />
							</section>
						</form>

						<aside className="grid max-h-[28rem] min-h-72 grid-rows-[auto_minmax(0,1fr)] content-start gap-3 rounded-lg bg-muted/40 p-3 md:max-h-[32rem]">
							<header className="grid gap-2">
								<h3 className="text-sm font-medium tabular-nums">
									{ready && matches !== undefined
										? pluralize(matches.length, "matching Statement")
										: "Matching Statements"}
								</h3>
								<p className="text-xs text-muted-foreground">
									Creating a Record from any of these Statements fills in the
									fields on the left.
								</p>
							</header>
							{/* biome-ignore lint/plugin: -mx-1 cancels px-1, which keeps focus rings inside the scroll area; not a field gap */}
							<div className="-mx-1 overflow-y-auto px-1">
								{!ready ? (
									<p className="py-8 text-center text-xs text-muted-foreground">
										Type some text to look for and matching Statements appear
										here.
									</p>
								) : matches === undefined ? null : matches.length === 0 ? (
									<p className="py-8 text-center text-xs text-muted-foreground">
										No Statements match these conditions.
									</p>
								) : (
									<ul className="divide-y">
										{matches.slice(0, PREVIEW_LIMIT).map(s => (
											<li key={s.id} className="flex items-start gap-3 py-2">
												<span className="min-w-0 flex-1">
													<span className="block font-mono text-xs break-all">
														{highlight(s.description, patterns)}
													</span>
													<span className="text-[0.6875rem] text-muted-foreground">
														{s.account.name} ·{" "}
														{formatDatetime(s.datetime)}
													</span>
												</span>
												<span
													className={cn(
														"shrink-0 text-xs font-medium tabular-nums",
														amountTone(s.amount),
													)}
												>
													{formatCurrency(s.amount)}
												</span>
											</li>
										))}
										{matches.length > PREVIEW_LIMIT ? (
											<li className="py-2 text-center text-xs text-muted-foreground">
												and {matches.length - PREVIEW_LIMIT} more
											</li>
										) : null}
									</ul>
								)}
							</div>
						</aside>
					</div>
				</DialogBody>

				<DialogFooter>
					{rule?.id ? (
						<Button
							type="button"
							variant="destructive"
							className="mr-auto"
							disabled={locked}
							onClick={handleDelete}
						>
							<UiIcon icon="lucide:trash-2" /> Delete
						</Button>
					) : null}
					<DialogClose
						render={
							<Button type="button" variant="outline">
								Cancel
							</Button>
						}
					/>
					<Button type="submit" form="statement-rule-form" disabled={locked}>
						{rule?.id ? "Save changes" : "Create rule"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

/** Marks every stretch of text a condition matched. */
function highlight(text: string, patterns: RegExp[]) {
	const marked = new Array<boolean>(text.length).fill(false)
	for (const pattern of patterns)
		for (const match of text.matchAll(new RegExp(pattern.source, "gi")))
			marked.fill(true, match.index, match.index + match[0].length)
	const parts: { text: string; mark: boolean; start: number }[] = []
	for (const [i, mark] of marked.entries()) {
		const last = parts.at(-1)
		if (last?.mark === mark) last.text += text.charAt(i)
		else parts.push({ text: text.charAt(i), mark, start: i })
	}
	return parts.map(p =>
		p.mark ? (
			<mark key={p.start} className="rounded-sm bg-primary/15 text-foreground">
				{p.text}
			</mark>
		) : (
			p.text
		),
	)
}
