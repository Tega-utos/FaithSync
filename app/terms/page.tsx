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
          <h2 className="text-base font-extrabold text-text-primary">3. Account Responsibility</h2>
          <p>
            You are responsible for maintaining the security of your FaithSync account credentials and for
            all activity occurring under your account.
          </p>
        </section>
      </div>
    </main>
  )
}
