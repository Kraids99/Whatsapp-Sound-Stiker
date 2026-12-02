import { encodeAudioToOgg } from "./audio.js";
import { encodeStickerToWebp, STICKER_SIZE } from "./sticker.js";

export const MAX_DURATION_SEC = 15;

async function loadVideo(file) {
  // Buat alamat sementara supaya elemen video bisa membaca file yang dipilih.
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  // Tunggu browser membaca info video, termasuk durasi dan ukurannya.
  await new Promise((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("Could not read this video."));
  });

  return { video, url };
}

export const MediaProcessor = {
  async processSoundSticker(file, { pack = "", author = "", startTime = 0, crop, onProgress } = {}) {
    const { video, url } = await loadVideo(file);
    try {
      const rawDuration = video.duration || 0;
      if (!rawDuration || !isFinite(rawDuration)) {
        throw new Error("Invalid video length.");
      }

      // Audio dan gambar memakai potongan yang sama, maksimal 15 detik.
      const duration = Math.min(rawDuration, MAX_DURATION_SEC);
      const start = Math.max(0, Math.min(Number.isFinite(startTime) ? startTime : 0, rawDuration - duration));
      // Di sini pemrosesan dipisah. Suara jadi Ogg, gambar jadi WebP animasi.
      const { oggBlob, soundSha } = await encodeAudioToOgg(file, duration, start);
      const webpBlob = await encodeStickerToWebp(video, duration, {
        pack,
        author,
        startTime: start,
        crop,
        // WebP menyimpan sidik jari audionya di metadata.
        soundSha,
        onProgress,
      });

      // Siapkan dua file untuk main.js. audioFile bisa null kalau tidak ada suara.
      return {
        stickerFile: new File([webpBlob], "sound-sticker.webp", { type: "image/webp" }),
        audioFile: oggBlob
          ? new File([oggBlob], "sound-sticker.ogg", { type: "audio/ogg; codecs=opus" })
          : null,
        duration,
        secondsAudio: Math.max(1, Math.round(duration)),
        isAnimated: true,
        sizePx: STICKER_SIZE,
      };
    } finally {
      // Lepaskan video dan alamat sementara setelah proses selesai atau gagal.
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    }
  },
};
