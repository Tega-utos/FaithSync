import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { Database } from '@/types/database.types'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const pathname = request.nextUrl.pathname

  // Skip static assets, internal Next.js files, API endpoints, and OAuth callbacks
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/assets') ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/auth') ||
    pathname.includes('.') ||
    pathname === '/favicon.ico'
  ) {
    return supabaseResponse
  }

  const isPublicAuthRoute =
    pathname === '/' ||
    pathname === '/welcome' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/register' ||
    pathname === '/forgot-password' ||
    pathname === '/reset-password' ||
    pathname.startsWith('/auth')

  // Fast-path cookie-less public routes (and startup healthchecks) without a Supabase network round-trip
  const hasAuthCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') || c.name.includes('auth-token'))

  if (!hasAuthCookie) {
    if (isPublicAuthRoute || pathname === '/onboarding') {
      return supabaseResponse
    }
    const url = request.nextUrl.clone()
    url.pathname = '/welcome'
    return NextResponse.redirect(url)
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseAnonKey) {
    return supabaseResponse
  }

  const supabase = createServerClient<Database>(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Verify actual user session with error guard so transient network hiccups never break page loads
  let user = null
  try {
    const { data } = await supabase.auth.getUser()
    user = data?.user ?? null
  } catch (err) {
    console.warn('Middleware auth.getUser network error:', err)
    if (isPublicAuthRoute || pathname === '/onboarding') {
      return supabaseResponse
    }
  }

  // Helper to construct a redirect response while preserving all cookies
  const createRedirectWithCookies = (targetUrl: URL | string) => {
    const redirectResponse = NextResponse.redirect(targetUrl)
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie.name, cookie.value, {
        path: cookie.path,
        domain: cookie.domain,
        maxAge: cookie.maxAge,
        expires: cookie.expires,
        sameSite: cookie.sameSite,
        secure: cookie.secure,
        httpOnly: cookie.httpOnly,
      })
    })
    return redirectResponse
  }

  // If user is already authenticated and visits login/signup/register
  if (user && (pathname === '/login' || pathname === '/signup' || pathname === '/register')) {
    const url = request.nextUrl.clone()
    url.pathname = '/home'
    return createRedirectWithCookies(url)
  }

  // If user is NOT authenticated and attempts to access protected in-app routes
  if (!user && !isPublicAuthRoute && pathname !== '/onboarding') {
    const url = request.nextUrl.clone()
    url.pathname = '/welcome'
    return createRedirectWithCookies(url)
  }

  return supabaseResponse
}
