// Branded LightFlow iPhone Home Screen icon, embedded for single-worker deployment.
// Purely static: no cookies, local storage, or service worker.
const ICON_PNG_BASE64 = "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";

export const appManifest = {
  name: "LightFlow",
  short_name: "LightFlow",
  description: "Планові відключення на Черкащині",
  lang: "uk",
  start_url: "/",
  scope: "/",
  display: "standalone",
  theme_color: "#000000",
  background_color: "#000000",
  icons: [{src: "/apple-touch-icon.png", sizes: "192x192", type: "image/png", purpose: "any maskable"}]
};
export function manifestResponse() {
  return new Response(JSON.stringify(appManifest),{
    headers: {"Content-Type":"application/manifest+json; charset=utf-8",
      "Cache-Control":"public, max-age=3600", "X-Content-Type-Options":"nosniff"}
  });
}
export function touchIconResponse() {
  const bytes=Uint8Array.from(atob(ICON_PNG_BASE64),c=>c.charCodeAt(0));
  return new Response(bytes,{
    headers: {"Content-Type":"image/png","Cache-Control":"public, max-age=86400",
      "X-Content-Type-Options":"nosniff"}
  });
}
