#pragma once
// Todos os parâmetros do monitor num só lugar (RNF-07).
// Os limites marcados com [AJUSTAR] partem de valores teóricos e devem ser ajustados
// com os dados reais da serial (REQUISITOS §8.2).

// ------------------------------------------------------------------ pinos (placa RoboCore ESP32)
#define PIN_SDA        21
#define PIN_SCL        22
#define PIN_ACC_INT1   34   // data-ready do MMA8452Q
#define PIN_MIC        36   // sensor de som (áudio bruto, offset ~1,5 V)
#define PIN_SLIDER     39   // potenciômetro deslizante = corrente simulada
#define PIN_BUTTON     27
#define PIN_RELAY      33   // conector RELAY SIGNAL: hoje ocupado pelo buzzer
#define PIN_BUZZER     33   // buzzer passivo (piezo) no conector RELAY: SIGNAL + GND
#define PIN_SERVO      25   // servo do flap no conector SERVO
#define PIN_LED_R      19
#define PIN_LED_G      23
#define PIN_LED_B      18
static const int PIN_BAR[4] = {17, 16, 4, 13};

#define ACC_ADDR       0x1D
#define OLED_ADDR      0x3C
#define I2C_HZ         400000

// ------------------------------------------------------------------ vibração (MMA8452Q)
#define VIB_N            512     // amostras por janela (800 Hz → 0,64 s, 1,56 Hz/bin)
#define VIB_FS_NOMINAL   800.0f  // ODR do sensor; a taxa real é medida a cada janela
#define VIB_FMIN         5.0f
#define VIB_FMAX         395.0f
#define VIB_FLOOR_G      0.006f  // [AJUSTAR] RMS abaixo disso = motor parado
#define VIB_ADV_DB       1.5f    // 2 celulares ≈ +3 dB (soma de energia)
#define VIB_CAU_DB       2.5f
#define VIB_WARN_DB      6.0f
#define VIB_HYST_DB      1.0f
#define VIB_PERSIST_UP   3       // janelas (≈ 2 s)
#define VIB_PERSIST_DOWN 3
#define VIB_ESCALATE_S   30.0f   // CAUTION mantido → WARNING
#define VIB_NEWPEAK      true    // componente espectral novo → CAUTION
#define VIB_NEWPEAK_TOL  8.0f    // Hz
#define VIB_NEWPEAK_REL  0.30f
#define VIB_CALIB_MAX_CV 0.25f   // desvio/média máximo aceito na calibração

// ------------------------------------------------------------------ ruído (microfone)
#define SND_N            1024    // 8 kHz → 0,128 s por janela, 7,8 Hz/bin
#define SND_FS           8000
#define SND_FMIN         60.0f
#define SND_FMAX         3900.0f
#define SND_ADC_FS       2048.0f // contagens que equivalem a 1,0 de fundo de escala
#define SND_ADV_DB       6.0f    // [AJUSTAR] som varia muito mais que vibração
#define SND_CAU_DB       10.0f
#define SND_WARN_DB      16.0f
#define SND_HYST_DB      2.0f
#define SND_PERSIST_UP   6       // janelas de 128 ms (≈ 0,8 s): ignora palmas e batidas
#define SND_PERSIST_DOWN 8
#define SND_ESCALATE_S   30.0f
#define SND_CALIB_MAX_CV 0.60f

// ------------------------------------------------------------------ corrente simulada (slider)
#define CUR_NOMINAL_A    0.50f   // ventoinha 12 V de ~6 W
#define CUR_FULLSCALE_A  1.00f   // slider no máximo = 200% da nominal
#define CUR_ADC_MAX_MV   3100    // leitura do slider no fim de curso (medido: 3129 mV)
#define CUR_SLIDER_INVERT true   // nesta placa o "zero" do slider lê 3,1 V
#define CUR_ADV_RATIO    1.00f
#define CUR_CAU_RATIO    1.20f
#define CUR_INST_RATIO   1.80f
#define CUR_HEAT_LIMIT   10.0f   // I²t: 150% desarma em ~8 s, 120% em ~23 s

// ------------------------------------------------------------------ operação
// ------------------------------------------------------------------ nuvem (Firebase Realtime Database)
// Credenciais em secrets.h. Contrato dos dados em ../docs/firebase-dashboard.md
#define FW_VERSION         "0.2"
#define CLOUD_LIVE_MS      2000    // /live: estado atual (sobrescreve)
#define CLOUD_SPECTRUM_MS  10000   // /spectrum/vib e /spectrum/som, alternados (sobrescreve)
#define CLOUD_HISTORY_MS   10000   // /history: um ponto de tendência (acrescenta)
#define CLOUD_STATUS_MS    10000   // /status: batimento (o dashboard detecta offline por ele)
#define CLOUD_EVENT_QUEUE  32      // eventos guardados sem rede (descarta os mais antigos)

#define SERIAL_SPECTRUM  true    // envia o espectro completo (vib + som) a cada janela, p/ tools/fft_plot.py
#define CALIB_SECONDS    15      // duração da calibração (botão pressionado ≥ 3 s)
#define LONG_PRESS_MS    3000
#define LED_BRIGHTNESS   60      // 0..255
#define RELAY_ENABLED    false   // D33 agora é do buzzer (relé fechado = máquina ligada; abriria em WARNING)
#define RELAY_ACTIVE_HIGH true

// ------------------------------------------------------------------ buzzer (acionado pelo operador via dashboard)
#define BUZZER_ENABLED     true
#define BUZZER_LEDC_CH     6       // canal PWM próprio (timer 3), separado do LED RGB (canais 0-2)
#define BUZZER_F1_HZ       2000    // sirene de dois tons, perto da ressonância do piezo
#define BUZZER_F2_HZ       2800
#define BUZZER_STEP_MS     250     // troca de tom
#define BUZZER_MAX_S       30      // duração máxima de um acionamento (segurança)
#define BUZZER_DEFAULT_S   10
#define BUZZER_MUTE_MIC_MS 500     // detecção de som suspensa enquanto toca e por este tempo depois
#define CLOUD_CMD_MS       300     // consulta de comandos (cmd/), sempre antes de cada envio
#define CLOUD_CMD_MAX_AGE_S 15     // comando mais velho que isso é ignorado (ex.: placa estava offline)

// ------------------------------------------------------------------ atuadores do cenário da asa (comandados pelo dashboard)
#define SERVO_LEDC_CH       4      // canal PWM 4 (timer 2): separado do LED (0-2) e do buzzer (6)
#define SERVO_MIN_US        500    // pulso em 0°
#define SERVO_MAX_US        2400   // pulso em 180°
#define FLAP_RECOLHIDO_DEG  0
#define FLAP_ACIONADO_DEG   40
#define FLAP_VEL_DEG_S      240    // velocidade do flap: 40° em ~0,17 s (ainda suave, sem tranco)
#define ACT_LEASE_S         20     // sem renovação do dashboard por este tempo: alarme desliga e flap recolhe

#if RELAY_ENABLED && BUZZER_ENABLED && (PIN_RELAY == PIN_BUZZER)
#error "PIN_RELAY e PIN_BUZZER no mesmo pino: desligue um dos dois"
#endif
