import { doc, getDoc, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { PublicProfile } from './types';

/**
 * Records a unique view per account (1 user = 1 view maximum) for posts, reels, or stories.
 * Returns true if a new unique view was recorded, false if this account already viewed it.
 */
export async function recordUniqueView(
  collectionName: 'posts' | 'reels' | 'stories',
  entityId: string,
  viewer: Pick<PublicProfile, 'uid' | 'displayName' | 'username' | 'avatarUrl'>,
): Promise<boolean> {
  if (!entityId || !viewer.uid) return false;
  try {
    const viewerRef = doc(db, collectionName, entityId, 'viewers', viewer.uid);
    const snap = await getDoc(viewerRef);
    if (snap.exists()) {
      return false;
    }
    await setDoc(viewerRef, {
      userId: viewer.uid,
      displayName: (viewer.displayName || 'User').slice(0, 60),
      username: (viewer.username || 'user').slice(0, 30),
      avatarUrl: (viewer.avatarUrl || '').slice(0, 180000),
      viewedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, collectionName, entityId), {
      viewsCount: increment(1),
      ...(collectionName !== 'stories' ? { updatedAt: serverTimestamp() } : {}),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Records a unique story view using the `viewersCount` field on Story documents.
 */
export async function recordUniqueStoryView(
  storyId: string,
  viewer: Pick<PublicProfile, 'uid' | 'displayName' | 'username' | 'avatarUrl'>,
): Promise<boolean> {
  if (!storyId || !viewer.uid) return false;
  try {
    const viewerRef = doc(db, 'stories', storyId, 'viewers', viewer.uid);
    const snap = await getDoc(viewerRef);
    if (snap.exists()) {
      return false;
    }
    await setDoc(viewerRef, {
      userId: viewer.uid,
      displayName: (viewer.displayName || 'User').slice(0, 60),
      username: (viewer.username || 'user').slice(0, 30),
      avatarUrl: (viewer.avatarUrl || '').slice(0, 180000),
      viewedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'stories', storyId), {
      viewersCount: increment(1),
    });
    return true;
  } catch {
    return false;
  }
}
