export interface RawBusiness {
  placeId: string;
  name: string;
  category?: string;
  address?: string;
  city?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  reviewCount?: number;
  website?: string;
  websiteStatus?: "none" | "ok" | "broken" | "not_mobile_friendly" | "slow";
  noHttps?: boolean;
  phone?: string;
  email?: string;
  socials?: Record<string, string>;
  photoCount?: number;
  operational: boolean;
}

export interface Contacts {
  email?: string;
  phone?: string;
  socials?: Record<string, string>;
}

export interface LeadProvider {
  readonly name: string;
  search(input: { category: string; location: string; limit: number }): Promise<RawBusiness[]>;
  /** Called on unlock when the stored record has no email yet. Must never throw for "not found". */
  enrichContacts(b: { placeId: string; website?: string | null; name: string }): Promise<Contacts>;
}
