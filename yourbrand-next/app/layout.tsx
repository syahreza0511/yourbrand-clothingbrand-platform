import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'YOURBRAND | Streetwear',
  description: 'YOURBRAND unisex streetwear. Explore the Molten collection and try the portfolio storefront.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
