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
export type ImportedRequestLine = { id: string; descricao: string; quantidade: number; unidade?: string; produtoId: string };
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
  const matrix = text.split(/\r?\n/).map((line) => {
    const cleaned = line.replace(/\s+/g, " ").trim();
    const match = cleaned.match(/^(?:\d{1,3}[.)-]?\s+)?(.+?)\s+(\d+(?:[.,]\d+)?)\s*(UN|UND|UNID|PÇ|PC|CX|KG|G|M|MT|PAR|KIT|RL|FR|L)?$/i);
    return match ? [match[1].trim(), match[2], match[3] ?? ""] : [cleaned];
  });
  return rowsFromMatrix(matrix);
}

async function extractPdfText(pdf: Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>) {
  const allLines: string[] = [];
  for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
    const page = await pdf.getPage(pageNo);
    const content = await page.getTextContent();
    const groups = new Map<number, string[]>();
    for (const item of content.items) {
      const value = item.str?.trim();
      if (!value) continue;
      const y = Math.round(item.transform?.[5] ?? 0);
      const group = groups.get(y) ?? [];
      group.push(value);
      groups.set(y, group);
    }
    const pageLines = [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([, parts]) => parts.join(" "));
    allLines.push(...pageLines);
  }
  return allLines.join("\n");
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
    let text = await extractPdfText(pdf);
    if (!text.trim()) {
      try { text = await extractPdfWithOcr(pdf); }
      catch { throw new Error("O PDF parece digitalizado. A leitura por OCR não conseguiu iniciar; confira sua conexão e tente novamente ou use um PDF com texto selecionável."); }
    }
    const rows = rowsFromPdfText(text);
    if (!rows.length) throw new Error("O PDF foi lido, mas não consegui identificar as linhas e quantidades. Confira se o documento tem uma tabela legível.");
    return rows;
  }
  throw new Error("Formato não suportado. Envie Excel, CSV ou PDF.");
}

export async function downloadRequestSpreadsheet(rows: ImportedRequestLine[]) {
  await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX);
  const data = [["Descrição", "Quantidade", "Unidade", "Produto vinculado"], ...rows.map((r) => [r.descricao, r.quantidade, r.unidade ?? "", r.produtoId])];
  const book = window.XLSX!.utils.book_new();
  window.XLSX!.utils.book_append_sheet(book, window.XLSX!.utils.aoa_to_sheet(data), "Itens importados");
  window.XLSX!.utils.writeFile(book, "itens-importados.xlsx");
}
