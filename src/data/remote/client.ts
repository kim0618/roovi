import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { authStorage } from './authStorage';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** Supabase 클라이언트 (진짜 서버일 때만 만든다) */
export const supabase = createClient(SUPABASE_URL || 'http://localhost', SUPABASE_KEY || 'missing', {
  auth: {
    storage: authStorage,
    persistSession: true,
    autoRefreshToken: true,
    // 웹은 소셜 로그인 뒤 주소에 붙어 오는 세션을 읽는다
    detectSessionInUrl: Platform.OS === 'web',
  },
});
