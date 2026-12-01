(() => {
    if (window.__WASS_BRIDGE_INSTALLED__) return;
    window.__WASS_BRIDGE_INSTALLED__ = true;

    const SOUND_PROPS = [
        "sound_stickers_consumption_enabled",
        "sound_stickers_creation_enabled",
        "sound_stickers_audio_playing_enabled",
    ];

    const noopQpl = new Proxy({}, { get: () => () => undefined });

    function ns(name) {
        if (typeof window.importNamespace === "function") {
            try {
                const mod = window.importNamespace(name);
                if (mod) return mod;
            } catch (_) { }
        }
        if (typeof window.require === "function") {
            return window.require(name);
        }
        throw new Error("WhatsApp Web is not ready.");
    }

    function def(name) {
        const mod = ns(name);
        return mod && mod.default !== undefined ? mod.default : mod;
    }

    async function load(name, timeoutMs = 12000) {
        try {
            return ns(name);
        } catch (_) { }

        if (typeof window.requireLazy !== "function") {
            throw new Error(`Module ${name} not found.`);
        }

        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Timed out loading ${name}`)), timeoutMs);
            window.requireLazy([name], () => {
                clearTimeout(timer);
                resolve();
            });
        });

        return ns(name);
    }

    function toB64(val) {
        if (val == null) return val;
        if (typeof val === "string") return val;
        const bytes = val instanceof ArrayBuffer ? new Uint8Array(val) : new Uint8Array(val.buffer || val);
        let binary = "";
        for (const b of bytes) binary += String.fromCharCode(b);
        return btoa(binary);
    }

    async function sha256B64(bytes) {
        const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
        const hashBytes = new Uint8Array(hashBuffer);
        let binary = "";
        for (const b of hashBytes) binary += String.fromCharCode(b);
        return btoa(binary);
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

    function getActiveChat() {
        const ChatMod = ns("WAWebChatCollection");
        const chat = ChatMod?.ChatCollection?.getActive?.() || null;
        if (!chat) {
            throw new Error("Open a chat first.");
        }
        return chat;
    }

    async function uploadAudioBlob(audioBlob, durationSec, chat) {
        if (!audioBlob || audioBlob.size === 0) return null;

        await load("WAWebMmsMediaTypes");
        const MT = ns("WAWebMmsMediaTypes").MEDIA_TYPES;

        let uploadOrigin = 1;
        try {
            const getOrigin = def("WAWebMediaGetUploadOriginForChat");
            if (typeof getOrigin === "function") uploadOrigin = getOrigin(chat);
        } catch (_) { }

        const params = {
            blob: audioBlob,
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

        const bytes = new Uint8Array(await audioBlob.arrayBuffer());
        const filehash = await sha256B64(bytes);

        const stickerAudio = {
            deprecatedMms3Url: res.url || undefined,
            directPath: res.directPath,
            mediaKey: toB64(res.mediaKey),
            mediaKeyTimestamp: res.mediaKeyTimestamp,
            filehash,
            encFilehash: toB64(res.encFilehash),
            size: bytes.length,
            mimetype: audioBlob.type || "audio/ogg; codecs=opus",
            duration: Number(durationSec) || 0,
        };

        try {
            const Utils = ns("WAWebSoundStickerUtils");
            if (Utils && typeof Utils.isCompleteStickerAudio === "function") {
                const valid = Utils.isCompleteStickerAudio(stickerAudio);
                if (valid !== true) {
                    throw new Error(`Invalid sticker audio (${String(valid)}).`);
                }
            }
        } catch (err) {
            if (err.message.includes("Invalid sticker audio")) throw err;
        }

        return stickerAudio;
    }

    async function sendStickerToChat(chat, stickerBlob, meta, stickerAudio) {
        const Opaque = def("WAWebMediaOpaqueData");
        const MediaPrep = def("WAWebMediaPrep");

        const opaque = await Opaque.createFromData(stickerBlob, stickerBlob.type || "image/webp");
        const size = Number(meta?.sizePx) || 512;

        const stickerData = {
            type: "sticker",
            mediaBlob: opaque,
            mimetype: stickerBlob.type || "image/webp",
            size: stickerBlob.size,
            fullWidth: size,
            fullHeight: size,
            isAnimated: Boolean(meta?.isAnimated),
            emojis: ["🔊"],
            ...(meta?.pack ? { stickerPackName: meta.pack } : {}),
            ...(meta?.author ? { stickerPackAuthor: meta.author } : {}),
        };

        const prep = new MediaPrep("sticker", Promise.resolve(stickerData));
        const options = stickerAudio ? { stickerAudio } : {};
        const sendRes = await prep.sendToChat({ chat, options });

        try {
            const SendResult = ns("WAWebSendMsgResultAction")?.SendMsgResult;
            if (SendResult && sendRes?.messageSendResult && sendRes.messageSendResult !== SendResult.OK) {
                throw new Error(`Could not send sticker (${String(sendRes.messageSendResult)}).`);
            }
        } catch (err) {
            if (err.message.startsWith("Could not send sticker")) throw err;
        }

        return { ok: true };
    }

    async function sendToActiveChat(payload) {
        forceSoundStickers();
        const chat = getActiveChat();

        const stickerBlob = new Blob([payload.sticker.buffer], {
            type: payload.sticker.type || "image/webp",
        });

        const audioBlob = payload.audio?.buffer
            ? new Blob([payload.audio.buffer], { type: payload.audio.type || "audio/ogg; codecs=opus" })
            : null;

        const stickerAudio = await uploadAudioBlob(audioBlob, payload.duration, chat);
        return sendStickerToChat(
            chat,
            stickerBlob,
            {
                sizePx: payload.sizePx || 512,
                isAnimated: payload.isAnimated ?? true,
                pack: payload.pack || "",
                author: payload.author || "",
            },
            stickerAudio
        );
    }

    window.addEventListener("message", async (event) => {
        if (event.source !== window) return;
        const data = event.data;
        if (!data || data.source !== "WASS_ISOLATED" || data.type !== "SEND_SOUND_STICKER") {
            return;
        }

        const { requestId, payload } = data;
        try {
            const result = await sendToActiveChat(payload);
            window.postMessage(
                { source: "WASS_MAIN", requestId, ok: true, result },
                location.origin
            );
        } catch (err) {
            window.postMessage(
                { source: "WASS_MAIN", requestId, ok: false, error: err?.message || "Could not send sticker." },
                location.origin
            );
        }
    });
})();