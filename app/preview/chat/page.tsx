import { redirect } from "next/navigation";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
export const metadata = { title: "Mô phỏng Chat Mobile", robots: { index: false, follow: false } };
export default async function ChatPreviewPage() {
  if (!isPreviewRoutesEnabled()) redirect("/chat");
  const { ChatPreview } = await import("./preview");
  return <ChatPreview />;
}
