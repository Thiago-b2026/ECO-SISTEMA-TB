import { createFileRoute } from "@tanstack/react-router";
import { PaginaPessoas } from "@/components/pagina-pessoas";

// CADASTRO DE USUÁRIOS → Cadastro de usuário: quem tem login de acesso (tela pdv.usuarios).
// Criar login e dar permissões continua só com o admin (aba LOGIN E PERMISSÕES da pessoa).
export const Route = createFileRoute("/_app/cadastro-usuarios")({
  component: () => <PaginaPessoas modo="usuarios" />,
});
