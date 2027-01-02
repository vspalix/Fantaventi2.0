"use client";

import { useLanguage } from "@/components/i18n/LanguageProvider";
import { messageIn } from "@/lib/i18n/messages";

export function MaintenanceBanner({ message, admin }: { message: string; admin: boolean }) {
  const { language, t } = useLanguage();
  return (
    <div className={admin ? "maintenance-banner admin" : "maintenance-banner"} role="status">
      <strong>{admin ? t("Manutenzione attiva per gli utenti", "Maintenance is on for users") : t("Manutenzione", "Maintenance")}</strong>
      <p>{messageIn(language, message)}</p>
    </div>
  );
}
