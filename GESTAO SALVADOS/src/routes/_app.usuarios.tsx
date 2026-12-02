import { createFileRoute, Navigate } from "@tanstack/react-router";

// A antiga tela "Login de acesso" agora fica dentro da pessoa (CADASTROS → Pessoas → aba LOGIN E PERMISSÕES).
// O endereço antigo abre o Cadastro já no filtro "Usuários (login)".
export const Route = createFileRoute("/_app/usuarios")({
  component: () => <Navigate to="/pessoas" search={{ filtro: "usuario" }} replace />,
});
