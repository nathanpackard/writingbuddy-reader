"use strict";
// A book read from (and saved to) its GitHub repository, straight from the browser with the
// reader's own token: GitHub decides who may see it and who may change it.

const decodeBase64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0));
function encodeBase64(text) {
  let s = "";
  for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b);
  return btoa(s);
}
const utf8 = (bytes) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

class GitHubBook {
  constructor(repo, token) {
    this.repo = repo;
    this.token = token;
    this.blobs = new Map();  // sha -> bytes: unchanged files aren't fetched again
  }

  async api(path, options = {}) {
    const r = await fetch(`https://api.github.com/repos/${this.repo}${path}`, {
      ...options, cache: "no-store",
      headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + this.token },
    });
    if (!r.ok) {
      const why = { 401: "GitHub didn't accept the token (expired or mistyped?)",
        403: "GitHub refused: the token may not have the permission this needs, or you've hit its rate limit",
        404: "Not found: check the repository name, and that your token can read it",
        409: "It changed on GitHub meanwhile" }[r.status] || "GitHub error " + r.status;
      throw Object.assign(new Error(why), { status: r.status });
    }
    return r.json();
  }

  // The latest version: its list of files, and the book's settings (.writingbuddy/context.json).
  async open() {
    const info = await this.api("");
    this.branch = info.default_branch;
    this.canWrite = !!info.permissions?.push;
    await this.refresh();
    const saved = this.files.has(".writingbuddy/context.json") ? JSON.parse(await this.text(".writingbuddy/context.json")) : {};
    const paths = { manuscript: "manuscript", ideas: "docs/held-ideas.md", todos: "docs/todo_list.md", responses: "docs/reader-responses.md", ...saved.paths };
    if (paths.items) paths.ideas = paths.todos = paths.items;
    const documents = { philosophy: "docs/philosophy-notes.md", style: "docs/style-guide.md", ...saved.documents };
    this.config = { title: saved.title || this.repo.split("/")[1], paths, documents };
  }

  async refresh() {
    const tree = await this.api(`/git/trees/${encodeURIComponent(this.branch)}?recursive=1`);
    this.files = new Map(tree.tree.filter((f) => f.type === "blob").map((f) => [f.path, f.sha]));
  }

  async bytes(path) {
    const sha = this.files.get(path);
    if (!sha) throw new Error("No such file in the book: " + path);
    if (!this.blobs.has(sha)) this.blobs.set(sha, decodeBase64((await this.api("/git/blobs/" + sha)).content));
    return this.blobs.get(sha);
  }

  async text(path) { return utf8(await this.bytes(path)); }

  manuscript() {
    const dir = this.config.paths.manuscript.replace(/^\/+|\/+$/g, "") + "/";
    return [...this.files.keys()].filter((p) => p.startsWith(dir) && p.endsWith(".md") && !p.slice(dir.length).includes("/")).sort();
  }

  // Commit a change to one file. change(text) returns the new text, or null if it no longer applies.
  async commit(path, message, change, initial = null) {
    await this.refresh();
    const sha = this.files.get(path);
    if (!sha && initial === null) throw new Error("That file is gone from the book.");
    const text = change(sha ? await this.text(path) : initial);
    if (text === null) throw new Error("That passage changed on GitHub meanwhile. Reload the book and try again.");
    const r = await this.api("/contents/" + path.split("/").map(encodeURIComponent).join("/"), {
      method: "PUT", body: JSON.stringify({ message, content: encodeBase64(text), branch: this.branch, ...(sha && { sha }) }),
    });
    this.files.set(path, r.content.sha);
    this.blobs.set(r.content.sha, new TextEncoder().encode(text));
  }
}
