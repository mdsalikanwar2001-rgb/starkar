import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  QrCode,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { compressImageFile, formatRelativeTime } from '../lib/media';
import type { AppSettings, SubscriptionPlan, TransactionRecord } from '../lib/types';

type Cycle = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';

const DEFAULT_UPI_QR = './assets/aistudio/IMG_20261224_231400_491ffd59.jpg';

const FALLBACK_CATALOG: SubscriptionPlan[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'For emerging creators discovering STARKAR',
    monthlyPrice: 0,
    quarterlyPrice: 0,
    halfYearlyPrice: 0,
    yearlyPrice: 0,
    currency: 'INR',
    benefits: ['Standard profile & feed', 'Stories & Reels', 'Direct & group messaging', 'Explore discovery'],
    isActive: true,
    sortOrder: 0,
  },
  {
    id: 'plus',
    name: 'STARKAR Plus',
    tagline: 'For creators expanding reach and aesthetics',
    monthlyPrice: 299,
    quarterlyPrice: 799,
    halfYearlyPrice: 1499,
    yearlyPrice: 2699,
    currency: 'INR',
    benefits: ['Custom profile themes', 'Creator Studio analytics', 'Expanded saved collections', 'Priority AI drafts'],
    isActive: true,
    sortOrder: 1,
  },
  {
    id: 'gold',
    name: 'STARKAR Gold',
    tagline: 'For public figures & verified professionals',
    monthlyPrice: 699,
    quarterlyPrice: 1899,
    halfYearlyPrice: 3599,
    yearlyPrice: 6499,
    currency: 'INR',
    benefits: ['Golden Star review eligibility', 'Exclusive champagne themes', 'Advanced audience insights', 'Priority support'],
    isActive: true,
    sortOrder: 2,
  },
  {
    id: 'elite',
    name: 'STARKAR Elite',
    tagline: 'For houses, studios, and global talent',
    monthlyPrice: 1499,
    quarterlyPrice: 4199,
    halfYearlyPrice: 7999,
    yearlyPrice: 14499,
    currency: 'INR',
    benefits: ['All Gold benefits', 'Executive Creator Studio', 'Dedicated moderation liaison', 'Promotional placement tools'],
    isActive: true,
    sortOrder: 3,
  },
];

export function SubscriptionsView() {
  const { profile, firebaseUser } = useAuth();
  const [plans, setPlans] = useState<SubscriptionPlan[]>(FALLBACK_CATALOG);
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const [txs, setTxs] = useState<TransactionRecord[]>([]);
  const [upiQrUrl, setUpiQrUrl] = useState<string>(DEFAULT_UPI_QR);
  const [upiId, setUpiId] = useState<string>('');
  const [banner, setBanner] = useState('');

  // UPI Payment Modal state
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [screenshotUrl, setScreenshotUrl] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getDocs(query(collection(db, 'subscription_plans'), orderBy('sortOrder', 'asc'), limit(10)))
      .then((snap) => {
        if (!snap.empty) {
          setPlans(snap.docs.map((d) => d.data() as SubscriptionPlan).filter((p) => p.isActive));
        }
      })
      .catch(() => {});

    getDoc(doc(db, 'app_settings', 'global'))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as AppSettings;
          if (data.upiQrUrl) setUpiQrUrl(data.upiQrUrl);
          if (data.upiId) setUpiId(data.upiId);
        }
      })
      .catch(() => {});
  }, []);

  // Real-time billing records listener so user immediately sees Admin Accept/Reject
  useEffect(() => {
    if (!profile) return;
    const q = query(
      collection(db, 'transactions'),
      where('userId', '==', profile.uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setTxs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) })));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'transactions');
      },
    );
    return unsub;
  }, [profile]);

  const priceForCycle = (p: SubscriptionPlan) => {
    if (cycle === 'quarterly') return p.quarterlyPrice;
    if (cycle === 'half_yearly') return p.halfYearlyPrice;
    if (cycle === 'yearly') return p.yearlyPrice;
    return p.monthlyPrice;
  };

  const handleScreenshotPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setModalError('');
    try {
      let compressed = await compressImageFile(file, 720, 0.72);
      if (compressed.length > 175000) {
        compressed = await compressImageFile(file, 540, 0.6);
      }
      if (compressed.length > 175000) {
        setModalError('Screenshot is too large. Please upload a smaller cropped screenshot.');
        return;
      }
      setScreenshotUrl(compressed);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to read screenshot.');
    }
  };

  const handleSubmitPaymentProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !selectedPlan) return;
    setModalError('');
    const cleanUtr = utrInput.trim().slice(0, 60);
    if (cleanUtr.length < 6) {
      setModalError('Please enter your valid 12-digit UTR / Transaction ID.');
      return;
    }
    if (!screenshotUrl) {
      setModalError('Please upload your payment screenshot before submitting.');
      return;
    }

    setSubmitting(true);
    const amount = priceForCycle(selectedPlan);
    const reference = `UPI-${Date.now().toString().slice(-6)}-${cleanUtr.slice(-4).toUpperCase()}`;

    try {
      await addDoc(collection(db, 'transactions'), {
        userId: profile.uid,
        userName: (profile.displayName || '').slice(0, 80),
        userUsername: (profile.username || '').slice(0, 30),
        userEmail: (firebaseUser?.email || '').slice(0, 160),
        planId: selectedPlan.id,
        planName: selectedPlan.name.slice(0, 60),
        billingCycle: cycle,
        amount,
        currency: selectedPlan.currency || 'INR',
        paymentMethod: 'upi_qr',
        utrNumber: cleanUtr,
        screenshotUrl,
        status: 'pending_verification',
        reference,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setBanner(
        `Payment proof submitted (UTR: ${cleanUtr}). Admin verification ke baad aapka ${selectedPlan.name} plan activate ho jayega.`,
      );
      setSelectedPlan(null);
      setUtrInput('');
      setScreenshotUrl('');
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Unable to submit payment proof.');
      handleFirestoreError(err, OperationType.CREATE, 'transactions');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = (status: TransactionRecord['status']) => {
    if (status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Approved & Active
        </span>
      );
    }
    if (status === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 text-red-500 font-medium">
          <XCircle className="w-3.5 h-3.5" />
          Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-[#E7C97A] font-medium">
        <Clock className="w-3.5 h-3.5" />
        Pending Admin Approval
      </span>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-semibold">Memberships</h1>
          <p className="text-sm text-neutral-500 mt-1">
            Pay via PhonePe / UPI QR Scanner, upload your screenshot & UTR — plan activates after Admin approval.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-neutral-200/70 dark:bg-[#18181D] rounded-lg self-start">
          {([
            { id: 'monthly', label: 'Monthly' },
            { id: 'quarterly', label: 'Quarterly' },
            { id: 'half_yearly', label: '6 Months' },
            { id: 'yearly', label: 'Yearly' },
          ] as const).map((c) => (
            <button
              key={c.id}
              onClick={() => setCycle(c.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                cycle === c.id
                  ? 'bg-white dark:bg-[#0B0B0E] text-neutral-900 dark:text-[#E7C97A] shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {banner && (
        <div className="p-4 rounded-xl border border-[#C9A24B]/40 bg-[#C9A24B]/10 text-xs leading-relaxed flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#C9A24B] shrink-0 mt-0.5" />
          <span>{banner}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
        {plans.map((plan) => {
          const isCurrent = profile?.subscriptionTier === plan.id;
          const price = priceForCycle(plan);
          return (
            <div
              key={plan.id}
              className={`rounded-2xl border p-6 flex flex-col justify-between bg-white dark:bg-[#111114] ${
                plan.id === 'gold'
                  ? 'border-[#C9A24B]/60'
                  : 'border-neutral-200 dark:border-neutral-800'
              }`}
            >
              <div className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold">{plan.name}</h2>
                  <p className="text-xs text-neutral-500 mt-1">{plan.tagline}</p>
                </div>

                <div className="pt-2">
                  <span className="font-mono text-3xl font-semibold tabular-nums">
                    {price === 0 ? 'Free' : `₹${price.toLocaleString()}`}
                  </span>
                  {price > 0 && (
                    <span className="text-xs text-neutral-500 ml-1.5">/{cycle.replace('_', ' ')}</span>
                  )}
                </div>

                <ul className="space-y-2.5 pt-2 border-t border-neutral-100 dark:border-neutral-800/80">
                  {(plan.benefits || []).map((b, i) => (
                    <li key={i} className="text-xs text-neutral-600 dark:text-neutral-300 flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-[#C9A24B] shrink-0 mt-0.5" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                disabled={isCurrent || plan.id === 'free'}
                onClick={() => {
                  setModalError('');
                  setUtrInput('');
                  setScreenshotUrl('');
                  setSelectedPlan(plan);
                }}
                className={`mt-6 w-full py-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-opacity ${
                  isCurrent
                    ? 'border border-neutral-300 dark:border-neutral-700 text-neutral-500 cursor-default'
                    : plan.id === 'gold' || plan.id === 'elite'
                      ? 'gold-gradient-bg text-[#09090B] hover:opacity-95'
                      : 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 hover:opacity-90'
                }`}
              >
                {isCurrent ? (
                  'Current Plan'
                ) : plan.id === 'free' ? (
                  'Included'
                ) : (
                  <>
                    <QrCode className="w-3.5 h-3.5" />
                    Pay via UPI QR
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Billing History */}
      {txs.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-semibold">Your Payment Requests</h2>
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 text-left">
                <tr>
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Plan</th>
                  <th className="py-3 px-4 font-medium">UTR / Ref</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                {txs.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-3 px-4 text-neutral-500 whitespace-nowrap">{formatRelativeTime(tx.createdAt)}</td>
                    <td className="py-3 px-4 uppercase font-medium">
                      {tx.planName || tx.planId}
                      <span className="text-[10px] text-neutral-500 ml-1 capitalize">
                        ({tx.billingCycle.replace('_', ' ')})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono">{tx.utrNumber || tx.reference || tx.id.slice(0, 10)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">₹{tx.amount.toLocaleString()}</td>
                    <td className="py-3 px-4">
                      <div>{statusBadge(tx.status)}</div>
                      {tx.adminNote && <p className="text-[10px] text-neutral-500 mt-0.5">{tx.adminNote}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* UPI QR Payment Modal */}
      {selectedPlan && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => !submitting && setSelectedPlan(null)}
        >
          <div
            className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111114] border-t sm:border border-neutral-200 dark:border-neutral-800 p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold">Pay with PhonePe / UPI</h2>
                <p className="text-xs text-neutral-500 mt-0.5">
                  {selectedPlan.name} · <span className="capitalize">{cycle.replace('_', ' ')}</span> ·{' '}
                  <strong className="text-[#C9A24B] font-mono">₹{priceForCycle(selectedPlan).toLocaleString()}</strong>
                </p>
              </div>
              <button
                onClick={() => !submitting && setSelectedPlan(null)}
                className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* QR Scanner Card */}
            <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800">
              <div className="w-56 h-56 bg-white rounded-2xl p-2.5 shadow-sm flex items-center justify-center">
                <img
                  src={upiQrUrl}
                  alt="STARKAR PhonePe UPI QR Code"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
              {upiId && (
                <p className="text-xs font-mono text-neutral-600 dark:text-neutral-300 select-all">
                  UPI ID: {upiId}
                </p>
              )}
              <div className="flex items-center gap-2">
                <a
                  href={upiQrUrl}
                  download="starkar_upi_qr.jpg"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[11px] font-medium hover:border-[#C9A24B]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save QR Image
                </a>
              </div>
              <p className="text-[11px] text-center text-neutral-500 leading-relaxed">
                1. PhonePe, GPay, Paytm ya BHIM se <strong>₹{priceForCycle(selectedPlan).toLocaleString()}</strong> pay karein.
                <br />
                2. Neeche apna <strong>UTR Number</strong> aur <strong>Payment Screenshot</strong> upload karein.
              </p>
            </div>

            <form onSubmit={handleSubmitPaymentProof} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-neutral-500 mb-1.5">
                  UTR / Transaction Reference Number *
                </label>
                <input
                  required
                  value={utrInput}
                  onChange={(e) => setUtrInput(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. 435892104567"
                  className="w-full h-11 px-3.5 rounded-xl bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm font-mono focus:outline-none focus:border-[#C9A24B]"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-neutral-500">
                  Payment Screenshot *
                </label>
                {screenshotUrl ? (
                  <div className="relative rounded-xl overflow-hidden border border-[#C9A24B]/40 bg-black">
                    <img
                      src={screenshotUrl}
                      alt="Uploaded payment proof"
                      className="w-full max-h-48 object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setScreenshotUrl('')}
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 text-white hover:bg-red-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <label className="w-full h-24 rounded-xl border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-[#C9A24B] flex flex-col items-center justify-center gap-1.5 cursor-pointer text-xs text-neutral-500 transition-colors">
                    <Upload className="w-5 h-5 text-[#C9A24B]" />
                    <span>Tap to upload payment screenshot</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleScreenshotPick}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {modalError && (
                <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/25 rounded-lg p-3">
                  {modalError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl gold-gradient-bg text-[#09090B] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Submitting to Admin...' : 'Submit Screenshot & UTR'}
              </button>

              <p className="text-[11px] text-center text-neutral-500">
                Admin review karke accept karega tabhi aapka plan activate hoga.
              </p>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
