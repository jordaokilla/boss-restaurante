import { Suspense } from "react";
import { PaginaMeuPin } from "@/components/ecras/MeuPin";

export const metadata = { title: "O meu PIN" };

export default function Page() {
  return (
    <Suspense>
      <PaginaMeuPin />
    </Suspense>
  );
}
