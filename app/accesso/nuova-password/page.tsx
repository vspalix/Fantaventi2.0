import type { Metadata } from "next";
import { NewPasswordForm } from "@/components/auth/NewPasswordForm";

export const metadata: Metadata = { title: "Nuova password" };

export default function NewPasswordPage() {
  return (
    <section className="stack" style={{ maxWidth: 480 }}>
      <div className="card">
        <NewPasswordForm />
      </div>
    </section>
  );
}
