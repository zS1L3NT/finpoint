import { useState } from "react"
import { toast } from "sonner"
import SelectField from "@/components/form/select-field"
import TextField from "@/components/form/text-field"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useApiFormErrors } from "@/hooks/use-api-form-errors"
import { useDialogCloseAnimation } from "@/hooks/use-dialog-close-animation"
import { useSeed } from "@/hooks/use-seed"
import { useSubmitLock } from "@/hooks/use-submit-lock"
import {
	fitsInside,
	LOCATION_TYPE_LABELS,
	LOCATION_TYPES,
	type LocationType,
} from "@/lib/locations"
import { pluralize } from "@/lib/utils"
import {
	changeLocationType,
	type LocationTreeNode,
	mergeLocation,
	moveLocation,
	renameLocation,
} from "@/logic/locations"
import { ValidationError } from "@/logic/validate"

type Action = "rename" | "type" | "move" | "merge"

const TOP = "__top__"

/** Rename, retype, move or merge one Location; moves and merges say how many Records follow. */
export default function LocationDialog({
	location,
	locations,
	isOpen,
	setIsOpen: onOpenChange,
}: {
	location: LocationTreeNode
	locations: LocationTreeNode[]
	isOpen: boolean
	setIsOpen: (isOpen: boolean) => void
}) {
	const { open, setIsOpen, onOpenChangeComplete } = useDialogCloseAnimation(isOpen, onOpenChange)
	const [action, setAction] = useState<Action>("rename")
	const [name, setName] = useState(location.name)
	const [type, setType] = useState<LocationType>(location.type)
	const [target, setTarget] = useState("")
	const { getApiFieldErrors, clearApiError, resetApiErrors, setApiErrors } = useApiFormErrors()
	const { locked, run } = useSubmitLock(isOpen)

	useSeed(isOpen ? location.id : null, () => {
		setAction("rename")
		setName(location.name)
		setType(location.type)
		setTarget("")
		resetApiErrors()
	})

	// A Location cannot go inside itself or anything within it.
	const inside = new Set([location.id])
	for (const node of locations)
		if (node.parent_id && inside.has(node.parent_id)) inside.add(node.id)
	const others = locations.filter(node => !inside.has(node.id))
	const label = (node: LocationTreeNode) =>
		`${node.text} (${LOCATION_TYPE_LABELS[node.type]}${node.hidden ? ", default" : ""})`
	const chosen = locations.find(node => node.id === target)

	const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault()
		await run(async () => {
			try {
				if (action === "rename") await renameLocation(location.id, name)
				else if (action === "type") await changeLocationType(location.id, type)
				else if (action === "move") {
					if (!target) throw new ValidationError({ parent_id: ["Choose where it goes."] })
					await moveLocation(location.id, target === TOP ? null : target)
				} else {
					if (!target) throw new ValidationError({ target_id: ["Choose a Location."] })
					await mergeLocation(location.id, target)
				}
				setIsOpen(false)
				return true
			} catch (cause) {
				if (cause instanceof ValidationError) setApiErrors(cause.errors)
				else toast.error("Unable to change this Location.")
				return false
			}
		})
	}

	return (
		<Dialog open={open} onOpenChangeComplete={onOpenChangeComplete} onOpenChange={setIsOpen}>
			<DialogContent className="md:max-w-md">
				<DialogHeader>
					<DialogTitle>Edit {location.name}</DialogTitle>
					<DialogDescription>
						{pluralize(location.count, "Record")} here or inside. Changes apply to all
						of them and to Statement rules that name it.
					</DialogDescription>
				</DialogHeader>

				<form id="location-form" className="flex flex-col gap-4" onSubmit={handleSubmit}>
					<ToggleGroup
						type="single"
						aria-label="Change"
						value={action}
						onValueChange={value => {
							if (!value) return
							setAction(value as Action)
							setTarget("")
							resetApiErrors()
						}}
					>
						<ToggleGroupItem value="rename">Rename</ToggleGroupItem>
						<ToggleGroupItem value="type">Type</ToggleGroupItem>
						<ToggleGroupItem value="move">Move</ToggleGroupItem>
						<ToggleGroupItem value="merge">Merge</ToggleGroupItem>
					</ToggleGroup>

					{action === "rename" ? (
						<TextField
							id="location-name"
							label="Name"
							value={name}
							errors={getApiFieldErrors("name")}
							onChange={value => {
								setName(value)
								clearApiError("name")
							}}
						/>
					) : action === "type" ? (
						<SelectField
							id="location-type"
							label="Type"
							value={type}
							items={LOCATION_TYPES.map(value => ({
								value,
								label: LOCATION_TYPE_LABELS[value],
							}))}
							errors={getApiFieldErrors("type")}
							onChange={value => {
								setType(value as LocationType)
								clearApiError("type")
							}}
						/>
					) : action === "move" ? (
						<SelectField
							id="location-parent"
							label="Move inside"
							placeholder="Choose where it goes"
							value={target}
							items={[
								{ value: TOP, label: "Nothing (top level)" },
								...others
									.filter(node => fitsInside(location.type, node.type))
									.map(node => ({ value: node.id, label: label(node) })),
							]}
							hint={
								location.count
									? `${pluralize(location.count, "Record")} move with it.`
									: undefined
							}
							errors={getApiFieldErrors("parent_id")}
							onChange={value => {
								setTarget(value)
								clearApiError("parent_id")
							}}
						/>
					) : (
						<SelectField
							id="location-target"
							label="Merge into"
							placeholder="Choose a Location"
							value={target}
							items={others.map(node => ({ value: node.id, label: label(node) }))}
							hint={
								chosen
									? `${pluralize(location.count, "Record")} and everything inside ${location.name} join ${chosen.name}, then ${location.name} is removed.`
									: "Use this for two spellings of the same place."
							}
							errors={getApiFieldErrors("target_id")}
							onChange={value => {
								setTarget(value)
								clearApiError("target_id")
							}}
						/>
					)}
				</form>

				<DialogFooter>
					<DialogClose
						render={
							<Button type="button" variant="outline">
								Cancel
							</Button>
						}
					/>
					<Button type="submit" form="location-form" disabled={locked}>
						{action === "merge" ? "Merge" : "Save changes"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
