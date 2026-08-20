# Bot Gestión Cartel Vision

## Deploy en Railway.app (Gratis 500h/mes)

### Paso 1: Subir a GitHub
1. Ve a https://github.com/new
2. Crea un repositorio llamado `bot-vision-gestion`
3. Sube estos archivos:
   - `index.js`
   - `db.js`
   - `package.json`
   - `.env` (NO subas el contenido, solo el archivo)
   - `railway.json`
   - `Dockerfile`
   - `.dockerignore`
   - `.gitignore`

### Paso 2: Crear cuenta en Railway
1. Ve a https://railway.app
2. Inicia sesión con GitHub
3. Crea un nuevo proyecto
4. Selecciona "Deploy from GitHub"
5. Selecciona tu repositorio `bot-vision-gestion`

### Paso 3: Configurar variables de entorno
En Railway, ve a la pestaña "Variables" y añade:
```
TOKEN=MTUzOTk5MDY3NjE4NjQ3MjQ1OA.GfICpd.Dd9O9Rpv4zhPw9ccnrVKGo_D3A1YaP01gR8UdY
PREFIX=+
```

### Paso 4: Deploy
1. Railway detectará automáticamente el Dockerfile
2. Haz clic en "Deploy"
3. Espera a que termine de construir
4. ¡Bot listo! Se ejecuta 24/7

### Paso 5: Verificar
1. Ve a Discord
2. Escribe `+crearaforos`
3. El bot debe responder

## Archivos del proyecto
- `index.js` - Lógica principal del bot
- `db.js` - Base de datos
- `package.json` - Dependencias
- `.env` - Variables de entorno (TOKEN)
- `railway.json` - Configuración de Railway
- `Dockerfile` - Configuración de contenedor

## Comandos disponibles
- `+crearaforos` - Crear aforos por rangos
- `+crearaforo <id> <nombre>` - Crear aforo individual
- `+asistencia <texto>` - Registrar actividad
- `+ranking` - Top 10 más activos
- `+stats @usuario` - Estadísticas
- `+aviso @usuario <motivo>` - Dar aviso
- Y más...

## Soporte
Si tienes problemas, revisa los logs en Railway.
