import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { FILTROS_PESSOAS, PaginaPessoas, type FiltroPessoas } from "@/components/pagina-pessoas";

// CADASTRO DE USUÁRIOS → Cadastro de pessoas (clientes, fornecedores, funcionários).
// O endereço antigo com ?filtro=usuario vai para Cadastro de usuário.
export const Route = createFileRoute("/_app/pessoas")({
  validateSearch: (s: Record<string, unknown>): { filtro?: FiltroPessoas | "usuario" } =>
    s.filtro === "usuario" ? { filtro: "usuario" }
      : typeof s.filtro === "string" && FILTROS_PESSOAS.includes(s.filtro as FiltroPessoas) && s.filtro !== "todos" ? { filtro: s.filtro as FiltroPessoas } : {},
  component: Pagina,
});

function Pagina() {
  const { filtro } = Route.useSearch();
  const navigate = useNavigate({ from: "/pessoas" });
  if (filtro === "usuario") return <Navigate to="/cadastro-usuarios" replace />;
  return <PaginaPessoas modo="pessoas" filtro={filtro ?? "todos"}
    setFiltro={(f) => navigate({ search: f === "todos" ? {} : { filtro: f }, replace: true })} />;
}
