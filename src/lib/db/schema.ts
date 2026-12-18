import {
  pgTable, text, integer, timestamp, boolean, jsonb, doublePrecision,
  numeric, primaryKey, uuid, index, bigserial,
} from "drizzle-orm/pg-core";

export interface SignupSource { source?: string; medium?: string; campaign?: string; content?: string; fbclid?: boolean }

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name"),
  myOffer: text("my_offer"),
  senderName: text("sender_name"),
  planId: text("plan_id").notNull().default("free"),
  planPeriodEnd: timestamp("plan_period_end", { withTimezone: true }),
  planInterval: text("plan_interval"),
  isAdmin: boolean("is_admin").notNull().default(false),
  frozen: boolean("frozen").notNull().default(false),
  founding: boolean("founding").notNull().default(false),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  // Where the person came from when they signed up (e.g. a Meta ad), from the link's utm_* tags.
  signupSource: jsonb("signup_source").$type<SignupSource>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/** One-time links sent by email (verify email, reset password). Only a hash of the token is stored. */
export const authTokens = pgTable("auth_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("auth_tokens_user_idx").on(t.userId, t.kind)]);

export const creditLedger = pgTable("credit_ledger", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  delta: integer("delta").notNull(),
  reason: text("reason").notNull(),
  refType: text("ref_type"),
  refId: text("ref_id"),
  idempotencyKey: text("idempotency_key").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("credit_ledger_user_idx").on(t.userId, t.createdAt)]);

export const businesses = pgTable("businesses", {
  id: uuid("id").primaryKey().defaultRandom(),
  providerPlaceId: text("provider_place_id").notNull().unique(),
  name: text("name").notNull(),
  category: text("category"),
  address: text("address"),
  city: text("city"),
  country: text("country"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  rating: numeric("rating", { precision: 2, scale: 1 }),
  reviewCount: integer("review_count"),
  website: text("website"),
  websiteStatus: text("website_status"),
  phone: text("phone"),
  email: text("email"),
  socials: jsonb("socials").$type<Record<string, string>>(),
  contactsCheckedAt: timestamp("contacts_checked_at", { withTimezone: true }),
  leadScore: integer("lead_score"),
  scoreReasons: text("score_reasons").array(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const searches = pgTable("searches", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  location: text("location").notNull(),
  cacheKey: text("cache_key").notNull(),
  status: text("status").notNull(),
  requestedLimit: integer("requested_limit").notNull().default(20),
  resultCount: integer("result_count").notNull().default(0),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("searches_cache_idx").on(t.cacheKey, t.createdAt)]);

export const searchResults = pgTable("search_results", {
  searchId: uuid("search_id").notNull().references(() => searches.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id),
  rank: integer("rank").notNull(),
}, (t) => [primaryKey({ columns: [t.searchId, t.businessId] })]);

export const contactReveals = pgTable("contact_reveals", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.businessId] })]);

export const savedLeads = pgTable("saved_leads", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id),
  status: text("status").notNull().default("new"),
  notes: text("notes"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.businessId] })]);

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  businessId: uuid("business_id").notNull().references(() => businesses.id),
  channel: text("channel").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orders = pgTable("orders", {
  txRef: text("tx_ref").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // plan | pack
  planId: text("plan_id"),
  packId: text("pack_id"),
  interval: text("interval"), // month | year
  amount: numeric("amount", { precision: 10, scale: 2 }).notNull(),
  currency: text("currency").notNull(),
  status: text("status").notNull().default("pending"), // pending | paid | failed
  providerTxId: text("provider_tx_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  type: text("type").notNull(),
  payload: jsonb("payload").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usageEvents = pgTable("usage_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  units: integer("units").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("usage_user_kind_idx").on(t.userId, t.kind, t.createdAt)]);

export const removedBusinesses = pgTable("removed_businesses", {
  providerPlaceId: text("provider_place_id").primaryKey(),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const removalRequests = pgTable("removal_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  businessName: text("business_name").notNull(),
  email: text("email").notNull(),
  autoRemoved: integer("auto_removed").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
