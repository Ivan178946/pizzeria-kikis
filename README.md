# FORNO PIZZERIA — POS PRO

Sistema web profesional de punto de venta para pizzería, preparado para crecer a operación empresarial.

## Incluye
- Login seguro con roles.
- Administrador único: crea/desactiva usuarios y controla configuración.
- Sesión única por usuario: un nuevo login invalida la sesión anterior.
- POS con pizza individual (1–2 sabores), promo 2 pizzas (1 sabor cada una) y pizza + gaseosa (1 sabor).
- Pago en efectivo, QR o mixto.
- Validación de que efectivo + QR = total.
- Registro de pedidos y cambio.
- Cierre de jornada con total, efectivo, QR, efectivo esperado/contado y personal.
- Historial de jornadas.
- Base SQLite persistente.
- Interfaz responsive con estética elegante tipo pizzería premium.

## Requisitos
Node.js 20+ recomendado.

## Instalación
```bash
npm install
npm run dev
```
Abrir: http://localhost:5173

API: http://localhost:3001

## Credenciales iniciales
- Usuario: `admin`
- Contraseña: `Admin123!`

**Cambiar la contraseña y `JWT_SECRET` antes de producción.**

## Producción
```bash
npm run build
npm start
```

Para producción real se recomienda servir el frontend compilado desde un reverse proxy (Nginx/Cloudflare) y usar HTTPS.
