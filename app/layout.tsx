import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "@pierre/words/styles.css";
import "./globals.css";

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#08080b",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: "Beef — Talk it out",
  description:
    "Take turns in a private room with an AI moderator that checks facts and tells you what it thinks.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
