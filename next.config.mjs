/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [
      'pdfjs-dist',
      '@napi-rs/canvas',
      'tesseract.js',
      'mammoth',
      'word-extractor',
      'xlsx',
    ],
  },
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    config.resolve.alias.encoding = false;
    return config;
  },
};

export default nextConfig;
