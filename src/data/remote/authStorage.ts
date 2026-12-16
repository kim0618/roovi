import * as SecureStore from 'expo-secure-store';

/**
 * 앱의 로그인 정보 저장소: 기기 보안 저장소(04-security 3절).
 * 보안 저장소는 값 하나가 2KB를 넘으면 경고·실패할 수 있어 잘라서 넣는다.
 */
const CHUNK = 1800;
const n = (key: string) => `${key.replace(/[^A-Za-z0-9._-]/g, '_')}`;

export const authStorage = {
  async getItem(key: string): Promise<string | null> {
    const count = Number(await SecureStore.getItemAsync(`${n(key)}.n`));
    if (!count) return null;
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const p = await SecureStore.getItemAsync(`${n(key)}.${i}`);
      if (p == null) return null;
      parts.push(p);
    }
    return parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    await this.removeItem(key);
    const count = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < count; i++) await SecureStore.setItemAsync(`${n(key)}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(`${n(key)}.n`, String(count));
  },
  async removeItem(key: string): Promise<void> {
    const count = Number(await SecureStore.getItemAsync(`${n(key)}.n`));
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${n(key)}.${i}`);
    await SecureStore.deleteItemAsync(`${n(key)}.n`);
  },
};
