import Link from 'next/link'

export const metadata = {
  title: 'Privacy Policy | FaithSync',
  description: 'How FaithSync collects, protects, and lets you control your personal and devotion data.',
}

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-background text-text-primary px-5 py-10 pb-20">
      <div className="max-w-2xl mx-auto space-y-8">
        <div className="space-y-2 border-b border-border pb-6">
          <Link
            href="/profile"
            className="text-xs font-bold text-[#FBBF24] hover:underline"
          >
            &larr; Back to FaithSync
          </Link>
          <h1 className="text-3xl font-black tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-text-muted">Effective Date: December 2026 &middot; FaithSync</p>
        </div>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">1. Information We Collect</h2>
          <p>
            When you create a FaithSync account via email/password or Google Sign-In, we store your display name,
            email address, optional church/assembly name, bio, profile photo, and daily prayer/study targets.
          </p>
          <p>
            As you use FaithSync, we also store your devotion session logs, Bible highlights, bookmarks, personal
            study notes, accountability buddy/group messages, and any Community Square reflections or comments you
            choose to publish.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">2. How We Use Your Information</h2>
          <p>
            We use your data strictly to operate FaithSync: tracking your personal prayer and Bible study streaks,
            powering live buddy and group accountability sessions, syncing your Bible study journal across devices,
            and delivering opt-in notifications you enable in Profile settings. We never sell, rent, or trade your
            personal information to third parties.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">3. Live Voice Audio &amp; Strict Anonymity</h2>
          <p>
            <strong>Live Voice Calls:</strong> Buddy and Group Clock-In audio uses real-time peer-to-peer WebRTC
            connections. FaithSync does <strong>not</strong> record, store, or transcribe your live prayer audio.
          </p>
          <p>
            <strong>Anonymous Square Posts:</strong> When you post anonymously in Community Square, your identity
            (name, avatar, user ID, and buddy status) is stripped on the server before the feed is delivered so
            other users — including your accountability buddies — cannot see who posted it.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">4. Privacy Controls &amp; Notifications</h2>
          <p>
            You control what you share at all times under <strong>Profile &rarr; Privacy &amp; Public Sharing</strong>{' '}
            (including whether to share your streak with buddies or share milestones to Community Square) and under{' '}
            <strong>Profile &rarr; Notifications</strong> (per-category toggles for Buddy alerts, Square alerts,
            Streak warnings, and Daily alarms).
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">5. Third-Party Services</h2>
          <p>
            FaithSync uses Supabase for secure authentication and encrypted database storage, standard Web Push
            services for opt-in device notifications, and optional YouTube Music embeds for worship playback
            (governed by Google&apos;s Privacy Policy when played).
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">6. Data Retention, Deletion &amp; Contact</h2>
          <p>
            You can edit your profile, remove buddies, delete Square posts/comments, or adjust permissions at any
            time inside FaithSync. To request full account and data deletion, email{' '}
            <a href="mailto:teeutos@gmail.com" className="text-[#FBBF24] font-semibold underline">
              teeutos@gmail.com
            </a>{' '}
            from your registered email address and we will permanently delete your account within 7 days.
          </p>
        </section>
      </div>
    </main>
  )
}
