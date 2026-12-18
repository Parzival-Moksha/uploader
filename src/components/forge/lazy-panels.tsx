'use client'

// The big panels a stranger never opens before walking, loaded only when they are drawn (Innkeeper, 4 Dec: the deployed
// Oasis's first load; Anorak: a walkable world inside 5 s). Measured on the live build's source maps: these files were
// about 1.1 MB of the 3.2 MB chunk every visitor downloaded and parsed before the first frame (AnorakPro 110 KB, Openclaw
// 97, WizardConsole 80, Hermes 60 + its relay 37, Realtime 48, Gemini Live 36, Lip Sync Lab 34, Merlin 32, the village
// world and session picker). Each becomes its own chunk, fetched the first time the panel is mounted. The deployed Oasis
// refuses agents, so most of them are never fetched there; a local Oasis fetches them as soon as Scene mounts them, just
// after the first frame instead of before it.
import dynamic from 'next/dynamic'

export const WizardConsole = dynamic(() => import('./WizardConsole').then((m) => m.WizardConsole), { ssr: false })
export const MerlinPanel = dynamic(() => import('./MerlinPanel').then((m) => m.MerlinPanel), { ssr: false })
export const AnorakProPanel = dynamic(() => import('./AnorakProPanel').then((m) => m.AnorakProPanel), { ssr: false })
export const HermesPanel = dynamic(() => import('./HermesPanel').then((m) => m.HermesPanel), { ssr: false })
export const OpenclawPanel = dynamic(() => import('./OpenclawPanel').then((m) => m.OpenclawPanel), { ssr: false })
export const RealtimePanel = dynamic(() => import('./RealtimePanel').then((m) => m.RealtimePanel), { ssr: false })
// The one realtime agent panel (any provider, voice or video): its own chunk, off the first load.
export const RealtimeCallPanel = dynamic(() => import('../realtime/RealtimeCallPanel').then((m) => m.RealtimeCallPanel), { ssr: false })
export const GeminiLivePanel = dynamic(() => import('./GeminiLivePanel').then((m) => m.GeminiLivePanel), { ssr: false })
export const LipSyncLabPanel = dynamic(() => import('./LipSyncLabPanel').then((m) => m.LipSyncLabPanel), { ssr: false })
// Inside the Canvas: its placeholder must draw nothing.
export const VillageWorld = dynamic(() => import('../village/VillageWorld').then((m) => m.VillageWorld), { ssr: false, loading: () => null })
export const SessionPicker = dynamic(() => import('../village/SessionPicker').then((m) => m.SessionPicker), { ssr: false })
