import { createFileRoute, Navigate } from "@tanstack/react-router";

// A antiga tela "Login de acesso" agora fica dentro da pessoa (CADASTROS → Pessoas → aba LOGIN E PERMISSÕES).
// O endereço antigo abre Cadastro de usuário.
export const Route = createFileRoute("/_app/usuarios")({
  component: () => <Navigate to="/cadastro-usuarios" replace />,
});
