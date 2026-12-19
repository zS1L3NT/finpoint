"use client"

// A dialog saves or deletes once per opening: the lock is taken when an operation starts,
// kept after it succeeds (the dialog is closing) and released on failure or when the dialog
// opens again. An operation still running when the dialog reopens keeps the lock until it
// ends. The ref blocks a second call in the same tick; `locked` drives the buttons.
import { useCallback, useEffect, useRef, useState } from "react"

type Phase = "idle" | "running" | "succeeded"

export function useSubmitLock(isOpen: boolean) {
	const phase = useRef<Phase>("idle")
	const [locked, setLocked] = useState(false)

	useEffect(() => {
		if (!isOpen) return
		if (phase.current === "succeeded") phase.current = "idle"
		setLocked(phase.current === "running")
	}, [isOpen])

	/** Runs the operation unless one is in flight or already succeeded; it returns whether it succeeded. */
	const run = useCallback(async (operation: () => Promise<boolean>) => {
		if (phase.current !== "idle") return
		phase.current = "running"
		setLocked(true)
		let succeeded = false
		try {
			succeeded = await operation()
		} finally {
			phase.current = succeeded ? "succeeded" : "idle"
			setLocked(succeeded)
		}
	}, [])

	return { locked, run }
}
