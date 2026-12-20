# WritingBuddy web reader

Read a WritingBuddy book from its GitHub repository on any device, with no
server. This page holds no book: it fetches one in your browser using your GitHub token, so only
people with access to the book's repository can see it.

## Open a book

1. Go to this repository's GitHub Pages address, adding `?repo=OWNER/BOOK`:
   `https://OWNER.github.io/writingbuddy-reader/?repo=OWNER/BOOK`
2. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new):
   - Repository access: only the book's repository
   - Permissions → Contents: **Read-only**, or **Read and write** to edit and add notes
3. Paste it into the page. It's remembered on that device until you choose **Sign out** (at the
   under **⋮** at the top).

## Install it on your phone

In Chrome on Android, open your book, then choose **⋮ → Add to Home screen → Install**. It opens
in its own window, like an app.

## Listening with the screen off

Download a voice from **⋮** and pick it: they keep reading with the screen off, with play,
pause and skip on the lock screen. The device's own voices stop when the screen goes off, so while
they read, the reader keeps the screen on instead. If Android still stops it, set the app's (or
Chrome's) battery use to **Unrestricted**. A phone that makes speech slower than it plays it will
pause between sentences.

## What you can do

- Read, with the cover, images and contents
- Listen, in the device's own voices, or in downloaded neural voices (see below)
- Search the text
- View the book's comments, philosophy and style notes
- Edit a passage (✎), merge it with the next paragraph, or delete it
- Comment on a passage (💬): it is added under **Open** in the book's comments file
  (`docs/comments.md`, or `paths.comments` in `.writingbuddy/context.json`), in the form
  WritingBuddy uses, so it shows in WritingBuddy's Comments panel. Commented places are underlined with dots, with the same 💬 off to the right of the text. In ☰, a section with Open or Later comments shows a
  💬 and a count beside it: tap it to read them, jump to one, edit its note, or change its state
  (Open, Later, Done, Let go; Done and Let go ones then drop out of the list)

Edits and comments are commits made straight to the book's repository on GitHub (git history is
the way back). Run `git pull` in the book to see them in WritingBuddy.

## Bookmarks

One 🔖 button at the top (a small count shows how many bookmarks there are) opens a list.

- **Set:** tap a sentence, tap 🔖, then the first line, "Add a bookmark at…". The sentence is underlined and 🔖 is highlighted. (The B key adds one directly.)
- **Jump:** tap 🔖, then the bookmark. The list closes and the page scrolls to it, but your reading place stays put until you tap the sentence. If you tapped it by mistake, use **Back to reading**.
- **Remove:** tap ✕ beside it in the list, or on the sentence, tap 🔖 and the first line, "Remove the bookmark from…".

Bookmarks and your place are kept on that device only; they don't sync.

Arthur, the book's agents, history and section management need the
WritingBuddy app itself.

## Downloaded voices

**⋮** downloads neural voices to a device, once each, preferably on Wi-Fi. Speech is made on the
device as you listen, so edited text is spoken straight away and the book's text isn't sent
anywhere.

- **Piper**: quick enough to read live. LibriTTS (US, a female and a male voice in one 80 MB
  download), Northern English (UK, male, 65 MB) and Cori (UK, female, 65 MB), plus about 25 MB of
  engine shared between them.
- **Kokoro**: more natural, but much slower; most phones pause between sentences. About 100 MB.
  **Compare with the graphics chip** times it on the phone's GPU (a one-off 330 MB download).

**⋮ → Test the downloaded voice** shows how fast yours is, or what failed. The engines come from
jsDelivr and the voices from Hugging Face, so starting one may still need a connection. They run in
a worker that can't read your GitHub token.

Credits: [Piper voices](https://huggingface.co/rhasspy/piper-voices). LibriTTS-R
([openslr.org/141](http://www.openslr.org/141/)) and Hi-Fi TTS by NVIDIA
([openslr.org/109](https://www.openslr.org/109/)) recordings, CC BY 4.0; Northern English male
recordings ([openslr.org/83](https://www.openslr.org/83/)), CC BY-SA 4.0. Pronunciation by
[eSpeak NG](https://github.com/espeak-ng/espeak-ng) (GPL-3).

## Keeping in step with the app

The reader shows what has been **pushed** to GitHub, and the app doesn't push or pull by itself.
Push the book after saving in the app, and run `git pull` before working there if you edited here.

## Sharing a book

A fine-grained token only reaches repositories owned by you or by an organization you belong to.
On a personal repository, a collaborator gets write access and needs a classic token, which
covers all their private repositories. For read-only readers, keep the book in a GitHub
organization and give them the Read role.

## Sign in with GitHub

Once the sign-in relay is running and named in `signin-config.js`, the first page shows **Sign in with GitHub**: one tap, no token to make,
and nothing kept on the device. Until then, paste a token as above. How to set it up: `signin/README.md`.

## Your token

It's kept in the browser's storage. Other GitHub Pages sites under the same `OWNER.github.io`
address could read it, so only host code you trust there, and don't sign in on shared devices.

## Setting up and updating

These files are built from the WritingBuddy app; change them there, not here.

    python3 app/publish.py path/to/writingbuddy-reader

Then commit and push this repository. To host it, turn on **Settings → Pages → Deploy from a
branch**, `main`, `/ (root)`.
