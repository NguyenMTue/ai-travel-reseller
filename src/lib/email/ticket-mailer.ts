import dns from "node:dns";
import nodemailer from "nodemailer";
import QRCode from "qrcode";
import { formatPrice } from "../storefront/format.ts";
import { BLOCKED_EMAIL_DOMAINS, isValidEmailSyntax } from "./email-syntax.ts";

export { BLOCKED_EMAIL_DOMAINS, isValidEmailSyntax };

export type EmailValidationFailureReason =
  | "empty"
  | "invalid_format"
  | "disposable_or_placeholder"
  | "invalid_domain";

export type EmailValidationResult =
  | { valid: true; normalizedEmail: string; mxVerified: boolean }
  | { valid: false; reason: EmailValidationFailureReason; message: string };

export type TicketEmailPayload = {
  orderId: string;
  ticketCode: string;
  qrPayload: string;
  packageName: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  amount: number;
  travelDate?: string | null;
  adultCount?: number | null;
  childCount?: number | null;
  merchantName?: string | null;
  merchantHotline?: string | null;
  merchantEmail?: string | null;
  entryInstructions?: string | null;
};

export type EmailDeliverySkippedReason =
  | EmailValidationFailureReason
  | "provider_not_configured"
  | "send_failed";

export type EmailDeliveryResult = {
  attempted: boolean;
  sent: boolean;
  provider?: "apps_script" | "resend" | "smtp";
  recipient: string | null;
  messageId?: string;
  skippedReason?: EmailDeliverySkippedReason;
  message: string;
};

export type EmailDeliverabilityOptions = {
  verifyMx?: boolean;
  resolveMxFn?: (
    domain: string,
  ) => Promise<Array<{ exchange: string; priority: number }>>;
  resolve4Fn?: (domain: string) => Promise<string[]>;
  timeoutMs?: number;
};

export type SmtpMailParams = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  qrBuffer?: Buffer;
};

export type TicketEmailDeps = EmailDeliverabilityOptions & {
  fetchImpl?: typeof fetch;
  smtpSendFn?: (mail: SmtpMailParams) => Promise<{ messageId?: string }>;
};

const QR_CONTENT_ID = "travellink-eticket-qr";

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function withDnsTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error("DNS lookup timed out") as Error & { code?: string };
      err.code = "ETIMEOUT";
      reject(err);
    }, timeoutMs);
    timer.unref?.();
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

function getDnsErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    return String((error as { code?: unknown }).code ?? "").toUpperCase();
  }
  return "";
}

function isPermanentDomainAbsenceError(code: string): boolean {
  return code === "ENOTFOUND" || code === "ENODATA" || code === "ENOENT";
}

export async function validateDeliverableEmail(
  rawEmail: string | null | undefined,
  options?: EmailDeliverabilityOptions,
): Promise<EmailValidationResult> {
  const trimmed = typeof rawEmail === "string" ? rawEmail.trim() : "";
  if (!trimmed) {
    return {
      valid: false,
      reason: "empty",
      message: "Khách hàng không cung cấp địa chỉ email.",
    };
  }

  if (!isValidEmailSyntax(trimmed)) {
    return {
      valid: false,
      reason: "invalid_format",
      message: "Định dạng email không hợp lệ.",
    };
  }

  const atIdx = trimmed.indexOf("@");
  const localPart = trimmed.slice(0, atIdx);
  const domainLower = trimmed.slice(atIdx + 1).toLowerCase();
  const normalizedEmail = `${localPart}@${domainLower}`;

  if (
    BLOCKED_EMAIL_DOMAINS.has(domainLower) ||
    domainLower.endsWith(".invalid") ||
    domainLower.endsWith(".local") ||
    domainLower.endsWith(".localhost")
  ) {
    return {
      valid: false,
      reason: "disposable_or_placeholder",
      message:
        "Vui lòng nhập email thật để nhận vé điện tử (không dùng email mẫu hoặc email tạm).",
    };
  }

  if (options?.verifyMx === false) {
    return { valid: true, normalizedEmail, mxVerified: false };
  }

  const timeoutMs =
    typeof options?.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : 3000;
  const resolveMxFn =
    options?.resolveMxFn ??
    ((domain: string) => dns.promises.resolveMx(domain));
  const resolve4Fn =
    options?.resolve4Fn ?? ((domain: string) => dns.promises.resolve4(domain));

  try {
    const mxRecords = await withDnsTimeout(resolveMxFn(domainLower), timeoutMs);
    const hasExchange = Array.isArray(mxRecords)
      ? mxRecords.some((rec) => Boolean(rec?.exchange?.trim()))
      : false;
    if (hasExchange) {
      return { valid: true, normalizedEmail, mxVerified: true };
    }
  } catch (mxError: unknown) {
    const code = getDnsErrorCode(mxError);
    if (!isPermanentDomainAbsenceError(code)) {
      return { valid: true, normalizedEmail, mxVerified: false };
    }
  }

  // Fallback RFC 5321: một số domain hợp lệ chỉ có bản ghi A (không có MX)
  try {
    const aRecords = await withDnsTimeout(resolve4Fn(domainLower), timeoutMs);
    if (Array.isArray(aRecords) && aRecords.length > 0) {
      return { valid: true, normalizedEmail, mxVerified: true };
    }
    return {
      valid: false,
      reason: "invalid_domain",
      message: "Tên miền email không tồn tại hoặc không nhận thư.",
    };
  } catch (aError: unknown) {
    const code = getDnsErrorCode(aError);
    if (isPermanentDomainAbsenceError(code)) {
      return {
        valid: false,
        reason: "invalid_domain",
        message: "Tên miền email không tồn tại hoặc không nhận thư.",
      };
    }
    return { valid: true, normalizedEmail, mxVerified: false };
  }
}

export function buildTicketEmailContent(payload: TicketEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const merchantName =
    payload.merchantName?.trim() || "TravelLink AI & Đối tác chính hãng";
  const amountText = `${formatPrice(payload.amount)} ₫`;
  const guestSummaryParts: string[] = [];
  if (typeof payload.adultCount === "number" && payload.adultCount > 0) {
    guestSummaryParts.push(`${payload.adultCount} người lớn`);
  }
  if (typeof payload.childCount === "number" && payload.childCount > 0) {
    guestSummaryParts.push(`${payload.childCount} trẻ em`);
  }
  const guestSummary =
    guestSummaryParts.length > 0 ? guestSummaryParts.join(", ") : "Theo đơn đặt";

  const travelDateText = payload.travelDate?.trim() || "Theo lịch đã xác nhận";
  const entryNote =
    payload.entryInstructions?.trim() ||
    "Quý khách vui lòng xuất trình mã QR vé điện tử bên dưới tại cổng soát vé để quét mã vào tham quan trực tiếp.";

  const cleanSubjectCode = payload.ticketCode.replace(/[\r\n]+/g, " ").trim();
  const cleanSubjectOrder = payload.orderId.replace(/[\r\n]+/g, " ").trim();
  const subject = `[TravelLink E-Ticket] Vé điện tử ${cleanSubjectCode} • Đơn ${cleanSubjectOrder}`;

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px;background-color:#f4f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
    <tr>
      <td style="background-color:#204e4c;padding:24px 28px;color:#ffffff;">
        <p style="margin:0 0 6px 0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#cde4e0;">Vé điện tử chính hãng (E-Ticket)</p>
        <h1 style="margin:0;font-size:20px;line-height:1.35;color:#ffffff;">Xác nhận đặt vé thành công</h1>
        <p style="margin:6px 0 0 0;font-size:13px;color:#e2f1ef;">Đơn vị phát hành: ${escapeHtml(merchantName)}</p>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 28px;">
        <p style="margin:0 0 16px 0;font-size:15px;line-height:1.5;">
          Xin chào <strong>${escapeHtml(payload.customerName)}</strong>,<br />
          Đơn hàng của bạn đã được xác nhận thanh toán thành công. Dưới đây là mã vé điện tử dùng để quét tại cổng:
        </p>

        <div style="text-align:center;background:#faf9f5;border:1px dashed #94a3b8;border-radius:14px;padding:20px 16px;margin:0 0 20px 0;">
          <p style="margin:0 0 4px 0;font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#475569;">Mã vé điện tử</p>
          <p style="margin:0 0 14px 0;font-family:'Courier New',monospace;font-size:24px;font-weight:700;letter-spacing:0.06em;color:#204e4c;">${escapeHtml(payload.ticketCode)}</p>
          <img src="cid:${QR_CONTENT_ID}" alt="Mã QR vé điện tử ${escapeHtml(payload.ticketCode)}" width="200" height="200" style="display:block;margin:0 auto 10px auto;border:1px solid #e2e8f0;border-radius:10px;background:#ffffff;padding:8px;" />
          <p style="margin:0;font-size:12px;font-weight:600;color:#475569;">QUÉT MÃ QR TẠI CỔNG VÀO</p>
        </div>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;font-size:14px;margin:0 0 20px 0;">
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#64748b;width:38%;">Mã đơn hàng</td>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;font-weight:600;color:#0f172a;">${escapeHtml(payload.orderId)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#64748b;">Gói vé</td>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;font-weight:600;color:#0f172a;">${escapeHtml(payload.packageName)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#64748b;">Ngày tham quan</td>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#0f172a;">${escapeHtml(travelDateText)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#64748b;">Số lượng khách</td>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#0f172a;">${escapeHtml(guestSummary)}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#64748b;">Số điện thoại</td>
            <td style="padding:8px 0;border-bottom:1px solid #f1f5f9;color:#0f172a;">${escapeHtml(payload.customerPhone)}</td>
          </tr>
          <tr>
            <td style="padding:10px 0;color:#64748b;">Tổng thanh toán</td>
            <td style="padding:10px 0;font-weight:700;font-size:16px;color:#bd6840;">${escapeHtml(amountText)}</td>
          </tr>
        </table>

        <div style="background:#f8fafc;border-radius:10px;padding:14px 16px;font-size:13px;line-height:1.5;color:#334155;">
          <strong style="display:block;margin-bottom:4px;color:#0f172a;">Hướng dẫn sử dụng vé:</strong>
          ${escapeHtml(entryNote)}
          ${
            payload.merchantHotline || payload.merchantEmail
              ? `<p style="margin:8px 0 0 0;color:#475569;">Hỗ trợ ${escapeHtml(merchantName)}: ${
                  payload.merchantHotline
                    ? `Hotline <strong>${escapeHtml(payload.merchantHotline)}</strong>`
                    : ""
                }${
                  payload.merchantHotline && payload.merchantEmail ? " • " : ""
                }${
                  payload.merchantEmail
                    ? `Email ${escapeHtml(payload.merchantEmail)}`
                    : ""
                }</p>`
              : ""
          }
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textLines = [
    `XÁC NHẬN ĐẶT VÉ THÀNH CÔNG - ${merchantName}`,
    `Xin chào ${payload.customerName},`,
    "",
    `Mã vé điện tử (E-Ticket): ${payload.ticketCode}`,
    `Mã đơn hàng: ${payload.orderId}`,
    `Gói vé: ${payload.packageName}`,
    `Ngày tham quan: ${travelDateText}`,
    `Số lượng khách: ${guestSummary}`,
    `Số điện thoại: ${payload.customerPhone}`,
    `Tổng thanh toán: ${amountText}`,
    "",
    `Hướng dẫn sử dụng vé: ${entryNote}`,
    payload.merchantHotline ? `Hotline hỗ trợ: ${payload.merchantHotline}` : "",
    payload.merchantEmail ? `Email hỗ trợ: ${payload.merchantEmail}` : "",
  ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

  return {
    subject,
    html,
    text: textLines.join("\n"),
  };
}

async function generateQrPngBuffer(qrPayload: string): Promise<Buffer | undefined> {
  try {
    return await QRCode.toBuffer(qrPayload, {
      width: 280,
      margin: 2,
      type: "png",
    });
  } catch {
    return undefined;
  }
}

function extractSenderDisplayName(fromHeader: string): string {
  const trimmed = fromHeader.trim();
  const angleIdx = trimmed.indexOf("<");
  if (angleIdx > 0) {
    const rawName = trimmed
      .slice(0, angleIdx)
      .trim()
      .replace(/^["']+|["']+$/g, "")
      .trim();
    if (rawName) return rawName;
  }
  return "TravelLink AI";
}

function isValidHttpsWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function resolveSmtpConfig() {
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = process.env.SMTP_PASS?.trim() || "";
  if (!user || !pass) {
    return null;
  }
  const explicitHost = process.env.SMTP_HOST?.trim() || "";
  const host =
    explicitHost ||
    (user.toLowerCase().endsWith("@gmail.com") ? "smtp.gmail.com" : "");
  if (!host) {
    return null;
  }
  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 465;
  const secureEnv = process.env.SMTP_SECURE?.trim().toLowerCase();
  const secure = secureEnv ? secureEnv !== "false" : port === 465;
  const from = process.env.EMAIL_FROM?.trim() || user;

  return { host, port, secure, user, pass, from };
}

export async function sendTicketConfirmationEmail(
  payload: TicketEmailPayload,
  deps?: TicketEmailDeps,
): Promise<EmailDeliveryResult> {
  const rawRecipient =
    typeof payload.customerEmail === "string"
      ? payload.customerEmail.trim()
      : "";

  const validation = await validateDeliverableEmail(rawRecipient, deps);
  if (!validation.valid) {
    return {
      attempted: false,
      sent: false,
      recipient: rawRecipient || null,
      skippedReason: validation.reason,
      message: validation.message,
    };
  }

  const recipient = validation.normalizedEmail;
  const gmailWebhookUrl = process.env.GMAIL_WEBHOOK_URL?.trim() || "";
  const gmailWebhookSecret = process.env.GMAIL_WEBHOOK_SECRET?.trim() || "";
  const resendApiKey = process.env.RESEND_API_KEY?.trim() || "";
  const smtpConfig = resolveSmtpConfig();

  if (
    !gmailWebhookUrl &&
    !resendApiKey &&
    !deps?.smtpSendFn &&
    !smtpConfig
  ) {
    return {
      attempted: false,
      sent: false,
      recipient,
      skippedReason: "provider_not_configured",
      message:
        "Chưa cấu hình GMAIL_WEBHOOK_URL, SMTP hoặc RESEND_API_KEY trên máy chủ.",
    };
  }

  const { subject, html, text } = buildTicketEmailContent(payload);
  const qrBuffer = await generateQrPngBuffer(payload.qrPayload);
  const safeCode =
    payload.ticketCode.replace(/[^a-z0-9_-]/gi, "") || "eticket";

  if (gmailWebhookUrl) {
    if (!isValidHttpsWebhookUrl(gmailWebhookUrl)) {
      console.warn("[TICKET_EMAIL_APPS_SCRIPT_FAIL]", {
        reason: "Invalid webhook URL (HTTPS required)",
      });
      return {
        attempted: true,
        sent: false,
        provider: "apps_script",
        recipient,
        skippedReason: "send_failed",
        message: "Không thể gửi email xác nhận lúc này.",
      };
    }

    const fetchImpl = deps?.fetchImpl ?? fetch;
    const senderName = extractSenderDisplayName(
      process.env.EMAIL_FROM?.trim() || "",
    );

    try {
      const response = await fetchImpl(gmailWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        redirect: "follow",
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          secret: gmailWebhookSecret || undefined,
          to: recipient,
          subject,
          html,
          text,
          senderName,
          qrBase64: qrBuffer ? qrBuffer.toString("base64") : undefined,
          qrFilename: `${safeCode}.png`,
          qrContentId: QR_CONTENT_ID,
        }),
      });

      const rawText = await response.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        body = null;
      }

      if (!response.ok || !body || body.ok !== true) {
        console.warn("[TICKET_EMAIL_APPS_SCRIPT_FAIL]", {
          status: response.status,
          detail:
            typeof body?.error === "string"
              ? body.error
              : "Unexpected response from Apps Script webhook",
        });
        return {
          attempted: true,
          sent: false,
          provider: "apps_script",
          recipient,
          skippedReason: "send_failed",
          message: "Không thể gửi email xác nhận lúc này.",
        };
      }

      return {
        attempted: true,
        sent: true,
        provider: "apps_script",
        recipient,
        messageId:
          typeof body.messageId === "string" ? body.messageId : undefined,
        message: `Đã gửi vé điện tử (E-Ticket) tới email ${recipient}.`,
      };
    } catch (err: unknown) {
      console.warn(
        "[TICKET_EMAIL_APPS_SCRIPT_ERROR]",
        err instanceof Error ? err.message : "Network failure",
      );
      return {
        attempted: true,
        sent: false,
        provider: "apps_script",
        recipient,
        skippedReason: "send_failed",
        message: "Không thể gửi email xác nhận lúc này.",
      };
    }
  }

  if (resendApiKey) {
    const fetchImpl = deps?.fetchImpl ?? fetch;
    const from =
      process.env.EMAIL_FROM?.trim() || "TravelLink AI <onboarding@resend.dev>";

    try {
      const response = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [recipient],
          subject,
          html,
          text,
          attachments: qrBuffer
            ? [
                {
                  filename: `${safeCode}.png`,
                  content: qrBuffer.toString("base64"),
                  content_type: "image/png",
                  content_id: QR_CONTENT_ID,
                },
              ]
            : undefined,
        }),
      });

      const body = (await response.json().catch(() => null)) as {
        id?: string;
        message?: string;
      } | null;

      if (!response.ok) {
        console.warn("[TICKET_EMAIL_RESEND_FAIL]", {
          status: response.status,
          detail: body?.message || "Resend API rejected request",
        });
        return {
          attempted: true,
          sent: false,
          provider: "resend",
          recipient,
          skippedReason: "send_failed",
          message: "Không thể gửi email xác nhận lúc này.",
        };
      }

      return {
        attempted: true,
        sent: true,
        provider: "resend",
        recipient,
        messageId: typeof body?.id === "string" ? body.id : undefined,
        message: `Đã gửi vé điện tử (E-Ticket) tới email ${recipient}.`,
      };
    } catch (err: unknown) {
      console.warn(
        "[TICKET_EMAIL_RESEND_ERROR]",
        err instanceof Error ? err.message : "Network failure",
      );
      return {
        attempted: true,
        sent: false,
        provider: "resend",
        recipient,
        skippedReason: "send_failed",
        message: "Không thể gửi email xác nhận lúc này.",
      };
    }
  }

  try {
    const from =
      smtpConfig?.from ||
      process.env.EMAIL_FROM?.trim() ||
      "TravelLink AI <noreply@travellink.local>";

    if (deps?.smtpSendFn) {
      const result = await deps.smtpSendFn({
        from,
        to: recipient,
        subject,
        html,
        text,
        qrBuffer,
      });
      return {
        attempted: true,
        sent: true,
        provider: "smtp",
        recipient,
        messageId: result?.messageId,
        message: `Đã gửi vé điện tử (E-Ticket) tới email ${recipient}.`,
      };
    }

    const transporter = nodemailer.createTransport({
      host: smtpConfig!.host,
      port: smtpConfig!.port,
      secure: smtpConfig!.secure,
      auth: {
        user: smtpConfig!.user,
        pass: smtpConfig!.pass,
      },
      connectionTimeout: 8_000,
      greetingTimeout: 8_000,
      socketTimeout: 10_000,
    });

    const info = await transporter.sendMail({
      from,
      to: recipient,
      subject,
      html,
      text,
      attachments: qrBuffer
        ? [
            {
              filename: `${safeCode}.png`,
              content: qrBuffer,
              cid: QR_CONTENT_ID,
              contentType: "image/png",
            },
          ]
        : [],
    });

    return {
      attempted: true,
      sent: true,
      provider: "smtp",
      recipient,
      messageId: info.messageId,
      message: `Đã gửi vé điện tử (E-Ticket) tới email ${recipient}.`,
    };
  } catch (err: unknown) {
    console.warn(
      "[TICKET_EMAIL_SMTP_ERROR]",
      err instanceof Error ? err.message : "SMTP send error",
    );
    return {
      attempted: true,
      sent: false,
      provider: "smtp",
      recipient,
      skippedReason: "send_failed",
      message: "Không thể gửi email xác nhận lúc này.",
    };
  }
}
