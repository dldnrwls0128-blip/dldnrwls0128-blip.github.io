/** 1.7.1 앱 안 카메라(인앱 카메라).
 *  안드로이드 크롬/PWA에서 <input type="file" capture>로 기본 카메라 앱을 부르면 브라우저 탭이 뒤로 내려가
 *  메모리 부족으로 정리되고 "Unable to complete previous operation due to low memory" 오류가 난다.
 *  → getUserMedia로 앱 안에서 후면 카메라를 띄우고 <canvas>로 한 장을 찍어 JPEG File로 돌려준다.
 *  반환: File[] (촬영 1장, 또는 오버레이의 ‘앨범에서 선택’으로 고른 사진들) | [] (취소) */
import { pushLayer, closeLayer } from "./ui.js";

let active = null; // 한 번에 하나만

/** 카메라 스트림: 후면 1920×1080 → 후면 → 아무 카메라 순서로 시도 */
async function openStream() {
  const md = navigator.mediaDevices;
  const tries = [
    { video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: { facingMode: "environment" }, audio: false },
    { video: true, audio: false },
  ];
  let last;
  for (const c of tries) {
    try { return await md.getUserMedia(c); }
    catch (e) {
      last = e;
      // 권한 거부·보안 차단은 다시 시도해도 같으므로 바로 안내
      if (e && ["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(e.name)) throw e;
    }
  }
  throw last || new Error("camera");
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
        const c = document.createElement("canvas"); c.width = video.videoWidth; c.height = video.videoHeight;
        c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
        release(); // 찍은 뒤 바로 카메라 해제
        const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
        c.width = c.height = 0;
        if (!blob) throw new Error("사진을 만들지 못했어요");
        const f = new File([blob], `camera_${Date.now()}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
        finish([f]);
      } catch (e) { st.busy = false; showMsg(e); }
    };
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
