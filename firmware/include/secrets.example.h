#pragma once
// Copie para include/secrets.h e preencha. O secrets.h está no .gitignore (RNF-09).
// Com WIFI_SSID vazio a placa funciona normalmente, só sem nuvem.

#define WIFI_SSID     ""
#define WIFI_PASSWORD ""

#define FIREBASE_API_KEY      ""
#define FIREBASE_DATABASE_URL "https://<projeto>-default-rtdb.firebaseio.com"

// Comandos do dashboard (firmware/actuator_api). Gere com: openssl rand -hex 32
// Pode ser trocado sem regravar: no monitor serial, "setsecret <novo segredo>" (guarda na NVS).
#define CMD_SECRET     ""
// Única origem que o navegador pode usar para chamar a API da placa (sem barra no final).
#define ALLOWED_ORIGIN "http://localhost:8080"
