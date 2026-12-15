import { redirect } from "next/navigation";
import { ADMIN_MESSAGES } from "@/lib/admin-area";

/** «Comunicazioni» era il vecchio nome di «Messaggi»: chi ha il vecchio indirizzo arriva a quello giusto. */
export default function CommunicationsPage() {
  redirect(ADMIN_MESSAGES.href);
}
