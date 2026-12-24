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
import { type Currency, currencySymbol } from "@/lib/currencies"

export default function BaseCurrencyConfirmation({
	from,
	to,
	isOpen,
	setIsOpen,
	onConfirm,
}: {
	from: Currency
	to: Currency
	isOpen: boolean
	setIsOpen: (open: boolean) => void
	onConfirm: () => void
}) {
	return (
		<AlertDialog open={isOpen} onOpenChange={setIsOpen}>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>Change the base currency to {to}?</AlertDialogTitle>
					<AlertDialogDescription>
						Only the label changes. {currencySymbol(from)}100.00 becomes{" "}
						{currencySymbol(to)}100.00 everywhere, and no amount or exchange rate is
						converted.
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction onClick={onConfirm}>Change to {to}</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	)
}
