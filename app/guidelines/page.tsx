import Link from 'next/link'

export const metadata = {
  title: 'Community Guidelines | FaithSync',
  description: 'Standards for respectful Christian fellowship and accountability on FaithSync.',
}

export default function CommunityGuidelinesPage() {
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
          <h1 className="text-3xl font-black tracking-tight">Community Guidelines</h1>
          <p className="text-xs text-text-muted">Building a safe, Christ-centered sanctuary together</p>
        </div>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">1. Encourage, Never Condemn</h2>
          <p>
            FaithSync exists to help believers stay consistent in prayer and Scripture. Use nudges, comments,
            and accountability chats to lift one another up with grace, humility, and love.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">2. Protect Confidentiality &amp; Anonymity</h2>
          <p>
            Treat prayer requests shared in Buddy Chats, Groups, and 3-Day Intercession windows as sacred and
            confidential. Never attempt to uncover or pressure someone who chose to post anonymously in
            Community Square.
          </p>
        </section>

        <section className="space-y-2.5 text-sm leading-relaxed text-text-secondary">
          <h2 className="text-base font-extrabold text-text-primary">3. Zero Tolerance for Abuse or Spam</h2>
          <p>
            Harassment, inappropriate imagery, financial solicitation, divisive arguments, or spam will not be
            tolerated. Please report any concerns directly to{' '}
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
