import { createClient } from '@supabase/supabase-js';

import { authStorage } from './authStorage';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** Supabase 클라이언트 (진짜 서버일 때만 만든다) */
export const supabase = createClient(SUPABASE_URL || 'http://localhost', SUPABASE_KEY || 'missing', {
  auth: {
    storage: authStorage,
    persistSession: true,
    autoRefreshToken: true,
    // 소셜 로그인은 oidc.ts가 직접 처리한다(Supabase 로그인 화면을 거치지 않음). 주소의 code·error를 Supabase가 가로채지 않게 끈다
    detectSessionInUrl: false,
  },
});
