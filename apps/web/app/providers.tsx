"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { WagmiProvider, createConfig, http, injected } from "wagmi";
import { baseSepolia, foundry, sepolia } from "wagmi/chains";
export const config = createConfig({
  chains: [sepolia, baseSepolia, foundry],
  connectors: [injected()],
  ssr: true,
  transports: {
    [sepolia.id]: http(),
    [baseSepolia.id]: http(),
    [foundry.id]: http(),
  },
});
export function Providers({ children }: { children: ReactNode }) {
  const [query] = useState(() => new QueryClient());
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={query}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
