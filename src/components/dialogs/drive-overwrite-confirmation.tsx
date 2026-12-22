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

export default function DriveOverwriteConfirmation({
	isOpen,
	setIsOpen,
	onConfirm,
}: {
	isOpen: boolean
	setIsOpen: (open: boolean) => void
	onConfirm: () => void
}) {
	return (
		<AlertDialog open={isOpen} onOpenChange={setIsOpen}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Overwrite the Google Drive copy?</AlertDialogTitle>
					<AlertDialogDescription>
						This replaces the Finpoint data in Google Drive with the data in this
						browser. Changes that exist only in Drive will be lost.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction variant="destructive" onClick={onConfirm}>
						Overwrite Drive
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	)
}
