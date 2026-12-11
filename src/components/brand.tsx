import Link from "next/link";
import { Compass } from "lucide-react";
export function Brand({ href = "/" }: { href?: string } = {}) {
  return (
    <Link href={href} className="brand" aria-label={href === "/" ? "TravelLink — Trang chủ" : "TravelLink AI"}>
      <span className="brand-mark">
        <Compass size={23} />
      </span>
      TravelLink<span className="brand-ai">AI</span>
    </Link>
  );
}
