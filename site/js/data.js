// The table of contents, written by scripts/site/build.mjs.
const res = await fetch("data/book.json");
if (!res.ok) throw new Error("The contents did not load.");
export const { parts } = await res.json();
export const chapters = parts.flatMap((p) => p.chapters);
export const chapter = (id) => chapters.find((c) => c.id === id);
export const reelsList = chapters.filter((c) => c.short);
