import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Privacy Policy · The Oasis (04515)',
  description:
    'Plain-language privacy policy for The Oasis (04515.xyz): Google sign-in, email magic links, cookies, local-first storage, and self-service account deletion.',
}

export default function PrivacyPage() {
  return (
    <div
      className="min-h-screen px-4 py-8 text-[#fff4e6] sm:px-8"
      style={{
        background: '#160d1c',
        backgroundImage:
          'radial-gradient(ellipse 90% 55% at 50% 0%, rgba(155, 107, 255, 0.16), transparent 60%), radial-gradient(ellipse 70% 50% at 85% 95%, rgba(255, 154, 74, 0.12), transparent 60%)',
      }}
    >
      <div className="mx-auto max-w-[760px]">
        <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[rgba(255,206,152,0.22)] pb-4">
          <a href="https://04515.xyz/" className="inline-flex items-baseline gap-2.5 text-[#fff4e6] no-underline">
            <span className="font-mono text-[13px] font-bold tracking-[0.14em] text-[#f3c37a]">04515</span>
            <span className="text-[20px] font-bold tracking-[0.06em]">The Oasis</span>
          </a>
          <a href="https://04515.xyz/" className="text-sm text-[rgba(255,238,220,0.84)] hover:text-[#f3c37a] hover:underline">
            ← Back to 04515.xyz
          </a>
        </header>

        <main className="mt-7 rounded-[20px] border border-[rgba(255,206,152,0.22)] bg-[rgba(28,16,36,0.88)] p-6 shadow-2xl sm:p-9">
          <h1 className="text-3xl font-bold tracking-wide text-[#fff4e6]">Privacy Policy</h1>
          <p className="mt-1 font-mono text-xs text-[rgba(255,230,210,0.62)]">
            Effective: December 24, 2026 · Applies to 04515.xyz, auth.04515.xyz, collab.04515.xyz, and demo.04515.xyz
          </p>

          <div className="my-5 rounded-xl border border-[rgba(243,195,122,0.32)] bg-[rgba(243,195,122,0.08)] p-4 text-sm leading-relaxed text-[#fff4e6]">
            <strong>Short version:</strong> The Oasis is local-first. Your local worlds, AI agent conversations, project
            files, and API keys stay on your own computer. Signing in is optional; we collect only what is needed to sign you
            in and keep your handle, avatar, and progress — with zero advertising cookies and zero selling of your data.
          </div>

          <section className="mt-6 space-y-2 text-[15px] leading-relaxed text-[rgba(255,238,220,0.84)]">
            <h2 className="text-lg font-bold text-[#f3c37a]">1. What stays on your own machine</h2>
            <p>
              When you install and run The Oasis locally, your 3D worlds, local AI agent transcripts, project files, voice
              transcripts, and provider API keys remain on your own computer. Nothing from a local install is uploaded to our
              servers unless you explicitly publish a world, enter a shared Online World, or sign in to an Oasis account.
              When signed in on a page with Unified Auth enabled, your browser may automatically sync local anonymous
              progress (XP, unlocked milestone badges, and a chosen display handle or gallery avatar slug) to{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.04515.xyz</code> using a persistent browser ID
              so progress is preserved.
            </p>
          </section>

          <section className="mt-6 space-y-2 text-[15px] leading-relaxed text-[rgba(255,238,220,0.84)]">
            <h2 className="text-lg font-bold text-[#f3c37a]">2. Sign-in &amp; account information</h2>
            <p>
              Creating an Oasis account on <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.04515.xyz</code>{' '}
              is optional. If you sign in with Google or an email magic link, we use Supabase Auth hosted in Frankfurt,
              Germany (EU) solely to verify your identity, and store a minimal account record on our own server in Germany:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Verified email address &amp; identity provider subject ID:</strong> kept only inside our authentication
                database (<code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.db</code>) to sign you in and
                prevent duplicate account takeovers. Your email is <strong>never</strong> shown publicly or sent to Online
                World rooms or ad networks.
              </li>
              <li>
                <strong>Display handle &amp; profile fields:</strong> if you sign in with Google, your Google profile display
                name becomes your starting handle (which you can change anytime on{' '}
                <a href="https://auth.04515.xyz/account" className="text-[#f3c37a] underline">
                  auth.04515.xyz/account
                </a>
                ). If you sign in with an email magic link, your account starts with a generic placeholder (
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">Wanderer</code>) — we never derive a public
                handle from your email address. We also store your optional shipped gallery avatar slug and synced progress
                fields.
              </li>
              <li>
                <strong>At Supabase, our sign-in service:</strong> your email address and, with Google, your Google account ID,
                name and profile picture address as Google sends them. We do not use the picture.
              </li>
              <li>
                <strong>Linked local device keys (optional):</strong> if you explicitly link a local Oasis install, we store
                only a public-key hash and device label — never your private key.
              </li>
            </ul>
            <p>
              For Google sign-in we request only basic identity scopes (
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">openid</code>,{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">email</code>,{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">profile</code>) to verify your email and set your
              initial display handle. We do not access Google Drive, Gmail, Contacts, Calendar, or any other Google Workspace
              data.
            </p>
          </section>

          <section className="mt-6 space-y-2 text-[15px] leading-relaxed text-[rgba(255,238,220,0.84)]">
            <h2 className="text-lg font-bold text-[#f3c37a]">3. Cookies, browser storage, hosted demo &amp; server logs</h2>
            <p>
              We use <strong>zero advertising cookies</strong>, <strong>zero third-party ad trackers</strong>, and{' '}
              <strong>zero cross-site tracking pixels</strong>. Our first-party hosts set only functional and security cookies:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>On <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.04515.xyz</code>:</strong>{' '}
                host-only <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">__Host-oasis_id</code> (HttpOnly,
                Secure, SameSite=Lax signed session cookie) and{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">__Host-oasis_pkce</code> (10-minute encrypted
                sign-in handshake cookie cleared right after sign-in). Google sign-in also uses{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">__Host-oasis_google</code> (10 minutes,
                encrypted, cleared when Google sends you back) and, only if that sign-in failed,{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">__Host-oasis_google_old</code> (at most
                one day, so the next try takes our other sign-in path). None of them is a wildcard cookie.
              </li>
              <li>
                <strong>
                  On hosted Oasis apps (<code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">demo.04515.xyz</code>,{' '}
                  <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">collab.04515.xyz</code>):
                </strong>{' '}
                first-party app cookies <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">oasis_session</code>,{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">oasis-viewer-id</code>, and (on the browser demo){' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">oasis_copy</code> (1-day demo copy cookie) keep
                your anonymous session, profile, and world state across visits. Hosted usage events are logged under a{' '}
                <strong>daily rotating pseudonym</strong> rather than a cross-day ad identifier. When optional hosted AI
                spells are enabled in the browser demo, spell prompts are sent to <strong>OpenRouter</strong> to generate
                responses.
              </li>
              <li>
                <strong>Browser <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">localStorage</code>:</strong>{' '}
                stores local settings, anonymous onboarding progress, and a persistent browser ID used when syncing anonymous
                progress to a signed-in account.
              </li>
              <li>
                <strong>Web server access &amp; error logs:</strong> our nginx reverse proxy on our server in Germany records visitor IP
                addresses (<code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">$remote_addr</code>) in its access
                logs for <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.04515.xyz</code>,{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">collab.04515.xyz</code>, and{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">demo.04515.xyz</code> (query strings, Referer
                headers, cookies, and sign-in codes are omitted on{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.04515.xyz</code> and{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">collab.04515.xyz</code> access logs; nginx error
                logs on <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">collab.04515.xyz</code> and{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">demo.04515.xyz</code> may record IP addresses,
                request URLs, and Referer headers when errors occur). Nginx logs rotate
                daily and keep up to <strong>14 daily rotated files plus the current day</strong> (typically 14–15 days on
                active logs; quiet logs rotate only on days with entries). The static landing page at{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">04515.xyz</code> is hosted on Vercel under
                Vercel&apos;s standard infrastructure logging.
              </li>
            </ul>
          </section>

          <section className="mt-6 space-y-2 text-[15px] leading-relaxed text-[rgba(255,238,220,0.84)]">
            <h2 className="text-lg font-bold text-[#f3c37a]">4. Online Worlds &amp; shared spaces</h2>
            <p>
              If you enter or publish a shared world on{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">collab.04515.xyz</code>, other participants can see
              your chosen display handle, avatar, and the objects or worlds you explicitly place or publish there. Short-lived
              (60-second) signed join tickets carry only your opaque account ID and display handle — never your email address.
            </p>
          </section>

          <section className="mt-6 space-y-2 text-[15px] leading-relaxed text-[rgba(255,238,220,0.84)]">
            <h2 className="text-lg font-bold text-[#f3c37a]">5. Sessions &amp; self-service account deletion</h2>
            <p>
              Account sessions expire automatically after a <strong>7-day sliding inactivity window</strong> (or a{' '}
              <strong>30-day hard cap</strong> from sign-in). You can revoke all active sessions immediately at any time on{' '}
              <a href="https://auth.04515.xyz/account" className="text-[#f3c37a] underline">
                auth.04515.xyz/account
              </a>{' '}
              (&ldquo;Sign out everywhere&rdquo;). Operational server logs exclude passwords, session cookies, and sign-in
              codes.
            </p>
            <p>
              You can delete your Oasis account yourself immediately at{' '}
              <a href="https://auth.04515.xyz/account" className="text-[#f3c37a] underline">
                auth.04515.xyz/account
              </a>{' '}
              (&ldquo;Delete my account&rdquo;). Here is exactly what that button does and does not remove:
            </p>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Removed immediately:</strong> deletes your account row, profile handle/avatar, and all linked local
                device keys from our <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.db</code> database on
                our server in Germany (with SQLite <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">secure_delete</code>{' '}
                enabled and immediate WAL truncation so deleted records are overwritten on disk), and immediately ends every
                active session on all browsers.
              </li>
              <li>
                <strong>Not removed at Supabase:</strong> our server holds only Supabase&apos;s public publishable key (never
                an admin or service-role key), so deleting your Oasis account does not delete the underlying email / Google
                sign-in record inside Supabase Auth (Frankfurt, EU). Signing in again later creates a brand-new, empty Oasis
                account.
              </li>
              <li>
                <strong>Older server upgrade snapshots:</strong> before database schema upgrades, our server keeps at most the
                3 newest <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">.pre-v*</code> safety snapshots of{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">auth.db</code>; prior rows may remain inside those
                snapshots until rotated out by future upgrades.
              </li>
              <li>
                <strong>Previously published Online Worlds &amp; local PC files:</strong> Online Worlds do not store your
                Oasis account ID directly, so deleting your Oasis account does not automatically remove worlds you published
                on <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">collab.04515.xyz</code> (delete those worlds
                inside Online Worlds first if you want them removed). Local Oasis worlds and files stay on your own computer.
              </li>
            </ul>
          </section>

          <section className="mt-6 space-y-2 text-[15px] leading-relaxed text-[rgba(255,238,220,0.84)]">
            <h2 className="text-lg font-bold text-[#f3c37a]">6. Write to us</h2>
            <p>
              Questions about your data or about this policy:{' '}
              <a href="https://demo.04515.xyz/contact" className="text-[#f3c37a] underline">
                demo.04515.xyz/contact
              </a>
              . You need no account and no email address for it. After sending, the page shows you a reference once; with it
              you read our answer on the same page. We keep your message, the time it came and our answer, not linked to an
              account, and delete them from our server 90 days after you wrote.
            </p>
          </section>
        </main>

        <footer className="mt-6 flex flex-wrap justify-between gap-3 text-xs text-[rgba(255,230,210,0.62)]">
          <span>The Oasis · 04515.xyz · Open-source (MIT)</span>
          <span>
            <a href="https://04515.xyz/" className="hover:text-[#f3c37a]">Home</a> ·{' '}
            <a href="https://auth.04515.xyz/account" className="hover:text-[#f3c37a]">Account &amp; Deletion</a> ·{' '}
            <a href="https://github.com/Parzival-Moksha/uploader" rel="noopener noreferrer" className="hover:text-[#f3c37a]">
              GitHub
            </a>
          </span>
        </footer>
      </div>
    </div>
  )
}
