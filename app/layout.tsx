import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Celebr8.life — Social Content Generator",
  description:
    "Internal dashboard for generating Celebr8.life social media campaigns.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <header className="border-b border-celebr8-primary/15 bg-celebr8-surface">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
            <Link href="/" className="flex items-center gap-3">
              <Image
                src="/celebr8-logo.svg"
                alt="Celebr8.life logo"
                width={160}
                height={36}
                className="h-9 w-auto"
                priority
              />
              <span className="text-sm font-medium text-celebr8-muted">
                Content Studio
              </span>
            </Link>
            <nav className="flex gap-4 text-sm">
              <Link
                href="/social-generator"
                className="font-medium text-celebr8-dark hover:text-celebr8-primary"
              >
                Social Generator
              </Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
