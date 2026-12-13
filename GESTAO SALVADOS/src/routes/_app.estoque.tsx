import { createFileRoute, Navigate } from "@tanstack/react-router";

// Estoque é a aba ESTOQUE da tela Produtos. Este endereço leva para lá.
export const Route = createFileRoute("/_app/estoque")({
  component: () => <Navigate to="/produtos" search={{ aba: "estoque" }} replace />,
});
