import { Suspense } from "react";
import { PaginaVendas } from "@/components/ecras/Vendas";

export const metadata = { title: "Vendas de hoje" };

export default function Page() {
  return (
    <Suspense>
      <PaginaVendas />
    </Suspense>
  );
}
