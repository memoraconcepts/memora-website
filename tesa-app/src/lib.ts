import { createClient, type Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY);

// ---------------------------------------------------------------- types
export type JobStatus =
  | 'awaiting_payment' | 'finding' | 'assigned' | 'on_the_way' | 'at_gate' | 'inspecting'
  | 'quote_ready' | 'visit_fee_only' | 'working' | 'check_work' | 'released' | 'completed'
  | 'problem' | 'refunded' | 'cancelled';

export type StaffRole = 'owner' | 'operations' | 'dispatcher' | 'support' | 'finance' | 'vetting' | 'viewer';

export interface Trade { id: string; name: string; tech_trade: string; icon: string; sort: number }
export interface JobItem {
  id: string; trade_id: string; name: string; kind: 'fixed' | 'site_visit';
  price: number | null; range_label: string | null; duration: string | null; pilot: boolean; active: boolean; sort: number;
}
export interface Job {
  id: string; code: string; customer_id: string; item_id: string; item_name: string; kind: 'fixed' | 'site_visit';
  trade: string; area: string; plot: string | null; road: string | null; landmark: string; slot_at: string;
  note: string | null; urgent: boolean; booked_for_name: string | null; booked_for_phone: string | null;
  status: JobStatus; technician_id: string | null; labour: number; urgent_fee: number; amount_held: number;
  created_via: string; done_at: string | null; created_at: string; updated_at: string;
}
export interface QuoteLine { description: string; cost: number; type: 'labour' | 'parts' }
export interface Quote { id: string; job_id: string; kind: 'quote' | 'parts'; lines: QuoteLine[]; total: number; status: 'waiting' | 'approved' | 'declined'; created_at: string }
export interface Technician {
  id: string; code: string; trade: string; badge: 'bronze' | 'silver' | 'gold'; zones: string[]; online: boolean;
  payout_number: string | null; rating: number | null; jobs_done: number; balance: number;
  police_clearance_expires: string | null; status: 'active' | 'suspended'; created_at: string;
}
export interface Settings {
  commission: number; site_visit_fee: number; urgent_fee: number; cancel_fee: number; auto_release_hours: number;
  pay_instructions: string; pay_number: string | null; support_phone: string | null;
}
export interface Payment {
  id: string; job_id: string | null; technician_id: string | null; direction: 'in' | 'refund' | 'payout' | 'withdrawal';
  amount: number; provider: string; provider_ref: string | null; status: 'pending' | 'succeeded' | 'failed'; created_at: string;
}
export interface LogEntry { id: number; at: string; actor_role: string; channel: string; action: string; job_id: string | null }

export const JOB_COLUMNS = 'id, code, customer_id, item_id, item_name, kind, trade, area, plot, road, landmark, slot_at, note, urgent, booked_for_name, booked_for_phone, status, technician_id, labour, urgent_fee, amount_held, created_via, done_at, created_at, updated_at';

// ---------------------------------------------------------------- words
export const STATUS_LABEL: Record<JobStatus, string> = {
  awaiting_payment: 'Waiting for payment',
  finding: 'Finding a technician',
  assigned: 'Technician assigned',
  on_the_way: 'On the way',
  at_gate: 'At the gate',
  inspecting: 'Inspecting',
  quote_ready: 'Quote ready',
  visit_fee_only: 'Visit only',
  working: 'Work in progress',
  check_work: 'Check the work',
  released: 'Paid and done',
  completed: 'Completed',
  problem: 'Problem reported',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
};

export function statusTone(s: JobStatus): 'good' | 'warn' | 'bad' | '' {
  if (s === 'released' || s === 'completed') return 'good';
  if (s === 'problem' || s === 'cancelled' || s === 'refunded') return 'bad';
  if (s === 'awaiting_payment' || s === 'quote_ready' || s === 'check_work') return 'warn';
  return '';
}

export const OPEN_STATUSES: JobStatus[] = ['awaiting_payment', 'finding', 'assigned', 'on_the_way', 'at_gate', 'inspecting', 'quote_ready', 'working', 'check_work', 'problem'];

export function ugx(n: number | null | undefined) {
  return 'UGX ' + Math.round(n || 0).toLocaleString('en-US');
}

export function when(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** 0772 123456, +256 772 123456 or 772123456 → +256772123456 */
export function normalisePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = '256' + d.slice(1);
  if (d.length === 9 && d.startsWith('7')) d = '256' + d;
  return /^2567\d{8}$/.test(d) ? '+' + d : null;
}

export function errorText(e: unknown): string {
  if (!e) return '';
  if (typeof e === 'string') return e;
  const m = (e as { message?: string }).message;
  return m || 'Something went wrong. Please try again.';
}

// ---------------------------------------------------------------- hooks
export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session; // undefined while loading
}

export function useMenu() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [items, setItems] = useState<JobItem[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    Promise.all([
      supabase.from('trades').select('*').order('sort'),
      supabase.from('job_items').select('*').eq('active', true).order('sort'),
      supabase.from('settings').select('*').single(),
    ]).then(([t, i, s]) => {
      setTrades((t.data as Trade[]) || []);
      setItems((i.data as JobItem[]) || []);
      setSettings(s.data as Settings);
    });
  }, []);
  return { trades, items, settings };
}

/** Re-runs `load` whenever a row in one of `tables` changes, plus every `pollMs`. */
export function useLive(load: () => void, tables: string[], deps: unknown[], pollMs = 20000) {
  useEffect(() => {
    load();
    const ch = supabase.channel('live-' + tables.join('-') + Math.random());
    tables.forEach((t) => ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => load()));
    ch.subscribe();
    const timer = setInterval(load, pollMs);
    return () => { supabase.removeChannel(ch); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
