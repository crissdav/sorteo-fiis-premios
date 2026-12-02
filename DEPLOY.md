# Despliegue en AWS (EC2 + Docker Compose + HTTPS)

Guía completa para poner Sorteo FIIS en producción en **https://sorteofiis.online**: desde una cuenta de AWS vacía hasta el primer sorteo, y cómo actualizar, respaldar y apagar todo después del evento.

## Índice

1. [Cómo queda montado](#1-cómo-queda-montado)
2. [Proteger la cuenta de AWS](#2-proteger-la-cuenta-de-aws)
3. [Crear la máquina virtual (EC2)](#3-crear-la-máquina-virtual-ec2)
4. [Asignar una IP fija (Elastic IP)](#4-asignar-una-ip-fija-elastic-ip)
5. [Conectarse por SSH desde Windows](#5-conectarse-por-ssh-desde-windows)
6. [Preparar el servidor](#6-preparar-el-servidor)
7. [Clonar el proyecto y configurar el `.env`](#7-clonar-el-proyecto-y-configurar-el-env)
8. [Primera prueba, sin dominio](#8-primera-prueba-sin-dominio)
9. [Apuntar el dominio en GoDaddy](#9-apuntar-el-dominio-en-godaddy)
10. [Levantar todo con HTTPS](#10-levantar-todo-con-https)
11. [Ramas y cómo desplegar cambios](#11-ramas-y-cómo-desplegar-cambios)
12. [Operación: logs, respaldos y restauración](#12-operación-logs-respaldos-y-restauración)
13. [Checklist del día del evento](#13-checklist-del-día-del-evento)
14. [Después del evento: dejar de pagar](#14-después-del-evento-dejar-de-pagar)
15. [Problemas frecuentes](#15-problemas-frecuentes)

---

## 1. Cómo queda montado

Una sola instancia EC2 con Docker corre tres contenedores ([docker-compose.yml](docker-compose.yml)):

```
Internet ──443/80──▶ caddy ──▶ app:3000 (Fastify + React + Socket.IO) ──▶ db:5432 (PostgreSQL 16)
                    HTTPS          imagen del Dockerfile                    volumen db-data
```

| Contenedor | Qué hace | Datos persistentes |
|---|---|---|
| `caddy` | HTTPS automático con Let's Encrypt; redirige `www.` al dominio principal | volumen `caddy-data` (certificados) |
| `app` | Frontend compilado + API; aplica las migraciones al arrancar | — |
| `db` | PostgreSQL 16 | volumen `db-data` (premios, asistencia, sorteos) |

En el servidor **solo se instalan Docker y git**. Los volúmenes sobreviven a cada actualización; solo se borran con `docker compose down -v`.

### Servicios de AWS y costo aproximado

| Servicio | Uso | Costo (us-east-1) |
|---|---|---|
| EC2 `t3.small` (2 vCPU, 2 GB) | la máquina | ~US$ 0.021/h (~US$ 15/mes) |
| EBS gp3 20 GB | el disco | ~US$ 1.60/mes |
| Elastic IP (IPv4 pública) | IP fija del dominio | ~US$ 0.005/h (~US$ 3.60/mes) |
| Security group, key pair, VPC, IAM, Budgets | firewall, acceso, red, cuenta | gratis |

Total ~US$ 20/mes, cobrado por hora. Si el servidor existe solo unos días alrededor del evento, el gasto es de pocos dólares.

---

## 2. Proteger la cuenta de AWS

1. **MFA en el usuario raíz:** menú con tu nombre (arriba a la derecha) → **Security credentials** → **Assign MFA device** → app autenticadora (Google Authenticator, Authy…).
2. **Alerta de gasto:** busca **Billing and Cost Management** → **Budgets** → **Create budget** → *Use a template* → **Monthly cost budget** → monto **US$ 10** y tu correo → **Create budget**.

---

## 3. Crear la máquina virtual (EC2)

1. Arriba a la derecha, elige la región **US East (N. Virginia) `us-east-1`**.
2. En el buscador escribe **EC2** → **Launch instance**.
3. Completa el formulario:

| Sección | Valor |
|---|---|
| **Name and tags** | `sorteo-fiis` |
| **Application and OS Images** | **Ubuntu** → **Ubuntu Server 24.04 LTS (HVM), SSD Volume Type** → arquitectura **64-bit (x86)** |
| **Instance type** | **`t3.small`**. Si tu cuenta muestra tipos *Free tier eligible*, elige uno con esa marca y **2 GiB** de memoria. Con 1 GiB (`t3.micro`) hay que activar swap (paso 6) |
| **Key pair (login)** | **Create new key pair** → nombre `sorteo-fiis` → tipo **ED25519** → formato **.pem** → **Create key pair**. Mueve el archivo descargado a `C:\claves-aws\sorteo-fiis.pem` |
| **Network settings** → **Edit** | ver abajo |
| **Configure storage** | **20 GiB**, tipo **gp3** |

**Network settings → Edit:**

- **Auto-assign public IP:** Enable (es lo predeterminado).
- **Firewall (security groups):** *Create security group* → nombre `sorteo-fiis-sg`.
- Reglas de entrada (*Inbound security group rules*):

| Tipo | Puerto | Origen | Para qué |
|---|---|---|---|
| SSH | 22 | **My IP** | entrar al servidor solo desde tu conexión |
| HTTP | 80 | **Anywhere** (0.0.0.0/0) | Let's Encrypt y redirección a HTTPS |
| HTTPS | 443 | **Anywhere** (0.0.0.0/0) | la aplicación |

> No abras el 3000 ni el 5432: la app y la base solo se alcanzan a través de Caddy.

4. Revisa el **Summary** a la derecha → **Launch instance** → **View all instances**. Espera a que **Instance state** diga *Running* y **Status check** *2/2 checks passed*.

> El `.pem` es la única llave del servidor y no se puede volver a descargar. No lo compartas ni lo subas al repositorio.

---

## 4. Asignar una IP fija (Elastic IP)

Sin Elastic IP, la IP pública cambia cada vez que la instancia se detiene.

1. **EC2 → Network & Security → Elastic IPs → Allocate Elastic IP address → Allocate**.
2. Selecciónala → **Actions → Associate Elastic IP address** → *Resource type*: Instance → elige `sorteo-fiis` → **Associate**.
3. **Anota la IP** (ejemplo: `54.12.34.56`). En esta guía aparece como `TU_IP`.

---

## 5. Conectarse por SSH desde Windows

En **PowerShell** de tu PC:

```powershell
# 1. Solo tu usuario puede leer la llave (OpenSSH lo exige)
icacls "C:\claves-aws\sorteo-fiis.pem" /inheritance:r /grant:r "$($env:USERNAME):R"

# 2. Atajo para no escribir la IP ni la llave cada vez
Add-Content "$env:USERPROFILE\.ssh\config" @"

Host sorteo-fiis
    HostName TU_IP
    User ubuntu
    IdentityFile C:/claves-aws/sorteo-fiis.pem
"@

# 3. Conectarse (la primera vez responde "yes")
ssh sorteo-fiis
```

Desde ahora, `ssh sorteo-fiis` te lleva al servidor y `exit` te devuelve a tu PC.

---

## 6. Preparar el servidor

Dentro del servidor (después de `ssh sorteo-fiis`):

```bash
# Hora de Perú (para los nombres de los respaldos y los logs)
sudo timedatectl set-timezone America/Lima

# Actualizar el sistema
sudo apt update && sudo apt upgrade -y

# Docker + Docker Compose (script oficial)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu

# Salir y volver a entrar para que el grupo docker tenga efecto
exit
```

```powershell
ssh sorteo-fiis
```

```bash
docker run --rm hello-world     # debe decir "Hello from Docker!"
docker compose version
```

**Solo si la instancia tiene 1 GiB de memoria** (`t3.micro`), agrega 2 GB de swap para que la compilación no se quede sin memoria:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h     # la fila "Swap" debe mostrar 2.0Gi
```

---

## 7. Clonar el proyecto y configurar el `.env`

El repositorio es público, así que se clona sin llaves. El servidor siempre usa la rama **`main`**.

```bash
cd ~
git clone --branch main https://github.com/crissdav/sorteo-fiis-premios.git
cd sorteo-fiis-premios
cp .env.example .env
```

Genera los secretos y escríbelos en el `.env`:

```bash
sed -i "s|^DOMINIO=.*|DOMINIO=sorteofiis.online|" .env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" .env
nano .env       # cambia ADMIN_PIN por el PIN del evento (6 dígitos o más) → Ctrl+O, Enter, Ctrl+X
chmod 600 .env
cat .env        # revisa que no quede ningún "cambia-esto"
```

| Variable | Valor |
|---|---|
| `DOMINIO` | `sorteofiis.online` (sin `https://`) |
| `POSTGRES_PASSWORD` | generado; no lo cambies después de crear la base |
| `JWT_SECRET` | generado; si cambia, se cierran todas las sesiones |
| `ADMIN_PIN` | el PIN para entrar a `/admin`. Tras 5 intentos fallidos se bloquea 1 minuto |
| `EVENTO_TITULO` | título que se muestra en la pantalla pública |

> El `.env` vive solo en el servidor: está en `.gitignore` y `git pull` no lo toca.

---

## 8. Primera prueba, sin dominio

Antes de tocar el DNS, compila y levanta la app y la base (sin Caddy) para descartar errores. Así no se gastan intentos de certificado.

```bash
docker compose up -d --build db app       # la primera vez tarda 2–5 minutos
docker compose ps                          # db (healthy) y app (Up)
docker compose logs app | grep -i migraci  # "Migración 1/2/3 aplicada"
docker compose exec app node -e "fetch('http://127.0.0.1:3000/api/salud').then(r=>r.text()).then(console.log)"
# → {"ok":true}
```

---

## 9. Apuntar el dominio en GoDaddy

1. Entra a GoDaddy → **Dominios → Mis dominios** → `sorteofiis.online` → pestaña **DNS**.
2. En **Registros DNS**:
   - Busca el registro **A** con nombre **@** (al comprar apunta a la página "Parked" de GoDaddy). **Edítalo**: *Valor* = `TU_IP`, *TTL* = **600 segundos** (o "½ hora") → **Guardar**.
   - Si no existe, **Agregar nuevo registro** → Tipo **A**, Nombre **@**, Valor `TU_IP`, TTL 600.
   - Deja el **CNAME `www` → `@`** que GoDaddy crea por defecto: Caddy redirige `www.sorteofiis.online` al dominio principal.
   - Si hay **Reenvío (Forwarding)** activo para el dominio, quítalo.
3. Comprueba desde **PowerShell en tu PC** (puede tardar de minutos a una hora):

```powershell
Resolve-DnsName sorteofiis.online -Type A -Server 8.8.8.8
# IPAddress debe ser TU_IP
```

---

## 10. Levantar todo con HTTPS

Cuando el DNS ya devuelve `TU_IP`:

```bash
cd ~/sorteo-fiis-premios
docker compose up -d
docker compose logs -f caddy      # busca "certificate obtained successfully"  (Ctrl+C para salir)
```

Abre **https://sorteofiis.online/admin**, entra con el PIN y haz una prueba completa:

1. **Asistencia:** sube el PDF del día y confirma.
2. **Premios:** crea un premio de prueba.
3. **Sortear:** sortea 1 ganador; revisa la presentación a pantalla completa.
4. **Anular** el sorteo de prueba y **eliminar** el premio de prueba.

> Let's Encrypt limita los intentos fallidos (5 por hora por dominio). Si el certificado falla, no reinicies Caddy en bucle: revisa la sección 15.

---

## 11. Ramas y cómo desplegar cambios

```
develop  ──●──●──●───────●──●──→   desarrollo diario (docker-compose.dev.yml en tu PC)
             \            \
main     ─────●────────────●───→   producción (el servidor solo usa main)
           merge         merge
```

**En tu PC:** trabaja en `develop`. Cuando esté listo para producción:

```powershell
git checkout main
git merge develop
git push
git checkout develop
```

(También puedes abrir un Pull Request `develop → main` en GitHub y fusionarlo ahí.)

**En el servidor:**

```bash
cd ~/sorteo-fiis-premios
./scripts/desplegar.sh
```

[`scripts/desplegar.sh`](scripts/desplegar.sh) hace, en orden:

1. Verifica que el servidor esté en `main` y sin archivos modificados.
2. **Respalda la base** en `respaldos/antes-de-desplegar-FECHA.sql.gz`.
3. `git pull --ff-only` y `docker compose up -d --build` (las migraciones se aplican solas).
4. Espera a que `/api/salud` responda; si no, muestra los logs de la app.
5. Borra imágenes viejas y deja solo los 15 respaldos más recientes.

> El servidor nunca se edita a mano: todo cambio entra por `develop → main → desplegar.sh`.

---

## 12. Operación: logs, respaldos y restauración

| Tarea | Comando (en `~/sorteo-fiis-premios`) |
|---|---|
| Estado de los contenedores | `docker compose ps` |
| Logs de la app en vivo | `docker compose logs -f app` |
| Reiniciar la app | `docker compose restart app` |
| Uso de disco | `df -h /` y `docker system df` |

### Respaldo manual (al cerrar cada día del evento)

```bash
mkdir -p respaldos
docker compose exec -T db pg_dump -U sorteo sorteo | gzip > respaldos/dia1-$(date +%F-%H%M).sql.gz
```

Copia los respaldos a tu PC (en PowerShell):

```powershell
scp "sorteo-fiis:~/sorteo-fiis-premios/respaldos/*.sql.gz" "$env:USERPROFILE\Documents\"
```

### Restaurar un respaldo

Esto **reemplaza la base actual** por la del respaldo:

```bash
cd ~/sorteo-fiis-premios
docker compose down -v --remove-orphans     # borra la base actual (el volumen db-data)
docker compose up -d db
until docker compose exec -T db pg_isready -U sorteo -d sorteo; do sleep 1; done
gunzip -c respaldos/ARCHIVO.sql.gz | docker compose exec -T db psql -q -U sorteo -d sorteo
docker compose up -d
```

> `down -v` también borra el volumen de certificados de Caddy; al volver a levantar, Caddy pide uno nuevo (unos segundos).

---

## 13. Checklist del día del evento

- [ ] Abrir `https://sorteofiis.online/admin` en la laptop del proyector **con la red del local**.
- [ ] Hacer un sorteo de prueba, anularlo y eliminar el premio de prueba.
- [ ] Exportar el PDF de asistencia **después** de tomar asistencia; al subirlo, verificar que los presentes coincidan con el resumen.
- [ ] Registrar los premios con su cantidad real.
- [ ] Plan B de internet (datos del celular compartidos), porque la app vive en AWS.
- [ ] Al cerrar el día: respaldo manual (sección 12) y **Historial → Descargar acta (CSV)**.

> El puerto SSH solo acepta tu IP de casa. Si necesitas entrar al servidor desde la universidad: **EC2 → Security Groups → `sorteo-fiis-sg` → Edit inbound rules** → en la regla SSH elige de nuevo **My IP** → **Save rules**.

---

## 14. Después del evento: dejar de pagar

1. Haz un último respaldo, cópialo a tu PC (sección 12) y descarga el acta CSV.
2. **EC2 → Instances →** `sorteo-fiis` → **Instance state → Terminate instance**. Esto borra también el disco.
3. **EC2 → Elastic IPs →** tu IP → **Actions → Release Elastic IP addresses**. Una IP sin asociar se sigue cobrando.
4. (Opcional) En GoDaddy, borra el registro A o déjalo: el dominio vence el 2 de diciembre de 2027 y su renovación automática ya está desactivada.

> Si prefieres pausar en lugar de borrar: **Stop instance** deja de cobrar la máquina, pero el disco (~US$ 1.60/mes) y la Elastic IP (~US$ 3.60/mes) se siguen cobrando.

---

## 15. Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `ssh: connect … timed out` | tu IP pública cambió | actualiza la regla SSH a **My IP** (sección 13) |
| `Permission denied (publickey)` | permisos o ruta del `.pem` | repite el `icacls` del paso 5; revisa que `IdentityFile` en `~/.ssh/config` sea `C:/claves-aws/sorteo-fiis.pem` |
| `WARNING: UNPROTECTED PRIVATE KEY FILE!` | el `.pem` lo pueden leer otros usuarios | repite el `icacls` del paso 5 |
| La compilación se corta o el servidor se congela | poca memoria | activa el swap (paso 6) o usa `t3.small` |
| Caddy: `challenge failed` / sin certificado | el DNS aún no apunta a `TU_IP`, o el puerto 80 está cerrado | verifica `Resolve-DnsName` y las reglas 80/443; luego `docker compose restart caddy` **una sola vez** |
| El navegador muestra la página "Parked" de GoDaddy | caché de DNS | espera el TTL o prueba en otra red o en el celular con datos |
| `502 Bad Gateway` | la app no está corriendo | `docker compose ps` y `docker compose logs --tail 80 app` |
| "Demasiados intentos" al entrar | 5 PIN incorrectos seguidos | espera 1 minuto |
| `desplegar.sh`: "Hay archivos modificados" | alguien editó archivos en el servidor | `git status` y `git diff`; descarta con `git checkout -- <archivo>` |
| `desplegar.sh`: "Permission denied" | perdió el permiso de ejecución | `chmod +x scripts/desplegar.sh` o `bash scripts/desplegar.sh` |
