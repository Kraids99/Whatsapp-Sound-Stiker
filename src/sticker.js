export const STICKER_SIZE = 512
const MAX_STICKER_BYTES = 1_000_000
const ENCODING_ATTEMPTS = [
  { fps: 12, quality: 0.65 },
  { fps: 12, quality: 0.45 },
  { fps: 12, quality: 0.25 },
  { fps: 8, quality: 0.25 },
  { fps: 6, quality: 0.25 },
  { fps: 4, quality: 0.25 },
  { fps: 2, quality: 0.25 },
  { fps: 1, quality: 0.15 },
  { fps: 0.5, quality: 0.15 },
  { fps: 1, quality: 0.15, maxFrames: 1 }
]

const te = new TextEncoder()

// Satu blok WebP berisi penanda 4 karakter, panjang isi, lalu byte isinya.
function chunk (fourcc, data) {
  const pad = data.length & 1
  const out = new Uint8Array(8 + data.length + pad)
  out.set(te.encode(fourcc), 0)
  new DataView(out.buffer).setUint32(4, data.length, true)
  out.set(data, 8)
  return out
}

// Nama paket dan pembuat yang sama menghasilkan ID paket yang sama.
async function packIdFor (packName, publisher) {
  if (!packName && !publisher) return crypto.randomUUID()
  const h = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      te.encode('sound-sticker|' + packName + '|' + publisher)
    )
  )
  const x = Array.from(h.subarray(0, 16), b =>
    b.toString(16).padStart(2, '0')
  ).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(
    16,
    20
  )}-${x.slice(20, 32)}`
}

// Simpan info paket dan sidik jari audio sebagai metadata EXIF di WebP.
async function exifWhatsApp ({ packName = '', publisher = '', soundSha }) {
  const cleanPack = String(packName || '')
    .trim()
    .slice(0, 128)
  const cleanPub = String(publisher || '')
    .trim()
    .slice(0, 128)
  const meta = {
    'sticker-pack-id': await packIdFor(cleanPack, cleanPub),
    ...(cleanPack ? { 'sticker-pack-name': cleanPack } : {}),
    ...(cleanPub ? { 'sticker-pack-publisher': cleanPub } : {}),
    emojis: ['🔊'],
    ...(soundSha ? { 'sound-sha256': soundSha } : {})
  }
  // Ubah metadata ke byte, lalu siapkan header EXIF untuk menyimpannya.
  const js = te.encode(JSON.stringify(meta))
  const out = new Uint8Array(26 + js.length)
  const dv = new DataView(out.buffer)
  out.set([0x4d, 0x4d, 0x00, 0x2a], 0)
  dv.setUint32(4, 8)
  dv.setUint16(8, 1)
  dv.setUint16(10, 0x5741)
  dv.setUint16(12, 7)
  dv.setUint32(14, js.length)
  dv.setUint32(18, 26)
  dv.setUint32(22, 0)
  out.set(js, 26)
  return out
}

function drawFrame (ctx, video, cropX, cropY) {
  const size = STICKER_SIZE
  ctx.clearRect(0, 0, size, size)
  const width = video.videoWidth || size
  const height = video.videoHeight || size
  // Posisi 0 sampai 1 menentukan letak kotak di sepanjang sisa ruang video.
  const side = Math.min(width, height)
  const sourceX = (width - side) * cropX
  const sourceY = (height - side) * cropY
  ctx.drawImage(video, sourceX, sourceY, side, side, 0, 0, size, size)
}

// Canvas membuat satu gambar WebP. Ambil blok gambar yang akan masuk ke animasi.
function readFrame (bytes) {
  const decoder = new TextDecoder()
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const parts = []
  let hasAlpha = false
  let hasImage = false

  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const tag = decoder.decode(bytes.subarray(offset, offset + 4))
    const size = header.getUint32(offset + 4, true)
    const data = offset + 8
    const end = data + size + (size & 1)
    if (end > bytes.length) break

    if (tag === 'ALPH' || tag === 'VP8 ' || tag === 'VP8L') {
      parts.push(bytes.subarray(offset, end))
    }
    if (tag === 'VP8 ' || tag === 'VP8L') hasImage = true
    if (tag === 'VP8X' || tag === 'ALPH') {
      hasAlpha ||= tag === 'ALPH' || Boolean(bytes[data] & 0x10)
    }
    if (tag === 'VP8L' && size >= 5)
      hasAlpha ||= Boolean(bytes[data + 4] & 0x10)
    offset = end
  }

  if (!hasImage) throw new Error('Invalid WebP frame.')
  return { parts, hasAlpha }
}

// Satukan blok gambar, durasi setiap frame, dan metadata ke dalam satu WebP.
function buildSticker (frames, exif) {
  const extended = new Uint8Array(10)
  const dimensions = new DataView(extended.buffer)
  extended[0] = 0x0a | (frames.some(frame => frame.hasAlpha) ? 0x10 : 0)
  dimensions.setUint16(4, STICKER_SIZE - 1, true)
  dimensions.setUint16(7, STICKER_SIZE - 1, true)
  const parts = [chunk('VP8X', extended), chunk('ANIM', new Uint8Array(6))]

  for (const { parts: image, durationMs } of frames) {
    const frame = new Uint8Array(
      16 + image.reduce((size, part) => size + part.length, 0)
    )
    const header = new DataView(frame.buffer)
    header.setUint16(6, STICKER_SIZE - 1, true)
    header.setUint16(9, STICKER_SIZE - 1, true)
    header.setUint32(12, durationMs, true)
    frame[15] = 0x02 // Frame baru mengganti area gambar sebelumnya.
    let offset = 16
    for (const part of image) {
      frame.set(part, offset)
      offset += part.length
    }
    parts.push(chunk('ANMF', frame))
  }

  parts.push(chunk('EXIF', exif))
  const header = new Uint8Array(12)
  const payloadLength = parts.reduce((length, part) => length + part.length, 0)
  header.set(te.encode('RIFF'), 0)
  new DataView(header.buffer).setUint32(4, 4 + payloadLength, true)
  header.set(te.encode('WEBP'), 8)
  return new Blob([header, ...parts], { type: 'image/webp' })
}

export async function encodeStickerToWebp (
  video,
  durationSec,
  { pack = '', author = '', startTime = 0, crop, soundSha = null, onProgress }
) {
  const frameCanvas = new OffscreenCanvas(STICKER_SIZE, STICKER_SIZE)
  const frameCtx = frameCanvas.getContext('2d')
  const cropPosition = value =>
    Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5
  const cropX = cropPosition(crop?.x)
  const cropY = cropPosition(crop?.y)

  const exif = await exifWhatsApp({
    packName: pack,
    publisher: author,
    soundSha
  })

  // Turunkan kualitas dulu, lalu FPS. Percobaan terakhir memakai satu frame.
  for (const [attempt, settings] of ENCODING_ATTEMPTS.entries()) {
    const { fps, quality, maxFrames = Infinity } = settings
    const frameCount = Math.min(
      maxFrames,
      Math.max(1, Math.round(durationSec * fps))
    )
    // Saat frame berkurang, tiap frame ditampilkan lebih lama.
    const stepSec = durationSec / frameCount
    const frames = []
    let imageBytes = 0

    if (attempt === 1) onProgress?.(0, durationSec, true)

    for (let index = 0; index < frameCount; index++) {
      const targetTime =
        startTime + Math.max(0, Math.min(durationSec - 0.001, index * stepSec))
      if (video.currentTime !== targetTime || video.readyState < 2) {
        await new Promise(resolve => {
          const finish = () => {
            clearTimeout(timeout)
            video.removeEventListener('seeked', finish)
            resolve()
          }
          const timeout = setTimeout(finish, 1500)
          video.addEventListener('seeked', finish, { once: true })
          video.currentTime = targetTime
        })
      }

      drawFrame(frameCtx, video, cropX, cropY)
      const image = await frameCanvas.convertToBlob({
        type: 'image/webp',
        quality
      })
      if (image.type !== 'image/webp') {
        throw new Error('This browser does not support WebP encoding.')
      }

      const frame = readFrame(new Uint8Array(await image.arrayBuffer()))
      // Kalau gambar saja sudah melebihi batas, lanjut ke percobaan berikutnya.
      imageBytes += frame.parts.reduce((size, part) => size + part.length, 0)
      if (imageBytes > MAX_STICKER_BYTES) break

      const elapsedMs = Math.round(index * stepSec * 1000)
      const endMs = Math.round((index + 1) * stepSec * 1000)
      frames.push({
        ...frame,
        durationMs: Math.max(20, endMs - elapsedMs)
      })
      if (attempt === 0) {
        onProgress?.(Math.min((index + 1) * stepSec, durationSec), durationSec)
      }
    }

    if (frames.length !== frameCount) continue
    const sticker = buildSticker(frames, exif)
    if (sticker.size <= MAX_STICKER_BYTES) return sticker
  }

  throw new Error('Sticker exceeds 1 MB.')
}
