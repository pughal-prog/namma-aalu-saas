import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  // trace dependencies from the monorepo root so the standalone build is complete
  outputFileTracingRoot: path.join(__dirname, '../../'),
  poweredByHeader: false,
};

export default nextConfig;
