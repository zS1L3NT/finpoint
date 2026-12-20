import { useState } from "react"

// Parents clear a dialog's input the moment they close it; the exit animation still shows the last open one.
export function useRetainedWhileClosing<T>(value: T, isOpen: boolean): T {
	const [retained, setRetained] = useState(value)
	if (isOpen && retained !== value) setRetained(value)
	return isOpen ? value : retained
}
