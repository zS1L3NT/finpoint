import AssistantsNotice from "@/components/assistants-notice"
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

export default function AssistantsAgreement({
	isOpen,
	setIsOpen,
	onAgree,
	onClosed,
}: {
	isOpen: boolean
	setIsOpen: (open: boolean) => void
	onAgree: () => void
	/** Puts focus back, which Radix does only for a dialog with a trigger. */
	onClosed: () => void
}) {
	return (
		<AlertDialog open={isOpen} onOpenChange={setIsOpen}>
			<AlertDialogContent
				className="md:max-w-md"
				onCloseAutoFocus={event => {
					event.preventDefault()
					onClosed()
				}}
			>
				<AlertDialogHeader>
					<AlertDialogTitle>
						Let AI assistants read and change your Finpoint data?
					</AlertDialogTitle>
					<AlertDialogDescription asChild>
						<div>
							<AssistantsNotice />
						</div>
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction onClick={onAgree}>Agree</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	)
}
