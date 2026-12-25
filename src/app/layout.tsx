import type { Metadata, Viewport } from "next";
import { socialMetadata } from "./social-metadata";
import "@fontsource-variable/georama/standard.css";
import "./globals.css";
import "@/features/board/board.css";
import "@/features/player/player.css";
import "@/features/host/host.css";
import "@/features/display/display.css";
import "@/features/lobby/home.css";
import "@/features/editor/editor.css";

/*
  App shell: the typeface (self-hosted, no runtime font requests), the design
  system, page title and the skip link. Each page owns its own <main>.
*/

export const metadata: Metadata = {
  ...socialMetadata(),
  title: { default: "HAM Quiz", template: "%s · HAM Quiz" },
};

export const viewport: Viewport = {
  themeColor: "#121017",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
