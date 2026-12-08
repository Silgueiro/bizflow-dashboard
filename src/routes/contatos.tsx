import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Users, Plus, Pencil, Trash2, Mail, Phone, MapPin, Search, Upload, Download, MessageCircle, Star } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/empty-state";
import { useStore, type Contato } from "@/lib/store";
import { readContactsFile, downloadContactsSpreadsheet } from "@/lib/importacao";

export const Route = createFileRoute("/contatos")({
  head: () => ({ meta: [{ title: "Contatos comerciais — OrçaFácil" }, { name: "description", content: "Organize contatos comerciais, marque quem costuma enviar cotações e abra Gmail ou WhatsApp rapidamente." }] }),
  component: ContatosPage,
});

const vazio = { organizationName: "", contactName: "", email: "", phone: "", address: "", city: "", state: "SP", segment: "SESI", frequentlyQuotes: false, notes: "" };
type Filtro = "todos" | "frequentes";

function ContatosPage() {
  const { contatos, saveContato, removeContato } = useStore();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Contato | null>(null);
  const [form, setForm] = useState(vazio);
  const [search, setSearch] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [toDelete, setToDelete] = useState<Contato | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => contatos.filter((c) => {
    const q = search.toLocaleLowerCase("pt-BR").trim();
    const matches = !q || [c.organizationName, c.contactName, c.email, c.phone, c.city, c.segment].some((v) => v.toLocaleLowerCase("pt-BR").includes(q));
    return matches && (filtro === "todos" || c.frequentlyQuotes);
  }), [contatos, search, filtro]);

  const openNew = () => { setEditing(null); setForm(vazio); setOpen(true); };
  const openEdit = (c: Contato) => {
    setEditing(c);
    setForm({ organizationName: c.organizationName, contactName: c.contactName, email: c.email, phone: c.phone, address: c.address, city: c.city, state: c.state || "SP", segment: c.segment, frequentlyQuotes: c.frequentlyQuotes, notes: c.notes });
    setOpen(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.organizationName.trim()) { toast.error("Informe o nome da empresa ou unidade."); return; }
    try {
      await saveContato({ ...form, id: editing?.id });
      toast.success(editing ? "Contato atualizado." : "Contato cadastrado.");
      setOpen(false);
    } catch { toast.error("Não foi possível salvar o contato."); }
  };

  const importFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const rows = await readContactsFile(file);
      let added = 0, updated = 0, skipped = 0;
      for (const row of rows) {
        const existing = contatos.find((c) => {
          const sameEmail = !!row.email && c.email.trim().toLowerCase() === row.email.trim().toLowerCase();
          const sameOrganization = c.organizationName.trim().toLocaleLowerCase("pt-BR") === row.organizationName.trim().toLocaleLowerCase("pt-BR");
          const sameRadarPerson = sameOrganization && !!row.contactName && c.contactName.trim().toLocaleLowerCase("pt-BR") === row.contactName.trim().toLocaleLowerCase("pt-BR");
          const samePhone = sameOrganization && !!row.phone && c.phone.replace(/\D/g, "") === row.phone.replace(/\D/g, "");
          const sameSesiUnit = sameOrganization && c.segment.toUpperCase() === "SESI" && row.segment.toUpperCase() === "SESI";
          return sameEmail || sameRadarPerson || samePhone || sameSesiUnit;
        });
        if (existing) {
          // Preserva dados existentes e completa apenas campos vazios com dados novos do Radar.
          const merged = {
            ...existing,
            email: existing.email || row.email,
            phone: existing.phone || row.phone,
            contactName: existing.contactName || row.contactName,
            notes: [existing.notes, ...(row.notes && !existing.notes.split(" | ").includes(row.notes) ? [row.notes] : [])].filter(Boolean).join(" | "),
            frequentlyQuotes: existing.frequentlyQuotes || row.frequentlyQuotes,
          };
          const changed = merged.email !== existing.email || merged.phone !== existing.phone || merged.contactName !== existing.contactName || merged.notes !== existing.notes || merged.frequentlyQuotes !== existing.frequentlyQuotes;
          if (changed) { await saveContato(merged); updated++; } else skipped++;
        } else {
          await saveContato(row);
          added++;
        }
      }
      const marked = rows.filter((row) => row.frequentlyQuotes).length;
      toast.success(`Importação concluída: ${added} novo(s), ${updated} atualizado(s), ${skipped} já existente(s). ${marked} marcado(s) como recorrente(s) na planilha.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Falha ao importar a planilha."); }
    finally { setImporting(false); }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try { await removeContato(toDelete.id); toast.success("Contato excluído."); }
    catch { toast.error("Não foi possível excluir o contato."); }
    setToDelete(null);
  };

  const whatsappUrl = (phone: string) => {
    let digits = phone.replace(/\D/g, "");
    if (digits.length === 10 || digits.length === 11) digits = "55" + digits;
    return digits.length >= 12 ? `https://wa.me/${digits}` : "";
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Contatos comerciais</h1>
          <p className="mt-1 text-sm text-muted-foreground">{contatos.length} contato(s) salvos. Organize quem compra e quem costuma pedir cotações.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={importFile} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}><Upload className="mr-2 size-4" />{importing ? "Importando..." : "Importar Radar / Excel"}</Button>
          <Button variant="outline" onClick={() => downloadContactsSpreadsheet(contatos)} disabled={!contatos.length}><Download className="mr-2 size-4" />Exportar Excel</Button>
          <Button onClick={openNew}><Plus className="mr-2 size-4" />Novo contato</Button>
        </div>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por escola, responsável, cidade, telefone ou e-mail..." className="pl-9" />
        </div>
        <div className="flex gap-2">
          <Button variant={filtro === "todos" ? "default" : "outline"} onClick={() => setFiltro("todos")}>Todos ({contatos.length})</Button>
          <Button variant={filtro === "frequentes" ? "default" : "outline"} onClick={() => setFiltro("frequentes")}><Star className="mr-2 size-4" />Costumam enviar ({contatos.filter((c) => c.frequentlyQuotes).length})</Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={Users} title={contatos.length ? "Nenhum contato encontrado" : "Sua agenda comercial está vazia"} description={contatos.length ? "Tente mudar a busca ou o filtro." : "Importe sua planilha do SESI/SENAI ou cadastre o primeiro contato."} action={<Button onClick={() => fileRef.current?.click()}><Upload className="mr-2 size-4" />Importar planilha</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => {
            const wa = whatsappUrl(c.phone);
            const gmail = c.email ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(c.email)}` : "";
            return (
              <Card key={c.id} className={c.frequentlyQuotes ? "border-emerald-500/60 bg-emerald-500/[0.035]" : ""}>
                <CardContent className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-semibold leading-snug">{c.organizationName}</h2>
                      {c.contactName && <p className="mt-1 text-sm text-muted-foreground">{c.contactName}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(c)} aria-label="Editar contato"><Pencil className="size-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => setToDelete(c)} aria-label="Excluir contato"><Trash2 className="size-4 text-destructive" /></Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c.frequentlyQuotes && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300"><Star className="size-3" />Costuma enviar cotações</span>}
                    {c.segment && <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{c.segment}</span>}
                  </div>
                  <div className="space-y-1.5 text-sm text-muted-foreground">
                    {c.email && <p className="flex items-center gap-2 break-all"><Mail className="size-4 shrink-0" />{c.email}</p>}
                    {c.phone && <p className="flex items-center gap-2"><Phone className="size-4 shrink-0" />{c.phone}</p>}
                    {(c.city || c.address) && <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0" /><span>{[c.address, c.city, c.state].filter(Boolean).join(" · ")}</span></p>}
                    {c.notes && <p className="pt-1 text-xs">{c.notes}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    {gmail ? (
                      <Button size="sm" variant="outline" asChild><a href={gmail} target="_blank" rel="noreferrer"><Mail className="mr-2 size-4" />Enviar e-mail</a></Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => openEdit(c)}><Mail className="mr-2 size-4" />Adicionar e-mail</Button>
                    )}
                    {wa && <Button size="sm" variant="outline" asChild><a href={wa} target="_blank" rel="noreferrer"><MessageCircle className="mr-2 size-4" />WhatsApp</a></Button>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{editing ? "Editar contato" : "Novo contato"}</DialogTitle><DialogDescription>Atualize os dados e marque se este contato costuma enviar cotações.</DialogDescription></DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2"><Label>Empresa / unidade *</Label><Input value={form.organizationName} onChange={(e) => setForm((f) => ({ ...f, organizationName: e.target.value }))} required /></div>
              <div className="space-y-2"><Label>Nome do responsável</Label><Input value={form.contactName} onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))} /></div>
              <div className="space-y-2"><Label>Segmento</Label><Input value={form.segment} onChange={(e) => setForm((f) => ({ ...f, segment: e.target.value }))} placeholder="SESI, SENAI, SESC..." /></div>
              <div className="space-y-2"><Label>E-mail</Label><Input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></div>
              <div className="space-y-2"><Label>Telefone / WhatsApp</Label><Input value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Endereço</Label><Input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} /></div>
              <div className="space-y-2"><Label>Cidade</Label><Input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} /></div>
              <div className="space-y-2"><Label>Estado (UF)</Label><Input value={form.state} onChange={(e) => setForm((f) => ({ ...f, state: e.target.value.toUpperCase() }))} maxLength={2} /></div>
              <div className="space-y-2 sm:col-span-2"><Label>Observações</Label><Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={3} /></div>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-emerald-600/30 bg-emerald-600/5 p-3">
              <Checkbox checked={form.frequentlyQuotes} onCheckedChange={(checked) => setForm((f) => ({ ...f, frequentlyQuotes: checked === true }))} />
              <span><span className="block text-sm font-medium">Costuma enviar cotações</span><span className="block text-xs text-muted-foreground">Destaca o contato em verde e permite filtrar os contatos recorrentes.</span></span>
            </label>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button type="submit">Salvar contato</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Excluir contato?</AlertDialogTitle><AlertDialogDescription>O contato {toDelete?.organizationName} será removido da agenda comercial.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={confirmDelete}>Excluir</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
