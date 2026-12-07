import { NextResponse } from "next/server";
import { createAdminClient } from "@/src/lib/supabase/admin";
import { generateVoucherCode } from "@/src/lib/reseller/tracking-cta";
import {
  RESELLER_VOUCHER_RE,
  isRejectedVoucherKeyword,
  isSyntacticallyValidVoucherInput,
  normalizeVoucherCode,
  validateVoucherCodeLocally,
} from "@/src/lib/storefront/voucher";

const UUID_RE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    code?: unknown;
    campaignId?: unknown;
  };

  const normalized = normalizeVoucherCode(body?.code);
  if (!normalized) {
    return NextResponse.json(
      { valid: false, error: "Vui lòng nhập mã voucher." },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }

  if (
    isRejectedVoucherKeyword(normalized) ||
    !isSyntacticallyValidVoucherInput(normalized)
  ) {
    return NextResponse.json(
      {
        valid: false,
        error: "Mã voucher không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại.",
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }

  const localPlatformCheck = validateVoucherCodeLocally(normalized, {
    allowUnverifiedResellerPattern: false,
  });
  if (localPlatformCheck.valid) {
    return NextResponse.json(localPlatformCheck, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  }

  try {
    const adminClient = createAdminClient();

    // 1. Check active affiliate short-code / unique_code
    const { data: affiliateRow, error: affiliateError } = await adminClient
      .from("affiliate_links")
      .select("reseller_id, unique_code")
      .ilike("unique_code", normalized)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

    if (!affiliateError && affiliateRow?.reseller_id) {
      return NextResponse.json(
        {
          valid: true,
          voucher: {
            code: normalized,
            discountPercent: 5,
            resellerId: affiliateRow.reseller_id,
            label: `Mã đối tác ${normalized} (-5%)`,
          },
          message: `Áp dụng mã đối tác ${normalized} thành công — giảm 5%!`,
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    let dbHadQueryError = Boolean(affiliateError);

    // 2. Match reseller voucher pattern (`CAMP-RESL`) against campaigns × resellers
    if (RESELLER_VOUCHER_RE.test(normalized)) {
      const requestedCampaignId =
        typeof body?.campaignId === "string" &&
        UUID_RE.test(body.campaignId.trim())
          ? body.campaignId.trim()
          : null;

      let campaignsQuery = adminClient
        .from("campaigns")
        .select("id, name")
        .limit(50);
      if (requestedCampaignId) {
        campaignsQuery = campaignsQuery.eq("id", requestedCampaignId);
      }

      const [campaignsRes, resellersRes] = await Promise.all([
        campaignsQuery,
        adminClient.from("resellers").select("id").limit(100),
      ]);

      if (campaignsRes.error || resellersRes.error) {
        dbHadQueryError = true;
      } else {
        const campaigns = campaignsRes.data ?? [];
        const resellers = resellersRes.data ?? [];
        for (const campaign of campaigns) {
          for (const reseller of resellers) {
            if (generateVoucherCode(campaign.name, reseller.id) === normalized) {
              return NextResponse.json(
                {
                  valid: true,
                  voucher: {
                    code: normalized,
                    discountPercent: 5,
                    resellerId: reseller.id,
                    label: `Mã đối tác ${normalized} (-5%)`,
                  },
                  message: `Áp dụng mã đối tác ${normalized} thành công — giảm 5%!`,
                },
                { status: 200, headers: NO_STORE_HEADERS },
              );
            }
          }
        }
      }
    }

    if (dbHadQueryError) {
      return NextResponse.json(
        validateVoucherCodeLocally(normalized, {
          allowUnverifiedResellerPattern: true,
        }),
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      {
        valid: false,
        error: "Mã voucher không tồn tại hoặc đã hết hạn. Vui lòng kiểm tra lại.",
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      validateVoucherCodeLocally(normalized, {
        allowUnverifiedResellerPattern: true,
      }),
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }
}
