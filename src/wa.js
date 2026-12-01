const SOUND_PROPS = [
  "sound_stickers_consumption_enabled",
  "sound_stickers_creation_enabled",
  "sound_stickers_audio_playing_enabled",
];

const noopQpl = new Proxy({}, { get: () => () => undefined });

function ns(name) {
  if (typeof window.importNamespace === "function") {
    try {
      const m = window.importNamespace(name);
      if (m) return m;
    } catch (_) { }
  }
  if (typeof window.require === "function") {
    return window.require(name);
  }
  throw new Error("WhatsApp Web is not ready.");
}

function def(name) {
  const m = ns(name);
  return m && m.default !== undefined ? m.default : m;
}

async function load(name, timeoutMs = 15000) {
  try {
    return ns(name);
  } catch (_) { }

  if (typeof window.requireLazy !== "function") {
    throw new Error(`Module ${name} not found.`);
  }

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out loading ${name}`)), timeoutMs);
    window.requireLazy([name], () => {
      clearTimeout(t);
      resolve();
    });
  });

  return ns(name);
}

function toB64(v) {
  if (v == null) return v;
  if (typeof v === "string") return v;
  const bytes = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer || v);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

async function sha256B64(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let s = "";
  for (const b of h) s += String.fromCharCode(b);
  return btoa(s);
}

function forceSoundStickers() {
  try {
    const AB = ns("WAWebABProps");
    if (AB && typeof AB.getABPropConfigValue === "function" && !AB.getABPropConfigValue.__wass) {
      const orig = AB.getABPropConfigValue;
      const patched = function (name) {
        if (SOUND_PROPS.includes(name)) return true;
        return orig.apply(this, arguments);
      };
      patched.__wass = true;
      AB.getABPropConfigValue = patched;
    }
  } catch (_) { }

  try {
    const G = ns("WAWebSoundStickerGating");
    if (G) {
      G.isSoundStickerConsumptionEnabled = () => true;
      G.isSoundStickerCreationEnabled = () => true;
      G.isSoundStickerPlaybackEnabled = () => true;
    }
  } catch (_) { }
}

async function uploadAudioFile(audioFile, secondsAudio, chat) {
  if (!audioFile || audioFile.size === 0) return null;

  await load("WAWebMmsMediaTypes");
  const MT = ns("WAWebMmsMediaTypes").MEDIA_TYPES;

  let uploadOrigin = 1;
  try {
    const getOrigin = def("WAWebMediaGetUploadOriginForChat");
    if (typeof getOrigin === "function") uploadOrigin = getOrigin(chat);
  } catch (_) { }

  const params = {
    blob: audioFile,
    type: MT.AUDIO,
    signal: new AbortController().signal,
    uploadQpl: noopQpl,
    uploadOrigin,
    fileOrigin: undefined,
    userUploadAttemptCount: 0,
    forwardedFromWeb: false,
    isViewOnce: false,
    isHdPhoto: false,
  };

  let res;
  try {
    const createMetrics = def("WAWebCreateMediaUploadMetrics");
    const MainUpload = def("WAWebUploadManagerMainThread");
    const metrics = typeof createMetrics === "function" ? createMetrics(params) : undefined;
    res = await MainUpload.encryptAndUpload(params, metrics);
  } catch (_) {
    const UploadMgr = def("WAWebUploadManager");
    res = await UploadMgr.encryptAndUpload(params);
  }

  const bytes = new Uint8Array(await audioFile.arrayBuffer());
  const filehash = await sha256B64(bytes);

  const stickerAudio = {
    deprecatedMms3Url: res.url || undefined,
    directPath: res.directPath,
    mediaKey: toB64(res.mediaKey),
    mediaKeyTimestamp: res.mediaKeyTimestamp,
    filehash,
    encFilehash: toB64(res.encFilehash),
    size: bytes.length,
    mimetype: "audio/ogg; codecs=opus",
    duration: secondsAudio,
  };

  try {
    const Utils = ns("WAWebSoundStickerUtils");
    if (Utils && typeof Utils.isCompleteStickerAudio === "function") {
      const ok = Utils.isCompleteStickerAudio(stickerAudio);
      if (ok !== true) {
        throw new Error(`Invalid sticker audio (${String(ok)}).`);
      }
    }
  } catch (err) {
    if (err.message.includes("Invalid sticker audio")) throw err;
  }

  return stickerAudio;
}

export const WhatsAppAdapter = {
  getActiveChatInfo() {
    const mainEl = document.querySelector("#main");
    if (!mainEl) {
      return {
        isOpen: false,
        reason: "Open a chat first.",
      };
    }

    let chat = null;
    try {
      chat = ns("WAWebChatCollection")?.ChatCollection?.getActive?.() || null;
    } catch (_) { }

    return {
      isOpen: true,
      mainEl,
      chat,
    };
  },

  async sendSoundSticker({
    stickerFile,
    audioFile,
    duration,
    secondsAudio,
    sizePx = 512,
    isAnimated = true,
  }) {
    const info = this.getActiveChatInfo();
    if (!info.isOpen) {
      throw new Error(info.reason);
    }

    if (!stickerFile) {
      throw new Error("Sticker file is missing.");
    }

    forceSoundStickers();

    const chat = info.chat || ns("WAWebChatCollection")?.ChatCollection?.getActive?.();
    if (!chat) {
      throw new Error("No active chat.");
    }

    const durSec = Math.max(1, Math.round(secondsAudio || duration || 1));
    const stickerAudio = await uploadAudioFile(audioFile, durSec, chat);

    const Opaque = def("WAWebMediaOpaqueData");
    const MediaPrep = def("WAWebMediaPrep");

    const opaque = await Opaque.createFromData(stickerFile, "image/webp");
    const stickerData = {
      type: "sticker",
      mediaBlob: opaque,
      mimetype: "image/webp",
      size: stickerFile.size,
      fullWidth: sizePx,
      fullHeight: sizePx,
      isAnimated: Boolean(isAnimated),
      emojis: ["🔊"],
    };

    const prep = new MediaPrep("sticker", Promise.resolve(stickerData));
    const res = await prep.sendToChat({
      chat,
      options: stickerAudio ? { stickerAudio } : {},
    });

    const OK = ns("WAWebSendMsgResultAction")?.SendMsgResult?.OK;
    if (OK && res?.messageSendResult && res.messageSendResult !== OK) {
      throw new Error(`Could not send sticker (${String(res.messageSendResult)}).`);
    }

    return {
      sent: true,
      message: "Sent.",
    };
  },
};