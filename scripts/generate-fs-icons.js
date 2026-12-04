// Generates "FS" written home-screen icons into public/assets
const { ImageResponse } = require('next/dist/compiled/@vercel/og/index.node.js')
const React = require('react')
const fs = require('fs')
const path = require('path')

const out = path.join(__dirname, '..', 'public', 'assets')

async function make(size, file, maskable) {
  const pad = maskable ? 0.18 : 0
  const el = React.createElement(
    'div',
    {
      style: {
        width: '100%', height: '100%', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        background: '#0E0E0E',
      },
    },
    React.createElement('span', {
      style: { fontSize: Math.round(size * (0.5 - pad / 2)), fontWeight: 900, color: '#FFFFFF', letterSpacing: -size * 0.02 },
    }, 'F'),
    React.createElement('span', {
      style: { fontSize: Math.round(size * (0.5 - pad / 2)), fontWeight: 900, color: '#FBBF24', letterSpacing: -size * 0.02 },
    }, 'S')
  )
  const res = new ImageResponse(el, { width: size, height: size })
  const buf = Buffer.from(await res.arrayBuffer())
  fs.writeFileSync(path.join(out, file), buf)
  console.log('wrote', file, buf.length)
}

;(async () => {
  await make(192, 'fs-icon-192.png', false)
  await make(512, 'fs-icon-512.png', false)
  await make(512, 'fs-icon-maskable-512.png', true)
  await make(180, 'fs-apple-touch-icon.png', false)
})().catch((e) => { console.error(e); process.exit(1) })
