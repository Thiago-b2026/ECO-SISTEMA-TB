import { createFileRoute, Navigate } from "@tanstack/react-router";

// Endereço da antiga tela separada "Cadastro de usuário": agora é o filtro "Usuários (login)" dentro do Cadastro.
export const Route = createFileRoute("/_app/cadastro-usuarios")({
  component: () => <Navigate to="/pessoas" search={{ filtro: "usuario" }} replace />,
});
