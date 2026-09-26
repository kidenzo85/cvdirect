import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Filet anti-régression : le build échoue si le typage du contrat
  // (src/lib/types.ts) est cassé par une itération future.
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: true,
  // Phase 2 (WhatsApp) : pdfjs-dist et le canvas natif Skia doivent rester
  // externes au bundle serveur (binaires .node + résolution runtime).
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist"],
  // En-têtes de sécurité appliqués à toutes les réponses.
  // NB : pas de CSP stricte — les aperçus CV/lettres utilisent des styles
  // en ligne (contrôle total du contenu, aucun HTML arbitraire injecté :
  // rendu 100 % React, sans dangerouslySetInnerHTML).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
