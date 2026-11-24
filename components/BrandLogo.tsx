'use client'

import type { CSSProperties } from 'react'

type BrandLogoProps = {
  size?: 'sm' | 'md' | 'lg'
  tone?: 'light' | 'dark'
  label?: boolean
  style?: CSSProperties
}

const dimensions = {
  sm: 76,
  md: 116,
  lg: 160,
}

export function BrandLogo({ size = 'md', tone = 'light', label = false, style }: BrandLogoProps) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, ...style }}>
      <img
        src={tone === 'dark' ? '/itspot-white.svg' : '/itspot-black.svg'}
        alt="ITspot"
        style={{ width: dimensions[size], maxWidth: '100%', aspectRatio: '2465 / 537', objectFit: 'contain', display: 'block' }}
      />
      {label ? (
        <span style={{ fontSize: 13, fontWeight: 900, color: tone === 'dark' ? '#fff' : '#0f172a' }}>
          ITspot s.r.o.
        </span>
      ) : null}
    </div>
  )
}
