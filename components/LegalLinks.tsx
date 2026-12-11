import Link from "next/link";
import { SHOW_TERMS } from "@/lib/legal";

export function LegalLinks() {
  return (
    <p className="small muted legal-links">
      <Link href="/privacy">Privacy</Link>
      {SHOW_TERMS ? (
        <>
          <span aria-hidden="true"> · </span>
          <Link href="/termini">Termini</Link>
        </>
      ) : null}
    </p>
  );
}
