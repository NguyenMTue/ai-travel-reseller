"use client";

import { useState, useEffect, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, Wallet, X } from "lucide-react";
import { formatWalletMoney } from "@/src/lib/reseller/wallet";
import styles from "./payout-modal.module.css";

export const MIN_PAYOUT_AMOUNT = 100_000;

export interface SavedBankAccount {
  bankName: string;
  accountNumber: string;
  accountName: string;
}

export interface PayoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableBalance: number;
  pendingPayoutBalance?: number;
  pendingPayoutCount?: number;
  resellerId?: string;
  lastBankAccount?: SavedBankAccount | null;
  onSuccess?: () => void;
}

const VIETNAM_BANKS = [
  "Vietcombank (Ngân hàng Ngoại thương Việt Nam)",
  "Techcombank (Ngân hàng Kỹ thương Việt Nam)",
  "MB Bank (Ngân hàng Quân đội)",
  "ACB (Ngân hàng Á Châu)",
  "BIDV (Ngân hàng Đầu tư và Phát triển)",
  "VietinBank (Ngân hàng Công thương Việt Nam)",
  "VPBank (Ngân hàng Việt Nam Thịnh Vượng)",
  "TPBank (Ngân hàng Tiên Phong)",
  "Sacombank (Ngân hàng Sài Gòn Thương Tín)",
  "VIB (Ngân hàng Quốc tế)",
  "HDBank (Ngân hàng Phát triển TP.HCM)",
  "MSB (Ngân hàng Hàng Hải)",
  "Ngân hàng số Timo / Cake / ZaloPay",
];

function getBankStorageKey(resellerId?: string): string {
  return `travellink:last-payout-bank:${resellerId || "default"}`;
}

function readSavedBankFromStorage(resellerId?: string): SavedBankAccount | null {
  try {
    const raw = window.localStorage.getItem(getBankStorageKey(resellerId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedBankAccount>;
    if (
      typeof parsed.bankName === "string" &&
      parsed.bankName.trim() &&
      typeof parsed.accountNumber === "string" &&
      parsed.accountNumber.trim() &&
      typeof parsed.accountName === "string" &&
      parsed.accountName.trim()
    ) {
      return {
        bankName: parsed.bankName.trim(),
        accountNumber: parsed.accountNumber.trim(),
        accountName: parsed.accountName.trim().toUpperCase(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeSavedBankToStorage(account: SavedBankAccount, resellerId?: string): void {
  try {
    window.localStorage.setItem(getBankStorageKey(resellerId), JSON.stringify(account));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function PayoutModal({
  isOpen,
  onClose,
  availableBalance,
  pendingPayoutBalance = 0,
  pendingPayoutCount = 0,
  resellerId,
  lastBankAccount = null,
  onSuccess,
}: PayoutModalProps) {
  const [bankName, setBankName] = useState(VIETNAM_BANKS[0]);
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [isAutoFilled, setIsAutoFilled] = useState(false);
  const [amount, setAmount] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [successData, setSuccessData] = useState<any>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setIsSuccess(false);
      setSuccessData(null);

      const saved = lastBankAccount ?? readSavedBankFromStorage(resellerId);
      if (saved) {
        setBankName(saved.bankName || VIETNAM_BANKS[0]);
        setAccountNumber(saved.accountNumber);
        setAccountName(saved.accountName.toUpperCase());
        setIsAutoFilled(true);
      } else {
        setIsAutoFilled(false);
      }
    }
  }, [isOpen, lastBankAccount, resellerId]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && isOpen && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const bankOptions = VIETNAM_BANKS.includes(bankName)
    ? VIETNAM_BANKS
    : [bankName, ...VIETNAM_BANKS];

  const hasPendingPayout = pendingPayoutBalance > 0 || pendingPayoutCount > 0;
  const belowMinimumBalance = availableBalance < MIN_PAYOUT_AMOUNT;
  const parsedAmount = Number(amount);
  const amountValidationHint =
    amount.trim() !== "" && Number.isFinite(parsedAmount)
      ? parsedAmount < MIN_PAYOUT_AMOUNT
        ? `Số tiền nhập chưa đạt mức rút tối thiểu ${formatWalletMoney(MIN_PAYOUT_AMOUNT)}.`
        : parsedAmount > availableBalance
        ? "Số tiền nhập vượt quá số dư khả dụng hiện tại."
        : null
      : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const numAmount = Number(amount);
    if (!numAmount || isNaN(numAmount) || numAmount < MIN_PAYOUT_AMOUNT) {
      setErrorMsg(`Số tiền rút tối thiểu là ${formatWalletMoney(MIN_PAYOUT_AMOUNT)} mỗi lần rút.`);
      return;
    }

    if (numAmount > availableBalance) {
      setErrorMsg("Số tiền rút vượt quá số dư khả dụng hiện tại.");
      return;
    }

    if (!accountNumber.trim() || accountNumber.trim().length < 6) {
      setErrorMsg("Số tài khoản ngân hàng không hợp lệ (tối thiểu 6 chữ số).");
      return;
    }

    if (!accountName.trim() || accountName.trim().length < 2) {
      setErrorMsg("Vui lòng nhập tên chủ tài khoản thụ hưởng.");
      return;
    }

    setIsSubmitting(true);

    const normalizedAccountNumber = accountNumber.trim();
    const normalizedAccountName = accountName.trim().toUpperCase();

    try {
      const response = await fetch("/api/reseller/wallet/payout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bank_name: bankName,
          account_number: normalizedAccountNumber,
          account_name: normalizedAccountName,
          amount: numAmount,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Gửi yêu cầu rút tiền thất bại.");
      }

      writeSavedBankToStorage(
        {
          bankName,
          accountNumber: normalizedAccountNumber,
          accountName: normalizedAccountName,
        },
        resellerId
      );

      setIsSuccess(true);
      setSuccessData(data.data);
      if (onSuccess) {
        onSuccess();
      }
    } catch (err: any) {
      console.error("[PayoutModal] Lỗi gửi yêu cầu rút tiền:", err);
      setErrorMsg(err.message || "Đã xảy ra lỗi. Vui lòng kiểm tra lại kết nối.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function setQuickAmount(val: number) {
    const target = Math.min(val, availableBalance);
    setAmount(target.toString());
  }

  return (
    <div
      className={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="payout-modal-title"
    >
      <div className={styles.modal}>
        <div className={styles.header}>
          <div>
            <h2 id="payout-modal-title">Rút tiền hoa hồng</h2>
            <p>Chuyển hoa hồng khả dụng về tài khoản ngân hàng thụ hưởng.</p>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng cửa sổ rút tiền"
          >
            <X size={20} />
          </button>
        </div>

        <div className={styles.balanceCard}>
          <span className={styles.balanceLabel}>Số dư khả dụng có thể rút</span>
          <span className={styles.balanceValue}>
            {formatWalletMoney(availableBalance)}
          </span>
        </div>

        {hasPendingPayout && (
          <div className={styles.warningBanner} role="status">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <strong>
                Đang có {pendingPayoutCount > 0 ? `${pendingPayoutCount} lệnh rút` : "lệnh rút"} chờ xử lý
                {pendingPayoutBalance > 0 ? ` (${formatWalletMoney(pendingPayoutBalance)})` : ""}
              </strong>
              <p>
                Số tiền đang chờ đối soát đã được trừ khỏi số dư khả dụng. Vui lòng đợi hoàn tất lệnh cũ để tránh tạo giao dịch trùng.
              </p>
            </div>
          </div>
        )}

        {belowMinimumBalance && (
          <div className={styles.warningBanner} role="status">
            <Info size={18} aria-hidden="true" />
            <div>
              <strong>Chưa đạt mức rút tối thiểu ({formatWalletMoney(MIN_PAYOUT_AMOUNT)})</strong>
              <p>
                Quy định hệ thống chỉ hỗ trợ rút tiền từ {formatWalletMoney(MIN_PAYOUT_AMOUNT)} trở lên mỗi lần. Hãy tích lũy thêm hoa hồng để thực hiện rút tiền.
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className={styles.errorBanner} role="alert">
            {errorMsg}
          </div>
        )}

        {isSuccess ? (
          <div className={styles.successBanner} role="status">
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <CheckCircle2 size={24} color="#15803d" />
              <strong>Gửi yêu cầu rút tiền thành công!</strong>
            </div>
            <p style={{ margin: 0, fontSize: "13px" }}>
              Mã yêu cầu: <code>{successData?.id || "REC-NEW"}</code>
              <br />
              Số tiền:{" "}
              <strong>
                {formatWalletMoney(Number(successData?.amount || amount))}
              </strong>
              <br />
              Ngân hàng: {bankName} – {accountNumber} ({accountName.toUpperCase()})
            </p>
            <p style={{ margin: 0, fontSize: "12px", color: "#166534" }}>
              Trạng thái: <strong>Chờ đối soát (pending)</strong>. Tiền sẽ được
              chuyển khoản trong vòng 24 giờ làm việc.
            </p>
            <div style={{ marginTop: "12px", textAlign: "right" }}>
              <button
                type="button"
                className={styles.submitBtn}
                onClick={onClose}
              >
                Hoàn tất
              </button>
            </div>
          </div>
        ) : (
          <form className={styles.form} onSubmit={handleSubmit}>
            {isAutoFilled && (
              <p className={styles.autoFillNote}>
                <Info size={14} aria-hidden="true" />
                <span>
                  Đã tự động điền thông tin tài khoản ngân hàng từ lần rút trước (bạn có thể chỉnh sửa nếu muốn).
                </span>
              </p>
            )}

            <div className={styles.formGroup}>
              <label htmlFor="payout-bank" className={styles.label}>
                Ngân hàng thụ hưởng
              </label>
              <select
                id="payout-bank"
                className={styles.select}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                disabled={isSubmitting}
                required
              >
                {bankOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="payout-account-number" className={styles.label}>
                Số tài khoản ngân hàng
              </label>
              <input
                id="payout-account-number"
                type="text"
                className={styles.input}
                placeholder="Ví dụ: 1903688888..."
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                disabled={isSubmitting}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="payout-account-name" className={styles.label}>
                Tên chủ tài khoản (Viết in hoa không dấu)
              </label>
              <input
                id="payout-account-name"
                type="text"
                className={styles.input}
                placeholder="Ví dụ: NGUYEN VAN A"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value.toUpperCase())}
                disabled={isSubmitting}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="payout-amount" className={styles.label}>
                Số tiền muốn rút (VNĐ)
              </label>
              <input
                id="payout-amount"
                type="number"
                min={MIN_PAYOUT_AMOUNT}
                max={availableBalance}
                step={10000}
                className={styles.input}
                placeholder="Tối thiểu 100.000 VNĐ"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                disabled={isSubmitting || belowMinimumBalance}
                required
              />
              <p className={styles.ruleHint}>
                Quy định: Số tiền rút tối thiểu là <strong>100.000 VNĐ/lần</strong> để hạn chế giao dịch nhỏ lẻ.
              </p>
              {amountValidationHint && (
                <p className={styles.inlineWarning} role="alert">
                  {amountValidationHint}
                </p>
              )}

              <div className={styles.quickAmounts}>
                <button
                  type="button"
                  className={styles.quickBtn}
                  disabled={belowMinimumBalance || availableBalance < 200000 || isSubmitting}
                  onClick={() => setQuickAmount(200000)}
                >
                  200.000đ
                </button>
                <button
                  type="button"
                  className={styles.quickBtn}
                  disabled={belowMinimumBalance || availableBalance < 500000 || isSubmitting}
                  onClick={() => setQuickAmount(500000)}
                >
                  500.000đ
                </button>
                <button
                  type="button"
                  className={styles.quickBtn}
                  disabled={belowMinimumBalance || availableBalance < 1000000 || isSubmitting}
                  onClick={() => setQuickAmount(1000000)}
                >
                  1.000.000đ
                </button>
                <button
                  type="button"
                  className={styles.quickBtn}
                  disabled={belowMinimumBalance || isSubmitting}
                  onClick={() => setQuickAmount(availableBalance)}
                >
                  Rút toàn bộ
                </button>
              </div>
            </div>

            <div className={styles.actions}>
              <button
                type="button"
                className={styles.cancelBtn}
                onClick={onClose}
                disabled={isSubmitting}
              >
                Hủy bỏ
              </button>
              <button
                type="submit"
                className={styles.submitBtn}
                disabled={isSubmitting || belowMinimumBalance}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Đang gửi yêu cầu...
                  </>
                ) : (
                  <>
                    <Wallet size={16} />
                    Xác nhận rút tiền
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
