type SheetJs = { read: (data: ArrayBuffer, options: object) => { SheetNames: string[]; Sheets: Record<string, unknown> }; utils: { sheet_to_json: (sheet: unknown, options: object) => unknown[][]; aoa_to_sheet: (rows: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (book: unknown, sheet: unknown, name: string) => void; writeFile: (book: unknown, filename: string) => void } };
type PdfJs = { getDocument: (args: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: { str?: string }[] }> }> }> } };
declare global { interface Window { XLSX?: SheetJs; pdfjsLib?: PdfJs } }
export type ImportedRequestLine = { id: string; descricao: string; quantidade: number; unidade?: string; produtoId: string };
function loadScript(src: string, test: () => boolean) {
  return new Promise<void>((resolve, reject) => {
    if (test()) return resolve();
    const existing = document.querySelector(`script[src="${src}"]`);
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => test() ? resolve() : reject(new Error("Biblioteca de leitura não carregou.")), { once: true });
    script.addEventListener("error", () => reject(new Error("Falha ao carregar biblioteca de leitura. Verifique a conexão.")), { once: true });
    if (!existing) { script.src = src; script.async = true; document.head.appendChild(script); }
  });
}
const normalize = (v: unknown) => String(v ?? "").trim();
function rowsFromMatrix(matrix: unknown[][]): Omit<ImportedRequestLine, "id" | "produtoId">[] {
  const useful = matrix.map((row) => row.map(normalize)).filter((row) => row.some(Boolean));
  if (!useful.length) return [];
  const headerAt = useful.findIndex((row) => row.some((cell) => /descri|produto|material|item/i.test(cell)) && row.some((cell) => /quant|qtd/i.test(cell)));
  const header = headerAt >= 0 ? useful[headerAt].map((v) => v.toLocaleLowerCase("pt-BR")) : [];
  const data = headerAt >= 0 ? useful.slice(headerAt + 1) : useful;
  const descIndex = headerAt >= 0 ? Math.max(0, header.findIndex((v) => /descri|produto|material|item/.test(v))) : 0;
  const qtyIndex = headerAt >= 0 ? header.findIndex((v) => /quant|qtd/.test(v)) : 1;
  return data.flatMap((row) => {
    const descricao = row[descIndex] ?? "";
    if (!descricao || /^(total|observa|descri|produto|material)$/i.test(descricao)) return [];
    const rawQty = qtyIndex >= 0 ? row[qtyIndex] : "";
    const quantidade = Math.max(1, Number(rawQty.replace(",", ".")) || 1);
    return [{ descricao, quantidade, unidade: row[qtyIndex + 1] ?? "" }];
  });
}
export async function readRequestFile(file: File): Promise< Omit<ImportedRequestLine, "id" | "produtoId">[] > {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "xlsx" || ext === "xls" || ext === "csv") {
    await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX);
    const workbook = window.XLSX!.read(await file.arrayBuffer(), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return rowsFromMatrix(window.XLSX!.utils.sheet_to_json(sheet, { header: 1, defval: "" }));
  }
  if (ext === "pdf") {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js", () => !!window.pdfjsLib);
    const pdf = await window.pdfjsLib!.getDocument({ data: await file.arrayBuffer() }).promise;
    const lines: string[] = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      lines.push(...content.items.map((item) => item.str ?? "").filter(Boolean));
    }
    const text = lines.join("\n");
    if (!text.trim()) throw new Error("Este PDF parece ser digitalizado como imagem. Não foi possível extrair texto; use um PDF com texto selecionável ou converta via OCR antes de importar.");
    const matrix = text.split("\n").map((line) => {
      const qtyMatch = line.match(/^(.*?)(?:\\s{2,}|\\t+)(\\d+(?:[.,]\\d+)?)\\s*([a-zA-Z]{1,8})?$/);
      return qtyMatch ? [qtyMatch[1].trim(), qtyMatch[2], qtyMatch[3] ?? ""] : [line.trim()];
    });
    return rowsFromMatrix(matrix);
  }
  throw new Error("Formato não suportado. Envie Excel, CSV ou PDF.");
}
export function downloadRequestSpreadsheet(rows: ImportedRequestLine[]) {
  if (!window.XLSX) { void loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX).then(() => downloadRequestSpreadsheet(rows)); return; }
  const data = [["Descrição", "Quantidade", "Unidade", "Produto vinculado"], ...rows.map((r) => [r.descricao, r.quantidade, r.unidade ?? "", r.produtoId])];
  const book = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(book, window.XLSX.utils.aoa_to_sheet(data), "Itens importados");
  window.XLSX.utils.writeFile(book, "itens-importados.xlsx");
}
