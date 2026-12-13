export interface Country { code: string; name: string; languages: string[] }
export interface Region { id: string; label: string; countries: Country[] }
export interface Source { id: string; label: string; gives: string; needs: string; available: boolean; note: string | null; hint: string | null; enrichment: boolean }
export interface ShipmentSummary { total: number; countries: { country: string; n: number }[] }
export interface Profile { business_name: string; offer: string; sender_name: string; address: string }
export interface Meta {
  regions: Region[];
  sources: Source[];
  shipments: ShipmentSummary;
  profile: Profile;
  keys: { brave: boolean; places: boolean; hunter: boolean; ai: string | null; smtp: boolean; public_https: boolean };
  send: { mode: 'simulation' | 'live'; daily_limit: number; sent_today: number; from_email: string | null; skip_countries: string[]; live_requirements: string[] };
}
export interface Counts { candidates?: number; new?: number; duplicates?: number; suppressed?: number; dead?: number; ready?: number }
export interface Search {
  id: number; created_at?: string; category: string; region_label: string; status: 'RUNNING' | 'DONE' | 'FAILED'; stage: string;
  plan: { buyer_types: string[]; used_ai: boolean; countries: { code: string; name: string; languages: string[]; queries: { text: string; language: string }[] }[] } | null;
  counts: Counts; sources_skipped: { id: string; label: string; reason: string }[]; error: string | null;
}
export interface Lead {
  id: number; domain: string; company_name: string; website_url: string; country_code: string; country_name: string;
  found_via: string[]; email: string | null; phone: string | null; local_language: string | null;
  description_en: string | null; score: number | null; score_reason: string | null; email_source: string | null; status: string; region_blocked: boolean;
}
export interface Draft {
  id: number; lead_id: number; to_email: string; subject_en: string; body_en: string; subject_local: string | null; body_local: string | null;
  local_language: string | null; status: 'PENDING' | 'SENDING' | 'SENT' | 'SKIPPED' | 'FAILED'; error: string | null; simulated: boolean | null;
  company_name: string; domain: string; country_name: string; score: number | null;
  checks: { footer_included: boolean; not_suppressed: boolean; suppressed_reason: string | null; region_allowed: boolean; quota_left: number };
}
export interface Suppressed { id: number; email: string | null; domain: string | null; reason: string; notes: string | null; created_at: string }
