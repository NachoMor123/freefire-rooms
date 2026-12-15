# Salas Argentina

Aplicación web de prueba para administrar una única sala de Free Fire SOLO de hasta 48 participantes.

## Demo
La publicación de GitHub Pages usa modo demo. Los datos quedan en el navegador actual y no son visibles desde otros dispositivos.

## Archivos principales
index.html, styles.css, app.js, config.js, repository.js, demo-repository.js y api-repository.js. No requiere compilación.

## Clave local de prueba
2030. No es una medida de seguridad y no debe utilizarse en producción.

## Funciones
- Guardar nickname e ID una sola vez.
- Preservar nickname Unicode exactamente como fue pegado, incluidos espacios invisibles.
- Crear, editar y cerrar una sola sala activa.
- Inscripción simulada y roster vertical de hasta 48 jugadores.
- Carga manual de kills seleccionando un jugador inscripto.
- Ranking diario y premio informativo de $1.000 por kill.
- Reclamo mediante mensaje copiable; no realiza transferencias.

## Backend de producción
La arquitectura objetivo es Firebase Authentication + Cloudflare Worker + Cloudflare D1. Leer docs/arquitectura.md y docs/modelo-de-datos.md antes de conectar o migrar la base existente. Esta demo no usa datos de producción.