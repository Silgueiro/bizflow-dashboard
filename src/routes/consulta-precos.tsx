import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink, FileUp, Globe, Loader2, PackageSearch, Search, ShoppingBag } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { readRequestFile, type ImportedRequestLine } from "@/lib/importacao";
import { brl, useStore } from "@/lib/store";

export const Route = createFileRoute("/consulta-precos")({
  head: () => ({
    meta: [
      { title: "Consulta de Preços — OrçaFácil" },
      { name: "description", content: "Pesquise preços de produtos no Mercado Livre e complemente a pesquisa em lojas e buscadores." },
    ],
  }),
  component: ConsultaPrecosPage,
});

type MercadoLivreItem = {
  id: string;
  title: string;
  price: number;
  currency_id?: string;
  permalink: string;
  thumbnail?: string;
  condition?: string;
  available_quantity?: number;
  shipping?: { free_shipping?: boolean };
  seller?: { nickname?: string };
  attributes?: { id?: string; name?: string; value_name?: string }[];
};

type SearchState = { loading: boolean; results: MercadoLivreItem[]; error?: string };
type RequestProduct = ImportedRequestLine & { search?: SearchState };

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim();

const webSearches = (query: string) => {
  const q = encodeURIComponent(query);
  return [
    { name: "Google Shopping", url: `https://www.google.com/search?tbm=shop&q=${q}` },
    { name: "Shopee", url: `https://shopee.com.br/search?keyword=${q}` },
    { name: "Joli", url: `https://www.google.com/search?q=site%3Ajoli.com.br+${q}` },
    { name: "Construja", url: `https://www.google.com/search?q=Construja+${q}` },
    { name: "Amazon", url: `https://www.amazon.com.br/s?k=${q}` },
    { name: "Magalu", url: `https://www.magazineluiza.com.br/busca/${q}/` },
  ];
};

type ProductIdentifiers = { ca: string; ncm: string; brand: string };

function extractIdentifiers(value: string, caField = "", ncmField = ""): ProductIdentifiers {
  const ca = String(caField || value.match(/\\b(?:c\\.?a\\.?)\\s*[:#-]?\\s*(\\d{3,})\\b/i)?.[1] || "").replace(/\\D/g, "");
  const ncm = String(ncmField || value.match(/\\bncm\\s*[:#-]?\\s*([\\d.\\s-]{8,})/i)?.[1] || "").replace(/\\D/g, "").slice(0, 8);
  const brandMatch = value.match(/\\b(?:marca|fabricante)\\s*[:#-]\\s*([^,;|\\n]+)/i);
  const brand = normalize(brandMatch?.[1] || "");
  return { ca, ncm, brand };
}

function compareIdentifiers(expected: ProductIdentifiers, candidateText: string, candidateCa = "", candidateNcm = "") {
  const actual = extractIdentifiers(candidateText, candidateCa, candidateNcm);
  const checks: string[] = [];
  if (expected.ca) {
    if (actual.ca !== expected.ca) return { compatible: false, status: "CA divergente ou não identificado", checks };
    checks.push("CA confirmado");
  }
  if (expected.ncm) {
    if (actual.ncm !== expected.ncm) return { compatible: false, status: "NCM divergente ou não identificado", checks };
    checks.push("NCM confirmado");
  }
  if (expected.brand) {
    if (!actual.brand || actual.brand !== expected.brand) return { compatible: false, status: "Marca divergente ou não identificada", checks };
    checks.push("Marca confirmada");
  }
  return { compatible: true, status: checks.length ? checks.join(" · ") : "Identificadores não informados — conferir", checks };
}

function matchLabel(query: string, title: string, attributes: { name?: string; value_name?: string }[] = []) {
  const attributeText = attributes.map((attribute) => `${attribute.name ?? ""}: ${attribute.value_name ?? ""}`).join(" ");
  const identifiers = extractIdentifiers(query);
  const compatibility = compareIdentifiers(identifiers, `${title} ${attributeText}`);
  if (!compatibility.compatible) return { label: compatibility.status, tone: "text-destructive bg-destructive/10" };
  const a = normalize(query);
  const b = normalize(title);
  if ((a === b || b.includes(a)) && compatibility.checks.length) return { label: `Identificadores conferidos · ${compatibility.checks.join(" · ")}`, tone: "text-emerald-700 bg-emerald-500/10" };
  const tokens = a.split(" ").filter((word) => word.length > 2 && !/^\\d+$/.test(word));
  const matched = tokens.filter((word) => b.includes(word)).length;
  const ratio = tokens.length ? matched / tokens.length : 0;
  if (ratio >= 0.75 && compatibility.checks.length) return { label: `Possível compatibilidade · ${compatibility.checks.join(" · ")}`, tone: "text-amber-700 bg-amber-500/10" };
  return { label: "Revisar marca e especificações", tone: "text-muted-foreground bg-muted" };
}

function findCatalogMatch(description: string, catalog: ReturnType<typeof useStore>["itens"]) {
  const expected = extractIdentifiers(description);
  const tokens = new Set(normalize(description).split(" ").filter((word) => word.length >= 3 && !/^\\d+$/.test(word)));
  if (!tokens.size) return "";
  const ranked = catalog.map((item) => {
    // Ordem obrigatória: CA, depois NCM, depois marca. Qualquer divergência bloqueia o vínculo automático.
    const identifiers = compareIdentifiers(expected, `${item.nome} ${item.descricao}`, item.ca, item.ncm);
    if (!identifiers.compatible) return { id: item.id, score: -1 };
    const text = normalize([item.nome, item.descricao].filter(Boolean).join(" "));
    const itemTokens = new Set(text.split(" ").filter((word) => word.length >= 3 && !/^\\d+$/.test(word)));
    const overlap = [...tokens].filter((word) => itemTokens.has(word)).length;
    const exact = normalize(item.nome) === normalize(description);
    return { id: item.id, score: exact ? 1000 : overlap / tokens.size };
  }).filter((entry) => entry.score >= 0).sort((a, b) => b.score - a.score);
  if (!ranked.length || (ranked.length > 1 && ranked[0].score === ranked[1].score)) return "";
  return ranked[0].score >= 0.8 ? ranked[0].id : "";
}

function ConsultaPrecosPage() {
  const { itens } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [manual, setManual] = useState("");
  const [products, setProducts] = useState<RequestProduct[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [importing, setImporting] = useState(false);
  const [catalogId, setCatalogId] = useState("");

  const selected = products.find((item) => item.id === selectedId) ?? products[0];
  const queries = useMemo(() => selected ? webSearches(selected.descricao) : [], [selected?.id, selected?.descricao]);

  const addCatalogProduct = () => {
    const item = itens.find((entry) => entry.id === catalogId);
    if (!item) {
      toast.error("Selecione um produto do catálogo.");
      return;
    }
    const product: RequestProduct = {
      id: crypto.randomUUID(),
      descricao: [item.nome, item.descricao, item.ncm ? `NCM ${item.ncm}` : "", item.ca ? `CA ${item.ca}` : ""].filter(Boolean).join(" — "),
      quantidade: 1,
      unidade: "un.",
      produtoId: item.id,
    };
    setProducts((current) => [...current, product]);
    setSelectedId(product.id);
    setCatalogId("");
    toast.success("Produto do catálogo adicionado à consulta.");
  };

  const addManualProducts = () => {
    const rows = manual.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (!rows.length) {
      toast.error("Digite ao menos um produto, um por linha.");
      return;
    }
    const added = rows.map((descricao, index) => ({
      id: crypto.randomUUID(),
      descricao,
      quantidade: 1,
      produtoId: findCatalogMatch(descricao, itens),
      numeroItem: String(products.length + index + 1),
    }));
    setProducts((current) => [...current, ...added]);
    setSelectedId(added[0].id);
    setManual("");
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    setImporting(true);
    try {
      const rows = await readRequestFile(file);
      const added = rows.map((row) => ({ ...row, id: crypto.randomUUID(), produtoId: findCatalogMatch(row.descricao, itens) }));
      setProducts((current) => [...current, ...added]);
      setSelectedId(added[0]?.id ?? "");
      toast.success(`${added.length} produto(s) importado(s) para consulta.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ler o arquivo.");
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const searchMercadoLivre = async (product: RequestProduct) => {
    setSelectedId(product.id);
    setProducts((current) => current.map((item) => item.id === product.id ? { ...item, search: { loading: true, results: [] } } : item));
    try {
      const url = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(product.descricao)}&limit=12`;
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`Mercado Livre respondeu com status ${response.status}.`);
      const data = await response.json() as { results?: MercadoLivreItem[] };
      const results = (data.results ?? []).filter((item) => item.permalink && Number.isFinite(Number(item.price))).sort((a, b) => Number(a.price) - Number(b.price));
      setProducts((current) => current.map((item) => item.id === product.id ? { ...item, search: { loading: false, results } } : item));
      if (!results.length) toast.info("Nenhum resultado retornado. Use a pesquisa complementar nas lojas.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha ao consultar o Mercado Livre.";
      setProducts((current) => current.map((item) => item.id === product.id ? { ...item, search: { loading: false, results: [], error: message } } : item));
      toast.error(message);
    }
  };

  const searchAllProducts = async () => {
    if (!products.length) return;
    toast.info(`Iniciando pesquisa de ${products.length} produto(s) no Mercado Livre.`);
    // Limita a concorrência para evitar bloqueio/rate limit da API pública.
    for (let index = 0; index < products.length; index += 3) {
      await Promise.all(products.slice(index, index + 3).map((product) => searchMercadoLivre(product)));
    }
    toast.success("Pesquisa em lote concluída. Revise as especificações antes de comparar os preços.");
  };

  const removeProduct = (id: string) => {
    setProducts((current) => current.filter((item) => item.id !== id));
    if (selectedId === id) setSelectedId(products.find((item) => item.id !== id)?.id ?? "");
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><PackageSearch className="size-5" /></div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Consulta de Preços</h1>
            <p className="text-sm text-muted-foreground">Compare ofertas e encontre o link direto do produto.</p>
          </div>
        </div>
      </header>

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Adicionar produtos para pesquisar</h2>
              <p className="text-sm text-muted-foreground">Importe uma planilha/PDF ou digite um produto por linha.</p>
            </div>
            <Button type="button" variant="outline" disabled={importing} onClick={() => fileRef.current?.click()}>
              {importing ? <Loader2 className="mr-2 size-4 animate-spin" /> : <FileUp className="mr-2 size-4" />}
              {importing ? "Lendo arquivo..." : "Importar Excel / CSV / PDF"}
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv,.pdf" className="hidden" onChange={(event) => void importFile(event.target.files?.[0])} />
          </div>
          {itens.length > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1 space-y-2">
                <Label htmlFor="produto-catalogo">Adicionar do catálogo existente</Label>
                <select id="produto-catalogo" value={catalogId} onChange={(event) => setCatalogId(event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Selecione um produto cadastrado...</option>
                  {itens.map((item) => <option key={item.id} value={item.id}>{item.nome}{item.ca ? ` · CA ${item.ca}` : ""}</option>)}
                </select>
              </div>
              <Button type="button" variant="outline" onClick={addCatalogProduct}>Adicionar do catálogo</Button>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="produtos-consulta">Lista de produtos</Label>
            <Textarea id="produtos-consulta" value={manual} onChange={(event) => setManual(event.target.value)} rows={3} placeholder={"Ex.: Luva de segurança nitrílica CA 12345 tamanho G\nCadeira giratória presidente com apoio lombar"} />
          </div>
          <div className="flex justify-end">
            <Button onClick={addManualProducts}><Search className="mr-2 size-4" />Adicionar à consulta</Button>
          </div>
        </CardContent>
      </Card>

      {products.length > 0 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,2fr)]">
          <Card className="h-fit">
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Produtos ({products.length})</h2><div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => void searchAllProducts()} disabled={products.some((p) => p.search?.loading)}>Pesquisar todos</Button><Button size="sm" variant="ghost" onClick={() => { setProducts([]); setSelectedId(""); }}>Limpar lista</Button></div></div>
              <div className="max-h-[620px] space-y-2 overflow-y-auto">
                {products.map((product) => (
                  <button key={product.id} type="button" onClick={() => setSelectedId(product.id)} className={`w-full rounded-lg border p-3 text-left transition-colors ${selected?.id === product.id ? "border-primary bg-primary/5" : "border-border hover:bg-accent"}`}>
                    <p className="line-clamp-3 text-sm font-medium">{product.descricao}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{product.quantidade} {product.unidade || "un."}</p>
                    {product.produtoId && <p className="mt-1 text-xs text-emerald-700">Vinculado ao catálogo: {itens.find((item) => item.id === product.produtoId)?.nome ?? "Produto cadastrado"}</p>}
                    {!product.produtoId && <p className="mt-1 text-xs text-amber-700">Sem vínculo no catálogo — conferir</p>}
                    {product.search && <p className="mt-1 text-xs text-muted-foreground">{product.search.loading ? "Pesquisando..." : `${product.search.results.length} oferta(s) encontradas`}</p>}
                    <span className="mt-2 inline-block text-xs text-destructive" onClick={(event) => { event.stopPropagation(); removeProduct(product.id); }}>Remover</span>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {selected && (
            <div className="space-y-4">
              <Card>
                <CardContent className="space-y-3 p-5">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Produto selecionado</p>
                    <h2 className="mt-1 font-semibold">{selected.descricao}</h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => void searchMercadoLivre(selected)} disabled={!!selected.search?.loading}>
                      {selected.search?.loading ? <Loader2 className="mr-2 size-4 animate-spin" /> : <ShoppingBag className="mr-2 size-4" />}
                      Buscar no Mercado Livre
                    </Button>
                    <Button variant="outline" onClick={() => window.open(queries[0]?.url ?? "https://www.google.com/shopping", "_blank", "noopener,noreferrer")}>
                      <Globe className="mr-2 size-4" />Abrir pesquisa complementar
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">A pesquisa em lote consulta a API pública do Mercado Livre para todos os itens. A correspondência com o catálogo é apenas uma sugestão automática por texto e só é vinculada quando a similaridade é alta e não há empate. A busca automática gratuita desta primeira etapa consulta a API pública do Mercado Livre. A pesquisa complementar abre buscas direcionadas em outras lojas e no Google Shopping; esses sites não fornecem, em geral, uma API pública gratuita e irrestrita para capturar preços automaticamente. Nenhuma oferta é certificada como produto exato: confira marca, modelo, medidas, embalagem e CA antes de usar o preço.</p>
                </CardContent>
              </Card>

              {selected.search?.error && <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{selected.search.error}</p>}

              {selected.search && !selected.search.loading && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between"><h3 className="font-semibold">Ofertas do Mercado Livre</h3><span className="text-xs text-muted-foreground">{selected.search.results.length} resultado(s) · menor preço primeiro</span></div>
                  {selected.search.results.length ? selected.search.results.map((offer) => {
                    const match = matchLabel(selected.descricao, offer.title, offer.attributes);
                    return (
                      <Card key={offer.id}>
                        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row">
                          {offer.thumbnail && <img src={offer.thumbnail.replace(/^http:/, "https:")} alt="" className="size-24 shrink-0 rounded-md bg-muted object-contain" />}
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-medium">{offer.title}</p>
                            <span className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${match.tone}`}>{match.label}</span>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              {offer.seller?.nickname && <span>Vendedor: {offer.seller.nickname}</span>}
                              {offer.available_quantity != null && <span>Estoque aproximado: {offer.available_quantity}</span>}
                              {offer.shipping?.free_shipping && <span>Frete grátis anunciado</span>}
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                            <div className="text-right"><p className="text-lg font-bold">{brl(Number(offer.price))}</p><p className="text-[11px] text-muted-foreground">frete não incluído</p></div>
                            <a href={offer.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center text-sm font-medium text-primary hover:underline">Ver produto <ExternalLink className="ml-1 size-3.5" /></a>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  }) : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhuma oferta retornada para esta descrição.</p>}
                </div>
              )}

              <Card>
                <CardContent className="space-y-3 p-4">
                  <div><h3 className="font-semibold">Pesquisa complementar na internet</h3><p className="text-xs text-muted-foreground">Atalhos para comparar o mesmo termo em outros canais.</p></div>
                  <div className="flex flex-wrap gap-2">
                    {queries.map((entry) => <a key={entry.name} href={entry.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent">{entry.name}<ExternalLink className="size-3.5" /></a>)}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-10 text-center">
          <PackageSearch className="mx-auto size-9 text-muted-foreground" />
          <p className="mt-3 font-medium">Sua lista de consulta está vazia</p>
          <p className="mt-1 text-sm text-muted-foreground">Importe os itens de uma cotação ou adicione os produtos que deseja pesquisar.</p>
        </div>
      )}

      {itens.length > 0 && <p className="text-xs text-muted-foreground">Seu catálogo já possui {itens.length} produto(s). Nesta etapa, a consulta não altera nem atualiza os preços cadastrados e não modifica orçamentos existentes.</p>}
    </div>
  );
}
