// The portable build serves the studio on loopback. Phones need a public HTTPS URL.
export const desktop = import.meta.env.VITE_XVO_DESKTOP === "true";
export const phoneOrigin = desktop ? "https://xvo-cam.vercel.app" : location.origin;
