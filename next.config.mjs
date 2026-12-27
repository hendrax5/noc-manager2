/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['192.169.255.3', 'localhost'],
  output: 'standalone',
  typescript: { ignoreBuildErrors: true },
  async rewrites() {
    return [
      {
        source: '/uploads/:path*',
        destination: '/api/uploads/:path*',
      },
    ];
  },
};
export default nextConfig;
