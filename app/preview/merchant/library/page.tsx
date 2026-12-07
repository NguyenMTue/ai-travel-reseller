import { redirect } from "next/navigation";
import { LibraryShell } from "@/src/components/merchant/library-shell";
import { isPreviewRoutesEnabled } from "@/src/lib/preview-mode";
export const metadata={title:"Mô phỏng Merchant Media Library",robots:{index:false,follow:false}};
export const viewport = { viewportFit: "cover" };
export default async function MediaPreviewPage(){
  if (!isPreviewRoutesEnabled()) redirect("/login?next=/merchant/library");
  const {MediaLibraryPreview}=await import("./preview");
  return <LibraryShell preview><MediaLibraryPreview /></LibraryShell>;
}
