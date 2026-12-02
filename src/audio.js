import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  OggOutputFormat,
  Output,
  Quality
} from './vendor/mediabunny.mjs'

// Audio diproses dengan 48.000 sampel per detik dan dibatasi 1 MB.
const SAMPLE_RATE = 48000
const MAX_AUDIO_BYTES = 1_000_000

// Hitung sidik jari file audio, lalu ubah hasilnya jadi teks Base64.
async function sha256B64 (bytes) {
  // menghitung sidik jari file audio
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes)
  // Baca 32 byte hasil SHA-256 sebagai angka agar bisa diubah ke Base64.
  const hashBytes = new Uint8Array(hashBuffer)
  let s = ''
  for (const b of hashBytes) s += String.fromCharCode(b)
  // btoa binary to ASCII
  return btoa(s)
}

export async function encodeAudioToOgg (file, durationSec, startTime = 0) {
  if (typeof AudioEncoder === 'undefined') {
    throw new Error('Audio encoding is unavailable in this browser.')
  }

  // Baca suara dari file. Kalau gagal dibaca, stiker lanjut tanpa audio.
  const input = await file.arrayBuffer()
  let decoded
  try {
    const decoder = new OfflineAudioContext(1, SAMPLE_RATE, SAMPLE_RATE)
    decoded = await decoder.decodeAudioData(input)
  } catch {
    return { oggBlob: null, soundSha: null }
  }

  // Batasi potongan ke bagian audio yang masih tersedia dari posisi awal.
  const duration = Math.min(durationSec, decoded.duration - startTime)
  if (!duration || duration <= 0) return { oggBlob: null, soundSha: null }

  // Bitrate menentukan banyaknya data per detik. Pilih antara 12 dan 32 kbps.
  const bitrate = Math.max(
    12000,
    Math.min(32000, Math.floor((0.9 * MAX_AUDIO_BYTES * 8) / duration))
  )
  const quality = new Quality({ bitrate })
  // Cek apakah browser bisa mengompres audio ke Opus dengan setelan ini.
  const canEncodeOpus = await canEncodeAudio('opus', {
    numberOfChannels: 1,
    sampleRate: SAMPLE_RATE,
    quality
  })
  if (!canEncodeOpus) {
    throw new Error('This browser does not support Opus encoding.')
  }

  // Ambil audio dari posisi yang dipilih sampai batas durasi.
  const sampleCount = Math.max(1, Math.round(duration * SAMPLE_RATE))
  // Siapkan potongan suara dengan satu kanal (mono) tanpa memutarnya.
  const context = new OfflineAudioContext(1, sampleCount, SAMPLE_RATE)
  const source = context.createBufferSource()
  source.buffer = decoded
  source.connect(context.destination)
  source.start(0, startTime, duration)
  const audio = await context.startRendering()

  // Mediabunny mengompres suara ke Opus dan menyimpan file Ogg di memori.
  const target = new BufferTarget()
  const output = new Output({ format: new OggOutputFormat(), target })
  const audioTrack = new AudioBufferSource({ codec: 'opus', quality })
  output.addAudioTrack(audioTrack)

  try {
    // Mulai file, masukkan audio yang sudah dipotong, lalu selesaikan file.
    await output.start()
    await audioTrack.add(audio)
    await output.finalize()
  } catch (error) {
    // Batalkan penulisan file kalau Mediabunny gagal di tengah proses.
    await output.cancel()
    throw error
  }

  // Ambil hasilnya dan cek ukuran file sebelum dikembalikan.
  const oggBytes = target.buffer
  if (!oggBytes?.byteLength) return { oggBlob: null, soundSha: null }

  if (oggBytes.byteLength > MAX_AUDIO_BYTES) {
    throw new Error(
      `Audio (${Math.round(
        oggBytes.byteLength / 1000
      )} KB) exceeds 1 MB.`
    )
  }

  // media.js memakai hash untuk metadata stiker dan Blob untuk file suaranya.
  const soundSha = await sha256B64(oggBytes)
  const oggBlob = new Blob([oggBytes], { type: 'audio/ogg; codecs=opus' })
  return { oggBlob, soundSha }
}
