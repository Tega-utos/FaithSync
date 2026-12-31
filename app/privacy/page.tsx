import Link from 'next/link'

export const metadata = {
  title: 'Privacy Policy | FaithSync',
  description: 'How FaithSync handles your account, devotion records, and optional YouTube Music connection.',
}

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-background text-text-primary px-5 py-12">
      <div className="max-w-2xl mx-auto space-y-8">
        <div className="space-y-2 border-b border-border pb-6">
          <Link
            href="/welcome"
            className="text-xs font-bold text-[#FBBF24] hover:underline"
          >
            &larr; Back to FaithSync
          </Link>
          <h1 className="text-3xl font-black tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-text-muted">Last updated: December 2026</p>
        </div>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">1. Information We Collect</h2>
          <p>
            When you create a FaithSync account using email or Google Sign-In, we store your display name,
            email address, profile avatar, daily devotion targets, prayer/study session records, and any
            accountability buddy or group messages you choose to send inside the app.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">2. How We Use Your Information</h2>
          <p>
            We use your information strictly to power FaithSync features: tracking your personal prayer and
            Bible study streaks, syncing live accountability sessions with your chosen buddies and groups,
            and sending opt-in devotion notifications. We never sell your personal data.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">3. Google &amp; YouTube API Data</h2>
          <p>
            If you optionally choose to connect your YouTube account inside the FaithSync music player, we
            request read-only access (<code>youtube.readonly</code>) solely to display your personal YouTube
            and YouTube Music playlists so you can play worship music during prayer sessions. We do not
            modify, delete, or share your YouTube data, and you can disconnect at any time inside the player.
          </p>
          <p>
            FaithSync&apos;s use and transfer to any other app of information received from Google APIs adheres
            to the{' '}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#FBBF24] underline"
            >
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">4. Data Retention &amp; Deletion</h2>
          <p>
            You may update your profile, notification permissions, or disconnect external integrations at
            any time from within FaithSync. To request full account and data deletion, contact the FaithSync
            support email listed on our app sign-in page.
          </p>
        </section>
      </div>
    </main>
  )
}
