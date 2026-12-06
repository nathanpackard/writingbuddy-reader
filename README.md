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

**⋮ → Download the Kokoro voices** and pick one: they keep reading with the screen off, with play,
pause and skip on the lock screen. The device's own voices stop when the screen goes off, so while
they read, the reader keeps the screen on instead. If Android still stops it, set the app's (or
Chrome's) battery use to **Unrestricted**. A phone that makes speech slower than it plays it will
pause between sentences.

## What you can do

- Read, with the cover, images and contents
- Listen, in the device's own voices, or in the app's Kokoro voices after downloading them
  (**⋮ → Download the Kokoro voices**, about 100 MB; see below)
- Search the text
- View the book's ideas, TODOs, reader responses, philosophy and style notes
- Edit a passage (✎), merge it with the next paragraph, or delete it
- Comment on a passage (💡): an idea, question, pushback or story shows up under **Captured** in
  WritingBuddy's ideas; a reader note goes into the reader responses

Edits and comments are commits made straight to the book's repository on GitHub (git history is
the way back). Run `git pull` in the book to see them in WritingBuddy.

## Bookmarks

- **Set:** tap a sentence, then 🔖 at the top. The sentence is underlined and 🔖 is highlighted.
- **Jump:** ☰, then tap it under **Bookmarks**.
- **Remove:** tap ✕ beside it there, or tap the sentence and 🔖 again.

Bookmarks and your place are kept on that device only; they don't sync.

Arthur, the book's agents, history and section management need the
WritingBuddy app itself.

## Kokoro voices

Download them once on each device, preferably on Wi-Fi. The model (about 92 MB) and the voices are
kept by the browser, and speech is made on the device: the book's text isn't sent anywhere. The
voice engine is loaded from jsDelivr and the model from Hugging Face, so starting it may still need
a connection. It runs in a worker that can't read your GitHub token. On older phones it may pause
between sentences, or run out of memory. **⋮ → Test the Kokoro voice** shows how fast yours is, or
what failed; **⋮ → Remove the Kokoro voices** frees the space.
**⋮ → Compare with the graphics chip** times the same speech on the phone's GPU (a one-off 330 MB
download, removable from the same menu). It is only a comparison: reading still uses the processor.

## Keeping in step with the app

The reader shows what has been **pushed** to GitHub, and the app doesn't push or pull by itself.
Push the book after saving in the app, and run `git pull` before working there if you edited here.

## Sharing a book

A fine-grained token only reaches repositories owned by you or by an organization you belong to.
On a personal repository, a collaborator gets write access and needs a classic token, which
covers all their private repositories. For read-only readers, keep the book in a GitHub
organization and give them the Read role.

## Your token

It's kept in the browser's storage. Other GitHub Pages sites under the same `OWNER.github.io`
address could read it, so only host code you trust there, and don't sign in on shared devices.

## Setting up and updating

These files are built from the WritingBuddy app; change them there, not here.

    python3 app/publish.py path/to/writingbuddy-reader

Then commit and push this repository. To host it, turn on **Settings → Pages → Deploy from a
branch**, `main`, `/ (root)`.
