# pass-the-parcel
Pass-the-parcel music web app for navidad.heavenly.cl

# Pasa el regalo

Juego estático de pasa el regalo para una fiesta de Navidad. Pensado para servirse después en `navidad.heavenly.cl`.

La app incluye una biblioteca rápida para las rondas y villancicos separados como música de ambiente del sitio. El anfitrión puede empezar una ronda sin subir nada, o añadir canciones desde el aparato, armar el orden y jugar. El botón grande dice **EMPEZAR** antes de la ronda y **PASAR** mientras suena la música. La música de la ronda se detiene en un momento al azar entre un mínimo y un máximo. Si alguien se queda demasiado tiempo con el regalo, suena una alarma. No hay login ni subida a un servidor: las canciones propias y los ajustes viven en el navegador.

Los créditos de cada pista están en la app y en `CREDITS.md`.

## Cómo se juega

1. Usa la biblioteca rápida incluida, o sube archivos de audio desde el aparato.
2. Reordena o quita canciones si hace falta.
3. Ajusta el mínimo y el máximo de la ronda, y el límite de acaparamiento.
4. Opcional: activa la música de ambiente navideña con el control del sitio (se pausa sola durante la ronda y la alarma).
5. Pulsa **EMPEZAR**. El navegador solo permite audio después de ese toque.
6. Mientras suena la música, el regalo pasa de mano en mano. Cada pase se marca con **PASAR** o tocando la zona de juego.
7. Cuando la música para, quien lo tiene se queda con el regalo o queda fuera, según la regla elegida.
8. Cambia los tiempos si quieres y pulsa **EMPEZAR** otra vez.

Si la ronda dura más que la lista, las canciones vuelven a empezar desde la primera.

## Ajustes

| Ajuste | Qué hace |
| --- | --- |
| Mínimo de la ronda | La música no puede detenerse antes de este tiempo. |
| Máximo de la ronda | La música se detiene en un instante al azar entre el mínimo y este máximo. |
| Límite de acaparamiento | Si nadie marca un pase durante este tiempo, suena la alarma. |
| Alarma de acaparamiento | Enciende o apaga esa alarma. |
| Regla al detenerse | El texto de la pantalla final: se queda con el regalo o queda fuera. |
| Música de ambiente | Reproduce o silencia los villancicos de fondo. Se pausa durante la ronda y la alarma. |

Los ajustes se guardan en `localStorage`. Las canciones se guardan en IndexedDB.

La alarma se genera con la Web Audio API: un tono cuadrado que oscila, distinto de la música. **Silenciar alarma** corta el sonido. **PASAR** o un toque en la zona de juego reinicia el temporizador y también corta la alarma. Si el regalo sigue en las mismas manos, la alarma puede volver a sonar tras otro intervalo completo.

El momento exacto de la parada no se muestra durante la ronda.

## Servir como archivos estáticos

No hay paso de compilación. Copia el contenido de este directorio a la raíz del sitio.

Con nginx, por ejemplo:

```nginx
server {
    listen 80;
    server_name navidad.heavenly.cl;

    root /var/www/navidad;
    index index.html;

    location = /sw.js {
        add_header Cache-Control "no-cache";
        try_files $uri =404;
    }

    location = /manifest.webmanifest {
        default_type application/manifest+json;
        try_files $uri =404;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

El mismo bloque está en `nginx.conf`. Copia los archivos así:

```bash
sudo mkdir -p /var/www/navidad
sudo cp -a index.html styles.css library.js app.js sw.js manifest.webmanifest icon.svg music CREDITS.md /var/www/navidad/
sudo nginx -t && sudo systemctl reload nginx
```

Para una prueba local:

```bash
python3 -m http.server 8080
```

Luego abre `http://127.0.0.1:8080`. El service worker cachea la cáscara de la app y ambas bibliotecas de música para usarla sin red después de la primera carga. Las canciones subidas siguen en IndexedDB de ese navegador.

Hace falta HTTPS, o `localhost`, para el service worker y para que el audio se comporte igual que en el sitio publicado.
