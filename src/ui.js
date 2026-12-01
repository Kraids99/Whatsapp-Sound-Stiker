import { MAX_DURATION_SEC } from "./media.js";

export class StickerUI {
    constructor(handlers) {
        this.handlers = handlers;
        this.root = null;
        this.previewUrl = null;
        this.previewDuration = 0;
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

    formatTime(sec) {
        const time = Math.max(0, Number.isFinite(sec) ? sec : 0);
        if (this.previewDuration > 0 && this.previewDuration < 1) {
            return `0:${time.toFixed(2).padStart(5, "0")}`;
        }
        const s = Math.floor(time);
        const mins = Math.floor(s / 60);
        const rem = s % 60;
        return `${mins}:${String(rem).padStart(2, "0")}`;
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
        const muteBtn = this.root.querySelector("#wass-mute-btn");
        const clearBtn = this.root.querySelector("#wass-clear-btn");
        const seekInput = this.root.querySelector("#wass-seek");
        const timeCur = this.root.querySelector("#wass-time-cur");
        const timeEnd = this.root.querySelector("#wass-time-end");
        const previewVideo = this.root.querySelector("#wass-preview");
        let previewFrame = null;

        const stopAtPreviewEnd = () => {
            if (!this.previewDuration || previewVideo.currentTime < this.previewDuration) return;
            if (!previewVideo.paused) previewVideo.pause();
            if (previewVideo.currentTime > this.previewDuration) {
                previewVideo.currentTime = this.previewDuration;
            }
        };

        // timeupdate tetap menjaga batas saat tab tidak menampilkan frame.
        const updatePreviewTime = () => {
            stopAtPreviewEnd();
            const time = Math.min(previewVideo.currentTime, this.previewDuration);
            seekInput.value = String(time);
            timeCur.textContent = this.formatTime(time);
        };

        const monitorPlayback = () => {
            previewFrame = null;
            stopAtPreviewEnd();
            if (!previewVideo.paused) previewFrame = requestAnimationFrame(monitorPlayback);
        };

        const togglePlay = () => {
            if (!this.previewDuration) return;
            if (previewVideo.paused) {
                if (previewVideo.ended || previewVideo.currentTime >= this.previewDuration) {
                    previewVideo.currentTime = 0;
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

        previewVideo.onloadedmetadata = () => {
            if (!this.previewUrl || previewVideo.currentSrc !== this.previewUrl) return;
            const duration = previewVideo.duration;
            if (!Number.isFinite(duration) || duration <= 0) return;
            this.previewDuration = Math.min(duration, MAX_DURATION_SEC);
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
            const targetTime = Math.min(Number(seekInput.value), this.previewDuration);
            previewVideo.currentTime = targetTime;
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
            });
        };
    }

    setPreviewFile(file) {
        const wrap = this.root.querySelector("#wass-preview-wrap");
        const video = this.root.querySelector("#wass-preview");
        const playBtn = this.root.querySelector("#wass-play-btn");
        const muteBtn = this.root.querySelector("#wass-mute-btn");
        const seekInput = this.root.querySelector("#wass-seek");
        const timeCur = this.root.querySelector("#wass-time-cur");
        const timeEnd = this.root.querySelector("#wass-time-end");

        this.previewDuration = 0;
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
