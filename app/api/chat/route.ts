import { NextResponse } from "next/server";
import { z } from "zod";

import {
  answerProductChat,
  answerStorefrontTicketChat,
  InvalidAttributionError,
} from "@/src/lib/ai/chat";

export const runtime = "nodejs";

const POSTGRES_UUID_PATTERN =
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const conversationMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(2_000),
});

const storefrontContextSchema = z.object({
  merchant_slug: z.string().trim().min(1).max(100),
  product_slug: z.string().trim().min(1).max(160),
  selected_package_id: z.string().trim().max(120).nullish(),
  ref_code: z.string().trim().max(120).nullish(),
  campaign_id: z.string().trim().max(120).nullish(),
  product_id: z.string().trim().max(120).nullish(),
  travel_date: z.string().trim().max(32).nullish(),
  adult_count: z.number().int().min(1).max(100).nullish(),
  child_count: z.number().int().min(0).max(100).nullish(),
});

const chatRequestSchema = z
  .object({
    message: z.string().trim().min(1).max(2_000),
    conversation_history: z
      .array(conversationMessageSchema)
      .max(12)
      .default([]),
    attribution_context: z
      .object({
        reseller_id: z.string().trim().regex(POSTGRES_UUID_PATTERN),
        campaign_id: z.string().trim().regex(POSTGRES_UUID_PATTERN),
        product_id: z.string().trim().regex(POSTGRES_UUID_PATTERN),
      })
      .optional(),
    storefront_context: storefrontContextSchema.optional(),
  })
  .refine((data) => Boolean(data.attribution_context || data.storefront_context), {
    message: "Missing attribution_context or storefront_context",
    path: ["storefront_context"],
  });

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = chatRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid chat request",
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  const startTime = Date.now();

  try {
    if (parsed.data.storefront_context) {
      const sf = parsed.data.storefront_context;
      const answer = await answerStorefrontTicketChat({
        message: parsed.data.message,
        conversationHistory: parsed.data.conversation_history,
        storefront: {
          merchantSlug: sf.merchant_slug,
          productSlug: sf.product_slug,
          selectedPackageId: sf.selected_package_id,
          refCode: sf.ref_code,
          campaignId: sf.campaign_id,
          productId: sf.product_id,
          travelDate: sf.travel_date,
          adultCount: sf.adult_count,
          childCount: sf.child_count,
        },
      });

      const durationMs = Date.now() - startTime;

      console.info(
        JSON.stringify({
          tag: "AI_STOREFRONT_CHAT_AUDIT",
          timestamp: new Date().toISOString(),
          merchant_slug: sf.merchant_slug,
          product_slug: sf.product_slug,
          selected_package_id: sf.selected_package_id ?? null,
          question_length: parsed.data.message.length,
          intent_detected: answer.intent_detected,
          ready_to_book: answer.ready_to_book,
          reply_length: answer.reply.length,
          duration_ms: durationMs,
        }),
      );

      return NextResponse.json(answer);
    }

    const attr = parsed.data.attribution_context!;
    const answer = await answerProductChat({
      message: parsed.data.message,
      conversationHistory: parsed.data.conversation_history,
      attribution: attr,
    });

    const durationMs = Date.now() - startTime;

    console.info(
      JSON.stringify({
        tag: "AI_SALES_CHAT_AUDIT",
        timestamp: new Date().toISOString(),
        reseller_id: attr.reseller_id,
        campaign_id: attr.campaign_id,
        product_id: attr.product_id,
        question_length: parsed.data.message.length,
        intent_detected: answer.intent_detected,
        has_checkout_url: Boolean(answer.suggested_checkout_url),
        reply_length: answer.reply.length,
        duration_ms: durationMs,
      }),
    );

    return NextResponse.json(answer);
  } catch (error) {
    const durationMs = Date.now() - startTime;

    console.error(
      JSON.stringify({
        tag: "AI_SALES_CHAT_ERROR",
        timestamp: new Date().toISOString(),
        error: error instanceof Error ? error.message : String(error),
        duration_ms: durationMs,
      }),
    );

    if (error instanceof InvalidAttributionError) {
      return NextResponse.json(
        { error: "Attribution context was not found" },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { error: "Unable to answer this message right now" },
      { status: 500 },
    );
  }
}
