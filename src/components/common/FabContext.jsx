import { createContext, useContext, useMemo, useState } from 'react'

/* eslint-disable react-refresh/only-export-components -- context plus its
   provider hook belong together; this file never needs fast-refresh. */

/**
 * Lets a page override the mobile FAB's placeholder modal with its own
 * real action. Pages call setFabAction({ label, content }) in a useEffect
 * (and setFabAction(null) on cleanup); the bottom bar renders the FAB with
 * that label and mounts `content` (typically a Modal) when pressed.
 * Pages that register nothing get the default placeholder for their route.
 */
export const FabContext = createContext(null)

export function FabProvider({ children }) {
  const [action, setAction] = useState(null)
  const value = useMemo(() => ({ action, setAction }), [action])
  return <FabContext.Provider value={value}>{children}</FabContext.Provider>
}

export function useFab() {
  return useContext(FabContext)
}
