// True inside the standalone Mindcraft window (MindcraftWindow). A mission thread counts as "open" for the voice cards
// only there: the same thread mounted in an agent panel underneath is not what the popup shows (Merge Kid, 13 Dec: an
// agent panel's thread hid its recording card inside the visible Mindcraft window).
import { createContext } from 'react'

export const MindcraftWindowScope = createContext(false)
