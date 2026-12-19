# NHESS'S EBOOK MARKER & READER

**Read. Highlight. Listen. Never Lose Your Place.** — *Your Personal Digital Reading Space.*

A free, local-first eBook reader (PDF, EPUB, Word DOCX, TXT, RTF, HTML, Markdown and images) that you install like an app. No account, no server, no
paid service. The website only delivers the app itself; **your books and notes never leave your device.**

---

## 1. Run it on your computer

You need [Node.js 20 or newer](https://nodejs.org) (the "LTS" download).

```bash
npm install        # 2. install dependencies (once)
npm run dev        # 1. start the app, then open the address it prints
npm run build      # 3. make the production version in the "dist" folder
npm run preview    # try the production build locally
```

## 4–7. Put it on GitHub Pages (free)

1. Create a free account at github.com, then click **New repository**. Any name works
   (for example `nhess-ebook-marker-reader`). Keep it **Public** (free Pages needs that on free accounts).
2. Upload this project:
   - **Easiest:** on the new repository page choose *uploading an existing file* and drag in **everything
     inside this folder** (including the hidden `.github` folder), then *Commit changes*.
   - **Or with git:**
     ```bash
     git init && git add . && git commit -m "First version"
     git branch -M main
     git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
     git push -u origin main
     ```
3. In the repository open **Settings → Pages**. Under **Build and deployment → Source** choose **GitHub Actions**.
4. Open the **Actions** tab. The *Deploy to GitHub Pages* job runs by itself on every push to `main`
   (about 1–2 minutes). When it turns green, your app is live at
   `https://YOUR-NAME.github.io/YOUR-REPO/`.

**Renaming the repository?** Nothing to edit: the workflow passes the repository name to the build
automatically. (`REPO_NAME` in `vite.config.ts` is only the fallback for local builds.)

**Never upload your own books to GitHub.** `.gitignore` already blocks `.pdf`, `.epub` and `.zip` files.

## 8. Install it as an app

| Device | How |
|---|---|
| Windows / Mac / Chromebook (Chrome, Edge) | Click **Install app** in the sidebar (or the install icon in the address bar). |
| Android (Chrome) | Tap **Install app**, or ⋮ menu → *Install app / Add to Home screen*. |
| iPhone / iPad (Safari) | Tap **Share** → **Add to Home Screen** → **Add**. (The app shows these steps too.) |

## 9. Offline use

Open the app **once while online** (on your deployed `https://...github.io/...` address) so it can save itself.

What happens, and what you can see in the app:

| What | Where it shows |
|---|---|
| A small badge in the sidebar (top bar on phones) says **Online**, **Saving for offline… 45%**, **Ready for offline use**, or **Offline**. | Always visible |
| The scanned-page reading (OCR) engine (about 20 MB, English + Filipino) is saved in a **separate** background download. The badge shows its progress. | Badge + Settings → *Install & offline* |
| When you are online the app checks for a new version on start, when the internet returns, and every 30 minutes. A message offers **Update**. | Message at the bottom |
| An update replaces only the app's own files. Your books, progress, highlights, notes and bookmarks live in IndexedDB, which the service worker never touches. The OCR engine is **not** downloaded again unless its files changed. | — |

Two caches are used: `nhess-shell-<version>` (the app) and `nhess-ocr-<version>` (the OCR engine). If a file was not saved yet,
the app shows a clear message instead of a blank page.

**Read Aloud offline:** the app uses your device's voices. Voices marked *needs internet* will not speak offline;
if one is selected while you are offline the Read Aloud box warns you and suggests an on-device voice. The Settings
page and the voice list tell you how many voices work without internet on your device. The welcome music is generated
inside the app (no audio files), so it always works offline.

## 10. Where your data lives & how to back it up

- Books and all reading data are stored in your browser's **IndexedDB** on *this* device and browser.
  Another device or browser starts empty. Nobody else can see them.
- Storage is **limited by your browser/device** (the Settings page shows usage and warns when low). The
  app asks the browser for "persistent" storage, but a browser may refuse.
- **Clearing browser/site data deletes your library.** Make backups.
- **Settings → Backup & Restore → Export backup** creates one `.zip` with your original book files plus
  progress, audio position, highlights, underlines, notes, bookmarks, statistics and settings.
- **Moving to another device:** export on the old device → copy the zip across (cloud drive, USB, email
  to yourself) → open the app on the new device → *Import backup*. Importing never overwrites a book
  you already have; it only adds what is missing.

---

## Welcome music

A calm, original piece is generated live in the browser (Web Audio): no audio files, no copyright, no internet.
Browsers never allow sound before you touch the page, so it starts on your **first tap, click or key press**
(the music button pulses until then). It fades out while you read a book, steps aside whenever Read Aloud or
translation is speaking, and pauses when the tab is hidden. Turn it off or lower it with the music button
(sidebar / phone header) or **Settings → Welcome music**. Your choice is remembered.

## Supported files

| Format | How it opens |
|---|---|
| PDF (with text) | Original page layout, highlights, Read Aloud |
| EPUB | Reflowable reader |
| DOCX, TXT, RTF, HTML, Markdown | Converted to the reflowable reader when you open them (headings, bold/italic, lists, tables and links are kept). Highlights, notes, bookmarks, Read Aloud and translation all work. |
| JPG, PNG, WEBP | Shown as a one-page book. Text is recognized with OCR and shown under the picture, so you can highlight, translate and listen. |
| Scanned PDF | Shown as the original pages. Text is recognized page by page (OCR) and laid invisibly over the picture, so selecting, highlighting and Read Aloud work. |
| Old Word `.doc`, TIFF | Not possible in a browser. The app tells you to save as DOCX/PDF or convert to PNG/JPG. |

Your **original file is always what is stored** (and what goes in backups). The converted view is rebuilt each
time and never replaces your file. Recognized (OCR) text is kept as a separate cache and is included in backups.

## Text recognition (OCR) for scanned books

Scanned PDFs and photos of pages are pictures, so the app reads the letters from them with **Tesseract.js**,
free and fully **on your device** (nothing is uploaded). It is installed by `npm install`, which also copies
the engine and the English + Filipino language data into `public/ocr/` (script: `scripts/fetch-ocr-assets.mjs`;
re-run it with `npm run ocr-assets`). The first time OCR is used the browser downloads about 15-25 MB of
engine files from your own site and saves them for offline use. If those files are missing, it falls back to the
engine's public download (engine files only, never your text). **OCR does not work in quick preview pages
(they block the engine); use the deployed or installed app.**

- **Automatic:** a page with no selectable text is recognized when you open it (switch this off in the OCR panel).
  The **OCR button** in the top bar opens the panel: language (English / Filipino / both), recognize this page,
  recognize **all pages** with a progress bar and Stop, **retry** failed pages, and delete recognized text.
- **Clean-up before recognition:** low-resolution scans are enlarged, small tilt is straightened, contrast is
  stretched and the picture is lightly sharpened.
- **Honest about quality:** every page shows a confidence level. Words the engine is unsure of are listed so you
  can correct them; corrections are used by highlights, Read Aloud and translation.
- Recognition is cached in your browser, so a page is never recognized twice, and it survives refresh.

## Translation (Tagalog and more)

Tap the **globe** button in the reader to translate the page or chapter you are on, or select text and tap
the globe in the little toolbar. Pick the language the book is in and the language you want (Tagalog is the
default; Cebuano, Ilocano, Spanish, Dutch, Japanese and more are included). **Listen** reads the translation aloud
if your device has a voice for that language.

- It uses the free **MyMemory** service, and automatically falls back to Google's free web translate if MyMemory is down, blocked or over its limit. **This is the one feature that needs internet and sends text out:**
  only the text you choose to translate goes to MyMemory, after you allow it once. Your books and notes
  stay on your device.
- The free limit is about **5,000 characters a day** (roughly 2 pages). Adding an email in Settings →
  Translation raises it to about 50,000 a day. Whole pages are translated only when you press the button.
- It is machine translation, so it can be imperfect. If the service is unreachable, an **Open in Google
  Translate** link is offered instead.
- Chrome's built-in on-device translator is not used because it does not support Tagalog.

## Animated logo

The logo animates on the loading screen, the home page, the sidebar and the phone/tablet header. Tap or
hover it (home page) for a small burst, and on a mouse it tilts toward the pointer. Animations only use
transform and opacity, so they stay smooth on phones, and they are switched off automatically when the
device has *Reduce motion* turned on. The loading screen shows for about 2 seconds on the first open of a
session only. After changing the logo artwork in `src/lib/logo-art.mjs`, run `node scripts/make-icons.mjs`
(needs `sharp`) to regenerate the app icons and the loading-screen logo.

## Honest limitations

- **OCR is not perfect.** Clean printed text in English is usually good; handwriting, very faint, curved or
  photographed-at-an-angle pages, tables and complex multi-column layouts can come out wrong. Pages turned
  sideways or upside down are **not** detected. Check the confidence level.
- **Not included:** TIFF and old `.doc` files (browsers can't open them: convert first), a separate "Clean Reading"
  view for PDFs, and mapping the spoken sentence to its box on the scanned picture beyond the word layer.
- **Read Aloud voices** depend on your OS and browser. Female, natural-sounding English voices are
  listed first when your device has them, but the exact voices differ by device.
- **Highlights in PDFs** are stored by page + the quoted text and its surrounding words, so they
  re-attach correctly even if the page is zoomed or re-rendered. In EPUBs they use the chapter and
  text position inside that chapter.
- **Translation** needs internet and has a daily limit (see above). A Tagalog voice for *Listen* only exists if your device has one installed.
- Stats only count time while the reader is open and the page is visible.

## Project layout

```
src/lib/      db.ts (IndexedDB)  library.ts (books, progress, sessions)  backup.ts  speech.ts  translate.ts
              pdf.ts  epub.ts  anchor.ts (stable highlight anchors)
src/pages/    Dashboard, Library, Stats, Settings
src/components/reader/   Reader, PdfView, EpubView, ReadAloud, SidePanel, ReaderSettings
public/       sw.js (service worker)  manifest.webmanifest  icons/
tests/e2e/    browser tests (see below)
```

Libraries: **React + TypeScript + Vite**, **pdfjs-dist** (PDF), **JSZip** (EPUB + backups). The EPUB
renderer and backup code are written directly on JSZip rather than adding a large EPUB library.
Everything is bundled; no CDN is used.

## Tests

`tests/e2e/` has Playwright scripts that drive the built app in Chromium using generated sample books.
`node tests/e2e/make-fixtures.mjs`, serve `dist/` on port 4173, then run `node tests/e2e/t1.mjs` … `t5.mjs`.
(Needs `npm i -D playwright pdf-lib sharp`.)
