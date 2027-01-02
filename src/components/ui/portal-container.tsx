"use client"

import * as React from "react"

/** Where popovers and selects mount. A Radix sheet locks pointer input and focus to its own content, so popups opened from one mount inside it. */
const PortalContainerContext = React.createContext<HTMLElement | null>(null)

export const PortalContainer = PortalContainerContext.Provider

export const usePortalContainer = () => React.useContext(PortalContainerContext) ?? undefined
