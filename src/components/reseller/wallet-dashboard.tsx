"use client";

import { useState, useEffect, useCallback } from "react";
import { AlertTriangle, ArrowDownLeft, Clock3, RefreshCw, Wallet } from "lucide-react";
import {
  formatWalletDate,
  formatWalletMoney,
  walletStatus,
  payoutStatus,
  type WalletSummary,
  type PayoutRequestItem,
} from "@/src/lib/reseller/wallet";
import { PayoutModal, type SavedBankAccount } from "./payout-modal";
import { formatIsoDateVN } from "@/src/lib/format-vn";
import styles from "./wallet.module.css";

export function WalletLoading() {
  return (
    <section className={styles.loading} aria-busy="true" aria-label="Đang tải ví hoa hồng">
      <p className="eyebrow">VÍ HOA HỒNG</p>
      <h1>Ví hoa hồng của bạn</h1>
      <p role="status">Đang xác minh phiên và tải dữ liệu ví…</p>
      <div className={styles.skeletons} aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} />
        ))}
      </div>
    </section>
  );
}

export function WalletDashboard({
  wallet,
  refresh,
}: {
  wallet: WalletSummary;
  refresh: () => void;
}) {
  const [isPayoutOpen, setIsPayoutOpen] = useState(false);
  const [payouts, setPayouts] = useState<PayoutRequestItem[]>([]);
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "7d" | "30d">("all");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 5;

  const b = wallet.balances,
    m = wallet.order_metrics;

  const pendingPayouts = payouts.filter(
    (p) => p.status === "pending" || p.status === "processing"
  );
  const pendingPayoutsSum = pendingPayouts.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  );
  const effectivePendingPayoutAmount = Math.max(
    b.pending_payout_balance ?? 0,
    pendingPayoutsSum
  );
  const latestPayout = payouts[0];
  const lastBankAccount: SavedBankAccount | null =
    latestPayout &&
    latestPayout.bank_name &&
    latestPayout.account_number &&
    latestPayout.account_name
      ? {
          bankName: latestPayout.bank_name,
          accountNumber: latestPayout.account_number,
          accountName: latestPayout.account_name,
        }
      : null;

  const filteredCommissions = wallet.recent_commissions.filter((item) => {
    if (dateFilter === "all") return true;
    const itemDate = new Date(item.created_at).getTime();
    if (isNaN(itemDate)) return true;
    const now = Date.now();
    if (dateFilter === "today") {
      const startOfToday = new Date(`${formatIsoDateVN()}T00:00:00+07:00`);
      return itemDate >= startOfToday.getTime();
    }
    if (dateFilter === "7d") {
      return itemDate >= now - 7 * 24 * 60 * 60 * 1000;
    }
    if (dateFilter === "30d") {
      return itemDate >= now - 30 * 24 * 60 * 60 * 1000;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredCommissions.length / PAGE_SIZE));
  const paginatedCommissions = filteredCommissions.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );

  const loadPayouts = useCallback(async () => {
    try {
      const res = await fetch("/api/reseller/wallet/payout");
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data?.payouts) {
          setPayouts(json.data.payouts);
        }
      }
    } catch {
      // Ignored in preview or offline
    }
  }, []);

  useEffect(() => {
    loadPayouts();
  }, [loadPayouts]);

  const handleRefresh = () => {
    refresh();
    loadPayouts();
  };

  return (
    <div className={styles.wallet}>
      <header className={styles.heading}>
        <div>
          <p className="eyebrow">THÀNH QUẢ TỪ NHỮNG KẾT NỐI</p>
          <h1>Ví hoa hồng của bạn</h1>
          <p>Theo dõi thu nhập và các giao dịch hoa hồng được ghi nhận.</p>
        </div>
        <button className={styles.refresh} onClick={handleRefresh}>
          <RefreshCw size={17} aria-hidden="true" /> Tải lại ví
        </button>
      </header>
      <p className={styles.updated}>
        Cập nhật: {formatWalletDate(wallet.last_updated, true)} · Giờ Việt Nam (UTC+7) · Đơn vị: VNĐ
      </p>
      {(pendingPayouts.length > 0 || effectivePendingPayoutAmount > 0) && (
        <div className={styles.pendingPayoutAlert} role="status">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>
              Bạn đang có{" "}
              {pendingPayouts.length > 0
                ? `${pendingPayouts.length} lệnh rút tiền`
                : "lệnh rút tiền"}{" "}
              chờ xử lý ({formatWalletMoney(effectivePendingPayoutAmount)}).
            </strong>
            <p>
              Số tiền này đang được giữ chỗ và đã khấu trừ khỏi số dư khả dụng. Thời gian đối soát dự kiến trong 24 giờ làm việc; vui lòng tránh tạo lệnh rút trùng lặp nếu không cần thiết.
            </p>
          </div>
        </div>
      )}
      <section aria-label="Tóm tắt hoa hồng" className={styles.balances}>
        <article className={styles.earnings}>
          <span className={styles.cardIcon}>
            <Wallet size={24} aria-hidden="true" />
          </span>
          <h2>Tổng thu nhập tích lũy</h2>
          <p className={styles.amount} data-testid="lifetime-earnings">
            {formatWalletMoney(b.lifetime_earnings)}
          </p>
          <p>Hoa hồng đã xác nhận và đã chi trả</p>
        </article>

        <article className={styles.balance}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
            <span className={styles.cardIcon}>
              <ArrowDownLeft size={23} aria-hidden="true" />
            </span>
            <button
              type="button"
              onClick={() => setIsPayoutOpen(true)}
              style={{
                background: "var(--accent-strong)",
                color: "#ffffff",
                border: "none",
                borderRadius: "10px",
                padding: "9px 15px",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                boxShadow: "0 2px 8px rgba(194, 65, 12, 0.24)",
                transition: "all 0.2s ease",
              }}
              aria-label="Rút tiền hoa hồng"
            >
              <Wallet size={15} />
              Rút tiền
            </button>
          </div>
          <h2>Hoa hồng khả dụng</h2>
          <p className={styles.amount} data-testid="available-balance">
            {formatWalletMoney(b.available_balance)}
          </p>
          <p>Các khoản đã được xác nhận</p>
          {b.pending_payout_balance && b.pending_payout_balance > 0 ? (
            <div className={styles.payoutLockedNotice} role="status">
              <Clock3 size={15} />
              <span>Đang giữ chỗ rút: {formatWalletMoney(b.pending_payout_balance)}</span>
            </div>
          ) : null}
        </article>

        <article className={styles.pending}>
          <span className={styles.cardIcon}>
            <Clock3 size={23} aria-hidden="true" />
          </span>
          <h2>Chờ đối soát</h2>
          <p className={styles.amount} data-testid="pending-balance">
            {formatWalletMoney(b.pending_balance)}
          </p>
          <p>Các khoản hoa hồng đang chờ duyệt</p>
        </article>
      </section>

      <dl className={styles.secondary} aria-label="Hoa hồng đã xử lý">
        <div>
          <dt>Đã chi trả</dt>
          <dd>{formatWalletMoney(b.paid_balance)}</dd>
        </div>
        <div>
          <dt>Đã hoàn trả</dt>
          <dd>{formatWalletMoney(b.refunded_balance)}</dd>
        </div>
      </dl>

      <section aria-label="Thống kê đơn hàng" className={styles.orders}>
        <div>
          <h2>Đơn hàng được ghi nhận</h2>
          <p>Tổng quan từ dữ liệu ví hiện tại</p>
        </div>
        <dl>
          <div>
            <dt>Tổng số đơn</dt>
            <dd>{new Intl.NumberFormat("vi-VN").format(m.total_orders)}</dd>
          </div>
          <div>
            <dt>Đã xác nhận / thanh toán</dt>
            <dd>{new Intl.NumberFormat("vi-VN").format(m.confirmed_orders)}</dd>
          </div>
          <div>
            <dt>Đang chờ xử lý</dt>
            <dd>{new Intl.NumberFormat("vi-VN").format(m.pending_orders)}</dd>
          </div>
          <div>
            <dt>Doanh số đơn đã xác nhận / thanh toán</dt>
            <dd className={styles.gmv}>{formatWalletMoney(m.total_gmv)}</dd>
          </div>
        </dl>
      </section>

      {/* Lịch sử yêu cầu rút tiền của Reseller */}
      <section aria-labelledby="payout-history-title" className={styles.payoutSection}>
        <div className={styles.historyHeader}>
          <div>
            <p className="eyebrow">DÒNG TIỀN VỀ TÀI KHOẢN</p>
            <h2 id="payout-history-title">Lịch sử yêu cầu rút tiền</h2>
          </div>
          <span>{payouts.length} yêu cầu được ghi nhận</span>
        </div>
        <p className={styles.historyHelp}>
          Tiền hoa hồng sẽ được chuyển về tài khoản ngân hàng thụ hưởng sau khi đối soát thành công.
        </p>
        {payouts.length === 0 ? (
          <div className={styles.empty}>
            <Wallet size={28} aria-hidden="true" />
            <h3>Chưa có yêu cầu rút tiền nào</h3>
            <p>
              Khi bạn tích lũy đủ từ 100.000 ₫ hoa hồng khả dụng, hãy bấm nút &quot;Rút tiền&quot; ở trên để tạo lệnh chuyển khoản.
            </p>
          </div>
        ) : (
          <ul className={styles.transactions}>
            {payouts.map((item) => {
              const status = payoutStatus(item.status);
              return (
                <li key={item.id} className={styles.transaction}>
                  <div className={styles.transactionTitle}>
                    <h3>{formatWalletMoney(item.amount)}</h3>
                    <span className={styles.badge} data-tone={status.tone}>
                      {status.label}
                    </span>
                  </div>
                  <dl className={styles.transactionMeta}>
                    <div>
                      <dt>Mã yêu cầu</dt>
                      <dd>
                        <code>{item.id.slice(0, 8)}...</code>
                      </dd>
                    </div>
                    <div>
                      <dt>Thời gian tạo (UTC+7)</dt>
                      <dd>{formatWalletDate(item.created_at)}</dd>
                    </div>
                    <div>
                      <dt>Ngân hàng & Số tài khoản</dt>
                      <dd>
                        {item.bank_name.split("(")[0].trim()} · {item.account_number}
                      </dd>
                    </div>
                  </dl>
                  <div className={styles.commission}>
                    <div>
                      <span>Chủ tài khoản thụ hưởng</span>
                      <strong>{item.account_name}</strong>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Lịch sử hoa hồng từ các đơn hàng */}
      <section aria-labelledby="wallet-history-title" className={styles.history}>
        <div className={styles.historyHeader}>
          <div>
            <p className="eyebrow">LỊCH SỬ HOA HỒNG</p>
            <h2 id="wallet-history-title">Những giao dịch gần đây</h2>
          </div>
          <span>{filteredCommissions.length} giao dịch được ghi nhận</span>
        </div>
        <p className={styles.historyHelp}>
          Ngày hiển thị là ngày ghi nhận hoa hồng (UTC+7). Sử dụng bộ lọc và phân trang bên dưới để tra cứu chi tiết.
        </p>

        {/* Thanh chọn khoảng thời gian */}
        <div className={styles.filterBar} role="group" aria-label="Bộ lọc khoảng ngày">
          <span className={styles.filterLabel}>Khoảng ngày:</span>
          <div className={styles.filterGroup}>
            {[
              { id: "all", label: "Tất cả" },
              { id: "today", label: "Hôm nay" },
              { id: "7d", label: "7 ngày qua" },
              { id: "30d", label: "30 ngày qua" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`${styles.filterBtn} ${dateFilter === f.id ? styles.filterBtnActive : ""}`}
                onClick={() => {
                  setDateFilter(f.id as "all" | "today" | "7d" | "30d");
                  setCurrentPage(1);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredCommissions.length === 0 ? (
          <div className={styles.empty}>
            <Wallet size={28} aria-hidden="true" />
            <h3>Chưa có giao dịch hoa hồng trong khoảng thời gian này</h3>
            <p>
              Các khoản hoa hồng được ghi nhận sẽ xuất hiện tại đây khi có đơn hàng thành công từ link tiếp thị của bạn.
            </p>
          </div>
        ) : (
          <>
            <ul className={styles.transactions}>
              {paginatedCommissions.map((item) => {
                const status = walletStatus(item.status);
                return (
                  <li key={item.id} className={styles.transaction}>
                    <div className={styles.transactionTitle}>
                      <h3>{item.campaign_name.trim() || "Chưa có tên chiến dịch"}</h3>
                      <span className={styles.badge} data-tone={status.tone}>
                        {status.label}
                      </span>
                    </div>
                    <dl className={styles.transactionMeta}>
                      <div>
                        <dt>Mã đặt chỗ</dt>
                        <dd>
                          {item.booking_reference.trim() && item.booking_reference !== "N/A"
                            ? item.booking_reference
                            : "Chưa có mã đặt chỗ"}
                        </dd>
                      </div>
                      <div>
                        <dt>Ghi nhận lúc (UTC+7)</dt>
                        <dd>{formatWalletDate(item.created_at)}</dd>
                      </div>
                      <div>
                        <dt>Giá trị đơn hàng</dt>
                        <dd>{formatWalletMoney(item.order_amount)}</dd>
                      </div>
                    </dl>
                    <div className={styles.commission}>
                      <div>
                        <span>Hoa hồng của bạn</span>
                        <strong>{formatWalletMoney(item.net_amount)}</strong>
                      </div>
                      <p>
                        Hoa hồng gộp: {formatWalletMoney(item.gross_amount)}
                        <br />
                        Phí nền tảng: {formatWalletMoney(item.platform_fee)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>

            {totalPages > 1 && (
              <div className={styles.paginationBar} aria-label="Phân trang giao dịch">
                <button
                  type="button"
                  className={styles.pageBtn}
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  ← Trang trước
                </button>
                <span className={styles.pageIndicator}>
                  Trang <strong>{currentPage}</strong> / {totalPages}
                </span>
                <button
                  type="button"
                  className={styles.pageBtn}
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Trang sau →
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <PayoutModal
        isOpen={isPayoutOpen}
        onClose={() => setIsPayoutOpen(false)}
        availableBalance={b.available_balance}
        pendingPayoutBalance={effectivePendingPayoutAmount}
        pendingPayoutCount={pendingPayouts.length}
        resellerId={wallet.reseller_id}
        lastBankAccount={lastBankAccount}
        onSuccess={handleRefresh}
      />
    </div>
  );
}
