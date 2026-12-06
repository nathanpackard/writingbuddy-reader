"use strict";
// The rows of the bookmarks list: each bookmark found again in the book (restore), in book order,
// with the section it is in. Bookmarks that can't be placed sort first and have no section.
function bookmarkRows(list, restore, items, sections) {
  return list.map((b) => {
    const i = restore(b), it = items[i];
    return { b, i, text: b.t, section: (it && sections[it.sec]?.title) || "" };
  }).sort((x, y) => x.i - y.i);
}
