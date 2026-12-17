// Krátké odkazy: zakódovaná kytice se uloží do Supabase a do odkazu jde jen krátké ID (#s=...).
// URL a "anon/publishable" klíč jsou veřejné z principu – co smí, hlídají pravidla (RLS) v databázi.
const SUPABASE_URL = 'https://xezuhlmzjhojqchraogr.supabase.co';
const SUPABASE_KEY = 'sb_publishable_FHbcPcxfwDk1_5l3uOXlKg_OI6W0-Gw'; // publishable = veřejný
const TABLE = 'kytice';

export const shortEnabled = () => !!(SUPABASE_URL && SUPABASE_KEY);

const headers = () => ({ apikey: SUPABASE_KEY, 'Content-Type': 'application/json' });

function randomId(n = 8): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; // bez 0/o/1/l, ať se to dá i opsat
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, x => abc[x % abc.length]).join('');
}

/** Uloží kód kytice, vrátí krátké ID. Při kolizi ID zkusí jiné. */
export async function saveShort(code: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = randomId();
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${TABLE}`, {
      method: 'POST',
      headers: { ...headers(), Prefer: 'return=minimal' },
      body: JSON.stringify({ id, code }),
    });
    if (r.ok) return id;
    if (r.status !== 409) throw new Error(`Supabase ${r.status}`);
  }
  throw new Error('Nepodařilo se vytvořit ID');
}

/** Najde kód kytice podle krátkého ID. */
export async function loadShort(id: string): Promise<string> {
  if (!shortEnabled()) throw new Error('Krátké odkazy nejsou nastavené');
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${TABLE}?id=eq.${encodeURIComponent(id)}&select=code`, { headers: headers() });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  const rows = (await r.json()) as { code: string }[];
  if (!rows.length) throw new Error('Kytice s tímhle odkazem neexistuje');
  return rows[0].code;
}
