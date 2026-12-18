'use client'

// ░▒▓ CHARACTER MENU — the player's menu: Character, Skills, Keys ▓▒░
// The owner, 2026-11-19: "it's not a profile, man, it's not a social scroller. This is the most badass
// metaverse... a cool looking player menu." Like Diablo's character screen and skill tree, in one menu:
//   · Character: who you are here (name, avatar, level and XP, where the XP comes from), your vitals, your
//     accounts (the logins the keychain found, what Claude Code has used), your agents in training.
//   · Skills: the skill map (academy-map-engine.ts on its own canvas), drag and zoom.
//   · Keys: the keychain. "Needs a key" anywhere opens it here, at that key.
// Opened from the main menu's Character tile, K (Skills), the HUD's Skills button, any "needs a key".
//
// The look is Hipster's UI kit (src/components/ui-kit: KitPanel, KitTabs, KitCard, KitProgress, KitButton), so the
// one menu style in Settings (Glass, Forged, Parchment, Rune) restyles it with no code here; this file adds layout
// and text emphasis only. Closed, it is one key listener.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useOasisStore } from '../../store/oasisStore'
import { useInputManager, useUILayer } from '../../lib/input-manager'
import { isVillageProfileClient } from '../../lib/oasis-profile'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { matchesControl } from '@/lib/controls/keybindings'
import { CHARACTER_TABS, characterKeyAction, levelProgressNumbers, type CharacterTab } from '../../lib/village/character-menu'
import { KitButton, KitCard, KitPanel, KitProgress, KitTabs, KitTextField } from '../ui-kit'
import {
  CHARACTER_MENU_LAYER,
  clearCharacterFocus,
  closeCharacter,
  getCharacterState,
  openCharacter,
  setCharacterTab,
  useCharacterState,
  type CharacterSection,
} from './character-store'
import {
  closeAcademyReader,
  getAcademyState,
  readerContent,
  readerTrainee,
  setAcademyMapShown,
  startAcademyRefresh,
  subscribeAcademy,
  useAcademyEnabled,
} from './academy-store'
import { getKeychainState, refreshKeychainIfOlder, setKeychainShown, subscribeKeychain } from './keychain-store'
import { SkillMapBoard } from './VillageAcademyMap'
import { HostedAcademyPanel } from './HostedAcademyPanel'
import { KeychainPanel } from './VillageAcademyKeychain'
import { AcademySheet } from './VillageAcademyReader'
import { isTypingTarget } from './village-actions'
import { AvatarGallery } from '../forge/AvatarGallery'
import { showNotice } from '../forge/GlobalNotice'
import { claimProfileChangeXp } from '@/lib/profile-change-xp'
import { ProfileChangeToast } from './ProfileChangeToast'
import { CharacterAvatarGrid } from './CharacterAvatarGrid'
import { ClaudeTokenScore } from '../forge/ClaudeTokenScore'
import { paceText, shownAccounts, windowText } from '../../lib/village/village-accounts'
import { DEFAULT_PROFILE_AVATAR_3D_URL } from '../../lib/profile-defaults'
import {
  avatarPortraitUrlForAvatar,
  badgeInitialsForName,
  getOrCreatePresencePlayerId,
  readStoredPresenceName,
  rememberPresenceDisplayName,
  resolveVisitorDisplayName,
} from '@/lib/multiplayer-identity'
import { topmostLayer, useLayer } from '@/lib/ui-kit/layers'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { invalidateCachedJson, persistCachedJson, useCachedJson } from '@/lib/cached-json'
import { withProfileAvatarBust } from '@/lib/profile-avatar-url'
import { DEFAULT_PLAYER_SKILLS, PLAYER_SKILL_CAP, PLAYER_SKILL_DEFS, summarizeSkill, type PlayerSkillKey, type PlayerSkillSet } from '@/lib/player-progression'
import { renderBodyPortrait } from './body-portrait'
import { HOSTED_PICTURE_MAX_BYTES, LOCAL_PICTURE_MAX_BYTES, pictureUploadPlan, shrinkPicture } from '@/lib/shrink-picture'
import { BodyShowcase } from './BodyShowcase'
import { CreditsCard } from './CreditsCard'
import { createBodyWearController, type BodyWearControllerDeps } from '@/lib/forge/body-wear-controller'

const PROFILE_URL = '/api/profile'
persistCachedJson(PROFILE_URL)

// Shared across CharacterMenu mounts so closing & reopening the menu mid-save
// still serializes earlier gallery picks ahead of newer ones (latest-choice-wins).
let characterWearDeps: BodyWearControllerDeps = {
  getCurrentAvatarUrl: () => useOasisStore.getState().avatar3dUrl || null,
  applyAvatarUrl: url => useOasisStore.getState().setAvatar3dUrl(url),
  closePicker: () => {},
  invalidateProfile: () => { void invalidateCachedJson(PROFILE_URL) },
  claimXp: () => {},
  defaultAvatarUrl: DEFAULT_PROFILE_AVATAR_3D_URL,
}
const characterWearController = createBodyWearController(() => characterWearDeps)

interface Profile {
  xp: number
  level: number
  levelTitle: string
  levelBadge: string
  levelProgress: number
  xpToNext: number
  displayName: string
  bio?: string | null
  avatar_url: string | null
  avatar_3d_url: string | null
  hp?: number
  maxHp?: number
  mana?: number
  maxMana?: number
  unspentSkillPoints?: number
  skills?: PlayerSkillSet
  xpSources?: { oldBalance?: number; mindcraft?: number; foldedAt?: number; since?: string }
}

const number = (value: number) => Math.round(value).toLocaleString('en-US')

/** Text styles inside kit cards: layout and emphasis only (sizes, weight, opacity), so every kit style colours them. */
const TEXT = {
  label: 'kit-label',
  title: 'font-black tracking-wide',
  strong: 'font-bold',
  note: 'text-[13px] opacity-70',
  link: 'kit-label cursor-pointer underline-offset-2 hover:underline',
}

// ─── who you are: picture, name, bio (moved in from the old Profile panel, 26 Nov) ───────────────────

/** Tell the rest of the page (the multiplayer presence, the HUD) that the profile changed. */
function profileChanged() {
  void invalidateCachedJson(PROFILE_URL)
  window.dispatchEvent(new CustomEvent('oasis:profile-updated'))
}

async function uploadPicture(picture: Blob, filename: string): Promise<void> {
  const form = new FormData()
  form.append('avatar', picture, filename)
  const response = await fetch('/api/profile/avatar', { method: 'POST', body: form })
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw new Error(body.error || `The picture was not saved (HTTP ${response.status})`)
  }
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))

function WhoYouAre({ profile, onPickAvatar }: { profile: Profile; onPickAvatar: () => void }) {
  // The picture's address never changes (one file per player), so a new one needs a new ?v= to show.
  const [version, setVersion] = useState(() => Date.now())
  const [busy, setBusy] = useState<null | 'file' | 'body' | 'save'>(null)
  const [error, setError] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const hosted = useIsHostedOasis()
  const worn = useOasisStore(s => s.avatar3dUrl)
  const body = worn || profile.avatar_3d_url || DEFAULT_PROFILE_AVATAR_3D_URL
  const shownName = resolveVisitorDisplayName(getOrCreatePresencePlayerId(), {
    profileName: profile.displayName,
    storedName: readStoredPresenceName(),
  })
  const picture = withProfileAvatarBust(profile.avatar_url, version) || avatarPortraitUrlForAvatar(body)

  // A new picture pays once ever (the owner, 15 Dec: he could not tell if it paid); the banner says what happened.
  const done = () => { setVersion(Date.now()); setChoosing(false); profileChanged(); void claimProfileChangeXp('profile-picture', hosted) }
  const fromFile = async (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { setError('That file is not a picture (JPEG, PNG, WebP or GIF).'); return }
    const plan = pictureUploadPlan(file.size, hosted)
    if (plan === 'too-big') { setError(`The picture is ${(file.size / 1024 / 1024).toFixed(1)} MB; at most ${LOCAL_PICTURE_MAX_BYTES / 1024 / 1024} MB.`); return }
    setBusy('file'); setError(null)
    try {
      // On the deployed Oasis a phone photo is bigger than its door takes in one request (2 MB): made smaller here first.
      const picture = plan === 'shrink' ? await shrinkPicture(file) : file
      if (hosted && picture.size > HOSTED_PICTURE_MAX_BYTES) throw new Error(`The picture is ${(picture.size / 1024 / 1024).toFixed(1)} MB and could not be made smaller here; at most ${(HOSTED_PICTURE_MAX_BYTES / 1024 / 1024).toFixed(1)} MB.`)
      await uploadPicture(picture, picture === file ? file.name : 'picture.jpg')
      done()
    } catch (err) { setError(errorText(err)) } finally { setBusy(null) }
  }
  const fromBody = async () => {
    setBusy('body'); setError(null)
    try { await uploadPicture(await renderBodyPortrait(body), 'portrait.png'); done() } catch (err) { setError(errorText(err)) } finally { setBusy(null) }
  }
  const save = async () => {
    if (name.trim().length < 2) return
    setBusy('save'); setError(null)
    try {
      const response = await fetch('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ display_name: name.trim(), bio: bio.trim() }) })
      if (!response.ok) {
        const failed = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(failed.error || `Not saved (HTTP ${response.status})`)
      }
      rememberPresenceDisplayName(name.trim())
      setEditing(false)
      profileChanged()
    } catch (err) { setError(errorText(err)) } finally { setBusy(null) }
  }

  return (
    <KitCard>
      <div className="flex flex-col items-center gap-3">
        <button type="button" title="Change your picture" data-character-picture onClick={() => setChoosing(value => !value)} className="group relative h-36 w-36 overflow-hidden rounded-full" style={{ boxShadow: '0 0 0 2px var(--kit-accent, rgba(201,162,86,0.7)), 0 0 26px rgba(245,201,106,0.3)' }}>
          {/* The first letter underneath; the picture over it, or gone if it does not load. */}
          <span className={`${TEXT.title} absolute inset-0 flex items-center justify-center text-[56px]`}>{badgeInitialsForName(shownName)}</span>
          {picture && (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={picture} src={picture} alt="" className="relative h-full w-full object-cover" onError={event => { event.currentTarget.style.display = 'none' }} />
          )}
          <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1 text-center text-[11px] font-bold uppercase tracking-[0.12em] text-white opacity-0 transition-opacity group-hover:opacity-100">{busy === 'file' || busy === 'body' ? 'saving…' : 'change'}</span>
        </button>
        {choosing && (
          <div className="flex flex-wrap justify-center gap-2" data-character-picture-choices>
            <KitButton onClick={() => fileRef.current?.click()} disabled={busy !== null}>{busy === 'file' ? 'Saving…' : 'From a file'}</KitButton>
            <KitButton onClick={() => void fromBody()} disabled={busy !== null} title="A head-and-shoulders picture of the body you wear">{busy === 'body' ? 'Drawing…' : 'Portrait of my body'}</KitButton>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={event => { void fromFile(event.target.files?.[0]); event.target.value = '' }} />

        {editing ? (
          <div className="flex w-full flex-col gap-2" data-character-edit>
            <KitTextField label="Name" value={name} maxLength={30} autoFocus onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void save() }} />
            <KitTextField label="About you" multiline rows={2} maxLength={200} value={bio} placeholder="optional" onChange={event => setBio(event.target.value)} />
            <div className="flex gap-2">
              <KitButton variant="primary" onClick={() => void save()} disabled={busy !== null || name.trim().length < 2}>{busy === 'save' ? 'Saving…' : 'Save'}</KitButton>
              <KitButton onClick={() => setEditing(false)}>Cancel</KitButton>
            </div>
          </div>
        ) : (
          <div className="text-center">
            <div className={`${TEXT.title} text-[24px] leading-tight`} data-character-name>{shownName}</div>
            {/* No level title (the owner, 26 Nov: drop them for now): Level 5 and nothing else. */}
            <div className={`${TEXT.label} mt-1`}>Level {profile.level}</div>
            {profile.bio && <div className={`${TEXT.note} mt-1`}>{profile.bio}</div>}
          </div>
        )}
        {error && <div className={`${TEXT.note} text-center`} role="alert">{error}</div>}
        <div className="flex flex-wrap justify-center gap-2">
          {!editing && <KitButton data-character-edit-name onClick={() => { setName(shownName); setBio(profile.bio || ''); setEditing(true) }}>Edit name and bio</KitButton>}
          <KitButton variant="primary" data-character-avatar onClick={onPickAvatar}>
            {profile.avatar_3d_url ? 'Change body' : 'Choose a body'}
          </KitButton>
        </div>
      </div>
    </KitCard>
  )
}

/** Spending skill points on the wizard's stats (moved in from the old Profile panel's Skills tab). */
function WizardStats({ profile }: { profile: Profile }) {
  const [spending, setSpending] = useState<PlayerSkillKey | null>(null)
  const skills = profile.skills ?? DEFAULT_PLAYER_SKILLS
  const unspent = profile.unspentSkillPoints ?? 0
  const spend = async (skill: PlayerSkillKey) => {
    if (spending || unspent <= 0 || (skills[skill] ?? 0) >= PLAYER_SKILL_CAP) return
    setSpending(skill)
    // A spend that did not go through says why (the install film, 4 Dec: the page server had stopped, and +1 did
    // nothing at all).
    try {
      const response = await fetch('/api/profile/skills', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skill }) })
      if (response.ok) profileChanged()
      else {
        const answer = await response.json().catch(() => ({})) as { error?: string }
        showNotice(`The point was not spent: ${answer.error || `the Oasis answered ${response.status}`}.`, 'error')
        profileChanged()
      }
    } catch {
      showNotice('The point was not spent: the Oasis is not answering (Settings > Misc shows if its page server stopped).', 'error')
    } finally { setSpending(null) }
  }
  return (
    <KitCard title="Stat points" data-character-stats>
      <div className={`${TEXT.note} mb-2`}>{unspent > 0 ? `${unspent} point${unspent === 1 ? '' : 's'} to spend` : 'No points to spend; a level up brings more.'}</div>
      <div className="flex flex-col gap-2">
        {PLAYER_SKILL_DEFS.map(skill => {
          const rank = skills[skill.id] ?? 0
          const canSpend = unspent > 0 && rank < PLAYER_SKILL_CAP
          return (
            <div key={skill.id} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className={TEXT.strong}>{skill.label} <span className="opacity-60">· {rank >= PLAYER_SKILL_CAP ? 'max' : `rank ${rank}`}</span></div>
                <div className={`${TEXT.note} text-[12px]`}>{summarizeSkill(skill.id, skills)}</div>
              </div>
              <KitButton onClick={() => void spend(skill.id)} disabled={!canSpend || spending !== null} title={canSpend ? `Next: ${summarizeSkill(skill.id, { ...skills, [skill.id]: rank + 1 })}` : undefined}>{spending === skill.id ? '…' : '+1'}</KitButton>
            </div>
          )
        })}
      </div>
    </KitCard>
  )
}

/**
 * The Academy's live map, its polling and this machine's accounts belong to the local Oasis. The deployed demo shows
 * the Skills and Keys tabs too (the owner, 15 Dec, for the workshop), but as browser-only panels: the public skill
 * catalog and a key checklist ticked in the visitor's own browser (HostedAcademyPanel; KeychainPanel routes itself),
 * never a local API.
 */
function useAcademyHere(): { academy: boolean; hosted: boolean } {
  const academy = useAcademyEnabled()
  const hosted = useIsHostedOasis()
  return { academy: academy && !hosted, hosted }
}

function useNarrowScreen(): boolean {
  const query = '(max-width: 1279px)'
  return useSyncExternalStore(
    fn => { const m = window.matchMedia(query); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn) },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

// ─── the Character tab ──────────────────────────────────────────────────────

function CharacterTabView({ profile, onPickAvatar, onWearBody, focusSection }: { profile: Profile | null; onPickAvatar: () => void; onWearBody: (avatarUrl: string) => void; focusSection: CharacterSection | null }) {
  const subscriptions = shownAccounts(useOasisStore(st => st.agentEngine.connection.server?.accounts || null))
  const keys = useSyncExternalStore(subscribeKeychain, () => getKeychainState().keys, () => getKeychainState().keys)
  const trainees = useSyncExternalStore(subscribeAcademy, () => getAcademyState().trainees, () => getAcademyState().trainees)
  const { academy, hosted } = useAcademyHere()
  const worn = useOasisStore(s => s.avatar3dUrl)
  useEffect(() => { if (!hosted) void refreshKeychainIfOlder() }, [hosted])
  // Under xl (1280 px) the body sits under the name card; from xl it is the side portrait. Only one place at a time (one 3D view, never two).
  const narrow = useNarrowScreen()

  if (!profile) return <div className={`${TEXT.note} p-8 text-center`}>Reading your character…</div>
  const level = levelProgressNumbers(profile.xp, profile.levelProgress, profile.xpToNext)
  const logins = keys.filter(key => key.kind === 'subscription' && key.state === 'have')
  const held = keys.filter(key => key.state === 'have').length
  const training = trainees.filter(trainee => trainee.training)
  const sources = profile.xpSources
  const body = worn || profile.avatar_3d_url || DEFAULT_PROFILE_AVATAR_3D_URL

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-4 overflow-y-auto pr-1 md:grid-cols-[minmax(240px,300px)_1fr]" data-character-tab="character">
      {/* Who you are */}
      <div className="flex flex-col gap-3">
        <WhoYouAre profile={profile} onPickAvatar={onPickAvatar} />
        {/* One column (a phone): the turning body right under the name card, above Vitals (the owner, 28 Nov). */}
        {narrow && (
          <KitCard className="!p-0 overflow-hidden">
            <BodyShowcase url={body} className="h-[min(420px,52dvh)] w-full" />
          </KitCard>
        )}
        <KitCard title="Vitals">
          <div className="flex flex-col gap-2">
          <KitProgress label="Health" value={profile.hp ?? 100} max={profile.maxHp ?? 100} format={(value, max) => `${number(value)} / ${number(max)}`} accent="#ef4444" />
          <KitProgress label="Mana" value={profile.mana ?? 0} max={profile.maxMana ?? 20} format={(value, max) => `${number(value)} / ${number(max)}`} accent="#60a5fa" />
          </div>
        </KitCard>
        {/* The old quests are not shown: quests are being redesigned with the Academy (the owner, 26 Nov). */}
        <WizardStats profile={profile} />
        {/* The deployed Oasis's credits: what is left, what each spell costs, what went (nothing elsewhere). The credits chip opens the menu here. */}
        <CreditsCard focusSection={focusSection} />
      </div>

      {/* Level, accounts, agents */}
      <div className="flex min-h-0 min-w-0 flex-col gap-3">
        {/* Level, compact (the owner, 26 Nov: "level stays, smaller"), so the body can turn under it. */}
        <KitCard data-character-xp>
          <div className="flex items-center gap-4">
            <div className="shrink-0 text-center">
              <div className={TEXT.label}>Level</div>
              <div className={`${TEXT.title} text-[34px] leading-none`}>{profile.level}</div>
            </div>
            <div className="min-w-0 flex-1">
              <KitProgress label={`${number(profile.xp)} XP · ${number(level.left)} to level ${profile.level + 1}`} value={level.into} max={level.span} format={(value, max) => `${number(value)} / ${number(max)}`} accent="#ffd66b" />
              {sources && typeof sources.mindcraft === 'number' && (
                <div className={`${TEXT.note} mt-1 text-[12px]`}>
                  {number(Math.round(sources.mindcraft))} XP from your time in the Oasis{sources.since ? ` since ${new Date(`${sources.since}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''}: one XP for every minute of counted work, and the bonuses of missions kept.
                </div>
              )}
            </div>
          </div>
        </KitCard>
        {/* The body you wear, turning; drag to turn it (the owner: "like in a cool game... a showcase window").
            A tall portrait beside the accounts and agents, not a widescreen strip (the owner, 13 Dec: cramped): the camera
            fits the body's height, so the taller the window the bigger the body. */}
        <div className="flex min-w-0 flex-col gap-3 xl:min-h-0 xl:max-h-[max(500px,calc(100vh-290px))] xl:flex-1 xl:flex-row xl:items-stretch">
        {!narrow && (
          <div className="xl:w-[min(42%,420px)] xl:shrink-0" data-character-body>
            <KitCard className="h-full !p-0 overflow-hidden">
              <BodyShowcase url={body} className="h-full min-h-[500px] w-full" />
            </KitCard>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3 xl:min-h-0">
        {/* The deployed Oasis shows no token-maxing, so the right side holds the bodies to wear (the owner, 15 Dec); a
            phone keeps the Avatar Picker (the one-column layout above), and an install keeps its accounts. */}
        {hosted && !narrow && <div className="xl:min-h-0 xl:flex-1"><CharacterAvatarGrid currentAvatarUrl={body} onSelect={onWearBody} onOpenPicker={onPickAvatar} /></div>}
        {!hosted && <KitCard>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <div className={TEXT.label}>Accounts</div>
            {academy && <button type="button" className={TEXT.link} onClick={() => setCharacterTab('keys')}>{keys.length ? `${held} of ${keys.length} keys held` : 'keys'} →</button>}
          </div>
          {logins.length
            ? logins.map(key => (
              <div key={key.id} className="flex items-baseline justify-between gap-3 py-0.5">
                <span className={TEXT.strong}>{key.name}</span>
                <span className={`${TEXT.note} text-right`}>{key.found[0]?.label || 'held'}</span>
              </div>
            ))
            : <div className={TEXT.note}>{keys.length ? 'No subscription login found on this machine.' : 'Looking…'}</div>}
          {/* Every Claude subscription the agents run on (the engine's accounts), each with its own week: the owner,
              26 Nov: "in accounts I'm seeing one account". */}
          {subscriptions.length > 0 && (
            <div className="mt-2 border-t border-white/10 pt-1.5" data-character-subscriptions>
              <div className={TEXT.note}>Claude subscriptions the agents run on</div>
              {subscriptions.map(account => {
                const out = Boolean(account.exhaustedUntil && account.exhaustedUntil > Date.now())
                return (
                  <div key={account.id} className="flex items-baseline justify-between gap-3 py-0.5" title={account.email || undefined}>
                    <span className={TEXT.strong}>{account.cli ? 'Command line login' : account.label}{account.plan ? ` · ${account.plan}` : ''}</span>
                    <span className={`${TEXT.note} text-right`}>{out ? `out until ${new Date(account.exhaustedUntil!).toTimeString().slice(0, 5)}` : `${windowText(account, 'five_hour')} · ${windowText(account, 'seven_day')}${paceText(account) ? ` · ${paceText(account)}` : ''}`}</span>
                  </div>
                )
              })}
            </div>
          )}
          <div className="mt-2 pt-1"><ClaudeTokenScore /></div>
        </KitCard>}

        {academy && (
          <KitCard>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <div className={TEXT.label}>Your agents in training</div>
              <button type="button" className={TEXT.link} onClick={() => setCharacterTab('skills')}>skill map →</button>
            </div>
            {training.length
              ? training.map(trainee => (
                <div key={trainee.key} className="flex items-baseline justify-between gap-3 py-0.5">
                  <span className={TEXT.strong}>{trainee.name}{trainee.stone ? ' (stone)' : ''}</span>
                  <span className={TEXT.note}>{trainee.level.name} · {number(trainee.xp.score)} XP</span>
                </div>
              ))
              : <div className={TEXT.note}>Nobody yet. On the Skills tab, pick one of your agents under Trainee.</div>}
          </KitCard>
        )}
        </div>
        </div>
      </div>
    </div>
  )
}

// ─── the menu ───────────────────────────────────────────────────────────────

function Menu() {
  const { tab, focusKey, focusNonce, focusSection } = useCharacterState()
  const { academy, hosted } = useAcademyHere()
  // Kept for the page's life (src/lib/cached-json.ts): the menu opens on what is known, refreshed behind it.
  const profile = useCachedJson<Profile>(PROFILE_URL, 30_000) || null
  const [picking, setPicking] = useState(false)
  const wornAvatar = useOasisStore(s => s.avatar3dUrl)
  const setAvatar3dUrl = useOasisStore(s => s.setAvatar3dUrl)
  const { reader, readerMap, trainees } = useSyncExternalStore(subscribeAcademy, getAcademyState, getAcademyState)
  const sheetContent = useSyncExternalStore(subscribeAcademy, () => readerContent(), () => null)
  const sheetTrainee = useSyncExternalStore(subscribeAcademy, () => readerTrainee(), () => null)
  const sheetSkill = readerMap && reader ? sheetContent?.skills.find(skill => skill.id === reader) || null : null

  const loadProfile = useCallback(() => { void invalidateCachedJson(PROFILE_URL) }, [])
  // Wearing a body (from the Avatar Picker or the grid): serialized latest-choice-wins controller
  // shared across Menu mounts so a delayed earlier pick can never overwrite a newer pick on disk.
  const menuMountedRef = useRef(true)
  useEffect(() => {
    menuMountedRef.current = true
    return () => { menuMountedRef.current = false }
  }, [])
  characterWearDeps = {
    getCurrentAvatarUrl: () => useOasisStore.getState().avatar3dUrl || profile?.avatar_3d_url || null,
    applyAvatarUrl: url => setAvatar3dUrl(url),
    closePicker: () => { if (menuMountedRef.current) setPicking(false) },
    invalidateProfile: loadProfile,
    claimXp: (_before, _next) => { void claimProfileChangeXp('avatar-body', hosted) },
    defaultAvatarUrl: DEFAULT_PROFILE_AVATAR_3D_URL,
  }
  const wearBody = useCallback(
    (avatarUrl: string | null) => characterWearController.wearLocalPath(avatarUrl),
    [],
  )

  // The Academy's data: the village polls it already; elsewhere the menu does while it is open.
  useEffect(() => (isVillageProfileClient() || hosted ? undefined : startAcademyRefresh()), [hosted])
  // The map and the keychain run only while their tab is on screen.
  useEffect(() => {
    setAcademyMapShown(academy && tab === 'skills')
    setKeychainShown(academy && tab === 'keys')
    return () => {
      setAcademyMapShown(false)
      setKeychainShown(false)
    }
  }, [tab, academy])
  useEffect(() => { if (focusKey) clearCharacterFocus() }, [focusKey])

  const tabs = CHARACTER_TABS.filter(item => academy || hosted || item.id === 'character')
  const shownTab: CharacterTab = tabs.some(item => item.id === tab) ? tab : 'character'

  return (
    <div
      // Clear of the HUD rail (Menu, World, Spells, Agents) down the left edge.
      className="fixed inset-0 flex items-center justify-center p-[3vh] md:pl-[180px] md:pr-[4vw]"
      style={{ zIndex: 'var(--z-place)', background: 'radial-gradient(ellipse at center, rgba(5,8,18,0.5) 0%, rgba(2,4,10,0.8) 100%)', backdropFilter: 'blur(9px) saturate(0.8)', WebkitBackdropFilter: 'blur(9px) saturate(0.8)', animation: 'characterMenuIn 220ms ease-out' }}
      onMouseDown={event => { if (event.target === event.currentTarget) closeCharacter() }}
      onContextMenu={event => event.preventDefault()}
    >
      <style>{'@keyframes characterMenuIn { from { opacity: 0; transform: scale(0.985) } to { opacity: 1; transform: none } }'}</style>
      <KitPanel
        data-ui-panel="character-menu"
        title={profile ? `${resolveVisitorDisplayName(getOrCreatePresencePlayerId(), { profileName: profile.displayName, storedName: readStoredPresenceName() })} · Level ${profile.level}` : 'Character'}
        onClose={closeCharacter}
        headerExtra={<div className="min-w-[280px]" role="tablist"><KitTabs tabs={tabs.map(item => ({ id: item.id, label: item.label, title: item.hint }))} active={shownTab} onChange={setCharacterTab} /></div>}
        className="h-full max-h-[940px] w-full max-w-[2000px]"
      >
        <div className="relative h-full min-h-[60vh]">
          <ProfileChangeToast />
          {shownTab === 'character' && <CharacterTabView profile={profile} onPickAvatar={() => setPicking(true)} onWearBody={avatarUrl => { void wearBody(avatarUrl) }} focusSection={focusSection} />}
          {shownTab === 'skills' && (
            <KitCard className="relative h-[calc(100%-2px)] min-h-[60vh] overflow-hidden !p-0" data-character-tab="skills">
              {hosted ? <HostedAcademyPanel /> : <SkillMapBoard />}
            </KitCard>
          )}
          {shownTab === 'keys' && (
            <div className="h-full min-h-[60vh]" data-character-tab="keys">
              <KeychainPanel focusKey={focusKey} focusNonce={focusNonce} />
            </div>
          )}
        </div>
      </KitPanel>

      {sheetSkill && sheetContent && <AcademySheet skill={sheetSkill} content={sheetContent} trainee={sheetTrainee} trainees={trainees} />}

      {picking && (
        <AvatarGallery
          currentAvatarUrl={wornAvatar || profile?.avatar_3d_url || null}
          onSelect={wearBody}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}

/** Mounted once in the Scene: the keys, and the menu while it is open. */
/** The topmost open thing is one of the rail's menus, which K replaces. */
function railMenuOnTop(): boolean {
  const top = topmostLayer()
  return Boolean(top && ['spellbook', 'settings', 'world-menu'].includes(top.id))
}

export function CharacterMenu() {
  const { open } = useCharacterState()
  const { academy } = useAcademyHere()
  const focusedAgentId = useOasisStore(s => s.agentEngine.focusedAgentId)
  useUILayer(CHARACTER_MENU_LAYER, open)
  // The place layer (src/lib/ui-kit/layers.ts). Esc when it is the topmost: an open sheet first, then the menu.
  // One of the rail's menus: opening it (K) closes the spell book, Settings or World, as they close each other.
  useRailMenuExclusion('character', open, closeCharacter)
  useLayer('character-menu', 'place', open, () => {
    const reader = getAcademyState()
    if (reader.reader && reader.readerMap) closeAcademyReader()
    else closeCharacter()
  })

  // The menu needs a free mouse.
  useEffect(() => {
    if (open) useInputManager.getState().releasePointerLock()
  }, [open])
  // An agent was opened (N, a notification): its panel takes over.
  useEffect(() => {
    if (focusedAgentId) closeCharacter()
  }, [focusedAgentId])
  // Something popped every UI layer (a click in the world): the menu goes with them.
  useEffect(() => useInputManager.subscribe((state, prev) => {
    if (prev._uiLayerStack.includes(CHARACTER_MENU_LAYER) && !state._uiLayerStack.includes(CHARACTER_MENU_LAYER)) closeCharacter()
  }), [])

  // K opens and closes it (on Character). Esc: the open sheet first, then the menu.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!matchesControl(event.code, 'character') && event.code !== 'Escape') return
      const character = getCharacterState()
      const reader = getAcademyState()
      const action = characterKeyAction({
        code: event.code,
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        repeat: event.repeat,
        typing: isTypingTarget(event.target),
        open: character.open,
        tab: character.tab,
        readerOpen: Boolean(reader.reader && reader.readerMap),
        agentOpen: Boolean(useOasisStore.getState().agentEngine.focusedAgentId),
        // K also works over another rail menu (the spell book, Settings, World): it replaces it (Hustler, 23 Nov).
        worldKeysFree: useInputManager.getState().can().enterFocuses || railMenuOnTop(),
      })
      // Esc with a sheet from the map open: the sheet goes (the village's reader does this too; elsewhere it is us).
      if (!action && event.code === 'Escape' && character.open && reader.reader && reader.readerMap && !isTypingTarget(event.target)) {
        closeAcademyReader()
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      if (!action) return
      // K needs the Academy; Esc always closes.
      if (action !== 'close' && !academy) return
      if (action === 'open') openCharacter()
      else closeCharacter()
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [academy])

  return open ? <Menu /> : null
}
