import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { pluralize } from "@/lib/utils"

export default function AssistantsOffConfirmation({
	waiting,
	isOpen,
	setIsOpen,
	onConfirm,
	onClosed,
}: {
	waiting: number
	isOpen: boolean
	setIsOpen: (open: boolean) => void
	onConfirm: () => void
	/** Puts focus back, which Radix does only for a dialog with a trigger. */
	onClosed: () => void
}) {
	return (
		<AlertDialog open={isOpen} onOpenChange={setIsOpen}>
			<AlertDialogContent
				onCloseAutoFocus={event => {
					event.preventDefault()
					onClosed()
				}}
			>
				<AlertDialogHeader>
					<AlertDialogTitle>Turn off AI assistants?</AlertDialogTitle>
					<AlertDialogDescription>
						Every connected AI app stops, and must connect again if you turn this back
						on.
						{waiting
							? ` The ${pluralize(waiting, "AI change")} already waiting will still be applied.`
							: null}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm}>
						Turn off
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	)
}
