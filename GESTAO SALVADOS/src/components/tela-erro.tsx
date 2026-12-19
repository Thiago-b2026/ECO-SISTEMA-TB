// Tela de erro do sistema (no lugar do "Something went wrong!"). Se foi arquivo que não carregou, recupera sozinha.
import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ehErroDeCarga, recuperarERecarregar, tentarRecuperar } from "@/lib/recuperar-carga";

export function TelaErro({ error }: { error: unknown }) {
  const carga = ehErroDeCarga(error);
  const [recuperando, setRecuperando] = useState(carga);
  useEffect(() => {
    if (!tentarRecuperar(error)) setRecuperando(false);
  }, [error]);

  if (recuperando) {
    return (
      <div className="min-h-[60vh] grid place-items-center p-4 text-center text-muted-foreground">
        <div className="flex items-center gap-2"><Loader2 className="size-5 animate-spin" /> Atualizando o sistema…</div>
      </div>
    );
  }
  return (
    <div className="min-h-[60vh] grid place-items-center p-4 text-center">
      <div className="max-w-md space-y-3">
        <h1 className="text-xl font-bold">Esta tela não abriu</h1>
        <p className="text-sm text-muted-foreground">
          {carga ? "O sistema não conseguiu carregar um arquivo. Confira a internet e clique em Atualizar." : "Clique em Atualizar. Se continuar, mande uma foto desta tela para o administrador."}
        </p>
        <Button onClick={() => { setRecuperando(true); void recuperarERecarregar(error); }}><RefreshCw /> Atualizar</Button>
        <p className="break-words text-xs text-muted-foreground">{error instanceof Error ? error.message : String(error)}</p>
      </div>
    </div>
  );
}
