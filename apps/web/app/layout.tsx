import type { Metadata } from "next";
import "./globals.css";
import Workspace from "./workspace";

export const metadata: Metadata = {
  title: "Anchor — decisions under watch",
  description: "Read-only evidence for a Solana position, from entry to exit.",
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('anchor-appearance-v1');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}" }} /></head>
      <body><Workspace>{children}</Workspace></body>
    </html>
  );
}
