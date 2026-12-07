export type PortalRole = "merchant" | "reseller" | "admin";

export interface PortalTarget {
  portal: PortalRole;
  isApi: boolean;
}

export type CrossPortalDecision =
  | { action: "allow" }
  | { action: "redirect"; destination: string }
  | { action: "forbidden" };

const SHARED_RESELLER_API_PREFIXES = ["/api/reseller/tiktok-test-links"];

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Resolves which portal (and whether the request is an API route) a path belongs to.
 * Returns null for public routes, `/preview/*`, and explicitly shared endpoints.
 */
export function getPortalFromPath(pathname: string): PortalTarget | null {
  if (matchesPrefix(pathname, "/preview")) {
    return null;
  }

  if (
    SHARED_RESELLER_API_PREFIXES.some((prefix) =>
      matchesPrefix(pathname, prefix),
    )
  ) {
    return null;
  }

  if (matchesPrefix(pathname, "/api/merchant")) {
    return { portal: "merchant", isApi: true };
  }
  if (matchesPrefix(pathname, "/api/reseller")) {
    return { portal: "reseller", isApi: true };
  }
  if (matchesPrefix(pathname, "/merchant")) {
    return { portal: "merchant", isApi: false };
  }
  if (matchesPrefix(pathname, "/reseller")) {
    return { portal: "reseller", isApi: false };
  }
  if (matchesPrefix(pathname, "/admin")) {
    return { portal: "admin", isApi: false };
  }

  return null;
}

/**
 * Returns the default landing path for an authorized portal role.
 */
export function getDefaultPortalPath(portal: PortalRole): string {
  if (portal === "merchant") return "/merchant";
  if (portal === "reseller") return "/reseller/campaigns";
  return "/admin";
}

/**
 * Resolves cross-role access:
 * - Authorized users are allowed.
 * - Cross-role API callers receive 403 Forbidden.
 * - Cross-role page callers redirect to their authorized portal dashboard.
 * - Users without any profile fall through so the layout can show its notice without looping.
 */
export function resolveCrossPortalDecision(input: {
  requestedPortal: PortalRole;
  isApi: boolean;
  hasMerchant: boolean;
  hasReseller: boolean;
  hasAdmin: boolean;
}): CrossPortalDecision {
  const { requestedPortal, isApi, hasMerchant, hasReseller, hasAdmin } = input;

  const hasRequested =
    (requestedPortal === "merchant" && hasMerchant) ||
    (requestedPortal === "reseller" && hasReseller) ||
    (requestedPortal === "admin" && hasAdmin);

  if (hasRequested) {
    return { action: "allow" };
  }

  if (isApi) {
    return { action: "forbidden" };
  }

  if (requestedPortal === "merchant") {
    if (hasReseller) {
      return { action: "redirect", destination: "/reseller/campaigns" };
    }
    if (hasAdmin) {
      return { action: "redirect", destination: "/admin" };
    }
    return { action: "allow" };
  }

  if (requestedPortal === "reseller") {
    if (hasMerchant) {
      return { action: "redirect", destination: "/merchant" };
    }
    if (hasAdmin) {
      return { action: "redirect", destination: "/admin" };
    }
    return { action: "allow" };
  }

  if (hasMerchant) {
    return { action: "redirect", destination: "/merchant" };
  }
  if (hasReseller) {
    return { action: "redirect", destination: "/reseller/campaigns" };
  }
  return { action: "allow" };
}
