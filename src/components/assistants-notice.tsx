import { cn } from "@/lib/utils"

/**
 * What a user agrees to before AI assistants may read and change their data. When a change here alters what they agree
 * to, raise NOTICE_VERSION in src/core/assistants.ts, so that everyone is asked again.
 */
export default function AssistantsNotice({ className }: { className?: string }) {
	return (
		<ul className={cn("grid list-disc gap-1.5 pl-4 marker:text-muted-foreground", className)}>
			<li>
				When you ask an assistant about your finances, Finpoint's server downloads your
				Drive backup, reads it to answer, and discards it. It is never saved on our server.
			</li>
			<li>
				What the assistant reads is sent to the company that runs it, such as Anthropic or
				OpenAI, under their terms.
			</li>
			<li>
				Assistants can add, change and delete your data. Finpoint applies their changes the
				next time it syncs.
			</li>
			<li>They see your last sync, not changes still waiting to sync.</li>
		</ul>
	)
}
