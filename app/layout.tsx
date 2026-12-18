import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { getAppSettings } from "@/app/lib/settings/repository";
import { publicLogoUrl } from "@/app/lib/settings/types";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const { appName, hasLogo, logoVersion } = await getAppSettings();
  return {
    title: appName,
    description: "Utility management application",
    icons: hasLogo ? { icon: publicLogoUrl(logoVersion) } : undefined,
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="lv" className={`${geistSans.variable} h-full`} suppressHydrationWarning>
      <body className="min-h-full" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
