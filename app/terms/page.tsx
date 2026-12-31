import Link from 'next/link'

export const metadata = {
  title: 'Terms of Service | FaithSync',
  description: 'Terms of service for using FaithSync.',
}

export default function TermsOfServicePage() {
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
          <h1 className="text-3xl font-black tracking-tight">Terms of Service</h1>
          <p className="text-xs text-text-muted">Last updated: December 2026</p>
        </div>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">1. Acceptance of Terms</h2>
          <p>
            By accessing or using FaithSync, you agree to use the app respectfully for personal spiritual
            growth, prayer, Bible study, and Christian accountability.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">2. Community Conduct</h2>
          <p>
            Users are expected to keep Community Square posts, buddy chats, and group sessions encouraging,
            respectful, and free of harassment or spam.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">3. Third-Party Services</h2>
          <p>
            Optional YouTube Music playback inside FaithSync uses YouTube&apos;s official player and APIs and is
            subject to the{' '}
            <a
              href="https://www.youtube.com/t/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#FBBF24] underline"
            >
              YouTube Terms of Service
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  )
}
