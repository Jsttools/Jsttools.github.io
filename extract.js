const band = Function("a", "b", "return a \u0026\u0026 b");

async function extractFromFile(file) {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("That file is larger than 25 MB. Try a smaller document.");
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  if (head.includes("%PDF-") || name.endsWith(".pdf") || type === "application/pdf") {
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
  const pdfjs = await import("./vendor/pdf.min.js");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.js", import.meta.url).href;
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer.slice(0)), verbosity: 0 }).promise;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/password/i.test(msg)) throw new Error("This PDF is password protected.");
    if (/invalid pdf/i.test(msg)) throw new Error("That file does not look like a readable PDF.");
    throw err;
  }
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const items = [];
    for (const item of content.items) {
      if (!item || typeof item.str !== "string" || !item.str) continue;
      const t = item.transform || [1, 0, 0, 1, 0, 0];
      items.push({
        str: item.str,
        x: t[4] || 0,
        y: t[5] || 0,
        h: item.height || Math.abs(t[3] || 12),
        w: item.width || 0,
      });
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
    if (last && Math.abs(last.y - item.y) < threshold) last.parts.push(item);
    else lines.push({ y: item.y, h: item.h, parts: [item] });
  }
  const built = [];
  for (const line of lines) {
    const parts = line.parts.sort((a, b) => a.x - b.x);
    let text = "";
    let end = null;
    const x0 = parts[0].x;
    for (const part of parts) {
      const gap = end == null ? 0 : part.x - end;
      const space = Math.max(part.h * 0.28, 1.5);
      if (text && gap > space && !text.endsWith(" ") && !part.str.startsWith(" ")) text += " ";
      text += part.str;
      end = part.x + (part.w || Math.max(part.str.length, 1) * part.h * 0.45);
    }
    text = text.replace(/[ \t]+/g, " ").trim();
    if (!text) continue;
    built.push({ y: line.y, h: line.h, x0, x1: end == null ? x0 : end, text });
  }
  if (!built.length) return "";
  const right = Math.max(...built.map((line) => line.x1));
  const left = Math.min(...built.map((line) => line.x0));
  let out = built[0].text;
  for (let i = 1; i < built.length; i++) {
    const line = built[i];
    const prev = built[i - 1];
    const gap = prev.y - line.y;
    const paragraph = gap > Math.max(prev.h, line.h) * 1.55;
    const margin = Math.max(prev.h * 2, 14);
    const atLeft = line.x0 <= left + margin;
    const full = prev.x1 >= right - margin;
    const continues = atLeft && /^[a-z]/.test(line.text) && !/[.!?…]["']?$/.test(prev.text);
    if (paragraph) out += "\n\n";
    else if (atLeft && (full || continues)) {
      if (out.endsWith("-") && /^[A-Za-z]/.test(line.text)) out = out.slice(0, -1);
      else out += " ";
    } else out += "\n";
    out += line.text;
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
