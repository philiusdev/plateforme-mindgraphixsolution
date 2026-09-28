import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata={title:"MindGraphixSolution · Plateforme",description:"Gestion des sites et services MindGraphixSolution."};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="fr"><body>{children}</body></html>}
