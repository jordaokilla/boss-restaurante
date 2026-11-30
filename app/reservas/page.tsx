import { Suspense } from "react";
import { PaginaReservas } from "@/components/ecras/Reservas";

export const metadata = { title: "Reservas" };

export default function Page() {
  return (
    <Suspense>
      <PaginaReservas />
    </Suspense>
  );
}
