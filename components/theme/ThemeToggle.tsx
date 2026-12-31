'use client'

import { useTheme } from 'next-themes'
import { useState, useEffect } from 'react'
import { Sun, Moon } from '@phosphor-icons/react'

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  // Keep data-theme attribute synced with next-themes resolvedTheme on mount & changes
  useEffect(() => {
    if (!mounted || !resolvedTheme) return
    try {
      document.documentElement.setAttribute(
        'data-theme',
        resolvedTheme === 'dark' ? 'dark' : 'light'
      )
    } catch {}
  }, [mounted, resolvedTheme])

  if (!mounted) {
    return <div className={`w-8 h-8 rounded-full bg-transparent ${className}`} />
  }

  const isDark = resolvedTheme === 'dark'
  const nextTheme = isDark ? 'light' : 'dark'

  const handleToggle = () => {
    setTheme(nextTheme)
    try {
      localStorage.setItem('faithsync_theme', nextTheme)
      document.documentElement.setAttribute('data-theme', nextTheme)
    } catch {}
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`relative p-1.5 rounded-full transition-colors hover:bg-subtle text-text-secondary hover:text-text-primary cursor-pointer ${className}`}
      aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
    >
      {isDark ? (
        <Sun size={18} weight="fill" className="text-[#FBBF24]" />
      ) : (
        <Moon size={18} weight="fill" />
      )}
    </button>
  )
}
