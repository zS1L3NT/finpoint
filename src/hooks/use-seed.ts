"use client"

import { useState } from "react"

export function useSeed(key: string | null, seed: () => void) {
	const [seeded, setSeeded] = useState<string | null>(null)
	if (key !== seeded) {
		setSeeded(key)
		if (key !== null) seed()
	}
}
