/**
 * Single source of truth for App Shell visibility (Header and BottomNav).
 * Pre-auth pages (Splash, Welcome, Login, Register, Forgot/Reset Password)
 * and Onboarding setup must NEVER render the Header or BottomNav.
 */

export function shouldShowAppShell(pathname: string | null): boolean {
  if (!pathname) return false

  // Normalize path (strip trailing slash except root)
  const normalizedPath = pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname

  const preAuthRoutes = [
    '/',
    '/welcome',
    '/login',
    '/signup',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/onboarding',
    '/privacy',
    '/terms',
    '/guidelines',
  ]

  if (preAuthRoutes.includes(normalizedPath)) {
    return false
  }

  // Auth subpaths, callbacks, session-summary, full-screen chat interfaces, and in-app Bible reading
  if (
    normalizedPath.startsWith('/auth') ||
    normalizedPath.startsWith('/login') ||
    normalizedPath.startsWith('/signup') ||
    normalizedPath.startsWith('/register') ||
    normalizedPath.startsWith('/forgot-password') ||
    normalizedPath.startsWith('/reset-password') ||
    normalizedPath.startsWith('/session-summary') ||
    normalizedPath.startsWith('/buddy-chat') ||
    normalizedPath.startsWith('/group-chat') ||
    normalizedPath.startsWith('/bible')
  ) {
    return false
  }

  return true
}

export default shouldShowAppShell
