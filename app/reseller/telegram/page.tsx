import { redirect } from "next/navigation";
import { getResellerAccess } from "@/src/lib/reseller/server";
import { ResellerAccessNotice } from "@/src/components/reseller/access-notice";
import { TelegramScheduleManager } from "@/src/components/reseller/telegram-schedule-manager";
import { listResellerScheduledPosts } from "@/src/lib/telegram/scheduler-service";

export const metadata = {
  title: "Lịch đăng tự động Telegram | Cộng tác viên",
};

export const dynamic = "force-dynamic";

export default async function ResellerTelegramPage() {
  const access = await getResellerAccess();
  if (access.status === "unauthenticated") {
    redirect("/login?next=%2Freseller%2Ftelegram");
  }

  if (access.status !== "allowed") {
    return (
      <ResellerAccessNotice
        status={access.status}
        reason={access.status === "unavailable" ? access.reason : undefined}
        next="/reseller/telegram"
      />
    );
  }

  const result = await listResellerScheduledPosts(
    access.client,
    access.resellerId,
    { limit: 100 }
  );

  return (
    <TelegramScheduleManager
      initialItems={result.ok ? result.items : []}
      initialError={result.ok ? null : result.error}
    />
  );
}
