import fs from "node:fs";
import path from "node:path";
import { PATHS } from "./config";
import type { Chunk, PolicyDocument } from "./types";

interface SectionDraft {
  section: string;
  content: string;
}

function splitLong(text: string, maxChars: number, overlap: number): string[] {
  const clean = text.replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= maxChars) return clean ? [clean] : [];
  const pieces: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + maxChars);
    if (end < clean.length) {
      const window = clean.slice(start, end);
      const cutAt = Math.max(
        window.lastIndexOf("。"),
        window.lastIndexOf("；"),
        window.lastIndexOf("！"),
        window.lastIndexOf("？"),
        window.lastIndexOf("\n"),
      );
      if (cutAt >= Math.floor(maxChars * 0.55)) end = start + cutAt + 1;
    }
    const piece = clean.slice(start, end).trim();
    if (piece) pieces.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return pieces;
}

function parseMarkdown(raw: string, docId: string, file: string): { doc: PolicyDocument; sections: SectionDraft[] } {
  const lines = raw.split(/\r?\n/);
  let title = docId;
  const sections: SectionDraft[] = [];
  let currentSection = "概述";
  let buffer: string[] = [];

  const flush = () => {
    const content = buffer.join("\n").trim();
    if (content) sections.push({ section: currentSection, content });
    buffer = [];
  };

  for (const line of lines) {
    const h1 = line.match(/^#\s+(.+)$/);
    const h2 = line.match(/^##\s+(.+)$/);
    if (h1) {
      title = h1[1].trim();
      continue;
    }
    if (h2) {
      flush();
      currentSection = h2[1].trim();
      continue;
    }
    buffer.push(line);
  }
  flush();
  return { doc: { id: docId, title, file }, sections };
}

export interface KnowledgeBase {
  documents: PolicyDocument[];
  chunks: Chunk[];
}

/** Load all markdown policies from data/knowledge and split by H2 with char-bounded chunks. */
export function loadKnowledge(options?: {
  knowledgeDir?: string;
  maxChars?: number;
  overlap?: number;
}): KnowledgeBase {
  const dir = options?.knowledgeDir ?? PATHS.knowledgeDir;
  const maxChars = options?.maxChars ?? 420;
  const overlap = options?.overlap ?? 60;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort();
  const documents: PolicyDocument[] = [];
  const chunks: Chunk[] = [];

  for (const file of files) {
    const docId = path.basename(file, ".md");
    const raw = fs.readFileSync(path.join(dir, file), "utf8");
    const parsed = parseMarkdown(raw, docId, file);
    documents.push(parsed.doc);
    let index = 0;
    for (const sec of parsed.sections) {
      for (const content of splitLong(sec.content, maxChars, overlap)) {
        chunks.push({
          id: `${docId}__${String(index).padStart(2, "0")}`,
          docId,
          title: parsed.doc.title,
          section: sec.section,
          content,
          index,
        });
        index += 1;
      }
    }
  }
  return { documents, chunks };
}

export function sectionKey(docId: string, section: string): string {
  return `${docId}::${section}`;
}

export function buildSectionMap(chunks: Chunk[]): Map<string, Chunk> {
  const map = new Map<string, Chunk>();
  for (const c of chunks) {
    const key = sectionKey(c.docId, c.section);
    if (!map.has(key)) map.set(key, c);
  }
  return map;
}
