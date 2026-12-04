"use client";

import { useRouter } from "next/navigation";
import { createBrowserSupabase, hasPublicSupabaseEnv } from "@/lib/supabase/browser";

/** Esci: vale per tutti i giochi. */
export function SignOut() {
  const router = useRouter();

  async function signOut() {
    if (!hasPublicSupabaseEnv()) return;
    await createBrowserSupabase().auth.signOut();
    router.push("/");
    router.refresh();
  }

  return <button className="ghost ac-out" type="button" onClick={() => void signOut()}>Esci</button>;
}
