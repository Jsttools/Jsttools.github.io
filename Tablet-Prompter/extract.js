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
  let pictured = false;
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
    else if (!pictured) {
      try {
        pictured = await pageIsPicture(page, pdfjs.OPS);
      } catch (err) {
        pictured = false;
      }
    }
  }
  const text = pages.join("\n\n").replace(/[ \t]+\n/g, "\n").trim();
  if (!text) {
    if (pictured) {
      throw new Error("This PDF is a scan. The pages are pictures, so there is no text to read.");
    }
    throw new Error("This PDF has no text to read.");
  }
  return { text, kind: pdf.numPages ? `PDF \u00b7 ${pdf.numPages}p` : "PDF", fileName };
}

async function pageIsPicture(page, OPS) {
  if (!OPS) return false;
  const codes = [
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject,
    OPS.paintImageXObjectRepeat,
  ].filter((code) => typeof code === "number");
  if (!codes.length) return false;
  const list = await page.getOperatorList();
  return list.fnArray.some((fn) => codes.includes(fn));
}

function endOf(part) {
  return part.x + (part.w || Math.max(part.str.length, 1) * part.h * 0.45);
}

function median(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

function groupLines(items) {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    const threshold = Math.max(item.h * 0.45, 2);
    if (last && Math.abs(last.y - item.y) < threshold) last.parts.push(item);
    else lines.push({ y: item.y, h: item.h, parts: [item] });
  }
  return lines;
}

function buildLine(line) {
  const parts = [...line.parts].sort((a, b) => a.x - b.x);
  if (!parts.length) return null;
  let text = "";
  let end = null;
  const x0 = parts[0].x;
  for (const part of parts) {
    const gap = end == null ? 0 : part.x - end;
    const space = Math.max((part.h || line.h) * 0.28, 1.5);
    if (text && gap > space && !text.endsWith(" ") && !part.str.startsWith(" ")) text += " ";
    text += part.str;
    end = endOf(part);
  }
  text = text.replace(/[ \t]+/g, " ").trim();
  if (!text) return null;
  return { y: line.y, h: line.h, x0, x1: end == null ? x0 : end, text, parts };
}

function joinBuilt(built) {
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

function findGutter(items) {
  if (items.length < 16) return null;
  const minX = Math.min(...items.map((item) => item.x));
  const maxX = Math.max(...items.map((item) => endOf(item)));
  const width = maxX - minX;
  if (width < 220) return null;
  const bins = 60;
  const counts = new Array(bins).fill(0);
  for (const item of items) {
    if ((item.w || 0) > width * 0.72) continue;
    const start = Math.max(0, Math.floor(((item.x - minX) / width) * bins));
    const stop = Math.min(bins - 1, Math.floor(((endOf(item) - minX) / width) * bins));
    for (let i = start; i <= stop; i++) counts[i] += 1;
  }
  const lo = Math.floor(bins * 0.32);
  const hi = Math.floor(bins * 0.68);
  let best = null;
  for (let i = lo; i < hi; i++) {
    const left = counts.slice(Math.max(0, i - 8), i);
    const right = counts.slice(i + 1, Math.min(bins, i + 9));
    if (left.length < 4 || right.length < 4) continue;
    const leftMed = median(left);
    const rightMed = median(right);
    if (leftMed < 8 || rightMed < 8) continue;
    if (counts[i] > leftMed * 0.5 || counts[i] > rightMed * 0.5) continue;
    const score = Math.min(leftMed, rightMed) - counts[i];
    if (!best || score > best.score) best = { i, score };
  }
  if (!best) return null;
  let start = best.i;
  let stop = best.i;
  const low = Math.max(counts[best.i] * 1.35, counts[best.i] + 1);
  while (start > lo && counts[start - 1] <= low) start -= 1;
  while (stop < hi - 1 && counts[stop + 1] <= low) stop += 1;
  const gutterLeft = minX + (start / bins) * width;
  const gutterRight = minX + ((stop + 1) / bins) * width;
  if (gutterRight - gutterLeft < 8) return null;
  return { left: gutterLeft, right: gutterRight };
}

function classifyLine(line, gutter) {
  const parts = [...line.parts].sort((a, b) => a.x - b.x);
  let hasLeft = false;
  let hasRight = false;
  let spans = false;
  let gutterGap = false;
  for (const part of parts) {
    const x1 = endOf(part);
    if (part.x < gutter.left && x1 > gutter.right) spans = true;
    if (x1 <= gutter.left + 3) hasLeft = true;
    if (part.x >= gutter.right - 3) hasRight = true;
  }
  for (let i = 1; i < parts.length; i++) {
    if (endOf(parts[i - 1]) <= gutter.left + 3 && parts[i].x >= gutter.right - 3) gutterGap = true;
  }
  if (gutterGap) return "split";
  if (spans || (hasLeft && hasRight)) return "full";
  if (hasRight) return "right";
  if (hasLeft) return "left";
  return "full";
}

function itemsToText(items) {
  if (!items.length) return "";
  const lines = groupLines(items);
  const built = lines.map(buildLine).filter(Boolean);
  if (!built.length) return "";
  const gutter = findGutter(items);
  if (!gutter) return joinBuilt(built);
  const blocks = [];
  let columns = null;
  for (const line of built) {
    const kind = classifyLine(line, gutter);
    if (kind === "full") {
      if (columns) {
        blocks.push(columns);
        columns = null;
      }
      blocks.push({ kind: "full", lines: [line] });
      continue;
    }
    if (!columns) columns = { kind: "cols", lines: [] };
    columns.lines.push(line);
  }
  if (columns) blocks.push(columns);
  const chunks = [];
  for (const block of blocks) {
    if (block.kind === "full") {
      chunks.push(joinBuilt(block.lines));
      continue;
    }
    const left = [];
    const right = [];
    for (const line of block.lines) {
      const kind = classifyLine(line, gutter);
      if (kind === "split") {
        const leftParts = line.parts.filter((part) => endOf(part) <= gutter.right);
        const rightParts = line.parts.filter((part) => part.x >= gutter.left);
        const leftLine = buildLine({ y: line.y, h: line.h, parts: leftParts });
        const rightLine = buildLine({ y: line.y, h: line.h, parts: rightParts });
        if (leftLine) left.push(leftLine);
        if (rightLine) right.push(rightLine);
      } else if (kind === "right") right.push(line);
      else left.push(line);
    }
    const leftText = joinBuilt(left);
    const rightText = joinBuilt(right);
    if (leftText) chunks.push(leftText);
    if (rightText) chunks.push(rightText);
  }
  return chunks.filter(Boolean).join("\n\n");
}

async function extractDocx(buffer) {
  if (!window.mammoth) throw new Error("Could not read this Word file.");
  // convertToHtml keeps soft line breaks (<w:br/>, Shift+Enter) as <br>; the
  // style map also turns manual page and column breaks into <br>.
  // extractRawText dropped all of those, which joined lines together.
  const result = await window.mammoth.convertToHtml(
    { arrayBuffer: buffer },
    { styleMap: ["br[type='page'] => br", "br[type='column'] => br"] },
  );
  const text = docxHtmlToText(result.value || "");
  if (!text) throw new Error("This Word file did not contain any readable text.");
  return { text, kind: "Word" };
}

const DOCX_BLOCKS = new Set([
  "P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "DIV", "PRE",
  "UL", "OL", "DL", "DT", "DD", "TABLE", "SECTION", "ARTICLE", "HEADER", "FOOTER",
]);

function docxHtmlToText(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines = [];
  let line = "";
  const endLine = () => {
    lines.push(line.replace(/[ \t]+/g, " ").trim());
    line = "";
  };
  const blankLine = () => {
    endLine();
    if (lines.length && lines[lines.length - 1] !== "") lines.push("");
  };
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const t = child.nodeValue.replace(/\u00a0/g, " ").replace(/\s+/g, " ");
        if (!t) continue;
        line += t;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toUpperCase();
      if (tag === "BR") {
        endLine();
      } else if (tag === "TR") {
        blankLine();
        const cells = [...child.children]
          .filter((c) => /^(TD|TH)$/i.test(c.tagName))
          .map((c) => docxInlineText(c))
          .filter(Boolean);
        line = cells.join(" ");
        blankLine();
      } else if (tag === "HR") {
        blankLine();
      } else if (DOCX_BLOCKS.has(tag)) {
        blankLine();
        walk(child);
        blankLine();
      } else {
        walk(child);
      }
    }
  };
  walk(doc.body);
  endLine();
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function docxInlineText(node) {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out += child.nodeValue;
    else if (child.nodeType === Node.ELEMENT_NODE) {
      out += child.tagName.toUpperCase() === "BR" ? " " : docxInlineText(child);
      if (/^(P|LI|DIV|TR)$/i.test(child.tagName)) out += " ";
    }
  }
  return out.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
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
  let afterBreak = false;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = bytes[i] | (bytes[i + 1] << 8);
    if (c === 0x000d || c === 0x000b || c === 0x0007) {
      flush(true);
      afterBreak = true;
      continue;
    }
    if (c === 0x000a) {
      // A lone line feed is a line break too; skip the LF of a CR+LF pair.
      if (!afterBreak) flush(true);
      afterBreak = false;
      continue;
    }
    afterBreak = false;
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
