# Lunaria Photo Studio

Aplicación web independiente para preparar fotografías de pendientes de Lunaria mediante sustitución de fondo, preservando los píxeles originales del producto.

## Estado

MVP en desarrollo. La primera versión prioriza carga por lotes, segmentación del producto, revisión de la máscara, generación de fondo y composición protegida.

## Principio de fidelidad

El producto original no se envía al generador de fondos ni se regenera. La composición final reutiliza los píxeles RGB de la fotografía original dentro de la máscara protegida. La segmentación automática puede requerir revisión, especialmente en bordes finos, piezas transparentes y enganches.

## Stack previsto

- Frontend: React + TypeScript + Vite
- Backend: Python + FastAPI
- Procesado: Pillow y rembg
- Despliegue: Render

## Desarrollo

La configuración de proveedores externos y las claves API se añadirán mediante variables de entorno; no se deben incluir secretos en el repositorio.
