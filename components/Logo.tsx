'use client'

import React from 'react'

interface LogoProps {
  size?: number | string
  width?: number | string
  height?: number | string
  className?: string
  priority?: boolean
}

/**
 * FaithSync written wordmark.
 * "Faith" uses the primary text color (adapts to light/dark mode),
 * "Sync" uses the brand gold (#FBBF24).
 */
export function Logo({ size, height = 36, className = '' }: LogoProps) {
  const h = typeof (size ?? height) === 'number' ? (size ?? height) as number : 36
  // Font size scaled so the wordmark visually matches the previous logo heights
  const fontSize = Math.round(h * 0.78)

  return (
    <span
      aria-label="FaithSync"
      style={{ fontSize, lineHeight: 1 }}
      className={`inline-flex items-baseline select-none font-black tracking-tight ${className}`}
    >
      <span className="text-text-primary">Faith</span>
      <span className="text-[#FBBF24]">Sync</span>
    </span>
  )
}

export default Logo
