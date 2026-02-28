import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.mjs";
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.worker.mjs";

const PDF_URL = "./assets/invitacion.pdf";

/**
 * ⚠️ Zona aproximada donde está el QR en tu invitación.
 * Si quedara corrido, ajustás estos porcentajes (fallback).
 */
let QR_RECT_NORM = {
  x: 0.62,  // 62% desde la izquierda
  y: 0.70,  // 70% desde arriba
  w: 0.30,  // 30% ancho
  h: 0.22,  // 22% alto
};

const canvas = document.getElementById("pdfCanvas");
const loader = document.getElementById("loader");
const particles = document.getElementById("particles");
const qrButton = document.getElementById("qrButton");

let renderedCanvas = null; // offscreen render HQ
let lastCover = null;      // mapping para convertir coords
let decodedQrUrl = "";     // link del QR si se pudo leer

function setLoader(on){
  loader.classList.toggle("hide", !on);
}

function createParticles(){
  particles.innerHTML = "";
  const count = 12;
  for (let i = 0; i < count; i++){
    const p = document.createElement("div");
    p.className = "p";
    const left = Math.random() * 100;
    const size = 5 + Math.random() * 6;
    const dur = 8 + Math.random() * 10;
    const delay = Math.random() * 6;
    p.style.left = `${left}%`;
    p.style.width = `${size}px`;
    p.style.height = `${size}px`;
    p.style.animationDuration = `${dur}s`;
    p.style.animationDelay = `${delay}s`;
    particles.appendChild(p);
  }
}

function debounce(fn, t=120){
  let id;
  return (...args) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...args), t);
  };
}

/** Detecta QR en toda la página (downscale) y devuelve rect normalizado + url */
function detectQrRectAndUrlFromRendered(src){
  try{
    const maxW = 1000;
    const scale = Math.min(1, maxW / src.width);
    const sw = Math.max(1, Math.floor(src.width * scale));
    const sh = Math.max(1, Math.floor(src.height * scale));

    const tmp = document.createElement("canvas");
    tmp.width = sw; tmp.height = sh;
    const tctx = tmp.getContext("2d", { willReadFrequently: true });
    tctx.drawImage(src, 0, 0, sw, sh);

    const img = tctx.getImageData(0, 0, sw, sh);
    const result = window.jsQR(img.data, sw, sh, { inversionAttempts: "attemptBoth" });
    if (!result || !result.location) return null;

    const pts = [
      result.location.topLeftCorner,
      result.location.topRightCorner,
      result.location.bottomRightCorner,
      result.location.bottomLeftCorner,
    ];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts){
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }

    const padX = (maxX - minX) * 0.08;
    const padY = (maxY - minY) * 0.08;
    minX = Math.max(0, minX - padX);
    minY = Math.max(0, minY - padY);
    maxX = Math.min(sw, maxX + padX);
    maxY = Math.min(sh, maxY + padY);

    const rectNorm = {
      x: minX / sw,
      y: minY / sh,
      w: (maxX - minX) / sw,
      h: (maxY - minY) / sh,
    };
    const url = typeof result.data === "string" ? result.data.trim() : "";
    return { rectNorm, url };
  } catch (e){
    console.warn("No se pudo detectar QR completo:", e);
    return null;
  }
}

/** Render PDF page1 a un canvas interno HQ */
async function renderPdfHighQuality(){
  setLoader(true);

  const task = pdfjsLib.getDocument(PDF_URL);
  const pdfDoc = await task.promise;
  const page1 = await pdfDoc.getPage(1);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const baseScale = 2.4 * dpr;

  const viewport = page1.getViewport({ scale: baseScale });

  const off = document.createElement("canvas");
  off.width = Math.floor(viewport.width);
  off.height = Math.floor(viewport.height);

  const offCtx = off.getContext("2d", { alpha: false });
  offCtx.imageSmoothingEnabled = true;
  offCtx.imageSmoothingQuality = "high";

  await page1.render({ canvasContext: offCtx, viewport }).promise;

  renderedCanvas = off;

  // Intentamos detectar QR en toda la página (mejor precisión)
  const detection = detectQrRectAndUrlFromRendered(renderedCanvas);
  if (detection){
    QR_RECT_NORM = detection.rectNorm;
    if (detection.url) decodedQrUrl = detection.url;
  } else {
    // Fallback: intentamos leer el QR desde el área estimada
    decodedQrUrl = tryDecodeQrUrlFromRenderedCanvas(renderedCanvas);
  }
  if (decodedQrUrl) {
    qrButton.href = decodedQrUrl;
  }

  drawCoverToScreen();
  setLoader(false);
}

/** Dibuja “contain” sin deformar y guarda el mapping */
function getViewportSize(){
  if (window.visualViewport) {
    return {
      width: Math.floor(window.visualViewport.width),
      height: Math.floor(window.visualViewport.height),
    };
  }
  return {
    width: Math.floor(document.documentElement.clientWidth || window.innerWidth),
    height: Math.floor(document.documentElement.clientHeight || window.innerHeight),
  };
}

function drawCoverToScreen(){
  if (!renderedCanvas) return;

  const ctx = canvas.getContext("2d", { alpha: false });

  const { width: screenW } = getViewportSize();

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const srcW = renderedCanvas.width;
  const srcH = renderedCanvas.height;

  // Ajuste "contain" por ancho para permitir scroll vertical
  const scale = screenW / srcW;
  const drawW = screenW;
  const drawH = Math.max(1, Math.floor(srcH * scale));

  canvas.width = Math.floor(drawW * dpr);
  canvas.height = Math.floor(drawH * dpr);
  canvas.style.width = `${screenW}px`;
  canvas.style.height = `${drawH}px`;

  ctx.setTransform(1,0,0,1,0,0);
  ctx.scale(dpr, dpr);

  const dx = 0;
  const dy = 0;

  lastCover = { dx, dy, drawW, drawH, srcW, srcH, screenW, screenH: drawH, scale };

  ctx.fillStyle = "#0b0c0c";
  ctx.fillRect(0, 0, drawW, drawH);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(renderedCanvas, dx, dy, drawW, drawH);

  // ✅ Tapamos el QR en el canvas (para que visualmente ya NO esté)
  maskQrAreaOnScreenCanvas(ctx);

  // ✅ Posicionamos el botón exactamente encima del QR
  positionQrButton();
}

/** Convierte un rect normalizado (0..1 del PDF render) a rect en pantalla (CSS px) */
function mapNormRectToScreenPx(normRect){
  if (!lastCover) return null;
  const { dx, dy, drawW, drawH } = lastCover;

  const left = dx + normRect.x * drawW;
  const top  = dy + normRect.y * drawH;
  const w    = normRect.w * drawW;
  const h    = normRect.h * drawH;

  return { left, top, w, h };
}

/** Enmascara el QR pintando encima un color tomado de alrededor */
function maskQrAreaOnScreenCanvas(ctx){
  const r = mapNormRectToScreenPx(QR_RECT_NORM);
  if (!r) return;

  // color “promedio” de un anillo alrededor para que el parche no cante
  const patchColor = sampleRingAverageColorFromRendered(QR_RECT_NORM);

  ctx.save();
  ctx.fillStyle = patchColor;
  ctx.fillRect(r.left, r.top, r.w, r.h);
  ctx.restore();
}

/** Saca un color promedio alrededor del QR desde el canvas render HQ */
function sampleRingAverageColorFromRendered(normRect){
  const srcW = renderedCanvas.width;
  const srcH = renderedCanvas.height;

  const sx = Math.floor(normRect.x * srcW);
  const sy = Math.floor(normRect.y * srcH);
  const sw = Math.floor(normRect.w * srcW);
  const sh = Math.floor(normRect.h * srcH);

  const ctx = renderedCanvas.getContext("2d", { willReadFrequently: true });

  // definimos un “anillo” (borde) alrededor del rect para muestrear
  const pad = Math.max(8, Math.floor(Math.min(sw, sh) * 0.06));
  const rx = Math.max(0, sx - pad);
  const ry = Math.max(0, sy - pad);
  const rw = Math.min(srcW - rx, sw + pad*2);
  const rh = Math.min(srcH - ry, sh + pad*2);

  const img = ctx.getImageData(rx, ry, rw, rh).data;

  let r=0,g=0,b=0,c=0;
  const step = 6;

  for (let y=0; y<rh; y+=step){
    for (let x=0; x<rw; x+=step){
      const insideQR = (x >= pad && x <= pad+sw && y >= pad && y <= pad+sh);
      if (insideQR) continue; // evitamos leer el QR mismo

      const i = (y*rw + x) * 4;
      const a = img[i+3];
      if (a < 20) continue;

      r += img[i];
      g += img[i+1];
      b += img[i+2];
      c++;
    }
  }

  if (!c) return "rgba(255,255,255,0.92)";
  r = Math.round(r/c); g = Math.round(g/c); b = Math.round(b/c);
  return `rgb(${r},${g},${b})`;
}

/** Coloca el botón encima del QR (y lo muestra) */
function positionQrButton(){
  const r = mapNormRectToScreenPx(QR_RECT_NORM);
  if (!r) return;

  // Cubre toda el área del QR
  const left = r.left;
  const top  = r.top;
  const w    = r.w;
  const h    = r.h;

  qrButton.style.display = "flex";
  qrButton.style.left = `${left}px`;
  qrButton.style.top = `${top}px`;
  qrButton.style.width = `${w}px`;
  qrButton.style.height = `${h}px`;

  // Ajuste de tamaño tipográfico según tamaño real disponible
  const fontSize = Math.max(12, Math.min(20, Math.floor(h * 0.34)));
  qrButton.style.fontSize = `${fontSize}px`;
}

/** Intenta decodificar el link del QR desde el área estimada */
function tryDecodeQrUrlFromRenderedCanvas(src){
  try{
    // recortamos zona del QR
    const w = src.width;
    const h = src.height;

    const sx = Math.floor(QR_RECT_NORM.x * w);
    const sy = Math.floor(QR_RECT_NORM.y * h);
    const sw = Math.floor(QR_RECT_NORM.w * w);
    const sh = Math.floor(QR_RECT_NORM.h * h);

    const ctx = src.getContext("2d", { willReadFrequently: true });
    const img = ctx.getImageData(sx, sy, sw, sh);

    // jsQR espera ImageData.data (RGBA)
    const result = window.jsQR(img.data, sw, sh, { inversionAttempts: "attemptBoth" });

    if (result && result.data && typeof result.data === "string"){
      // normalmente es URL
      return result.data.trim();
    }
    return "";
  } catch (e){
    console.warn("No se pudo decodificar QR:", e);
    return "";
  }
}

/** Click del botón: abre URL del QR si se pudo leer, sino fallback */
function initQrButton(){
  qrButton.addEventListener("click", (e) => {
    if (decodedQrUrl){
      qrButton.href = decodedQrUrl;
      return;
    }
    // Fallback: si no pudimos leer el QR
    e.preventDefault();
    const manual = prompt("No pude leer el link del QR automáticamente. Pegá acá el link:", "");
    if (manual && manual.trim()){
      decodedQrUrl = manual.trim();
      qrButton.href = decodedQrUrl;
      window.open(decodedQrUrl, "_blank", "noopener");
    }
  });
}

async function init(){
  createParticles();
  initQrButton();
  await renderPdfHighQuality();
  window.addEventListener("resize", debounce(drawCoverToScreen, 100));
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", debounce(drawCoverToScreen, 100));
  }
}

init().catch((e) => {
  console.error(e);
  setLoader(false);
  loader.textContent = "No se pudo cargar el PDF. Revisá /assets/invitacion.pdf";
});
