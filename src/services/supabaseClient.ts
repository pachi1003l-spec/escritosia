import {createClient, type SupabaseClient} from '@supabase/supabase-js';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function getSupabaseEnv(): {url: string; anonKey: string} | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const url = (env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();

  if (!url || !anonKey) return null;
  if (!/^https?:\/\//i.test(url)) return null;
  return {url, anonKey};
}

export function isSupabaseConfigured(): boolean {
  return Boolean(getSupabaseEnv());
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseEnv();
  if (!cfg) return null;

  const cacheSignature = `${cfg.url}|${cfg.anonKey}`;
  if (cachedClient && cachedKey === cacheSignature) {
    return cachedClient;
  }

  cachedKey = cacheSignature;
  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
  return cachedClient;
}
