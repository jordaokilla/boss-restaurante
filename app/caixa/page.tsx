import { Suspense } from "react";
import { PaginaCaixa } from "@/components/ecras/Caixa";

export const metadata = { title: "Caixa" };

export default function Page() {
  return (
    <Suspense>
      <PaginaCaixa />
    </Suspense>
  );
}
