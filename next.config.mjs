const schema = process.env.PG_SCHEMA ?? "public";
const isolatedLocalCache =
  process.env.NODE_ENV === "development" &&
  schema !== "public" &&
  /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Local dev servers cannot share a build cache across PostgreSQL schemas:
  // route modules may have been compiled with another schema's environment.
  // Deployments always use the standard `.next` directory.
  distDir: isolatedLocalCache ? `.next-${schema}` : ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
