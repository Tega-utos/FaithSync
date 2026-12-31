import Link from 'next/link'

export const metadata = {
  title: 'Terms & Conditions | FaithSync',
  description: 'Terms and conditions for using FaithSync.',
}

export default function TermsOfServicePage() {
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
          <h1 className="text-3xl font-black tracking-tight">Terms &amp; Conditions</h1>
          <p className="text-xs text-text-muted">Effective Date: December 2026 &middot; FaithSync</p>
        </div>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">1. Acceptance of Terms</h2>
          <p>
            By creating an account or using FaithSync, you agree to these Terms &amp; Conditions and our{' '}
            <Link href="/privacy" className="text-[#FBBF24] font-semibold underline">
              Privacy Policy
            </Link>
            . FaithSync is built to support daily Christian prayer, Bible study, and spiritual accountability.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">2. Your Account &amp; Responsibility</h2>
          <p>
            You are responsible for keeping your login credentials secure and for all activity performed under
            your account. You agree to provide accurate profile information and not to impersonate other
            believers or create spam/automated accounts.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">3. Community Conduct &amp; Anti-Spam</h2>
          <p>
            All interactions in Community Square, Buddy Chats, Group Chats, and 3-Day Intercession windows must
            remain respectful, encouraging, and aligned with our{' '}
            <Link href="/guidelines" className="text-[#FBBF24] font-semibold underline">
              Community Guidelines
            </Link>
            . Harassment, hate speech, explicit material, solicitation, or abuse of nudges/live sessions is
            prohibited and may result in content removal or account suspension.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">4. Spiritual Tool Disclaimer</h2>
          <p>
            FaithSync is a personal devotion tracker and Christian fellowship platform. It is not a substitute
            for pastoral care, licensed medical advice, or professional mental health services. If you are in
            crisis, please contact local emergency services or a qualified professional immediately.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">5. Third-Party Content &amp; Scripture</h2>
          <p>
            Bible translations displayed inside FaithSync are provided through third-party scripture APIs for
            personal study. Optional YouTube Music embeds are governed by the{' '}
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

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">6. Changes &amp; Contact</h2>
          <p>
            We may update these terms as FaithSync grows. Continued use of the app after updates constitutes
            acceptance of the revised terms. Questions? Reach us at{' '}
            <a href="mailto:teeutos@gmail.com" className="text-[#FBBF24] font-semibold underline">
              teeutos@gmail.com
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  )
}
