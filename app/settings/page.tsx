"use client"

import { useLiveQuery } from "dexie-react-hooks"
import Link from "next/link"
import { useState } from "react"
import { toast } from "sonner"
import BaseCurrencyConfirmation from "@/components/dialogs/base-currency-confirmation"
import CurrencySelect from "@/components/form/currency-select"
import DateField from "@/components/form/date-field"
import { FIELD_TRIGGER, FormField } from "@/components/form/field"
import { ruleValueLabel } from "@/components/form/rule-suggestions"
import TextField from "@/components/form/text-field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import PageContent from "@/components/layout/page-content"
import PageHeader from "@/components/layout/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useSettings } from "@/hooks/use-settings"
import { baseCurrency, isCurrency } from "@/lib/currencies"
import { COUNTRY_NAMES } from "@/lib/locations"
import { cn, pluralize } from "@/lib/utils"
import { listCategories } from "@/logic/categories"
import { listLocationTree } from "@/logic/locations"
import { MAX_PAGE_SIZE, PAGE_SIZES } from "@/logic/pagination"
import { currenciesInUse, updateSettings } from "@/logic/settings"
import { RULE_FIELDS } from "@/logic/statement-rules"
import { type SuggestionAccuracy, suggestionAccuracy } from "@/logic/suggestion-accuracy"
import { DEFAULT_WEIGHTS, type Weights } from "@/logic/suggestion-engine"
import { ValidationError } from "@/logic/validate"
import { pathStatementRules } from "@/routes"
import type { RuleField } from "@/types"

function learnedSignals(field: RuleField, w: Weights) {
	return [
		w.price > DEFAULT_WEIGHTS.price && "Exact amounts",
		w.hour > DEFAULT_WEIGHTS.hour && "Time of day",
		field !== "title" && w.title > DEFAULT_WEIGHTS.title && "Title over bank text",
		field !== "title" && w.title < DEFAULT_WEIGHTS.title && "Bank text over Title",
		w.halfLife < DEFAULT_WEIGHTS.halfLife && `Last ${w.halfLife} days`,
		w.halfLife > DEFAULT_WEIGHTS.halfLife && "Whole history",
		w.threshold > DEFAULT_WEIGHTS.threshold && "Close merchant matches only",
		w.threshold < DEFAULT_WEIGHTS.threshold && "Loose merchant matches",
		w.shape > DEFAULT_WEIGHTS.shape && "Similar payments for new merchants",
	].filter(signal => typeof signal === "string")
}

export default function SettingsPage() {
	const settings = useSettings()
	const categories = useLiveQuery(() => listCategories(), []) ?? []
	const [edits, setEdits] = useState<{ startDate?: string; endDateToday?: boolean }>({})
	const [saving, setSaving] = useState(false)
	const [pageSizeEdit, setPageSizeEdit] = useState<string>()
	const [savingPageSize, setSavingPageSize] = useState(false)
	const [accuracy, setAccuracy] = useState<SuggestionAccuracy | null>(null)
	const [measuring, setMeasuring] = useState(false)

	const savedStartDate = settings?.default_filter_start_date ?? ""
	const savedEndDateToday = settings?.default_filter_end_date_today ?? false
	const startDate = edits.startDate ?? savedStartDate
	const endDateToday = edits.endDateToday ?? savedEndDateToday
	const changed =
		settings !== undefined &&
		(startDate !== savedStartDate || endDateToday !== savedEndDateToday)
	const handleSaveFilters = async () => {
		if (!settings) return
		setSaving(true)
		try {
			await updateSettings({
				...settings,
				default_filter_start_date: startDate || null,
				default_filter_end_date_today: endDateToday,
			})
			setEdits(prev => ({
				startDate: prev.startDate === startDate ? undefined : prev.startDate,
				endDateToday: prev.endDateToday === endDateToday ? undefined : prev.endDateToday,
			}))
			toast.success("Default filters saved.")
		} catch (cause) {
			toast.error(cause instanceof Error ? cause.message : "Could not save settings.")
		} finally {
			setSaving(false)
		}
	}

	const savedPageSize = String(settings?.default_page_size ?? "")
	const pageSize = pageSizeEdit ?? savedPageSize
	const changePageSize = (value: string) =>
		setPageSizeEdit(value === savedPageSize ? undefined : value)
	const handleSavePageSize = async () => {
		if (!settings) return
		setSavingPageSize(true)
		try {
			await updateSettings({ ...settings, default_page_size: Number(pageSize) })
			setPageSizeEdit(prev => (prev === pageSize ? undefined : prev))
			toast.success("Rows per page saved.")
		} catch (cause) {
			toast.error(cause instanceof Error ? cause.message : "Could not save settings.")
		} finally {
			setSavingPageSize(false)
		}
	}

	const handleMeasure = async () => {
		setMeasuring(true)
		try {
			setAccuracy(await suggestionAccuracy())
		} catch {
			toast.error("Could not measure suggestions.")
		} finally {
			setMeasuring(false)
		}
	}

	return (
		<PageContent>
			<PageHeader title="Settings" subtitle="Defaults and display for this browser." />

			<Card className="max-w-3xl overflow-hidden">
				<CardHeader className="border-b">
					<CardTitle>Default filters</CardTitle>
					<CardDescription>
						Initial date range for Records and Allocate to Records.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{settings === undefined ? null : (
						<div className="grid max-w-md gap-5">
							<DateField
								id="default_filter_start_date"
								label="Default filter start date"
								value={startDate}
								placeholder="No default start date"
								onChange={value =>
									setEdits(prev => ({
										...prev,
										startDate: value === savedStartDate ? undefined : value,
									}))
								}
							/>
							<FormField
								id="default_filter_end_date"
								label="Default filter end date"
								description="Today hides future-dated Records by default."
							>
								<Select
									value={endDateToday ? "today" : "none"}
									onValueChange={value =>
										setEdits(prev => ({
											...prev,
											endDateToday:
												(value === "today") === savedEndDateToday
													? undefined
													: value === "today",
										}))
									}
								>
									<SelectTrigger
										id="default_filter_end_date"
										className={cn("w-full", FIELD_TRIGGER)}
									>
										<span className="flex min-w-0 items-center gap-1.5">
											<IconifyIcon icon="lucide:calendar" />
											<SelectValue />
										</span>
									</SelectTrigger>
									<SelectContent align="start" variant="filter">
										<SelectGroup>
											<SelectItem value="none">
												No default end date
											</SelectItem>
											<SelectItem value="today">Today</SelectItem>
										</SelectGroup>
									</SelectContent>
								</Select>
							</FormField>
						</div>
					)}
				</CardContent>
				<CardFooter className="justify-end border-t bg-muted/20">
					<Button
						type="button"
						disabled={!changed || saving}
						onClick={() => void handleSaveFilters()}
					>
						{saving ? "Saving…" : "Save default filters"}
					</Button>
				</CardFooter>
			</Card>

			<Card className="max-w-3xl overflow-hidden">
				<CardHeader className="border-b">
					<CardTitle>Rows per page</CardTitle>
				</CardHeader>
				<CardContent>
					{settings === undefined ? null : (
						<FormField
							id="default_page_size"
							label="Default rows per page"
							description={`Up to ${MAX_PAGE_SIZE}.`}
							className="max-w-md"
						>
							<div className="flex flex-wrap items-center gap-2">
								<ToggleGroup
									type="single"
									aria-label="Preset rows per page"
									value={PAGE_SIZES.includes(Number(pageSize)) ? pageSize : ""}
									onValueChange={value => value && changePageSize(value)}
								>
									{PAGE_SIZES.map(size => (
										<ToggleGroupItem key={size} value={String(size)}>
											{size}
										</ToggleGroupItem>
									))}
								</ToggleGroup>
								<Input
									id="default_page_size"
									type="number"
									inputMode="numeric"
									min={1}
									max={MAX_PAGE_SIZE}
									step={1}
									className="w-24"
									value={pageSize}
									onChange={e => changePageSize(e.target.value)}
								/>
							</div>
						</FormField>
					)}
				</CardContent>
				<CardFooter className="justify-end border-t bg-muted/20">
					<Button
						type="button"
						disabled={pageSize === savedPageSize || savingPageSize}
						onClick={() => void handleSavePageSize()}
					>
						{savingPageSize ? "Saving…" : "Save rows per page"}
					</Button>
				</CardFooter>
			</Card>

			<DefaultLocationCard />

			<BaseCurrencyCard />

			<Card className="max-w-3xl overflow-hidden">
				<CardHeader className="border-b">
					<CardTitle>Suggestion accuracy</CardTitle>
					<CardDescription>
						How often the first suggestion in Create Record matches your choice. Learned
						on this device.
					</CardDescription>
				</CardHeader>
				<CardContent className="grid gap-5">
					{accuracy ? (
						<>
							<p className="text-sm text-muted-foreground">
								On your newest {pluralize(accuracy.records, "Record")}, the first
								suggestion was right{" "}
								<span className="font-medium text-foreground tabular-nums">
									{pluralize(
										accuracy.fields.reduce((sum, f) => sum + f.hits, 0),
										"time",
									)}
								</span>
								.
							</p>
							<ul className="grid gap-5">
								{accuracy.fields.map(
									({ field, hits, total, unwanted, misses, weights }) => {
										const label = RULE_FIELDS.find(
											f => f.value === field,
										)?.label
										const tenths = total ? Math.round((hits / total) * 10) : 0
										const value = (id: string) =>
											ruleValueLabel(field, id, categories, undefined)
										const signals = learnedSignals(field, weights)
										return (
											<li key={field} className="grid gap-2">
												<div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
													<span className="w-20 text-sm font-medium">
														{label}
													</span>
													<span
														className="flex gap-0.5"
														role="img"
														aria-label={`About ${tenths} in 10 right`}
													>
														{Array.from({ length: 10 }, (_, i) => (
															<span
																key={i}
																className={cn(
																	"h-3 w-2 rounded-[2px]",
																	i < tenths
																		? "bg-foreground"
																		: "bg-muted",
																)}
															/>
														))}
													</span>
													<span className="text-sm font-medium tabular-nums">
														{total
															? `${Math.round((hits / total) * 100)}%`
															: "-"}
													</span>
													<span className="text-xs text-muted-foreground tabular-nums">
														{hits} of {pluralize(total, "Record")}
													</span>
												</div>
												<div className="grid gap-1.5 text-xs text-muted-foreground @md/page:pl-23">
													<p className="flex flex-wrap items-center gap-1">
														{signals.length ? (
															<>
																Learned to weigh
																{signals.map(signal => (
																	<Badge
																		key={signal}
																		variant="secondary"
																	>
																		{signal}
																	</Badge>
																))}
															</>
														) : (
															"Nothing beyond similar bank text and the Title yet."
														)}
													</p>
													{misses.map(miss => (
														<p
															key={`${miss.offered}:${miss.actual}`}
															className="flex items-start gap-1.5"
														>
															<IconifyIcon
																icon="lucide:x"
																className="mt-0.5 size-3 shrink-0 text-destructive"
															/>
															<span>
																Wrong{" "}
																{pluralize(miss.count, "time")}:
																suggested{" "}
																<span className="text-foreground line-through decoration-destructive">
																	{value(miss.offered)}
																</span>
																, but you picked{" "}
																<span className="font-medium text-foreground">
																	{value(miss.actual)}
																</span>
																.
															</span>
														</p>
													))}
													{unwanted ? (
														<p className="flex items-start gap-1.5">
															<IconifyIcon
																icon="lucide:x"
																className="mt-0.5 size-3 shrink-0 text-destructive"
															/>
															<span>
																Wrong {pluralize(unwanted, "time")}:
																suggested something when you left{" "}
																{label} empty.
															</span>
														</p>
													) : null}
												</div>
											</li>
										)
									},
								)}
							</ul>
							{accuracy.fields.some(f => f.misses.length) ? (
								<p className="text-xs text-muted-foreground">
									Repeated misses can be fixed with a{" "}
									<Link
										href={pathStatementRules()}
										className="underline underline-offset-2"
									>
										Statement Rule
									</Link>
									.
								</p>
							) : null}
						</>
					) : (
						<p className="text-sm text-muted-foreground">
							Replays your newest third of Records against earlier history to score
							suggestions.
						</p>
					)}
				</CardContent>
				<CardFooter className="justify-end border-t bg-muted/20">
					<Button type="button" disabled={measuring} onClick={() => void handleMeasure()}>
						{measuring ? "Measuring…" : accuracy ? "Measure again" : "Measure accuracy"}
					</Button>
				</CardFooter>
			</Card>
		</PageContent>
	)
}

function DefaultLocationCard() {
	const settings = useSettings()
	const tree = useLiveQuery(() => listLocationTree(), [])
	const [edits, setEdits] = useState<{ country?: string; city?: string }>({})
	const [saving, setSaving] = useState(false)
	const { getApiFieldErrors, clearApiError, setApiErrors } = useApiFormErrors()

	const savedCountry = settings?.default_location_country ?? ""
	const savedCity = settings?.default_location_city ?? ""
	const country = edits.country ?? savedCountry
	const city = edits.city ?? savedCity
	const changed = settings !== undefined && (country !== savedCountry || city !== savedCity)
	const countryNode = tree?.nodes.find(
		node =>
			node.type === "country" &&
			!node.parent_id &&
			node.name.toLowerCase() === country.trim().toLowerCase(),
	)
	const cities = (tree?.nodes ?? [])
		.filter(node => node.type === "city" && node.parent_id === countryNode?.id)
		.map(node => node.name)

	const handleSave = async () => {
		if (!settings) return
		setSaving(true)
		try {
			await updateSettings({
				...settings,
				default_location_country: country || null,
				default_location_city: city || null,
			})
			setEdits(prev => ({
				country: prev.country === country ? undefined : prev.country,
				city: prev.city === city ? undefined : prev.city,
			}))
			toast.success("Default Location saved.")
		} catch (cause) {
			if (cause instanceof ValidationError) setApiErrors(cause.errors)
			else toast.error(cause instanceof Error ? cause.message : "Could not save settings.")
		} finally {
			setSaving(false)
		}
	}

	return (
		<Card className="max-w-3xl overflow-hidden">
			<CardHeader className="border-b">
				<CardTitle>Default Location</CardTitle>
				<CardDescription>
					Country and city are left out of Locations inside them, and assumed when
					omitted.
				</CardDescription>
			</CardHeader>
			<CardContent>
				{settings === undefined ? null : (
					<div className="grid max-w-md gap-5">
						<TextField
							id="default_location_country"
							label="Default country"
							value={country}
							placeholder="No default country"
							suggestions={COUNTRY_NAMES()}
							errors={getApiFieldErrors("default_location_country")}
							onChange={value => {
								setEdits(prev => ({
									...prev,
									country: value === savedCountry ? undefined : value,
								}))
								clearApiError("default_location_country")
							}}
						/>
						<TextField
							id="default_location_city"
							label="Default city"
							value={city}
							placeholder="No default city"
							disabled={!country.trim()}
							suggestions={cities}
							errors={getApiFieldErrors("default_location_city")}
							onChange={value => {
								setEdits(prev => ({
									...prev,
									city: value === savedCity ? undefined : value,
								}))
								clearApiError("default_location_city")
							}}
						/>
					</div>
				)}
			</CardContent>
			<CardFooter className="justify-end border-t bg-muted/20">
				<Button
					type="button"
					disabled={!changed || saving}
					onClick={() => void handleSave()}
				>
					{saving ? "Saving…" : "Save default Location"}
				</Button>
			</CardFooter>
		</Card>
	)
}

function BaseCurrencyCard() {
	const settings = useSettings()
	const inUse = useLiveQuery(() => currenciesInUse(), [])
	const [edit, setEdit] = useState<string>()
	const [confirming, setConfirming] = useState(false)

	const saved = settings?.base_currency ?? baseCurrency()
	const currency = isCurrency(edit) ? edit : saved

	const handleSave = async () => {
		if (!settings) return
		try {
			await updateSettings({ ...settings, base_currency: currency })
			toast.success("Base currency saved.")
		} catch (cause) {
			toast.error(cause instanceof Error ? cause.message : "Could not save settings.")
		}
	}

	return (
		<Card className="max-w-3xl overflow-hidden">
			<CardHeader className="border-b">
				<CardTitle>Base currency</CardTitle>
				<CardDescription>
					Every total is in it. A currency an Account already holds is left out.
				</CardDescription>
			</CardHeader>
			<CardContent>
				{settings === undefined || inUse === undefined ? null : (
					<div className="max-w-md">
						<FormField id="base_currency" label="Base currency">
							<CurrencySelect
								id="base_currency"
								value={currency}
								exclude={code => inUse.has(code)}
								className="w-full"
								onChange={setEdit}
							/>
						</FormField>
					</div>
				)}
			</CardContent>
			<CardFooter className="justify-end border-t bg-muted/20">
				<Button
					type="button"
					disabled={!settings || currency === saved}
					onClick={() => setConfirming(true)}
				>
					Save base currency
				</Button>
			</CardFooter>
			<BaseCurrencyConfirmation
				from={saved}
				to={currency}
				isOpen={confirming}
				setIsOpen={setConfirming}
				onConfirm={() => void handleSave()}
			/>
		</Card>
	)
}
