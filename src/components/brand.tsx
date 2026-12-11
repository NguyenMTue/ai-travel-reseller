import Link from "next/link";
import { Compass } from "lucide-react";
export function Brand({ href = "/" }: { href?: string } = {}) {
  return (
    <Link href={href} className="brand" aria-label="TravelLink — Trang chủ">
      <span className="brand-mark" aria-hidden="true">
        <Compass size={20} />
      </span>
      <span className="brand-wordmark">
        TravelLink<span className="brand-ai">AI</span>
      </span>
    </Link>
  );
}
