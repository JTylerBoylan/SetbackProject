/** Small wrappers around localStorage (which can throw in private browsing). */
const NAME_KEY = 'setback:name';
const tokenKey = (code: string) => `setback:token:${code}`;

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function set(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export const storage = {
  getName: () => get(NAME_KEY) ?? '',
  setName: (name: string) => set(NAME_KEY, name),
  getToken: (code: string) => get(tokenKey(code)) ?? undefined,
  setToken: (code: string, token: string) => set(tokenKey(code), token),
  getFlag: (name: string) => get(`setback:${name}`) === '1',
  setFlag: (name: string, on: boolean) => set(`setback:${name}`, on ? '1' : '0'),
};
