// 올라온 파일 검사 (04-security 6절): 형식은 파일 앞부분으로, 위치 정보는 EXIF·XMP 안을 직접 본다.
// 앱이 보낸 Content-Type은 믿지 않는다.

export type PhotoType = 'image/jpeg' | 'image/webp';

/** 파일 앞부분으로 형식 판단. JPEG·WebP만 */
export function detectType(b: Uint8Array): PhotoType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return null;
}

/** 위치 정보가 남아 있는가: EXIF의 GPS 항목(0x8825) 또는 XMP의 GPS 값 */
export function hasLocation(b: Uint8Array, type: PhotoType): boolean {
  return type === 'image/jpeg' ? jpegHasLocation(b) : webpHasLocation(b);
}

function ascii(b: Uint8Array, at: number, n: number) {
  let s = '';
  for (let i = at; i < at + n && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

const XMP_GPS = /GPS(Latitude|Longitude|Altitude|Position)/;

function jpegHasLocation(b: Uint8Array): boolean {
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return true; // 사진 데이터 앞인데 구조가 깨짐: 위치 정보가 없다고 장담할 수 없어 거부 쪽으로
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1; // 채움 바이트
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return false; // 사진 데이터 시작: 메타데이터는 그 앞에만 있다
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return true; // 깨진 길이: 안전하게 거부
    const start = i + 4;
    const end = Math.min(b.length, i + 2 + len);
    if (marker === 0xe1) {
      if (ascii(b, start, 6) === 'Exif\0\0' && tiffHasGps(b.subarray(start + 6, end))) return true;
      if (XMP_GPS.test(ascii(b, start, end - start))) return true;
    }
    i += 2 + len;
  }
  return false;
}

function webpHasLocation(b: Uint8Array): boolean {
  let i = 12;
  while (i + 8 <= b.length) {
    const id = ascii(b, i, 4);
    const size = b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24);
    const start = i + 8;
    const end = Math.min(b.length, start + size);
    if (id === 'EXIF') {
      // 어떤 프로그램은 EXIF 덩어리 앞에 "Exif\0\0"을 붙인다
      const body = ascii(b, start, 6) === 'Exif\0\0' ? b.subarray(start + 6, end) : b.subarray(start, end);
      if (tiffHasGps(body)) return true;
    }
    if (id === 'XMP ' && XMP_GPS.test(ascii(b, start, end - start))) return true;
    i = start + size + (size & 1);
  }
  return false;
}

/** TIFF(EXIF 본체)의 첫 IFD에 GPS 항목(0x8825)이 있는가. 읽을 수 없는 구조면 있다고 본다(거부 쪽으로) */
export function tiffHasGps(t: Uint8Array): boolean {
  if (t.length < 8) return false;
  const order = ascii(t, 0, 2);
  if (order !== 'II' && order !== 'MM') return true;
  const le = order === 'II';
  const u16 = (o: number) => (le ? t[o] | (t[o + 1] << 8) : (t[o] << 8) | t[o + 1]);
  const u32 = (o: number) => (le ? (t[o] | (t[o + 1] << 8) | (t[o + 2] << 16) | (t[o + 3] << 24)) >>> 0 : ((t[o] << 24) | (t[o + 1] << 16) | (t[o + 2] << 8) | t[o + 3]) >>> 0);
  const ifd = u32(4);
  if (ifd + 2 > t.length) return true;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 2 > t.length) return true;
    if (u16(e) === 0x8825) return true;
  }
  return false;
}
