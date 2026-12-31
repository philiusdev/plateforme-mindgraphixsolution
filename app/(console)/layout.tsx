"use client";

import { ToastProvider } from "@/components/ui/v2/toast";
import styles from "./console-layout.module.css";

/**
 * Layout de la console - wrapper minimal avec ToastProvider.
 * Le DashboardRouter gère son propre PageShell interne.
 */
export default function ConsoleLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <ToastProvider>
      <div className={styles.consoleRoot}>
        {children}
      </div>
    </ToastProvider>
  );
}