import { Fragment, useState } from "react"
import { FIELD_TRIGGER } from "@/components/form/field"
import { UiIcon as IconifyIcon } from "@/components/icon"
import { Button } from "@/components/ui/button"
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
} from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { CURRENCIES, type Currency } from "@/lib/currencies"
import { cn } from "@/lib/utils"

type Props = {
	id?: string
	/** The control's name where no label points to `id`. */
	ariaLabel?: string
	value?: Currency
	/** Shown while there is no value. */
	placeholder?: string
	/** Shows only the code of the chosen currency. */
	short?: boolean
	/** Left out of the list. */
	exclude?: (currency: Currency) => boolean
	/** Set apart at the top of the list. */
	first?: Currency[]
	align?: "start" | "end"
	className?: string
	onChange: (currency: Currency) => void
}

const labelOf = ({ code, name }: (typeof CURRENCIES)[number]) => `${code} · ${name}`

/** The one currency picker: every currency by code and name, with a search. */
export default function CurrencySelect({
	id,
	ariaLabel,
	value,
	placeholder,
	short,
	exclude,
	first = [],
	align = "start",
	className,
	onChange,
}: Props) {
	const [isOpen, setIsOpen] = useState(false)
	const listed = CURRENCIES.filter(({ code }) => !exclude?.(code))
	const isFirst = ({ code }: { code: Currency }) => first.includes(code)
	const groups = [
		listed.filter(isFirst).sort((a, b) => first.indexOf(a.code) - first.indexOf(b.code)),
		listed.filter(currency => !isFirst(currency)),
	].filter(group => group.length)
	const chosen = CURRENCIES.find(({ code }) => code === value)

	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger
				render={
					<Button
						id={id}
						type="button"
						variant="outline"
						role="combobox"
						aria-label={ariaLabel}
						className={cn(
							"justify-between gap-1.5 bg-input/20",
							FIELD_TRIGGER,
							className,
						)}
					/>
				}
			>
				<span className={cn("truncate", !chosen && "text-muted-foreground")}>
					{chosen ? (short ? chosen.code : labelOf(chosen)) : placeholder}
				</span>
				<IconifyIcon icon="lucide:chevron-down" className="text-muted-foreground" />
			</PopoverTrigger>
			{/* Fixed, as the Category filter is, so opening it never scrolls what is behind. */}
			<PopoverContent
				align={align}
				positionMethod="fixed"
				variant="filter"
				className="w-64 min-w-(--anchor-width) overflow-hidden"
			>
				<Command
					defaultValue={chosen && labelOf(chosen)}
					filter={(label, search) =>
						label.toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0
					}
				>
					<CommandInput placeholder="Search currencies..." />
					<CommandList>
						<CommandEmpty>No currencies found.</CommandEmpty>
						{groups.map((group, i) => (
							<Fragment key={group[0]?.code}>
								{i ? <CommandSeparator /> : null}
								<CommandGroup>
									{group.map(currency => (
										<CommandItem
											key={currency.code}
											value={labelOf(currency)}
											data-checked={currency.code === value}
											variant="filter"
											onSelect={() => {
												setIsOpen(false)
												if (currency.code !== value) onChange(currency.code)
											}}
										>
											{labelOf(currency)}
										</CommandItem>
									))}
								</CommandGroup>
							</Fragment>
						))}
					</CommandList>
				</Command>
			</PopoverContent>
		</Popover>
	)
}
