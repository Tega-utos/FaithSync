import { NextResponse } from 'next/server'

export async function GET() {
  try {
    // 1. High-Availability Public STUN Servers
    const iceServers: RTCIceServer[] = [
      {
        urls: [
          'stun:stun.cloudflare.com:3478',
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
        ],
      },
    ]

    let hasPrivateTurn = false

    // 2. Private TURN Provider Credentials (if configured in env)
    const turnUrl = process.env.TURN_URL || process.env.NEXT_PUBLIC_TURN_URL
    const turnUsername = process.env.TURN_USERNAME
    const turnCredential = process.env.TURN_CREDENTIAL

    if (turnUrl && turnUsername && turnCredential) {
      iceServers.push({
        urls: turnUrl,
        username: turnUsername,
        credential: turnCredential,
      })
      hasPrivateTurn = true
    }

    // 3. Metered.ca TURN API (Free 50GB/mo tier if METERED_DOMAIN + METERED_API_KEY are set)
    if (process.env.METERED_DOMAIN && process.env.METERED_API_KEY) {
      try {
        const meteredRes = await fetch(
          `https://${process.env.METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${encodeURIComponent(
            process.env.METERED_API_KEY
          )}`,
          { cache: 'no-store' }
        )
        if (meteredRes.ok) {
          const meteredServers = await meteredRes.json()
          if (Array.isArray(meteredServers) && meteredServers.length > 0) {
            iceServers.push(...meteredServers)
            hasPrivateTurn = true
          }
        }
      } catch (meteredErr) {
        console.warn('Metered TURN fetch note:', meteredErr)
      }
    }

    // 4. Twilio Network Traversal API (if configured)
    if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
      try {
        const twilioAuth = Buffer.from(
          `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
        ).toString('base64')

        const twilioRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Tokens.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${twilioAuth}`,
            },
          }
        )

        if (twilioRes.ok) {
          const twilioData = await twilioRes.json()
          if (Array.isArray(twilioData.ice_servers)) {
            iceServers.push(...twilioData.ice_servers)
            hasPrivateTurn = true
          }
        }
      } catch (twilioErr) {
        console.error('Twilio ICE fetch note:', twilioErr)
      }
    }

    // 5. Public OpenRelay TURN Fallback so 2 phones on different 4G/Wi-Fi networks
    //    can still relay voice audio even before private TURN keys are added
    if (!hasPrivateTurn) {
      iceServers.push(
        {
          urls: 'turn:openrelay.metered.ca:80',
          username: 'openrelayproject',
          credential: 'openrelayproject',
        },
        {
          urls: 'turn:openrelay.metered.ca:443',
          username: 'openrelayproject',
          credential: 'openrelayproject',
        },
        {
          urls: 'turn:openrelay.metered.ca:443?transport=tcp',
          username: 'openrelayproject',
          credential: 'openrelayproject',
        }
      )
    }

    return NextResponse.json({
      iceServers,
      hasPrivateTurn,
      ttl: 86400,
    })
  } catch (error: any) {
    console.error('ICE servers endpoint error:', error)
    return NextResponse.json(
      {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          {
            urls: 'turn:openrelay.metered.ca:443',
            username: 'openrelayproject',
            credential: 'openrelayproject',
          },
        ],
      },
      { status: 200 }
    )
  }
}
