import { createClient, SupabaseClient, User } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'unistudy-supabase-auth',
      },
    })
  : null;

export function getAuthRedirectUrl(): string {
  const configuredSite = (import.meta.env.VITE_SITE_URL as string | undefined)
    ?.trim()
    .replace(/\/+$/, '');
  if (configuredSite) return configuredSite;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Configurazione cloud mancante: imposta VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.'
    );
  }
  return supabase;
}

export async function requireSupabaseUser(): Promise<User> {
  const client = getSupabaseClient();
  const { data: sessionData } = await client.auth.getSession();
  const session = sessionData.session;
  if (session?.user) {
    if (session.expires_at && session.expires_at * 1000 < Date.now() + 60_000) {
      const { data: refreshed } = await client.auth.refreshSession();
      if (refreshed.session?.user) {
        return refreshed.session.user;
      }
    }
    return session.user;
  }
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) {
    throw new Error('Sessione scaduta o non autenticata. Accedi nuovamente.');
  }
  return data.user;
}
