import { checkAdminPage } from "@/components/admin/AdminGate";
import { FantaNav } from "@/components/admin/GameNav";
import { gameSettingsBlocks } from "@/components/admin/GameSettingsBlocks";
import { publicError } from "@/lib/server/api-error";

export default async function AdminFantaVentiSettingsPage() {
  const gate = await checkAdminPage();
  if (!gate.ok) return gate.screen;
  try {
    const blocks = await gameSettingsBlocks("fantaventi");
    return (
      <section className="sa-page">
        <FantaNav current="impostazioni">
          <h1 className="sa-title">FantaVenti</h1>
        </FantaNav>
        {blocks}
      </section>
    );
  } catch (error) {
    return (
      <section className="sa-page">
        <FantaNav current="impostazioni">
          <h1 className="sa-title">FantaVenti</h1>
        </FantaNav>
        <p className="banner">{publicError("Admin: impostazioni di FantaVenti", error).message}</p>
      </section>
    );
  }
}
