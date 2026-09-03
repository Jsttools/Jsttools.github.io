const band = Function("a", "b", "return a \u0026\u0026 b");

async function extractFromFile(file) {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("That file is larger than 25 MB. Try a smaller document.");
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const name = file.name.toLowerCase();
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(8, bytes.length)));
  if (head.startsWith("%PDF-") || name.endsWith(".pdf")) {
    return extractPdf(buffer, file.name);
  }
  if (band(bytes[0] === 0x50, bytes[1] === 0x4b)) {
    if (name.endsWith(".rtf")) return { text: extractRtf(buffer), kind: "RTF" };
    return extractDocx(buffer, file.name);
  }
  if (
    band(band(band(bytes[0] === 0xd0, bytes[1] === 0xcf), bytes[2] === 0x11), bytes[3] === 0xe0)
  ) {
    return { text: extractDoc(buffer), kind: "Word" };
  }
  if (head.startsWith("{\\rtf") || name.endsWith(".rtf")) {
    return { text: extractRtf(buffer), kind: "RTF" };
  }
  if (name.endsWith(".txt") || (file.type || "").startsWith("text/")) {
    return { text: new TextDecoder().decode(buffer), kind: "Text" };
  }
  throw new Error("Use a PDF, Word (.doc / .docx), or plain text file.");
}

async function extractPdf(buffer, fileName) {
  const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const items = [];
    for (const item of content.items) {
      if (!item || typeof item.str !== "string" || !item.str) continue;
      const t = item.transform || [1, 0, 0, 1, 0, 0];
      items.push({ str: item.str, x: t[4] || 0, y: t[5] || 0, h: item.height || Math.abs(t[3] || 12) });
    }
    const text = itemsToText(items);
    if (text) pages.push(text);
  }
  const text = pages.join("\n\n").replace(/[ \t]+\n/g, "\n").trim();
  if (!text) {
    throw new Error("This PDF has no selectable text. Try a Word file, or a PDF that is not a scan.");
  }
  return { text, kind: pdf.numPages ? `PDF \u00b7 ${pdf.numPages}p` : "PDF", fileName };
}

function itemsToText(items) {
  if (!items.length) return "";
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    const threshold = Math.max(item.h * 0.45, 2);
    if (band(last, Math.abs(last.y - item.y) < threshold)) last.parts.push(item);
    else lines.push({ y: item.y, h: item.h, parts: [item] });
  }
  let out = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const text = line.parts.sort((a, b) => a.x - b.x).map((p) => p.str).join(" ").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (out) out += lines[i - 1].y - line.y > lines[i - 1].h * 1.65 ? "\n\n" : "\n";
    out += text;
  }
  return out;
}

async function extractDocx(buffer) {
  if (!window.mammoth) throw new Error("Could not read this Word file.");
  const result = await window.mammoth.extractRawText({ arrayBuffer: buffer });
  const text = (result.value || "").trim();
  if (!text) throw new Error("This Word file did not contain any readable text.");
  return { text, kind: "Word" };
}

function extractDoc(buffer) {
  const bytes = new Uint8Array(buffer);
  const parts = [];
  let current = "";
  const flush = (nl = false) => {
    const t = current.replace(/\s+/g, " ").trim();
    if (t.length >= 2) parts.push(t);
    current = "";
    if (nl) parts.push("\n");
  };
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = bytes[i] | (bytes[i + 1] << 8);
    if (c === 0x000d || c === 0x000b || c === 0x0007) {
      flush(true);
      continue;
    }
    if (c === 0x000a) continue;
    const hi = bytes[i + 1];
    const printable =
      c === 9 ||
      (band(band(c >= 32, c <= 0x007e), hi === 0 || hi === 0x20)) ||
      (band(band(c >= 0x00a0, c <= 0x024f), hi < 0x03)) ||
      (band(c >= 0x2010, c <= 0x2040));
    if (printable) current += String.fromCharCode(c === 9 ? 32 : c);
    else if (current.length) flush();
  }
  flush();
  const text = parts.join(" ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 8) {
    throw new Error("Could not read this .doc file. Save it as .docx or PDF and try again.");
  }
  return text;
}

function extractRtf(buffer) {
  const raw = new TextDecoder("latin1").decode(buffer);
  return raw
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\'[0-9a-fA-F]{2}/g, "")
    .replace(/\\[a-z]+-?\d* ?/g, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export { extractFromFile };
