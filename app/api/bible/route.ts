import { NextRequest, NextResponse } from 'next/server'

const CANONICAL_BOOKS: string[] = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy',
  'Joshua', 'Judges', 'Ruth', '1 Samuel', '2 Samuel',
  '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
  'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs',
  'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations',
  'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk',
  'Zephaniah', 'Haggai', 'Zechariah', 'Malachi',
  'Matthew', 'Mark', 'Luke', 'John', 'Acts',
  'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
  'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy',
  '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
  '1 Peter', '2 Peter', '1 John', '2 John', '3 John',
  'Jude', 'Revelation',
]

const BOOK_ALIASES: Record<string, number> = {
  gen: 1, exod: 2, ex: 2, lev: 3, num: 4, deut: 5, dt: 5,
  josh: 6, judg: 7, jdg: 7, '1 sam': 9, '2 sam': 10, '1sam': 9, '2sam': 10,
  '1 kgs': 11, '2 kgs': 12, '1kings': 11, '2kings': 12,
  '1 chr': 13, '2 chr': 14, '1chron': 13, '2chron': 14,
  neh: 16, est: 17, psalm: 19, ps: 19, psa: 19, prov: 20, pro: 20,
  eccl: 21, ecc: 21, 'song of songs': 22, song: 22, sos: 22,
  isa: 23, jer: 24, lam: 25, ezek: 26, eze: 26, dan: 27,
  hos: 28, obad: 31, mic: 33, nah: 34, hab: 35, zeph: 36, hag: 37, zech: 38, mal: 39,
  matt: 40, mt: 40, mk: 41, lk: 42, jn: 43, joh: 43,
  rom: 45, '1 cor': 46, '2 cor': 47, '1cor': 46, '2cor': 47,
  gal: 48, eph: 49, phil: 50, php: 50, col: 51,
  '1 thess': 52, '2 thess': 53, '1thes': 52, '2thes': 53,
  '1 tim': 54, '2 tim': 55, '1tim': 54, '2tim': 55,
  phlm: 57, phm: 57, heb: 58, jas: 59, jam: 59,
  '1 pet': 60, '2 pet': 61, '1pet': 60, '2pet': 61,
  '1 jn': 62, '2 jn': 63, '3 jn': 64, '1john': 62, '2john': 63, '3john': 64,
  rev: 66, revelations: 66,
}

const BOLLS_TRANSLATION_MAP: Record<string, string> = {
  niv: 'NIV',
  nlt: 'NLT',
  nkjv: 'NKJV',
  esv: 'ESV',
  amp: 'AMP',
  msg: 'MSG',
  bsb: 'BSB',
  kjv: 'KJV',
  web: 'WEB',
  asv: 'ASV',
  nasb: 'NASB',
  csb: 'CSB',
}

function resolveBook(rawBook: string): { bookNum: number; bookName: string } | null {
  const clean = rawBook.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ')
  if (!clean) return null

  const exactIdx = CANONICAL_BOOKS.findIndex((b) => b.toLowerCase() === clean)
  if (exactIdx !== -1) {
    return { bookNum: exactIdx + 1, bookName: CANONICAL_BOOKS[exactIdx] }
  }

  if (BOOK_ALIASES[clean]) {
    const num = BOOK_ALIASES[clean]
    return { bookNum: num, bookName: CANONICAL_BOOKS[num - 1] }
  }

  const prefixIdx = CANONICAL_BOOKS.findIndex((b) => b.toLowerCase().startsWith(clean))
  if (prefixIdx !== -1) {
    return { bookNum: prefixIdx + 1, bookName: CANONICAL_BOOKS[prefixIdx] }
  }

  return null
}

function parseReference(ref: string): {
  bookNum: number
  bookName: string
  chapter: number
  verseStart?: number
  verseEnd?: number
} | null {
  const cleaned = ref.trim().replace(/\s+/g, ' ')
  const match = cleaned.match(/^((?:[1-3]\s+)?[A-Za-z][A-Za-z\s.]*?)\s+(\d+)(?::(\d+)(?:\s*[-–]\s*(\d+))?)?$/)
  if (!match) return null

  const resolved = resolveBook(match[1])
  if (!resolved) return null

  const chapter = parseInt(match[2], 10)
  const verseStart = match[3] ? parseInt(match[3], 10) : undefined
  const verseEnd = match[4] ? parseInt(match[4], 10) : verseStart

  if (!Number.isFinite(chapter) || chapter < 1) return null

  return {
    ...resolved,
    chapter,
    verseStart,
    verseEnd,
  }
}

function cleanVerseHtml(raw: string): string {
  return (raw || '')
    .replace(/<S>.*?<\/S>/gi, '') // Strip Strong's numbers if present
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '') // Strip footnote superscripts
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const rawTranslation = (searchParams.get('translation') || 'niv').toLowerCase()
    const refParam = searchParams.get('ref')
    const bookParam = searchParams.get('book')
    const chapterParam = searchParams.get('chapter')

    let bookNum: number
    let bookName: string
    let chapter: number
    let verseStart: number | undefined
    let verseEnd: number | undefined

    if (refParam) {
      const parsed = parseReference(refParam)
      if (!parsed) {
        return NextResponse.json(
          { error: `Could not parse scripture reference "${refParam}".` },
          { status: 400 }
        )
      }
      bookNum = parsed.bookNum
      bookName = parsed.bookName
      chapter = parsed.chapter
      verseStart = parsed.verseStart
      verseEnd = parsed.verseEnd
    } else if (bookParam && chapterParam) {
      const resolved = resolveBook(bookParam)
      const ch = parseInt(chapterParam, 10)
      if (!resolved || !Number.isFinite(ch) || ch < 1) {
        return NextResponse.json({ error: 'Invalid book or chapter.' }, { status: 400 })
      }
      bookNum = resolved.bookNum
      bookName = resolved.bookName
      chapter = ch
    } else {
      return NextResponse.json(
        { error: 'Provide either ref or book & chapter.' },
        { status: 400 }
      )
    }

    const bollsCode = BOLLS_TRANSLATION_MAP[rawTranslation] || 'NIV'
    let verses: { book_name: string; chapter: number; verse: number; text: string }[] = []

    // 1. Primary: Bolls.life (supports NIV, NLT, NKJV, ESV, AMP, MSG, BSB, KJV, WEB)
    try {
      const bollsRes = await fetch(
        `https://bolls.life/get-text/${encodeURIComponent(bollsCode)}/${bookNum}/${chapter}/`,
        {
          next: { revalidate: 86400 },
          headers: { Accept: 'application/json' },
        }
      )

      if (bollsRes.ok) {
        const bollsData = await bollsRes.json()
        if (Array.isArray(bollsData) && bollsData.length > 0) {
          verses = bollsData
            .map((v: any) => ({
              book_name: bookName,
              chapter,
              verse: Number(v.verse),
              text: cleanVerseHtml(v.text || ''),
            }))
            .filter((v) => Number.isFinite(v.verse) && v.text.length > 0)
        }
      }
    } catch (bollsErr) {
      console.warn('Bolls.life fetch note:', bollsErr)
    }

    // 2. Fallback: bible-api.com (for KJV / WEB / ASV / BBE / YLT / DARBY or if Bolls hiccups)
    if (verses.length === 0) {
      const fallbackTranslation = ['web', 'kjv', 'asv', 'bbe', 'ylt', 'darby'].includes(rawTranslation)
        ? rawTranslation
        : 'web'
      const refStr = `${bookName} ${chapter}`
      const fbRes = await fetch(
        `https://bible-api.com/${encodeURIComponent(refStr)}?translation=${encodeURIComponent(fallbackTranslation)}`,
        { next: { revalidate: 86400 } }
      )
      if (fbRes.ok) {
        const fbData = await fbRes.json()
        if (Array.isArray(fbData?.verses)) {
          verses = fbData.verses.map((v: any) => ({
            book_name: bookName,
            chapter,
            verse: Number(v.verse),
            text: (v.text || '').trim(),
          }))
        }
      }
    }

    if (verses.length === 0) {
      return NextResponse.json(
        { error: `Passage ${bookName} ${chapter} (${bollsCode}) could not be loaded.` },
        { status: 404 }
      )
    }

    // Filter to specific verse or range if requested via `ref`
    const filteredVerses =
      verseStart !== undefined
        ? verses.filter(
            (v) => v.verse >= verseStart! && v.verse <= (verseEnd ?? verseStart!)
          )
        : verses

    const finalVerses = filteredVerses.length > 0 ? filteredVerses : verses
    const formattedRef =
      verseStart !== undefined
        ? verseEnd && verseEnd !== verseStart
          ? `${bookName} ${chapter}:${verseStart}-${verseEnd}`
          : `${bookName} ${chapter}:${verseStart}`
        : `${bookName} ${chapter}`

    return NextResponse.json({
      success: true,
      book: bookName,
      chapter,
      reference: formattedRef,
      versionId: rawTranslation,
      text: finalVerses.map((v) => v.text).join(' '),
      verses: finalVerses,
    })
  } catch (err: any) {
    console.error('Bible proxy API error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch scripture' },
      { status: 500 }
    )
  }
}
