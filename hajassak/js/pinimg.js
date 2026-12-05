/** 1.7.0 도면 위치 이미지: 하자의 핀(planId, x, y)이 도면 어디인지 보여 주는 그림 한 장(캔버스).
 *  - 위: 도면명·층 라벨(예: 지하주차장_B1) + 하자 번호·위치
 *  - 가운데: 핀 둘레를 원본 크기 가까이 잘라 낸 그림 + 빨간 핀(번호)
 *  - 아래: 도면 전체 축소판(핀 점·잘라 낸 범위) + 공종·내용
 *  - 도면 원본은 건드리지 않고(읽기만), 보내는 사본에만 그린다. 서버로 도면을 올리지 않는다(업체 링크는 이 카드 한 장만 올림). */
import { FONT, wrapText } from "./reqimg.js";

const W = 760, PAD = 20, CW = 720, CH = 540, HEAD = 84, SRC_W = 600; // 원본 600px 폭 범위를 720px로 보여 줌
const RED = "#e11d1d", INK = "#111827", SUB = "#4b5563";
const f = (px, w = 400) => `${w} ${px}px ${FONT}`;
const toBlob = (cv, type, q) => new Promise((r) => cv.toBlob(r, type, q));

export const validPin = (p) => !!p && p.planId != null && p.planId !== "" && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/** 도면 라벨: 이름 + 층(이름에 이미 층이 들어 있으면 그대로) */
export function planLabel(plan) {
  const n = String(plan?.name || "").trim() || "도면"; const fl = String(plan?.floors ?? "").trim();
  if (!fl || n.includes(fl)) return n;
  return `${n}_${fl}`;
}
const shortHash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
/** 핀·도면이 바뀌면 달라지는 표식(업체 링크 이미지 문서 id에 씀) */
export const pinSig = (d, plan) => shortHash(`${d.pin.planId}|${d.pin.x.toFixed(4)}|${d.pin.y.toFixed(4)}|${plan?.name}|${plan?.floors}|${plan?.blob?.size || 0}`);

/** 핀이 있고 도면 그림이 이 기기에 있는 하자만 → 카드 만들 목록. no는 요청서 표의 번호와 같게 */
export function pinEntries(list, plans, { noOf = (d, i) => i + 1, locText = () => "", tradeText = () => "" } = {}) {
  const out = []; let missing = 0;
  list.forEach((d, i) => {
    if (!validPin(d?.pin)) return;
    const plan = plans.find((p) => p.id === d.pin.planId);
    if (!plan?.blob) { missing++; return; }
    out.push({ d, plan, x: d.pin.x, y: d.pin.y, no: noOf(d, i), loc: locText(d) || "", trade: tradeText(d) || "", content: d.content || d.note || d.desc || "" });
  });
  out.missing = missing; return out;
}

function pinMark(ctx, x, y, no, k = 1) {
  const R = 24 * k, cy = y - 46 * k;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x - R * 0.2, y - 22 * k, x - R, cy + R * 0.8, x - R, cy);
  ctx.arc(x, cy, R, Math.PI, 0, false); ctx.bezierCurveTo(x + R, cy + R * 0.8, x + R * 0.2, y - 22 * k, x, y); ctx.closePath();
  ctx.fillStyle = RED; ctx.strokeStyle = "#fff"; ctx.lineWidth = 4 * k; ctx.lineJoin = "round"; ctx.shadowColor = "#0006"; ctx.shadowBlur = 6; ctx.stroke(); ctx.shadowBlur = 0; ctx.fill();
  ctx.beginPath(); ctx.arc(x, cy, R * 0.66, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
  if (no != null && no !== "") { ctx.fillStyle = RED; ctx.font = f(String(no).length > 2 ? 17 * k : 22 * k, 800); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(no), x, cy + 1); }
  else { ctx.beginPath(); ctx.arc(x, cy, R * 0.28, 0, Math.PI * 2); ctx.fillStyle = RED; ctx.fill(); }
  ctx.beginPath(); ctx.arc(x, y, 5 * k, 0, Math.PI * 2); ctx.fillStyle = RED; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5 * k; ctx.stroke(); ctx.fill();
  ctx.restore();
}

function drawCard(bm, e) {
  const bw = bm.width, bh = bm.height;
  // 잘라 낼 범위(원본 픽셀) — 핀이 가운데, 도면 밖으로 나가지 않게
  let sw = Math.min(bw, SRC_W), sh = sw * CH / CW; if (sh > bh) { sh = bh; sw = sh * CW / CH; }
  const px = e.x * bw, py = e.y * bh;
  const sx = Math.max(0, Math.min(bw - sw, px - sw / 2)), sy = Math.max(0, Math.min(bh - sh, py - sh / 2)), k = CW / sw;
  const thMax = 280, thH = 200, ts = Math.min(thMax / bw, thH / bh), tw = Math.round(bw * ts), th = Math.round(bh * ts);
  const y1 = HEAD + 16 + CH + 16, H = y1 + th + 24;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const ctx = cv.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.imageSmoothingQuality = "high";
  // 머리띠
  ctx.fillStyle = "#0f3d38"; ctx.fillRect(0, 0, W, HEAD);
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = f(28, 800);
  const t1 = `${e.no ? `No.${e.no}  ` : ""}${e.loc || "위치 미지정"}`; ctx.fillText(wrapText(ctx, t1, W - PAD * 2, 1)[0], PAD, 38);
  ctx.fillStyle = "#b7e3dc"; ctx.font = f(22, 700); ctx.fillText(`도면 위치 · ${wrapText(ctx, planLabel(e.plan), W - PAD * 2 - 130, 1)[0]}`, PAD, 68);
  // 잘라 낸 도면 + 핀
  ctx.save(); ctx.beginPath(); ctx.rect(PAD, HEAD + 16, CW, CH); ctx.clip();
  ctx.fillStyle = "#fff"; ctx.fillRect(PAD, HEAD + 16, CW, CH);
  ctx.drawImage(bm, sx, sy, sw, sh, PAD, HEAD + 16, CW, CH);
  const mx = PAD + (px - sx) * k, my = HEAD + 16 + (py - sy) * k;
  ctx.beginPath(); ctx.arc(mx, my, 34, 0, Math.PI * 2); ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.setLineDash([7, 5]); ctx.stroke(); ctx.setLineDash([]);
  pinMark(ctx, mx, my, e.no); ctx.restore();
  ctx.strokeStyle = "#9ca3af"; ctx.lineWidth = 2; ctx.strokeRect(PAD, HEAD + 16, CW, CH);
  // 전체 도면 축소판
  ctx.fillStyle = "#fff"; ctx.fillRect(PAD, y1, tw, th); ctx.drawImage(bm, 0, 0, bw, bh, PAD, y1, tw, th);
  ctx.strokeStyle = "#6b7280"; ctx.lineWidth = 2; ctx.strokeRect(PAD, y1, tw, th);
  ctx.strokeStyle = RED; ctx.lineWidth = 2; ctx.strokeRect(PAD + sx * ts, y1 + sy * ts, sw * ts, sh * ts);
  const tx = PAD + px * ts, ty = y1 + py * ts; ctx.beginPath(); ctx.arc(tx, ty, 7, 0, Math.PI * 2); ctx.fillStyle = RED; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.stroke(); ctx.fill();
  // 글
  const x2 = PAD + tw + 20, w2 = W - x2 - PAD; ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = SUB; ctx.font = f(19, 700); ctx.fillText("전체 도면에서의 위치(빨간 점·네모)", x2, y1 + 22);
  let yy = y1 + 54; ctx.fillStyle = INK; ctx.font = f(24, 800);
  for (const ln of wrapText(ctx, planLabel(e.plan), w2, 2)) { ctx.fillText(ln, x2, yy); yy += 30; }
  if (e.trade) { ctx.fillStyle = SUB; ctx.font = f(21, 700); for (const ln of wrapText(ctx, e.trade, w2, 1)) { ctx.fillText(ln, x2, yy + 4); yy += 28; } }
  if (e.content) { ctx.fillStyle = INK; ctx.font = f(21, 400); const ls = wrapText(ctx, e.content, w2, 3); for (const ln of ls) { ctx.fillText(ln, x2, yy + 6); yy += 27; } }
  return cv;
}

/** 카드 만들기 → [{ d, no, loc, blob, type }]. 같은 도면은 한 번만 읽음 */
export async function renderPinCards(entries, { type = "image/jpeg", q = 0.9 } = {}) {
  try { await document.fonts?.ready; } catch { /* 글꼴 대기 실패는 무시 */ }
  const bms = new Map(); const out = [];
  try {
    for (const e of entries) {
      let bm = bms.get(e.plan.id);
      if (!bm) { bm = await createImageBitmap(e.plan.blob); bms.set(e.plan.id, bm); }
      const cv = drawCard(bm, e); const blob = await toBlob(cv, type, q); cv.width = cv.height = 0;
      if (blob) out.push({ d: e.d, no: e.no, loc: e.loc, blob, type });
    }
  } finally { for (const b of bms.values()) b.close?.(); }
  return out;
}

/** 카드 여러 장을 세로로 이어 붙여 장수 줄이기(per장씩) → [{ blob, nos }] */
export async function packPinPages(cards, { per = 1, type = "image/png", q = 0.9 } = {}) {
  const out = [];
  for (let i = 0; i < cards.length; i += per) {
    const grp = cards.slice(i, i + per);
    if (grp.length === 1 && grp[0].type === type) { out.push({ blob: grp[0].blob, nos: [grp[0].no] }); continue; }
    const bms = await Promise.all(grp.map((c) => createImageBitmap(c.blob)));
    const gap = 16, h = bms.reduce((a, b) => a + b.height, 0) + gap * (bms.length - 1);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = h; const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, W, h);
    let y = 0; for (const b of bms) { x.drawImage(b, 0, y); y += b.height + gap; b.close?.(); }
    out.push({ blob: await toBlob(cv, type, q), nos: grp.map((c) => c.no) }); cv.width = cv.height = 0;
  }
  return out;
}
/** 카드 수에 맞춘 묶음 크기: 적으면 한 건씩, 많으면 둘씩 */
export const perPage = (n) => (n <= 6 ? 1 : 2);
export const pinFileName = (pg, ext = "png") => `도면위치_${pg.nos.length > 1 ? `${pg.nos[0]}-${pg.nos[pg.nos.length - 1]}` : pg.nos[0] || 1}.${ext}`;
