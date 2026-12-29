<p align="center"><b>English</b> · <a href="README.ar.md">العربية</a> · <a href="README.fr.md">Français</a></p>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
  <img src="docs/logo.svg" width="96" height="96" alt="To_olT">
</picture>

# To_olT for Chrome

<p><b>Right-click a picture or a PDF and change it, without uploading it.</b></p>

<p><a href="https://toolt.sdxrnx.xyz/extension"><b>Download the extension</b></a> &nbsp;|&nbsp; <a href="https://toolt.sdxrnx.xyz">Open the To_olT website</a> &nbsp;|&nbsp; <a href="https://github.com/SaddexRnx/toolt">Website code</a></p>

</div>

<p align="center"><img src="docs/background.webp" width="100%" alt="To_olT for Chrome"></p>

This is the Chrome extension of **[To_olT](https://toolt.sdxrnx.xyz)**, my free website with 175 file tools. The website does everything on one page. The extension brings the jobs you need most to the right-click menu, so you don't have to save a file first.

## What it does

- **Pictures:** save as JPG, PNG, WebP or PDF, fit under a size (100 KB, 200 KB or your own), remove the background, change width and height.
- **PDFs:** make smaller, turn pages into pictures, keep some pages, get the text.
- **Languages:** English, French and Arabic. It follows Chrome's language and dark mode.

<p align="center"><img src="docs/menu.webp" width="49%" alt=""> <img src="docs/pdf.webp" width="49%" alt=""></p>

## What's new in 1.0.1

Saved files keep their quality: the same format gives you the exact original, WebP and PDF lose nothing, JPG stays sharp, and cut-outs have cleaner edges. [See all changes](CHANGELOG.md).

## Install it

1. Download the zip from **[toolt.sdxrnx.xyz/extension](https://toolt.sdxrnx.xyz/extension)** and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Press **Load unpacked** and choose the `Toolt-extension` folder. Keep that folder, Chrome reads the extension from it.
4. Right-click any picture and choose **To_olT**.

It needs Chrome 118 or later on a computer. It is not in the Chrome Web Store yet. If a PDF is already open in the tab, click the To_olT button in the toolbar, because Chrome's PDF viewer has no right-click menu for extensions.

## Privacy

Files are read from the site they are on and handled on your computer. Nothing is sent anywhere and there is no tracking. The background-removal model ships inside the extension. When a file sits on another site, Chrome asks you before To_olT may read it.

## Build it yourself

```
npm install
npm run build
```

Then load the `dist` folder in Chrome.

## The website

Need more than this? **[toolt.sdxrnx.xyz](https://toolt.sdxrnx.xyz)** has 175 tools for PDF, images, video, audio, documents and data. Its code is at [SaddexRnx/toolt](https://github.com/SaddexRnx/toolt).

## License

[MIT](LICENSE) © 2026 Saddek Renane. Libraries used are listed in [THIRD_PARTY.txt](THIRD_PARTY.txt).

Found a bug? Write to me on [Telegram: @Saddex_x](https://t.me/Saddex_x).
