import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/components/theme-provider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CVDirect — Générateur de CV & Lettres de motivation via WhatsApp",
  description:
    "Créez un CV professionnel et une lettre de motivation percutante en quelques minutes, améliorez-les avec l'IA, exportez-les en PDF et envoyez-les directement sur WhatsApp.",
  keywords: [
    "CV",
    "lettre de motivation",
    "WhatsApp",
    "générateur de CV",
    "candidature",
    "emploi",
    "IA",
  ],
  authors: [{ name: "CVDirect" }],
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
  openGraph: {
    title: "CVDirect — CV & Lettres de motivation via WhatsApp",
    description:
      "Générateur de CV et de lettres de motivation avec IA, export PDF et envoi WhatsApp.",
    siteName: "CVDirect",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
