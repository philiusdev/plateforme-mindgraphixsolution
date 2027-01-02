import type { Metadata } from "next";
import { ToastProvider } from "@/components/ui/toast-provider";

import "@/components/admin/layout/layout.css";
import "@/app/console.css";

export const metadata: Metadata = {
  title: "Mind Graphix Solution · Centre de contrôle",
  description: "Gestion des sites, des clients, des demandes, de la facturation et des déploiements de l'agence.",
  robots: "noindex, nofollow, nocache",
};

export default function ConsoleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}