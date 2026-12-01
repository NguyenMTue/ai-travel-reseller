const BIND_ALL_HOSTS = new Set(["0.0.0.0", "::", "[::]"]);

const MOCK_CHECKOUT_HOSTS = new Set([
  "checkout.sunworld.vn",
  "checkout.culaochamtravel.vn",
  "checkout.vinwonders.com",
  "checkout.marinasonghan.com",
  "checkout.hoianmemoriesland.com",
]);

const VALID_HOST_PATTERN = /^[a-zA-Z0-9.-]+(?::[0-9]+)?$/;

function isValidPublicHost(rawHost: string): boolean {
  if (!VALID_HOST_PATTERN.test(rawHost)) return false;
  const hostWithoutPort = rawHost.replace(/:\d+$/, "").toLowerCase();
  return !BIND_ALL_HOSTS.has(hostWithoutPort);
}

function isLocalHost(rawHost: string): boolean {
  const hostWithoutPort = rawHost.replace(/:\d+$/, "").toLowerCase();
  return hostWithoutPort === "localhost" || hostWithoutPort === "127.0.0.1";
}

function resolveProtocol(forwardedProtoHeader: string | null, host: string): "http" | "https" {
  if (forwardedProtoHeader) {
    const firstProto = forwardedProtoHeader.split(",")[0].trim().toLowerCase();
    if (firstProto === "http" || firstProto === "https") {
      return firstProto;
    }
  }
  return isLocalHost(host) ? "http" : "https";
}

function isStaleInternalHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    BIND_ALL_HOSTS.has(normalized) ||
    normalized === "travellink.vn" ||
    normalized.endsWith(".trycloudflare.com")
  );
}

/**
 * Resolves the browser-facing origin from forwarded proxy headers, host header,
 * or runtime environment variables, avoiding Docker bind-all addresses (0.0.0.0).
 */
export function getPublicOrigin(request: Request): string {
  const forwardedProto = request.headers.get("x-forwarded-proto");

  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost) {
    const firstForwardedHost = forwardedHost.split(",")[0].trim();
    if (isValidPublicHost(firstForwardedHost)) {
      const proto = resolveProtocol(forwardedProto, firstForwardedHost);
      return `${proto}://${firstForwardedHost}`;
    }
  }

  const hostHeader = request.headers.get("host");
  if (hostHeader) {
    const firstHost = hostHeader.split(",")[0].trim();
    if (isValidPublicHost(firstHost)) {
      const proto = resolveProtocol(forwardedProto, firstHost);
      return `${proto}://${firstHost}`;
    }
  }

  // Bracket notation prevents Turbopack/Next.js from inlining empty values at build time.
  const runtimeEnvUrl =
    process.env["NEXT_PUBLIC_APP_URL"]?.trim() ||
    process.env["APP_URL"]?.trim() ||
    process.env["RENDER_EXTERNAL_URL"]?.trim() ||
    (process.env["VERCEL_PROJECT_PRODUCTION_URL"]?.trim()
      ? `https://${process.env["VERCEL_PROJECT_PRODUCTION_URL"].trim()}`
      : "") ||
    (process.env["VERCEL_URL"]?.trim()
      ? `https://${process.env["VERCEL_URL"].trim()}`
      : "");

  if (runtimeEnvUrl) {
    return runtimeEnvUrl.replace(/\/+$/, "");
  }

  try {
    const requestUrl = new URL(request.url);
    if (!BIND_ALL_HOSTS.has(requestUrl.hostname.toLowerCase())) {
      return requestUrl.origin;
    }
  } catch {
    // Fall back to localhost when request.url cannot be parsed.
  }

  return "http://localhost:3000";
}

/**
 * Converts a Vietnamese product name into a clean storefront URL slug.
 */
export function slugifyProductName(name?: string | null, fallback = "nguhanhson-01"): string {
  if (!name?.trim()) return fallback;

  const asciiNormalized = name
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (asciiNormalized.includes("ngu hanh son")) {
    return "nguhanhson-01";
  }
  if (asciiNormalized.includes("ba na")) {
    return "ba-na-hills";
  }

  const slug = asciiNormalized.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function attachMissingTrackingContext(
  url: URL,
  context?: {
    resellerId?: string | null;
    campaignId?: string | null;
  },
): void {
  if (context?.resellerId && !url.searchParams.has("ref")) {
    url.searchParams.set("ref", context.resellerId);
  }
  if (context?.campaignId && !url.searchParams.has("campaign")) {
    url.searchParams.set("campaign", context.campaignId);
  }
}

/**
 * Resolves a stored or configured product destination URL into a reachable public
 * storefront URL when pointing at mock checkout hosts or stale internal origins.
 */
export function resolveStorefrontDestination(
  rawUrl: string | null | undefined,
  publicOrigin: string,
  context?: {
    productName?: string | null;
    productId?: string | null;
    resellerId?: string | null;
    campaignId?: string | null;
  },
): string {
  const defaultSlug = slugifyProductName(context?.productName, context?.productId || "nguhanhson-01");

  if (!rawUrl?.trim()) {
    const destUrl = new URL(`/storefront/sunworld/${encodeURIComponent(defaultSlug)}`, publicOrigin);
    attachMissingTrackingContext(destUrl, context);
    return destUrl.toString();
  }

  const parsed = new URL(rawUrl.trim(), publicOrigin);
  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || "/";

  const isBareSunworld =
    (hostname === "sunworld.vn" || hostname === "www.sunworld.vn") &&
    (pathname === "/" || pathname === "");

  if (MOCK_CHECKOUT_HOSTS.has(hostname) || isBareSunworld) {
    const segments = pathname.split("/").filter(Boolean);
    const lastSegment = segments[segments.length - 1];
    const slug = lastSegment && lastSegment.toLowerCase() !== "pay" ? lastSegment : defaultSlug;
    const storefrontUrl = new URL(`/storefront/sunworld/${encodeURIComponent(slug)}`, publicOrigin);
    parsed.searchParams.forEach((value, key) => {
      storefrontUrl.searchParams.set(key, value);
    });
    attachMissingTrackingContext(storefrontUrl, context);
    return storefrontUrl.toString();
  }

  if (
    (pathname.startsWith("/storefront/") || pathname.startsWith("/t/")) &&
    isStaleInternalHost(hostname)
  ) {
    const normalizedUrl = new URL(`${pathname}${parsed.search}${parsed.hash}`, publicOrigin);
    attachMissingTrackingContext(normalizedUrl, context);
    return normalizedUrl.toString();
  }

  return parsed.toString();
}
