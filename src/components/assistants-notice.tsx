import { cn } from "@/lib/utils"

/**
 * What a user agrees to before AI assistants may read and change their data. When a change here alters what they agree
 * to, raise NOTICE_VERSION in src/core/assistants.ts, so that everyone is asked again.
 */
export default function AssistantsNotice({ className }: { className?: string }) {
	return (
		<ul className={cn("grid list-disc gap-1.5 pl-4 marker:text-muted-foreground", className)}>
			<li>Finpoint's server reads your Drive backup to answer and never keeps it.</li>
			<li>What the assistant reads goes to the company that runs it.</li>
			<li>Assistants can add, change and delete your data.</li>
		</ul>
	)
}
