// Cadastro de produtos em lote: lê a planilha (modelo do sistema), mostra a prévia e cadastra pela mesma função do
// "Produto avulso" (criar_produto), que confere permissão e produto duplicado no banco.
import { useEffect, useMemo, useState } from "react";
import { Copy, Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { lerPlanilha } from "@/lib/planilha";
import {
  COLUNAS_MODELO, MAPA_PADRAO, baixarModeloProdutos, baixarRelatorioDuplicados, duplicadosDaPrevia, lerLinhasProdutos, linhaModeloLote, montarPrevia, reconhecerPlanilha,
  type Campo, type Existente, type ItemPrevia, type ResultadoLinha,
} from "@/lib/importar-produtos";
import type { Linha } from "@/lib/planilha";
import { fmtBRL } from "@/lib/format";
import { TEXTO_PARECIDO } from "@/lib/duplicados";
import { lerNumero } from "@/lib/precificacao";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const ROTULO: Record<ItemPrevia["situacao"], string> = { novo: "Novo", existe: "Já cadastrado", parecido: "Parecido", erro: "Erro" };
const COR: Record<ItemPrevia["situacao"], string> = {
  novo: "bg-success/15 text-success",
  existe: "bg-warning/20 text-foreground",
  parecido: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  erro: "bg-destructive/15 text-destructive",
};

export function ImportarProdutosDialog({ lojaId, lojaNome, onClose, onFeito }: {
  lojaId: string; lojaNome?: string; onClose: () => void; onFeito: () => void;
}) {
  const [existentes, setExistentes] = useState<Existente[]>([]);
  const [arquivo, setArquivo] = useState<string>("");
  const [brutas, setBrutas] = useState<Linha[] | null>(null);
  const [colunas, setColunas] = useState<Record<Campo, string>>(MAPA_PADRAO.colunas);
  const [linhaInicial, setLinhaInicial] = useState(String(MAPA_PADRAO.linhaInicial));
  const [percCusto, setPercCusto] = useState("");
  const [reconhecida, setReconhecida] = useState(false);
  const [somar, setSomar] = useState(true);
  /** linha parecida: "somar" no cadastro parecido ou "novo" (é outro produto). Sem escolha: quase certeza soma, o resto cria. */
  const [decisao, setDecisao] = useState<Record<number, "somar" | "novo">>({});
  const [rodando, setRodando] = useState(false);
  const [feitos, setFeitos] = useState(0);
  const [falhas, setFalhas] = useState<{ linha: number; titulo: string; motivo: string }[]>([]);
  const [fim, setFim] = useState<{ criados: number; somados: number } | null>(null);
  const [resultado, setResultado] = useState<Map<number, ResultadoLinha> | undefined>();

  useEffect(() => {
    fetchAllRows<Existente>(() =>
      supabase.from("produtos").select("id, sku, titulo, codigo_barras, estoque_atual, preco_venda, ml_link").eq("loja_id", lojaId).eq("ativo", true).order("id"),
    ).then(setExistentes);
  }, [lojaId]);

  async function ler(f: File | undefined) {
    if (!f) return;
    setArquivo(f.name);
    setFim(null);
    setResultado(undefined);
    setFalhas([]);
    try {
      const linhas = await lerPlanilha(f);
      // reconhece a planilha pelos títulos e já preenche as letras das colunas
      const m = reconhecerPlanilha(linhas);
      setReconhecida(!!m);
      if (m) { setColunas(m.colunas); setLinhaInicial(String(m.linhaInicial)); }
      if (linhaModeloLote(linhas) && !percCusto) setPercCusto("35");
      setBrutas(linhas);
    } catch (e) {
      setBrutas(null);
      toast.error((e as Error).message);
    }
  }

  // Prévia refeita sempre que muda o arquivo, uma letra de coluna ou a primeira linha.
  const { previa, erroMapa } = useMemo((): { previa: ItemPrevia[] | null; erroMapa: string | null } => {
    if (!brutas) return { previa: null, erroMapa: null };
    try {
      const linhas = lerLinhasProdutos(brutas, { colunas, linhaInicial: Number(linhaInicial) || 1 }, lerNumero(percCusto));
      if (!linhas.length) return { previa: null, erroMapa: "Nenhum produto a partir dessa linha. Confira a primeira linha com produto." };
      return { previa: montarPrevia(linhas, existentes), erroMapa: null };
    } catch (e) {
      return { previa: null, erroMapa: (e as Error).message };
    }
  }, [brutas, colunas, linhaInicial, percCusto, existentes]);

  const escolhaDe = (p: ItemPrevia) => decisao[p.linha] ?? (p.parecido?.forte ? "somar" : "novo");
  const conta = useMemo(() => {
    const p = previa ?? [];
    const par = p.filter((x) => x.situacao === "parecido");
    return {
      parecidos: par.length,
      parecidosSomar: par.filter((x) => escolhaDe(x) === "somar" && x.quantidade > 0).length,
      parecidosNovos: par.filter((x) => escolhaDe(x) === "novo").length,
      novos: p.filter((x) => x.situacao === "novo").length,
      existem: p.filter((x) => x.situacao === "existe").length,
      somaveis: p.filter((x) => x.situacao === "existe" && x.quantidade > 0).length,
      erros: p.filter((x) => x.situacao === "erro").length,
      juntadas: p.reduce((t, x) => t + x.juntadas, 0),
      duplicados: duplicadosDaPrevia(p).length,
    };
  }, [previa, decisao]);
  const total = conta.novos + (somar ? conta.somaveis : 0) + conta.parecidosSomar + conta.parecidosNovos;

  async function importar() {
    if (!previa || total === 0) return;
    if (!window.confirm(`Cadastrar ${conta.novos + conta.parecidosNovos} produto(s) novo(s)${somar && conta.somaveis ? `, somar o estoque de ${conta.somaveis} que já existem` : ""}${conta.parecidosSomar ? ` e somar ${conta.parecidosSomar} no cadastro parecido` : ""} em ${lojaNome ?? "esta loja"}?`)) return;
    setRodando(true);
    setFeitos(0);
    const erros: { linha: number; titulo: string; motivo: string }[] = [];
    const res = new Map<number, ResultadoLinha>();
    let criados = 0;
    let somados = 0;
    for (const it of previa) {
      const parecidoSomar = it.situacao === "parecido" && escolhaDe(it) === "somar";
      if (it.situacao === "novo" || (it.situacao === "parecido" && !parecidoSomar)) {
        const { error } = await supabase.rpc("criar_produto", {
          _loja_id: lojaId, _titulo: it.titulo, _preco: it.preco, _quantidade: it.quantidade,
          _codigo_barras: it.codigo_barras, _categoria: it.categoria, _custo: it.custo, _grade: it.grade, _forma: "planilha", _ml_link: it.link,
          _motivo_parecido: it.parecido ? `Importação de planilha: marcado como outro produto na prévia (parecido com ${it.parecido.item.sku})` : null,
        });
        if (error) erros.push({ linha: it.linha, titulo: it.titulo, motivo: error.message });
        else criados++;
      } else if (((it.situacao === "existe" && somar) || parecidoSomar) && it.quantidade > 0 && (it.existente ?? it.parecido)) {
        const alvo = (it.existente ?? it.parecido!.item);
        const { error } = await supabase.rpc("movimentar_estoque", {
          _produto_id: alvo.id, _tipo: "entrada", _quantidade: it.quantidade,
          _motivo: parecidoSomar ? `Importação de planilha (somado no parecido: ${it.titulo})` : "Importação de planilha (produto já cadastrado)",
        });
        if (error) {
          erros.push({ linha: it.linha, titulo: it.titulo, motivo: error.message });
          res.set(it.linha, { status: "erro", motivo: error.message });
        } else {
          somados++;
          res.set(it.linha, { status: "somado" });
        }
      } else continue;
      setFeitos((n) => n + 1);
    }
    setRodando(false);
    setFalhas(erros);
    setFim({ criados, somados });
    setResultado(res);
    onFeito();
    if (erros.length) toast.warning(`${criados} cadastrado(s), ${somados} somado(s) e ${erros.length} com erro (veja a lista).`);
    else toast.success(`${criados} produto(s) cadastrado(s)${somados ? ` e ${somados} somado(s) no estoque` : ""}.`);
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !rodando && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="size-5" /> Importar produtos por planilha</DialogTitle>
          <DialogDescription>Cadastra vários produtos de uma vez em {lojaNome ?? "esta loja"}, com as mesmas travas do Produto avulso.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Baixe a <b className="text-foreground">planilha modelo</b> e preencha um produto por linha (nome e preço são obrigatórios).</li>
            <li>Escolha o arquivo preenchido (.xlsx ou .csv). O sistema reconhece as colunas pelos títulos (modelo do cadastro ou planilha de lote); se não reconhecer, troque as letras.</li>
            <li>Confira a prévia.</li>
            <li>Clique em <b className="text-foreground">Importar</b>.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => baixarModeloProdutos().catch((e) => toast.error((e as Error).message))}><Download /> Baixar planilha modelo</Button>
            <label className="inline-flex">
              <Input type="file" accept=".xlsx,.csv" className="max-w-72" disabled={rodando} onChange={(e) => ler(e.target.files?.[0])} />
            </label>
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <div className="text-sm font-medium">Colunas da planilha (letra de cada informação)</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {COLUNAS_MODELO.map((c) => (
                <div key={c.campo}>
                  <Label className="text-xs">{c.rotulo}{c.obrigatorio ? " *" : ""}</Label>
                  <Input value={colunas[c.campo]} disabled={rodando} maxLength={3} placeholder="opcional" className="uppercase placeholder:normal-case"
                    aria-label={`Coluna de ${c.rotulo}`}
                    onChange={(e) => setColunas((m) => ({ ...m, [c.campo]: e.target.value.toUpperCase() }))} />
                </div>
              ))}
              <div>
                <Label className="text-xs">Primeira linha com produto</Label>
                <Input value={linhaInicial} disabled={rodando} inputMode="numeric" aria-label="Primeira linha com produto"
                  onChange={(e) => setLinhaInicial(e.target.value.replace(/\D/g, ""))} />
              </div>
              <div>
                <Label className="text-xs">% de custo (sem custo na planilha)</Label>
                <Input value={percCusto} disabled={rodando} inputMode="decimal" placeholder="opcional" aria-label="% de custo quando a planilha vier sem custo"
                  onChange={(e) => setPercCusto(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{brutas && reconhecida ? <b className="text-success">✅ Planilha reconhecida: colunas preenchidas sozinhas.</b> : "Deixe em branco o que a sua planilha não tiver."}</span>
              <Button type="button" size="sm" variant="ghost" disabled={rodando}
                onClick={() => { setColunas(MAPA_PADRAO.colunas); setLinhaInicial(String(MAPA_PADRAO.linhaInicial)); }}>Voltar ao padrão do modelo</Button>
            </div>
          </div>

          {erroMapa && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{erroMapa}</p>}

          {previa && (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded bg-muted px-2 py-1">{arquivo}</span>
                <span className="rounded bg-success/15 px-2 py-1 font-semibold text-success">{conta.novos} novo(s)</span>
                <span className="rounded bg-warning/20 px-2 py-1 font-semibold">{conta.existem} já cadastrado(s)</span>
                {conta.parecidos > 0 && <span className="rounded bg-orange-500/15 px-2 py-1 font-semibold">{conta.parecidos} parecido(s): escolha na lista</span>}
                {conta.erros > 0 && <span className="rounded bg-destructive/15 px-2 py-1 font-semibold text-destructive">{conta.erros} com erro (não entram)</span>}
                {conta.juntadas > 0 && <span className="rounded bg-muted px-2 py-1">{conta.juntadas} linha(s) repetida(s) juntada(s), quantidade somada</span>}
                {conta.duplicados > 0 && (
                  <Button type="button" size="sm" variant="outline" className="h-7"
                    onClick={() => baixarRelatorioDuplicados(previa, { somar, resultado, lojaNome, arquivo }).catch((e) => toast.error((e as Error).message))}>
                    <Copy /> Relatório dos duplicados ({conta.duplicados})
                  </Button>
                )}
              </div>
              {conta.existem > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" checked={somar} onChange={(e) => setSomar(e.target.checked)} disabled={rodando} />
                  Aproveitar só a quantidade dos produtos que já existem (soma no estoque; não cria duplicado nem muda nome ou preço)
                </label>
              )}
              <div className="max-h-[45vh] overflow-auto rounded border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                    <tr><th className="px-2 py-1">Linha</th><th className="px-2 py-1">Produto</th><th className="px-2 py-1 text-right">Preço</th><th className="px-2 py-1 text-right">Custo</th><th className="px-2 py-1 text-right">Qtd</th><th className="px-2 py-1">Grade</th><th className="px-2 py-1">Situação</th></tr>
                  </thead>
                  <tbody>
                    {previa.map((p) => (
                      <tr key={p.linha} className="border-t">
                        <td className="px-2 py-1 text-muted-foreground">{p.linha}</td>
                        <td className="px-2 py-1">
                          <div className="font-medium">{p.titulo || "—"}</div>
                          {p.codigo_barras && <div className="text-xs text-muted-foreground">{p.codigo_barras}</div>}
                        </td>
                        <td className="px-2 py-1 text-right whitespace-nowrap">{p.preco != null ? fmtBRL(p.preco) : "—"}</td>
                        <td className="px-2 py-1 text-right whitespace-nowrap">{p.custo != null ? fmtBRL(p.custo) : "—"}</td>
                        <td className="px-2 py-1 text-right">{p.quantidade}</td>
                        <td className="px-2 py-1">{p.grade}</td>
                        <td className="px-2 py-1">
                          <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", COR[p.situacao])}>{ROTULO[p.situacao]}</span>
                          <div className="text-xs text-muted-foreground">
                            {p.situacao === "erro" && p.erro}
                            {p.situacao === "existe" && p.existente && `${p.existente.sku} · estoque ${Number(p.existente.estoque_atual)}${somar && p.quantidade > 0 ? ` → soma ${p.quantidade}` : ""}`}
                            {p.juntadas > 0 && ` · juntou ${p.juntadas} linha(s)`}
                          </div>
                          {p.situacao === "parecido" && p.parecido && (
                            <div className="mt-1 space-y-1 text-xs">
                              <div>Com <b>{p.parecido.item.titulo}</b> · {p.parecido.item.sku} · estoque {Number(p.parecido.item.estoque_atual)} · {TEXTO_PARECIDO[p.parecido.motivo]}</div>
                              <div className="inline-flex rounded border p-0.5">
                                {(["somar", "novo"] as const).map((d) => (
                                  <button key={d} type="button" disabled={rodando} onClick={() => setDecisao((x) => ({ ...x, [p.linha]: d }))}
                                    className={cn("rounded px-2 py-0.5 font-semibold", escolhaDe(p) === d ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                                    {d === "somar" ? (p.quantidade > 0 ? `Somar ${p.quantidade} neste` : "É este (não cria)") : "É outro, criar novo"}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {rodando && <p className="text-sm">Importando… {feitos} de {total}. Não feche esta janela.</p>}
          {fim && (
            <div className="rounded-md border border-success/40 bg-success/10 p-2 text-sm">
              Pronto: <b>{fim.criados}</b> produto(s) cadastrado(s){fim.somados ? <> e <b>{fim.somados}</b> somado(s) no estoque</> : null}.
              {conta.duplicados > 0 && <> Baixe o <b>Relatório dos duplicados</b> para ver o que já existia e quanto foi somado.</>}
            </div>
          )}
          {falhas.length > 0 && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm">
              <div className="font-semibold text-destructive">Não entraram ({falhas.length}):</div>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {falhas.map((f) => <li key={f.linha}>Linha {f.linha} · {f.titulo}: {f.motivo}</li>)}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={rodando}>{fim ? "Fechar" : "Cancelar"}</Button>
            {!fim && (
              <Button onClick={importar} disabled={!previa || total === 0 || rodando}>
                {rodando ? <Loader2 className="animate-spin" /> : <Upload />} Importar {total > 0 ? total : ""}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
