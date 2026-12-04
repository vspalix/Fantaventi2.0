import type { AdminView } from "@/lib/survivor/views";

export async function adminSend(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/survivor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json() as { id?: string | null; detail?: AdminView | null; error?: string };
  if (!response.ok) throw new Error(data.error || "Operazione non riuscita.");
  return data;
}

export const STATUS_LABEL = { draft: "Bozza", open: "Aperto", finished: "Concluso" } as const;
