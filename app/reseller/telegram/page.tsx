import { redirect } from "next/navigation";
import { getResellerAccess } from "@/src/lib/reseller/server";
import { ResellerAccessNotice } from "@/src/components/reseller/access-notice";
import { TelegramScheduleManager } from "@/src/components/reseller/telegram-schedule-manager";
import type {
  TelegramCampaignOption,
  TelegramContentOption,
} from "@/src/components/reseller/telegram-schedule-list";
import {
  listResellerScheduledPosts,
  processDueTelegramPostsForReseller,
} from "@/src/lib/telegram/scheduler-service";
import { startTelegramAutoPostWorker } from "@/src/lib/telegram/background-worker";

export const metadata = {
  title: "Lịch đăng tự động Telegram | Cộng tác viên",
};

export const dynamic = "force-dynamic";

function getDefaultChannelMetadata() {
  const defaultChannel = process.env.TELEGRAM_CHANNEL_ID?.trim() || "";
  const botConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());

  let defaultChannelHint: string | null = null;
  if (defaultChannel) {
    if (defaultChannel.startsWith("@")) {
      defaultChannelHint = defaultChannel;
    } else if (defaultChannel.length > 7) {
      defaultChannelHint = `${defaultChannel.slice(0, 4)}••••${defaultChannel.slice(-4)}`;
    } else {
      defaultChannelHint = "Đã cấu hình";
    }
  }

  return {
    defaultChannelConfigured: Boolean(defaultChannel),
    defaultChannelHint,
    botConfigured,
  };
}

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

  startTelegramAutoPostWorker();

  if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    try {
      await processDueTelegramPostsForReseller(access.client, access.resellerId, {
        limit: 5,
      });
    } catch {
      // Never block initial page render if sweep fails
    }
  }

  const [scheduleResult, campaignsResult, contentsResult, linksResult] =
    await Promise.all([
      listResellerScheduledPosts(access.client, access.resellerId, {
        limit: 100,
      }),
      access.client
        .from("campaigns")
        .select("id,name,product_id,target_location,commission_rate")
        .eq("status", "active")
        .not("product_id", "is", null)
        .order("name", { ascending: true }),
      access.client
        .from("contents")
        .select("id,campaign_id,reseller_id,persona,hook,caption,cta,video_url")
        .eq("status", "approved")
        .or(`reseller_id.is.null,reseller_id.eq.${access.resellerId}`)
        .order("created_at", { ascending: false }),
      access.client
        .from("affiliate_links")
        .select("campaign_id,product_id,unique_code,short_url")
        .eq("reseller_id", access.resellerId)
        .eq("is_active", true),
    ]);

  const contentsByCampaign = new Map<string, TelegramContentOption[]>();
  for (const row of contentsResult.data ?? []) {
    if (!row.campaign_id) continue;
    const list = contentsByCampaign.get(row.campaign_id) ?? [];
    list.push({
      id: row.id,
      persona: row.persona,
      hook: row.hook,
      caption: row.caption,
      cta: row.cta,
      videoUrl: row.video_url,
    });
    contentsByCampaign.set(row.campaign_id, list);
  }

  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  const linkMap = new Map<string, string>();
  for (const link of linksResult.data ?? []) {
    if (!link.campaign_id || !link.product_id) continue;
    const shortUrl =
      link.short_url?.trim() ||
      (link.unique_code
        ? appUrl
          ? `${appUrl}/r/${link.unique_code}`
          : `/r/${link.unique_code}`
        : "");
    if (shortUrl) {
      linkMap.set(`${link.campaign_id}:${link.product_id}`, shortUrl);
    }
  }

  const campaignOptions: TelegramCampaignOption[] = [];
  for (const campaign of campaignsResult.data ?? []) {
    if (!campaign.product_id) continue;
    const contents = contentsByCampaign.get(campaign.id) ?? [];
    if (contents.length === 0) continue;

    campaignOptions.push({
      campaignId: campaign.id,
      campaignName: campaign.name,
      productId: campaign.product_id,
      targetLocation: campaign.target_location,
      commissionRate: campaign.commission_rate,
      affiliateShortUrl:
        linkMap.get(`${campaign.id}:${campaign.product_id}`) ?? null,
      contents,
    });
  }

  campaignOptions.sort((a, b) => {
    if (Boolean(a.affiliateShortUrl) !== Boolean(b.affiliateShortUrl)) {
      return a.affiliateShortUrl ? -1 : 1;
    }
    return a.campaignName < b.campaignName
      ? -1
      : a.campaignName > b.campaignName
        ? 1
        : 0;
  });

  const envMeta = getDefaultChannelMetadata();

  return (
    <TelegramScheduleManager
      initialItems={scheduleResult.ok ? scheduleResult.items : []}
      initialError={scheduleResult.ok ? null : scheduleResult.error}
      campaignOptions={campaignOptions}
      defaultChannelConfigured={envMeta.defaultChannelConfigured}
      defaultChannelHint={envMeta.defaultChannelHint}
      botConfigured={envMeta.botConfigured}
    />
  );
}
