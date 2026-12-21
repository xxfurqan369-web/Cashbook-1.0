export type DefaultPrizeCategory = 'Smartphone' | 'Motorcycle' | 'Car' | 'Umrah';
export type PrizeCategory = string;

export type PrizeStatus =
  | 'upcoming'
  | 'pre_launch'
  | 'active'
  | 'full'
  | 'completed'
  | 'paused'
  | 'closed';

export type DrawStatus = 'inactive_pending_approval' | 'scheduled' | 'completed';

export type AccountStatus =
  | 'pending_verification'
  | 'verified'
  | 'suspended'
  | 'banned'
  | 'disabled';

export type UserRole = 'user' | 'moderator' | 'admin' | 'owner';

export type UserGender = 'male' | 'female' | 'other' | 'prefer_not_to_say';

export type ThemePreference = 'dark' | 'light';

export type IdentityVerificationStatus =
  | 'not_submitted'
  | 'pending_review'
  | 'verified'
  | 'rejected';

export type PaymentProviderId =
  | 'JazzCash'
  | 'Easypaisa'
  | 'SadaPay'
  | 'NayaPay'
  | 'Raast'
  | 'BankTransfer';

export interface UserProfile {
  uid: string;
  fullName: string;
  username?: string;
  dob: string; // YYYY-MM-DD
  gender?: UserGender;
  phone: string; // +923XXXXXXXXX
  city?: string;
  email: string;
  avatarUrl?: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  identityVerificationStatus?: IdentityVerificationStatus;
  accountStatus: AccountStatus;
  banReason?: string;
  suspendedUntil?: string;
  themePreference?: ThemePreference;
  monetizationStatus?: MonetizationStatus;
  role: UserRole;
  lastActiveAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface IdentityVerificationRecord {
  uid: string;
  fullName: string;
  email: string;
  consentGiven: boolean;
  consentTimestamp: string;
  purposeDisclosureVersion: string;
  verificationMethod: 'consent_selfie_upload' | 'consent_camera_capture' | 'kyc_provider';
  // Stored strictly outside public_profiles; never shown to other users or used as avatarUrl
  verificationImageDataUrl?: string;
  status: IdentityVerificationStatus;
  scheduledDeleteAt: string;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  bio: string;
  city: string;
  avatarUrl: string;
  coverUrl?: string;
  gender?: UserGender;
  isOfficial?: boolean;
  isVerifiedMember: boolean;
  followersCount: number;
  followingCount: number;
  friendsCount?: number;
  postsCount: number;
  profileVisibility: 'public' | 'followers' | 'private';
  messagePrivacy: 'everyone' | 'followers' | 'nobody';
  updatedAt?: unknown;
}

export interface FriendRequestRecord {
  id: string; // sorted pair: uidA_uidB
  fromUid: string;
  toUid: string;
  participants: string[];
  fromName: string;
  toName: string;
  fromAvatar: string;
  toAvatar: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SocialMediaType = 'none' | 'image' | 'video' | 'voice';

export interface SocialPost {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorCity: string;
  authorVerified: boolean;
  content: string;
  mediaType: SocialMediaType;
  mediaUrl: string;
  mediaUrls?: string[];
  videoDurationSec?: number;
  mediaDurationSec?: number;
  visibility: 'public' | 'followers';
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  viewsCount?: number;
  qualifiedViewsCount?: number;
  watchTimeSec?: number;
  status: 'active' | 'hidden' | 'removed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  content: string;
  parentCommentId?: string;
  replyToName?: string;
  createdAt?: unknown;
}

export interface UserRelation {
  id: string;
  ownerUid: string;
  targetUid: string;
  blocked: boolean;
  muted: boolean;
  updatedAt?: unknown;
}

export interface SocialReport {
  id: string;
  reporterUid: string;
  targetType: 'post' | 'user' | 'message' | 'comment';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'reviewed' | 'action_taken' | 'dismissed';
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type MessageMediaType = 'text' | 'image' | 'video' | 'voice';

export interface ConversationRecord {
  id: string;
  participants: string[];
  participantNames: Record<string, string>;
  participantAvatars: Record<string, string>;
  lastMessageText: string;
  lastMessageType: MessageMediaType;
  lastSenderId: string;
  unreadBy: Record<string, number>;
  lastMessageAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  recipientId: string;
  type: MessageMediaType;
  text: string;
  mediaUrl: string;
  mediaDurationSec?: number;
  status: 'sent' | 'delivered' | 'read';
  createdAt?: unknown;
  readAt?: unknown;
}

// =========================================================
// Creator Points, Monetization, Wallet & Manual Payments
// =========================================================

export type PointsEventType =
  | 'like_received'
  | 'comment_received'
  | 'share_received'
  | 'manual_adjustment';

export interface PointsLedgerEntry {
  id: string;
  userId: string;
  relatedPostId?: string;
  actorUid?: string;
  eventType: PointsEventType;
  pointsAwarded: number;
  previousPoints?: number;
  newPoints?: number;
  reason?: string;
  validationStatus: 'verified' | 'owner_adjusted' | 'flagged';
  createdAt?: unknown;
}

export interface UserPointsSummary {
  uid: string;
  totalPoints: number;
  likesPoints: number;
  commentsPoints: number;
  sharesPoints: number;
  manualAdjustmentPoints: number;
  updatedAt?: unknown;
}

export type MonetizationStatus =
  | 'none'
  | 'pending'
  | 'needs_info'
  | 'approved'
  | 'rejected'
  | 'suspended';

export interface MonetizationConfig {
  minFollowers: number;
  minAccountAgeDays: number;
  minQualifiedViews30d: number;
  minEngagementPoints30d: number;
  minOriginalPosts30d: number;
  requireNoViolations: boolean;
  likePoints: number;
  commentPoints: number;
  sharePoints: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface MonetizationApplication {
  id: string; // == userId
  userId: string;
  userName: string;
  username: string;
  email: string;
  status: MonetizationStatus;
  snapshotFollowers: number;
  snapshotViews30d: number;
  snapshotPoints30d: number;
  snapshotPosts30d: number;
  snapshotAccountAgeDays: number;
  applicantNote?: string;
  adminReason?: string;
  reviewedBy?: string;
  reviewedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ManualPaymentStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'paid'
  | 'rejected'
  | 'cancelled';

export type ManualPaymentReason =
  | 'Monthly creator reward'
  | 'Performance reward'
  | 'Followers milestone reward'
  | 'Watch-time reward'
  | 'Engagement reward'
  | 'Special creator bonus'
  | 'Manual owner reward'
  | 'Other';

export type ManualPaymentMethod = 'BankTransfer' | 'Easypaisa' | 'JazzCash' | 'Other';

export interface ManualPaymentRecord {
  id: string; // deterministic txId: CB-PAY-...
  transactionId: string;
  userId: string;
  userName: string;
  username: string;
  amount: number;
  currency: 'PKR' | 'USD';
  reason: ManualPaymentReason;
  periodLabel: string;
  paymentMethod: ManualPaymentMethod;
  paymentReference: string;
  receiptNote?: string;
  ownerNotes?: string;
  status: ManualPaymentStatus;
  creditToWallet?: boolean;
  createdBy: string;
  approvedBy?: string;
  paidBy?: string;
  paidAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreatorWallet {
  uid: string;
  currency: 'PKR' | 'USD';
  availableBalance: number;
  pendingBalance: number;
  totalRewardsCredited: number;
  totalPaidOut: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export type WithdrawalStatus =
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'processing'
  | 'paid'
  | 'rejected';

export interface WithdrawalRequest {
  id: string;
  userId: string;
  userName: string;
  email: string;
  amount: number;
  currency: 'PKR' | 'USD';
  method: 'BankTransfer' | 'Easypaisa' | 'JazzCash';
  accountTitle: string;
  accountNumber: string;
  bankNameOrIban?: string;
  status: WithdrawalStatus;
  adminNote?: string;
  paymentReference?: string;
  reviewedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// =========================================================
// Existing Prize, Winner, Support & Settings Types
// =========================================================

export interface PrizeItem {
  id: string;
  title: string;
  category: PrizeCategory;
  brand?: string;
  model?: string;
  description: string;
  marketValuePkr: number;
  entryFeePkr: number;
  maxParticipants: number;
  participantCount: number;
  imageUrl: string;
  cycleLabel: string;
  specs?: string;
  status: PrizeStatus;
  drawStatus: DrawStatus;
  isActive?: boolean;
  featured: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  isPreviewFallback?: boolean;
}

export interface WinnerRecord {
  id: string;
  displayName: string;
  city: string;
  prizeTitle: string;
  category: PrizeCategory;
  cycleLabel: string;
  verificationNote: string;
  recordType: 'sample_preview' | 'official_verified';
  announcedAt?: unknown;
  isPreviewFallback?: boolean;
}

export interface ParticipationRecord {
  id: string;
  userId: string;
  userName: string;
  prizeId: string;
  prizeTitle: string;
  category: PrizeCategory;
  status: 'interest_registered' | 'withdrawn';
  paymentStatus: 'not_charged_inactive';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'account' | 'prize' | 'winner' | 'compliance' | 'social' | 'message' | 'monetization' | 'payment';
  read: boolean;
  createdAt?: unknown;
}

export type RefundStatus =
  | 'none'
  | 'requested'
  | 'under_review'
  | 'approved_pending_provider'
  | 'rejected';

export interface TransactionRecord {
  id: string;
  userId: string;
  prizeId: string;
  provider: PaymentProviderId;
  amountPkr: number;
  status: 'inactive_pending_approval' | 'cancelled' | 'authorized_verified';
  referenceCode: string;
  note: string;
  refundStatus?: RefundStatus;
  refundNote?: string;
  createdAt?: unknown;
}

export interface PaymentProviderConfig {
  enabled: boolean;
  displayLabel: string;
  accountHint: string;
  merchantNote: string;
}

export interface PaymentSettings {
  globalFreeze: boolean;
  maintenanceMessage: string;
  providers: Record<PaymentProviderId, PaymentProviderConfig>;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface AdminLogRecord {
  id: string;
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: unknown;
}

export type SupportTicketType =
  | 'inquiry'
  | 'complaint'
  | 'verification'
  | 'payment'
  | 'social_moderation'
  | 'partnership';

export interface SupportTicket {
  id: string;
  userId: string;
  ticketType?: SupportTicketType;
  trackingCode?: string;
  name: string;
  email: string;
  phone?: string;
  referenceId?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  subject: string;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  adminReply?: string;
  repliedBy?: string;
  repliedAt?: unknown;
  createdAt?: unknown;
}

export interface PaymentProviderInfo {
  id: PaymentProviderId;
  name: string;
  rail: string;
  settlementWindow: string;
  status: 'awaiting_merchant_approval' | 'configured_inactive';
  credentialsPresent: boolean;
  webhookEndpoint: string;
  requiredEnvVars: string[];
  integrationNote: string;
}

export interface SiteSettings {
  businessLocation: string;
  supportHours: string;
  ownerNote?: string;
  officialOwnerUid?: string;
  officialOwnerHandle?: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  mediaType: 'text' | 'image' | 'video';
  mediaUrl: string;
  videoDurationSec?: number;
  caption: string;
  bgGradient: string;
  expiresAtMs: number;
  viewers?: string[];
  createdAt?: unknown;
}

export type PaymentMethodType = 'wallet' | 'bank' | 'raast' | 'other';

export interface CustomPaymentMethod {
  id: string;
  name: string;
  providerType: PaymentMethodType;
  logoUrl: string;
  accountTitle: string;
  accountNumber: string;
  iban: string;
  branchName: string;
  branchCode: string;
  instructions: string;
  enabled: boolean;
  sortOrder: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export type ReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

export interface SavedPost {
  id: string;
  postId: string;
  userId: string;
  createdAt?: unknown;
}

export type MarketCategory =
  | 'Mobile Phones'
  | 'Electronics'
  | 'Computers'
  | 'Vehicles'
  | 'Property'
  | 'Fashion'
  | 'Home and Furniture'
  | 'Other Products';

export type MarketCondition = 'new' | 'like_new' | 'used';

export interface MarketListing {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatar: string;
  sellerVerified: boolean;
  title: string;
  pricePkr: number;
  category: MarketCategory;
  condition: MarketCondition;
  location: string;
  description: string;
  imageUrls: string[];
  status: 'active' | 'sold' | 'removed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MarketFavorite {
  id: string; // listingId_userId
  listingId: string;
  userId: string;
  createdAt?: unknown;
}

export type AppView =
  | 'home'
  | 'reels'
  | 'market'
  | 'prizes'
  | 'social'
  | 'profile'
  | 'notifications'
  | 'messages'
  | 'auth'
  | 'dashboard'
  | 'admin'
  | 'policies';

