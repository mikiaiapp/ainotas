import type { Metadata } from "next";
import "./tokens.css";

export const metadata: Metadata = { title: "AiNotas", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body style={{ margin: 0, background: "var(--color-bg)", color: "var(--color-text)", fontFamily: "var(--font-sans)", fontSize: 16, lineHeight: "24px" }}>
        {children}
      </body>
    </html>
  );
}
