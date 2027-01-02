"use client";

import Link from "next/link";
import { useT } from "@/components/i18n/LanguageProvider";
import { SHOW_TERMS } from "@/lib/legal";

export function LegalLinks() {
  const t = useT();
  return (
    <p className="small muted legal-links">
      <Link href="/privacy">Privacy</Link>
      {SHOW_TERMS ? (
        <>
          <span aria-hidden="true"> · </span>
          <Link href="/termini">{t("Termini", "Terms")}</Link>
        </>
      ) : null}
    </p>
  );
}
