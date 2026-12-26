import { Timestamp } from 'firebase/firestore';

export type SubscriptionTier = 'free' | 'plus' | 'gold' | 'elite';
export type AdminRoleName = 'super_admin' | 'admin' | 'moderator' | 'finance_manager' | 'support_agent';
export type AppLanguage = 'en' | 'hi';
export type AppTheme = 'dark' | 'light';

export type NavRoute =
  | 'feed'
  | 'explore'
  | 'reels'
  | 'world_request'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'subscriptions'
  | 'golden_star'
  | 'creator_studio'
  | 'settings'
  | 'admin';

export interface PublicProfile {
  uid: string;
  username: string;
  displayName: string;
  bio?: string;
  avatarUrl?: string;
  coverUrl?: string;
  website?: string;
  location?: string;
  isPrivate: boolean;
  isGoldenStar: boolean;
  identityVerified: boolean;
  subscriptionTier: SubscriptionTier;
  profileTheme?: 'obsidian' | 'champagne' | 'ivory' | 'graphite';
  profileMusicTitle?: string;
  followersCount?: number;
  followingCount?: number;
  postsCount?: number;
  reelsCount?: number;
  noteText?: string;
  instagramHandle?: string;
  facebookHandle?: string;
  showConnectedLinks?: boolean;
  highlights?: Array<{ id: string; title: string; emoji?: string }>;
  bioLinks?: Array<{ id: string; label: string; url: string; platform?: string }>;
  isMonetized?: boolean;
  hideLikeCounts?: boolean;
  allowComments?: boolean;
  allowStoryReplies?: boolean;
  showActivityStatus?: boolean;
  status: 'active' | 'suspended' | 'banned';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserPrivate {
  uid: string;
  email?: string;
  phone?: string;
  lockChatPinHash?: string;
  language: AppLanguage;
  theme: AppTheme;
  lastSeenPrivacy?: 'everyone' | 'followers' | 'nobody';
  readReceiptsEnabled?: boolean;
  twoFactorEnabled?: boolean;
  savedLoginEnabled?: boolean;
  passkeyEnabled?: boolean;
  crossShareStories?: boolean;
  crossShareReels?: boolean;
  crossSharePosts?: boolean;
  syncProfilePic?: boolean;
  syncMemories?: boolean;
  syncMediaDevices?: boolean;
  crossFriendsDiscovery?: boolean;
  avatarStyle?: string;
  blockedIds?: string[];
  restrictedIds?: string[];
  mutedIds?: string[];
  closeFriendsIds?: string[];
  savedPostIds?: string[];
  repostedPostIds?: string[];
  savedAudioIds?: string[];
  savedReelIds?: string[];
  repostedReelIds?: string[];
  permCamera?: boolean;
  permContacts?: boolean;
  permLocation?: boolean;
  permMicrophone?: boolean;
  permNotifications?: boolean;
  permPhotos?: boolean;
  dailyTimeLimitMinutes?: number;
  earlyAccessEnabled?: boolean;
  tabletModePref?: boolean;
  tvModePref?: boolean;
  watchedReelIds?: string[];
  savedReelFolders?: Array<{ name: string; reelIds: string[] }>;
  appLockEnabled?: boolean;
  appLockPinHash?: string;
  appLockBiometric?: boolean;
  payoutQrUrl?: string;
  payoutUpiId?: string;
  lastReadMap?: Record<string, number>;
  hideLikeCounts?: boolean;
  showActivityStatus?: boolean;
  allowStoryReplies?: boolean;
  allowComments?: boolean;
  saveStoriesToArchive?: boolean;
  highQualityUploads?: boolean;
  dataSaverMode?: boolean;
  sensitiveContentFilter?: 'less' | 'standard' | 'more';
  autoTranslateMessages?: boolean;
  mentionsPrivacy?: 'everyone' | 'followers' | 'nobody';
  hiddenCommentWords?: string;
  // Extended Settings & Activity preferences
  birthday?: string;
  loginAlertsEnabled?: boolean;
  offStarkarActivity?: boolean;
  adTopics?: string[];
  personalizedAds?: boolean;
  savedPaymentMethods?: Array<{ id: string; label: string; value: string; type: 'upi' | 'card' }>;
  accountDeactivated?: boolean;
  deletionRequestedAt?: string;
  pushNotifications?: boolean;
  pauseAllNotifications?: boolean;
  sleepModeEnabled?: boolean;
  sleepStart?: string;
  sleepEnd?: string;
  breakReminderMinutes?: number;
  notifPosts?: boolean;
  notifStories?: boolean;
  notifComments?: boolean;
  notifFollowers?: boolean;
  notifMessages?: boolean;
  notifCalls?: boolean;
  notifLiveReels?: boolean;
  notifBirthdays?: boolean;
  hideStoryFromIds?: string[];
  storySharingEnabled?: boolean;
  locationSharingEnabled?: boolean;
  whoCanMessage?: 'everyone' | 'followers' | 'nobody';
  messageRequestsEnabled?: boolean;
  whoCanAddToGroup?: 'everyone' | 'followers' | 'nobody';
  whoCanTag?: 'everyone' | 'followers' | 'nobody';
  manualTagApproval?: boolean;
  blockCommentsFromIds?: string[];
  filterOffensiveComments?: boolean;
  limitNonFollowers?: boolean;
  suggestedContentPref?: 'interested' | 'standard' | 'not_interested';
  cellularDataMode?: 'default' | 'less_data';
  textSizePref?: 'small' | 'normal' | 'large';
  captionsEnabled?: boolean;
  saveOriginalPhotos?: boolean;
  searchHistory?: string[];
  updatedAt?: Timestamp | null;
}

export interface Post {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl?: string;
  authorIsGoldenStar?: boolean;
  authorIdentityVerified?: boolean;
  postType: 'text' | 'photo' | 'carousel' | 'video';
  caption: string;
  mediaUrls?: string[];
  hashtags?: string[];
  location?: string;
  visibility: 'public' | 'followers' | 'close_friends';
  likesCount: number;
  commentsCount: number;
  repostsCount: number;
  savesCount: number;
  viewsCount?: number;
  status: 'published' | 'scheduled' | 'hidden' | 'removed';
  scheduledFor?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CommentItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorIsGoldenStar?: boolean;
  text: string;
  voiceNoteUrl?: string;
  isEdited?: boolean;
  replyToId?: string;
  createdAt?: Timestamp | null;
}

export interface Reel {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl?: string;
  authorIsGoldenStar?: boolean;
  caption: string;
  mediaUrl: string;
  coverUrl?: string;
  mediaType: 'image' | 'video';
  audioTrack?: string;
  audioUrl?: string;
  audioTrackId?: string;
  durationSeconds?: number;
  location?: string;
  taggedPeople?: string;
  pollQuestion?: string;
  externalLink?: string;
  hashtags?: string[];
  likesCount: number;
  dislikesCount?: number;
  commentsCount: number;
  sharesCount: number;
  viewsCount: number;
  status: 'published' | 'draft' | 'hidden' | 'removed';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PollOption {
  label: string;
  votes: number;
}

export interface Story {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl?: string;
  authorIsGoldenStar?: boolean;
  storyType: 'text' | 'photo' | 'video' | 'poll' | 'question';
  textContent?: string;
  mediaUrl?: string;
  audioTrack?: string;
  audioUrl?: string;
  durationSeconds?: number;
  bgTheme?: 'obsidian' | 'gold' | 'charcoal' | 'velvet';
  pollQuestion?: string;
  pollOptions?: PollOption[];
  closeFriendsOnly: boolean;
  viewersCount: number;
  likesCount?: number;
  expiresAt: string;
  createdAt?: Timestamp | null;
}

export interface StoryReactionUser {
  userId: string;
  displayName?: string;
  username?: string;
  avatarUrl?: string;
  createdAt?: Timestamp | null;
  viewedAt?: Timestamp | null;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  title?: string;
  isLocked: boolean;
  isHidden?: boolean;
  chatTheme?: string;
  disappearingHours: number;
  participantIds: string[];
  createdBy: string;
  lastMessagePreview?: string;
  lastMessageSenderId?: string;
  updatedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text?: string;
  ciphertext?: string;
  iv?: string;
  isEncrypted: boolean;
  messageType: 'text' | 'image' | 'voice' | 'document' | 'call_event';
  replyToId?: string;
  isDeleted: boolean;
  isEdited?: boolean;
  hiddenForIds?: string[];
  sharedKind?: 'reel' | 'post';
  sharedEntityId?: string;
  sharedMediaUrl?: string;
  sharedMediaType?: 'image' | 'video';
  sharedAuthorUsername?: string;
  sharedCaption?: string;
  createdAt?: Timestamp | null;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId?: string;
  actorName: string;
  type:
    | 'like'
    | 'comment'
    | 'follow'
    | 'unfollow'
    | 'follow_request'
    | 'mention'
    | 'message'
    | 'story'
    | 'subscription'
    | 'golden_star'
    | 'security'
    | 'announcement'
    | 'monetization';
  entityId?: string;
  message: string;
  isRead: boolean;
  createdAt?: Timestamp | null;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  tagline?: string;
  monthlyPrice: number;
  quarterlyPrice: number;
  halfYearlyPrice: number;
  yearlyPrice: number;
  currency: string;
  benefits?: string[];
  isActive: boolean;
  sortOrder: number;
  updatedAt?: Timestamp | null;
}

export interface GoldenStarApplication {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  fullLegalName: string;
  category: string;
  idProofType: 'government_id' | 'passport' | 'business_registry' | 'press_credentials';
  verificationNote?: string;
  referenceUrl?: string;
  requestedCycle: 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
  status: 'pending' | 'approved' | 'rejected' | 'revoked';
  reviewNotes?: string;
  reviewedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ModerationReport {
  id: string;
  reporterId: string;
  targetType: 'post' | 'reel' | 'story' | 'user';
  targetId: string;
  reason: string;
  details?: string;
  aiAdvisory?: string;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  resolutionNote?: string;
  reviewedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TransactionRecord {
  id: string;
  userId: string;
  userName?: string;
  userUsername?: string;
  userEmail?: string;
  planId: string;
  planName?: string;
  billingCycle: 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
  amount: number;
  currency: string;
  paymentMethod?: string;
  utrNumber?: string;
  screenshotUrl?: string;
  status: 'pending_verification' | 'verified' | 'failed' | 'refunded';
  reference?: string;
  adminNote?: string;
  reviewedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AuditLogItem {
  id: string;
  actorId: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: Timestamp | null;
}

export interface AppSettings {
  appName: string;
  tagline?: string;
  maintenanceMode: boolean;
  registrationOpen: boolean;
  maxUploadMb?: number;
  announcementBanner?: string;
  upiQrUrl?: string;
  upiId?: string;
  goldenStarMonthlyPrice?: number;
  goldenStarQuarterlyPrice?: number;
  goldenStarHalfYearlyPrice?: number;
  goldenStarYearlyPrice?: number;
  monetizationEnabled?: boolean;
  monetizationMinViews?: number;
  monetizationMinReels?: number;
  monetizationMinLikes?: number;
  monetizationViewsPerPayout?: number;
  monetizationPayoutAmount?: number;
  monetizationAnnouncement?: string;
  updatedBy?: string;
  updatedAt?: Timestamp | null;
}

export interface CustomAudioTrack {
  id: string;
  title: string;
  artist: string;
  duration: string;
  category: 'for_you' | 'trending' | 'original';
  trending?: boolean;
  coverGradient: string;
  bpm?: number;
  noteFreq?: number;
  audioUrl?: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CustomChatTheme {
  id: string;
  label: string;
  swatch: string;
  bubbleBg: string;
  bubbleText: string;
  tintBg?: string;
  isActive: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MonetizationRequest {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  totalViews: number;
  todayViews?: number;
  reelsCount: number;
  followersCount?: number;
  payoutQrUrl?: string;
  payoutUpiId?: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  reviewedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type WorldMode = 'duo' | 'trio' | 'squad';

export interface PresenceDoc {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  isOnline: boolean;
  lastActiveAt?: Timestamp | null;
}

export interface WorldRequest {
  id: string;
  roomId: string;
  leaderId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderAvatarUrl?: string;
  mode: WorldMode;
  maxMembers: number;
  scope: 'world' | 'invite';
  targetUserIds?: string[];
  acceptedBy: string[];
  rejectedBy: string[];
  status: 'open' | 'full' | 'closed';
  expiresAt: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface WorldRoom {
  id: string;
  leaderId: string;
  mode: WorldMode;
  maxMembers: number;
  memberIds: string[];
  kickedIds: string[];
  status: 'active' | 'closed';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface WorldRoomMember {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
  isMuted: boolean;
  micOn: boolean;
  joinedAt?: Timestamp | null;
}

export interface WorldRoomMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string;
  text: string;
  createdAt?: Timestamp | null;
}

export interface WorldRoomSignal {
  id: string;
  fromUid: string;
  toUid: string;
  kind: 'offer' | 'answer' | 'ice';
  payload: string;
  createdAt?: Timestamp | null;
}
