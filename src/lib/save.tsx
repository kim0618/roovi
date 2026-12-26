// 기기에 저장 (12/15): 사진 한 장, STORY 이미지(9:16), 하루치 사진.
// - 아이폰·아이패드: 공유 창("이미지 저장"·인스타로 보내기). 내려받기는 사진첩이 아니라 "파일" 앱으로 가서 못 찾는다
// - 안드로이드·PC: 내려받기(PC에서 여러 장은 ZIP 하나, 안드로이드는 갤러리 Download 앨범에 보임)
// 앱(iOS·Android)은 기능 구현 단계에서 사진첩 저장(expo-media-library)으로 바꾼다.
import { useEffect, useRef } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import type { Align } from "@/data/types";
import { shortLabel, weekdayOf } from "@/lib/day";
import { closeSheet, showSheet } from "@/lib/overlay";
import { saveToLibrary } from "@/lib/saveNative";
import { captureStory } from "@/lib/storyShot";
import { INK, notify, PAPER, paperOf, POLA_PHOTO_H as PHOTO_H, textShotSize, theme, WORDMARK_FONT } from "@/ui/kit";

/** saved: 내려받음(앱은 사진첩에 넣음), shared: 공유 창에서 골랐음, cancel: 공유 창을 닫음, denied: 앱에서 사진 권한을 안 줌, fail: 실패 */
export type SaveResult = "saved" | "shared" | "cancel" | "denied" | "fail";

/** 결과 안내: 내려받았으면 토스트, 실패면 실패 토스트. 공유 창은 그 자체가 결과라 따로 안 띄운다 */
export function tellSaved(r: SaveResult, savedMessage: string) {
  if (r === "saved") notify(savedMessage);
  if (r === "fail") notify("저장하지 못했어요");
  if (r === "denied") notify("사진 저장 권한을 켜 주세요");
  return r === "saved" || r === "shared";
}

/** text: 글만 올린 사람(12/24), 사진 칸에 손글씨로 그린다 */
export type StoryImageEntry = { id: string; name: string; photo: string; text?: string; paper?: number; align?: Align };

const web = Platform.OS === "web" && typeof document !== "undefined";
const app = Platform.OS !== "web";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function fetchBlob(url: string) {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error("사진을 받지 못했어요");
  return res.blob();
}

/** 파일 이름에 못 쓰는 글자를 뺀다 */
export function fileName(...parts: string[]) {
  return parts
    .join("-")
    .replace(/[\\/:*?"<>|\s]+/g, "_")
    .slice(0, 80);
}

/**
 * 공유 창으로 저장할 기기인가: 아이폰·아이패드만.
 * 아이폰 사파리는 내려받으면 사진첩이 아니라 "파일" 앱으로 가고, 공유 창에 "이미지 저장"이 있다.
 * 안드로이드 공유 창에는 "사진에 저장"이 없고(12/15 에뮬레이터 확인), 내려받은 사진은 갤러리 Download 앨범에 바로 보이므로 내려받기
 */
function canShareFiles(files: File[]) {
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const force =
    __DEV__ &&
    (window as unknown as { __rooviForceShare?: boolean }).__rooviForceShare; // 시험용: 안드로이드에서 공유 창 경로 확인
  return (
    (ios || !!force) &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files })
  );
}

/** 만든 파일을 기기로: 아이폰은 공유 창, 안드로이드는 한 장씩 내려받기(갤러리에 보이게), PC는 내려받기(여러 장이면 ZIP) */
async function deliver(files: File[], zipName: string): Promise<SaveResult> {
  if (canShareFiles(files)) {
    try {
      await navigator.share({ files });
      return "shared";
    } catch (e) {
      const why = e instanceof Error ? e.name : "";
      if (why === "AbortError") return "cancel";
      // 사진을 준비하는 사이 "누른 순간"이 지나 공유 창이 거절됨(아이폰 사파리 등) → 한 번 더 누르게
      if (why === "NotAllowedError") return shareByTap(files);
    }
  }
  const touch =
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (files.length === 1) download(files[0], files[0].name);
  else if (touch) {
    for (const [i, f] of files.entries()) {
      if (i) await new Promise((r) => setTimeout(r, 400));
      download(f, f.name);
    }
  } else
    download(
      makeZip(
        await Promise.all(
          files.map(async (f) => ({
            name: f.name,
            data: new Uint8Array(await f.arrayBuffer()),
          })),
        ),
      ),
      `${zipName}.zip`,
    );
  return "saved";
}

/** 준비된 파일을 공유 창으로 보내는 버튼 하나짜리 창. 누르는 그 순간에 공유 창을 연다 */
function shareByTap(files: File[]) {
  return new Promise<SaveResult>((resolve) => {
    let done = false;
    const finish = (r: SaveResult) => {
      if (done) return;
      done = true;
      resolve(r);
    };
    showSheet(<ShareReady files={files} finish={finish} />);
  });
}

function ShareReady({
  files,
  finish,
}: {
  files: File[];
  finish: (r: SaveResult) => void;
}) {
  // 창을 그냥 닫으면(바깥 누르기·뒤로) 취소
  const ref = useRef(finish);
  useEffect(() => () => ref.current("cancel"), []);
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 6, gap: 14 }}>
      <Text
        style={{
          color: theme.text,
          fontSize: 17,
          fontWeight: "800",
          textAlign: "center",
        }}
      >
        {files.length > 1
          ? `사진 ${files.length}장이 준비됐어요`
          : "준비됐어요"}
      </Text>
      <Pressable
        onPress={() => {
          navigator.share({ files }).then(
            () => finish("shared"),
            (e: unknown) =>
              finish(
                e instanceof Error && e.name === "AbortError"
                  ? "cancel"
                  : "fail",
              ),
          );
          closeSheet();
        }}
        accessibilityRole="button"
        style={({ pressed }) => ({
          height: 52,
          borderRadius: 14,
          backgroundColor: theme.primary,
          alignItems: "center",
          justifyContent: "center",
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Text style={{ color: "#fff", fontSize: 16, fontWeight: "800" }}>
          저장
        </Text>
      </Pressable>
    </View>
  );
}

const asFile = (blob: Blob, name: string) =>
  new File([blob], name, { type: blob.type || "image/jpeg" });

/** 사진 한 장 저장 */
export async function savePhoto(
  url: string,
  name: string,
): Promise<SaveResult> {
  if (app) return saveToLibrary([{ src: url, name }]);
  if (!web) return "fail";
  try {
    return await deliver([asFile(await fetchBlob(url), `${name}.jpg`)], name);
  } catch {
    return "fail";
  }
}

/** 여러 장 저장: 아이폰은 공유 창에 여러 장, 안드로이드는 한 장씩, PC는 ZIP 하나(압축 없이 묶기만: 사진은 이미 압축돼 있다) */
export async function saveZip(
  files: { url: string; name: string }[],
  zipName: string,
): Promise<SaveResult> {
  if (app) return saveToLibrary(files.map((f) => ({ src: f.url, name: f.name })));
  if (!web || !files.length) return "fail";
  try {
    return await deliver(
      await Promise.all(
        files.map(async (f) => asFile(await fetchBlob(f.url), `${f.name}.jpg`)),
      ),
      zipName,
    );
  } catch {
    return "fail";
  }
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(d: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(files: { name: string; data: Uint8Array }[]) {
  const enc = new TextEncoder();
  const d = new Date();
  const time =
    (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date =
    ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true); // 이름이 UTF-8(한글 이름)
    head.setUint16(8, 0, true); // 압축 안 함
    head.setUint16(10, time, true);
    head.setUint16(12, date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, f.data.length, true);
    head.setUint32(22, f.data.length, true);
    head.setUint16(26, name.length, true);
    parts.push(new Uint8Array(head.buffer), name, f.data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(12, time, true);
    cen.setUint16(14, date, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob(
    [...parts, ...central, new Uint8Array(end.buffer)].map(
      (p) => p.slice().buffer as ArrayBuffer,
    ),
    { type: "application/zip" },
  );
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((ok, fail) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error("사진을 받지 못했어요"));
    img.src = url;
  });
}

/**
 * STORY 이미지(1080×1920) 저장. 모양은 StoryCanvas(preview 아님)와 같게 그린다:
 * 검정 배경, 기울어진 폴라로이드(손글씨 이름), 아래 가는 선 + 룸 이름·날짜 + roovi.
 * StoryCanvas의 배치 규칙을 바꾸면 여기도 같이 바꾼다.
 */
export async function saveStoryImage(
  entries: StoryImageEntry[],
  roomName: string,
  date: string,
  name: string,
): Promise<SaveResult> {
  if (app) {
    if (!entries.length) return "fail";
    const uri = await captureStory(entries, roomName, date);
    return uri ? saveToLibrary([{ src: uri, name }]) : "fail";
  }
  if (!web || !entries.length) return "fail";
  try {
    const W = 1080;
    const H = 1920;
    const k = W / 358;
    const HAND = "NanumPenScript";
    await Promise.all([
      document.fonts.load(`40px "${HAND}"`),
      document.fonts.load(`40px "${WORDMARK_FONT}"`),
    ]);
    const imgs = await Promise.all(entries.map((e) => (e.text ? null : loadImage(e.photo))));
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const g = cv.getContext("2d")!;

    // 배경
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1D1A1E");
    bg.addColorStop(1, "#111013");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const glow = g.createLinearGradient(0, 0, W * 0.6, H * 0.5);
    glow.addColorStop(0, "rgba(255,240,225,0.06)");
    glow.addColorStop(1, "rgba(255,240,225,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    // 아래 띠 높이: 선 1 + 간격 10 + 룸 이름 줄 + 2 + 날짜 줄
    const padX = 20 * k;
    const padTop = H * 0.12;
    const padBottom = H * 0.1;
    const roomSize = 22 * k;
    const dateSize = 13 * k;
    const band = 1 + 10 * k + roomSize * 1.25 + 2 * k + dateSize * 1.3;
    const area = {
      x: padX,
      y: padTop,
      w: W - padX * 2,
      h: H - padTop - padBottom - 18 * k - band,
    };

    // 폴라로이드 배치 (StoryCanvas와 같은 계산)
    const n = entries.length;
    const TILT = [-2, 1.6, 1.2, -1.5, 2, -1, -1.8, 1.3, 2.1, -1.2];
    const cols = n <= 1 ? 1 : n <= 6 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const stack = rows >= 3;
    const OVER = 0.15;
    const gapX = (cols >= 3 ? -4 : stack ? 6 : 14) * k;
    const gapY = (cols >= 3 ? 8 : 12) * k;
    const fit = (w: number) => {
      const pad = Math.max(4 * k, w * 0.05);
      const bottom = Math.max(18 * k, w * 0.2);
      return { w, pad, bottom, h: pad + (w - pad * 2) * PHOTO_H + bottom };
    };
    const totalH = (c: { h: number }) =>
      stack
        ? c.h * rows - c.h * OVER * (rows - 1)
        : c.h * rows + gapY * (rows - 1);
    // 쌓는 줄은 좌우로 6%씩 어긋나고 기울기도 있어, 폭에 맞출 때 그만큼(약 0.2장) 남겨야 양끝이 칸에 잘리지 않는다(12/24 8명에서 잘림)
    let w = n <= 1 ? area.w * 0.78 : (area.w - gapX * (cols - 1)) / (cols + (stack ? 0.2 : 0));
    while (w > 0 && totalH(fit(w)) > area.h) w -= 1;
    const card = fit(Math.max(0, w));
    const nameSize = Math.max(15 * k, Math.min(26 * k, card.w * 0.15));
    let y = area.y + (area.h - totalH(card)) / 2;
    // 겹쳐 쌓을 땐 윗줄이 위에 온다(화면 StoryCanvas의 zIndex와 같게). 차례대로 그리면 아랫줄이 윗줄 이름 칸을 덮었다(12/23 갤럭시 저장본)
    const draws: (() => void)[][] = [];
    for (let r = 0; r < rows; r++) {
      const rowDraws: (() => void)[] = [];
      draws.push(rowDraws);
      const row = entries.slice(r * cols, r * cols + cols);
      const rowW = row.length * card.w + gapX * (row.length - 1);
      let x =
        area.x +
        (area.w - rowW) / 2 +
        (stack ? (r % 2 ? 1 : -1) * card.w * 0.06 : 0);
      row.forEach((e, c) => {
        const i = r * cols + c;
        const cx = x + card.w / 2;
        const cy = y + card.h / 2;
        rowDraws.push(() => {
        g.save();
        g.translate(cx, cy);
        g.rotate((TILT[i % TILT.length] * Math.PI) / 180);
        g.translate(-card.w / 2, -card.h / 2);
        g.shadowColor = "rgba(0,0,0,0.5)";
        g.shadowBlur = 8 * k;
        g.shadowOffsetY = 4 * k;
        g.fillStyle = PAPER;
        g.fillRect(0, 0, card.w, card.h);
        g.shadowColor = "transparent";
        const side = card.w - card.pad * 2;
        const photoH = side * PHOTO_H;
        const img = imgs[i];
        if (!img) {
          // 글 카드: 화면의 TextShot과 같은 종이색·크기 규칙(칸 폭 240 기준), 정렬도 화면과 같게(12/26, 없으면 가운데)
          const pp = paperOf(e.paper);
          g.fillStyle = pp.bg;
          g.fillRect(card.pad, card.pad, side, photoH);
          const text = e.text ?? "";
          const size = textShotSize(text) * (side / 240);
          g.font = `${size}px "${HAND}"`;
          const al = e.align ?? "center";
          g.textAlign = al;
          g.textBaseline = "middle";
          const inner = side - 44 * (side / 240);
          const lines = wrap(g, text, inner);
          const lh = size * 1.3;
          const top = card.pad + photoH / 2 - ((lines.length - 1) * lh) / 2;
          if (pp.rule) {
            // 공책 줄: 화면과 같이 글 줄 칸의 아래마다 가로줄(글 첫 줄 칸 위 = top - lh/2)
            g.save();
            g.beginPath();
            g.rect(card.pad, card.pad, side, photoH);
            g.clip();
            g.strokeStyle = pp.rule;
            g.lineWidth = Math.max(1, k);
            for (let ly = top - lh / 2 + lh - Math.ceil((top - lh / 2 - card.pad) / lh) * lh; ly < card.pad + photoH; ly += lh) {
              g.beginPath();
              g.moveTo(card.pad, ly);
              g.lineTo(card.pad + side, ly);
              g.stroke();
            }
            g.restore();
          }
          g.fillStyle = pp.ink;
          const x = al === "left" ? card.pad + (side - inner) / 2 : al === "right" ? card.pad + (side + inner) / 2 : card.pad + side / 2;
          lines.forEach((l, j) => g.fillText(l, x, top + j * lh));
          g.textAlign = "left";
        } else {
        // 4:5로 가운데를 잘라 넣는다(화면의 contentFit cover와 같게)
        const sw = Math.min(img.width, img.height / PHOTO_H);
        const sh = sw * PHOTO_H;
        g.drawImage(
          img,
          (img.width - sw) / 2,
          (img.height - sh) / 2,
          sw,
          sh,
          card.pad,
          card.pad,
          side,
          photoH,
        );
        }
        g.fillStyle = INK;
        g.font = `${nameSize}px "${HAND}"`;
        g.textBaseline = "middle";
        g.fillText(
          clip(g, e.name, side),
          card.pad,
          card.pad + photoH + card.bottom / 2,
        );
        g.restore();
        });
        x += card.w + gapX;
      });
      y += card.h + (stack ? -card.h * OVER : gapY);
    }
    for (const rowDraws of [...draws].reverse()) rowDraws.forEach((d) => d());

    // 아래 띠
    const bandY = H - padBottom - band;
    g.fillStyle = "rgba(255,255,255,0.22)";
    g.fillRect(padX, bandY, W - padX * 2, 1 * k);
    const textBottom = H - padBottom;
    g.textBaseline = "alphabetic";
    const markSize = 20 * k;
    g.font = `${markSize}px "${WORDMARK_FONT}"`;
    const mark: [string, string][] = [
      ["r", "#F0304F"],
      ["oo", "#F2EEE8"],
      ["v", "#F0304F"],
      ["i", "#F2EEE8"],
    ];
    const markW = mark.reduce((a, [t]) => a + g.measureText(t).width, 0);
    let mx = W - padX - markW;
    for (const [t, color] of mark) {
      g.fillStyle = color;
      g.fillText(t, mx, textBottom - dateSize * 0.3);
      mx += g.measureText(t).width;
    }
    g.fillStyle = "#F2EEE8";
    g.font = `800 ${roomSize}px system-ui, -apple-system, "Noto Sans KR", sans-serif`;
    g.fillText(
      clip(g, roomName, W - padX * 2 - markW - 12 * k),
      padX,
      bandY + 1 + 10 * k + roomSize,
    );
    g.fillStyle = "rgba(242,238,232,0.65)";
    g.font = `500 ${dateSize}px system-ui, -apple-system, "Noto Sans KR", sans-serif`;
    g.fillText(
      `${shortLabel(date)} ${weekdayOf(date)}`,
      padX,
      textBottom - dateSize * 0.3,
    );

    const blob = await new Promise<Blob | null>((ok) =>
      cv.toBlob(ok, "image/jpeg", 0.92),
    );
    if (!blob) return "fail";
    return await deliver([asFile(blob, `${name}.jpg`)], name);
  } catch {
    return "fail";
  }
}

/** 칸 폭에 맞춰 줄을 나눈다: 띄어쓰기에서 먼저, 한 낱말이 칸보다 길면 글자 단위로 */
function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  // 글 카드 줄바꿈(12/24): 문단마다 따로 접는다. 빈 줄도 한 줄로 남긴다
  const paras = text.split("\n");
  if (paras.length > 1) return paras.flatMap((p) => (p.trim() ? wrap(g, p, max) : [""]));
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= max) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = "";
    for (const ch of Array.from(word)) {
      if (g.measureText(line + ch).width > max && line) {
        out.push(line);
        line = ch;
      } else line += ch;
    }
  }
  if (line) out.push(line);
  return out;
}

/** 칸보다 길면 끝을 …로 줄인다 */
function clip(g: CanvasRenderingContext2D, text: string, max: number) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}
