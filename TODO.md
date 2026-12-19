# TODO

## Backlog

### Editors' changes go to their own copy of the book
<!-- id:t-446a8387 -->
- **Status:** review
- **Phase:** 1
- **To try:** open a book in the GitHub organization with a second account that has Write access and edit a passage; it says "Saved to your copy", and your own reader still shows the old text.

So nothing an editor does changes the main book before the owner accepts it.

- **Where:** `github.js` (`GitHubBook.open`, `refresh`, `commit`, `api`); a new `tests/review.test.js`, loading the script as `tests/notes.test.js` does, with a fake `fetch`.
- **Steps:**
  1. In `open`, note whether the person is the owner (`info.permissions.admin` or `maintain`). Owners keep working on the main branch.
  2. For other editors, get their username (`GET https://api.github.com/user`; `api` only reaches repository paths) and use the branch `review/<username>`.
  3. If that branch exists, read the book from it. If not, read the main branch and create the branch (`POST /git/refs`) just before the first commit.
  4. Commit their edits and comments to that branch.
  5. Say "Saved to your copy" instead of "Saved to GitHub" (`saveAndClose` in `reader.js`), and update the edit dialog's hint.
- **Done when:** an editor's edit shows in their reader after reloading but not in the owner's; the test proves commits name their branch and the owner's name the main one.

### Editors can send their changes for review
<!-- id:t-8042b3db -->
- **Status:** todo
- **Phase:** 1

So the owner knows there is something to look at.

- **Where:** `github.js` (new methods); `reader.js` (`menu`, `status`); `index.html` (token hint); `README.md`.
- **Steps:**
  1. Add a method that finds the open pull request from the editor's branch, and one that creates it (`POST /pulls`).
  2. Add **Send for review** to the menu, shown only to editors with changes not yet in the main book.
  3. When a request is already open, show "Waiting for review" instead; later edits join it.
  4. Add "Pull requests: Read and write" to the token instructions for editors, and say so if GitHub refuses.
- **Done when:** tapping Send for review creates one request on GitHub; the test proves a second tap doesn't create another.

### Editors stay up to date with the owner's book
<!-- id:t-cb76bdc7 -->
- **Status:** todo
- **Phase:** 1

So their copy doesn't drift, and accepted or declined changes don't linger.

- **Where:** `github.js` (`open`, `refresh`).
- **Steps:**
  1. On opening and on "Get the latest version", bring the main branch into the editor's branch (`POST /merges`).
  2. If GitHub reports a conflict (409), keep their copy, and say that the owner needs to sort out a clash.
  3. If their last request was accepted or declined and nothing has been saved since, reset their branch to the main one. Never reset when there are unsent changes.
  4. Tell them which happened: accepted or declined.
- **Done when:** after the owner accepts or declines, the editor's reader shows the main book; tests cover both, the conflict, and unsent changes being kept.

## Roadmap

## Done

### Settle where reader changes are made
<!-- id:t-bc31b5d8 -->
- **Phase:** 1
- **Outcome:** the reader is changed in this repository; books stay in their own repositories. The README says so.
