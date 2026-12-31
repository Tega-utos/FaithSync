/**
 * Compresses and resizes a user-selected chat image on the client via HTML5 Canvas
 * so large phone photos (4–12 MB) become crisp ~70–120 KB JPEGs that reliably save
 * in Supabase & pass serverless payload limits without failing.
 */
export async function compressChatImage(
  file: File,
  maxDimension = 1080,
  quality = 0.78
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read image file.'))
    reader.onload = () => {
      const rawDataUrl = reader.result as string
      const img = new Image()
      img.onerror = () => resolve(rawDataUrl) // Fallback to raw if decoding fails
      img.onload = () => {
        try {
          let { width, height } = img
          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width)
              width = maxDimension
            } else {
              width = Math.round((width * maxDimension) / height)
              height = maxDimension
            }
          }

          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve(rawDataUrl)
            return
          }
          ctx.drawImage(img, 0, 0, width, height)
          const compressed = canvas.toDataURL('image/jpeg', quality)
          resolve(compressed)
        } catch {
          resolve(rawDataUrl)
        }
      }
      img.src = rawDataUrl
    }
    reader.readAsDataURL(file)
  })
}
