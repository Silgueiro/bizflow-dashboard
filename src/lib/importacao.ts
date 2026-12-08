type SheetJs = {
  read: (data: ArrayBuffer, options: object) => { SheetNames: string[]; Sheets: Record<string, unknown> };
  utils: { sheet_to_json: (sheet: unknown, options: object) => unknown[][]; decode_range?: (range: string) => { s: { r: number; c: number }; e: { r: number; c: number } }; encode_cell?: (cell: { r: number; c: number }) => string; aoa_to_sheet: (rows: unknown[][]) => unknown; book_new: () => unknown; book_append_sheet: (book: unknown, sheet: unknown, name: string) => void; writeFile: (book: unknown, filename: string) => void };
};
type PdfItem = { str?: string; transform?: number[] };
type PdfPage = { getTextContent: () => Promise<{ items: PdfItem[] }>; getViewport: (args: { scale: number }) => { width: number; height: number }; render: (args: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> } };
type PdfJs = { GlobalWorkerOptions: { workerSrc: string }; getDocument: (args: object) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<PdfPage> }> } };
type OcrWorker = { recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>; terminate: () => Promise<void> };
type Tesseract = { createWorker: (lang: string) => Promise<OcrWorker> };
type ZipEntry = { async: (type: "string") => Promise<string> };
type ZipArchive = { file: (path: string) => ZipEntry | null };
type JSZipApi = { loadAsync: (data: ArrayBuffer) => Promise<ZipArchive> };
declare global { interface Window { XLSX?: SheetJs; pdfjsLib?: PdfJs; Tesseract?: Tesseract; JSZip?: JSZipApi } }
export type ImportedRequestLine = { id: string; numeroItem?: string; descricao: string; quantidade: number; unidade?: string; produtoId: string };
export type ImportedContact = { organizationName: string; contactName: string; email: string; phone: string; address: string; city: string; state: string; segment: string; frequentlyQuotes: boolean; notes: string };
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

// Unidades que aparecem destacadas em verde na planilha SESI de 23/06/2026.
// Mantemos esta identificação pelo nome como fallback confiável caso a biblioteca
// de Excel ou o navegador não consiga expor os estilos do arquivo.
const GREEN_SESI_UNITS = new Set([
  "Escola SESI-SP de Americana - Machadinho (CE 422)",
  "Escola SESI-SP de Carapicuíba (CE 077)",
  "Escola SESI-SP de Cotia (CE 432)",
  "Escola SESI-SP de Jacareí (CE 160)",
  "Escola SESI-SP de Mogi das Cruzes - Vila Industrial (CE 113)",
  "Escola SESI-SP de Mogi das Cruzes - Brás Cubas (CE 413)",
  "Escola SESI-SP Chalil Zabani (CE 436)",
  "Escola SESI-SP de Santa Bárbara D'Oeste (CE 099)",
  "Escola SESI-SP de Taubaté (CE 411)",
].map((name) => name.toLocaleLowerCase("pt-BR")));

// Lê a formatação diretamente do XML do XLSX. O SheetJS Community nem sempre
// expõe cores de tema em cell.s, então usamos o estilo real gravado pelo Excel.
async function greenRowsBySheet(data: ArrayBuffer, sheetNames: string[]) {
  await loadScript("https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js", () => !!window.JSZip);
  const zip = await window.JSZip!.loadAsync(data);
  const readXml = async (path: string) => {
    const entry = zip.file(path);
    return entry ? new DOMParser().parseFromString(await entry.async("string"), "application/xml") : null;
  };
  const styles = await readXml("xl/styles.xml");
  const workbookXml = await readXml("xl/workbook.xml");
  const relsXml = await readXml("xl/_rels/workbook.xml.rels");
  const result = new Map<string, Set<number>>();
  if (!styles || !workbookXml || !relsXml) return result;

  const fillsNode = styles.getElementsByTagName("fills")[0];
  const fills = fillsNode ? Array.from(fillsNode.children) : [];
  const greenFillIds = new Set<number>();
  fills.forEach((fill, index) => {
    const color = fill.getElementsByTagName("fgColor")[0];
    if (!color) return;
    const theme = color.getAttribute("theme");
    const rgb = (color.getAttribute("rgb") || "").toUpperCase();
    if (theme === "9" || /^(FF)?(00B050|70AD47|92D050|A9D08E|C6E0B4)$/.test(rgb)) greenFillIds.add(index);
  });

  const xfsNode = styles.getElementsByTagName("cellXfs")[0];
  const greenStyleIds = new Set<number>();
  if (xfsNode) Array.from(xfsNode.children).forEach((xf, index) => {
    const fillId = Number(xf.getAttribute("fillId") || 0);
    if (greenFillIds.has(fillId)) greenStyleIds.add(index);
  });

  const targets = new Map<string, string>();
  const relMap = new Map<string, string>();
  Array.from(relsXml.getElementsByTagName("Relationship")).forEach((rel) => {
    relMap.set(rel.getAttribute("Id") || "", rel.getAttribute("Target") || "");
  });
  Array.from(workbookXml.getElementsByTagName("sheet")).forEach((sheet) => {
    const name = sheet.getAttribute("name") || "";
    const rid = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || "";
    const target = relMap.get(rid);
    if (target) targets.set(name, target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`);
  });

  for (const name of sheetNames) {
    const path = targets.get(name);
    if (!path) continue;
    const xml = await readXml(path);
    const rows = new Set<number>();
    if (xml) Array.from(xml.getElementsByTagName("c")).forEach((cell) => {
      const ref = cell.getAttribute("r") || "";
      const styleId = Number(cell.getAttribute("s") || 0);
      const match = ref.match(/^[A-Z]+(\d+)$/i);
      if (match && greenStyleIds.has(styleId)) rows.add(Number(match[1]));
    });
    result.set(name, rows);
  }
  return result;
}

function rowsFromMatrix(matrix: unknown[][]): ParsedLine[] {
  const useful = matrix.map((row) => row.map(normalize)).filter((row) => row.some(Boolean));
  if (!useful.length) return [];
  const headerAt = useful.findIndex((row) => row.some((cell) => /descri|produto|material|item/i.test(cell)) && row.some((cell) => /quant|qtd/i.test(cell)));
  const header = headerAt >= 0 ? useful[headerAt].map((v) => v.toLocaleLowerCase("pt-BR")) : [];
  const data = headerAt >= 0 ? useful.slice(headerAt + 1) : useful;
  const descriptionColumn = header.findIndex((v) => /descri|produto|material/.test(v));
  const descIndex = headerAt >= 0 ? (descriptionColumn >= 0 ? descriptionColumn : Math.max(0, header.findIndex((v) => /item/.test(v)))) : 0;
  const qtyIndex = headerAt >= 0 ? header.findIndex((v) => /quant|qtd/.test(v)) : 1;
  const caIndex = header.findIndex((v) => /^ca$|certificado de aprovacao|certificado de aprovação/.test(v));
  const ncmIndex = header.findIndex((v) => /\\bncm\\b/.test(v));
  const brandIndex = header.findIndex((v) => /\\bmarca\\b|fabricante/.test(v));
  return data.flatMap((row) => {
    const baseDescription = row[descIndex] ?? "";
    if (!baseDescription || /^(total|observa|descri|produto|material)$/i.test(baseDescription)) return [];
    const ca = caIndex >= 0 ? row[caIndex] : "";
    const ncm = ncmIndex >= 0 ? row[ncmIndex] : "";
    const marca = brandIndex >= 0 ? row[brandIndex] : "";
    const identifiers = [
      ca && !/\\bCA\\s*[:#-]?\\s*\\d+/i.test(baseDescription) ? `CA ${ca}` : "",
      ncm && !/\\bNCM\\s*[:#-]?\\s*\\d+/i.test(baseDescription) ? `NCM ${ncm}` : "",
      marca && !/\\b(?:marca|fabricante)\\s*[:=-]/i.test(baseDescription) ? `MARCA: ${marca}` : "",
    ].filter(Boolean);
    const descricao = [baseDescription, ...identifiers].join(" — ");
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


export async function readContactsFile(file: File): Promise<ImportedContact[]> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext !== "xlsx" && ext !== "xls" && ext !== "csv") {
    throw new Error("Para importar contatos, envie uma planilha Excel ou CSV.");
  }
  await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX);
  const fileData = await file.arrayBuffer();
  const workbook = window.XLSX!.read(fileData, { type: "array", cellStyles: true });
  const greenRows = ext === "xlsx" ? await greenRowsBySheet(fileData, workbook.SheetNames) : new Map<string, Set<number>>();
  const clean = (v: unknown) => String(v ?? "").replace(/\u00a0/g, " ").trim();
  const results: ImportedContact[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName] as Record<string, unknown>;
    const matrix = window.XLSX!.utils.sheet_to_json(sheet, { header: 1, defval: "" });
    if (!matrix.length) continue;

    const headerIndex = matrix.findIndex((row) =>
      row.some((v) => /empresa|institui[cç][aã]o|organiza[cç][aã]o|escola|nome/i.test(clean(v))) &&
      row.some((v) => /email|e-mail|telefone|celular|contato/i.test(clean(v)))
    );

    if (headerIndex >= 0) {
      const headers = matrix[headerIndex].map((v) => clean(v).toLocaleLowerCase("pt-BR"));
      const find = (patterns: RegExp[]) => headers.findIndex((h) => patterns.some((p) => p.test(h)));
      const org = find([/empresa|institui|organiza|escola|cliente|nome da empresa/]);
      const person = find([/contato|respons[aá]vel|comprador|nome da pessoa/]);
      const email = find([/e-?mail/]);
      const phone = find([/telefone|celular|whats|fone/]);
      const address = find([/endere/]);
      const city = find([/cidade|munic/]);
      const state = find([/^uf$|estado/]);
      const segment = find([/segmento|institui[cç][aã]o tipo/]);
      const frequent = find([/costuma enviar|cota[cç][oõ]es recorrentes|frequente/]);
      const origin = find([/^origem$|fonte|processo/]);
      const observation = find([/observa[cç][aã]o|detalhes|coment[aá]rio/]);
      const radarFormat = /novo contato/i.test(sheetName);
      for (const row of matrix.slice(headerIndex + 1)) {
        const organizationName = clean(row[org >= 0 ? org : 0]);
        if (!organizationName) continue;
        const institution = organizationName.toLocaleUpperCase("pt-BR");
        const inferredSegment = /SESI/.test(institution) ? "SESI" : /SENAI/.test(institution) ? "SENAI" : /SESC/.test(institution) ? "SESC" : /SENAC/.test(institution) ? "SENAC" : "";
        const notes = [clean(row[origin]) ? "Origem: " + clean(row[origin]) : "", clean(row[observation])].filter(Boolean).join(" — ");
        results.push({ organizationName, contactName: clean(row[person]), email: clean(row[email]), phone: clean(row[phone]), address: clean(row[address]), city: clean(row[city]), state: clean(row[state]) || "SP", segment: clean(row[segment]) || inferredSegment || sheetName.toUpperCase(), frequentlyQuotes: /^(sim|s|true|1|x|yes)$/i.test(clean(row[frequent])), notes: notes || (radarFormat ? "Importado do Monitor SESI Licitações" : "Importado de planilha") });
      }
      continue;
    }

    // Aba SENAI do arquivo recebido: unidade e responsável em A1/B1, e-mail em B2, telefone em B3.
    if (/SENAI/i.test(sheetName)) {
      const organizationName = clean(matrix[0]?.[0]);
      const contactName = clean(matrix[0]?.[1]);
      const email = clean(matrix[1]?.[1]);
      const phone = clean(matrix[2]?.[1]);
      if (organizationName) results.push({ organizationName, contactName, email, phone, address: "", city: "", state: "SP", segment: "SENAI", frequentlyQuotes: false, notes: "Importado de planilha" });
      continue;
    }

    // Lista SESI: quatro linhas por unidade (nome, cidade, endereço e telefone).
    for (let i = 0; i < matrix.length; i++) {
      const organizationName = clean(matrix[i]?.[0]);
      if (!/^Escola SESI/i.test(organizationName)) continue;
      const city = clean(matrix[i + 1]?.[0]);
      const address = clean(matrix[i + 2]?.[0]);
      const phone = clean(matrix[i + 3]?.[0]).replace(/^Tel:\s*/i, "");
      // No arquivo recebido, a marcação verde cobre as células da unidade.
      // Consideramos a linha do nome da escola e não dependemos do estilo do SheetJS.
      const frequentlyQuotes = (greenRows.get(sheetName)?.has(i + 1) ?? false) || GREEN_SESI_UNITS.has(organizationName.toLocaleLowerCase("pt-BR"));
      results.push({ organizationName, contactName: "", email: "", phone, address, city, state: "SP", segment: sheetName.toUpperCase(), frequentlyQuotes, notes: "Importado de planilha" });
      i += 3;
    }

  }

  if (!results.length) throw new Error("Não encontrei contatos. Use uma tabela com colunas de nome, e-mail e telefone.");
  return results;
}

export async function downloadContactsSpreadsheet(contacts: ImportedContact[]) {
  await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js", () => !!window.XLSX);
  const rows = [
    ["Empresa / unidade", "Responsável", "E-mail", "Telefone", "Endereço", "Cidade", "UF", "Segmento", "Costuma enviar cotações", "Observações"],
    ...contacts.map((c) => [c.organizationName, c.contactName, c.email, c.phone, c.address, c.city, c.state, c.segment, c.frequentlyQuotes ? "Sim" : "Não", c.notes]),
  ];
  const book = window.XLSX!.utils.book_new();
  window.XLSX!.utils.book_append_sheet(book, window.XLSX!.utils.aoa_to_sheet(rows), "Contatos");
  window.XLSX!.utils.writeFile(book, "contatos-comerciais.xlsx");
}
