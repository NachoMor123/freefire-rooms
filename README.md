# Salas Argentina

Aplicación de prueba para gestionar salas privadas de Free Fire SOLO de hasta 48 jugadores.

## Funciones
- Perfil de jugador (nickname Unicode e ID Free Fire).
- Una sala activa a la vez.
- Inscripción y roster público.
- Historial de salas.
- Reclamo manual por WhatsApp al cierre de la jornada.

No incluye ranking, carga de kills, cálculo de premios ni pagos automáticos.

## Modo de prueba
GitHub Pages usa localStorage en el navegador actual. Los datos no se comparten con otros dispositivos. Clave de administración local: 2030. No usar esto como seguridad real.

## Backend previsto
GitHub Pages + Cloudflare Worker + Cloudflare D1. Revisar docs/arquitectura.md antes de conectar el backend. La API no está conectada desde esta demo.