# Despliegue en AWS (EC2 + Docker Compose + HTTPS)

Una sola instancia EC2 corre los tres contenedores: la app (API + frontend), PostgreSQL y Caddy, que obtiene el certificado HTTPS de Let's Encrypt automáticamente.

```
Internet ──443/80──▶ Caddy ──▶ app:3000 (Fastify + React + Socket.IO) ──▶ db:5432 (PostgreSQL)
```

## 1. Dominio

Compra un dominio barato en cualquier registrador (por ejemplo, Namecheap, Porkbun o Route 53). Las extensiones `.xyz`, `.site` u `.online` suelen ser las más económicas el primer año; revisa también el precio de **renovación**.

## 2. Instancia EC2

1. **EC2 → Launch instance**
   - AMI: **Ubuntu Server 24.04 LTS**
   - Tipo: **t3.small** (2 GB RAM). Una `t3.micro` también funciona si agregas swap (paso 4).
   - Key pair: crea o usa uno existente (`.pem`).
   - Almacenamiento: 20 GB gp3.
2. **Security group** (reglas de entrada):
   | Puerto | Origen | Uso |
   |---|---|---|
   | 22 | Mi IP | SSH |
   | 80 | 0.0.0.0/0 | Let's Encrypt / redirección |
   | 443 | 0.0.0.0/0 | HTTPS |
3. **Elastic IP** → Allocate → Associate a la instancia (así la IP no cambia al reiniciar).

## 3. DNS

En tu registrador (o Route 53) crea un registro **A**:

| Tipo | Nombre | Valor |
|---|---|---|
| A | `@` (o `sorteo`) | la Elastic IP |

Verifica desde tu PC: `nslookup tudominio.xyz` debe devolver la Elastic IP. **Espera a que resuelva antes de levantar Caddy**; si no, Let's Encrypt fallará.

## 4. Preparar el servidor

```bash
ssh -i tu-llave.pem ubuntu@ELASTIC_IP

# Docker + Compose
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu && exit   # vuelve a entrar por SSH

# (Solo t3.micro) 2 GB de swap para compilar
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 5. Subir el proyecto

Si lo subiste a un repositorio de GitHub, clónalo en el servidor (`git clone <url-del-repo>`). Si no, cópialo desde tu PC con PowerShell (borra antes las carpetas `node_modules`):

```powershell
scp -i tu-llave.pem -r C:\UNAS\sorteo-fiis-premios ubuntu@ELASTIC_IP:~/
```

## 6. Configurar y levantar

```bash
cd ~/sorteo-fiis-premios
cp .env.example .env
nano .env
```

Completa:

```
DOMINIO=tudominio.xyz
POSTGRES_PASSWORD=<openssl rand -hex 24>
ADMIN_PIN=<PIN que usarán en el evento>
JWT_SECRET=<openssl rand -hex 32>
```

```bash
docker compose up -d --build
docker compose logs -f app      # debe decir "Migración 1 aplicada" y "Server listening"
docker compose logs caddy       # debe obtener el certificado
```

Abre `https://tudominio.xyz/admin`, ingresa el PIN y haz una prueba completa: sube el PDF, crea un premio, sortea y anula el sorteo de prueba.

## Operación

| Tarea | Comando |
|---|---|
| Ver estado | `docker compose ps` |
| Actualizar código | `git pull && docker compose up -d --build` |
| Respaldo de la BD | `docker compose exec db pg_dump -U sorteo sorteo > respaldo-$(date +%F-%H%M).sql` |
| Restaurar | `docker compose exec -T db psql -U sorteo sorteo < respaldo.sql` |
| Reiniciar todo de cero (borra datos) | `docker compose down -v && docker compose up -d` |

Recomendado: haz un respaldo al final de cada día del evento y descarga el acta CSV desde **Historial**.

## Después del evento

Para no seguir pagando: **detén** la instancia (los datos se conservan) o **termínala** y libera la Elastic IP (una Elastic IP sin asociar también genera cobro).
