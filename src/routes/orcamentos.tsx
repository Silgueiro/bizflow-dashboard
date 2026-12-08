import { useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FileText, Plus, Trash2, Eye, Pencil, X, Percent, DollarSign, FileUp, Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/empty-state";
import { ProdutoImagem } from "@/components/produto-imagem";
import { SearchSelect } from "@/components/search-select";
import { readRequestFile, downloadRequestSpreadsheet, type ImportedRequestLine } from "@/lib/importacao";
import {
  brl,
  formatDate,
  orcamentoTotal,
  useStore,
  type Item,
  type Orcamento,
  type OrcamentoItem,
  type StatusOrcamento,
} from "@/lib/store";

export const Route = createFileRoute("/orcamentos")({
  head: () => ({
    meta: [
      { title: "Orçamentos — OrçaFácil" },
      {
        name: "description",
        content:
          "Monte orçamentos com clientes e produtos cadastrados, acompanhe status e gere o documento para impressão ou PDF.",
      },
      { property: "og:title", content: "Orçamentos — OrçaFácil" },
      {
        property: "og:description",
        content: "Construtor de orçamentos com cálculo automático e exportação em PDF.",
      },
    ],
  }),
  component: OrcamentosPage,
});

const hoje = () => new Date().toISOString().slice(0, 10);
const emDias = (dias: number) =>
  new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

const normalizeWords = (value: string) =>
  value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) ?? [];
const STOP_WORDS = new Set(["com","sem","para","por","dos","das","de","da","do","e","ou","em","no","na","nos","nas","un","und","unid","unidade","unidades","material","produto","item"]);
function findCatalogMatch(description: string, catalog: Item[]) {
  const tokens = new Set(normalizeWords(description).filter((word) => word.length >= 3 && !STOP_WORDS.has(word)));
  if (!tokens.size) return "";
  const ranked = catalog.map((item) => {
    const itemTokens = new Set(normalizeWords([item.nome, item.descricao, item.ca, item.ncm].join(" ")).filter((word) => word.length >= 3 && !STOP_WORDS.has(word)));
    const overlap = [...tokens].filter((word) => itemTokens.has(word)).length;
    const exact = normalizeWords(item.nome).join(" ") === normalizeWords(description).join(" ");
    return { id: item.id, score: exact ? 1000 : overlap };
  }).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  if (!ranked.length) return "";
  // Empates ficam para revisão manual, evitando associar o produto errado.
  return ranked.length === 1 || ranked[0].score > ranked[1].score ? ranked[0].id : "";
}

const statusVariant = (s: StatusOrcamento) =>
  s === "Aprovado" ? "default" : s === "Recusado" ? "destructive" : "secondary";

function OrcamentosPage() {
  const { clientes, itens, orcamentos, saveOrcamento, removeOrcamento, setStatus } = useStore();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [clienteId, setClienteId] = useState("");
  const [data, setData] = useState(hoje());
  const [validade, setValidade] = useState(emDias(15));
  const [linhas, setLinhas] = useState<OrcamentoItem[]>([]);
  const [observacoes, setObservacoes] = useState("");
  const [desconto, setDesconto] = useState(0);
  const [impostos, setImpostos] = useState(0);
  const [toDelete, setToDelete] = useState<Orcamento | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [importRows, setImportRows] = useState<ImportedRequestLine[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const subtotal = useMemo(
    () =>
      linhas.reduce((s, l) => {
        const item = itens.find((i) => i.id === l.itemId);
        return s + (item ? (l.precoUnitario ?? item.preco) * l.quantidade : 0);
      }, 0),
    [linhas, itens],
  );

  const valorDesconto = useMemo(
    () => subtotal * (desconto / 100),
    [subtotal, desconto],
  );
  const baseImpostos = subtotal - valorDesconto;
  const valorImpostos = useMemo(
    () => baseImpostos * (impostos / 100),
    [baseImpostos, impostos],
  );
  const total = baseImpostos + valorImpostos;

  const abrirNovo = () => {
    if (clientes.length === 0) {
      toast.error("Cadastre um cliente antes de criar um orçamento.");
      return;
    }
    setEditingId(null);
    setClienteId("");
    setData(hoje());
    setValidade(emDias(15));
    setLinhas([]);
    setObservacoes("");
    setDesconto(0);
    setImpostos(0);
    setImportRows([]);
    setOpen(true);
  };

  const abrirEdicao = (o: Orcamento) => {
    setEditingId(o.id);
    setClienteId(o.clienteId);
    setData(o.data);
    setValidade(o.validade);
    setLinhas(o.itens);
    setObservacoes(o.observacoes);
    setDesconto(0);
    setImpostos(0);
    setOpen(true);
  };

  const addLinha = (itemId: string) => {
    if (linhas.some((l) => l.itemId === itemId)) {
      toast.info("Este item já está no orçamento.");
      return;
    }
    setLinhas([...linhas, { itemId, quantidade: 1, precoUnitario: itens.find((i) => i.id === itemId)?.preco ?? 0 }]);
  };

  const setQtd = (itemId: string, qtd: number) =>
    setLinhas(
      linhas.map((l) => (l.itemId === itemId ? { ...l, quantidade: Math.max(1, qtd || 1) } : l)),
    );

  const processarArquivo = async (file?: File) => {
    if (!file) return;
    setImportLoading(true);
    try {
      const rows = await readRequestFile(file);
      if (!rows.length) {
        toast.error("Não encontrei itens no arquivo. Confira se há uma tabela ou texto selecionável no PDF.");
        return;
      }
      setImportRows(rows.map((row, index) => ({
        ...row,
        id: `import-${index}`,
        produtoId: findCatalogMatch(row.descricao, itens),
      })));
      setImportOpen(true);
      toast.success(`${rows.length} linha(s) extraída(s). Revise antes de adicionar.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível ler o arquivo.");
    } finally {
      setImportLoading(false);
    }
  };

  const adicionarImportados = () => {
    const linked = importRows.filter((row) => row.produtoId);
    if (!linked.length) {
      toast.error("Vincule pelo menos um item do arquivo a um produto do catálogo.");
      return;
    }
    setLinhas((current) => {
      const next = [...current];
      for (const row of linked) {
        const existing = next.find((line) => line.itemId === row.produtoId);
        if (existing) existing.quantidade += row.quantidade;
        else next.push({ itemId: row.produtoId, quantidade: row.quantidade, precoUnitario: itens.find((item) => item.id === row.produtoId)?.preco ?? 0 });
      }
      return next;
    });
    setImportOpen(false);
    toast.success(`${linked.length} item(ns) vinculado(s) ao orçamento. ${importRows.length - linked.length} sem vínculo ficaram de fora.`);
  };

  const salvar = async () => {
    if (!clienteId) {
      toast.error("Selecione o cliente.");
      return;
    }
    if (linhas.length === 0) {
      toast.error("Adicione ao menos um item ao orçamento.");
      return;
    }
    try {
      const id = await saveOrcamento({
        clienteId,
        data,
        validade,
        itens: linhas,
        observacoes,
        status: orcamentos.find((o) => o.id === editingId)?.status ?? "Pendente",
        id: editingId ?? undefined,
      });
      toast.success(editingId ? "Orçamento atualizado." : "Orçamento criado com sucesso.");
      setOpen(false);
      if (!editingId) navigate({ to: "/orcamento/$id", params: { id } });
    } catch {
      toast.error("Erro ao salvar orçamento. Verifique a conexão.");
    }
  };

  const confirmarExclusao = async () => {
    if (!toDelete) return;
    try {
      await removeOrcamento(toDelete.id);
      toast.success("Orçamento excluído.");
    } catch {
      toast.error("Erro ao excluir orçamento.");
    }
    setToDelete(null);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 sm:flex sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">Orçamentos</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {orcamentos.length} orçamento(s) registrado(s).
          </p>
        </div>
        <Button onClick={abrirNovo} className="shrink-0">
          <Plus className="size-4" /> Criar Novo Orçamento
        </Button>
      </header>

      {orcamentos.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Nenhum orçamento criado"
          description="Monte propostas selecionando clientes e produtos já cadastrados."
          action={
            <Button onClick={abrirNovo}>
              <Plus className="size-4" /> Criar Novo Orçamento
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {[...orcamentos]
            .sort((a, b) => b.numero - a.numero)
            .map((o) => {
              const cliente = clientes.find((c) => c.id === o.clienteId);
              return (
                <Card key={o.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-semibold">Orçamento #{o.numero}</h2>
                        <Badge variant={statusVariant(o.status)}>{o.status}</Badge>
                      </div>
                      <p className="mt-1 truncate text-sm text-muted-foreground">
                        {cliente?.nome ?? "Cliente removido"} · {formatDate(o.data)} · válido até{" "}
                        {formatDate(o.validade)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold">
                        {brl(orcamentoTotal(o, itens))}
                      </span>
                      <Select
                        value={o.status}
                        onValueChange={async (v) => {
                          try {
                            await setStatus(o.id, v as StatusOrcamento);
                            toast.success(`Status alterado para ${v}.`);
                          } catch {
                            toast.error("Erro ao alterar status.");
                          }
                        }}
                      >
                        <SelectTrigger className="w-[130px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Pendente">Pendente</SelectItem>
                          <SelectItem value="Aprovado">Aprovado</SelectItem>
                          <SelectItem value="Recusado">Recusado</SelectItem>
                        </SelectContent>
                      </Select>
                      <Button asChild variant="outline" size="icon">
                        <Link to="/orcamento/$id" params={{ id: o.id }}>
                          <Eye className="size-4" />
                          <span className="sr-only">Visualizar</span>
                        </Link>
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => abrirEdicao(o)}>
                        <Pencil className="size-4" />
                        <span className="sr-only">Editar</span>
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => setToDelete(o)}>
                        <Trash2 className="size-4 text-destructive" />
                        <span className="sr-only">Excluir</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar orçamento" : "Novo orçamento"}</DialogTitle>
            <DialogDescription>
              Selecione o cliente, adicione os itens e ajuste as quantidades.
            </DialogDescription>
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv,.pdf" className="hidden" onChange={(e) => { void processarArquivo(e.target.files?.[0]); e.currentTarget.value = ""; }} />
          </DialogHeader>

          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2 sm:col-span-1">
                <Label>Cliente</Label>
                <SearchSelect
                  options={clientes.map((c) => ({
                    value: c.id,
                    label: c.nome,
                    sublabel: [c.cnpj, c.email].filter(Boolean).join(" • "),
                  }))}
                  value={clienteId}
                  onChange={setClienteId}
                  placeholder="Selecionar cliente..."
                  emptyMessage="Nenhum cliente encontrado"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="data">Data</Label>
                <Input
                  id="data"
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="validade">Validade</Label>
                <Input
                  id="validade"
                  type="date"
                  value={validade}
                  onChange={(e) => setValidade(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Label>Itens do orçamento</Label>
                  <Button type="button" variant="outline" size="sm" disabled={importLoading} onClick={() => fileInputRef.current?.click()}>
                    <FileUp className="mr-2 size-4" /> {importLoading ? "Lendo arquivo..." : "Importar Excel / PDF"}
                  </Button>
                </div>
                <div className="w-[260px]">
                  <SearchSelect
                    options={itens.map((i) => ({
                      value: i.id,
                      label: i.nome,
                      sublabel: `${brl(i.preco)}${i.ncm ? " • NCM " + i.ncm : ""}${i.ca ? " • CA " + i.ca : ""}`,
                    }))}
                    value=""
                    onChange={(v) => {
                      if (v && !linhas.some((l) => l.itemId === v)) {
                        setLinhas([...linhas, { itemId: v, quantidade: 1, precoUnitario: itens.find((i) => i.id === v)?.preco ?? 0 }]);
                      } else if (v) {
                        toast.info("Este item já está no orçamento.");
                      }
                    }}
                    placeholder="Adicionar item..."
                    emptyMessage={itens.length === 0 ? "Nenhum item cadastrado" : "Nenhum resultado"}
                  />
                </div>
              </div>

              {linhas.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  Nenhum item adicionado ainda.
                </p>
              ) : (
                <ul className="space-y-2">
                  {linhas.map((l) => {
                    const item = itens.find((i) => i.id === l.itemId);
                    if (!item) return null;
                    return (
                      <li
                        key={l.itemId}
                        className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3"
                      >
                        <ProdutoImagem
                          src={item.imagem}
                          alt={item.nome}
                          className="size-14 shrink-0 rounded-md"
                        />
                        <div className="min-w-[140px] flex-1">
                          <p className="truncate text-sm font-medium">{item.nome}</p>
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {item.descricao}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            Unitário: {brl(l.precoUnitario ?? item.preco)}
                          </p>
                        </div>
                        <Input
                          type="number"
                          min={1}
                          className="w-20"
                          value={l.quantidade}
                          onChange={(e) => setQtd(l.itemId, Number(e.target.value))}
                        />
                        <span className="w-28 text-right text-sm font-semibold">
                          {brl((l.precoUnitario ?? item.preco) * l.quantidade)}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setLinhas(linhas.filter((x) => x.itemId !== l.itemId))}
                        >
                          <X className="size-4" />
                          <span className="sr-only">Remover item</span>
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="space-y-4 rounded-lg bg-accent px-4 py-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Subtotal</span>
                  <span className="text-sm font-medium">{brl(subtotal)}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="desconto" className="shrink-0 text-sm text-muted-foreground">Desconto</Label>
                    <div className="relative flex-1">
                      <Input
                        id="desconto"
                        type="number"
                        min={0}
                        max={100}
                        value={desconto}
                        onChange={(e) => setDesconto(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                        className="pr-8"
                      />
                      <Percent className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="impostos" className="shrink-0 text-sm text-muted-foreground">Impostos</Label>
                    <div className="relative flex-1">
                      <Input
                        id="impostos"
                        type="number"
                        min={0}
                        max={100}
                        value={impostos}
                        onChange={(e) => setImpostos(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                        className="pr-8"
                      />
                      <Percent className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    </div>
                  </div>
                </div>
                {valorDesconto > 0 && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Valor do desconto</span>
                    <span className="text-destructive">− {brl(valorDesconto)}</span>
                  </div>
                )}
                {valorImpostos > 0 && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Valor dos impostos</span>
                    <span className="text-muted-foreground">+ {brl(valorImpostos)}</span>
                  </div>
                )}
                <div className="flex items-center justify-end border-t border-border pt-3">
                  <div className="flex w-full max-w-xs items-center justify-between">
                    <span className="text-sm font-medium text-accent-foreground">Total geral</span>
                    <span className="text-lg font-bold text-accent-foreground">{brl(total)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cond">Observações / condições de pagamento</Label>
              <Textarea
                id="cond"
                rows={3}
                maxLength={800}
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                placeholder="50% na aprovação e 50% na entrega. Prazo de execução: 10 dias úteis."
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={salvar}>Salvar orçamento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Revisar itens importados</DialogTitle>
            <DialogDescription>Confira descrição e quantidade. O sistema sugere automaticamente pelo nome e por palavras idênticas. Empates ficam sem vínculo para você escolher; nenhum produto é criado ou alterado.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">{importRows.filter((r) => r.produtoId).length} de {importRows.length} linha(s) vinculadas</p>
            <Button type="button" variant="outline" size="sm" onClick={() => downloadRequestSpreadsheet(importRows)}><Download className="mr-2 size-4" /> Exportar planilha</Button>
          </div>
          <div className="max-h-[52vh] overflow-auto rounded-md border">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="sticky top-0 z-10 bg-muted"><tr>
                <th className="w-16 p-2 text-left">Item</th>
                <th className="min-w-[360px] p-2 text-left">Descrição completa do material</th>
                <th className="w-24 p-2 text-left">Qtd.</th>
                <th className="w-28 p-2 text-left">Unidade</th>
                <th className="min-w-64 p-2 text-left">Produto do catálogo</th>
              </tr></thead>
              <tbody>
                {importRows.map((row) => (
                  <tr key={row.id} className="border-t align-top">
                    <td className="p-2 pt-4 font-semibold">{row.numeroItem ?? "—"}</td>
                    <td className="p-2"><Textarea rows={Math.min(8, Math.max(3, row.descricao.split("\\n").length))} className="min-h-[88px] whitespace-pre-wrap leading-5" value={row.descricao} onChange={(e) => setImportRows((prev) => prev.map((r) => r.id === row.id ? { ...r, descricao: e.target.value } : r))} /></td>
                    <td className="p-2"><Input type="number" min={1} value={row.quantidade} onChange={(e) => setImportRows((prev) => prev.map((r) => r.id === row.id ? { ...r, quantidade: Math.max(1, Number(e.target.value) || 1) } : r))} /></td>
                    <td className="p-2 pt-4">{row.unidade || "—"}</td>
                    <td className="p-2"><select className="h-10 w-full rounded-md border border-input bg-background px-2" value={row.produtoId} onChange={(e) => setImportRows((prev) => prev.map((r) => r.id === row.id ? { ...r, produtoId: e.target.value } : r))}><option value="">Não vinculado — ignorar</option>{itens.map((item) => <option key={item.id} value={item.id}>{item.nome} · {brl(item.preco)}{item.ca ? ` · CA ${item.ca}` : ""}</option>)}</select></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={adicionarImportados}>Adicionar vinculados ao orçamento</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir orçamento?</AlertDialogTitle>
            <AlertDialogDescription>
              O orçamento #{toDelete?.numero} será removido permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarExclusao}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}