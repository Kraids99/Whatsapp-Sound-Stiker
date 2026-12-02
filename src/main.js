import { StickerUI } from "./ui.js";
import { MediaProcessor } from "./media.js";
import { WhatsAppAdapter } from "./wa.js";

const ui = new StickerUI({
  async onSubmit({ file, pack, author, startTime, crop }) {
    if (!file) {
      ui.setStatus("Choose a video first.", false);
      return;
    }

    try {
      ui.setStatus("Preparing sticker...", true);

      const processed = await MediaProcessor.processSoundSticker(file, {
        pack,
        author,
        startTime,
        crop,
        onProgress: (cur, dur, compressing) => {
          const message = compressing
            ? "Compressing sticker..."
            : `Preparing ${cur.toFixed(1)}s / ${dur.toFixed(1)}s...`;
          ui.setStatus(message, true);
        },
      });

      ui.setStatus("Sending...", true);
      const waRes = await WhatsAppAdapter.sendSoundSticker({
        ...processed,
        pack,
        author,
      });

      ui.setStatus(waRes.message, false);
    } catch (err) {
      ui.setStatus(err.message, false);
    }
  },
});

ui.mount();
