import { MAX_DURATION_SEC } from "./media.js";

const CENTER_CROP = { x: 0.5, y: 0.5 };

export class StickerUI {
    constructor(handlers) {
        this.handlers = handlers;
        this.root = null;
        this.previewUrl = null;
        this.previewDuration = 0;
        this.trimStart = 0;
        this.trimming = false;
        this.crop = CENTER_CROP;
        this.observer = null;
        this.mounting = false;
    }

    async mount() {
        if (this.mounting || document.getElementById("wass-root")) return;
        this.mounting = true;

        try {
            this.injectStyle();
            const html = await this.loadTemplate();

            if (document.getElementById("wass-root")) return;

            this.root = document.createElement("div");
            this.root.id = "wass-root";
            this.root.lang = "en";
            this.root.innerHTML = html;

            document.body.appendChild(this.root);
            this.bindEvents();

            if (!this.observer) {
                this.observer = new MutationObserver(() => {
                    if (!document.getElementById("wass-root") && this.root) {
                        document.body.appendChild(this.root);
                    }
                });
                this.observer.observe(document.body, { childList: true, subtree: true });
            }
        } finally {
            this.mounting = false;
        }
    }

    async loadTemplate() {
        const templateUrl = new URL("./ui.html", import.meta.url).href;
        const res = await fetch(templateUrl);
        if (!res.ok) {
            throw new Error("Could not load the panel.");
        }
        return res.text();
    }

    injectStyle() {
        if (document.getElementById("wass-style-link")) return;
        const link = document.createElement("link");
        link.id = "wass-style-link";
        link.rel = "stylesheet";
        link.href = new URL("./ui.css", import.meta.url).href;
        document.head.appendChild(link);
    }

    formatTime(sec, precision = this.previewDuration > 0 && this.previewDuration < 1 ? 2 : 0) {
        const time = Math.max(0, Number.isFinite(sec) ? sec : 0);
        const factor = 10 ** precision;
        const ticks = Math.floor(time * factor + 1e-7);
        const s = Math.floor(ticks / factor);
        const mins = Math.floor(s / 60);
        const rem = s % 60;
        const fraction = precision ? `.${String(ticks % factor).padStart(precision, "0")}` : "";
        return `${mins}:${String(rem).padStart(2, "0")}${fraction}`;
    }

    bindEvents() {
        const panel = this.root.querySelector("#wass-panel");
        const openBtn = this.root.querySelector("#wass-open-btn");
        const fileInput = this.root.querySelector("#wass-file");
        const fileLabel = this.root.querySelector("#wass-file-label");
        const fileAction = this.root.querySelector(".wass-file-cta");
        const packInput = this.root.querySelector("#wass-pack");
        const authorInput = this.root.querySelector("#wass-author");
        const sendBtn = this.root.querySelector("#wass-send-btn");
        const playBtn = this.root.querySelector("#wass-play-btn");
        const trimBtn = this.root.querySelector("#wass-trim-btn");
        const trimInput = this.root.querySelector("#wass-trim-start");
        const trimTrack = this.root.querySelector(".wass-trim-track");
        const trimTimeline = this.root.querySelector(".wass-trim-timeline");
        const trimTime = this.root.querySelector("#wass-trim-time");
        const cropBox = this.root.querySelector("#wass-crop-box");
        const muteBtn = this.root.querySelector("#wass-mute-btn");
        const clearBtn = this.root.querySelector("#wass-clear-btn");
        const seekInput = this.root.querySelector("#wass-seek");
        const timeCur = this.root.querySelector("#wass-time-cur");
        const timeEnd = this.root.querySelector("#wass-time-end");
        const previewVideo = this.root.querySelector("#wass-preview");
        const stickerCard = previewVideo.parentElement;
        let previewFrame = null;
        let cropDraft = CENTER_CROP;
        let cropDrag = null;

        // Pakai pilihan sementara di editor, lalu pilihan tersimpan setelah Apply.
        const playbackStart = () => this.trimming ? trimInput.valueAsNumber : this.trimStart;

        const stopAtPreviewEnd = () => {
            if (!this.previewDuration) return;
            const end = playbackStart() + this.previewDuration;
            if (previewVideo.currentTime < end) return;
            if (!previewVideo.paused) previewVideo.pause();
            if (previewVideo.currentTime > end) {
                previewVideo.currentTime = end;
            }
        };

        // timeupdate tetap menjaga batas saat tab tidak menampilkan frame.
        const updatePreviewTime = () => {
            stopAtPreviewEnd();
            const time = Math.max(0, Math.min(previewVideo.currentTime - playbackStart(), this.previewDuration));
            seekInput.value = String(time);
            timeCur.textContent = this.formatTime(time);
        };

        const updateTrimSelection = () => {
            const start = trimInput.valueAsNumber;
            const end = start + this.previewDuration;
            trimTrack.style.setProperty("--wass-trim-left", `${start / previewVideo.duration * 100}%`);
            trimTrack.style.setProperty("--wass-trim-width", `${this.previewDuration / previewVideo.duration * 100}%`);
            const range = `${this.formatTime(start, 1)} – ${this.formatTime(end, 1)}`;
            trimTime.textContent = range;
            trimInput.setAttribute("aria-valuetext", range);
        };

        const showCrop = ({ x, y }) => {
            stickerCard.style.setProperty("--wass-crop-x", String(x));
            stickerCard.style.setProperty("--wass-crop-y", String(y));
            previewVideo.style.objectPosition = this.trimming ? "center" : `${x * 100}% ${y * 100}%`;
        };

        const moveCrop = (x, y) => {
            cropDraft = {
                x: Math.max(0, Math.min(1, x)),
                y: Math.max(0, Math.min(1, y)),
            };
            showCrop(cropDraft);
        };

        const setTrimming = (open) => {
            previewVideo.pause();
            this.trimming = open;
            panel.classList.toggle("wass-trimming", open);
            trimBtn.setAttribute("aria-expanded", String(open));
            previewVideo.currentTime = this.trimStart;
            cropDrag = null;
            cropDraft = this.crop;
            showCrop(cropDraft);
            if (open) {
                trimInput.value = String(this.trimStart);
                if (Number(trimInput.max) > 0) {
                    updateTrimSelection();
                    trimInput.focus();
                } else {
                    cropBox.focus();
                }
            } else {
                trimBtn.focus();
            }
            updatePreviewTime();
        };

        const monitorPlayback = () => {
            previewFrame = null;
            stopAtPreviewEnd();
            if (!previewVideo.paused) previewFrame = requestAnimationFrame(monitorPlayback);
        };

        const togglePlay = () => {
            if (!this.previewDuration) return;
            if (previewVideo.paused) {
                const start = playbackStart();
                if (previewVideo.ended || previewVideo.currentTime < start ||
                    previewVideo.currentTime >= start + this.previewDuration) {
                    previewVideo.currentTime = start;
                }
                previewVideo.play().catch(() => { });
            } else {
                previewVideo.pause();
            }
        };

        const clearFile = () => {
            fileInput.value = "";
            fileLabel.textContent = "Choose video";
            fileAction.classList.add("wass-hide");
            this.setPreviewFile(null);
            this.setStatus("", false);
            this.handlers.onFileChange?.(null);
        };

        const closePanel = () => {
            panel.classList.add("wass-hide");
            previewVideo.pause();
        };

        const setHidden = (hidden) => {
            if (hidden) closePanel();
            this.root.classList.toggle("wass-hide", hidden);
        };

        openBtn.onclick = () => {
            if (panel.classList.contains("wass-hide")) {
                panel.classList.remove("wass-hide");
            } else {
                closePanel();
            }
        };
        this.root.querySelector("#wass-close-btn").onclick = () => {
            closePanel();
            openBtn.focus();
        };
        this.root.querySelector("#wass-hide-btn").onclick = () => setHidden(true);
        document.addEventListener("wass-toggle-visibility", () => {
            setHidden(!this.root.classList.contains("wass-hide"));
        });

        fileInput.onchange = (e) => {
            const file = e.target.files?.[0] || null;
            fileLabel.textContent = file ? file.name : "Choose video";
            fileAction.classList.toggle("wass-hide", !file);
            this.setPreviewFile(file);
            this.handlers.onFileChange?.(file);
        };

        clearBtn.onclick = clearFile;
        previewVideo.onclick = togglePlay;
        playBtn.onclick = togglePlay;
        trimBtn.onclick = () => setTrimming(!this.trimming);
        trimInput.oninput = () => {
            previewVideo.pause();
            previewVideo.currentTime = trimInput.valueAsNumber;
            updateTrimSelection();
            updatePreviewTime();
        };
        this.root.querySelector("#wass-trim-cancel").onclick = () => setTrimming(false);
        this.root.querySelector("#wass-trim-apply").onclick = () => {
            this.trimStart = trimInput.valueAsNumber;
            this.crop = cropDraft;
            setTrimming(false);
        };

        cropBox.onpointerdown = (event) => {
            if (event.button !== 0 || cropDrag) return;
            const width = previewVideo.videoWidth;
            const height = previewVideo.videoHeight;
            const scale = Math.min(previewVideo.clientWidth / width, previewVideo.clientHeight / height);
            const side = Math.min(width, height);
            cropDrag = {
                pointerId: event.pointerId,
                clientX: event.clientX,
                clientY: event.clientY,
                travelX: (width - side) * scale,
                travelY: (height - side) * scale,
                start: cropDraft,
            };
            cropBox.setPointerCapture(event.pointerId);
        };
        cropBox.onpointermove = (event) => {
            if (cropDrag?.pointerId !== event.pointerId) return;
            const { clientX, clientY, travelX, travelY, start } = cropDrag;
            const x = travelX ? start.x + (event.clientX - clientX) / travelX : start.x;
            const y = travelY ? start.y + (event.clientY - clientY) / travelY : start.y;
            moveCrop(x, y);
        };
        cropBox.onlostpointercapture = () => { cropDrag = null; };
        cropBox.onkeydown = (event) => {
            const horizontal = previewVideo.videoWidth > previewVideo.videoHeight;
            const keys = horizontal ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
            const keyIndex = keys.indexOf(event.key);
            if (keyIndex === -1) return;
            event.preventDefault();
            const amount = keyIndex === 0 ? -0.05 : 0.05;
            if (horizontal) {
                moveCrop(cropDraft.x + amount, cropDraft.y);
            } else {
                moveCrop(cropDraft.x, cropDraft.y + amount);
            }
        };

        previewVideo.onloadedmetadata = () => {
            if (!this.previewUrl || previewVideo.currentSrc !== this.previewUrl) return;
            const duration = previewVideo.duration;
            if (!Number.isFinite(duration) || duration <= 0) return;
            this.previewDuration = Math.min(duration, MAX_DURATION_SEC);
            const aspect = previewVideo.videoWidth / previewVideo.videoHeight;
            const canCrop = Number.isFinite(aspect) && aspect > 0 && aspect !== 1;
            const canTrim = duration > MAX_DURATION_SEC;
            stickerCard.style.setProperty("--wass-video-aspect", String(canCrop ? aspect : 1));
            cropBox.classList.toggle("wass-crop-movable", canCrop);
            cropBox.tabIndex = canCrop ? 0 : -1;
            trimInput.max = String(duration - this.previewDuration);
            trimTimeline.classList.toggle("wass-hide", !canTrim);
            trimBtn.classList.toggle("wass-hide", !canTrim && !canCrop);
            trimBtn.title = canTrim ? (canCrop ? "Trim and crop" : "Trim") : "Crop";
            trimBtn.setAttribute("aria-label", trimBtn.title);
            seekInput.max = String(this.previewDuration);
            seekInput.disabled = false;
            playBtn.disabled = false;
            timeEnd.textContent = this.formatTime(this.previewDuration);
            updatePreviewTime();
            if (!panel.classList.contains("wass-hide")) previewVideo.play().catch(() => { });
        };

        previewVideo.ontimeupdate = updatePreviewTime;
        previewVideo.onplay = () => {
            playBtn.textContent = "⏸";
            playBtn.setAttribute("aria-label", "Pause");
            if (previewFrame === null) previewFrame = requestAnimationFrame(monitorPlayback);
        };
        previewVideo.onpause = () => {
            playBtn.textContent = "▶";
            playBtn.setAttribute("aria-label", "Play");
            if (previewFrame !== null) cancelAnimationFrame(previewFrame);
            previewFrame = null;
            updatePreviewTime();
        };

        seekInput.oninput = () => {
            const targetTime = Math.min(seekInput.valueAsNumber, this.previewDuration);
            previewVideo.currentTime = playbackStart() + targetTime;
            timeCur.textContent = this.formatTime(targetTime);
        };

        muteBtn.onclick = () => {
            previewVideo.muted = !previewVideo.muted;
            muteBtn.textContent = previewVideo.muted ? "🔇" : "🔊";
            muteBtn.title = previewVideo.muted ? "Unmute" : "Mute";
            muteBtn.setAttribute("aria-label", muteBtn.title);
            if (!previewVideo.muted && !previewVideo.paused) {
                previewVideo.play().catch(() => { });
            }
        };

        sendBtn.onclick = () => {
            this.handlers.onSubmit?.({
                file: fileInput.files?.[0] || null,
                pack: packInput.value.trim(),
                author: authorInput.value.trim(),
                startTime: this.trimStart,
                crop: this.crop,
            });
        };
    }

    setPreviewFile(file) {
        const wrap = this.root.querySelector("#wass-preview-wrap");
        const video = this.root.querySelector("#wass-preview");
        const playBtn = this.root.querySelector("#wass-play-btn");
        const trimBtn = this.root.querySelector("#wass-trim-btn");
        const muteBtn = this.root.querySelector("#wass-mute-btn");
        const seekInput = this.root.querySelector("#wass-seek");
        const timeCur = this.root.querySelector("#wass-time-cur");
        const timeEnd = this.root.querySelector("#wass-time-end");

        this.previewDuration = 0;
        this.trimStart = 0;
        this.trimming = false;
        this.crop = CENTER_CROP;
        video.style.removeProperty("object-position");
        this.root.querySelector("#wass-panel").classList.remove("wass-trimming");
        trimBtn.classList.add("wass-hide");
        trimBtn.setAttribute("aria-expanded", "false");
        video.pause();
        if (this.previewUrl) {
            URL.revokeObjectURL(this.previewUrl);
            this.previewUrl = null;
        }

        seekInput.disabled = true;
        seekInput.value = "0";
        seekInput.max = "0";
        playBtn.disabled = true;
        playBtn.textContent = "▶";
        playBtn.setAttribute("aria-label", "Play");
        timeCur.textContent = "0:00";
        timeEnd.textContent = "0:00";
        wrap.classList.toggle("wass-hide", !file);

        if (!file) {
            video.removeAttribute("src");
            video.load();
            return;
        }

        this.previewUrl = URL.createObjectURL(file);
        video.muted = true;
        muteBtn.textContent = "🔇";
        muteBtn.title = "Unmute";
        muteBtn.setAttribute("aria-label", "Unmute");
        video.src = this.previewUrl;
    }

    setPackAndAuthor(pack = "", author = "") {
        this.root.querySelector("#wass-pack").value = pack;
        this.root.querySelector("#wass-author").value = author;
    }

    setStatus(text, loading = false) {
        const row = this.root.querySelector("#wass-status-row");
        const statusEl = this.root.querySelector("#wass-status");
        const spinnerEl = this.root.querySelector("#wass-spinner");
        const sendBtn = this.root.querySelector("#wass-send-btn");

        const hasText = Boolean(text && text.trim());
        row.classList.toggle("wass-hide", !hasText && !loading);
        statusEl.textContent = hasText ? text : "";
        sendBtn.disabled = loading;
        spinnerEl.classList.toggle("wass-hide", !loading);
    }
}
