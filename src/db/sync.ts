import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  adminRoles,
  appSettings,
  audioTracks,
  auditLogs,
  chatThemes,
  comments,
  conversations,
  dislikes,
  follows,
  goldenStarApplications,
  likes,
  messages,
  migrationRuns,
  monetizationRequests,
  notifications,
  posts,
  reels,
  reports,
  stories,
  subscriptionPlans,
  transactions,
  userPrivate,
  users,
} from './schema.ts';

function toDate(value: unknown): Date {
  if (!value) return new Date();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? new Date() : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }
  if (typeof value === 'object' && value !== null) {
    const obj = value as { seconds?: number; _seconds?: number; toDate?: () => Date };
    if (typeof obj.seconds === 'number') return new Date(obj.seconds * 1000);
    if (typeof obj._seconds === 'number') return new Date(obj._seconds * 1000);
  }
  return new Date();
}

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v == null ? fallback : String(v);
}

function asOptStr(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function asNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asBool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asArr<T = unknown>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export type CollectionKey =
  | 'users'
  | 'user_private'
  | 'admin_roles'
  | 'posts'
  | 'reels'
  | 'stories'
  | 'audio_tracks'
  | 'comments'
  | 'likes'
  | 'dislikes'
  | 'follows'
  | 'conversations'
  | 'messages'
  | 'notifications'
  | 'subscription_plans'
  | 'chat_themes'
  | 'transactions'
  | 'monetization_requests'
  | 'golden_star_applications'
  | 'reports'
  | 'audit_logs'
  | 'app_settings';

export async function getAllSqlCounts(): Promise<Record<CollectionKey, number>> {
  try {
    const [
      u,
      up,
      ar,
      p,
      r,
      s,
      at,
      c,
      l,
      dl,
      f,
      conv,
      msg,
      notif,
      plans,
      themes,
      tx,
      mon,
      gs,
      rep,
      aud,
      set,
    ] = await Promise.all([
      db.select({ n: count() }).from(users),
      db.select({ n: count() }).from(userPrivate),
      db.select({ n: count() }).from(adminRoles),
      db.select({ n: count() }).from(posts),
      db.select({ n: count() }).from(reels),
      db.select({ n: count() }).from(stories),
      db.select({ n: count() }).from(audioTracks),
      db.select({ n: count() }).from(comments),
      db.select({ n: count() }).from(likes),
      db.select({ n: count() }).from(dislikes),
      db.select({ n: count() }).from(follows),
      db.select({ n: count() }).from(conversations),
      db.select({ n: count() }).from(messages),
      db.select({ n: count() }).from(notifications),
      db.select({ n: count() }).from(subscriptionPlans),
      db.select({ n: count() }).from(chatThemes),
      db.select({ n: count() }).from(transactions),
      db.select({ n: count() }).from(monetizationRequests),
      db.select({ n: count() }).from(goldenStarApplications),
      db.select({ n: count() }).from(reports),
      db.select({ n: count() }).from(auditLogs),
      db.select({ n: count() }).from(appSettings),
    ]);

    return {
      users: Number(u[0]?.n ?? 0),
      user_private: Number(up[0]?.n ?? 0),
      admin_roles: Number(ar[0]?.n ?? 0),
      posts: Number(p[0]?.n ?? 0),
      reels: Number(r[0]?.n ?? 0),
      stories: Number(s[0]?.n ?? 0),
      audio_tracks: Number(at[0]?.n ?? 0),
      comments: Number(c[0]?.n ?? 0),
      likes: Number(l[0]?.n ?? 0),
      dislikes: Number(dl[0]?.n ?? 0),
      follows: Number(f[0]?.n ?? 0),
      conversations: Number(conv[0]?.n ?? 0),
      messages: Number(msg[0]?.n ?? 0),
      notifications: Number(notif[0]?.n ?? 0),
      subscription_plans: Number(plans[0]?.n ?? 0),
      chat_themes: Number(themes[0]?.n ?? 0),
      transactions: Number(tx[0]?.n ?? 0),
      monetization_requests: Number(mon[0]?.n ?? 0),
      golden_star_applications: Number(gs[0]?.n ?? 0),
      reports: Number(rep[0]?.n ?? 0),
      audit_logs: Number(aud[0]?.n ?? 0),
      app_settings: Number(set[0]?.n ?? 0),
    };
  } catch (error) {
    console.error('Database count query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertSingleUser(uid: string, email: string, profile?: Record<string, unknown>) {
  try {
    const p = profile || {};
    const updateSet: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (email) updateSet.email = email;
    if (typeof p.username === 'string' && p.username) updateSet.username = p.username;
    if (typeof p.displayName === 'string' && p.displayName) updateSet.displayName = p.displayName;
    if (typeof p.bio === 'string') updateSet.bio = p.bio;
    if (typeof p.avatarUrl === 'string') updateSet.avatarUrl = p.avatarUrl;
    if (typeof p.coverUrl === 'string') updateSet.coverUrl = p.coverUrl;
    if (typeof p.website === 'string') updateSet.website = p.website;
    if (typeof p.location === 'string') updateSet.location = p.location;
    if (typeof p.isPrivate === 'boolean') updateSet.isPrivate = p.isPrivate;
    if (typeof p.subscriptionTier === 'string') updateSet.subscriptionTier = p.subscriptionTier;
    if (typeof p.isGoldenStar === 'boolean') updateSet.isGoldenStar = p.isGoldenStar;
    if (typeof p.followersCount === 'number') updateSet.followersCount = p.followersCount;
    if (typeof p.followingCount === 'number') updateSet.followingCount = p.followingCount;
    if (typeof p.postsCount === 'number') updateSet.postsCount = p.postsCount;
    if (typeof p.reelsCount === 'number') updateSet.reelsCount = p.reelsCount;

    const [row] = await db
      .insert(users)
      .values({
        uid,
        email: email || asOptStr(p.email),
        username: asStr(p.username),
        displayName: asStr(p.displayName),
        bio: asOptStr(p.bio),
        avatarUrl: asOptStr(p.avatarUrl),
        coverUrl: asOptStr(p.coverUrl),
        website: asOptStr(p.website),
        location: asOptStr(p.location),
        isPrivate: asBool(p.isPrivate),
        isGoldenStar: asBool(p.isGoldenStar),
        identityVerified: asBool(p.identityVerified),
        subscriptionTier: asStr(p.subscriptionTier, 'free'),
        followersCount: asNum(p.followersCount),
        followingCount: asNum(p.followingCount),
        postsCount: asNum(p.postsCount),
        reelsCount: asNum(p.reelsCount),
        status: asStr(p.status, 'active'),
        rawData: Object.keys(p).length > 0 ? p : undefined,
        createdAt: toDate(p.createdAt),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: updateSet,
      })
      .returning();

    return row;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertMigrationBatch(
  collectionKey: CollectionKey,
  items: Array<Record<string, unknown>>,
): Promise<number> {
  if (items.length === 0) return 0;

  try {
    let written = 0;
    for (const raw of items) {
      const id = asStr(raw.id || raw.uid).trim();
      switch (collectionKey) {
        case 'users': {
          const uid = asStr(raw.uid || raw.id).trim();
          if (!uid) continue;
          await db
            .insert(users)
            .values({
              uid,
              email: asOptStr(raw.email),
              username: asStr(raw.username),
              displayName: asStr(raw.displayName),
              bio: asOptStr(raw.bio),
              avatarUrl: asOptStr(raw.avatarUrl),
              coverUrl: asOptStr(raw.coverUrl),
              website: asOptStr(raw.website),
              location: asOptStr(raw.location),
              isPrivate: asBool(raw.isPrivate),
              isGoldenStar: asBool(raw.isGoldenStar),
              identityVerified: asBool(raw.identityVerified),
              subscriptionTier: asStr(raw.subscriptionTier, 'free'),
              profileTheme: asStr(raw.profileTheme, 'obsidian'),
              profileMusicTitle: asOptStr(raw.profileMusicTitle),
              followersCount: asNum(raw.followersCount),
              followingCount: asNum(raw.followingCount),
              postsCount: asNum(raw.postsCount),
              reelsCount: asNum(raw.reelsCount),
              noteText: asOptStr(raw.noteText),
              instagramHandle: asOptStr(raw.instagramHandle),
              facebookHandle: asOptStr(raw.facebookHandle),
              showConnectedLinks: asBool(raw.showConnectedLinks, true),
              highlights: asArr(raw.highlights),
              bioLinks: asArr(raw.bioLinks),
              isMonetized: asBool(raw.isMonetized),
              hideLikeCounts: asBool(raw.hideLikeCounts),
              allowComments: asBool(raw.allowComments, true),
              allowStoryReplies: asBool(raw.allowStoryReplies, true),
              showActivityStatus: asBool(raw.showActivityStatus, true),
              status: asStr(raw.status, 'active'),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: users.uid,
              set: {
                username: asStr(raw.username),
                displayName: asStr(raw.displayName),
                bio: asOptStr(raw.bio),
                avatarUrl: asOptStr(raw.avatarUrl),
                coverUrl: asOptStr(raw.coverUrl),
                website: asOptStr(raw.website),
                location: asOptStr(raw.location),
                isPrivate: asBool(raw.isPrivate),
                isGoldenStar: asBool(raw.isGoldenStar),
                identityVerified: asBool(raw.identityVerified),
                subscriptionTier: asStr(raw.subscriptionTier, 'free'),
                followersCount: asNum(raw.followersCount),
                followingCount: asNum(raw.followingCount),
                postsCount: asNum(raw.postsCount),
                reelsCount: asNum(raw.reelsCount),
                isMonetized: asBool(raw.isMonetized),
                status: asStr(raw.status, 'active'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'user_private': {
          const uid = asStr(raw.uid || raw.id).trim();
          if (!uid) continue;
          await db
            .insert(userPrivate)
            .values({
              uid,
              email: asOptStr(raw.email),
              phone: asOptStr(raw.phone),
              language: asStr(raw.language, 'en'),
              theme: asStr(raw.theme, 'dark'),
              settings: raw,
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: userPrivate.uid,
              set: {
                email: asOptStr(raw.email),
                phone: asOptStr(raw.phone),
                language: asStr(raw.language, 'en'),
                theme: asStr(raw.theme, 'dark'),
                settings: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'admin_roles': {
          const uid = asStr(raw.uid || raw.id).trim();
          if (!uid) continue;
          await db
            .insert(adminRoles)
            .values({
              uid,
              email: asStr(raw.email),
              role: asStr(raw.role, 'admin'),
              grantedBy: asOptStr(raw.grantedBy),
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoUpdate({
              target: adminRoles.uid,
              set: {
                email: asStr(raw.email),
                role: asStr(raw.role, 'admin'),
              },
            });
          written++;
          break;
        }
        case 'posts': {
          if (!id) continue;
          await db
            .insert(posts)
            .values({
              id,
              authorId: asStr(raw.authorId),
              authorUsername: asStr(raw.authorUsername),
              authorDisplayName: asStr(raw.authorDisplayName),
              authorAvatarUrl: asOptStr(raw.authorAvatarUrl),
              authorIsGoldenStar: asBool(raw.authorIsGoldenStar),
              authorIdentityVerified: asBool(raw.authorIdentityVerified),
              postType: asStr(raw.postType, 'photo'),
              caption: asStr(raw.caption),
              mediaUrls: asArr<string>(raw.mediaUrls),
              hashtags: asArr<string>(raw.hashtags),
              location: asOptStr(raw.location),
              visibility: asStr(raw.visibility, 'public'),
              likesCount: asNum(raw.likesCount),
              commentsCount: asNum(raw.commentsCount),
              repostsCount: asNum(raw.repostsCount),
              savesCount: asNum(raw.savesCount),
              viewsCount: asNum(raw.viewsCount),
              status: asStr(raw.status, 'published'),
              scheduledFor: asOptStr(raw.scheduledFor),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: posts.id,
              set: {
                caption: asStr(raw.caption),
                mediaUrls: asArr<string>(raw.mediaUrls),
                hashtags: asArr<string>(raw.hashtags),
                likesCount: asNum(raw.likesCount),
                commentsCount: asNum(raw.commentsCount),
                repostsCount: asNum(raw.repostsCount),
                savesCount: asNum(raw.savesCount),
                viewsCount: asNum(raw.viewsCount),
                status: asStr(raw.status, 'published'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'reels': {
          if (!id) continue;
          await db
            .insert(reels)
            .values({
              id,
              authorId: asStr(raw.authorId),
              authorUsername: asStr(raw.authorUsername),
              authorDisplayName: asStr(raw.authorDisplayName),
              authorAvatarUrl: asOptStr(raw.authorAvatarUrl),
              authorIsGoldenStar: asBool(raw.authorIsGoldenStar),
              caption: asStr(raw.caption),
              mediaUrl: asStr(raw.mediaUrl),
              coverUrl: asOptStr(raw.coverUrl),
              mediaType: asStr(raw.mediaType, 'video'),
              audioTrack: asOptStr(raw.audioTrack),
              audioUrl: asOptStr(raw.audioUrl),
              audioTrackId: asOptStr(raw.audioTrackId),
              durationSeconds: typeof raw.durationSeconds === 'number' ? raw.durationSeconds : null,
              location: asOptStr(raw.location),
              taggedPeople: asOptStr(raw.taggedPeople),
              pollQuestion: asOptStr(raw.pollQuestion),
              externalLink: asOptStr(raw.externalLink),
              hashtags: asArr<string>(raw.hashtags),
              likesCount: asNum(raw.likesCount),
              dislikesCount: asNum(raw.dislikesCount),
              commentsCount: asNum(raw.commentsCount),
              sharesCount: asNum(raw.sharesCount),
              viewsCount: asNum(raw.viewsCount),
              status: asStr(raw.status, 'published'),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: reels.id,
              set: {
                caption: asStr(raw.caption),
                mediaUrl: asStr(raw.mediaUrl),
                coverUrl: asOptStr(raw.coverUrl),
                audioTrack: asOptStr(raw.audioTrack),
                audioUrl: asOptStr(raw.audioUrl),
                audioTrackId: asOptStr(raw.audioTrackId),
                likesCount: asNum(raw.likesCount),
                dislikesCount: asNum(raw.dislikesCount),
                commentsCount: asNum(raw.commentsCount),
                sharesCount: asNum(raw.sharesCount),
                viewsCount: asNum(raw.viewsCount),
                status: asStr(raw.status, 'published'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'stories': {
          if (!id) continue;
          await db
            .insert(stories)
            .values({
              id,
              authorId: asStr(raw.authorId),
              authorUsername: asStr(raw.authorUsername),
              authorDisplayName: asStr(raw.authorDisplayName),
              authorAvatarUrl: asOptStr(raw.authorAvatarUrl),
              authorIsGoldenStar: asBool(raw.authorIsGoldenStar),
              storyType: asStr(raw.storyType, 'photo'),
              textContent: asOptStr(raw.textContent),
              mediaUrl: asOptStr(raw.mediaUrl),
              audioTrack: asOptStr(raw.audioTrack),
              audioUrl: asOptStr(raw.audioUrl),
              durationSeconds: typeof raw.durationSeconds === 'number' ? raw.durationSeconds : null,
              bgTheme: asStr(raw.bgTheme, 'obsidian'),
              pollQuestion: asOptStr(raw.pollQuestion),
              pollOptions: asArr(raw.pollOptions),
              closeFriendsOnly: asBool(raw.closeFriendsOnly),
              viewersCount: asNum(raw.viewersCount),
              likesCount: asNum(raw.likesCount),
              expiresAt: asStr(raw.expiresAt, new Date(Date.now() + 86400000).toISOString()),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoUpdate({
              target: stories.id,
              set: {
                viewersCount: asNum(raw.viewersCount),
                likesCount: asNum(raw.likesCount),
                rawData: raw,
              },
            });
          written++;
          break;
        }
        case 'audio_tracks': {
          if (!id) continue;
          await db
            .insert(audioTracks)
            .values({
              id,
              title: asStr(raw.title),
              artist: asStr(raw.artist),
              duration: asStr(raw.duration, '1:30'),
              category: asStr(raw.category, 'for_you'),
              trending: asBool(raw.trending),
              coverGradient: asOptStr(raw.coverGradient),
              bpm: typeof raw.bpm === 'number' ? raw.bpm : null,
              noteFreq: typeof raw.noteFreq === 'number' ? raw.noteFreq : null,
              audioUrl: asOptStr(raw.audioUrl),
              isActive: asBool(raw.isActive, true),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: audioTracks.id,
              set: {
                title: asStr(raw.title),
                artist: asStr(raw.artist),
                duration: asStr(raw.duration, '1:30'),
                category: asStr(raw.category, 'for_you'),
                trending: asBool(raw.trending),
                audioUrl: asOptStr(raw.audioUrl),
                isActive: asBool(raw.isActive, true),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'comments': {
          if (!id) continue;
          await db
            .insert(comments)
            .values({
              id,
              parentType: asStr(raw.parentType, 'post'),
              parentId: asStr(raw.parentId),
              authorId: asStr(raw.authorId),
              authorUsername: asStr(raw.authorUsername),
              authorDisplayName: asStr(raw.authorDisplayName),
              authorIsGoldenStar: asBool(raw.authorIsGoldenStar),
              text: asStr(raw.text),
              voiceNoteUrl: asOptStr(raw.voiceNoteUrl),
              isEdited: asBool(raw.isEdited),
              replyToId: asOptStr(raw.replyToId),
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoUpdate({
              target: comments.id,
              set: {
                text: asStr(raw.text),
                isEdited: asBool(raw.isEdited),
              },
            });
          written++;
          break;
        }
        case 'likes': {
          const parentType = asStr(raw.parentType);
          const parentId = asStr(raw.parentId);
          const userId = asStr(raw.userId || raw.id);
          if (!parentType || !parentId || !userId) continue;
          await db
            .insert(likes)
            .values({
              parentType,
              parentId,
              userId,
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoNothing();
          written++;
          break;
        }
        case 'dislikes': {
          const parentType = asStr(raw.parentType, 'reel');
          const parentId = asStr(raw.parentId);
          const userId = asStr(raw.userId || raw.id);
          if (!parentId || !userId) continue;
          await db
            .insert(dislikes)
            .values({
              parentType,
              parentId,
              userId,
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoNothing();
          written++;
          break;
        }
        case 'follows': {
          if (!id) continue;
          await db
            .insert(follows)
            .values({
              id,
              followerId: asStr(raw.followerId),
              followingId: asStr(raw.followingId),
              status: asStr(raw.status, 'active'),
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoUpdate({
              target: follows.id,
              set: { status: asStr(raw.status, 'active') },
            });
          written++;
          break;
        }
        case 'conversations': {
          if (!id) continue;
          await db
            .insert(conversations)
            .values({
              id,
              type: asStr(raw.type, 'direct'),
              title: asOptStr(raw.title),
              isLocked: asBool(raw.isLocked),
              isHidden: asBool(raw.isHidden),
              chatTheme: asOptStr(raw.chatTheme),
              disappearingHours: asNum(raw.disappearingHours),
              participantIds: asArr<string>(raw.participantIds),
              createdBy: asStr(raw.createdBy),
              lastMessagePreview: asOptStr(raw.lastMessagePreview),
              lastMessageSenderId: asOptStr(raw.lastMessageSenderId),
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: conversations.id,
              set: {
                title: asOptStr(raw.title),
                lastMessagePreview: asOptStr(raw.lastMessagePreview),
                lastMessageSenderId: asOptStr(raw.lastMessageSenderId),
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'messages': {
          if (!id) continue;
          await db
            .insert(messages)
            .values({
              id,
              conversationId: asStr(raw.conversationId),
              senderId: asStr(raw.senderId),
              senderName: asStr(raw.senderName),
              text: asOptStr(raw.text),
              ciphertext: asOptStr(raw.ciphertext),
              iv: asOptStr(raw.iv),
              isEncrypted: asBool(raw.isEncrypted),
              messageType: asStr(raw.messageType, 'text'),
              replyToId: asOptStr(raw.replyToId),
              isDeleted: asBool(raw.isDeleted),
              isEdited: asBool(raw.isEdited),
              hiddenForIds: asArr<string>(raw.hiddenForIds),
              sharedKind: asOptStr(raw.sharedKind),
              sharedEntityId: asOptStr(raw.sharedEntityId),
              sharedMediaUrl: asOptStr(raw.sharedMediaUrl),
              sharedMediaType: asOptStr(raw.sharedMediaType),
              sharedAuthorUsername: asOptStr(raw.sharedAuthorUsername),
              sharedCaption: asOptStr(raw.sharedCaption),
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoUpdate({
              target: messages.id,
              set: {
                text: asOptStr(raw.text),
                isDeleted: asBool(raw.isDeleted),
                isEdited: asBool(raw.isEdited),
                hiddenForIds: asArr<string>(raw.hiddenForIds),
              },
            });
          written++;
          break;
        }
        case 'notifications': {
          if (!id) continue;
          await db
            .insert(notifications)
            .values({
              id,
              recipientId: asStr(raw.recipientId),
              actorId: asOptStr(raw.actorId),
              actorName: asStr(raw.actorName),
              type: asStr(raw.type, 'announcement'),
              entityId: asOptStr(raw.entityId),
              message: asStr(raw.message),
              isRead: asBool(raw.isRead),
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoUpdate({
              target: notifications.id,
              set: { isRead: asBool(raw.isRead) },
            });
          written++;
          break;
        }
        case 'subscription_plans': {
          if (!id) continue;
          await db
            .insert(subscriptionPlans)
            .values({
              id,
              name: asStr(raw.name),
              tagline: asOptStr(raw.tagline),
              monthlyPrice: asNum(raw.monthlyPrice),
              quarterlyPrice: asNum(raw.quarterlyPrice),
              halfYearlyPrice: asNum(raw.halfYearlyPrice),
              yearlyPrice: asNum(raw.yearlyPrice),
              currency: asStr(raw.currency, 'INR'),
              benefits: asArr<string>(raw.benefits),
              isActive: asBool(raw.isActive, true),
              sortOrder: asNum(raw.sortOrder),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: subscriptionPlans.id,
              set: {
                name: asStr(raw.name),
                tagline: asOptStr(raw.tagline),
                monthlyPrice: asNum(raw.monthlyPrice),
                quarterlyPrice: asNum(raw.quarterlyPrice),
                halfYearlyPrice: asNum(raw.halfYearlyPrice),
                yearlyPrice: asNum(raw.yearlyPrice),
                benefits: asArr<string>(raw.benefits),
                isActive: asBool(raw.isActive, true),
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'chat_themes': {
          if (!id) continue;
          await db
            .insert(chatThemes)
            .values({
              id,
              label: asStr(raw.label),
              swatch: asStr(raw.swatch),
              bubbleBg: asStr(raw.bubbleBg),
              bubbleText: asStr(raw.bubbleText),
              tintBg: asOptStr(raw.tintBg),
              isActive: asBool(raw.isActive, true),
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: chatThemes.id,
              set: {
                label: asStr(raw.label),
                swatch: asStr(raw.swatch),
                bubbleBg: asStr(raw.bubbleBg),
                bubbleText: asStr(raw.bubbleText),
                tintBg: asOptStr(raw.tintBg),
                isActive: asBool(raw.isActive, true),
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'transactions': {
          if (!id) continue;
          await db
            .insert(transactions)
            .values({
              id,
              userId: asStr(raw.userId),
              rawData: raw,
              status: asStr(raw.status, 'pending_verification'),
              amount: asNum(raw.amount),
              currency: asStr(raw.currency, 'INR'),
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: transactions.id,
              set: {
                status: asStr(raw.status, 'pending_verification'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'monetization_requests': {
          if (!id) continue;
          await db
            .insert(monetizationRequests)
            .values({
              id,
              userId: asStr(raw.userId),
              status: asStr(raw.status, 'pending'),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: monetizationRequests.id,
              set: {
                status: asStr(raw.status, 'pending'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'golden_star_applications': {
          if (!id) continue;
          await db
            .insert(goldenStarApplications)
            .values({
              id,
              userId: asStr(raw.userId),
              status: asStr(raw.status, 'pending'),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: goldenStarApplications.id,
              set: {
                status: asStr(raw.status, 'pending'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'reports': {
          if (!id) continue;
          await db
            .insert(reports)
            .values({
              id,
              reporterId: asStr(raw.reporterId),
              targetType: asStr(raw.targetType, 'post'),
              targetId: asStr(raw.targetId),
              status: asStr(raw.status, 'open'),
              rawData: raw,
              createdAt: toDate(raw.createdAt),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: reports.id,
              set: {
                status: asStr(raw.status, 'open'),
                rawData: raw,
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
        case 'audit_logs': {
          if (!id) continue;
          await db
            .insert(auditLogs)
            .values({
              id,
              actorId: asStr(raw.actorId),
              actorEmail: asStr(raw.actorEmail),
              action: asStr(raw.action),
              targetType: asStr(raw.targetType),
              targetId: asStr(raw.targetId),
              summary: asStr(raw.summary),
              createdAt: toDate(raw.createdAt),
            })
            .onConflictDoNothing();
          written++;
          break;
        }
        case 'app_settings': {
          if (!id) continue;
          await db
            .insert(appSettings)
            .values({
              id,
              rawData: asObj(raw),
              updatedAt: toDate(raw.updatedAt),
            })
            .onConflictDoUpdate({
              target: appSettings.id,
              set: {
                rawData: asObj(raw),
                updatedAt: toDate(raw.updatedAt),
              },
            });
          written++;
          break;
        }
      }
    }
    return written;
  } catch (error) {
    console.error(`Database migration batch failed (${collectionKey}):`, error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function recordMigrationRun(
  actorUid: string,
  actorEmail: string,
  sourceCounts: Record<string, number>,
  targetCounts: Record<string, number>,
) {
  try {
    const id = `mig_${Date.now()}`;
    await db.insert(migrationRuns).values({
      id,
      startedByUid: actorUid,
      startedByEmail: actorEmail,
      sourceCounts,
      targetCounts,
      status: 'completed',
      completedAt: new Date(),
    });
    return id;
  } catch (error) {
    console.error('Database recordMigrationRun failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
