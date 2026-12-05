import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Printer, FileText, MessageCircle, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { ProdutoImagem } from "@/components/produto-imagem";
import { brl, formatDate, useStore } from "@/lib/store";
import { somenteDigitos } from "@/lib/documento";

export const Route = createFileRoute("/orcamento/$id")({
  head: () => ({
    meta: [
      { title: "Documento do orçamento — OrçaFácil" },
      {
        name: "description",
        content:
          "Visualização do orçamento em formato de documento, com dados do cliente, itens, imagens e totalizador.",
      },
      { property: "og:title", content: "Documento do orçamento — OrçaFácil" },
      {
        property: "og:description",
        content: "Orçamento pronto para impressão ou exportação em PDF.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DocumentoOrcamento,
});

function DocumentoOrcamento() {
  const { id } = Route.useParams();
  const { orcamentos, clientes, itens, empresa, ready } = useStore();

  const orcamento = orcamentos.find((o) => o.id === id);

  if (!ready) return <div className="p-8 text-sm text-muted-foreground">Carregando...</div>;

  if (!orcamento) {
    return (
      <div className="mx-auto max-w-2xl">
        <EmptyState
          icon={FileText}
          title="Orçamento não encontrado"
          description="Ele pode ter sido excluído ou o link está incorreto."
          action={
            <Button asChild>
              <Link to="/orcamentos">Voltar para orçamentos</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const cliente = clientes.find((c) => c.id === orcamento.clienteId);
  const linhas = orcamento.itens
    .map((l) => ({ ...l, item: itens.find((i) => i.id === l.itemId) }))
    .filter((l) => l.item);
  const total = linhas.reduce((s, l) => s + l.item!.preco * l.quantidade, 0);

  const enviarWhatsApp = () => {
    const tel = cliente?.telefone ? somenteDigitos(cliente.telefone) : "";
    const linhasMsg = linhas.map(
      (l) => `• ${l.quantidade}x ${l.item!.nome} — ${brl((l.precoUnitario ?? l.item!.preco) * l.quantidade)}`,
    );
    const msg = `Olá ${cliente?.nome ?? ""}! Segue o orçamento #${orcamento.numero}:\n\n${linhasMsg.join("\n")}\n\n*Total: ${brl(total)}*\nValidade: ${formatDate(orcamento.validade)}\n\nAguardamos seu retorno.`;
    const url = `https://wa.me/${tel ? "55" + tel : ""}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost">
          <Link to="/orcamentos">
            <ArrowLeft className="size-4" /> Voltar
          </Link>
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={enviarWhatsApp}>
            <MessageCircle className="size-4" /> Enviar via WhatsApp
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="size-4" /> Imprimir / Salvar PDF
          </Button>
        </div>
      </div>

      <article className="print-area rounded-xl border border-border bg-card p-6 shadow-sm md:p-10">
        {(empresa?.nome || empresa?.logo) && (
          <div className="mb-6 flex flex-wrap items-start gap-4 border-b border-border pb-6">
            {empresa.logo && (
              <ProdutoImagem
                src={empresa.logo}
                alt={`Logo ${empresa.nome || "da empresa"}`}
                className="size-20 shrink-0 rounded-md border border-border bg-background"
              />
            )}
            <div className="min-w-[180px] flex-1">
              {empresa.nome && <p className="text-lg font-semibold">{empresa.nome}</p>}
              <div className="mt-1 space-y-0.5 text-sm text-muted-foreground">
                {empresa.documento && <p>CNPJ/CPF: {empresa.documento}</p>}
                {empresa.ie && <p>IE: {empresa.ie}</p>}
                {empresa.endereco && <p>{empresa.endereco}</p>}
                {(empresa.telefone || empresa.email) && (
                  <p>{[empresa.telefone, empresa.email].filter(Boolean).join(" • ")}</p>
                )}
              </div>
            </div>
          </div>
        )}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              OrçaFácil
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              Orçamento #{orcamento.numero}
            </h1>
          </div>
          <div className="text-right text-sm text-muted-foreground">
            <p>Emissão: {formatDate(orcamento.data)}</p>
            <p>Validade: {formatDate(orcamento.validade)}</p>
            <Badge
              className="mt-2"
              variant={
                orcamento.status === "Aprovado"
                  ? "default"
                  : orcamento.status === "Recusado"
                    ? "destructive"
                    : "secondary"
              }
            >
              {orcamento.status}
            </Badge>
          </div>
        </header>

        <section className="border-b border-border py-6">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Cliente
          </h2>
          <p className="mt-2 text-base font-semibold">{cliente?.nome ?? "Cliente removido"}</p>
          <div className="mt-1 space-y-0.5 text-sm text-muted-foreground">
            {cliente?.email && <p>{cliente.email}</p>}
            {cliente?.telefone && <p>{cliente.telefone}</p>}
            {cliente?.endereco && <p>{cliente.endereco}</p>}
            {(cliente?.cnpj || cliente?.ie) && (
              <p>
                {cliente.cnpj && <span>CNPJ: {cliente.cnpj}</span>}
                {cliente.cnpj && cliente.ie && " • "}
                {cliente.ie && <span>IE: {cliente.ie}</span>}
              </p>
            )}
          </div>
        </section>

        <section className="py-6">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Itens
          </h2>
          <ul className="mt-3 divide-y divide-border">
            {linhas.map((l) => (
              <li key={l.itemId} className="flex flex-wrap items-center gap-4 py-4">
                <ProdutoImagem
                  src={l.item!.imagem}
                  alt={l.item!.nome}
                  className="size-16 shrink-0 rounded-md border border-border"
                />
                <div className="min-w-[160px] flex-1">
                  <p className="font-medium">{l.item!.nome}</p>
                  <p className="text-sm text-muted-foreground">{l.item!.descricao}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="text-muted-foreground">
                    {l.quantidade} × {brl(l.precoUnitario ?? l.item!.preco)}
                  </p>
                  <p className="font-semibold">{brl((l.precoUnitario ?? l.item!.preco) * l.quantidade)}</p>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex justify-end border-t border-border pt-4">
            <div className="flex w-full max-w-xs items-center justify-between">
              <span className="text-sm font-medium text-muted-foreground">Total geral</span>
              <span className="text-2xl font-bold text-primary">{brl(total)}</span>
            </div>
          </div>
        </section>

        {orcamento.observacoes && (
          <section className="border-t border-border pt-6">
            <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Observações e condições de pagamento
            </h2>
            <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
              {orcamento.observacoes}
            </p>
          </section>
        )}

        <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-muted-foreground">
          {empresa.nome && <p className="font-medium">{empresa.nome}</p>}
          {empresa.documento && <span>CNPJ: {empresa.documento}</span>}
          {empresa.ie && <span> • IE: {empresa.ie}</span>}
          {empresa.telefone && <span> • {empresa.telefone}</span>}
          {empresa.email && <span> • {empresa.email}</span>}
        </footer>
      </article>
    </div>
  );
}