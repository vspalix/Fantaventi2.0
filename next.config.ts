import type { NextConfig } from "next";

// In locale `next dev` scrive in `.next/dev`, `next build` in `.next`: possono girare insieme.
// Next 16 non accetta più una cartella fuori dal progetto (prima era C:\Temp\FantaVenti_cache).
const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "docx", "postgres"],
  // La guida del progetto è CLAUDE.md: Next non deve creare un AGENTS.md suo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
