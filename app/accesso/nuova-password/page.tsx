import type { Metadata } from "next";
import { LanguageSwitch } from "@/components/i18n/LanguageSwitch";
import { NewPasswordForm } from "@/components/auth/NewPasswordForm";
import { getT } from "@/lib/server/language";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("Nuova password", "New password") };
}

export default function NewPasswordPage() {
  return (
    <section className="stack" style={{ maxWidth: 480 }}>
      <LanguageSwitch />
      <div className="card">
        <NewPasswordForm />
      </div>
    </section>
  );
}
