import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./style.css";
export const metadata = {
  title: "Commons / Quadratic Funding",
  description: "Experimental public goods funding workspace",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
