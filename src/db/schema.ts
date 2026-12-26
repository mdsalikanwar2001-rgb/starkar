import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(), // Exact Firebase Auth UID
  email: text('email'),
  username: text('username').notNull().default(''),
  displayName: text('display_name').notNull().default(''),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  coverUrl: text('cover_url'),
  website: text('website'),
  location: text('location'),
  isPrivate: boolean('is_private').notNull().default(false),
  isGoldenStar: boolean('is_golden_star').notNull().default(false),
  identityVerified: boolean('identity_verified').notNull().default(false),
  subscriptionTier: text('subscription_tier').notNull().default('free'),
  profileTheme: text('profile_theme').default('obsidian'),
  profileMusicTitle: text('profile_music_title'),
  followersCount: integer('followers_count').notNull().default(0),
  followingCount: integer('following_count').notNull().default(0),
  postsCount: integer('posts_count').notNull().default(0),
  reelsCount: integer('reels_count').notNull().default(0),
  noteText: text('note_text'),
  instagramHandle: text('instagram_handle'),
  facebookHandle: text('facebook_handle'),
  showConnectedLinks: boolean('show_connected_links').default(true),
  highlights: jsonb('highlights').$type<unknown[]>().default([]),
  bioLinks: jsonb('bio_links').$type<unknown[]>().default([]),
  isMonetized: boolean('is_monetized').default(false),
  hideLikeCounts: boolean('hide_like_counts').default(false),
  allowComments: boolean('allow_comments').default(true),
  allowStoryReplies: boolean('allow_story_replies').default(true),
  showActivityStatus: boolean('show_activity_status').default(true),
  status: text('status').notNull().default('active'),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const userPrivate = pgTable('user_private', {
  uid: text('uid').primaryKey(),
  email: text('email'),
  phone: text('phone'),
  language: text('language').notNull().default('en'),
  theme: text('theme').notNull().default('dark'),
  settings: jsonb('settings').$type<Record<string, unknown>>().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const adminRoles = pgTable('admin_roles', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  role: text('role').notNull().default('admin'),
  grantedBy: text('granted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const posts = pgTable('posts', {
  id: text('id').primaryKey(), // Exact Firestore Post ID
  authorId: text('author_id').notNull(),
  authorUsername: text('author_username').notNull().default(''),
  authorDisplayName: text('author_display_name').notNull().default(''),
  authorAvatarUrl: text('author_avatar_url'),
  authorIsGoldenStar: boolean('author_is_golden_star').default(false),
  authorIdentityVerified: boolean('author_identity_verified').default(false),
  postType: text('post_type').notNull().default('photo'),
  caption: text('caption').notNull().default(''),
  mediaUrls: jsonb('media_urls').$type<string[]>().default([]),
  hashtags: jsonb('hashtags').$type<string[]>().default([]),
  location: text('location'),
  visibility: text('visibility').notNull().default('public'),
  likesCount: integer('likes_count').notNull().default(0),
  commentsCount: integer('comments_count').notNull().default(0),
  repostsCount: integer('reposts_count').notNull().default(0),
  savesCount: integer('saves_count').notNull().default(0),
  viewsCount: integer('views_count').notNull().default(0),
  status: text('status').notNull().default('published'),
  scheduledFor: text('scheduled_for'),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const reels = pgTable('reels', {
  id: text('id').primaryKey(), // Exact Firestore Reel ID
  authorId: text('author_id').notNull(),
  authorUsername: text('author_username').notNull().default(''),
  authorDisplayName: text('author_display_name').notNull().default(''),
  authorAvatarUrl: text('author_avatar_url'),
  authorIsGoldenStar: boolean('author_is_golden_star').default(false),
  caption: text('caption').notNull().default(''),
  mediaUrl: text('media_url').notNull(),
  coverUrl: text('cover_url'),
  mediaType: text('media_type').notNull().default('video'),
  audioTrack: text('audio_track'),
  audioUrl: text('audio_url'),
  audioTrackId: text('audio_track_id'),
  durationSeconds: doublePrecision('duration_seconds'),
  location: text('location'),
  taggedPeople: text('tagged_people'),
  pollQuestion: text('poll_question'),
  externalLink: text('external_link'),
  hashtags: jsonb('hashtags').$type<string[]>().default([]),
  likesCount: integer('likes_count').notNull().default(0),
  dislikesCount: integer('dislikes_count').notNull().default(0),
  commentsCount: integer('comments_count').notNull().default(0),
  sharesCount: integer('shares_count').notNull().default(0),
  viewsCount: integer('views_count').notNull().default(0),
  status: text('status').notNull().default('published'),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const stories = pgTable('stories', {
  id: text('id').primaryKey(), // Exact Firestore Story ID
  authorId: text('author_id').notNull(),
  authorUsername: text('author_username').notNull().default(''),
  authorDisplayName: text('author_display_name').notNull().default(''),
  authorAvatarUrl: text('author_avatar_url'),
  authorIsGoldenStar: boolean('author_is_golden_star').default(false),
  storyType: text('story_type').notNull().default('photo'),
  textContent: text('text_content'),
  mediaUrl: text('media_url'),
  audioTrack: text('audio_track'),
  audioUrl: text('audio_url'),
  durationSeconds: doublePrecision('duration_seconds'),
  bgTheme: text('bg_theme').default('obsidian'),
  pollQuestion: text('poll_question'),
  pollOptions: jsonb('poll_options').$type<unknown[]>().default([]),
  closeFriendsOnly: boolean('close_friends_only').notNull().default(false),
  viewersCount: integer('viewers_count').notNull().default(0),
  likesCount: integer('likes_count').notNull().default(0),
  expiresAt: text('expires_at').notNull(),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const audioTracks = pgTable('audio_tracks', {
  id: text('id').primaryKey(), // Exact Firestore Song ID
  title: text('title').notNull(),
  artist: text('artist').notNull(),
  duration: text('duration').default('1:30'),
  category: text('category').notNull().default('for_you'),
  trending: boolean('trending').default(false),
  coverGradient: text('cover_gradient'),
  bpm: doublePrecision('bpm'),
  noteFreq: doublePrecision('note_freq'),
  audioUrl: text('audio_url'),
  isActive: boolean('is_active').notNull().default(true),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const comments = pgTable('comments', {
  id: text('id').primaryKey(), // Exact Firestore comment ID (scoped parentType:parentId:commentId or doc id)
  parentType: text('parent_type').notNull(), // 'post' | 'reel'
  parentId: text('parent_id').notNull(),
  authorId: text('author_id').notNull(),
  authorUsername: text('author_username').notNull().default(''),
  authorDisplayName: text('author_display_name').notNull().default(''),
  authorIsGoldenStar: boolean('author_is_golden_star').default(false),
  text: text('text').notNull().default(''),
  voiceNoteUrl: text('voice_note_url'),
  isEdited: boolean('is_edited').default(false),
  replyToId: text('reply_to_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const likes = pgTable(
  'likes',
  {
    parentType: text('parent_type').notNull(), // 'post' | 'reel' | 'story'
    parentId: text('parent_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.parentType, table.parentId, table.userId] })],
);

export const dislikes = pgTable(
  'dislikes',
  {
    parentType: text('parent_type').notNull(), // 'reel'
    parentId: text('parent_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.parentType, table.parentId, table.userId] })],
);

export const follows = pgTable('follows', {
  id: text('id').primaryKey(),
  followerId: text('follower_id').notNull(),
  followingId: text('following_id').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const conversations = pgTable('conversations', {
  id: text('id').primaryKey(),
  type: text('type').notNull().default('direct'),
  title: text('title'),
  isLocked: boolean('is_locked').notNull().default(false),
  isHidden: boolean('is_hidden').default(false),
  chatTheme: text('chat_theme'),
  disappearingHours: integer('disappearing_hours').notNull().default(0),
  participantIds: jsonb('participant_ids').$type<string[]>().default([]),
  createdBy: text('created_by').notNull(),
  lastMessagePreview: text('last_message_preview'),
  lastMessageSenderId: text('last_message_sender_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  conversationId: text('conversation_id').notNull(),
  senderId: text('sender_id').notNull(),
  senderName: text('sender_name').notNull().default(''),
  text: text('text'),
  ciphertext: text('ciphertext'),
  iv: text('iv'),
  isEncrypted: boolean('is_encrypted').notNull().default(false),
  messageType: text('message_type').notNull().default('text'),
  replyToId: text('reply_to_id'),
  isDeleted: boolean('is_deleted').notNull().default(false),
  isEdited: boolean('is_edited').default(false),
  hiddenForIds: jsonb('hidden_for_ids').$type<string[]>().default([]),
  sharedKind: text('shared_kind'),
  sharedEntityId: text('shared_entity_id'),
  sharedMediaUrl: text('shared_media_url'),
  sharedMediaType: text('shared_media_type'),
  sharedAuthorUsername: text('shared_author_username'),
  sharedCaption: text('shared_caption'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const notifications = pgTable('notifications', {
  id: text('id').primaryKey(),
  recipientId: text('recipient_id').notNull(),
  actorId: text('actor_id'),
  actorName: text('actor_name').notNull().default(''),
  type: text('type').notNull(),
  entityId: text('entity_id'),
  message: text('message').notNull().default(''),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const subscriptionPlans = pgTable('subscription_plans', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tagline: text('tagline'),
  monthlyPrice: doublePrecision('monthly_price').notNull().default(0),
  quarterlyPrice: doublePrecision('quarterly_price').notNull().default(0),
  halfYearlyPrice: doublePrecision('half_yearly_price').notNull().default(0),
  yearlyPrice: doublePrecision('yearly_price').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  benefits: jsonb('benefits').$type<string[]>().default([]),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const chatThemes = pgTable('chat_themes', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  swatch: text('swatch').notNull(),
  bubbleBg: text('bubble_bg').notNull(),
  bubbleText: text('bubble_text').notNull(),
  tintBg: text('tint_bg'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const transactions = pgTable('transactions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>().default({}),
  status: text('status').notNull().default('pending_verification'),
  amount: doublePrecision('amount').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const monetizationRequests = pgTable('monetization_requests', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  status: text('status').notNull().default('pending'),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const goldenStarApplications = pgTable('golden_star_applications', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  status: text('status').notNull().default('pending'),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const reports = pgTable('reports', {
  id: text('id').primaryKey(),
  reporterId: text('reporter_id').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  status: text('status').notNull().default('open'),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').notNull(),
  actorEmail: text('actor_email').notNull(),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});

export const appSettings = pgTable('app_settings', {
  id: text('id').primaryKey(),
  rawData: jsonb('raw_data').$type<Record<string, unknown>>().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const migrationRuns = pgTable('migration_runs', {
  id: text('id').primaryKey(),
  startedByUid: text('started_by_uid').notNull(),
  startedByEmail: text('started_by_email').notNull(),
  sourceCounts: jsonb('source_counts').$type<Record<string, number>>().default({}),
  targetCounts: jsonb('target_counts').$type<Record<string, number>>().default({}),
  status: text('status').notNull().default('completed'),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow(),
});
