import base64
import io
import os
from typing import Annotated

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from openai import OpenAI
from PIL import Image
from rembg import new_session, remove

app = FastAPI(title="Lunaria Photo Studio API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_session = None
MAX_FILE_BYTES = 12 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}


def get_session():
    global _session
    if _session is None:
        _session = new_session("u2net")
    return _session


def image_to_png_bytes(image: Image.Image) -> bytes:
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "lunaria-photo-studio"}


@app.post("/api/segment")
async def segment_image(file: Annotated[UploadFile, File()]):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Formato no admitido. Usa JPG, PNG o WEBP.")
    raw = await file.read()
    if len(raw) > MAX_FILE_BYTES:
        raise HTTPException(413, "La imagen supera el límite de 12 MB.")
    try:
        original = Image.open(io.BytesIO(raw)).convert("RGBA")
        mask = remove(original, session=get_session(), only_mask=True)
        if not isinstance(mask, Image.Image):
            mask = Image.open(io.BytesIO(mask))
        mask = mask.convert("L").resize(original.size)
        # Keep the source RGB data intact. The binary mask is only used for protection.
        protected = original.copy()
        protected.putalpha(mask)
        return {
            "width": original.width,
            "height": original.height,
            "original": base64.b64encode(image_to_png_bytes(original)).decode("ascii"),
            "mask": base64.b64encode(image_to_png_bytes(mask)).decode("ascii"),
            "cutout": base64.b64encode(image_to_png_bytes(protected)).decode("ascii"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(500, f"No se pudo separar el pendiente: {exc}") from exc


@app.post("/api/background")
async def generate_background(
    prompt: Annotated[str, Form(min_length=3, max_length=1000)],
    width: Annotated[int, Form()] = 1024,
    height: Annotated[int, Form()] = 1024,
):
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(503, "Falta configurar OPENAI_API_KEY en el servidor.")
    if width not in (1024, 1536) or height not in (1024, 1536):
        raise HTTPException(400, "Resolución no admitida.")
    try:
        client = OpenAI(api_key=api_key)
        result = client.images.generate(
            model=os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-1"),
            prompt=(
                "Create a clean product-photography background only. "
                "Do not include jewelry, earrings, objects, text, logos or products. "
                "Leave the central area visually calm for a small product overlay. "
                + prompt
            ),
            size="1024x1024",
            n=1,
        )
        encoded = result.data[0].b64_json
        if not encoded:
            raise RuntimeError("El proveedor no devolvió una imagen.")
        background = Image.open(io.BytesIO(base64.b64decode(encoded))).convert("RGB")
        background = background.resize((width, height), Image.Resampling.LANCZOS)
        return Response(content=image_to_png_bytes(background), media_type="image/png")
    except Exception as exc:
        raise HTTPException(502, f"No se pudo generar el fondo: {exc}") from exc


@app.post("/api/compose")
async def compose_image(
    original: Annotated[UploadFile, File()],
    mask: Annotated[UploadFile, File()],
    background: Annotated[UploadFile, File()],
):
    try:
        source = Image.open(io.BytesIO(await original.read())).convert("RGBA")
        protection = Image.open(io.BytesIO(await mask.read())).convert("L").point(lambda value: 255 if value >= 128 else 0)
        backdrop = Image.open(io.BytesIO(await background.read())).convert("RGBA")
        if protection.size != source.size:
            raise HTTPException(400, "La máscara no coincide con la imagen original.")
        backdrop = backdrop.resize(source.size, Image.Resampling.LANCZOS)
        # Composite with the original source RGB values. No filters or generated pixels
        # are ever applied inside the protected product mask.
        result = Image.composite(source, backdrop, protection)
        return Response(content=image_to_png_bytes(result), media_type="image/png")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, f"No se pudo componer la imagen: {exc}") from exc
