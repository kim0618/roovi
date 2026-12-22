/**
 * 카카오·구글 로그인(웹, 12/21). Supabase 로그인 화면을 거치지 않고 브라우저가 그 회사의 신분증(ID 토큰)을 받아
 * supabase.auth.signInWithIdToken으로 내민다. 그래서 구글 화면에 supabase.co 대신 우리 주소가 보이고, 시크릿이 필요 없다.
 * - 구글: response_type=id_token, 토큰이 주소 # 뒤로 바로 온다
 * - 카카오: 코드로 받아 브라우저에서 토큰으로 바꾼다(PKCE). 이메일 없이 닉네임만(비즈 앱 불필요, 프로필 사진은 쓰지 않아 요청 안 함)
 * nonce는 원문을 보관하고 회사에는 SHA-256 값을 보낸다(Supabase가 원문을 해시해 토큰 값과 비교한다)
 */
import { supabase } from './client';
import { GOOGLE_CLIENT_ID, KAKAO_REST_KEY } from './config';

export type SocialProvider = 'kakao' | 'google';

const KEY = 'roovi-oidc';
type Pending = { provider: SocialProvider; state: string; nonce: string; verifier?: string; next: string };

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

const redirectUri = () => `${window.location.origin}/auth/callback`;

export function oidcReady(provider: SocialProvider) {
  return !!(provider === 'google' ? GOOGLE_CLIENT_ID : KAKAO_REST_KEY);
}

/** 그 회사 로그인 화면으로 넘긴다(돌아오면 /auth/callback) */
export async function startOidc(provider: SocialProvider, next: string): Promise<void> {
  const state = rand();
  const nonce = rand();
  const hashed = hex(await sha256(nonce));
  const p: Pending = { provider, state, nonce, next };
  let url: string;
  if (provider === 'google') {
    url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri(),
      response_type: 'id_token',
      scope: 'openid email profile',
      nonce: hashed,
      state,
      prompt: 'select_account',
    })}`;
  } else {
    p.verifier = rand(48);
    url = `https://kauth.kakao.com/oauth/authorize?${new URLSearchParams({
      client_id: KAKAO_REST_KEY,
      redirect_uri: redirectUri(),
      response_type: 'code',
      scope: 'openid,profile_nickname',
      nonce: hashed,
      state,
      code_challenge: b64url(await sha256(p.verifier)),
      code_challenge_method: 'S256',
    })}`;
  }
  sessionStorage.setItem(KEY, JSON.stringify(p));
  window.location.assign(url);
}

/**
 * /auth/callback에서 부른다. 돌아온 값을 확인하고 Supabase 세션을 만든다.
 * 반환: 로그인 뒤 갈 곳(next). 진행 중인 로그인이 없으면 null, 취소·위조·실패면 throw
 */
export async function finishOidc(): Promise<string | null> {
  const raw = sessionStorage.getItem(KEY);
  if (!raw) return null;
  sessionStorage.removeItem(KEY);
  const p = JSON.parse(raw) as Pending;
  const q = new URLSearchParams(window.location.search);
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  // 토큰·코드가 주소창·방문 기록에 남지 않게 바로 지운다
  window.history.replaceState(null, '', window.location.pathname);
  const got = (k: string) => h.get(k) ?? q.get(k);
  if (got('error')) throw new Error(got('error') ?? 'cancelled');
  if (got('state') !== p.state) throw new Error('state mismatch');

  let token: string | null;
  if (p.provider === 'google') token = h.get('id_token');
  else {
    const res = await fetch('https://kauth.kakao.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: KAKAO_REST_KEY,
        redirect_uri: redirectUri(),
        code: q.get('code') ?? '',
        code_verifier: p.verifier ?? '',
      }),
    });
    token = res.ok ? ((await res.json()) as { id_token?: string }).id_token ?? null : null;
  }
  if (!token) throw new Error('no id_token');
  const { error } = await supabase.auth.signInWithIdToken({ provider: p.provider, token, nonce: p.nonce });
  if (error) throw error;
  return p.next;
}
