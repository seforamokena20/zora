import type { Metadata } from 'next';
import '../../../src/index.css';

export const metadata: Metadata = {
  title: 'ZORA — Evidence-led marketing decisions',
  description: 'An evidence-led AI social media strategist and marketing decision workspace.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
