# Quizlet → Vocamo

A small Chrome extension that copies the Quizlet set you have open into a [Vocamo](https://vocamo.app) collection.

Unofficial. Not affiliated with Quizlet Inc.

## How it works

1. Open a set on quizlet.com (the page with the list of terms).
2. Click the extension icon.
3. Check the collection name — it is the set's title by default, change it if you like.
4. Press **Check in Vocamo**: you see how many words will come over and which side is the one you learn. If it is the wrong way round, press **Swap sides**.
5. Press **Import**. When it is done you see how many words were linked to the Vocamo dictionary, how many became your own cards and how many were skipped.

The words land in your current language pair in Vocamo. If a collection with the same name already exists there, the words are added to it, and words that are already in it are not duplicated, so importing the same set twice is safe.

## What it touches

- **Quizlet:** only the page you have open. The extension reads the set data that is already in that page and makes no requests to Quizlet of its own. If Quizlet shows only part of a set (for example, when you are signed out), the extension tells you how many cards it could see.
- **Vocamo:** the extension uses your existing sign-in at vocamo.app in the same browser. It does not ask for a password and does not store or renew any tokens. If you are not signed in, it asks you to sign in first. Guest accounts cannot import.

Text only: pictures and audio from Quizlet cards are not copied.

## Install

The extension is not in the Chrome Web Store yet. To install it from this repository:

1. Download the code: **Code → Download ZIP** on GitHub, and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Switch on **Developer mode** (top right).
4. Press **Load unpacked** and choose the unzipped folder (the one with `manifest.json`).
5. Pin the extension so its icon is visible in the toolbar.

Works in Chrome and other Chromium browsers (Edge, Brave, Arc) on a computer.

## Development

Plain JavaScript, no build step. After changing the code, press the reload button on the extension's card in `chrome://extensions`.

- `src/quizlet.js` reads the set from the Quizlet page.
- `src/vocamo.js` talks to Vocamo's import from inside a vocamo.app tab.
- `popup.js` is the window you see.
- `tools/make-icons.py` draws the icons.

## License

MIT
