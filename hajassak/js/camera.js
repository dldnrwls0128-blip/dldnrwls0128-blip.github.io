/** 1.7.1 앱 안 카메라(인앱 카메라). 1.7.3: ImageCapture.takePhoto 우선, 방향 추정 회전 제거.
 *  안드로이드 크롬/PWA에서 <input type="file" capture>로 기본 카메라 앱을 부르면 브라우저 탭이 뒤로 내려가
 *  메모리 부족으로 정리되고 "Unable to complete previous operation due to low memory" 오류가 난다.
 *  → getUserMedia로 앱 안에서 후면 카메라를 띄우고 <canvas>로 한 장을 찍어 JPEG File로 돌려준다.
 *  반환: File[] (촬영 1장, 또는 오버레이의 ‘앨범에서 선택’으로 고른 사진들) | [] (취소) */
import { pushLayer, closeLayer } from "./ui.js";

let active = null; // 한 번에 하나만

/** 1.7.2 화면 방향. 안드로이드 크롬은 세로로 들면 카메라 프레임도 세로(가로·세로 길이를 바꿔서)로 준다.
 *  그래서 요청 크기도 화면 방향에 맞춘다: 세로 화면 → 1080×1920, 가로 화면 → 1920×1080. */
function screenPortrait() {
  const t = screen.orientation?.type;
  if (t) return t.startsWith("portrait");
  return window.innerHeight >= window.innerWidth;
}
function screenAngle() {
  const a = screen.orientation?.angle ?? (typeof window.orientation === "number" ? window.orientation : 0);
  return ((Number(a) % 360) + 360) % 360;
}
async function openStream() {
  const md = navigator.mediaDevices;
  const port = screenPortrait();
  const big = { ideal: 1920 }, small = { ideal: 1080 };
  const tries = [
    { video: { facingMode: { ideal: "environment" }, width: port ? small : big, height: port ? big : small }, audio: false },
    { video: { facingMode: "environment" }, audio: false },
    { video: true, audio: false },
  ];
  let last;
  for (const c of tries) {
    try { return await md.getUserMedia(c); }
    catch (e) {
      last = e;
      if (e && ["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(e.name)) throw e;
    }
  }
  throw last || new Error("camera");
}
/** 1.7.3 <video> 프레임을 보이는 그대로 캔버스에 옮긴다(회전 추정 없음 → 뷰파인더와 항상 같은 방향). */
function drawFrame(video) {
  const c = document.createElement("canvas"); c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
  return c;
}
const toJpeg = (c, q = 0.92) => new Promise((r) => c.toBlob(r, "image/jpeg", q));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

/** 1.7.3 ImageCapture.takePhoto(): 안드로이드 카메라가 찍는 사진(기기 방향 정보가 반영된 JPEG).
 *  EXIF 방향은 createImageBitmap(from-image)로 픽셀에 구워 넣고, 긴 변 최대 1920px JPEG로 만든다. */
async function takePhotoBlob(track) {
  if (typeof window.ImageCapture !== "function" || !track) return null;
  const blob = await withTimeout(new ImageCapture(track).takePhoto(), 2500);
  if (!blob || !blob.size) throw new Error("empty photo");
  let src, w, h, close = () => {};
  try {
    if (typeof createImageBitmap !== "function") throw new Error("no bitmap");
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    src = bmp; w = bmp.width; h = bmp.height; close = () => bmp.close?.();
  } catch {
    const url = URL.createObjectURL(blob);
    try { const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("decode")); i.src = url; }); src = img; w = img.naturalWidth; h = img.naturalHeight; }
    finally { setTimeout(() => URL.revokeObjectURL(url), 10000); }
  }
  if (!w || !h) { close(); throw new Error("decode"); }
  const k = Math.min(1, 1920 / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height); close();
  const out = await toJpeg(c); const size = [c.width, c.height]; c.width = c.height = 0;
  if (!out) throw new Error("encode");
  return { blob: out, size };
}
const stopStream = (s) => { try { s?.getTracks().forEach((t) => { try { t.stop(); } catch {} }); } catch {} };

function reasonText(e) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return "이 환경에서는 앱 안 카메라를 쓸 수 없어요(보안 연결 HTTPS가 필요해요).";
  const n = e?.name || "";
  if (n === "NotAllowedError" || n === "PermissionDeniedError" || n === "SecurityError") return "카메라 권한이 허용되지 않았어요. 브라우저 설정에서 카메라를 허용하면 앱 안에서 바로 찍을 수 있어요.";
  if (n === "NotFoundError" || n === "DevicesNotFoundError" || n === "OverconstrainedError") return "사용할 수 있는 카메라를 찾지 못했어요.";
  if (n === "NotReadableError" || n === "TrackStartError") return "다른 앱이 카메라를 쓰고 있어 열 수 없어요.";
  return "카메라를 열 수 없어요.";
}

export function openInAppCamera() {
  if (active) return Promise.resolve([]);
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "icam"; el.id = "inapp-cam"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "앱 안 카메라");
    el.innerHTML = `
      <video class="icam-v" playsinline autoplay muted></video>
      <div class="icam-top"><button type="button" class="icam-x" data-c="close" aria-label="닫기">✕</button><span class="icam-title">📷 촬영</span></div>
      <div class="icam-msg" hidden><p class="icam-msg-t"></p><p class="icam-msg-s">아래 <b>앨범에서 선택</b>으로 사진을 고를 수 있어요.</p></div>
      <p class="icam-wait">카메라 여는 중…</p>
      <div class="icam-bar">
        <button type="button" class="icam-alb" data-c="album">🖼 앨범에서 선택</button>
        <button type="button" class="icam-shutter" data-c="shot" aria-label="사진 찍기" disabled><span></span></button>
        <button type="button" class="icam-cancel" data-c="close">취소</button>
      </div>`;
    document.body.appendChild(el);
    document.body.classList.add("icam-open");
    const video = el.querySelector("video"); video.playsInline = true; video.muted = true; video.setAttribute("playsinline", "");
    const shutter = el.querySelector(".icam-shutter");
    const st = { stream: null, done: false, result: [], layer: null, busy: false };
    active = st;

    const release = () => { stopStream(st.stream); st.stream = null; try { video.srcObject = null; } catch {} };
    const onHide = () => { if (document.visibilityState === "hidden") { release(); shutter.disabled = true; } else if (!st.done && !st.stream && el.querySelector(".icam-msg").hidden) start(); };
    const onPageHide = () => release();
    const cleanup = () => {
      release();
      document.removeEventListener("visibilitychange", onHide); window.removeEventListener("pagehide", onPageHide);
      el.remove(); document.body.classList.remove("icam-open"); active = null;
    };
    const finish = (result) => {
      if (st.done) return; st.done = true; st.result = result;
      release(); // 닫기 전에 먼저 카메라 해제
      closeLayer(st.layer);
    };
    // 안드로이드 뒤로가기로 닫혀도 카메라 해제 + 결과 전달
    st.layer = pushLayer(() => { st.done = true; cleanup(); resolve(st.result); });
    document.addEventListener("visibilitychange", onHide); window.addEventListener("pagehide", onPageHide);

    const showMsg = (e) => {
      release();
      el.querySelector(".icam-wait").hidden = true;
      const m = el.querySelector(".icam-msg"); m.hidden = false; m.querySelector(".icam-msg-t").textContent = reasonText(e);
      shutter.disabled = true; el.classList.add("icam-err");
    };
    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return showMsg(null);
      el.querySelector(".icam-wait").hidden = false;
      let s;
      try { s = await openStream(); } catch (e) { if (!st.done) showMsg(e); return; }
      if (st.done || document.visibilityState === "hidden") { stopStream(s); return; } // 늦게 열린 스트림도 해제
      st.stream = s; video.srcObject = s;
      try { await video.play(); } catch {}
      if (st.done) { release(); return; }
      el.querySelector(".icam-wait").hidden = true;
      shutter.disabled = false;
    }

    const shot = async () => {
      if (st.busy || !st.stream || !video.videoWidth) return; st.busy = true; shutter.disabled = true;
      try {
        const vw = video.videoWidth, vh = video.videoHeight;
        let blob = null, tag = "";
        // 1) ImageCapture.takePhoto 우선 (실패·시간초과·미지원이면 2)
        try {
          const r = await takePhotoBlob(st.stream.getVideoTracks()[0]);
          if (r) {
            // 사진 방향(가로/세로)이 뷰파인더 영상 방향과 다르면 쓰지 않는다(센서 가로 사진이 그대로 오는 경우 → 90° 돌아가 보임).
            const icPortrait = r.size[1] > r.size[0], vPortrait = vh > vw;
            if (r.size[0] !== r.size[1] && vw !== vh && icPortrait !== vPortrait) tag = `IC버림 ${r.size[0]}×${r.size[1]} · `;
            else { blob = r.blob; tag = `IC ${r.size[0]}×${r.size[1]} · V ${vw}×${vh}`; }
          }
        } catch (e) { tag = `IC실패:${e?.message === "timeout" ? "timeout" : (e?.name || e?.message || "")} `; }
        // 2) <video> 프레임 그대로 (뷰파인더와 같은 방향)
        if (!blob) {
          const c = drawFrame(video);
          blob = await toJpeg(c); c.width = c.height = 0;
          tag += `V ${vw}×${vh}`;
        }
        release(); // 찍은 뒤 바로 카메라 해제
        if (!blob) throw new Error("사진을 만들지 못했어요");
        review(blob, `${tag} · ${screen.orientation?.type || "?"}`);
      } catch (e) { st.busy = false; showMsg(e); }
    };
    /* 1.7.2 촬영 확인 화면: 미리보기 + 회전 + 다시 찍기 + 사용. ‘사용’ 전에는 저장하지 않는다. */
    let shotBlob = null, shotRot = 0, shotUrl = "";
    const reviewEl = document.createElement("div");
    reviewEl.className = "icam-review"; reviewEl.hidden = true;
    reviewEl.innerHTML = `<img class="icam-rv-img" alt="찍은 사진">
      <small class="icam-rv-dbg" aria-hidden="true"></small>
      <div class="icam-rv-bar">
        <button type="button" class="icam-rv-rot" data-r="ccw" aria-label="왼쪽으로 90도 회전">↺</button>
        <button type="button" class="icam-rv-again" data-r="again">다시 찍기</button>
        <button type="button" class="icam-rv-use" data-r="use">✓ 사용</button>
        <button type="button" class="icam-rv-rot" data-r="cw" aria-label="오른쪽으로 90도 회전">↻</button>
      </div>`;
    el.appendChild(reviewEl);
    const rvImg = reviewEl.querySelector("img");
    const showReview = () => {
      if (shotUrl) URL.revokeObjectURL(shotUrl);
      shotUrl = URL.createObjectURL(shotBlob); rvImg.src = shotUrl;
      let k = 1;
      if (shotRot % 180 !== 0) { // 90° 돌리면 미리보기가 화면 밖으로 넘치지 않게 줄임
        const bw = reviewEl.clientWidth, bh = rvImg.clientHeight || reviewEl.clientHeight, nw = rvImg.naturalWidth || 1, nh = rvImg.naturalHeight || 1;
        const fit = Math.min(bw / nw, bh / nh), fitT = Math.min(bw / nh, bh / nw);
        k = fit ? Math.min(1, fitT / fit) : 1;
      }
      rvImg.style.transform = "rotate(" + shotRot + "deg) scale(" + k.toFixed(3) + ")";
    };
    const review = (blob, dbg = "") => {
      shotBlob = blob; shotRot = 0; st.busy = false;
      reviewEl.querySelector(".icam-rv-dbg").textContent = dbg;
      el.classList.add("icam-reviewing"); reviewEl.hidden = false; showReview();
    };
    const rotateBlob = async (blob, deg) => {
      if (!deg) return blob;
      const bmp = await createImageBitmap(blob);
      const swap = deg % 180 !== 0;
      const c = document.createElement("canvas"); c.width = swap ? bmp.height : bmp.width; c.height = swap ? bmp.width : bmp.height;
      const ctx = c.getContext("2d"); ctx.translate(c.width / 2, c.height / 2); ctx.rotate((deg * Math.PI) / 180);
      ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); bmp.close?.();
      const out = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92)); c.width = c.height = 0;
      return out || blob;
    };
    reviewEl.addEventListener("click", async (ev) => {
      const b = ev.target.closest("[data-r]"); if (!b || !shotBlob || st.done) return;
      const a = b.dataset.r;
      if (a === "ccw") { shotRot = (shotRot + 270) % 360; showReview(); }
      else if (a === "cw") { shotRot = (shotRot + 90) % 360; showReview(); }
      else if (a === "again") {
        reviewEl.hidden = true; el.classList.remove("icam-reviewing"); shotBlob = null;
        if (shotUrl) { URL.revokeObjectURL(shotUrl); shotUrl = ""; }
        if (!st.done) start();
      } else if (a === "use") {
        b.disabled = true;
        try {
          const out = await rotateBlob(shotBlob, shotRot);
          if (shotUrl) { URL.revokeObjectURL(shotUrl); shotUrl = ""; }
          finish([new File([out], "camera_" + Date.now() + ".jpg", { type: "image/jpeg", lastModified: Date.now() })]);
        } catch { b.disabled = false; }
      }
    });

    // 앨범: 누른 순간(사용자 동작 안)에서 바로 파일 선택을 연다. 히스토리를 먼저 걷어 내면 브라우저가 파일 창을 막을 수 있음.
    // capture 속성 없음 → 외부 카메라 앱을 부르지 않고 갤러리/파일만.
    const album = () => {
      const hadStream = !!st.stream; release(); shutter.disabled = true;
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = "image/*"; inp.multiple = true; inp.style.display = "none"; inp.id = "icam-album-input";
      document.body.appendChild(inp);
      inp.addEventListener("change", () => { const fs = [...inp.files]; inp.remove(); finish(fs); }, { once: true });
      inp.addEventListener("cancel", () => { inp.remove(); if (hadStream && !st.done) start(); else if (!hadStream) finish([]); }, { once: true });
      inp.click();
    };
    el.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-c]"); if (!b) return;
      if (b.dataset.c === "close") finish([]);
      else if (b.dataset.c === "album") album();
      else if (b.dataset.c === "shot") shot();
    });
    start();
  });
}
