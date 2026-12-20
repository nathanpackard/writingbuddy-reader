# Plan

Share a book with chosen people, each with read or write access. Editors work on their own copy (a
branch) and send their changes to the owner, who accepts or declines them. They never need to know
git. The book lives in a free GitHub organization, where the owner invites people and chooses Read
or Write.

Review is a habit the reader keeps, not a lock: on a free private repository, someone with Write
access and technical know-how could still change the main copy. History can undo it.

## Phase 1: Send changes for review from the reader
- **Status:** next
- **Done when:** someone with Write access edits in the reader, taps Send for review, and the owner sees it on GitHub while the main book is unchanged until accepted.

An editor's edits and comments go to their own branch. Send for review opens a merge request (a
"pull request" on GitHub). The owner's own edits still go straight to the book. Until Phase 2, the
owner reviews on GitHub.

## Phase 2: Review inside WritingBuddy
- **Status:** later
- **Done when:** the owner sees waiting changes in WritingBuddy, compares old and new text, and accepts or declines each.

A review panel in WritingBuddy, including a choice between both versions when two people changed the
same passage. WritingBuddy is a separate app, so this is built there, not from this repository.

## Phase 3: Simple sign-in
- **Status:** built, waiting for the OAuth app and a place to run the relay (see `signin/README.md`)
- **Done when:** a new person opens the link, signs in with GitHub and is reading, without making a token.

"Sign in with GitHub" in place of pasting a token. It needs a small hosted sign-in service, to be
agreed before it's built.
