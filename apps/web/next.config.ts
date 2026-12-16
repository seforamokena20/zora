import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: { externalDir: true },
  poweredByHeader: false,
};

export default nextConfig;
