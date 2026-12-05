type SheetJs = {
  read: (data: ArrayBuffer, options: object) => { SheetNames: string[]; Sheets: Record<string, unknown> };
  utils: { sheet_to_json: (sheet: unknown, options: object) => unknown[][]; aoa_to_sheet: (rows: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (book: unknown, sheet: unknown, name: string) => void; writeFile: (book: unknown, filename: string) => void };
};
type PdfItem = { str?: string; transform?: number[] };
type PdfPage = { getTextContent: () => Promise<{ items: PdfItem[] }>; getViewport: (args: { scale: number }) => { width: number; height: number }; render: (args: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> } };
type PdfJs = { GlobalWorkerOptions: { workerSrc: string }; getDocument: (args: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<PdfPage> }> } };
type OcrWorker = { recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>; terminate: () => Promise<void> };
type Tesseract = { createWorker: (lang: string) => Promise<OcrWorker> };
declare global { interface Window { XLSX?: SheetJs; pdfjsLib?: PdfJs; Tesseract?: Tesseract } }
export type ImportedRequestLine = { id: string; numeroItem?: string; descricao: string; quantidade: number; unidade?: string; produtoId: string };
type ParsedLine = Omit<ImportedRequestLine, "id" | "produtoId">;

function loadScript(src: string, test: () => boolean) {
  return new Promise<void>((resolve, reject) => {
    if (test()) return resolve();
    const existing = document.querySelector(`script[src="${src}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => test() ? resolve() : reject(new Error("Biblioteca de leitura não carregou.")), { once: true });
    script.addEventListener("error", () => reject(new Error("Falha ao carregar biblioteca de leitura. Verifique sua conexão.")), { once: true });
    if (!existing) { script.src = src; script.async = true; document.head.appendChild(script); }
  });
}
const normalize = (v: unknown) => String(v ?? "").trim();

function rowsFromMatrix(matrix: unknown[][]): ParsedLine[] {
  const useful = matrix.map((row) => row.map(normalize)).filter((row) => row.some(Boolean));
  if (!useful.length) return [];
  const headerAt = useful.findIndex((row) => row.some((cell) => /descri|produto|material|item/i.test(cell)) && row.some((cell) => /quant|qtd/i.test(cell)));
  const header = headerAt >= 0 ? useful[headerAt].map((v) => v.toLocaleLowerCase("pt-BR")) : [];
  const data = headerAt >= 0 ? useful.slice(headerAt + 1) : useful;
  const descriptionColumn = header.findIndex((v) => /descri|produto|material/.test(v));
  const descIndex = headerAt >= 0 ? (descriptionColumn >= 0 ? descriptionColumn : Math.max(0, header.findIndex((v) => /item/.test(v)))) : 0;
  const qtyIndex = headerAt >= 0 ? header.findIndex((v) => /quant|qtd/.test(v)) : 1;
  return data.flatMap((row) => {
    const descricao = row[descIndex] ?? "";
    if (!descricao || /^(total|observa|descri|produto|material)$/i.test(descricao)) return [];
    const rawQty = row[qtyIndex] ?? "";
    const quantidade = Math.max(1, Number(rawQty.replace(",", ".")) || 1);
    return [{ descricao, quantidade, unidade: row[qtyIndex + 1] ?? "" }];
  });
}

function rowsFromPdfText(text: string): ParsedLine[] {
  const rows: ParsedLine[] = [];
  let current: ParsedLine | null = null;
  const unitPattern = "unidades?|unid(?:ade)?s?|und|pç|pc|caixas?|cx|kg|g|m|mt|pares?|par|kits?|kit|rl|fr|l";
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const start = line.match(new RegExp("^(\\\\d{1,3})\\\\s+(\\\\d+(?:[.,]\\\\d+)?)\\\\s+(" + unitPattern + ")\\\\s+(.+)$", "i"));
    if (start) {
      if (current) rows.push(current);
      current = { numeroItem: start[1], descricao: start[4].trim(), quantidade: Math.max(1, Number(start[2].replace(",", ".")) || 1), unidade: start[3] };
    } else if (current && !/^(finalidade|contabiliza|centro financeiro|item\\s+quantidade|descri[cç][aã]o do material|\\$\\s*unit)/i.test(line)) {
      current.descricao += "\n" + line;
    }
  }
  if (current) rows.push(current);
  return rows;
}

async function extractPdfRows(pdf: Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>): Promise<ParsedLine[]> {
  const extracted: ParsedLine[] = [];
  for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
    const page = await pdf.getPage(pageNo);
    const content = await page.getTextContent();
    const groups = new Map<number, Array<{ x: number; text: string }>>();
    for (const item of content.items) {
      const value = item.str?.trim();
      if (!value) continue;
      const x = item.transform?.[4] ?? 0;
      const y = Math.round(item.transform?.[5] ?? 0);
      const group = groups.get(y) ?? [];
      group.push({ x, text: value });
      groups.set(y, group);
    }
    const lines = [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([y, parts]) => ({ y, parts: parts.sort((a, b) => a.x - b.x) }));
    const headerAnchor = lines.find((line) => {
      const nearby = lines.filter((candidate) => Math.abs(candidate.y - line.y) <= 32);
      const t = nearby.flatMap((candidate) => candidate.parts.map((p) => p.text)).join(" ").toLocaleLowerCase("pt-BR");
      return /item/.test(t) && /quant/.test(t) && /unid/.test(t) && /descri/.test(t);
    });
    if (!headerAnchor) continue;
    const headerLines = lines.filter((line) => Math.abs(line.y - headerAnchor.y) <= 32);
    const headerBottomY = Math.min(...headerLines.map((line) => line.y));
    const headerParts = headerLines.flatMap((line) => line.parts);
    const findX = (pattern: RegExp) => headerParts.find((p) => pattern.test(p.text.toLocaleLowerCase("pt-BR")) )?.x;
    const xItem = findX(/^item$/);
    const xQty = findX(/quant/);
    const xUnit = findX(/unid/);
    const xDesc = findX(/descri/);
    if ([xItem, xQty, xUnit, xDesc].some((x) => x == null)) continue;
    const b1 = (xItem! + xQty!) / 2;
    const b2 = (xQty! + xUnit!) / 2;
    const b3 = (xUnit! + xDesc!) / 2;
    let current: ParsedLine | null = null;
    for (const line of lines.filter((l) => l.y < headerBottomY)) {
      const cells = ["", "", "", ""];
      for (const part of line.parts) {
        const col = part.x < b1 ? 0 : part.x < b2 ? 1 : part.x < b3 ? 2 : 3;
        cells[col] += (cells[col] ? " " : "") + part.text;
      }
      const itemNo = cells[0].trim();
      const qtyText = cells[1].trim().replace(",", ".");
      const unitText = cells[2].trim();
      const isNewItem = /^\d{1,3}$/.test(itemNo) && /^\d+(?:\.\d+)?$/.test(qtyText) && !!unitText;
      if (isNewItem) {
        if (current) extracted.push(current);
        current = { numeroItem: itemNo, descricao: cells[3].trim(), quantidade: Math.max(1, Number(qtyText) || 1), unidade: unitText };
      } else if (current && cells[3].trim() && !/^(total|subtotal|observa[cç][aã]o)/i.test(cells[3].trim())) {
        current.descricao += (current.descricao ? "\n" : "") + cells[3].trim();
      }
    }
    if (current) extracted.push(current);
  }
  return extracted;
}

async function extractPdfWithOcr(pdf: Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>) {
  await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js", () => !!window.Tesseract);
  const worker = await window.Tesseract!.createWorker("por");
  try {
    const pages: string[] = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (!context) continue;
      await page.render({ canvasContext: context, viewport }).promise;
      const result = await worker.recognize(canvas);
      pages.push(result.data.text);
    }
    return pages.join("\n");
  } finally {
    await worker.terminate();
  }
}

export async function readRequestFile(file: File): Promise<ParsedLine[]> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "xlsx" || ext === "xls" || ext === "csv") {
    await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX);
    const workbook = window.XLSX!.read(await file.arrayBuffer(), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return rowsFromMatrix(window.XLSX!.utils.sheet_to_json(sheet, { header: 1, defval: "" }));
  }
  if (ext === "pdf") {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js", () => !!window.pdfjsLib);
    window.pdfjsLib!.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const pdf = await window.pdfjsLib!.getDocument({ data: await file.arrayBuffer() }).promise;
    let rows = await extractPdfRows(pdf);
    if (!rows.length) {
      let text = await extractPdfText(pdf);
      if (!text.trim()) {
        try { text = await extractPdfWithOcr(pdf); }
        catch { throw new Error("O PDF parece digitalizado. A leitura por OCR não conseguiu iniciar; confira sua conexão e tente novamente ou use um PDF com texto selecionável."); }
      }
      rows = rowsFromPdfText(text);
    }
    if (!rows.length) throw new Error("O PDF foi lido, mas não consegui identificar as linhas e quantidades. Confira se o documento tem uma tabela legível.");
    return rows;
  }
  throw new Error("Formato não suportado. Envie Excel, CSV ou PDF.");
}

export async function downloadRequestSpreadsheet(rows: ImportedRequestLine[]) {
  await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX);
  const data = [["Item", "Descrição completa", "Quantidade", "Unidade", "Produto vinculado"], ...rows.map((r) => [r.numeroItem ?? "", r.descricao, r.quantidade, r.unidade ?? "", r.produtoId])];
  const book = window.XLSX!.utils.book_new();
  window.XLSX!.utils.book_append_sheet(book, window.XLSX!.utils.aoa_to_sheet(data), "Itens importados");
  window.XLSX!.utils.writeFile(book, "itens-importados.xlsx");
}
