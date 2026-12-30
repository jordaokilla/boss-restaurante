import { Suspense } from "react";
import { PaginaPequenoAlmoco } from "@/components/ecras/PequenoAlmoco";

export const metadata = { title: "Pequeno-almoço" };

export default function Page() {
  return (
    <Suspense>
      <PaginaPequenoAlmoco />
    </Suspense>
  );
}
