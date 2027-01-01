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

export default function DriveDisconnectConfirmation({
	isOpen,
	setIsOpen,
	onConfirm,
	onClosed,
}: {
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
					<AlertDialogTitle>Disconnect Google Drive?</AlertDialogTitle>
					<AlertDialogDescription>
						This turns off AI assistants too. Every connected AI app is disconnected.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm}>
						Disconnect
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	)
}
