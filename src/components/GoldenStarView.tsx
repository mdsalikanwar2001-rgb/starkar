import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type { GoldenStarApplication } from '../lib/types';
import { GoldenStarSvg } from './BrandMark';

export function GoldenStarView() {
  const { profile } = useAuth();
  const [applications, setApplications] = useState<GoldenStarApplication[]>([]);
  const [fullLegalName, setFullLegalName] = useState('');
  const [category, setCategory] = useState('Creator & Filmmaker');
  const [idProofType, setIdProofType] = useState<GoldenStarApplication['idProofType']>('government_id');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [verificationNote, setVerificationNote] = useState('');
  const [requestedCycle, setRequestedCycle] = useState<GoldenStarApplication['requestedCycle']>('monthly');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!profile) return;
    getDocs(
      query(
        collection(db, 'golden_star_applications'),
        where('userId', '==', profile.uid),
        orderBy('createdAt', 'desc'),
        limit(10),
      ),
    )
      .then((snap) => setApplications(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GoldenStarApplication, 'id'>) }))))
      .catch(() => {});
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !fullLegalName.trim()) return;
    setBusy(true);
    setNotice('');
    try {
      const ref = await addDoc(collection(db, 'golden_star_applications'), {
        userId: profile.uid,
        username: profile.username,
        displayName: profile.displayName,
        fullLegalName: fullLegalName.trim().slice(0, 100),
        category: category.slice(0, 40),
        idProofType,
        referenceUrl: referenceUrl.trim().slice(0, 240),
        verificationNote: verificationNote.trim().slice(0, 600),
        requestedCycle,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setApplications((prev) => [
        {
          id: ref.id,
          userId: profile.uid,
          username: profile.username,
          displayName: profile.displayName,
          fullLegalName: fullLegalName.trim(),
          category,
          idProofType,
          referenceUrl,
          verificationNote,
          requestedCycle,
          status: 'pending',
        },
        ...prev,
      ]);
      setFullLegalName('');
      setVerificationNote('');
      setReferenceUrl('');
      setNotice('Identity verification application submitted for Admin review.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'golden_star_applications');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex items-start gap-4">
        <div className="w-14 h-14 rounded-2xl bg-[#111114] border border-[#C9A24B]/40 flex items-center justify-center shrink-0">
          <GoldenStarSvg className="w-8 h-8" />
        </div>
        <div>
          <h1 className="font-display text-4xl font-semibold">Golden Star Verification</h1>
          <p className="text-sm text-neutral-500 mt-1 max-w-2xl leading-relaxed">
            STARKAR separates paid subscriptions from identity authenticity. Payment alone never establishes identity — every Golden Star badge undergoes independent human review and anti-impersonation checks.
          </p>
        </div>
      </div>

      {profile?.isGoldenStar && (
        <div className="p-4 rounded-xl border border-[#C9A24B]/40 bg-[#C9A24B]/10 flex items-center gap-3 text-sm">
          <ShieldCheck className="w-5 h-5 text-[#C9A24B]" />
          <span>Your account currently holds Golden Star status{profile.identityVerified ? ' with verified identity.' : '.'}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-6">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-6 space-y-4"
        >
          <h2 className="font-display text-2xl font-semibold">Submit Verification Application</h2>

          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1.5">Full Legal Name</label>
            <input
              required
              value={fullLegalName}
              onChange={(e) => setFullLegalName(e.target.value)}
              maxLength={100}
              placeholder="Matches official identification"
              className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
              >
                <option>Creator & Filmmaker</option>
                <option>Architect & Designer</option>
                <option>Musician & Artist</option>
                <option>Public Figure</option>
                <option>Brand / Studio</option>
                <option>Journalist / Press</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1.5">Identity Document Type</label>
              <select
                value={idProofType}
                onChange={(e) => setIdProofType(e.target.value as GoldenStarApplication['idProofType'])}
                className="w-full h-11 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
              >
                <option value="government_id">Government ID</option>
                <option value="passport">Passport</option>
                <option value="business_registry">Business Registry</option>
                <option value="press_credentials">Press Credentials</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1.5">Reference URL (Official site or press)</label>
            <input
              value={referenceUrl}
              onChange={(e) => setReferenceUrl(e.target.value)}
              maxLength={240}
              placeholder="https://"
              className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1.5">Verification Notes</label>
            <textarea
              value={verificationNote}
              onChange={(e) => setVerificationNote(e.target.value)}
              maxLength={600}
              rows={3}
              placeholder="Explain why your account represents an authentic identity or brand..."
              className="w-full p-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm resize-none focus:outline-none focus:border-[#C9A24B]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-500 mb-1.5">Preferred Plan Cycle (after approval)</label>
            <select
              value={requestedCycle}
              onChange={(e) => setRequestedCycle(e.target.value as GoldenStarApplication['requestedCycle'])}
              className="w-full h-11 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="half_yearly">Half-Yearly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>

          {notice && <p className="text-xs text-[#C9A24B]">{notice}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold hover:opacity-95 disabled:opacity-60"
          >
            {busy ? 'Submitting...' : 'Submit for Identity Review'}
          </button>
        </form>

        <div className="space-y-4">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-3">
            <h3 className="font-display text-xl font-semibold">Application History</h3>
            {applications.length === 0 ? (
              <p className="text-xs text-neutral-500">No verification applications submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {applications.map((app) => (
                  <div key={app.id} className="border-t border-neutral-100 dark:border-neutral-800 pt-3 first:border-0 first:pt-0 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{app.category}</span>
                      <span className={`capitalize font-medium ${
                        app.status === 'approved'
                          ? 'text-emerald-500'
                          : app.status === 'rejected' || app.status === 'revoked'
                          ? 'text-red-500'
                          : 'text-[#C9A24B]'
                      }`}>
                        {app.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-500">{app.idProofType.replace('_', ' ')} · {app.requestedCycle.replace('_', ' ')}</p>
                    {app.reviewNotes && <p className="text-[11px] text-neutral-400">Reviewer: {app.reviewNotes}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
