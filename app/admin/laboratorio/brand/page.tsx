import { checkAdminPage } from "@/components/admin/AdminGate";
import { BrandDesk } from "@/components/admin/BrandDesk";
import { SetupNotice } from "@/components/SetupNotice";
import { readBrand } from "@/lib/server/brand";
import { publicError } from "@/lib/server/api-error";
import { hasServiceSupabaseEnv } from "@/lib/supabase/admin";
import { hasPublicSupabaseEnv } from "@/lib/supabase/server";

export default async function BrandPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  if (!hasPublicSupabaseEnv() || !hasServiceSupabaseEnv()) return <SetupNotice />;
  try {
    const brand = await readBrand();
    return (
      <section className="sa-page db-page">
        <header className="sa-page-head">
          <h1 className="sa-title">Brand e grafica</h1>
        </header>
        <BrandDesk initial={brand} />
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page db-page">
        <h1 className="sa-title">Brand e grafica</h1>
        <p className="banner">{publicError("Admin: Brand", error).message}</p>
      </section>
    );
  }
}
