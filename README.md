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
   bottom of the contents panel).

## What you can do

- Read, with the cover, images and contents
- Listen, in the device's own voices
- Search, and bookmark sentences (bookmarks and your place stay on that device)
- View the book's ideas, TODOs, reader responses, philosophy and style notes
- Edit a passage (✎), which commits to the book's repository
- Add a note on a passage (🗒), which goes into the book's reader responses

Arthur, the book's agents, the neural voices, history and section management need the
WritingBuddy app itself.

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
