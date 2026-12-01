# Sound Sticker

Turn an MP4 or WebM video into an animated sound sticker and send it in WhatsApp Web. If the video is longer than 15 seconds, the preview and sticker use the first 15 seconds.

## Install

**Using a ready-to-install ZIP?** Extract it and skip to [Load in Chrome](#load-in-chrome).

**Using GitHub's Code → Download ZIP or a Git clone?** Install [Node.js](https://nodejs.org/) with npm, then open a terminal in the folder that contains `manifest.json` and run:

```sh
npm ci
```

This copies the audio library into `src/vendor/`.

### Load in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Open [WhatsApp Web](https://web.whatsapp.com/). Refresh the tab if it was already open.

See [Chrome's installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked) for screenshots.

## Send a sticker

1. Open the WhatsApp chat you want to send the sticker to.
2. Click the round **Sound Sticker** button near the bottom-right corner.
3. Choose an MP4 or WebM video. Use the preview to check the clip and unmute it if you want to hear it.
4. Enter a **Pack** name and **Author** if you want to add them to the sticker.
5. Click **Send**.

Click **×** to close the panel. Click **Hide** to remove the round button from the page. To bring it back, click **Sound Sticker** from Chrome's Extensions menu.

## Troubleshooting

- **The button is missing.** Click **Sound Sticker** in Chrome's Extensions menu, or refresh WhatsApp Web after installing or reloading the extension.
- **“Open a chat first.”** Open a conversation in WhatsApp Web and try again.
- **The sticker exceeds 1 MB.** Try a shorter clip.

## Package a release ZIP

Run `npm ci`, then ZIP `manifest.json`, `src/` including `src/vendor/`, and `assets/icons/`. Users can load the extracted folder in Chrome without installing Node.js or npm.
